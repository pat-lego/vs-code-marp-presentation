"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const vscode = require("vscode");
const {
  buildDemoInstructions,
  clampSlideIndex,
  escapeHtml,
  extractNotesBySlide,
  resolveCourseCoordinate,
  resolveDemoSteps,
  resolveManifestPath,
} = require("./core");

let session;

function nonce() {
  return Math.random().toString(36).slice(2);
}

function makePdfUri(webview, pdfPath) {
  return webview.asWebviewUri(vscode.Uri.file(pdfPath)).toString();
}

function presentationHtml(webview, pdfPath) {
  const pdfUri = escapeHtml(makePdfUri(webview, pdfPath));
  const token = nonce();
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${webview.cspSource}; style-src 'unsafe-inline'; script-src 'nonce-${token}';">
  <style>
    html, body, iframe { width: 100%; height: 100%; margin: 0; border: 0; background: #202020; }
  </style>
</head>
<body>
  <iframe id="pdf" title="Student presentation PDF" src="${pdfUri}#page=1&zoom=page-fit"></iframe>
  <script nonce="${token}">
    const pdf = document.getElementById('pdf');
    window.addEventListener('message', (event) => {
      if (event.data && event.data.type === 'setPage') {
        pdf.src = ${JSON.stringify(pdfUri)} + '#page=' + (event.data.index + 1) + '&zoom=page-fit';
      }
    });
  </script>
</body>
</html>`;
}

function notesHtml(webview, notesForSlides, context) {
  const token = nonce();
  const serializedNotes = JSON.stringify(notesForSlides).replaceAll("<", "\\u003c");
  const serializedContext = JSON.stringify(context).replaceAll("<", "\\u003c");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${token}';">
  <style>
    :root { color-scheme: light dark; }
    body { font: 15px system-ui; padding: 1.2rem; line-height: 1.5; }
    h1 { font-size: 1.1rem; margin-top: 0; }
    h2 { font-size: .95rem; margin-bottom: .35rem; }
    #metadata, #demo { border: 1px solid #6666; border-radius: .35rem; padding: .65rem; margin-bottom: 1rem; }
    #progress { color: #888; margin-bottom: 1rem; }
    #note { white-space: pre-wrap; border-left: 3px solid #4da3ff; padding-left: 1rem; min-height: 12rem; }
    #demo-lines { white-space: pre-wrap; color: #aaa; font-size: .85rem; }
    #demo-output { white-space: pre-wrap; overflow: auto; max-height: 14rem; font-size: .78rem; background: #1118; padding: .6rem; }
    .controls { display: flex; flex-wrap: wrap; gap: .6rem; margin-top: 1rem; }
    button { padding: .45rem .8rem; }
    .hint { color: #888; font-size: .85rem; margin-top: 1rem; }
  </style>
</head>
<body>
  <h1>Instructor notes</h1>
  <div id="metadata"></div>
  <div id="demo">
    <h2>Demo setup</h2>
    <div id="demo-lines"></div>
    <div class="controls"><button id="run-demo">Start demo</button></div>
    <pre id="demo-output" hidden></pre>
  </div>
  <div id="progress"></div>
  <div id="note"></div>
  <div class="controls">
    <button id="previous">Previous</button>
    <button id="next">Next</button>
  </div>
  <div class="hint">The PDF view follows this slide. Notes are English-only and are not part of the student deck.</div>
  <script nonce="${token}">
    const notes = ${serializedNotes};
    const context = ${serializedContext};
    const vscode = acquireVsCodeApi();
    let index = 0;
    const metadata = document.getElementById('metadata');
    const demo = document.getElementById('demo');
    const demoLines = document.getElementById('demo-lines');
    const demoOutput = document.getElementById('demo-output');
    const runDemoButton = document.getElementById('run-demo');
    const progress = document.getElementById('progress');
    const note = document.getElementById('note');
    metadata.textContent = context.header || 'Direct presentation';
    demoLines.textContent = (context.demoLines || []).join('\\n');
    if (!context.hasDemo) demo.remove();
    function render(nextIndex) {
      index = Math.max(0, Math.min(nextIndex, notes.length - 1));
      progress.textContent = 'Slide ' + (index + 1) + ' of ' + notes.length;
      note.textContent = notes[index] || 'No speaker note was found for this slide.';
      vscode.postMessage({ type: 'setIndex', index });
    }
    document.getElementById('previous').addEventListener('click', () => render(index - 1));
    document.getElementById('next').addEventListener('click', () => render(index + 1));
    runDemoButton.addEventListener('click', () => {
      runDemoButton.disabled = true;
      vscode.postMessage({ type: 'runDemo' });
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowLeft') render(index - 1);
      if (event.key === 'ArrowRight' || event.key === ' ') render(index + 1);
    });
    window.addEventListener('message', (event) => {
      if (!event.data) return;
      if (event.data.type === 'setIndex') render(event.data.index);
      if (event.data.type === 'demoOutput') {
        demoOutput.hidden = false;
        demoOutput.textContent += event.data.text;
      }
      if (event.data.type === 'demoStatus') {
        runDemoButton.textContent = event.data.label;
        runDemoButton.disabled = event.data.running;
      }
    });
    render(0);
  </script>
</body>
</html>`;
}

function sendDemoMessage(message) {
  if (session && session.notesPanel) session.notesPanel.webview.postMessage(message);
}

function updateViews(index) {
  if (!session) return;
  session.currentIndex = clampSlideIndex(index, session.notes.length);
  if (session.presentationPanel) {
    session.presentationPanel.webview.postMessage({ type: "setPage", index: session.currentIndex });
  }
  if (session.notesPanel) {
    session.notesPanel.webview.postMessage({ type: "setIndex", index: session.currentIndex });
  }
}

async function chooseFile(title, extensions) {
  const selection = await vscode.window.showOpenDialog({
    canSelectMany: false,
    openLabel: "Select",
    title,
    filters: { Files: extensions },
  });
  return selection && selection[0] ? selection[0] : undefined;
}

function runCommand(step, cwd, outputChannel) {
  return new Promise((resolve, reject) => {
    outputChannel.appendLine(`$ ${step.program} ${step.args.join(" ")}`);
    sendDemoMessage({ type: "demoOutput", text: `\n$ ${step.program} ${step.args.join(" ")}\n` });
    const child = spawn(step.program, step.args, { cwd, shell: false, windowsHide: true });
    const forward = (chunk) => {
      const text = String(chunk);
      outputChannel.append(text);
      sendDemoMessage({ type: "demoOutput", text });
    };
    child.stdout.on("data", forward);
    child.stderr.on("data", forward);
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Demo step exited with code ${code}`));
    });
  });
}

async function runDemo() {
  if (!session || !session.resolved || session.demoRunning) return;
  const steps = resolveDemoSteps(session.resolved.demo, process.platform);
  if (!steps.length) return;
  session.demoRunning = true;
  const output = vscode.window.createOutputChannel(`Marp demo: ${session.resolved.courseId}:${session.resolved.weekKey}`);
  output.show(true);
  sendDemoMessage({ type: "demoStatus", running: true, label: "Demo running..." });
  try {
    for (const step of steps) {
      await runCommand(step, session.manifestRoot, output);
    }
    sendDemoMessage({ type: "demoStatus", running: false, label: "Demo complete" });
  } catch (error) {
    output.appendLine(`\n${error.message}`);
    sendDemoMessage({ type: "demoOutput", text: `\nERROR: ${error.message}\n` });
    sendDemoMessage({ type: "demoStatus", running: false, label: "Demo failed — see output" });
    vscode.window.showErrorMessage(`Demo failed: ${error.message}`);
  } finally {
    session.demoRunning = false;
  }
}

function closeSession() {
  if (!session) return;
  const current = session;
  session = undefined;
  if (current.presentationPanel) current.presentationPanel.dispose();
  if (current.notesPanel) current.notesPanel.dispose();
}

function openLinkedPresenter({ pdfPath, instructorPath, title, resolved, manifestRoot }) {
  let notes;
  try {
    notes = extractNotesBySlide(fs.readFileSync(instructorPath, "utf8"));
  } catch (error) {
    vscode.window.showErrorMessage(`Could not read instructor deck: ${error.message}`);
    return;
  }
  if (!notes.length || notes.some((note) => !note)) {
    vscode.window.showErrorMessage("Every instructor slide must contain Marp speaker notes.");
    return;
  }
  closeSession();
  const demoLines = resolved ? buildDemoInstructions(resolved.demo, process.platform) : ["Direct file mode: no course demo is configured."];
  session = {
    notes,
    resolved,
    manifestRoot,
    currentIndex: 0,
    demoRunning: false,
  };
  const header = resolved
    ? `${resolved.courseId} · Week ${resolved.weekKey} · ${resolved.language.toUpperCase()} · ${resolved.title}`
    : "Direct file presentation";
  session.presentationPanel = vscode.window.createWebviewPanel(
    "marpStudentPresentation",
    `Student PDF: ${title}`,
    vscode.ViewColumn.Two,
    { enableScripts: true, retainContextWhenHidden: true },
  );
  session.notesPanel = vscode.window.createWebviewPanel(
    "marpInstructorNotes",
    "Instructor Notes",
    vscode.ViewColumn.One,
    { enableScripts: true, retainContextWhenHidden: true },
  );
  session.presentationPanel.webview.html = presentationHtml(session.presentationPanel.webview, pdfPath);
  session.notesPanel.webview.html = notesHtml(session.notesPanel.webview, notes, {
    header,
    hasDemo: Boolean(resolved && resolved.demo),
    demoLines,
  });
  session.notesPanel.webview.onDidReceiveMessage((message) => {
    if (message && message.type === "setIndex") updateViews(message.index);
    if (message && message.type === "runDemo") runDemo();
  });
  session.notesPanel.onDidDispose(() => closeSession());
  session.presentationPanel.onDidDispose(() => {
    if (session) session.presentationPanel = undefined;
  });
}

async function openPresenter() {
  const pdfUri = await chooseFile("Select the student PDF generated by Marp", ["pdf"]);
  if (!pdfUri) return;
  const instructorUri = await chooseFile("Select the instructor Marp deck with notes", ["md"]);
  if (!instructorUri) return;
  openLinkedPresenter({
    pdfPath: pdfUri.fsPath,
    instructorPath: instructorUri.fsPath,
    title: path.basename(pdfUri.fsPath),
  });
}

async function openCourseCoordinate() {
  const manifestUri = await chooseFile("Select a course.json manifest", ["json"]);
  if (!manifestUri) return;
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestUri.fsPath, "utf8"));
  } catch (error) {
    vscode.window.showErrorMessage(`Could not read course manifest: ${error.message}`);
    return;
  }
  const defaultCoordinate = `${typeof manifest.course === "object" ? manifest.course.id : manifest.course || "course"}:week-01`;
  const coordinate = await vscode.window.showInputBox({
    prompt: "Enter a course coordinate",
    placeHolder: "INF1099:week-03 or INF1099:week-03:fr",
    value: defaultCoordinate,
  });
  if (!coordinate) return;
  const language = coordinate.split(":").length === 3
    ? undefined
    : await vscode.window.showQuickPick([
      { label: "English", value: "en" },
      { label: "Français", value: "fr" },
    ], { placeHolder: "Choose the student presentation language" }).then((item) => item && item.value);
  if (!language && coordinate.split(":").length !== 3) return;
  try {
    const resolved = resolveCourseCoordinate(manifest, coordinate, language);
    const manifestRoot = path.dirname(manifestUri.fsPath);
    const pdfPath = resolveManifestPath(manifestRoot, resolved.presentation.pdf);
    const instructorPath = resolveManifestPath(manifestRoot, resolved.presentation.instructor);
    if (!fs.existsSync(pdfPath)) throw new Error(`Student PDF not found: ${resolved.presentation.pdf}`);
    if (!fs.existsSync(instructorPath)) throw new Error(`Instructor deck not found: ${resolved.presentation.instructor}`);
    openLinkedPresenter({
      pdfPath,
      instructorPath,
      title: `${resolved.courseId} Week ${resolved.weekKey} ${resolved.language.toUpperCase()}`,
      resolved,
      manifestRoot,
    });
  } catch (error) {
    vscode.window.showErrorMessage(`Could not resolve ${coordinate}: ${error.message}`);
  }
}

function activate(context) {
  context.subscriptions.push(vscode.commands.registerCommand("marpPresentation.openPresenter", openPresenter));
  context.subscriptions.push(vscode.commands.registerCommand("marpPresentation.openCourse", openCourseCoordinate));
}

function deactivate() {
  closeSession();
}

module.exports = { activate, deactivate };
