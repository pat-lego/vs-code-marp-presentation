"use strict";

const { EventEmitter } = require("node:events");
const Module = require("node:module");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const extensionPath = path.resolve(__dirname, "../../src/extension.js");

/** Load the extension while replacing VS Code and child-process boundaries. */
function loadExtensionWithMock(vscode, spawn = undefined) {
  const originalLoad = Module._load;
  delete require.cache[extensionPath];
  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === "vscode") return vscode;
    if (request === "node:child_process" && spawn) return { spawn };
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    return require(extensionPath);
  } finally {
    Module._load = originalLoad;
  }
}

/** Execute generated instructor HTML in a DOM and capture outbound messages. */
function executeNotesWebview(panel, onMessage = undefined) {
  const outbound = [];
  const dom = new JSDOM(panel.webview.html, {
    runScripts: "dangerously",
    pretendToBeVisual: true,
    beforeParse(window) {
      window.acquireVsCodeApi = () => ({
        postMessage: (message) => {
          outbound.push(message);
          if (onMessage) void onMessage(message);
        },
      });
    },
  });
  return { dom, outbound };
}

/** Create a deterministic child-process replacement for demo lifecycle tests. */
function createSuccessfulSpawn(state) {
  return (program, args, options) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.stdin = { writable: false };
    child.kill = () => child.emit("close", 143);
    state.spawned.push({ program, args, options });
    queueMicrotask(() => {
      child.stdout.emit("data", Buffer.from(`mocked ${program} ${args.join(" ")}\n`));
      child.emit("close", 0);
    });
    return child;
  };
}

module.exports = {
  createSuccessfulSpawn,
  executeNotesWebview,
  loadExtensionWithMock,
};
