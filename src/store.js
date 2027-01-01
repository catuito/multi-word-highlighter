'use strict';

const crypto = require('crypto');
const vscode = require('vscode');
const {
  DEFAULT_COLOR_PALETTE,
  isValidHexColor,
  normalizeHexColor,
  pickNextColor,
} = require('./colors');

/** @typedef {import('./models').HighlightItem} HighlightItem */

const STORAGE_KEY = 'multiWordHighlighter.items';

class HighlightStore {
  /**
   * @param {vscode.ExtensionContext} context
   */
  constructor(context) {
    this.context = context;
    this.onDidChangeEmitter = new vscode.EventEmitter();
    this.onDidChange = this.onDidChangeEmitter.event;
    /** @type {HighlightItem[]} */
    this.items = [];
    this.load();
  }

  /**
   * @returns {vscode.Memento}
   */
  getMemento() {
    /** @type {string} */
    const scope = vscode.workspace
      .getConfiguration('multiWordHighlighter')
      .get('storageScope', 'global');
    return scope === 'workspace' ? this.context.workspaceState : this.context.globalState;
  }

  /**
   * @returns {string[]}
   */
  getColorPalette() {
    const configured = vscode.workspace
      .getConfiguration('multiWordHighlighter')
      .get('colorPalette', [...DEFAULT_COLOR_PALETTE]);
    return Array.isArray(configured) && configured.length > 0
      ? configured
      : [...DEFAULT_COLOR_PALETTE];
  }

  reload() {
    this.load();
    this.onDidChangeEmitter.fire();
  }

  load() {
    const saved = this.getMemento().get(STORAGE_KEY, []);
    if (!Array.isArray(saved)) {
      this.items = [];
      return;
    }

    const palette = this.getColorPalette();
    /** @type {HighlightItem[]} */
    const loaded = [];
    for (const raw of saved) {
      if (!raw || typeof raw !== 'object') {
        continue;
      }
      const candidate = raw;
      if (typeof candidate.pattern !== 'string' || candidate.pattern.length === 0) {
        continue;
      }
      const color =
        typeof candidate.color === 'string' && isValidHexColor(candidate.color)
          ? normalizeHexColor(candidate.color)
          : pickNextColor(
              loaded.map((i) => i.color),
              palette
            );
      loaded.push({
        id: typeof candidate.id === 'string' && candidate.id ? candidate.id : crypto.randomUUID(),
        pattern: candidate.pattern,
        color,
        enabled: typeof candidate.enabled === 'boolean' ? candidate.enabled : true,
        caseSensitive: typeof candidate.caseSensitive === 'boolean' ? candidate.caseSensitive : false,
        isRegex: typeof candidate.isRegex === 'boolean' ? candidate.isRegex : false,
      });
    }
    this.items = loaded;
  }

  /**
   * Re-reads storage and notifies listeners only if another window changed it.
   */
  sync() {
    const before = JSON.stringify(this.items);
    this.load();
    if (JSON.stringify(this.items) !== before) {
      this.onDidChangeEmitter.fire();
    }
  }

  /**
   * Applies a change on top of the latest stored items. Other windows share the
   * same storage, so writing back this window's copy would drop their changes.
   *
   * @param {(items: HighlightItem[]) => HighlightItem[]} change
   *   returns the same array when there is nothing to change
   * @returns {Promise<boolean>} whether anything was changed
   */
  async mutate(change) {
    this.sync();
    const next = change(this.items);
    if (next === this.items) {
      return false;
    }
    this.items = next;
    await this.getMemento().update(STORAGE_KEY, next);
    this.onDidChangeEmitter.fire();
    return true;
  }

  /**
   * @returns {readonly HighlightItem[]}
   */
  getAll() {
    return this.items;
  }

  /**
   * @param {string} id
   * @returns {HighlightItem | undefined}
   */
  getById(id) {
    return this.items.find((item) => item.id === id);
  }

  /**
   * @param {string} pattern
   * @param {boolean} caseSensitive
   * @param {boolean} isRegex
   * @param {string} [excludeId]
   * @returns {HighlightItem | undefined}
   */
  findDuplicate(pattern, caseSensitive, isRegex, excludeId) {
    return this.items.find(
      (item) =>
        item.id !== excludeId &&
        item.pattern === pattern &&
        item.caseSensitive === caseSensitive &&
        item.isRegex === isRegex
    );
  }

  /**
   * @param {string} pattern
   * @param {Partial<Pick<HighlightItem, 'color' | 'caseSensitive' | 'isRegex' | 'enabled'>>} [options]
   * @returns {Promise<HighlightItem>}
   */
  async add(pattern, options) {
    const config = vscode.workspace.getConfiguration('multiWordHighlighter');
    const caseSensitive =
      options?.caseSensitive ?? config.get('defaultCaseSensitive', false);
    const isRegex = options?.isRegex ?? config.get('defaultIsRegex', false);
    const enabled = options?.enabled ?? true;

    /** @type {HighlightItem} */
    const newItem = {
      id: crypto.randomUUID(),
      pattern,
      color: '',
      enabled,
      caseSensitive,
      isRegex,
    };

    await this.mutate((items) => {
      newItem.color =
        options?.color && isValidHexColor(options.color)
          ? normalizeHexColor(options.color)
          : pickNextColor(
              items.map((item) => item.color),
              this.getColorPalette()
            );
      return [...items, newItem];
    });
    return newItem;
  }

  /**
   * @param {string} id
   * @param {Partial<Omit<HighlightItem, 'id'>>} patch
   * @returns {Promise<HighlightItem | undefined>}
   */
  async update(id, patch) {
    /** @type {HighlightItem | undefined} */
    let updated;
    await this.mutate((items) => {
      const current = items.find((item) => item.id === id);
      if (!current) {
        return items;
      }
      const color =
        patch.color !== undefined && isValidHexColor(patch.color)
          ? normalizeHexColor(patch.color)
          : current.color;
      const next = { ...current, ...patch, color };
      updated = next;
      return items.map((item) => (item === current ? next : item));
    });
    return updated;
  }

  /**
   * @param {string} id
   * @returns {Promise<boolean>}
   */
  async remove(id) {
    return this.mutate((items) =>
      items.some((item) => item.id === id) ? items.filter((item) => item.id !== id) : items
    );
  }

  /**
   * @param {boolean} enabled
   */
  async setAllEnabled(enabled) {
    await this.mutate((items) =>
      items.length === 0 ? items : items.map((item) => ({ ...item, enabled }))
    );
  }

  async clearAll() {
    await this.mutate((items) => (items.length === 0 ? items : []));
  }

  dispose() {
    this.onDidChangeEmitter.dispose();
  }
}

module.exports = {
  HighlightStore,
};
