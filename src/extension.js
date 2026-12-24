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
    body { font: 14px system-ui, -apple-system, sans-serif; padding: 1.5rem; line-height: 1.55; color: var(--vscode-foreground); background: var(--vscode-editor-background); }
    .shell { max-width: 980px; margin: 0 auto; }
    .eyebrow { color: var(--vscode-textLink-foreground); font-size: .72rem; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; }
    h1 { font-size: 1.45rem; line-height: 1.2; margin: .25rem 0 .3rem; }
    h2 { font-size: .88rem; letter-spacing: .04em; margin: 0 0 .5rem; text-transform: uppercase; }
    .subtle { color: var(--vscode-descriptionForeground); }
    #metadata { margin: 0 0 1.4rem; color: var(--vscode-descriptionForeground); }
    #demo, #note-card { border: 1px solid var(--vscode-panel-border); border-radius: 8px; padding: 1rem; margin-bottom: 1rem; background: var(--vscode-sideBar-background); }
    #demo { border-left: 3px solid var(--vscode-charts-green); }
    #demo-lines { white-space: pre-wrap; color: var(--vscode-descriptionForeground); font-size: .88rem; }
    #demo-output { white-space: pre-wrap; overflow: auto; max-height: 14rem; font: .78rem ui-monospace, SFMono-Regular, monospace; background: var(--vscode-terminal-background); color: var(--vscode-terminal-foreground); border-radius: 5px; padding: .75rem; margin: .8rem 0 0; }
    .slide-header { display: flex; justify-content: space-between; align-items: baseline; gap: 1rem; margin-bottom: .5rem; }
    #progress { color: var(--vscode-descriptionForeground); font-size: .82rem; font-weight: 600; }
    #demo-status { color: var(--vscode-charts-green); font-size: .78rem; font-weight: 600; }
    .progress-track { height: 4px; overflow: hidden; border-radius: 99px; background: var(--vscode-progressBar-background); opacity: .35; margin-bottom: 1rem; }
    #progress-fill { height: 100%; width: 0; background: var(--vscode-progressBar-background); transition: width .15s ease; }
    #note { white-space: pre-wrap; border-left: 3px solid var(--vscode-textLink-foreground); padding: 1.1rem 1.2rem; min-height: 12rem; font-size: 1.02rem; }
    .controls { display: flex; flex-wrap: wrap; gap: .55rem; margin-top: 1rem; }
    button { border: 1px solid var(--vscode-button-border, transparent); border-radius: 5px; padding: .5rem .9rem; color: var(--vscode-button-foreground); background: var(--vscode-button-background); cursor: pointer; font-weight: 600; }
    button:hover { background: var(--vscode-button-hoverBackground); }
    button.secondary { color: var(--vscode-foreground); background: var(--vscode-button-secondaryBackground); }
    button.secondary:hover { background: var(--vscode-button-secondaryHoverBackground); }
    button:disabled { opacity: .6; cursor: default; }
    .hint { color: var(--vscode-descriptionForeground); font-size: .82rem; margin-top: 1rem; }
  </style>
</head>
<body>
<main class="shell">
  <div class="eyebrow">Course Presenter</div>
  <h1>Instructor notes</h1>
  <div id="metadata" class="subtle"></div>
  <div id="demo">
    <h2>Demo setup</h2>
    <div id="demo-lines"></div>
    <div class="controls"><button id="run-demo">Start demo</button><span id="demo-status" class="subtle"></span></div>
    <pre id="demo-output" hidden></pre>
  </div>
  <div class="slide-header"><span id="progress"></span><span id="demo-status-inline" class="subtle"></span></div>
  <div class="progress-track"><div id="progress-fill"></div></div>
  <section id="note-card"><div id="note"></div></section>
  <div class="controls">
    <button id="previous" class="secondary">Previous slide</button>
    <button id="next">Next slide</button>
  </div>
  <div class="hint">The PDF view follows this slide. Notes are English-only and are not part of the student deck.</div>
