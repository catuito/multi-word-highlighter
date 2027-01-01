'use strict';

const vscode = require('vscode');
const {
  createColorSwatchSvgDataUri,
  isValidHexColor,
  normalizeHexColor,
  PRESET_COLORS,
} = require('./colors');
const { HighlightDecorator } = require('./decorator');
const { validatePattern } = require('./matcher');
const { HighlightStore } = require('./store');
const { HighlightTreeDataProvider } = require('./treeView');

/** @typedef {import('./models').HighlightItem} HighlightItem */
/** @typedef {import('./treeView').HighlightTreeItem} HighlightTreeItem */

/**
 * @typedef {vscode.QuickPickItem & { item: HighlightItem }} ItemQuickPick
 */

/**
 * @typedef {vscode.QuickPickItem & { hex?: string, isCustom?: boolean }} ColorQuickPick
 */

/**
 * @param {vscode.ExtensionContext} context
 */
function activate(context) {
  const store = new HighlightStore(context);
  const decorator = new HighlightDecorator(store);
  const treeProvider = new HighlightTreeDataProvider(store, decorator);

  const treeView = vscode.window.createTreeView('multiWordHighlighter.list', {
    treeDataProvider: treeProvider,
    showCollapseAll: false,
    manageCheckboxStateManually: true,
  });

  context.subscriptions.push(store, decorator, treeProvider, treeView);

  // Sync checkbox clicks in the sidebar with store enabled state
  context.subscriptions.push(
    treeView.onDidChangeCheckboxState(async (event) => {
      for (const [treeItem, checkboxState] of event.items) {
        const enabled = checkboxState === vscode.TreeItemCheckboxState.Checked;
        await store.update(treeItem.item.id, { enabled });
      }
    })
  );

  // Refresh highlights and tree view on store / editor / document / config changes
  context.subscriptions.push(
    store.onDidChange(() => {
      decorator.refreshAllEditors();
      treeProvider.refresh();
    }),
    decorator.onDidUpdateActiveMatches(() => {
      treeProvider.refresh();
    }),
    vscode.window.onDidChangeActiveTextEditor(() => {
      decorator.refreshAllEditors();
    }),
    vscode.window.onDidChangeWindowState((state) => {
      // Pick up changes made in other windows
      if (state.focused) {
        store.sync();
      }
    }),
    vscode.window.onDidChangeVisibleTextEditors(() => {
      decorator.refreshAllEditors();
    }),
    vscode.workspace.onDidChangeTextDocument((event) => {
      decorator.scheduleUpdate(event.document);
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('multiWordHighlighter.storageScope')) {
        store.reload();
      } else if (
        event.affectsConfiguration('multiWordHighlighter.backgroundOpacity') ||
        event.affectsConfiguration('multiWordHighlighter.showInOverviewRuler') ||
        event.affectsConfiguration('multiWordHighlighter.maxMatchesPerPattern')
      ) {
        decorator.refreshAllEditors(true);
      }
    })
  );

  // Register commands
  context.subscriptions.push(
    vscode.commands.registerCommand('multiWordHighlighter.add', () => addHighlightCommand(store)),
    vscode.commands.registerCommand('multiWordHighlighter.addSelection', () =>
      addSelectionCommand(store)
    ),
    vscode.commands.registerCommand('multiWordHighlighter.remove', (target) =>
      removeHighlightCommand(store, target)
    ),
    vscode.commands.registerCommand('multiWordHighlighter.edit', (target) =>
      editHighlightCommand(store, target)
    ),
    vscode.commands.registerCommand('multiWordHighlighter.toggleItem', (target) =>
      toggleItemCommand(store, target)
    ),
    vscode.commands.registerCommand('multiWordHighlighter.toggleCaseSensitive', (target) =>
      toggleCaseSensitiveCommand(store, target)
    ),
    vscode.commands.registerCommand('multiWordHighlighter.toggleRegex', (target) =>
      toggleRegexCommand(store, target)
    ),
    vscode.commands.registerCommand('multiWordHighlighter.changeColor', (target) =>
      changeColorCommand(store, target)
    ),
    vscode.commands.registerCommand('multiWordHighlighter.jumpToNextMatch', (target) =>
      jumpToNextMatchCommand(store, decorator, target)
    ),
    vscode.commands.registerCommand('multiWordHighlighter.enableAll', async () => {
      await store.setAllEnabled(true);
      vscode.window.setStatusBarMessage('すべてのハイライトを有効にしました', 2500);
    }),
    vscode.commands.registerCommand('multiWordHighlighter.disableAll', async () => {
      await store.setAllEnabled(false);
      vscode.window.setStatusBarMessage('すべてのハイライトを無効にしました', 2500);
    }),
    vscode.commands.registerCommand('multiWordHighlighter.clearAll', async () => {
      const count = store.getAll().length;
      if (count === 0) {
        vscode.window.showInformationMessage('登録されているハイライト文字列はありません。');
        return;
      }
      const confirm = await vscode.window.showWarningMessage(
        `登録されている ${count} 件のハイライト文字列をすべて削除しますか？`,
        { modal: true },
        'すべて削除'
      );
      if (confirm === 'すべて削除') {
        await store.clearAll();
        vscode.window.setStatusBarMessage('すべてのハイライト文字列を削除しました', 2500);
      }
    })
  );

  // Initial render
  decorator.refreshAllEditors();
}

