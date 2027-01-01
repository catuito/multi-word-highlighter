'use strict';

const vscode = require('vscode');
const { hexToRgba } = require('./colors');
const { DEFAULT_MAX_MATCHES, findMatches } = require('./matcher');
const { RegexRunner } = require('./regexRunner');

/** @typedef {import('./models').HighlightItem} HighlightItem */
/** @typedef {import('./models').MatchResult} MatchResult */
/** @typedef {import('./store').HighlightStore} HighlightStore */

/**
 * @typedef {Object} ActiveMatchInfo
 * @property {number} count
 * @property {boolean} truncated
 * @property {string} [error]
 */

/**
 * @typedef {Object} DecorationEntry
 * @property {string} color
 * @property {number} opacity
 * @property {boolean} showInOverviewRuler
 * @property {vscode.TextEditorDecorationType} decorationType
 */

/**
 * @param {vscode.TextDocument} document
 * @param {MatchResult} result
 * @returns {vscode.Range[]}
 */
function toRanges(document, result) {
  return result.matches.map(
    (m) => new vscode.Range(document.positionAt(m.start), document.positionAt(m.end))
  );
}

class HighlightDecorator {
  /**
   * @param {HighlightStore} store
   */
  constructor(store) {
    this.store = store;
    this.onDidUpdateActiveMatchesEmitter = new vscode.EventEmitter();
    this.onDidUpdateActiveMatches = this.onDidUpdateActiveMatchesEmitter.event;
    /** @type {Map<string, DecorationEntry>} */
    this.decorations = new Map();
    /** @type {Map<string, ActiveMatchInfo>} */
    this.activeMatches = new Map();
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    this.debounceTimer = undefined;
    this.regexRunner = new RegexRunner();
    /** @type {Promise<unknown>} */
    this.searchQueue = Promise.resolve();
    /** @type {Map<string, { key: string, results: WeakMap<vscode.TextDocument, MatchResult> }>} */
    this.timedOut = new Map();
    /** @type {vscode.TextDocument | undefined} */
    this.activeMatchesDocument = undefined;
    // Incremented on every refresh so results of older refreshes are discarded.
    this.generation = 0;
  }

  /**
   * @param {string} itemId
   * @returns {ActiveMatchInfo | undefined}
   */
  getActiveMatchInfo(itemId) {
    return this.activeMatches.get(itemId);
  }

