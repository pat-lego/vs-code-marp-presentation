"use strict";

const { demoDirectory, exportDemo, openFolder } = require("./demo-tools");
const workspaceDemo = {};
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const vscode = require("vscode");
const {
  buildEventWarnings,
  clampSlideIndex,
  extractNotesBySlide,
  extractReferencesBySlide,
  resolveCourseCoordinate,
  resolveDemoPlan,
  resolveManifestPath,
  resolvePresentationLayout,
} = require("./core");

const { startStudentRenderer } = require("./student-renderer");

let session;

function nonce() {
  return Math.random().toString(36).slice(2);
}

function presentationHtml(pdfPath, expectedPages = null) {
  // A worker bootstrapped with importScripts across webview origins can stall
  // in Electron. Supply both halves of PDF.js directly from the installed VSIX.
  const pdfJsSource = fs.readFileSync(path.join(__dirname, "../media/pdfjs/pdf.min.js"), "utf8")
    .replaceAll("</script", "<\\/script");
  const pdfBase64 = fs.readFileSync(pdfPath).toString("base64");
  const worker = fs.readFileSync(path.join(__dirname, "../media/pdfjs/pdf.worker.min.js"), "base64");
  const token = nonce();
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${token}'; worker-src blob:; font-src data: blob:; img-src data: blob:;">
  <style>
    :root { color-scheme: light dark; }
    html, body { width: 100%; height: 100%; margin: 0; padding: 0; box-sizing: border-box; background: #202020; color: #f5f5f5; font: 14px system-ui, -apple-system, sans-serif; }
    body { overflow: hidden; }
    [hidden] { display: none !important; }
    #viewer { width: 100%; height: 100%; display: grid; place-items: center; position: relative; }
    #page { display: block; position: absolute; object-fit: contain; max-width: calc(100% - 24px); max-height: calc(100% - 24px); box-shadow: 0 8px 36px rgba(0, 0, 0, .35); background: white; }
    #links { position: absolute; overflow: hidden; pointer-events: none; }
    #links a { position: absolute; pointer-events: auto; }
    #links a:hover, #links a:focus-visible { outline: 2px solid #0969da; outline-offset: -1px; background: #0969da14; }
    #loading, #error { position: absolute; inset: 0; display: grid; place-items: center; padding: 2rem; text-align: center; color: #d8d8d8; }
    #error { color: #ffb4ab; white-space: pre-wrap; }
  </style>
</head>
<body>
  <main id="viewer" aria-label="Student presentation">
    <div id="loading">Loading student presentation…</div>
    <div id="error" hidden></div>
    <canvas id="page" hidden></canvas>
    <div id="links"></div>
  </main>
  <script nonce="${token}">${pdfJsSource}</script>
  <script nonce="${token}">
    (${startStudentRenderer.toString()})(${JSON.stringify(worker)}, ${JSON.stringify(pdfBase64)}, ${JSON.stringify(expectedPages)});
  </script>
</body>
</html>`;
}

function notesHtml(webview, notesForSlides, context) {
  const token = nonce();
  const fr = context.language === "fr";
  const serializedNotes = JSON.stringify(notesForSlides).replaceAll("<", "\\u003c");
  const serializedContext = JSON.stringify(context).replaceAll("<", "\\u003c");
  return `<!doctype html>
<html lang="${fr ? "fr" : "en"}">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${token}';">
  <style>
    :root { color-scheme: light dark; }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    body { margin: 0; padding: 0; font: 14px/1.45 var(--vscode-font-family, system-ui); color: var(--vscode-foreground); background: var(--vscode-editor-background); }
    .shell { padding: 8px 14px; overflow-wrap: anywhere; }
    .slide-header { display: flex; align-items: center; gap: 8px; position: sticky; top: 0; background: var(--vscode-editor-background); z-index: 1; padding: 3px 0; }
    #progress { font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--vscode-descriptionForeground); }
    .controls { display: flex; gap: 6px; margin-left: auto; }
    .progress-track { height: 2px; margin: 5px 0 10px; background: var(--vscode-panel-border); }
    #progress-fill { height: 100%; background: var(--vscode-progressBar-background); }
    #note { white-space: pre-wrap; font-size: 15px; line-height: 1.48; }
    #note::first-line { font-weight: 650; }
    #note::before { content: "${fr ? "Objectif" : "Goal"}  ·  "; color: var(--vscode-descriptionForeground); }
    #note .term { font-weight: 650; text-decoration: underline; text-decoration-color: var(--vscode-textLink-foreground); text-underline-offset: 3px; }
    #sources { margin: 4px 0 0; font-size: 12px; }
    #sources button { color: var(--vscode-textLink-foreground); background: transparent; text-align: left; padding: 3px 8px; }
    #sources button:hover { text-decoration: underline; }
    #demo { margin-top: 6px; }
    .demo-header { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; }
    #checkpoint { display: block; margin-bottom: 4px; color: var(--vscode-editorWarning-foreground, currentColor); font-weight: 700; font-variant-numeric: tabular-nums; white-space: pre-wrap; }
    #demo-status, #demo-description, #demo-requirements, #demo-meta { color: var(--vscode-descriptionForeground); }
    #demo-content { margin-top: 8px; padding: 12px; border-radius: 7px; background: var(--vscode-sideBar-background); }
    #demo-select { background: var(--vscode-dropdown-background); color: var(--vscode-dropdown-foreground); max-width: 100%; padding: 5px; margin-bottom: 6px; }
    #note strong { color: var(--vscode-textLink-foreground); font-weight: 700; }
    #demo-title { font-weight: 650; }
    #demo-meta { font-size: 12px; }
    #demo-description { margin-top: 10px; }
    button { padding: 5px 11px; font: 600 12px/1.45 var(--vscode-font-family, system-ui); cursor: pointer; border: 1px solid var(--vscode-button-border, transparent); border-radius: 5px; color: var(--vscode-button-foreground); background: var(--vscode-button-background); }
    button:focus-visible { outline: 2px solid var(--vscode-focusBorder); outline-offset: 1px; }
    @media (max-width: 360px) { .shell { padding: 5px; } button { padding: 4px 6px; } }
    #demo-output { white-space: pre-wrap; overflow: auto; max-height: 14rem; font: .78rem ui-monospace, SFMono-Regular, monospace; background: var(--vscode-terminal-background); color: var(--vscode-terminal-foreground); border-radius: 5px; padding: .75rem; margin: .8rem 0 0; }
    #result-hint { margin-top: 10px; line-height: 1.45; }
    #file-list, #commands { white-space: pre-wrap; overflow-wrap: anywhere; }
    #package-actions[hidden] { display: none; }
    #package-actions button { flex: 1 1 auto; }
    .source-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
    #commands { font: 12px/1.6 var(--vscode-editor-font-family, monospace); white-space: pre-wrap; overflow-wrap: anywhere; }
    #talk-track { white-space: pre-wrap; color: var(--vscode-descriptionForeground); }
    button:hover { background: var(--vscode-button-hoverBackground); }
    button.secondary { color: var(--vscode-foreground); background: var(--vscode-button-secondaryBackground); }
    button.secondary:hover { background: var(--vscode-button-secondaryHoverBackground); }
    button:disabled { opacity: .6; cursor: default; }
    .phase-actions { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: .5rem; margin-top: .8rem; }
    .phase-actions button { width: 100%; }
    details { margin-top: .85rem; }
    summary { cursor: pointer; color: var(--vscode-textLink-foreground); font-weight: 700; }
  </style>
</head>
<body>
<main class="shell">
  <div class="slide-header">
    <span id="progress"></span>
    <nav class="controls" aria-label="Slides">
      <button id="previous" class="secondary" aria-label="${fr ? "Diapositive précédente" : "Previous slide"}">← ${fr ? "Précédente" : "Previous"}</button>
      <button id="next" aria-label="${fr ? "Diapositive suivante" : "Next slide"}">${fr ? "Suivante" : "Next"} →</button>
    </nav>
  </div>
  <div class="progress-track"><div id="progress-fill"></div></div>
  <section id="note-card" aria-label="Speaker notes">
    <strong id="checkpoint" role="status" aria-atomic="true" hidden></strong>
    <div id="note" aria-live="polite"></div>
    <details id="sources" hidden><summary></summary><div></div></details>
  </section>
  <div id="demo">
    <div class="demo-header">
      <button id="demo-toggle" class="secondary" aria-controls="demo-content" aria-expanded="false">Demo tools</button>
      <span id="demo-status" role="status"></span>
    </div>
    <div id="demo-content" hidden>
      <select id="demo-select" aria-label="${fr ? 'Démonstration' : 'Demo'}" hidden></select>
      <div id="demo-title"></div>
      <div class="source-row" id="package-actions">
        <button data-package="export">${fr ? 'Exporter le ZIP' : 'Export demo ZIP'}</button>
        <button data-package="workspace" class="secondary">${fr ? 'Ouvrir dans VS Code' : 'Open demo in VS Code'}</button>
        <button data-package="terminal" class="secondary">${fr ? 'Terminal' : 'Open terminal'}</button>
      </div>
      <div class="phase-actions">
        <button data-phase="prepare">Prepare environment</button>
        <button data-phase="run">Run demo</button>
        <button data-phase="verify">Verify demo</button>
        <button data-phase="stop" class="secondary">Stop</button>
        <button data-phase="cleanup" class="secondary">Clean up</button>
      </div>
      <div class="source-row" id="source-actions"></div>
      <div id="result-hint"></div>
      <details><summary>${fr ? 'Dépannage' : 'Troubleshooting'}</summary><div id="trouble"></div></details>
      <details><summary>${fr ? 'Commandes et fichiers de configuration' : 'Commands and setup files'}</summary>
        <pre id="commands"></pre>
        <pre id="file-list"></pre>
        <div class="source-row" id="setup-actions"></div>
      </details>
      <div id="demo-description"></div>
      <div id="demo-requirements"></div>
      <div id="demo-meta"></div>
      <details><summary>${fr ? 'Pendant le démarrage' : 'Talk track while services start'}</summary><div id="talk-track"></div></details>
      <pre id="demo-output" hidden></pre>
    </div>
  </div>
</main>
  <script nonce="${token}">
    const notes = ${serializedNotes};
    const context = ${serializedContext};
    const vscode = acquireVsCodeApi();
    let index = 0;
    const checkpoint = document.getElementById('checkpoint');
    const demo = document.getElementById('demo');
    const demoContent = document.getElementById('demo-content');
    const demoToggle = document.getElementById('demo-toggle');
    const choices = context.choices;
    const selector = document.getElementById('demo-select');
    let demoPlan, active = -1, busy = false;
    const history = new Map();
    const demoTitle = document.getElementById('demo-title');
    const demoDescription = document.getElementById('demo-description');
    const demoRequirements = document.getElementById('demo-requirements');
    const demoMeta = document.getElementById('demo-meta');
    const talkTrack = document.getElementById('talk-track');
    const demoOutput = document.getElementById('demo-output');
    const demoStatus = document.getElementById('demo-status');
    // Keep absolute PDF indices for navigation, citations, notes and event triggers.
    // A direct presentation or older manifest has one continuous section.
    const live = Number.isInteger(context.liveSlides) && context.liveSlides > 0 &&
      context.liveSlides <= notes.length ? context.liveSlides : notes.length;
    const progress = document.getElementById('progress');
    const progressFill = document.getElementById('progress-fill');
    const note = document.getElementById('note');
    const fr = context.language === 'fr';
    function showSources() {
      const details = document.getElementById('sources');
      const items = context.references[index] || [];
      details.hidden = !items.length;
      details.open = false;
      details.querySelector('summary').textContent = 'Sources (' + items.length + ')';
      const buttons = items.map((item, source) => {
        const link = document.createElement('button');
        link.textContent = item.title + ' ↗';
        link.title = item.url;
        link.addEventListener('click', () => vscode.postMessage({ type: 'openSource', index, source }));
        return link;
      });
      details.querySelector('div').replaceChildren(...buttons);
    }
    function setDemoExpanded(expanded) {
      demoContent.hidden = !expanded;
      demoToggle.setAttribute('aria-expanded', String(expanded));
      demoToggle.textContent = fr ? (expanded ? 'Masquer les outils' : 'Outils de démo') : (expanded ? 'Hide demo tools' : 'Demo tools');
    }
    demoToggle.addEventListener('click', () => setDemoExpanded(demoContent.hidden));
    progress.title = context.header || 'Direct presentation';
    function sourceButton(key, label, setup = false) {
      const source = choices[active].files[key === 'folder' ? 'demo' : key === 'sqlFolder' ? 'sql' : key];
      if (!source) return;
      const button = document.createElement('button');
      button.textContent = label;
      button.className = 'secondary';
      button.dataset.source = key;
      button.title = source;
      button.addEventListener('click', () => vscode.postMessage({ type: 'openDemoSource', key, demoIndex: active }));
      document.getElementById(setup ? 'setup-actions' : 'source-actions').appendChild(button);
    }
    function selectDemo(position) {
      if (position === active || !choices[position]) return;
      active = position;
      selector.value = String(active);
      const choice = choices[active];
      demoPlan = choice.plan;
      document.getElementById('package-actions').hidden = !choice.folder;
      document.getElementById('result-hint').textContent = choice.expected
        ? (fr ? 'Résultat attendu · ' : 'Expected result · ') + choice.expected : '';
      document.getElementById('trouble').textContent = choice.troubleshooting || '';
      document.getElementById('file-list').textContent = (choice.filesList || []).join('\\n');
      const state = history.get(active);
      demoOutput.textContent = state?.output || '';
      demoOutput.hidden = !demoOutput.textContent;
      demoStatus.textContent = state?.label || '';
      for (const id of ['source-actions', 'setup-actions']) document.getElementById(id).replaceChildren();
      for (const button of document.querySelectorAll('[data-phase]')) {
        button.hidden = !demoPlan.phases[button.dataset.phase].length;
      }
      document.querySelector('[data-phase="prepare"]').textContent = 'Prepare environment';
      const editor = demoPlan.phases.prepare.some(step => step.args.some(arg => typeof arg === 'string' && arg.endsWith('dbeaver.py')));
      if (fr) {
        const names = { prepare: 'Préparer', run: 'Lancer la démo', verify: 'Vérifier la démo', stop: 'Arrêter', cleanup: 'Nettoyer' };
        for (const button of document.querySelectorAll('[data-phase]')) button.textContent = names[button.dataset.phase];
      }
      if (editor) document.querySelector('[data-phase="prepare"]').textContent = fr ? 'Préparer et ouvrir DBeaver' : 'Prepare and open DBeaver';
      demoTitle.textContent = demoPlan.title || 'Classroom demo';
      demoDescription.textContent = demoPlan.description || '';
      demoRequirements.textContent = demoPlan.requirements.length
        ? (fr ? 'Prérequis · ' : 'Required · ') + demoPlan.requirements.join(', ')
        : 'Required services are defined by the demo preflight.';
      if (demoPlan.services.length) demoRequirements.textContent += ' · ' + demoPlan.services.join(', ');
      const duration = demoPlan.durationMinutes ? demoPlan.durationMinutes + ' minute' + (demoPlan.durationMinutes === 1 ? '' : 's') : '';
      const ownership = demoPlan.managedProject ? (fr ? 'Projet · ' : 'Managed project · ') + demoPlan.managedProject : '';
      demoMeta.textContent = [duration, ownership].filter(Boolean).join(' · ');
      sourceButton('sql', fr ? 'Ouvrir le SQL' : 'Open SQL');
      sourceButton('demo', fr ? 'Voir le code de la démo' : 'Open demo code');
      sourceButton('folder', fr ? 'Dossier du code' : 'Show code folder');
      sourceButton('sqlFolder', fr ? 'Dossier SQL' : 'Show SQL folder', true);
      for (const key of ['setup', 'editor', 'compose', 'checks']) {
        if (choices[active].files[key]) sourceButton(key, choices[active].files[key].split('/').pop(), true);
      }
      document.getElementById('commands').textContent = choices[active].commands;
      talkTrack.textContent = (demoPlan.talkTrack || []).join('\\n');
    }
    if (!choices.length) demo.remove();
    else {
      for (const button of document.querySelectorAll('[data-package]')) {
        button.addEventListener('click', () => vscode.postMessage({
          type: 'demoPackage', action: button.dataset.package, demoIndex: active
        }));
      }
      choices.forEach(({plan}, i) => selector.add(new Option(plan.triggerSlide + ' · ' + plan.title, i)));
      selector.hidden = choices.length < 2;
      selector.addEventListener('change', () => selectDemo(Number(selector.value)));
      selectDemo(0);
      setDemoExpanded(false);
      for (const button of document.querySelectorAll('[data-phase]')) {
        button.addEventListener('click', () => {
          button.disabled = true;
          button.blur();
          vscode.postMessage({ type: 'runDemoPhase', phase: button.dataset.phase, demoIndex: active });
        });
      }
    }
    function renderCheckpoint(slideNumber) {
      const warning = context.warnings[slideNumber - 1];
      checkpoint.hidden = !warning;
      checkpoint.textContent = warning;
      if (demoPlan) {
        const target = choices.findLastIndex(({plan}) => plan.triggerSlide <= slideNumber + 2);
        selectDemo(Math.max(0, target));
        setDemoExpanded(demoPlan.triggerSlide === slideNumber);
      }
    }
    function render(nextIndex, notify = true) {
      const target = Math.max(0, Math.min(nextIndex, notes.length - 1));
      if (progress.textContent && target === index) return;
      index = target;
      document.getElementById('previous').disabled = index === 0;
      document.getElementById('next').disabled = index === notes.length - 1;
      document.documentElement.scrollTop = 0;
      const appendix = index >= live;
      const position = index + 1 - (appendix ? live : 0);
      const total = appendix ? notes.length - live : live;
      const section = appendix ? (fr ? 'Annexe' : 'Appendix') : (fr ? 'Diapositive' : 'Slide');
      progress.textContent = section + ' ' + position + (fr ? ' sur ' : ' of ') + total +
        (appendix ? ' · p. ' + (index + 1) : '');
      showSources();
      progressFill.style.width = ((position / total) * 100) + '%';
      note.replaceChildren();
      // Render only authored whole-line emphasis. Never parse instructor text as HTML.
      notes[index].split('\\n').forEach((line, i) => {
        if (i) note.append('\\n');
        const width = line.startsWith('**') && line.endsWith('**') ? 2
          : line.startsWith('*') && line.endsWith('*') ? 1 : 0;
        if (!width) {
          if (!i) return note.append(line);
          for (const text of line.split(/(\\b(?:[A-Z]{2,}(?:_[A-Z]+)*|[a-z]+_[a-z_]+|[a-z]+[A-Z][a-zA-Z]+)\\b)/g)) {
            if (!text) continue;
            if (!/^[a-zA-Z_]{2,}$/.test(text)) { note.append(text); continue; }
            const term = document.createElement('span');
            term.className = 'term';
            term.textContent = text;
            note.append(term);
          }
          return;
        }
        const part = document.createElement(width === 2 ? 'strong' : 'em');
        part.textContent = line.slice(width, -width);
        note.append(part);
      });
      renderCheckpoint(index + 1);
      if (notify) vscode.postMessage({ type: 'setIndex', index });
    }
    document.getElementById('previous').addEventListener('click', () => render(index - 1));
    document.getElementById('next').addEventListener('click', () => render(index + 1));
    document.addEventListener('keydown', (event) => {
      if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey ||
          event.isComposing || event.target.closest?.('input, textarea, select, [contenteditable]')) return;
      if (![' ', 'Backspace', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      if (event.key === ' ' && event.target.closest?.('summary, button:not(#next):not(#previous), a')) return;
      event.preventDefault();
      if (!event.repeat) render(index + ([' ', 'ArrowRight'].includes(event.key) ? 1 : -1));
    });
    window.addEventListener('message', (event) => {
      if (!event.data) return;
      if (event.data.type === 'setIndex') render(event.data.index, false);
      if (['demoOutput', 'demoStatus'].includes(event.data.type)) {
        const key = event.data.demoIndex ?? active;
        const state = history.get(key) || {output: '', label: ''};
        if (event.data.type === 'demoOutput') state.output += event.data.text;
        else {
          busy = Boolean(event.data.running);
          for (const button of document.querySelectorAll('[data-phase]')) button.disabled = busy;
          state.label = event.data.label;
        }
        history.set(key, state);
        if (active === key) {
          demoStatus.textContent = state.label;
          demoOutput.hidden = !state.output;
          demoOutput.textContent = state.output;
        }
      }
    });
    render(0, false);
  </script>
</body>
</html>`;
}

function sendDemoMessage(message) {
  if (session && session.notesPanel) session.notesPanel.webview.postMessage({ ...message, demoIndex: session.runningIndex });
}

function updateViews(index) {
  if (!session) return;
  session.currentIndex = clampSlideIndex(index, session.notes.length);
  if (session.presentationPanel) {
    session.presentationPanel.webview.postMessage({ type: "setPage", index: session.currentIndex });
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

function unitLabel({ weekKey, language, title }) {
  if (weekKey === "00") return title || (language === "fr" ? "Plan et outils" : "Course Outline");
  return "Week " + weekKey;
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
    <div class="resource" id="assignment-row"><span class="resource-label">Assignment</span><button id="assignment">Open assignment</button></div>
    <div class="resource" id="quiz-row"><span class="resource-label">Quiz</span><button id="quiz">Open quiz</button></div>
    <div class="resource" id="demo-row"><span class="resource-label" id="demo-count"></span></div>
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
    const rows = { assignment: document.getElementById('assignment-row'), lab: document.getElementById('lab-row'), quiz: document.getElementById('quiz-row') };
    document.getElementById('set-root').addEventListener('click', () => vscode.postMessage({ type: 'setRoot' }));
    document.getElementById('load').addEventListener('click', () => {
      if (week.value) vscode.postMessage({ type: 'loadWeek', week: week.value, language: language.value, layout: layout.value });
    });
    document.getElementById('present').addEventListener('click', () => vscode.postMessage({ type: 'present' }));
    document.getElementById('lab').addEventListener('click', () => vscode.postMessage({ type: 'openResource', resource: 'lab' }));
    document.getElementById('assignment').addEventListener('click', () => vscode.postMessage({ type: 'openResource', resource: 'assignment' }));
    document.getElementById('quiz').addEventListener('click', () => vscode.postMessage({ type: 'openResource', resource: 'quiz' }));

    function localizeOrientation() {
      const option = week.querySelector('option[value="00"]');
      if (option?.dataset[language.value]) option.textContent = option.dataset[language.value];
    }
    language.addEventListener('change', localizeOrientation);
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
          if (item.titles?.en) option.dataset.en = item.titles.en;
          if (item.titles?.fr) option.dataset.fr = item.titles.fr;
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
      localizeOrientation();
      if (!data.resolved) { card.hidden = true; return; }
      card.hidden = false;
      document.getElementById('header').textContent = data.resolved.header;
      document.getElementById('objective').textContent = data.resolved.objective || 'Objective not listed in the manifest.';
      const count = data.resolved.demoCount;
      const french = data.resolved.language === 'fr';
      document.getElementById('demo-count').textContent = count
        ? count + (french ? ' démo' : ' demo') + (count === 1 ? '' : 's')
        : (french ? 'Aucune démo' : 'No demos');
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
        label: weekKey === "00" ? title : `Week ${weekKey} · ${title}`,
        titles: weekKey === "00" ? unit.title : null,
        title,
        objective: localized(unit.objective, manifest.defaultLanguage || "en"),
        hasAssignment: Boolean(unit.assignment),
        hasLab: Boolean(unit.lab),
        hasQuiz: Boolean(unit.quiz),
        hasDemo: Boolean(unit.demos?.length || unit.demo),
      };
    }).sort((left, right) => left.weekKey.localeCompare(right.weekKey, undefined, { numeric: true }));
    const resolved = this.current && {
      header: `${this.current.resolved.courseId} · ${unitLabel(this.current.resolved)} · ${this.current.resolved.language.toUpperCase()}${this.current.resolved.weekKey === "00" ? "" : " · " + this.current.resolved.title}`,
      weekKey: this.current.resolved.weekKey,
      language: this.current.resolved.language,
      objective: this.current.resolved.objective,
      presentation: true,
      assignment: Boolean(this.current.resolved.assignment),
      lab: Boolean(this.current.resolved.lab),
      quiz: Boolean(this.current.resolved.quiz),
      demoCount: this.current.resolved.demos.length,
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
      this.sendState("Week loaded. Choose Present to open slides and teaching tools.");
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

  async presentCurrent() {
    if (!this.current) return;
    await openLinkedPresenter({
      pdfPath: this.current.pdfPath,
      instructorPath: this.current.instructorPath,
      title: `${this.current.resolved.courseId} ${unitLabel(this.current.resolved)} ${this.current.resolved.language.toUpperCase()}`,
      resolved: this.current.resolved,
      manifestRoot: this.current.manifestRoot,
      layout: this.presentationLayout,
    });

  }

  async openResource(resource) {
    if (!this.current || !this.current.resolved[resource]) return;
    try {
      const resourcePath = resolveManifestPath(this.current.manifestRoot, this.current.resolved[resource]);
      const document = await vscode.workspace.openTextDocument(vscode.Uri.file(resourcePath));
      await vscode.window.showTextDocument(document, session?.notesPanel?.viewColumn || vscode.ViewColumn.One);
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
  const current = session;
  const writer = new vscode.EventEmitter();
  let pending = [];
  let activeChild;
  const pty = {
    onDidWrite: writer.event,
    open: () => {
      for (const text of pending || []) writer.fire(text);
      pending = null;
    },
    close: () => {
      if (current.demoTerminal?.terminal === terminal) current.demoTerminal = undefined;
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
    write: (value) => pending ? pending.push(terminalText(value)) : writer.fire(terminalText(value)),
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
  const current = session;
  return new Promise((resolve, reject) => {
    terminalState.write(`\n$ ${formatCommand(step)}\n`);
    sendDemoMessage({ type: "demoOutput", text: `\n$ ${formatCommand(step)}\n` });
    const child = spawn(step.program, step.args, { cwd, shell: false, windowsHide: true });
    terminalState.setChild(child);
    const forward = (chunk) => {
      const text = String(chunk);
      terminalState.write(text);
      if (session === current) sendDemoMessage({ type: "demoOutput", text });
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

async function runDemoPhase(phase, demoIndex = 0) {
  if (!session || !session.resolved || session.demoRunning) return;
  if (!["prepare", "run", "verify", "stop", "cleanup"].includes(phase)) return;
  if (!Number.isInteger(demoIndex)) return;
  const plan = resolveDemoPlan(session.resolved.demos[demoIndex], process.platform);
  const steps = plan ? plan.phases[phase] || [] : [];
  if (!steps.length) return;
  const current = session;
  current.runningIndex = demoIndex;
  current.demoRunning = true;
  const terminalState = ensureDemoTerminal();
  sendDemoMessage({ type: "demoStatus", running: true, label: `${phase} running in the VS Code terminal...` });
  terminalState.write(`\n=== ${phase.toUpperCase()} · ${plan.title} ===\n`);
  try {
    for (const step of steps) {
      if (session !== current || current.demoTerminal !== terminalState) return;
      terminalState.write(step.label + "\n");
      const demo = current.resolved.demos[demoIndex];
      const cwd = demo.folder && !step.instructor ? demoDirectory(current.manifestRoot, demo) : current.manifestRoot;
      terminalState.write(cwd + "\n");
      await runCommand(step, cwd, terminalState);
      if (session !== current) return;
    }
    terminalState.write(`\n=== ${phase.toUpperCase()} complete ===\n`);
    sendDemoMessage({ type: "demoStatus", running: false, label: `${phase} complete` });
  } catch (error) {
    if (session !== current) return;
    terminalState.write(`\nFAILED: ${error.message}\n`);
    sendDemoMessage({ type: "demoOutput", text: `\nFAILED: ${error.message}\n` });
    sendDemoMessage({ type: "demoStatus", running: false, label: `${phase} failed — see terminal` });
    vscode.window.showErrorMessage(`${phase} failed: ${error.message}. See the Course demo terminal.`);
  } finally {
    current.demoRunning = false;
  }
}

async function handleDemoPackage(current, { action, demoIndex }) {
  const demo = current.resolved?.demos?.[demoIndex];
  if (!Number.isInteger(demoIndex) || !demo?.folder) return;
  try {
    const folder = demoDirectory(current.manifestRoot, demo);
    if (action === "workspace") return await openFolder(vscode, folder, demo, workspaceDemo);
    if (action === "terminal") {
      vscode.window.createTerminal({ name: demo.id, cwd: folder }).show();
    }
    if (action === "export") {
      const file = await exportDemo(current.manifestRoot, demo, current.resolved.courseId);
      const label = current.resolved.language === "fr" ? "ZIP exporté" : "ZIP exported";
      vscode.window.showInformationMessage(label + " · " + file);
      await vscode.commands.executeCommand("revealFileInOS", vscode.Uri.file(file));
    }
  } catch (error) {
    vscode.window.showErrorMessage(demo.id + " · " + error.message);
  }
}

async function openDemoSource(current, key, demoIndex = 0) {
  const allowed = ["demo", "sql", "folder", "sqlFolder", "setup", "editor", "compose", "checks"];
  if (!allowed.includes(key)) return;
  const demo = current.resolved?.demos[demoIndex];
  const source = demo?.sourceFiles?.[key === "folder" ? "demo" : key === "sqlFolder" ? "sql" : key];
  if (!source) return;
  try {
    const root = fs.realpathSync(current.manifestRoot);
    const file = fs.realpathSync(resolveManifestPath(root, source));
    resolveManifestPath(root, file);
    const uri = vscode.Uri.file(file);
    if (key === "folder" || key === "sqlFolder") return await vscode.commands.executeCommand("revealFileInOS", uri);
    const document = await vscode.workspace.openTextDocument(uri);
    const options = { viewColumn: current.notesPanel.viewColumn, preview: false };
    if (key === "demo" && demo.entryPoint) {
      const line = document.getText().split(/\r?\n/).findIndex(text => text.startsWith("def " + demo.entryPoint + "("));
      if (line < 0) throw new Error("Missing entry point " + demo.entryPoint);
      options.selection = new vscode.Range(line, 0, line, 0);
    }
    if (session === current) await vscode.window.showTextDocument(document, options);
  } catch (error) {
    vscode.window.showErrorMessage("Cannot open " + source + ". " + error.message);
  }
}

function runDemo() {
  return runDemoPhase("run");
}

function closeSession(current = session) {
  if (!current) return;
  if (session === current) session = undefined;
  current.demoTerminal?.terminal.dispose?.();
  if (current.presentationPanel) current.presentationPanel.dispose();
  if (current.notesPanel) current.notesPanel.dispose();
}

async function openLinkedPresenter({ pdfPath, instructorPath, title, resolved, manifestRoot, layout = "two-screen" }) {
  let notes, references, language;
  try {
    const markdown = fs.readFileSync(instructorPath, "utf8");
    notes = extractNotesBySlide(markdown);
    references = extractReferencesBySlide(markdown);
    language = resolved?.language || (/Speaker notes \(fr\):/i.test(markdown) ? "fr" : "en");
  } catch (error) {
    vscode.window.showErrorMessage(`Could not read instructor deck: ${error.message}`);
    return;
  }
  if (!notes.length || notes.some((note) => !note)) {
    vscode.window.showErrorMessage("Every instructor slide must contain Marp speaker notes.");
    return;
  }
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
  const choices = (resolved?.demos || []).map(d => {
    const plan = resolveDemoPlan(d);
    const commands = Object.entries(plan.phases)
      .flatMap(([phase, steps]) => steps.map(step => phase + "  ·  " + formatCommand(step))).join("\n");
    return { plan, files: d.sourceFiles || {}, commands, folder: d.folder,
      filesList: d.files, expected: d.expected, troubleshooting: d.troubleshooting };
  });
  const previous = session;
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
    ? `${resolved.courseId} · ${unitLabel(resolved)} · ${resolved.language.toUpperCase()}${resolved.weekKey === "00" ? "" : " · " + resolved.title}`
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
  const current = session;
  // VS Code removes empty editor groups asynchronously. Keep both populated
  // while switching decks so a late close cannot undo the selected split.
  if (previous) closeSession(previous);
  current.presentationPanel.webview.onDidReceiveMessage((message) => {
    if (session === current && message?.type === "navigate" && [-1, 1].includes(message.delta)) {
      updateViews(current.currentIndex + message.delta);
      current.notesPanel.webview.postMessage({ type: "setIndex", index: current.currentIndex });
    }
    if (session === current && message?.type === "viewerReady") {
      current.presentationPanel?.webview.postMessage({ type: "setPage", index: current.currentIndex });
    }
  });
  current.presentationPanel.webview.html = presentationHtml(pdfPath, notes.length);
  session.notesPanel.webview.html = notesHtml(session.notesPanel.webview, notes, {
    header,
    choices, references, language, liveSlides: resolved?.liveSlides,
    warnings: buildEventWarnings(choices[0]?.plan, [...(resolved?.events || []),
      ...choices.slice(1).map(({plan}) => ({ triggerSlide: plan.triggerSlide, label: plan.title }))], notes.length, language),
  });
  session.notesPanel.webview.onDidReceiveMessage((message) => {
    if (session !== current) return;
    if (message && message.type === "setIndex") updateViews(message.index);
    if (message?.type === "demoPackage") return handleDemoPackage(current, message);
    if (message?.type === "openDemoSource") return openDemoSource(current, message.key, message.demoIndex);
    if (message?.type === "openSource" && message.index === current.currentIndex && Number.isInteger(message.source)) {
      const item = references[current.currentIndex]?.[message.source];
      if (item) return vscode.env.openExternal(vscode.Uri.parse(item.url));
    }
    if (message && message.type === "runDemoPhase") return runDemoPhase(message.phase, message.demoIndex);
  });
  session.notesPanel.onDidDispose(() => {
    if (session === current) closeSession();
  });
  session.presentationPanel.onDidDispose(() => {
    if (session === current) current.presentationPanel = undefined;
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
  const defaultCoordinate = `${typeof manifest.course === "object" ? manifest.course.id : manifest.course || "course"}:${manifest.units?.["week-00"] ? "week-00" : "week-01"}`;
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
      title: `${resolved.courseId} ${unitLabel(resolved)} ${resolved.language.toUpperCase()}`,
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