function deactivate() {
  // Disposables are cleaned up automatically via context.subscriptions
}

/**
 * @param {HighlightStore} store
 */
async function addHighlightCommand(store) {
  const config = vscode.workspace.getConfiguration('multiWordHighlighter');
  const defaultCaseSensitive = config.get('defaultCaseSensitive', false);
  const defaultIsRegex = config.get('defaultIsRegex', false);

  const prefill = getSingleLineSelection(vscode.window.activeTextEditor);

  const input = await vscode.window.showInputBox({
    title: 'ハイライト文字列を追加',
    prompt: defaultIsRegex
      ? 'ハイライトする正規表現パターンを入力してください'
      : 'ハイライトする文字列を入力してください（追加後にサイドバーから大文字小文字・正規表現・色を変更できます）',
    placeHolder: '例: TODO, FIXME, error.*',
    value: prefill,
    validateInput: (value) => {
      const check = validatePattern(value, defaultIsRegex);
      return check.valid ? undefined : check.error;
    },
  });

  if (input === undefined || input.length === 0) {
    return;
  }

  const existing = store.findDuplicate(input, defaultCaseSensitive, defaultIsRegex);
  if (existing) {
    if (!existing.enabled) {
      await store.update(existing.id, { enabled: true });
      vscode.window.setStatusBarMessage(`"${input}" のハイライトを再度有効にしました`, 3000);
    } else {
      vscode.window.showInformationMessage(`"${input}" はすでに登録されています。`);
    }
    return;
  }

  await store.add(input, {
    caseSensitive: defaultCaseSensitive,
    isRegex: defaultIsRegex,
  });
  vscode.window.setStatusBarMessage(`ハイライトを追加しました: "${input}"`, 3000);
}

/**
 * @param {HighlightStore} store
 */
async function addSelectionCommand(store) {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await addHighlightCommand(store);
    return;
  }

  let selectedText = '';
  if (!editor.selection.isEmpty) {
    selectedText = editor.document.getText(editor.selection);
  } else {
    const wordRange = editor.document.getWordRangeAtPosition(editor.selection.active);
    if (wordRange) {
      selectedText = editor.document.getText(wordRange);
    }
  }

  if (!selectedText) {
    await addHighlightCommand(store);
    return;
  }

  const config = vscode.workspace.getConfiguration('multiWordHighlighter');
  const defaultCaseSensitive = config.get('defaultCaseSensitive', false);

  // Selected text is treated as literal string so symbols like `.` or `(` don't break
  const existing = store.findDuplicate(selectedText, defaultCaseSensitive, false);
  if (existing) {
    if (!existing.enabled) {
      await store.update(existing.id, { enabled: true });
      vscode.window.setStatusBarMessage(`"${selectedText}" のハイライトを有効にしました`, 3000);
    } else {
      vscode.window.setStatusBarMessage(`"${selectedText}" はすでに登録されています`, 3000);
    }
    return;
  }

  await store.add(selectedText, {
    caseSensitive: defaultCaseSensitive,
    isRegex: false,
  });
  vscode.window.setStatusBarMessage(`ハイライトを追加しました: "${selectedText}"`, 3000);
}

/**
 * @param {HighlightStore} store
 * @param {HighlightTreeItem} [target]
 */
