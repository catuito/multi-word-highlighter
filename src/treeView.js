'use strict';

const vscode = require('vscode');
const { createColorSwatchSvgDataUri } = require('./colors');

/** @typedef {import('./decorator').ActiveMatchInfo} ActiveMatchInfo */
/** @typedef {import('./decorator').HighlightDecorator} HighlightDecorator */
/** @typedef {import('./models').HighlightItem} HighlightItem */
/** @typedef {import('./store').HighlightStore} HighlightStore */

class HighlightTreeItem extends vscode.TreeItem {
  /**
   * @param {HighlightItem} item
   * @param {ActiveMatchInfo} [matchInfo]
   */
  constructor(item, matchInfo) {
    super(item.pattern, vscode.TreeItemCollapsibleState.None);

    this.item = item;
    this.id = item.id;
    this.contextValue = item.enabled ? 'highlightItem_enabled' : 'highlightItem_disabled';
    this.checkboxState = item.enabled
      ? vscode.TreeItemCheckboxState.Checked
      : vscode.TreeItemCheckboxState.Unchecked;
    this.iconPath = vscode.Uri.parse(createColorSwatchSvgDataUri(item.color, item.enabled));
    this.description = this.buildDescription(item, matchInfo);
    this.tooltip = this.buildTooltip(item, matchInfo);

    this.command = {
      command: 'multiWordHighlighter.jumpToNextMatch',
      title: 'Jump to Next Match',
      arguments: [this],
    };
  }

  /**
   * @param {HighlightItem} item
   * @param {ActiveMatchInfo} [matchInfo]
   * @returns {string}
   */
  buildDescription(item, matchInfo) {
    const parts = [];

    if (!item.enabled) {
      parts.push('OFF');
    } else if (matchInfo?.error) {
      parts.push('正規表現エラー');
    } else if (matchInfo !== undefined) {
      parts.push(`${matchInfo.count}${matchInfo.truncated ? '+' : ''}件`);
    }

    const flags = [];
    if (item.caseSensitive) {
      flags.push('Aa');
    }
    if (item.isRegex) {
      flags.push('.*');
    }
    if (flags.length > 0) {
      parts.push(`[${flags.join(' ')}]`);
    }

    return parts.join('  ');
  }

  /**
   * @param {HighlightItem} item
   * @param {ActiveMatchInfo} [matchInfo]
   * @returns {vscode.MarkdownString}
   */
  buildTooltip(item, matchInfo) {
    const md = new vscode.MarkdownString();
    md.isTrusted = false;

    md.appendMarkdown(`**パターン:** \`${escapeMarkdownCode(item.pattern)}\`\n\n`);
    md.appendMarkdown(`- **状態:** ${item.enabled ? 'ON' : 'OFF'}\n`);
    md.appendMarkdown(`- **色:** \`${item.color}\`\n`);
    md.appendMarkdown(`- **大文字・小文字の区別 (Aa):** ${item.caseSensitive ? 'ON' : 'OFF'}\n`);
    md.appendMarkdown(`- **正規表現 (.*):** ${item.isRegex ? 'ON' : 'OFF'}\n`);

    if (item.enabled && matchInfo) {
      if (matchInfo.error) {
        md.appendMarkdown(`\n⚠️ **エラー:** ${matchInfo.error}\n`);
      } else {
        md.appendMarkdown(
          `- **アクティブファイルのヒット数:** ${matchInfo.count}${matchInfo.truncated ? '+' : ''}件\n`
        );
      }
    }

    md.appendMarkdown('\n*クリックで次の一致箇所へジャンプ / チェックボックスでON・OFF切替*');
    return md;
  }
}

/**
 * @param {string} value
 * @returns {string}
 */
function escapeMarkdownCode(value) {
  return value.replace(/`/g, '\\`');
}

class HighlightTreeDataProvider {
  /**
   * @param {HighlightStore} store
   * @param {HighlightDecorator} decorator
   */
  constructor(store, decorator) {
    this.store = store;
    this.decorator = decorator;
    this.onDidChangeTreeDataEmitter = new vscode.EventEmitter();
    this.onDidChangeTreeData = this.onDidChangeTreeDataEmitter.event;
  }

  refresh() {
    this.onDidChangeTreeDataEmitter.fire();
  }

  /**
   * @param {HighlightTreeItem} element
   * @returns {vscode.TreeItem}
   */
  getTreeItem(element) {
    return element;
  }

  /**
   * @param {HighlightTreeItem} [element]
   * @returns {HighlightTreeItem[]}
   */
  getChildren(element) {
    if (element) {
      return [];
    }
    return this.store
      .getAll()
      .map((item) => new HighlightTreeItem(item, this.decorator.getActiveMatchInfo(item.id)));
  }

  dispose() {
    this.onDidChangeTreeDataEmitter.dispose();
  }
}

module.exports = {
  HighlightTreeItem,
  HighlightTreeDataProvider,
};
