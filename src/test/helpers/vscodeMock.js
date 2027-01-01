'use strict';

// Minimal stand-in for the `vscode` module, which only exists inside VSCode.
const Module = require('node:module');

class EventEmitter {
  constructor() {
    this.listeners = [];
    this.event = (listener) => {
      this.listeners.push(listener);
      return { dispose() {} };
    };
  }
  fire(value) {
    this.listeners.forEach((listener) => listener(value));
  }
  dispose() {
    this.listeners = [];
  }
}

class Position {
  constructor(offset) {
    this.offset = offset;
  }
  isAfterOrEqual(other) {
    return this.offset >= other.offset;
  }
}

class Range {
  constructor(start, end) {
    this.start = start;
    this.end = end;
  }
}

class Selection extends Range {
  constructor(anchor, active) {
    super(anchor, active);
    this.active = active;
    this.isEmpty = anchor.offset === active.offset;
  }
}

const disposable = () => ({ dispose() {} });
const commands = new Map();
const windowState = new EventEmitter();

const vscode = {
  EventEmitter,
  Range,
  Selection,
  TreeItem: class {},
  MarkdownString: class {
    appendMarkdown() {}
  },
  TreeItemCollapsibleState: {},
  TreeItemCheckboxState: {},
  DecorationRangeBehavior: {},
  OverviewRulerLane: {},
  TextEditorRevealType: {},
  Uri: { parse: (value) => value },
  commands: {
    registerCommand: (name, handler) => {
      commands.set(name, handler);
      return disposable();
    },
  },
  workspace: {
    getConfiguration: () => ({ get: (_key, fallback) => fallback }),
    onDidChangeTextDocument: disposable,
    onDidChangeConfiguration: disposable,
  },
  window: {
    activeTextEditor: undefined,
    visibleTextEditors: [],
    createTreeView: () => ({ onDidChangeCheckboxState: disposable, dispose() {} }),
    createTextEditorDecorationType: disposable,
    onDidChangeActiveTextEditor: disposable,
    onDidChangeVisibleTextEditors: disposable,
    onDidChangeWindowState: windowState.event,
    setStatusBarMessage() {},
  },
};

const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  return request === 'vscode' ? vscode : originalLoad.call(this, request, ...rest);
};

function createContext() {
  const values = new Map();
  return {
    subscriptions: [],
    globalState: {
      get: (key, fallback) => (values.has(key) ? values.get(key) : fallback),
      update: async (key, value) => {
        values.set(key, value);
      },
    },
  };
}

function createEditor(text) {
  return {
    document: {
      version: 1,
      isClosed: false,
      getText: () => text,
      positionAt: (offset) => new Position(offset),
    },
    selection: new Selection(new Position(0), new Position(0)),
    decorated: [],
    setDecorations(_type, ranges) {
      this.decorated = ranges.map((r) => [r.start.offset, r.end.offset]);
    },
    revealRange() {},
  };
}

module.exports = { vscode, commands, windowState, createContext, createEditor };