async function removeHighlightCommand(store, target) {
  if (target) {
    await store.remove(target.item.id);
    vscode.window.setStatusBarMessage(`ハイライトを削除しました: "${target.item.pattern}"`, 2500);
    return;
  }

  const items = store.getAll();
  if (items.length === 0) {
    vscode.window.showInformationMessage('登録されているハイライト文字列はありません。');
    return;
  }

  const picked = await vscode.window.showQuickPick(
    items.map((item) => toItemQuickPick(item)),
    {
      title: '削除するハイライト文字列を選択',
      placeHolder: '削除したい文字列を選択してください（複数選択可）',
      canPickMany: true,
    }
  );

  if (!picked || picked.length === 0) {
    return;
  }

  for (const entry of picked) {
    await store.remove(entry.item.id);
  }
  vscode.window.setStatusBarMessage(`${picked.length}件のハイライトを削除しました`, 2500);
}

/**
 * @param {HighlightStore} store
 * @param {HighlightTreeItem} [target]
 */
async function editHighlightCommand(store, target) {
  const item = await resolveTargetItem(store, target, '編集するハイライト文字列を選択');
  if (!item) {
    return;
  }

  const nextPattern = await vscode.window.showInputBox({
    title: 'ハイライト文字列を編集',
    prompt: item.isRegex
      ? '正規表現パターンを編集してください'
      : 'ハイライトする文字列を編集してください',
    value: item.pattern,
    validateInput: (value) => {
      const check = validatePattern(value, item.isRegex);
      return check.valid ? undefined : check.error;
    },
  });

  if (nextPattern === undefined || nextPattern === item.pattern) {
    return;
  }

  const duplicate = store.findDuplicate(nextPattern, item.caseSensitive, item.isRegex, item.id);
  if (duplicate) {
    vscode.window.showWarningMessage(`"${nextPattern}" は同じ設定ですでに登録されています。`);
    return;
  }

  await store.update(item.id, { pattern: nextPattern });
}

/**
 * @param {HighlightStore} store
 * @param {HighlightTreeItem} [target]
 */
async function toggleItemCommand(store, target) {
  const item = await resolveTargetItem(store, target, 'ON/OFFを切り替える文字列を選択');
  if (!item) {
    return;
  }
  await store.update(item.id, { enabled: !item.enabled });
}

/**
 * @param {HighlightStore} store
 * @param {HighlightTreeItem} [target]
 */
async function toggleCaseSensitiveCommand(store, target) {
  const item = await resolveTargetItem(store, target, '大文字・小文字の区別を切り替える文字列を選択');
  if (!item) {
    return;
  }
  const nextValue = !item.caseSensitive;
  await store.update(item.id, { caseSensitive: nextValue });
  vscode.window.setStatusBarMessage(
    `"${item.pattern}" の大文字・小文字の区別: ${nextValue ? 'ON (Aa)' : 'OFF'}`,
    2500
  );
}

/**
 * @param {HighlightStore} store
 * @param {HighlightTreeItem} [target]
 */
async function toggleRegexCommand(store, target) {
  const item = await resolveTargetItem(store, target, '正規表現モードを切り替える文字列を選択');
  if (!item) {
    return;
  }

  const nextValue = !item.isRegex;
  if (nextValue) {
    const check = validatePattern(item.pattern, true);
    if (!check.valid) {
      vscode.window.showWarningMessage(
        `"${item.pattern}" は有効な正規表現ではありません: ${check.error}`
      );
    }
  }

  await store.update(item.id, { isRegex: nextValue });
  vscode.window.setStatusBarMessage(
    `"${item.pattern}" の正規表現モード: ${nextValue ? 'ON (.*)' : 'OFF'}`,
    2500
  );
}

/**
 * @param {HighlightStore} store
 * @param {HighlightTreeItem} [target]
 */
