'use strict';

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const { createContext } = require('./helpers/vscodeMock');
const { HighlightStore } = require('../store');

const patterns = (store) => store.getAll().map((item) => item.pattern);

describe('store shared by two windows', () => {
  it('keeps items added by the other window', async () => {
    const context = createContext();
    const a = new HighlightStore(context);
    const b = new HighlightStore(context);

    await a.add('fromA');
    const added = await b.add('fromB');

    assert.deepEqual(patterns(new HighlightStore(context)), ['fromA', 'fromB']);
    assert.notEqual(added.color, b.getAll()[0].color);
  });

  it('keeps unrelated changes when updating and removing', async () => {
    const context = createContext();
    const a = new HighlightStore(context);
    const first = await a.add('first');
    const second = await a.add('second');
    const b = new HighlightStore(context);

    await a.update(first.id, { enabled: false });
    await b.update(second.id, { caseSensitive: true });
    await a.add('third');
    await b.remove(second.id);

    const stored = new HighlightStore(context);
    assert.deepEqual(patterns(stored), ['first', 'third']);
    assert.equal(stored.getById(first.id)?.enabled, false);
  });

  it('does not bring back an item the other window removed', async () => {
    const context = createContext();
    const a = new HighlightStore(context);
    const item = await a.add('gone');
    const b = new HighlightStore(context);

    await a.remove(item.id);

    assert.equal(await b.update(item.id, { enabled: false }), undefined);
    assert.deepEqual(patterns(b), []);
  });

  it('sync notifies only when storage changed', async () => {
    const context = createContext();
    const a = new HighlightStore(context);
    const b = new HighlightStore(context);
    let events = 0;
    b.onDidChange(() => {
      events += 1;
    });

    b.sync();
    assert.equal(events, 0);
    await a.add('x');
    b.sync();
    assert.equal(events, 1);
    assert.deepEqual(patterns(b), ['x']);
  });
});
