"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");
const { JSDOM } = require("jsdom");
const { createMockVscode } = require("./support/mock-vscode");

const extensionPath = path.resolve(__dirname, "../src/extension.js");
const fixtureManifest = path.resolve(__dirname, "fixtures/course/course.json");

function loadExtensionWithMock(vscode) {
  const originalLoad = Module._load;
  delete require.cache[extensionPath];
  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === "vscode") return vscode;
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    return require(extensionPath);
  } finally {
    Module._load = originalLoad;
  }
}

async function loadFixture(extension, vscode, layout) {
  const context = vscode.__createContext({
    "marpPresentation.courseManifest": fixtureManifest,
    "marpPresentation.presentationLayout": layout,
  });
  const api = extension.activate(context);
  const view = vscode.__createWebviewView();
  api.courseProvider.resolveWebviewView(view);
  await api.courseProvider.loadWeek("01", "en", layout);
  await api.courseProvider.presentCurrent(false);
  return { context, api, view };
}

function executeNotesWebview(panel) {
  const outbound = [];
  const dom = new JSDOM(panel.webview.html, {
    runScripts: "dangerously",
    pretendToBeVisual: true,
    beforeParse(window) {
      window.acquireVsCodeApi = () => ({
        postMessage: (message) => outbound.push(message),
      });
    },
  });
  return { dom, outbound };
}

test("UI harness validates one-screen and two-screen panel placement", async () => {
  const vscode = createMockVscode();
  const extension = loadExtensionWithMock(vscode);

  const twoScreen = await loadFixture(extension, vscode, "two-screen");
  let panels = vscode.__state.panels.slice(-2);
  assert.equal(vscode.__state.layoutCommands.at(-1).name, "workbench.action.editorLayoutTwoColumns");
  assert.equal(panels[0].viewType, "marpStudentPresentation");
  assert.equal(panels[0].viewColumn, vscode.ViewColumn.Two);
  assert.equal(panels[1].viewType, "marpInstructorNotes");
  assert.equal(panels[1].viewColumn, vscode.ViewColumn.One);
  assert.equal(twoScreen.api.courseProvider.current.resolved.weekKey, "01");

  await twoScreen.api.courseProvider.presentCurrent(false);
  panels = vscode.__state.panels.slice(-2);
  assert.equal(panels[0].viewColumn, vscode.ViewColumn.Two);

  await twoScreen.api.courseProvider.loadWeek("01", "en", "one-screen");
  await twoScreen.api.courseProvider.presentCurrent(false);
  panels = vscode.__state.panels.slice(-2);
  assert.equal(vscode.__state.layoutCommands.at(-1).name, "workbench.action.editorLayoutTwoRows");
  assert.equal(panels[0].viewType, "marpStudentPresentation");
  assert.equal(panels[0].viewColumn, vscode.ViewColumn.One);
  assert.equal(panels[1].viewType, "marpInstructorNotes");
  assert.equal(panels[1].viewColumn, vscode.ViewColumn.Two);
  assert.equal(twoScreen.api.courseProvider.presentationLayout, "one-screen");

  extension.deactivate();
});

test("UI harness executes Next slide without navigation echoing", async () => {
  const vscode = createMockVscode();
  const extension = loadExtensionWithMock(vscode);
  await loadFixture(extension, vscode, "one-screen");
  const notesPanel = vscode.__state.panels.at(-1);
  const { dom, outbound } = executeNotesWebview(notesPanel);

  assert.equal(dom.window.document.querySelector("#progress").textContent, "Slide 1 of 2");
  dom.window.document.querySelector("#next").click();
  assert.equal(outbound.length, 1);
  assert.equal(outbound[0].type, "setIndex");
  assert.equal(outbound[0].index, 1);
  assert.equal(dom.window.document.querySelector("#progress").textContent, "Slide 2 of 2");

  dom.window.dispatchEvent(new dom.window.MessageEvent("message", { data: { type: "setIndex", index: 1 } }));
  assert.equal(outbound.length, 1);
  assert.match(dom.window.document.querySelector("#note").textContent, /second fixture slide/i);

  dom.window.close();
  extension.deactivate();
});

test("UI fixture is self-contained for contributors and CI", () => {
  assert.equal(fs.existsSync(fixtureManifest), true);
  assert.equal(fs.existsSync(path.resolve(__dirname, "fixtures/course/instructor.md")), true);
  assert.equal(fs.existsSync(path.resolve(__dirname, "fixtures/course/student.pdf")), true);
});
