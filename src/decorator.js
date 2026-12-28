'use strict';

const vscode = require('vscode');
const { hexToRgba } = require('./colors');
const { DEFAULT_MAX_MATCHES, findMatches } = require('./matcher');

/** @typedef {import('./models').HighlightItem} HighlightItem */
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

    const activeEditor = vscode.window.activeTextEditor;
    this.activeMatches.clear();

    for (const editor of vscode.window.visibleTextEditors) {
      if (editor.document.isClosed) {
        continue;
      }
      this.applyToEditor(editor, items, maxMatches, editor === activeEditor);
    }

    this.onDidUpdateActiveMatchesEmitter.fire();
  }

  /**
   * @param {vscode.TextEditor} editor
   * @param {HighlightItem} item
   * @returns {vscode.Range[]}
   */
  getRangesForItem(editor, item) {
    const config = vscode.workspace.getConfiguration('multiWordHighlighter');
    const maxMatches = config.get('maxMatchesPerPattern', DEFAULT_MAX_MATCHES);
    const text = editor.document.getText();
    const result = findMatches(text, item, maxMatches);
    return result.matches.map(
      (m) => new vscode.Range(editor.document.positionAt(m.start), editor.document.positionAt(m.end))
    );
  }

  /**
   * @param {vscode.TextEditor} editor
   * @param {readonly HighlightItem[]} items
   * @param {number} maxMatches
   * @param {boolean} recordActiveStats
   */
  applyToEditor(editor, items, maxMatches, recordActiveStats) {
    const text = editor.document.getText();

    for (const item of items) {
      if (!item.enabled) {
        continue;
      }

      const entry = this.decorations.get(item.id);
      if (!entry) {
        continue;
      }

      const result = findMatches(text, item, maxMatches);

      if (recordActiveStats) {
        this.activeMatches.set(item.id, {
          count: result.matches.length,
          truncated: result.truncated,
          error: result.error,
        });
      }

      if (result.error || result.matches.length === 0) {
        editor.setDecorations(entry.decorationType, []);
        continue;
      }

      const ranges = result.matches.map(
        (m) =>
          new vscode.Range(editor.document.positionAt(m.start), editor.document.positionAt(m.end))
      );
      editor.setDecorations(entry.decorationType, ranges);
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
