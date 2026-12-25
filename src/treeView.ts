import * as vscode from 'vscode';
import { createColorSwatchSvgDataUri } from './colors';
import { ActiveMatchInfo, HighlightDecorator } from './decorator';
import { HighlightItem } from './models';
import { HighlightStore } from './store';

export class HighlightTreeItem extends vscode.TreeItem {
  constructor(
    public readonly item: HighlightItem,
    matchInfo?: ActiveMatchInfo
  ) {
    super(item.pattern, vscode.TreeItemCollapsibleState.None);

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

  private buildDescription(item: HighlightItem, matchInfo?: ActiveMatchInfo): string {
    const parts: string[] = [];

    if (!item.enabled) {
      parts.push('OFF');
    } else if (matchInfo?.error) {
      parts.push('正規表現エラー');
    } else if (matchInfo !== undefined) {
      parts.push(`${matchInfo.count}${matchInfo.truncated ? '+' : ''}件`);
    }

    const flags: string[] = [];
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

  private buildTooltip(item: HighlightItem, matchInfo?: ActiveMatchInfo): vscode.MarkdownString {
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

function escapeMarkdownCode(value: string): string {
  return value.replace(/`/g, '\\`');
}

export class HighlightTreeDataProvider
  implements vscode.TreeDataProvider<HighlightTreeItem>, vscode.Disposable
{
  private readonly onDidChangeTreeDataEmitter = new vscode.EventEmitter<
    HighlightTreeItem | undefined | void
  >();
  public readonly onDidChangeTreeData: vscode.Event<HighlightTreeItem | undefined | void> =
    this.onDidChangeTreeDataEmitter.event;

  constructor(
    private readonly store: HighlightStore,
    private readonly decorator: HighlightDecorator
  ) {}

  public refresh(): void {
    this.onDidChangeTreeDataEmitter.fire();
  }

  public getTreeItem(element: HighlightTreeItem): vscode.TreeItem {
    return element;
  }

  public getChildren(element?: HighlightTreeItem): HighlightTreeItem[] {
    if (element) {
      return [];
    }
    return this.store
      .getAll()
      .map((item) => new HighlightTreeItem(item, this.decorator.getActiveMatchInfo(item.id)));
  }

  public dispose(): void {
    this.onDidChangeTreeDataEmitter.dispose();
  }
}
