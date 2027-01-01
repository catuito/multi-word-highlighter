'use strict';

const assert = require('node:assert/strict');
const { afterEach, describe, it } = require('node:test');
const { commands, createContext, createEditor, vscode } = require('./helpers/vscodeMock');
const { HighlightDecorator } = require('../decorator');
const { activate } = require('../extension');
const { HighlightStore } = require('../store');

const EVIL = { pattern: '(a+)+$', isRegex: true };
const EVIL_TEXT = `${'a'.repeat(40)}!`;

/** @type {{ dispose(): void }[]} */
let disposables = [];
afterEach(() => {
  disposables.forEach((d) => d.dispose());
  disposables = [];
});

function open(text) {
  const editor = createEditor(text);
  vscode.window.activeTextEditor = editor;
  vscode.window.visibleTextEditors = [editor];
  return editor;
}

async function setup(text, ...items) {
  const editor = open(text);
  const store = new HighlightStore(createContext());
  const added = [];
  for (const { pattern, isRegex } of items) {
    added.push(await store.add(pattern, { isRegex }));
  }
  const decorator = new HighlightDecorator(store);
  decorator.regexRunner.timeoutMs = 200;
  disposables.push(decorator);
  return { editor, store, decorator, added };
}

async function waitFor(condition) {
  const deadline = Date.now() + 5000;
  while (!condition()) {
    assert.ok(Date.now() < deadline, 'timed out waiting for condition');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

describe('jumpToNextMatch', () => {
  for (const isRegex of [false, true]) {
    it(`visits every match including the first and adjacent ones (isRegex: ${isRegex})`, async () => {
      const editor = open('TODO x TODOTODO');
      const context = createContext();
      const item = await new HighlightStore(context).add('TODO', { isRegex });
      activate(context);
      disposables.push(...context.subscriptions);

      const visited = [];
      for (let i = 0; i < 4; i++) {
        await commands.get('multiWordHighlighter.jumpToNextMatch')({ item });
        visited.push(editor.selection.start.offset);
      }
      assert.deepEqual(visited, [0, 7, 11, 0]);
    });
  }
});

describe('decorator regex search', () => {
  it('decorates regex matches', async () => {
    const { editor, decorator, added } = await setup('a1 b2', { pattern: '\\w\\d', isRegex: true });
    decorator.refreshAllEditors();
    await waitFor(() => decorator.getActiveMatchInfo(added[0].id));
    assert.equal(decorator.getActiveMatchInfo(added[0].id).count, 2);
    assert.deepEqual(editor.decorated, [
      [0, 2],
      [3, 5],
    ]);
  });

  it('aborts a runaway pattern without blocking, then runs the next one', async () => {
    const { decorator, added } = await setup(EVIL_TEXT, EVIL, { pattern: '!', isRegex: true });
    const start = Date.now();
    decorator.refreshAllEditors();
    assert.ok(Date.now() - start < 150, 'refresh must not block');

    await waitFor(() => decorator.getActiveMatchInfo(added[1].id));
    assert.ok(decorator.getActiveMatchInfo(added[0].id).error);
    assert.equal(decorator.getActiveMatchInfo(added[1].id).count, 1);
  });

  it('retries a timed-out pattern only after it is re-enabled', async () => {
    const { store, decorator, added } = await setup(EVIL_TEXT, EVIL);
    const id = added[0].id;
    let runs = 0;
    const run = decorator.regexRunner.run.bind(decorator.regexRunner);
    decorator.regexRunner.run = (...args) => {
      runs += 1;
      return run(...args);
    };
    const refresh = async () => {
      decorator.refreshAllEditors();
      await decorator.searchQueue;
    };

    await refresh();
    await refresh();
    assert.equal(runs, 1);

    await store.update(id, { enabled: false });
    await refresh();
    await store.update(id, { enabled: true });
    await refresh();
    assert.equal(runs, 2);
  });

  it('discards results of an older refresh', async () => {
    const { editor, store, decorator, added } = await setup('aa bb', { pattern: 'a+', isRegex: true });
    decorator.refreshAllEditors();
    await store.update(added[0].id, { pattern: 'b+' });
    decorator.refreshAllEditors();
    await waitFor(() => decorator.getActiveMatchInfo(added[0].id));
    assert.deepEqual(editor.decorated, [[3, 5]]);
  });
});
