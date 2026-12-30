"use strict";

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { promisify } = require("node:util");
const { resolveManifestPath } = require("./core");

// Only a manifest-declared directory is eligible. Never package the parent week.
function demoDirectory(root, demo) {
  root = fs.realpathSync(root);
  const folder = resolveManifestPath(root, demo.folder);
  if (folder === root || fs.realpathSync(folder) !== folder || !fs.statSync(folder).isDirectory()) {
    throw new Error("Expected a dedicated demo folder under the course root.");
  }
  return folder;
}

// Use Python's standard library in isolated mode. Never run code inside the student folder to export it.
const zipSource = [
  "import json, pathlib, sys, zipfile",
  "root = pathlib.Path(sys.argv[1]).resolve()",
  "files = json.loads(sys.argv[2])",
  "with zipfile.ZipFile(sys.argv[3], 'x', compression=zipfile.ZIP_DEFLATED) as archive:",
  "    for name in files:",
  "        source = root / name",
  "        if source.resolve() != source or not source.is_relative_to(root) or not source.is_file():",
  "            raise ValueError(name)",
  "        archive.write(source, name)",
  "with zipfile.ZipFile(sys.argv[3]) as archive:",
  "    if archive.namelist() != files or archive.testzip() is not None:",
  "        raise ValueError('Invalid archive')",
].join("\n");

async function exportDemo(root, demo, courseId, destination = path.join(os.homedir(), "Downloads")) {
  const folder = demoDirectory(root, demo);
  const files = demo.files;
  if (!Array.isArray(files) || !files.length || new Set(files).size !== files.length) {
    throw new Error("The demo needs a list of unique student files.");
  }
  for (const name of files) {
    if (!name || /[\\:]/.test(name) || name.split("/").some(s => !s || s === "." || s === "..")) {
      throw new Error("Invalid demo file path.");
    }
    const file = resolveManifestPath(folder, name);
    if (fs.realpathSync(file) !== file || !fs.statSync(file).isFile()) throw new Error("Invalid file " + name);
  }
  const name = (courseId + "-" + demo.id).replace(/[^a-z0-9_-]/gi, "_");
  await fs.promises.mkdir(destination, { recursive: true });
  const temp = await fs.promises.mkdtemp(path.join(os.tmpdir(), "course-zip-"));
  const file = path.join(temp, "demo.zip");
  try {
    const win = process.platform === "win32";
    const execute = promisify(require("node:child_process").execFile);
    await execute(win ? "py" : "python3", [...(win ? ["-3"] : []), "-I", "-c", zipSource,
      folder, JSON.stringify(files), file], { timeout: 60000, windowsHide: true });
    for (let n = 0; ; n++) {
      const target = path.join(destination, name + (n ? " (" + n + ")" : "") + ".zip");
      try {
        await fs.promises.copyFile(file, target, fs.constants.COPYFILE_EXCL);
        return target;
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
      }
    }
  } finally {
    await fs.promises.rm(temp, { recursive: true, force: true });
  }
}

// Replace only the root added by this presenter. Existing user roots stay in place.
function openFolder(vscode, folder, demo, owner) {
  const ws = vscode.workspace;
  const roots = ws.workspaceFolders || [];
  const existing = roots.find(root => root.uri.fsPath === folder);
  if (existing) return vscode.commands.executeCommand("revealInExplorer", existing.uri);
  const old = roots.findIndex(root => root.uri.fsPath === owner.addedFolder && root.name === owner.addedName);
  const uri = vscode.Uri.file(folder);
  const name = "Demo · " + demo.id;
  const listener = ws.onDidChangeWorkspaceFolders(event => {
    if (event.added.some(root => root.uri.fsPath === folder)) {
      listener.dispose();
      vscode.commands.executeCommand("revealInExplorer", uri);
    }
  });
  if (!ws.updateWorkspaceFolders(old < 0 ? roots.length : old, old < 0 ? 0 : 1, { uri, name })) {
    listener.dispose();
    throw new Error("Could not add this demo to the current workspace.");
  }
  owner.addedFolder = folder;
  owner.addedName = name;
}

module.exports = { demoDirectory, exportDemo, openFolder };
