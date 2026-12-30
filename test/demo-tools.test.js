"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const { createMockVscode } = require("./support/mock-vscode");
const { executeNotesWebview, loadExtensionWithMock } = require("./support/extension-harness");
const { demoDirectory, exportDemo, openFolder } = require("../src/demo-tools");
const root = path.resolve(__dirname, "../../courses/INF1099");
const manifest = require(path.join(root, "course.json"));

test("each demo exports only its own allowlist, without overwriting a previous ZIP", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "test export "));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const demos = Object.values(manifest.units).flatMap(u => u.demos);
  for (const demo of demos) {
    const file = await exportDemo(root, demo, "INF1099", dir);
    const names = execFileSync(process.platform === "win32" ? "py" : "python3",
      [...(process.platform === "win32" ? ["-3"] : []), "-c",
       "import json,sys,zipfile;print(json.dumps(zipfile.ZipFile(sys.argv[1]).namelist()))", file]);
    assert.deepEqual(JSON.parse(names), demo.files);
  }
  assert.match(await exportDemo(root, demos[0], "INF1099", dir), / \(1\)\.zip$/);
  assert.throws(() => demoDirectory(root, { folder: ".." }));
  await assert.rejects(exportDemo(root, { ...demos[0], files: ["../secret"] }, "X", dir));
});

test("the selected package, terminal and folder follow the demo picker without closing either panel", async () => {
  const vscode = createMockVscode();
  const extension = loadExtensionWithMock(vscode);
  const context = vscode.__createContext({ "marpPresentation.courseManifest": path.join(root, "course.json") });
  const api = extension.activate(context);
  const sidebar = vscode.__createWebviewView();
  api.courseProvider.resolveWebviewView(sidebar);
  await api.courseProvider.loadWeek("01", "fr", "one-screen");
  await api.courseProvider.presentCurrent();
  const [pdf, notes] = vscode.__state.panels;
  const user = { uri: vscode.Uri.file(root), name: "User folder" };
  const roots = [user];
  let changed;
  Object.assign(vscode.workspace, {
    workspaceFolders: roots,
    onDidChangeWorkspaceFolders(fn) { changed = fn; return { dispose() {} }; },
    updateWorkspaceFolders(start, count, folder) {
      roots.splice(start, count, folder);
      changed({ added: [folder] });
      return true;
    },
  });
  let terminal;
  vscode.window.createTerminal = options => ({ show() { terminal = options.cwd; } });
  const { dom, outbound } = executeNotesWebview(notes, () => {});
  const doc = dom.window.document;
  const picker = doc.querySelector("#demo-select");
  for (const [index, demo] of manifest.units["week-01"].demos.entries()) {
    picker.value = String(index);
    picker.dispatchEvent(new dom.window.Event("change"));
    for (const action of ["workspace", "terminal", "export"]) {
      doc.querySelector('[data-package="' + action + '"]').click();
      const msg = outbound.at(-1);
      assert.equal(msg.demoIndex, index);
      assert.equal(msg.action, action);
      if (action !== "export") await notes.webview.receiveMessage(msg);
    }
    assert.equal(roots.length, 2);
    assert.equal(roots[0], user);
    assert.equal(roots[1].uri.fsPath, path.join(root, demo.folder));
    assert.equal(terminal, roots[1].uri.fsPath);
    assert.equal(vscode.__state.layoutCommands.at(-1).name, "revealInExplorer");
    assert.deepEqual(vscode.__state.panels, [pdf, notes]);
    openFolder(vscode, terminal, demo, {});
    assert.equal(roots.length, 2);
  }
  assert.deepEqual(vscode.__state.errors, []);
  dom.window.close();
  extension.deactivate();
});
