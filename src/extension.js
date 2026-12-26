"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const vscode = require("vscode");
const {
  clampSlideIndex,
  escapeHtml,
  extractNotesBySlide,
  resolveCourseCoordinate,
  resolveDemoPlan,
  resolveManifestPath,
  resolvePresentationLayout,
} = require("./core");

let session;

function nonce() {
  return Math.random().toString(36).slice(2);
}

function makeWebviewUri(webview, filePath) {
  return webview.asWebviewUri(vscode.Uri.file(filePath)).toString();
}

function makePdfUri(webview, pdfPath) {
  return makeWebviewUri(webview, pdfPath);
}

function presentationHtml(webview, pdfPath) {
  // Inline the renderer and PDF bytes. VS Code webviews do not consistently
  // fetch extension-resource URLs from PDF.js across Electron versions.
  const pdfJsSource = fs.readFileSync(path.join(__dirname, "../media/pdfjs/pdf.min.js"), "utf8")
    .replaceAll("</script", "<\\/script");
  const pdfBase64 = fs.readFileSync(pdfPath).toString("base64");
  const pdfWorkerUri = makeWebviewUri(webview, path.join(__dirname, "../media/pdfjs/pdf.worker.min.js"));
  const token = nonce();
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${token}' ${webview.cspSource}; connect-src ${webview.cspSource}; worker-src ${webview.cspSource} blob:; img-src data: ${webview.cspSource};">
  <style>
    :root { color-scheme: light dark; }
    html, body { width: 100%; height: 100%; margin: 0; background: #202020; color: #f5f5f5; font: 14px system-ui, -apple-system, sans-serif; }
    body { display: grid; place-items: center; overflow: hidden; }
    #viewer { width: 100%; height: 100%; display: grid; place-items: center; position: relative; }
    #page { display: block; max-width: calc(100% - 32px); max-height: calc(100% - 32px); box-shadow: 0 8px 36px rgba(0, 0, 0, .35); background: white; }
    #loading, #error { position: absolute; inset: 0; display: grid; place-items: center; padding: 2rem; text-align: center; color: #d8d8d8; }
    #error { color: #ffb4ab; white-space: pre-wrap; }
  </style>
</head>
<body>
  <main id="viewer" aria-label="Student presentation">
    <div id="loading">Loading student presentation…</div>
    <div id="error" hidden></div>
    <canvas id="page" hidden></canvas>
  </main>
  <script nonce="${token}">
    window.__coursePresenterPdf = {
      loading: document.getElementById('loading'),
      error: document.getElementById('error'),
      showError(message) {
        this.loading.hidden = true;
        document.getElementById('page').hidden = true;
        this.error.hidden = false;
        this.error.textContent = 'Student PDF could not be rendered.\\n\\n' + message;
      },
      booted: false,
    };
    window.__coursePresenterPdf.timeout = window.setTimeout(() => {
      if (!window.__coursePresenterPdf.booted) window.__coursePresenterPdf.showError('The PDF renderer did not initialize. Reload the Course Presenter window.');
    }, 8000);
    window.addEventListener('error', (event) => {
      if (!window.__coursePresenterPdf.booted && event.message) window.__coursePresenterPdf.showError(event.message);
    });
    window.addEventListener('unhandledrejection', (event) => {
      if (!window.__coursePresenterPdf.booted) window.__coursePresenterPdf.showError(event.reason?.message || String(event.reason));
    });
  </script>
  <script nonce="${token}">${pdfJsSource}</script>
  <script nonce="${token}">
    (() => {
    const boot = window.__coursePresenterPdf;
    try {
    const pdfjsLib = window.pdfjsLib;
    if (!pdfjsLib) throw new Error('PDF.js browser bundle was not loaded.');
    pdfjsLib.GlobalWorkerOptions.workerSrc = ${JSON.stringify(pdfWorkerUri)};
    const pdfData = Uint8Array.from(atob(${JSON.stringify(pdfBase64)}), (character) => character.charCodeAt(0));
    const viewer = document.getElementById('viewer');
    const canvas = document.getElementById('page');
    const loading = boot.loading;
    const context = canvas.getContext('2d', { alpha: false });
    let documentRef;
    let renderId = 0;
    let currentIndex = 0;
    async function renderPage(index) {
      if (!documentRef) return;
      const pageNumber = Math.max(1, Math.min(Number(index) + 1, documentRef.numPages));
      currentIndex = pageNumber - 1;
      const requestId = ++renderId;
      loading.hidden = false;
      boot.error.hidden = true;
      const page = await documentRef.getPage(pageNumber);
      if (requestId !== renderId) return;
      const baseViewport = page.getViewport({ scale: 1 });
      const availableWidth = Math.max(320, viewer.clientWidth - 32);
      const availableHeight = Math.max(240, viewer.clientHeight - 32);
      const scale = Math.min(availableWidth / baseViewport.width, availableHeight / baseViewport.height);
      const viewport = page.getViewport({ scale });
      const deviceScale = Math.min(window.devicePixelRatio || 1, 2);
      const renderViewport = page.getViewport({ scale: scale * deviceScale });
      canvas.width = Math.floor(renderViewport.width);
      canvas.height = Math.floor(renderViewport.height);
      canvas.style.width = Math.floor(viewport.width) + 'px';
      canvas.style.height = Math.floor(viewport.height) + 'px';
      await page.render({ canvasContext: context, viewport: renderViewport }).promise;
      if (requestId !== renderId) return;
      canvas.hidden = false;
      loading.hidden = true;
    }
    window.addEventListener('message', (event) => {
      if (event.data && event.data.type === 'setPage') renderPage(event.data.index).catch((reason) => boot.showError(reason.message || String(reason)));
    });
    window.addEventListener('resize', () => renderPage(currentIndex).catch((reason) => boot.showError(reason.message || String(reason))));
    boot.booted = true;
    window.clearTimeout(boot.timeout);
    pdfjsLib.getDocument({ data: pdfData }).promise
      .then((loadedDocument) => { documentRef = loadedDocument; return renderPage(0); })
      .catch((reason) => boot.showError(reason.message || String(reason)));
    } catch (reason) {
      boot.showError(reason.message || String(reason));
    }
    })();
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
    .shell { max-width: 980px; margin: 0 auto; display: flex; flex-direction: column; }
    .eyebrow { color: var(--vscode-textLink-foreground); font-size: .72rem; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; }
    h1 { font-size: 1.45rem; line-height: 1.2; margin: .25rem 0 .3rem; }
    h2 { font-size: .88rem; letter-spacing: .04em; margin: 0 0 .5rem; text-transform: uppercase; }
    .subtle { color: var(--vscode-descriptionForeground); }
    #metadata { margin: 0 0 1.4rem; color: var(--vscode-descriptionForeground); }
    #demo, #note-card, #checkpoint { border: 1px solid var(--vscode-panel-border); border-radius: 12px; padding: .85rem 1rem; margin-bottom: .85rem; background: var(--vscode-sideBar-background); }
    #demo { order: 6; border-left: 3px solid var(--vscode-charts-green); }
    #checkpoint { order: 1; }
    .slide-header { order: 2; }
    .progress-track { order: 3; }
    #note-card { order: 4; }
    .controls { order: 5; }
    .hint { order: 7; }
    .demo-header { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
    .demo-header h2 { margin: 0 0 .2rem; }
    #demo-toggle { width: auto; min-height: 30px; padding: .35rem .7rem; font-size: .78rem; white-space: nowrap; }
    #demo-content { margin-top: .85rem; }
    #checkpoint { border-left: 3px solid var(--vscode-textLink-foreground); }
    #checkpoint.upcoming { border-left-color: var(--vscode-charts-yellow); }
    #checkpoint.checkpoint { border-left-color: var(--vscode-charts-green); }
    #checkpoint.passed { border-left-color: var(--vscode-descriptionForeground); }
    #checkpoint-label { font-weight: 800; }
    #checkpoint-detail, #demo-description, #demo-requirements { color: var(--vscode-descriptionForeground); }
    #demo-meta { color: var(--vscode-descriptionForeground); font-size: .82rem; margin-top: .35rem; }
    #demo-lines { white-space: pre-wrap; color: var(--vscode-descriptionForeground); font-size: .88rem; }
    #demo-output { white-space: pre-wrap; overflow: auto; max-height: 14rem; font: .78rem ui-monospace, SFMono-Regular, monospace; background: var(--vscode-terminal-background); color: var(--vscode-terminal-foreground); border-radius: 5px; padding: .75rem; margin: .8rem 0 0; }
    #diagram { white-space: pre-wrap; overflow: auto; font: .76rem ui-monospace, SFMono-Regular, monospace; background: var(--vscode-editor-background); border: 1px solid var(--vscode-panel-border); border-radius: 5px; padding: .75rem; }
    #diagram-visual { display: grid; gap: .45rem; margin-top: .7rem; }
    .diagram-row { display: flex; align-items: center; gap: .45rem; flex-wrap: wrap; }
    .diagram-targets { display: flex; align-items: center; gap: .4rem; flex-wrap: wrap; }
    .diagram-node { border: 1px solid var(--vscode-textLink-foreground); border-radius: 6px; padding: .35rem .55rem; background: var(--vscode-editor-background); font-size: .82rem; }
    .diagram-arrow { color: var(--vscode-descriptionForeground); font-weight: 800; }
    #talk-track { white-space: pre-wrap; color: var(--vscode-descriptionForeground); }
    .slide-header { display: flex; justify-content: space-between; align-items: baseline; gap: 1rem; margin-bottom: .5rem; }
    #progress { color: var(--vscode-descriptionForeground); font-size: .82rem; font-weight: 600; }
    #demo-status { color: var(--vscode-charts-green); font-size: .78rem; font-weight: 600; }
    .progress-track { height: 4px; overflow: hidden; border-radius: 99px; background: var(--vscode-progressBar-background); opacity: .35; margin-bottom: 1rem; }
    #progress-fill { height: 100%; width: 0; background: var(--vscode-progressBar-background); transition: width .15s ease; }
    #note { white-space: pre-wrap; border-left: 3px solid var(--vscode-textLink-foreground); padding: .9rem 1rem; min-height: 0; font-size: .98rem; }
    .controls { display: flex; flex-wrap: wrap; gap: .55rem; margin-top: 1rem; }
    button { border: 1px solid var(--vscode-button-border, transparent); border-radius: 5px; padding: .5rem .9rem; color: var(--vscode-button-foreground); background: var(--vscode-button-background); cursor: pointer; font-weight: 600; }
    button:hover { background: var(--vscode-button-hoverBackground); }
    button.secondary { color: var(--vscode-foreground); background: var(--vscode-button-secondaryBackground); }
    button.secondary:hover { background: var(--vscode-button-secondaryHoverBackground); }
    button:disabled { opacity: .6; cursor: default; }
    .phase-actions { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: .5rem; margin-top: .8rem; }
    .phase-actions button { width: 100%; }
    details { margin-top: .85rem; }
    summary { cursor: pointer; color: var(--vscode-textLink-foreground); font-weight: 700; }
    .hint { color: var(--vscode-descriptionForeground); font-size: .82rem; margin-top: 1rem; }
  </style>
</head>
<body>
<main class="shell">
  <div class="eyebrow">Course Presenter</div>
  <h1>Instructor notes</h1>
  <div id="metadata" class="subtle"></div>
  <section id="checkpoint" hidden>
    <div id="checkpoint-label"></div>
    <div id="checkpoint-detail"></div>
  </section>
  <div id="demo">
    <div class="demo-header">
      <div><h2>Demo checkpoint</h2><div id="demo-title"></div></div>
      <button id="demo-toggle" class="secondary" aria-expanded="false">Show controls</button>
    </div>
    <div id="demo-content" hidden>
      <div id="demo-description"></div>
      <div id="demo-requirements"></div>
      <div id="demo-meta"></div>
      <div class="phase-actions">
        <button data-phase="preflight">Preflight</button>
        <button data-phase="prepare">Prepare environment</button>
        <button data-phase="run">Run demo</button>
        <button data-phase="verify">Verify demo</button>
        <button data-phase="cleanup" class="secondary">Clean up</button>
      </div>
      <span id="demo-status" class="subtle"></span>
      <div id="diagram-visual"></div>
      <details><summary>Mermaid source</summary><pre id="diagram"></pre></details>
      <details><summary>Talk track while services start</summary><div id="talk-track"></div></details>
      <pre id="demo-output" hidden></pre>
    </div>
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
    const checkpoint = document.getElementById('checkpoint');
    const checkpointLabel = document.getElementById('checkpoint-label');
    const checkpointDetail = document.getElementById('checkpoint-detail');
    const demo = document.getElementById('demo');
    const demoContent = document.getElementById('demo-content');
    const demoToggle = document.getElementById('demo-toggle');
    const demoPlan = context.demoPlan;
    const demoTitle = document.getElementById('demo-title');
    const demoDescription = document.getElementById('demo-description');
    const demoRequirements = document.getElementById('demo-requirements');
    const demoMeta = document.getElementById('demo-meta');
    const diagram = document.getElementById('diagram');
    const diagramVisual = document.getElementById('diagram-visual');
    const talkTrack = document.getElementById('talk-track');
    const demoOutput = document.getElementById('demo-output');
    const demoStatus = document.getElementById('demo-status');
    const progress = document.getElementById('progress');
    const progressFill = document.getElementById('progress-fill');
    const note = document.getElementById('note');
    function setDemoExpanded(expanded) {
      demoContent.hidden = !expanded;
      demoToggle.setAttribute('aria-expanded', String(expanded));
      demoToggle.textContent = expanded ? 'Hide controls' : 'Show controls';
    }
    demoToggle.addEventListener('click', () => setDemoExpanded(demoContent.hidden));
    metadata.textContent = context.header || 'Direct presentation';
    function renderMermaidFlow(source) {
      const nodes = new Map();
      const edges = new Map();
      for (const line of String(source || '').split('\\n')) {
        const definition = line.match(/^\\s*([A-Za-z0-9_]+)\\s*(?:\\[\\((.*?)\\)\\]|\\[(.*?)\\])/);
        if (definition) nodes.set(definition[1], (definition[2] || definition[3] || definition[1]).replace(/\\\\n/g, ' '));
        const edge = line.match(/^\\s*([A-Za-z0-9_]+)\\s*-->\\s*([A-Za-z0-9_]+)/);
        if (edge) {
          if (!edges.has(edge[1])) edges.set(edge[1], []);
          if (!edges.get(edge[1]).includes(edge[2])) edges.get(edge[1]).push(edge[2]);
        }
      }
      if (!edges.size) {
        diagramVisual.textContent = 'Open Mermaid source below to inspect this diagram.';
        return;
      }
      for (const [from, targets] of edges) {
        const row = document.createElement('div');
        row.className = 'diagram-row';
        const fromNode = document.createElement('span');
        fromNode.className = 'diagram-node';
        fromNode.textContent = nodes.get(from) || from;
        row.appendChild(fromNode);
        const arrow = document.createElement('span');
        arrow.className = 'diagram-arrow';
        arrow.textContent = '→';
        row.appendChild(arrow);
        const targetGroup = document.createElement('div');
        targetGroup.className = 'diagram-targets';
        for (const target of targets) {
          const targetNode = document.createElement('span');
          targetNode.className = 'diagram-node';
          targetNode.textContent = nodes.get(target) || target;
          targetGroup.appendChild(targetNode);
        }
        row.appendChild(targetGroup);
        diagramVisual.appendChild(row);
      }
    }
    if (!demoPlan) {
      demo.remove();
    } else {
      demoTitle.textContent = demoPlan.title || 'Classroom demo';
      demoDescription.textContent = demoPlan.description || '';
      demoRequirements.textContent = demoPlan.requirements && demoPlan.requirements.length
        ? 'Required: ' + demoPlan.requirements.join(', ')
        : 'Required services are defined by the demo preflight.';
      const duration = demoPlan.durationMinutes ? demoPlan.durationMinutes + ' minute' + (demoPlan.durationMinutes === 1 ? '' : 's') : '';
      const ownership = demoPlan.managedProject ? 'Managed project: ' + demoPlan.managedProject : '';
      demoMeta.textContent = [duration, ownership].filter(Boolean).join(' · ');
      diagram.textContent = demoPlan.diagramSource || 'No Mermaid diagram has been configured.';
      renderMermaidFlow(demoPlan.diagramSource || '');
      talkTrack.textContent = (demoPlan.talkTrack || []).join('\\n');
      for (const button of document.querySelectorAll('[data-phase]')) {
        button.addEventListener('click', () => {
          button.disabled = true;
          vscode.postMessage({ type: 'runDemoPhase', phase: button.dataset.phase });
        });
      }
    }
    function renderCheckpoint(slideNumber) {
      if (!demoPlan || !demoPlan.triggerSlide) {
        checkpoint.hidden = true;
        return;
      }
      checkpoint.hidden = false;
      const distance = demoPlan.triggerSlide - slideNumber;
      checkpoint.className = distance > 0 ? 'upcoming' : (distance === 0 ? 'checkpoint' : 'passed');
      checkpointLabel.textContent = distance > 0
        ? 'Demo in ' + distance + ' slide' + (distance === 1 ? '' : 's')
        : (distance === 0 ? 'Demo checkpoint — pause here' : 'Demo checkpoint passed');
      checkpointDetail.textContent = demoPlan.title || 'Classroom demo';
      if (distance === 0) setDemoExpanded(true);
    }
    function render(nextIndex, notify = true) {
      index = Math.max(0, Math.min(nextIndex, notes.length - 1));
      progress.textContent = 'Slide ' + (index + 1) + ' of ' + notes.length;
      progressFill.style.width = (((index + 1) / notes.length) * 100) + '%';
      note.textContent = notes[index] || 'No speaker note was found for this slide.';
      renderCheckpoint(index + 1);
      if (notify) vscode.postMessage({ type: 'setIndex', index });
    }
    document.getElementById('previous').addEventListener('click', () => render(index - 1));
    document.getElementById('next').addEventListener('click', () => render(index + 1));
    document.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowLeft') { event.preventDefault(); render(index - 1); }
      if (event.key === 'ArrowRight' || event.key === ' ') { event.preventDefault(); render(index + 1); }
    });
    window.addEventListener('message', (event) => {
      if (!event.data) return;
      if (event.data.type === 'setIndex') render(event.data.index, false);
      if (event.data.type === 'demoOutput') {
        demoOutput.hidden = false;
        demoOutput.textContent += event.data.text;
      }
      if (event.data.type === 'demoStatus') {
        for (const button of document.querySelectorAll('[data-phase]')) {
          button.disabled = Boolean(event.data.running);
        }
        demoStatus.textContent = event.data.label;
      }
    });
    render(0, false);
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
    :root { color-scheme: dark light; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 18px 14px 24px; color: var(--vscode-foreground); background: var(--vscode-sideBar-background); font: 13px/1.45 Inter, ui-sans-serif, system-ui, -apple-system, sans-serif; }
    .shell { max-width: 460px; margin: 0 auto; }
    .hero { padding: 4px 2px 18px; }
    .eyebrow { color: var(--vscode-textLink-foreground); font-size: .68rem; font-weight: 800; letter-spacing: .16em; text-transform: uppercase; }
    .brand { display: flex; align-items: center; gap: 11px; margin: 7px 0 8px; }
    .brand-mark { width: 34px; height: 34px; border: 1px solid var(--vscode-focusBorder); border-radius: 11px; display: grid; place-items: center; color: #fff; background: linear-gradient(145deg, #20b7ff, #7357ff 72%, #b85cff); box-shadow: 0 8px 24px rgba(67, 129, 255, .28); font-size: 1.15rem; font-weight: 850; }
    h1 { margin: 0; font-size: 1.28rem; letter-spacing: -.025em; }
    h2 { margin: 0; font-size: .72rem; text-transform: uppercase; letter-spacing: .12em; color: var(--vscode-descriptionForeground); }
    p { margin: 0; line-height: 1.5; }
    .muted { color: var(--vscode-descriptionForeground); }
    .hero-copy { max-width: 34rem; font-size: .91rem; color: var(--vscode-descriptionForeground); }
    .section { margin-top: 14px; }
    .section-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0 4px 8px; }
    .section-index { color: var(--vscode-descriptionForeground); font-size: .68rem; font-variant-numeric: tabular-nums; }
    .setup, .card { border: 1px solid var(--vscode-panel-border); border-radius: 16px; padding: 14px; background: var(--vscode-editor-background); box-shadow: 0 14px 36px rgba(0, 0, 0, .14); }
    .path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 9px; font-size: .72rem; opacity: .8; }
    .course-title { margin-top: 8px; font-size: 1rem; font-weight: 750; letter-spacing: -.015em; line-height: 1.25; }
    .field { display: grid; gap: 6px; margin-top: 13px; }
    label { color: var(--vscode-descriptionForeground); font-size: .72rem; font-weight: 750; letter-spacing: .02em; }
    .select-shell { position: relative; }
    .select-shell::after { content: '⌄'; position: absolute; right: 12px; top: 50%; transform: translateY(-55%); color: var(--vscode-descriptionForeground); pointer-events: none; font-size: 1rem; }
    select { appearance: none; width: 100%; min-height: 38px; padding: 8px 34px 8px 11px; border: 1px solid var(--vscode-input-border, var(--vscode-panel-border)); border-radius: 10px; color: var(--vscode-input-foreground, var(--vscode-foreground)); background: var(--vscode-input-background, var(--vscode-sideBar-background)); font: inherit; cursor: pointer; }
    select:hover { border-color: var(--vscode-focusBorder); }
    select:focus-visible { outline: 2px solid var(--vscode-focusBorder); outline-offset: 1px; }
    .actions { display: grid; gap: 8px; margin-top: 16px; }
    button { width: 100%; min-height: 38px; margin: 0; padding: 8px 12px; border: 1px solid var(--vscode-button-border, transparent); border-radius: 10px; color: var(--vscode-button-foreground); background: var(--vscode-button-background); cursor: pointer; font: inherit; font-weight: 750; transition: transform .15s ease, border-color .15s ease, background .15s ease; }
    button:hover { border-color: var(--vscode-focusBorder); background: var(--vscode-button-hoverBackground); transform: translateY(-1px); }
    button:active { transform: translateY(0); }
    button:focus-visible { outline: 2px solid var(--vscode-focusBorder); outline-offset: 2px; }
    button.secondary { color: var(--vscode-foreground); background: var(--vscode-button-secondaryBackground); }
    button.secondary:hover { background: var(--vscode-button-secondaryHoverBackground); }
    button.primary { border-color: transparent; color: #fff; background: linear-gradient(135deg, #159fe9, #6557ee 78%); box-shadow: 0 9px 22px rgba(54, 112, 241, .28); }
    button.primary:hover { background: linear-gradient(135deg, #2bb7ff, #7d68ff 78%); }
    .start-label { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .start-arrow { font-size: 1.1rem; line-height: 1; }
    .summary { margin: 12px 4px 0; color: var(--vscode-descriptionForeground); font-size: .78rem; }
    .card { margin-top: 14px; padding: 15px; border-top: 2px solid var(--vscode-textLink-foreground); }
    .week-title { font-size: 1rem; font-weight: 750; letter-spacing: -.015em; line-height: 1.3; }
    .objective { margin: 12px 0 14px; padding: 10px 11px; border: 1px solid var(--vscode-panel-border); border-radius: 10px; color: var(--vscode-descriptionForeground); background: var(--vscode-textBlockQuote-background); }
    .resource { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 10px; min-height: 45px; padding: 8px 0; border-top: 1px solid var(--vscode-panel-border); }
    .resource-label { font-size: .82rem; font-weight: 650; }
    .resource button { width: auto; min-height: 31px; padding: 5px 10px; border-radius: 8px; font-size: .76rem; }
    .status { display: flex; align-items: flex-start; gap: 8px; margin-top: 10px; padding: 9px 10px; border: 1px solid var(--vscode-panel-border); border-radius: 10px; color: var(--vscode-descriptionForeground); background: var(--vscode-textBlockQuote-background); font-size: .78rem; }
    .status::before { content: ''; flex: 0 0 7px; width: 7px; height: 7px; margin-top: 5px; border-radius: 50%; background: var(--vscode-charts-green); box-shadow: 0 0 0 4px rgba(76, 175, 80, .12); }
    #objective { white-space: pre-wrap; }
    @media (prefers-reduced-motion: reduce) { button { transition: none; } button:hover { transform: none; } }
  </style>
</head>
<body>
  <div class="shell">
    <header class="hero">
      <div class="eyebrow">Instructor workspace</div>
      <div class="brand"><div class="brand-mark" aria-hidden="true">C</div><h1>Course Presenter</h1></div>
      <p class="hero-copy">Your run-of-show for the classroom: choose a week, confirm the setup, and launch the session.</p>
    </header>
    <section class="section" aria-labelledby="setup-heading">
      <div class="section-head"><h2 id="setup-heading">Class setup</h2><span class="section-index">01 / 02</span></div>
      <div class="setup">
        <button id="set-root" class="secondary">Choose cloned courses folder</button>
        <div id="manifest" class="muted path"></div>
        <div id="course-title" class="course-title"></div>
        <div class="field"><label for="week">Class week</label><div class="select-shell"><select id="week" aria-label="Class week"><option value="">Choose a week</option></select></div></div>
        <div class="field"><label for="language">Presentation language</label><div class="select-shell"><select id="language" aria-label="Presentation language"><option value="en">English</option><option value="fr">Français</option></select></div></div>
        <div class="field"><label for="layout">Screen layout</label><div class="select-shell"><select id="layout" aria-label="Screen layout"><option value="two-screen">Two screens · presentation / notes</option><option value="one-screen">One screen · presentation above notes</option></select></div></div>
        <div class="actions"><button id="load" class="primary"><span class="start-label"><span>Start class</span><span class="start-arrow" aria-hidden="true">↗</span></span></button></div>
      </div>
    </section>
    <div id="week-summary" class="summary"></div>
    <section class="section" aria-labelledby="resources-heading">
      <div class="section-head"><h2 id="resources-heading">Today's run-of-show</h2><span class="section-index">02 / 02</span></div>
      <div id="card" class="card" hidden>
    <div id="header" class="week-title"></div>
    <p id="objective" class="objective"></p>
    <div class="resource" id="presentation-row"><span class="resource-label">Presentation</span><button id="present">Present</button></div>
    <div class="resource" id="lab-row"><span class="resource-label">Lab</span><button id="lab">Open lab</button></div>
    <div class="resource" id="quiz-row"><span class="resource-label">Quiz</span><button id="quiz">Open quiz</button></div>
    <div class="resource" id="demo-row"><span class="resource-label">Demo</span><button id="demo">Start demo</button></div>
      </div>
    </section>
    <div id="status" class="status" hidden></div>
  </div>
  <script nonce="${token}">
    const vscode = acquireVsCodeApi();
    const week = document.getElementById('week');
    const language = document.getElementById('language');
    const layout = document.getElementById('layout');
    const courseTitle = document.getElementById('course-title');
    const weekSummary = document.getElementById('week-summary');
    const card = document.getElementById('card');
    const status = document.getElementById('status');
    const manifest = document.getElementById('manifest');
    const rows = { lab: document.getElementById('lab-row'), quiz: document.getElementById('quiz-row'), demo: document.getElementById('demo-row') };
    document.getElementById('set-root').addEventListener('click', () => vscode.postMessage({ type: 'setRoot' }));
    document.getElementById('load').addEventListener('click', () => {
      if (week.value) vscode.postMessage({ type: 'loadWeek', week: week.value, language: language.value, layout: layout.value });
    });
    document.getElementById('present').addEventListener('click', () => vscode.postMessage({ type: 'present' }));
    document.getElementById('lab').addEventListener('click', () => vscode.postMessage({ type: 'openResource', resource: 'lab' }));
    document.getElementById('quiz').addEventListener('click', () => vscode.postMessage({ type: 'openResource', resource: 'quiz' }));
    document.getElementById('demo').addEventListener('click', () => vscode.postMessage({ type: 'demo' }));
    window.addEventListener('message', (event) => {
      const data = event.data || {};
      if (data.type !== 'state') return;
      manifest.textContent = data.manifest || 'No course root selected';
      courseTitle.textContent = data.courseTitle || '';
      if (data.presentationLayout) layout.value = data.presentationLayout;
      if (Array.isArray(data.weeks)) {
        const selected = week.value;
        week.innerHTML = '<option value="">Choose a week</option>';
        for (const item of data.weeks) {
          const option = document.createElement('option');
          option.value = item.weekKey;
          option.textContent = item.label;
          week.appendChild(option);
        }
        week.value = selected || '';
      }
      status.textContent = data.status || '';
      status.hidden = !data.status;
      if (data.resolved) {
        week.value = data.resolved.weekKey;
        language.value = data.resolved.language;
        weekSummary.textContent = data.resolved.objective || '';
      }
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
    this.presentationLayout = resolvePresentationLayout(context.workspaceState.get("marpPresentation.presentationLayout"));
    this.current = undefined;
  }

  resolveWebviewView(webviewView) {
    this.view = webviewView;
    webviewView.webview.options = { enableScripts: true };
    webviewView.webview.html = sidebarHtml(webviewView.webview);
    webviewView.webview.onDidReceiveMessage((message) => this.handleMessage(message));
    this.sendState();
  }

  readManifest() {
    if (!this.manifestPath || !fs.existsSync(this.manifestPath)) return undefined;
    try {
      return JSON.parse(fs.readFileSync(this.manifestPath, "utf8"));
    } catch {
      return undefined;
    }
  }

  sendState(status = "") {
    const manifest = this.readManifest();
    const course = manifest && (typeof manifest.course === "object" ? manifest.course : { id: manifest.course, title: manifest.course });
    const localized = (value, language) => {
      if (!value) return "";
      if (typeof value === "string") return value;
      return value[language] || value.en || value.fr || "";
    };
    const weeks = manifest && Object.entries(manifest.units || manifest.weeks || {}).map(([key, unit]) => {
      const match = String(key).match(/(\d{1,2})$/);
      const weekKey = match ? match[1].padStart(2, "0") : key;
      const title = localized(unit.title, manifest.defaultLanguage || "en") || `Week ${weekKey}`;
      return {
        weekKey,
        label: `Week ${weekKey} · ${title}`,
        title,
        objective: localized(unit.objective, manifest.defaultLanguage || "en"),
        hasLab: Boolean(unit.lab),
        hasQuiz: Boolean(unit.quiz),
        hasDemo: Boolean(unit.demo),
      };
    }).sort((left, right) => left.weekKey.localeCompare(right.weekKey, undefined, { numeric: true }));
    const resolved = this.current && {
      header: `${this.current.resolved.courseId} · Week ${this.current.resolved.weekKey} · ${this.current.resolved.language.toUpperCase()} · ${this.current.resolved.title}`,
      weekKey: this.current.resolved.weekKey,
      language: this.current.resolved.language,
      objective: this.current.resolved.objective,
      presentation: true,
      lab: Boolean(this.current.resolved.lab),
      quiz: Boolean(this.current.resolved.quiz),
      demo: Boolean(this.current.resolved.demo),
    };
    this.view?.webview.postMessage({
      type: "state",
      manifest: this.manifestPath ? path.dirname(this.manifestPath) : "No course root selected",
      courseTitle: course ? (course.title || course.id) : "",
      weeks: weeks || [],
      presentationLayout: this.presentationLayout,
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

  async loadWeek(weekKey, language, layout) {
    const manifestPath = await this.getManifestPath();
    const manifest = this.readManifest();
    const course = manifest && (typeof manifest.course === "object" ? manifest.course.id : manifest.course);
    if (!manifestPath || !course) {
      this.sendState("Choose a course root first.");
      return;
    }
    this.presentationLayout = resolvePresentationLayout(layout, this.presentationLayout);
    await this.context.workspaceState.update("marpPresentation.presentationLayout", this.presentationLayout);
    return this.loadCoordinate(`${course}:week-${weekKey}:${language || manifest.defaultLanguage || "en"}`);
  }

  async presentCurrent(startDemo = false) {
    if (!this.current) return;
    await openLinkedPresenter({
      pdfPath: this.current.pdfPath,
      instructorPath: this.current.instructorPath,
      title: `${this.current.resolved.courseId} Week ${this.current.resolved.weekKey} ${this.current.resolved.language.toUpperCase()}`,
      resolved: this.current.resolved,
      manifestRoot: this.current.manifestRoot,
      layout: this.presentationLayout,
    });
    if (startDemo) await runDemoPhase("prepare");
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
    if (message.type === "loadWeek") return this.loadWeek(message.week, message.language, message.layout);
    if (message.type === "present") return this.presentCurrent(false);
    if (message.type === "demo") return this.presentCurrent(true);
    if (message.type === "openResource") return this.openResource(message.resource);
  }
}

function terminalText(value) {
  return String(value).replace(/\r?\n/g, "\r\n");
}

function ensureDemoTerminal() {
  if (!session) return undefined;
  if (session.demoTerminal) {
    session.demoTerminal.terminal.show(true);
    return session.demoTerminal;
  }
  const writer = new vscode.EventEmitter();
  let activeChild;
  const pty = {
    onDidWrite: writer.event,
    open: () => {},
    close: () => {
      if (activeChild) activeChild.kill();
    },
    handleInput: (data) => {
      if (activeChild && activeChild.stdin && activeChild.stdin.writable) activeChild.stdin.write(data);
    },
  };
  const terminal = vscode.window.createTerminal({
    name: `Course demo: ${session.resolved.courseId} Week ${session.resolved.weekKey}`,
    pty,
  });
  session.demoTerminal = {
    terminal,
    write: (value) => writer.fire(terminalText(value)),
    setChild: (child) => { activeChild = child; },
    clearChild: () => { activeChild = undefined; },
  };
  terminal.show(true);
  return session.demoTerminal;
}

function formatCommand(step) {
  return [step.program, ...step.args].map((value) => /\s/.test(value) ? JSON.stringify(value) : value).join(" ");
}

function runCommand(step, cwd, terminalState) {
  return new Promise((resolve, reject) => {
    terminalState.write(`\n$ ${formatCommand(step)}\n`);
    sendDemoMessage({ type: "demoOutput", text: `\n$ ${formatCommand(step)}\n` });
    const child = spawn(step.program, step.args, { cwd, shell: false, windowsHide: true });
    terminalState.setChild(child);
    const forward = (chunk) => {
      const text = String(chunk);
      terminalState.write(text);
      sendDemoMessage({ type: "demoOutput", text });
    };
    child.stdout.on("data", forward);
    child.stderr.on("data", forward);
    child.on("error", (error) => {
      terminalState.write(`\nERROR: ${error.message}\n`);
      reject(error);
    });
    child.on("close", (code) => {
      terminalState.clearChild();
      if (code === 0) resolve();
      else reject(new Error(`Demo step exited with code ${code}`));
    });
  });
}

async function runDemoPhase(phase) {
  if (!session || !session.resolved || session.demoRunning) return;
  if (!["preflight", "prepare", "run", "verify", "cleanup"].includes(phase)) return;
  const plan = resolveDemoPlan(session.resolved.demo, process.platform);
  const steps = plan ? plan.phases[phase] || [] : [];
  if (!steps.length) return;
  session.demoRunning = true;
  const terminalState = ensureDemoTerminal();
  sendDemoMessage({ type: "demoStatus", running: true, label: `${phase} running in the VS Code terminal...` });
  terminalState.write(`\n=== ${phase.toUpperCase()} · ${plan.title} ===\n`);
  try {
    for (const step of steps) {
      await runCommand(step, session.manifestRoot, terminalState);
    }
    terminalState.write(`\n=== ${phase.toUpperCase()} complete ===\n`);
    sendDemoMessage({ type: "demoStatus", running: false, label: `${phase} complete` });
  } catch (error) {
    terminalState.write(`\nFAILED: ${error.message}\n`);
    sendDemoMessage({ type: "demoOutput", text: `\nFAILED: ${error.message}\n` });
    sendDemoMessage({ type: "demoStatus", running: false, label: `${phase} failed — see terminal` });
    vscode.window.showErrorMessage(`${phase} failed: ${error.message}. See the Course demo terminal.`);
  } finally {
    session.demoRunning = false;
  }
}

function runDemo() {
  return runDemoPhase("run");
}

function closeSession() {
  if (!session) return;
  const current = session;
  session = undefined;
  if (current.presentationPanel) current.presentationPanel.dispose();
  if (current.notesPanel) current.notesPanel.dispose();
}

async function openLinkedPresenter({ pdfPath, instructorPath, title, resolved, manifestRoot, layout = "two-screen" }) {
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
  const presentationLayout = resolvePresentationLayout(layout);
  try {
    await vscode.commands.executeCommand(
      presentationLayout === "one-screen"
        ? "workbench.action.editorLayoutTwoRows"
        : "workbench.action.editorLayoutTwoColumns",
    );
  } catch {
    // The panels still open if a host does not expose the editor-layout command.
  }
  const demoPlan = resolved ? resolveDemoPlan(resolved.demo, process.platform) : null;
  if (demoPlan && demoPlan.diagram && manifestRoot) {
    try {
      const diagramPath = resolveManifestPath(manifestRoot, demoPlan.diagram);
      demoPlan.diagramSource = fs.existsSync(diagramPath)
        ? fs.readFileSync(diagramPath, "utf8")
        : `Mermaid diagram not found: ${demoPlan.diagram}`;
    } catch (error) {
      demoPlan.diagramSource = `Could not read Mermaid diagram: ${error.message}`;
    }
  }
  session = {
    notes,
    resolved,
    manifestRoot,
    currentIndex: 0,
    demoRunning: false,
    demoTerminal: undefined,
    presentationLayout,
  };
  const header = resolved
    ? `${resolved.courseId} · Week ${resolved.weekKey} · ${resolved.language.toUpperCase()} · ${resolved.title}`
    : "Direct file presentation";
  session.presentationPanel = vscode.window.createWebviewPanel(
    "marpStudentPresentation",
    `Student PDF: ${title}`,
    presentationLayout === "one-screen" ? vscode.ViewColumn.One : vscode.ViewColumn.Two,
    { enableScripts: true, retainContextWhenHidden: true },
  );
  session.notesPanel = vscode.window.createWebviewPanel(
    "marpInstructorNotes",
    "Instructor Notes",
    presentationLayout === "one-screen" ? vscode.ViewColumn.Two : vscode.ViewColumn.One,
    { enableScripts: true, retainContextWhenHidden: true },
  );
  session.presentationPanel.webview.html = presentationHtml(session.presentationPanel.webview, pdfPath);
  session.notesPanel.webview.html = notesHtml(session.notesPanel.webview, notes, {
    header,
    demoPlan,
  });
  session.notesPanel.webview.onDidReceiveMessage((message) => {
    if (message && message.type === "setIndex") updateViews(message.index);
    if (message && message.type === "runDemoPhase") runDemoPhase(message.phase);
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
  await openLinkedPresenter({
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
    await openLinkedPresenter({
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
  return { courseProvider };
}

function deactivate() {
  closeSession();
}

module.exports = {
  activate,
  deactivate,
  __test: { presentationHtml },
};