  /**
   * @param {vscode.TextDocument} [document]
   */
  scheduleUpdate(document) {
    if (document) {
      const isVisible = vscode.window.visibleTextEditors.some(
        (editor) => editor.document === document
      );
      if (!isVisible) {
        return;
      }
    }

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }

    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = undefined;
      this.refreshAllEditors();
    }, 120);
  }

  /**
   * @param {boolean} [forceRecreateDecorations=false]
   */
  refreshAllEditors(forceRecreateDecorations = false) {
    const config = vscode.workspace.getConfiguration('multiWordHighlighter');
    const opacity = config.get('backgroundOpacity', 0.35);
    const showInOverviewRuler = config.get('showInOverviewRuler', true);
    const maxMatches = config.get('maxMatchesPerPattern', DEFAULT_MAX_MATCHES);

    const items = this.store.getAll();
    const activeItemIds = new Set();

    for (const item of items) {
      if (!item.enabled) {
        this.disposeDecoration(item.id);
        continue;
      }
      activeItemIds.add(item.id);
      const existing = this.decorations.get(item.id);
      const needsCreate =
        forceRecreateDecorations ||
        !existing ||
        existing.color !== item.color ||
        existing.opacity !== opacity ||
        existing.showInOverviewRuler !== showInOverviewRuler;

      if (needsCreate) {
        this.disposeDecoration(item.id);
        const decorationType = this.createDecorationType(item.color, opacity, showInOverviewRuler);
        this.decorations.set(item.id, {
          color: item.color,
          opacity,
          showInOverviewRuler,
          decorationType,
        });
      }
    }

    // Dispose decorations for removed items
    for (const id of Array.from(this.decorations.keys())) {
      if (!activeItemIds.has(id)) {
        this.disposeDecoration(id);
      }
    }

    for (const id of Array.from(this.timedOut.keys())) {
      if (!activeItemIds.has(id)) {
        this.timedOut.delete(id);
      }
    }

    const activeEditor = vscode.window.activeTextEditor;
    const activeDocument = activeEditor?.document;
    // Regex counts arrive asynchronously, so keep the previous ones for the same
    // document to avoid flicker while typing.
    const keepRegexCounts = activeDocument === this.activeMatchesDocument;
    this.activeMatchesDocument = activeDocument;
    for (const id of Array.from(this.activeMatches.keys())) {
      if (!keepRegexCounts || !activeItemIds.has(id)) {
        this.activeMatches.delete(id);
      }
    }

    const generation = ++this.generation;
    const enabledItems = items.filter((item) => item.enabled);
    const regexItems = enabledItems.filter((item) => item.isRegex);
    const editors = vscode.window.visibleTextEditors.filter((e) => !e.document.isClosed);

    for (const editor of editors) {
      const text = editor.document.getText();
      for (const item of enabledItems) {
        if (!item.isRegex) {
          const result = findMatches(text, item, maxMatches);
          this.applyResult(editor, item, result, editor === activeEditor);
        }
      }
    }
    this.onDidUpdateActiveMatchesEmitter.fire();

    if (regexItems.length > 0) {
      void this.refreshRegexItems(editors, regexItems, maxMatches, generation);
    }
  }

  /**
   * @param {readonly vscode.TextEditor[]} editors
   * @param {readonly HighlightItem[]} items
   * @param {number} maxMatches
   * @param {number} generation
   */
  async refreshRegexItems(editors, items, maxMatches, generation) {
    const activeEditor = vscode.window.activeTextEditor;
    const isStale = () => generation !== this.generation;

    for (const editor of editors) {
      const version = editor.document.version;
      for (const item of items) {
        const result = await this.searchRegex(editor.document, item, maxMatches, isStale);
        if (!result || isStale()) {
          return;
        }
        if (editor.document.isClosed || editor.document.version !== version) {
          // The edit that changed the document has already scheduled a new refresh.
          break;
        }
        this.applyResult(editor, item, result, editor === activeEditor);
      }
    }
    this.onDidUpdateActiveMatchesEmitter.fire();
  }

  /**
   * Searches run one at a time. A pattern that timed out is not retried on the same
   * document until the item is edited or re-enabled.
   *
   * @param {vscode.TextDocument} document
   * @param {HighlightItem} item
   * @param {number} maxMatches
   * @param {() => boolean} isStale
   * @returns {Promise<MatchResult | undefined>} undefined when skipped as stale
   */
  searchRegex(document, item, maxMatches, isStale) {
    const key = `${item.caseSensitive}:${item.pattern}`;

    const search = this.searchQueue.then(async () => {
      if (isStale()) {
        return undefined;
      }
      const previous = this.timedOut.get(item.id);
      const previousResult = previous?.key === key ? previous.results.get(document) : undefined;
      if (previousResult) {
        return previousResult;
      }

      const result = await this.regexRunner.run(document.getText(), item, maxMatches);
      if (result.timedOut) {
        const entry = previous?.key === key ? previous : { key, results: new WeakMap() };
        entry.results.set(document, result);
        this.timedOut.set(item.id, entry);
      }
      return result;
    });
    this.searchQueue = search.catch(() => undefined);
    return search;
  }

  /**
   * @param {vscode.TextEditor} editor
   * @param {HighlightItem} item
   * @returns {Promise<{ ranges: vscode.Range[], error?: string } | undefined>}
   *   undefined when the document changed during the search
   */
  async getRangesForItem(editor, item) {
    const config = vscode.workspace.getConfiguration('multiWordHighlighter');
    const maxMatches = config.get('maxMatchesPerPattern', DEFAULT_MAX_MATCHES);
    const { document } = editor;
    const version = document.version;
    const isStale = () => document.isClosed || document.version !== version;

    const result = item.isRegex
      ? await this.searchRegex(document, item, maxMatches, isStale)
      : findMatches(document.getText(), item, maxMatches);
    if (!result || isStale()) {
      return undefined;
    }
    return { ranges: toRanges(document, result), error: result.error };
  }

  /**
   * @param {vscode.TextEditor} editor
   * @param {HighlightItem} item
   * @param {MatchResult} result
   * @param {boolean} recordActiveStats
   */
  applyResult(editor, item, result, recordActiveStats) {
    if (recordActiveStats) {
      this.activeMatches.set(item.id, {
        count: result.matches.length,
        truncated: result.truncated,
        error: result.error,
      });
    }

    const entry = this.decorations.get(item.id);
    if (entry) {
      editor.setDecorations(entry.decorationType, toRanges(editor.document, result));
    }
  }

  /**
   * @param {string} color
   * @param {number} opacity
   * @param {boolean} showInOverviewRuler
   * @returns {vscode.TextEditorDecorationType}
   */
  createDecorationType(color, opacity, showInOverviewRuler) {
    /** @type {vscode.DecorationRenderOptions} */
    const options = {
      backgroundColor: hexToRgba(color, opacity),
      border: `1px solid ${hexToRgba(color, Math.min(1, opacity + 0.35))}`,
      borderRadius: '3px',
      rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
    };

    if (showInOverviewRuler) {
      options.overviewRulerColor = hexToRgba(color, 0.85);
      options.overviewRulerLane = vscode.OverviewRulerLane.Right;
    }

    return vscode.window.createTextEditorDecorationType(options);
  }

  /**
   * @param {string} itemId
   */
  disposeDecoration(itemId) {
    const existing = this.decorations.get(itemId);
    if (existing) {
      existing.decorationType.dispose();
      this.decorations.delete(itemId);
    }
  }

  dispose() {
    this.generation += 1;
    this.regexRunner.dispose();
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = undefined;
    }
    for (const entry of this.decorations.values()) {
      entry.decorationType.dispose();
    }
    this.decorations.clear();
    this.activeMatches.clear();
    this.onDidUpdateActiveMatchesEmitter.dispose();
  }
}

module.exports = {
  HighlightDecorator,
};
