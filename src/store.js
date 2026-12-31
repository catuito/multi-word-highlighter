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

  async persist() {
    await this.getMemento().update(STORAGE_KEY, this.items);
    this.onDidChangeEmitter.fire();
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

    const palette = this.getColorPalette();
    const color =
      options?.color && isValidHexColor(options.color)
        ? normalizeHexColor(options.color)
        : pickNextColor(
            this.items.map((item) => item.color),
            palette
          );

    /** @type {HighlightItem} */
    const newItem = {
      id: crypto.randomUUID(),
      pattern,
      color,
      enabled,
      caseSensitive,
      isRegex,
    };

    this.items = [...this.items, newItem];
    await this.persist();
    return newItem;
  }

  /**
   * @param {string} id
   * @param {Partial<Omit<HighlightItem, 'id'>>} patch
   * @returns {Promise<HighlightItem | undefined>}
   */
  async update(id, patch) {
    const index = this.items.findIndex((item) => item.id === id);
    if (index === -1) {
      return undefined;
    }

    const current = this.items[index];
    const nextColor =
      patch.color !== undefined && isValidHexColor(patch.color)
        ? normalizeHexColor(patch.color)
        : current.color;

    /** @type {HighlightItem} */
    const updated = {
      ...current,
      ...patch,
      color: nextColor,
    };

    const nextItems = [...this.items];
    nextItems[index] = updated;
    this.items = nextItems;
    await this.persist();
    return updated;
  }

  /**
   * @param {string} id
   * @returns {Promise<boolean>}
   */
  async remove(id) {
    const before = this.items.length;
    this.items = this.items.filter((item) => item.id !== id);
    if (this.items.length === before) {
      return false;
    }
    await this.persist();
    return true;
  }

  /**
   * @param {boolean} enabled
   */
  async setAllEnabled(enabled) {
    if (this.items.length === 0) {
      return;
    }
    this.items = this.items.map((item) => ({ ...item, enabled }));
    await this.persist();
  }

  async clearAll() {
    if (this.items.length === 0) {
      return;
    }
    this.items = [];
    await this.persist();
  }

  dispose() {
    this.onDidChangeEmitter.dispose();
  }
}

module.exports = {
  HighlightStore,
};
