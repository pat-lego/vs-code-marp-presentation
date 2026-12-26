"use strict";

const vscode = require("vscode");

// Avoid the native directory picker. All presentation actions run through the
// actual UI of the installed VSIX, in a disposable profile.
exports.activate = async () => {
  const extension = vscode.extensions.getExtension("pat-lego.vs-code-marp-presentation");
  if (!extension || extension.packageJSON.version !== process.env.PRESENTER_VERSION) {
    throw new Error("Expected the packaged Course Presenter in the isolated profile.");
  }
  const { courseProvider } = await extension.activate();
  courseProvider.manifestPath = process.env.PRESENTER_MANIFEST;
  await vscode.commands.executeCommand("workbench.action.closeAuxiliaryBar");
  await vscode.commands.executeCommand("marpCourse.navigator.focus");
};
