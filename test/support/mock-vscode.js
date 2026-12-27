"use strict";

const path = require("node:path");

class Disposable {
  constructor(dispose = () => {}) {
    this.dispose = dispose;
  }
}

class EventEmitter {
  constructor() {
    this.listeners = new Set();
    this.event = (listener) => {
      this.listeners.add(listener);
      return new Disposable(() => this.listeners.delete(listener));
    };
  }

  fire(value) {
    for (const listener of this.listeners) listener(value);
  }
}

class MockWebview {
  constructor() {
    this.html = "";
    this.options = {};
    this.messages = [];
    this.messageListeners = new Set();
  }

  asWebviewUri(uri) {
    return `mock-webview://${encodeURIComponent(uri.fsPath)}`;
  }

  postMessage(message) {
    this.messages.push(message);
    return Promise.resolve(true);
  }

  onDidReceiveMessage(listener) {
    this.messageListeners.add(listener);
    return new Disposable(() => this.messageListeners.delete(listener));
  }

  async receiveMessage(message) {
    for (const listener of this.messageListeners) await listener(message);
  }
}

class MockWebviewPanel {
  constructor(viewType, title, viewColumn, options) {
    this.viewType = viewType;
    this.title = title;
    this.viewColumn = viewColumn;
    this.options = options;
    this.webview = new MockWebview();
    this.disposed = false;
    this.disposeListeners = new Set();
  }

  onDidDispose(listener) {
    this.disposeListeners.add(listener);
    return new Disposable(() => this.disposeListeners.delete(listener));
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const listener of this.disposeListeners) listener();
  }
}

class MockTerminal {
  constructor(options) {
    this.name = options.name;
    this.pty = options.pty;
    this.showCount = 0;
    this.output = "";
    this.pty.onDidWrite(text => { this.output += text; });
    queueMicrotask(() => this.pty.open());
  }

  show() {
    this.showCount += 1;
  }
}

class MockWorkspaceState {
  constructor(initial = {}) {
    this.values = new Map(Object.entries(initial));
  }

  get(key, fallback) {
    return this.values.has(key) ? this.values.get(key) : fallback;
  }

  async update(key, value) {
    this.values.set(key, value);
  }
}

function createMockVscode() {
  const state = {
    commands: [],
    commandHandlers: new Map(),
    layoutCommands: [],
    panels: [],
    terminals: [],
    opened: [],
    documents: [],
    spawned: [],
    errors: [],
    providers: new Map(),
  };

  const vscode = {
    EventEmitter,
    Range: class { constructor(line) { this.line = line; } },
    env: { openExternal: uri => state.opened.push(uri) },
    Uri: {
      parse: value => value,
      file: (fsPath) => ({ fsPath: path.resolve(fsPath), toString: () => path.resolve(fsPath) }),
    },
    ViewColumn: { One: 1, Two: 2 },
    window: {
      createWebviewPanel: (viewType, title, viewColumn, options) => {
        const panel = new MockWebviewPanel(viewType, title, viewColumn, options);
        state.panels.push(panel);
        return panel;
      },
      createTerminal: (options) => {
        const terminal = new MockTerminal(options);
        state.terminals.push(terminal);
        return terminal;
      },
      registerWebviewViewProvider: (id, provider) => {
        state.providers.set(id, provider);
        return new Disposable();
      },
      showErrorMessage: (message) => {
        state.errors.push(message);
        return Promise.resolve(undefined);
      },
      showOpenDialog: async () => undefined,
      showInputBox: async () => undefined,
      showQuickPick: async () => undefined,
      openTextDocument: async (filePath) => ({ uri: { fsPath: filePath } }),
      showTextDocument: async (doc, options) => state.documents.push({ doc, options }),
    },
    commands: {
      registerCommand: (name, handler) => {
        state.commands.push(name);
        state.commandHandlers.set(name, handler);
        return new Disposable(() => state.commandHandlers.delete(name));
      },
      executeCommand: async (name, ...args) => {
        state.layoutCommands.push({ name, args });
        return undefined;
      },
    },
    workspace: {
      openTextDocument: async uri => ({ uri, getText: () => require("node:fs").readFileSync(uri.fsPath, "utf8") }),
      workspaceFolders: [],
    },
    __state: state,
    __createContext: (initialState) => ({
      subscriptions: [],
      workspaceState: new MockWorkspaceState(initialState),
    }),
    __createWebviewView: () => ({ webview: new MockWebview() }),
  };

  return vscode;
}

module.exports = {
  createMockVscode,
  MockWorkspaceState,
};
