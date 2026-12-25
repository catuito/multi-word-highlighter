import * as crypto from 'crypto';
import * as vscode from 'vscode';
import { DEFAULT_COLOR_PALETTE, isValidHexColor, normalizeHexColor, pickNextColor } from './colors';
import { HighlightItem } from './models';

const STORAGE_KEY = 'multiWordHighlighter.items';

export class HighlightStore implements vscode.Disposable {
  private readonly onDidChangeEmitter = new vscode.EventEmitter<void>();
  public readonly onDidChange: vscode.Event<void> = this.onDidChangeEmitter.event;

  private items: HighlightItem[] = [];

  constructor(private readonly context: vscode.ExtensionContext) {
    this.load();
  }

  private getMemento(): vscode.Memento {
    const scope = vscode.workspace
      .getConfiguration('multiWordHighlighter')
      .get<string>('storageScope', 'global');
    return scope === 'workspace' ? this.context.workspaceState : this.context.globalState;
  }

  public getColorPalette(): string[] {
    const configured = vscode.workspace
      .getConfiguration('multiWordHighlighter')
      .get<string[]>('colorPalette', [...DEFAULT_COLOR_PALETTE]);
    return Array.isArray(configured) && configured.length > 0
      ? configured
      : [...DEFAULT_COLOR_PALETTE];
  }

  public reload(): void {
    this.load();
    this.onDidChangeEmitter.fire();
  }

  private load(): void {
    const saved = this.getMemento().get<unknown>(STORAGE_KEY, []);
    if (!Array.isArray(saved)) {
      this.items = [];
      return;
    }

    const palette = this.getColorPalette();
    const loaded: HighlightItem[] = [];
    for (const raw of saved) {
      if (!raw || typeof raw !== 'object') {
        continue;
      }
      const candidate = raw as Partial<HighlightItem>;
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

  private async persist(): Promise<void> {
    await this.getMemento().update(STORAGE_KEY, this.items);
    this.onDidChangeEmitter.fire();
  }

  public getAll(): readonly HighlightItem[] {
    return this.items;
  }

  public getById(id: string): HighlightItem | undefined {
    return this.items.find((item) => item.id === id);
  }

  public findDuplicate(
    pattern: string,
    caseSensitive: boolean,
    isRegex: boolean,
    excludeId?: string
  ): HighlightItem | undefined {
    return this.items.find(
      (item) =>
        item.id !== excludeId &&
        item.pattern === pattern &&
        item.caseSensitive === caseSensitive &&
        item.isRegex === isRegex
    );
  }

  public async add(
    pattern: string,
    options?: Partial<Pick<HighlightItem, 'color' | 'caseSensitive' | 'isRegex' | 'enabled'>>
  ): Promise<HighlightItem> {
    const config = vscode.workspace.getConfiguration('multiWordHighlighter');
    const caseSensitive =
      options?.caseSensitive ?? config.get<boolean>('defaultCaseSensitive', false);
    const isRegex = options?.isRegex ?? config.get<boolean>('defaultIsRegex', false);
    const enabled = options?.enabled ?? true;

    const palette = this.getColorPalette();
    const color =
      options?.color && isValidHexColor(options.color)
        ? normalizeHexColor(options.color)
        : pickNextColor(
            this.items.map((item) => item.color),
            palette
          );

    const newItem: HighlightItem = {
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

  public async update(
    id: string,
    patch: Partial<Omit<HighlightItem, 'id'>>
  ): Promise<HighlightItem | undefined> {
    const index = this.items.findIndex((item) => item.id === id);
    if (index === -1) {
      return undefined;
    }

    const current = this.items[index];
    const nextColor =
      patch.color !== undefined && isValidHexColor(patch.color)
        ? normalizeHexColor(patch.color)
        : current.color;

    const updated: HighlightItem = {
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

  public async remove(id: string): Promise<boolean> {
    const before = this.items.length;
    this.items = this.items.filter((item) => item.id !== id);
    if (this.items.length === before) {
      return false;
    }
    await this.persist();
    return true;
  }

  public async setAllEnabled(enabled: boolean): Promise<void> {
    if (this.items.length === 0) {
      return;
    }
    this.items = this.items.map((item) => ({ ...item, enabled }));
    await this.persist();
  }

  public async clearAll(): Promise<void> {
    if (this.items.length === 0) {
      return;
    }
    this.items = [];
    await this.persist();
  }

  public dispose(): void {
    this.onDidChangeEmitter.dispose();
  }
}
