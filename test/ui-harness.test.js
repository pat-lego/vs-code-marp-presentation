"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { createMockVscode } = require("./support/mock-vscode");
const { executeNotesWebview, loadExtensionWithMock } = require("./support/extension-harness");

const fixtureManifest = path.resolve(__dirname, "fixtures/course/course.json");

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

test("Space and Backspace work in both views, respect focus, modifiers, repeats and boundaries", async () => {
  const vscode = createMockVscode();
  const extension = loadExtensionWithMock(vscode);
  await loadFixture(extension, vscode, "one-screen");
  const [pdf, panel] = vscode.__state.panels.slice(-2);
  const { dom, outbound } = executeNotesWebview(panel);
  const doc = dom.window.document;
  const key = (key, opts = {}, target = doc.body) =>
    target.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...opts }));
  key("Backspace");
  key(" ", { repeat: true });
  key(" ", { ctrlKey: true });
  key(" ", {}, doc.body.appendChild(doc.createElement("input")));
  key("Backspace", {}, doc.body.appendChild(doc.createElement("textarea")));
  assert.equal(outbound.length, 0);
  key(" ", {}, doc.querySelector("#previous"));
  key(" ");
  key("Backspace");
  assert.deepEqual(outbound.map(m => m.index), [1, 0]);
  for (const delta of [1, -1]) {
    await pdf.webview.receiveMessage({ type: "navigate", delta });
    assert.equal(panel.webview.messages.at(-1).index, delta > 0 ? 1 : 0);
    assert.equal(pdf.webview.messages.at(-1).index, panel.webview.messages.at(-1).index);
  }
  dom.window.close();
  extension.deactivate();
});
