import * as vscode from 'vscode';
import { hexToRgba } from './colors';
import { DEFAULT_MAX_MATCHES, findMatches } from './matcher';
import { HighlightItem } from './models';
import { HighlightStore } from './store';

export interface ActiveMatchInfo {
  count: number;
  truncated: boolean;
  error?: string;
}

interface DecorationEntry {
  color: string;
  opacity: number;
  showInOverviewRuler: boolean;
  decorationType: vscode.TextEditorDecorationType;
}

export class HighlightDecorator implements vscode.Disposable {
  private readonly onDidUpdateActiveMatchesEmitter = new vscode.EventEmitter<void>();
  public readonly onDidUpdateActiveMatches: vscode.Event<void> =
    this.onDidUpdateActiveMatchesEmitter.event;

  private readonly decorations = new Map<string, DecorationEntry>();
  private readonly activeMatches = new Map<string, ActiveMatchInfo>();
  private debounceTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly store: HighlightStore) {}

  public getActiveMatchInfo(itemId: string): ActiveMatchInfo | undefined {
    return this.activeMatches.get(itemId);
  }

  public scheduleUpdate(document?: vscode.TextDocument): void {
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

  public refreshAllEditors(forceRecreateDecorations = false): void {
    const config = vscode.workspace.getConfiguration('multiWordHighlighter');
    const opacity = config.get<number>('backgroundOpacity', 0.35);
    const showInOverviewRuler = config.get<boolean>('showInOverviewRuler', true);
    const maxMatches = config.get<number>('maxMatchesPerPattern', DEFAULT_MAX_MATCHES);

    const items = this.store.getAll();
    const activeItemIds = new Set<string>();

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

  public getRangesForItem(editor: vscode.TextEditor, item: HighlightItem): vscode.Range[] {
    const config = vscode.workspace.getConfiguration('multiWordHighlighter');
    const maxMatches = config.get<number>('maxMatchesPerPattern', DEFAULT_MAX_MATCHES);
    const text = editor.document.getText();
    const result = findMatches(text, item, maxMatches);
    return result.matches.map(
      (m) => new vscode.Range(editor.document.positionAt(m.start), editor.document.positionAt(m.end))
    );
  }

  private applyToEditor(
    editor: vscode.TextEditor,
    items: readonly HighlightItem[],
    maxMatches: number,
    recordActiveStats: boolean
  ): void {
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

  private createDecorationType(
    color: string,
    opacity: number,
    showInOverviewRuler: boolean
  ): vscode.TextEditorDecorationType {
    const options: vscode.DecorationRenderOptions = {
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

  private disposeDecoration(itemId: string): void {
    const existing = this.decorations.get(itemId);
    if (existing) {
      existing.decorationType.dispose();
      this.decorations.delete(itemId);
    }
  }

  public dispose(): void {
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