async function changeColorCommand(store, target) {
  const item = await resolveTargetItem(store, target, '色を変更する文字列を選択');
  if (!item) {
    return;
  }

  const palette = store.getColorPalette();
  const presetNameByHex = new Map(PRESET_COLORS.map((c) => [c.hex.toUpperCase(), c.label]));

  /** @type {ColorQuickPick[]} */
  const picks = palette.map((rawHex) => {
    const hex = normalizeHexColor(rawHex);
    const label = presetNameByHex.get(hex) ?? hex;
    const isCurrent = hex === item.color.toUpperCase();
    return {
      label: isCurrent ? `${label} (現在)` : label,
      description: hex,
      iconPath: vscode.Uri.parse(createColorSwatchSvgDataUri(hex, true)),
      hex,
    };
  });

  picks.push({
    label: '$(edit) カスタムカラーを入力 (#RRGGBB)...',
    description: '任意の16進カラーコードを指定',
    isCustom: true,
  });

  const selected = await vscode.window.showQuickPick(picks, {
    title: `"${item.pattern}" のハイライト色を選択`,
    placeHolder: '色を選択してください',
  });

  if (!selected) {
    return;
  }

  let nextColor = selected.hex;
  if (selected.isCustom) {
    const customInput = await vscode.window.showInputBox({
      title: 'カスタムカラーを入力',
      prompt: '#RRGGBB 形式で色を入力してください（例: #FF6B6B）',
      value: item.color,
      validateInput: (val) =>
        isValidHexColor(val) ? undefined : '#RRGGBB 形式（例: #FF6B6B）で入力してください',
    });
    if (!customInput) {
      return;
    }
    nextColor = normalizeHexColor(customInput);
  }

  if (nextColor) {
    await store.update(item.id, { color: nextColor });
  }
}

/**
 * @param {HighlightStore} store
 * @param {HighlightDecorator} decorator
 * @param {HighlightTreeItem} [target]
 */
async function jumpToNextMatchCommand(store, decorator, target) {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    vscode.window.showInformationMessage('アクティブなエディタが開かれていません。');
    return;
  }

  const item = await resolveTargetItem(store, target, 'ジャンプするハイライト文字列を選択');
  if (!item) {
    return;
  }

  if (!item.enabled) {
    vscode.window.setStatusBarMessage(
      `"${item.pattern}" は現在 OFF です（チェックを入れて有効にしてください）`,
      3000
    );
    return;
  }

  const result = await decorator.getRangesForItem(editor, item);
  if (!result) {
    return;
  }
  if (result.error) {
    vscode.window.setStatusBarMessage(`"${item.pattern}": ${result.error}`, 4000);
    return;
  }

  const { ranges } = result;
  if (ranges.length === 0) {
    vscode.window.setStatusBarMessage(
      `現在のファイルに "${item.pattern}" は見つかりませんでした`,
      2500
    );
    return;
  }

  const cursorPos = editor.selection.active;
  const nextRange = ranges.find((r) => r.start.isAfterOrEqual(cursorPos)) ?? ranges[0];

  editor.selection = new vscode.Selection(nextRange.start, nextRange.end);
  editor.revealRange(nextRange, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
}

/**
 * @param {HighlightStore} store
 * @param {HighlightTreeItem | undefined} target
 * @param {string} placeholder
 * @returns {Promise<HighlightItem | undefined>}
 */
async function resolveTargetItem(store, target, placeholder) {
  if (target) {
    return store.getById(target.item.id) ?? target.item;
  }

  const items = store.getAll();
  if (items.length === 0) {
    vscode.window.showInformationMessage('登録されているハイライト文字列はありません。');
    return undefined;
  }

  const picked = await vscode.window.showQuickPick(
    items.map((item) => toItemQuickPick(item)),
    {
      placeHolder: placeholder,
    }
  );

  return picked?.item;
}

/**
 * @param {HighlightItem} item
 * @returns {ItemQuickPick}
 */
function toItemQuickPick(item) {
  const badges = [];
  if (!item.enabled) {
    badges.push('OFF');
  }
  if (item.caseSensitive) {
    badges.push('Aa');
  }
  if (item.isRegex) {
    badges.push('.*');
  }

  return {
    label: item.pattern,
    description: `${item.color}${badges.length > 0 ? `  [${badges.join(' ')}]` : ''}`,
    iconPath: vscode.Uri.parse(createColorSwatchSvgDataUri(item.color, item.enabled)),
    item,
  };
}

/**
 * @param {vscode.TextEditor | undefined} editor
 * @returns {string}
 */
function getSingleLineSelection(editor) {
  if (!editor || editor.selection.isEmpty) {
    return '';
  }
  const text = editor.document.getText(editor.selection);
  return text.includes('\n') ? '' : text;
}

module.exports = {
  activate,
  deactivate,
};
