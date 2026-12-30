"use strict";

const vscode = require("vscode");

// Avoid the native directory picker. All presentation actions run through the
// actual UI of the installed VSIX, in a disposable profile.
exports.activate = async context => {
  // Invoke the same window action as the instructor without automating a native macOS menu.
  if (process.env.PRESENTER_LAYOUT === "two-screen") {
    const detach = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 1000);
    detach.text = "Detach test PDF";
    detach.command = "smoke.detachStudent";
    context.subscriptions.push(detach, vscode.commands.registerCommand(detach.command, async () => {
      await vscode.commands.executeCommand("workbench.action.focusSecondEditorGroup");
      const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
      if (!tab?.label.startsWith("Student PDF:")) throw new Error("Expected the student PDF in group two");
      await vscode.commands.executeCommand("workbench.action.moveEditorToNewWindow");
    }));
    detach.show();
  }
  const extension = vscode.extensions.getExtension("pat-lego.vs-code-marp-presentation");
  if (!extension || extension.packageJSON.version !== process.env.PRESENTER_VERSION) {
    throw new Error("Expected the packaged Course Presenter in the isolated profile.");
  }
  const { courseProvider } = await extension.activate();
  courseProvider.manifestPath = process.env.PRESENTER_MANIFEST;
  await vscode.commands.executeCommand("workbench.action.closeAuxiliaryBar");
  await vscode.commands.executeCommand("marpCourse.navigator.focus");
};