</main>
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
    const demoStatus = document.getElementById('demo-status');
    const progress = document.getElementById('progress');
    const progressFill = document.getElementById('progress-fill');
    const note = document.getElementById('note');
    metadata.textContent = context.header || 'Direct presentation';
    demoLines.textContent = (context.demoLines || []).join('\\n');
    if (!context.hasDemo) demo.remove();
    function render(nextIndex) {
      index = Math.max(0, Math.min(nextIndex, notes.length - 1));
      progress.textContent = 'Slide ' + (index + 1) + ' of ' + notes.length;
      progressFill.style.width = (((index + 1) / notes.length) * 100) + '%';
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
        demoStatus.textContent = event.data.running ? 'Running' : event.data.label;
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

function findCourseManifest(rootPath) {
  const direct = path.join(rootPath, "course.json");
  if (fs.existsSync(direct)) return direct;
  for (const entry of fs.readdirSync(rootPath, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const candidate = path.join(rootPath, entry.name, "course.json");
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

function sidebarHtml(webview) {
  const token = nonce();
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${token}';">
  <style>
    body { font: 13px system-ui, -apple-system, sans-serif; padding: 12px; color: var(--vscode-foreground); background: var(--vscode-sideBar-background); }
    .brand { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; }
    .brand-mark { width: 24px; height: 24px; border: 1px solid var(--vscode-textLink-foreground); border-radius: 6px; display: grid; place-items: center; color: var(--vscode-textLink-foreground); font-weight: 800; }
    h1 { font-size: 1.05rem; margin: 0; }
    h2 { font-size: .78rem; margin: 16px 0 6px; text-transform: uppercase; letter-spacing: .08em; color: var(--vscode-descriptionForeground); }
    p { line-height: 1.45; }
    .muted { color: var(--vscode-descriptionForeground); }
    .path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .78rem; }
    .field { display: grid; gap: 5px; margin-top: 12px; }
    label { color: var(--vscode-descriptionForeground); font-size: .78rem; font-weight: 600; }
    input, button { box-sizing: border-box; width: 100%; margin: 0; padding: 7px 8px; border-radius: 5px; font: inherit; }
    input { color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); }
    input:focus { outline: 1px solid var(--vscode-focusBorder); }
    button { border: 1px solid var(--vscode-button-border, transparent); color: var(--vscode-button-foreground); background: var(--vscode-button-background); cursor: pointer; font-weight: 600; }
    button:hover { background: var(--vscode-button-hoverBackground); }
    button.secondary { color: var(--vscode-foreground); background: var(--vscode-button-secondaryBackground); }
    button.secondary:hover { background: var(--vscode-button-secondaryHoverBackground); }
    .actions { display: grid; gap: 6px; margin-top: 10px; }
    .card { border: 1px solid var(--vscode-panel-border); border-radius: 7px; padding: 10px; margin-top: 14px; background: var(--vscode-editor-background); }
    .week-title { font-size: .97rem; font-weight: 700; line-height: 1.35; }
    .objective { border-left: 2px solid var(--vscode-textLink-foreground); padding-left: 8px; margin: 10px 0 12px; }
    .resource { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 7px; padding: 7px 0; border-top: 1px solid var(--vscode-panel-border); }
    .resource-label { font-size: .84rem; }
    .resource button { width: auto; padding: 5px 8px; }
    .status { margin-top: 10px; padding: 7px 8px; border-radius: 5px; background: var(--vscode-textBlockQuote-background); color: var(--vscode-descriptionForeground); }
    #objective { white-space: pre-wrap; }
  </style>
</head>
<body>
  <div class="brand"><div class="brand-mark">C</div><h1>Course Presenter</h1></div>
  <p class="muted">Resolve a course coordinate into the presentation, resources and demo for today’s class.</p>
  <h2>Course root</h2>
  <button id="set-root" class="secondary">Choose cloned courses folder</button>
  <div id="manifest" class="muted path"></div>
  <div class="field"><label for="coordinate">Course coordinate</label><input id="coordinate" placeholder="INF1099:week-03:fr" aria-label="Course coordinate"></div>
  <div class="actions"><button id="load">Load weekly plan</button></div>
  <div id="card" class="card" hidden>
    <div id="header" class="week-title"></div>
    <p id="objective" class="objective"></p>
    <div class="resource" id="presentation-row"><span class="resource-label">Presentation</span><button id="present">Present</button></div>
    <div class="resource" id="lab-row"><span class="resource-label">Lab</span><button id="lab">Open lab</button></div>
    <div class="resource" id="quiz-row"><span class="resource-label">Quiz</span><button id="quiz">Open quiz</button></div>
    <div class="resource" id="demo-row"><span class="resource-label">Demo</span><button id="demo">Start demo</button></div>
  </div>
  <div id="status" class="status" hidden></div>
  <script nonce="${token}">
    const vscode = acquireVsCodeApi();
    const coordinate = document.getElementById('coordinate');
    const card = document.getElementById('card');
    const status = document.getElementById('status');
    const manifest = document.getElementById('manifest');
    const rows = { lab: document.getElementById('lab-row'), quiz: document.getElementById('quiz-row'), demo: document.getElementById('demo-row') };
    document.getElementById('set-root').addEventListener('click', () => vscode.postMessage({ type: 'setRoot' }));
    document.getElementById('load').addEventListener('click', () => vscode.postMessage({ type: 'load', coordinate: coordinate.value }));
    coordinate.addEventListener('keydown', (event) => { if (event.key === 'Enter') vscode.postMessage({ type: 'load', coordinate: coordinate.value }); });
    document.getElementById('present').addEventListener('click', () => vscode.postMessage({ type: 'present' }));
    document.getElementById('lab').addEventListener('click', () => vscode.postMessage({ type: 'openResource', resource: 'lab' }));
    document.getElementById('quiz').addEventListener('click', () => vscode.postMessage({ type: 'openResource', resource: 'quiz' }));
    document.getElementById('demo').addEventListener('click', () => vscode.postMessage({ type: 'demo' }));
    window.addEventListener('message', (event) => {
      const data = event.data || {};
      if (data.type !== 'state') return;
      manifest.textContent = data.manifest || 'No course root selected';
      status.textContent = data.status || '';
      status.hidden = !data.status;
      if (!data.resolved) { card.hidden = true; return; }
      card.hidden = false;
      document.getElementById('header').textContent = data.resolved.header;
      document.getElementById('objective').textContent = data.resolved.objective || 'Objective not listed in the manifest.';
      for (const key of Object.keys(rows)) {
        const available = Boolean(data.resolved[key]);
        rows[key].querySelector('span').textContent = key[0].toUpperCase() + key.slice(1) + ': ' + (available ? 'available' : 'not applicable');
        rows[key].querySelector('button').hidden = !available;
      }
    });
  </script>
</body>
</html>`;
}

class CourseNavigatorProvider {
  constructor(context) {
    this.context = context;
    this.view = undefined;
    this.manifestPath = context.workspaceState.get("marpPresentation.courseManifest");
    this.current = undefined;
  }

  resolveWebviewView(webviewView) {
    this.view = webviewView;
    webviewView.webview.options = { enableScripts: true };
    webviewView.webview.html = sidebarHtml(webviewView.webview);
    webviewView.webview.onDidReceiveMessage((message) => this.handleMessage(message));
    this.sendState();
  }

  sendState(status = "") {
    const resolved = this.current && {
      header: `${this.current.resolved.courseId} · Week ${this.current.resolved.weekKey} · ${this.current.resolved.language.toUpperCase()} · ${this.current.resolved.title}`,
      objective: this.current.resolved.objective,
      presentation: true,
      lab: Boolean(this.current.resolved.lab),
      quiz: Boolean(this.current.resolved.quiz),
      demo: Boolean(this.current.resolved.demo),
    };
    this.view?.webview.postMessage({
      type: "state",
      manifest: this.manifestPath ? path.dirname(this.manifestPath) : "No course root selected",
      resolved,
      status,
    });
  }

  async chooseCourseRoot() {
    const selection = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectMany: false, openLabel: "Use course root" });
    if (!selection || !selection[0]) return;
    const manifestPath = findCourseManifest(selection[0].fsPath);
    if (!manifestPath) {
      vscode.window.showErrorMessage("No course.json was found at that folder or one level below it.");
      return;
    }
    this.manifestPath = manifestPath;
    await this.context.workspaceState.update("marpPresentation.courseManifest", manifestPath);
    this.sendState("Course root saved.");
  }

  async getManifestPath() {
    if (this.manifestPath && fs.existsSync(this.manifestPath)) return this.manifestPath;
    const roots = vscode.workspace.workspaceFolders || [];
    for (const root of roots) {
      const found = findCourseManifest(root.uri.fsPath);
      if (found) {
        this.manifestPath = found;
        await this.context.workspaceState.update("marpPresentation.courseManifest", found);
        return found;
      }
    }
    return undefined;
  }

  async loadCoordinate(coordinate) {
    const manifestPath = await this.getManifestPath();
    if (!manifestPath) {
      this.sendState("Set the course root first.");
      vscode.window.showErrorMessage("Select the cloned courses root with Set course root.");
      return;
    }
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      const resolved = resolveCourseCoordinate(manifest, coordinate);
      const manifestRoot = path.dirname(manifestPath);
      const pdfPath = resolveManifestPath(manifestRoot, resolved.presentation.pdf);
      const instructorPath = resolveManifestPath(manifestRoot, resolved.presentation.instructor);
      if (!fs.existsSync(pdfPath)) throw new Error(`Student PDF not found: ${resolved.presentation.pdf}`);
      if (!fs.existsSync(instructorPath)) throw new Error(`Instructor deck not found: ${resolved.presentation.instructor}`);
      this.current = { manifestPath, manifestRoot, resolved, pdfPath, instructorPath };
      this.sendState("Week loaded. Choose Presentation, Lab, Quiz or Demo.");
    } catch (error) {
      this.current = undefined;
      this.sendState(`Could not load ${coordinate}: ${error.message}`);
      vscode.window.showErrorMessage(`Could not load ${coordinate}: ${error.message}`);
    }
  }

  presentCurrent(startDemo = false) {
    if (!this.current) return;
    openLinkedPresenter({
      pdfPath: this.current.pdfPath,
      instructorPath: this.current.instructorPath,
      title: `${this.current.resolved.courseId} Week ${this.current.resolved.weekKey} ${this.current.resolved.language.toUpperCase()}`,
      resolved: this.current.resolved,
      manifestRoot: this.current.manifestRoot,
    });
    if (startDemo) runDemo();
  }

  async openResource(resource) {
    if (!this.current || !this.current.resolved[resource]) return;
    try {
      const resourcePath = resolveManifestPath(this.current.manifestRoot, this.current.resolved[resource]);
      const document = await vscode.workspace.openTextDocument(resourcePath);
      await vscode.window.showTextDocument(document, vscode.ViewColumn.One);
    } catch (error) {
      vscode.window.showErrorMessage(`Could not open ${resource}: ${error.message}`);
    }
  }

  async handleMessage(message) {
    if (!message) return;
    if (message.type === "setRoot") return this.chooseCourseRoot();
    if (message.type === "load") return this.loadCoordinate(message.coordinate);
    if (message.type === "present") return this.presentCurrent(false);
    if (message.type === "demo") return this.presentCurrent(true);
    if (message.type === "openResource") return this.openResource(message.resource);
  }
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
  const courseProvider = new CourseNavigatorProvider(context);
  context.subscriptions.push(vscode.window.registerWebviewViewProvider("marpCourse.navigator", courseProvider));
  context.subscriptions.push(vscode.commands.registerCommand("marpPresentation.openPresenter", openPresenter));
  context.subscriptions.push(vscode.commands.registerCommand("marpPresentation.openCourse", openCourseCoordinate));
  context.subscriptions.push(vscode.commands.registerCommand("marpPresentation.setCourseRoot", () => courseProvider.chooseCourseRoot()));
}

function deactivate() {
  closeSession();
}

module.exports = { activate, deactivate };
