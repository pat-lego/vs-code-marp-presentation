"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { expectedWarning, displayedNote, expectedProgress } = require("./support/event-expectations");
const { extractNotesBySlide } = require("../src/core");
const { createMockVscode } = require("./support/mock-vscode");
const {
  createSuccessfulSpawn,
  executeNotesWebview,
  loadExtensionWithMock,
} = require("./support/extension-harness");

const courseRoot = path.resolve(__dirname, "../../courses/INF1099");
const manifestPath = path.join(courseRoot, "course.json");
const languages = ["en", "fr"];
const layouts = ["two-screen", "one-screen"];
const phases = ["prepare", "run", "verify", "stop", "cleanup"];

function resolveWeekKey(key) {
  const match = String(key).match(/(\d{1,2})$/);
  return match ? match[1].padStart(2, "0") : key;
}

function waitForMessage(panel, predicate, label) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + 2000;
    const poll = () => {
      const message = panel.webview.messages.find(predicate);
      if (message) return resolve(message);
      if (Date.now() >= deadline) return reject(new Error(`Timed out waiting for ${label}`));
      setImmediate(poll);
    };
    poll();
  });
}

async function openCourseWeek(api, vscode, language, layout, weekKey) {
  await api.courseProvider.loadWeek(weekKey, language, layout);
  await api.courseProvider.presentCurrent(false);
  const panels = vscode.__state.panels.slice(-2);
  const presentation = panels.find((panel) => panel.viewType === "marpStudentPresentation");
  const notes = panels.find((panel) => panel.viewType === "marpInstructorNotes");
  assert.ok(presentation, `${weekKey}/${language}/${layout}: student panel was not created`);
  assert.ok(notes, `${weekKey}/${language}/${layout}: notes panel was not created`);
  assert.equal(
    presentation.viewColumn,
    layout === "one-screen" ? vscode.ViewColumn.One : vscode.ViewColumn.Two,
    `${weekKey}/${language}/${layout}: student panel column`,
  );
  assert.equal(
    notes.viewColumn,
    layout === "one-screen" ? vscode.ViewColumn.Two : vscode.ViewColumn.One,
    `${weekKey}/${language}/${layout}: notes panel column`,
  );
  return { presentation, notes };
}

async function exerciseEverySlide(notesPanel, expectedNotes, label, unit, language, links, state) {
  const { dom, outbound } = executeNotesWebview(notesPanel, message => notesPanel.webview.receiveMessage(message));
  const cue = dom.window.document.querySelector("#note-card > strong#checkpoint");
  for (const [i, demo] of unit.demos.entries()) {
  const select = dom.window.document.querySelector("#demo-select");
  select.value = String(i);
  select.dispatchEvent(new dom.window.Event("change"));
  const script = language === "fr" ? demo.translations.fr : demo;
  assert.equal(dom.window.document.querySelector("#talk-track").textContent, script.talkTrack.join("\n"));
  assert.equal(dom.window.document.querySelector("#demo-title").textContent, script.title);
  assert.equal(dom.window.document.querySelector("#demo-description").textContent, script.description);
  assert.equal(dom.window.document.querySelector("#diagram-visual"), null);
  dom.window.document.querySelector("#demo-toggle").click();
  assert.equal(dom.window.document.querySelectorAll("[data-phase]").length, 5);
  assert.equal(dom.window.document.querySelectorAll("[data-package]").length, 3);
  assert.ok(dom.window.document.querySelector("#result-hint").textContent.includes(script.expected));
  assert.equal(dom.window.document.querySelector("#trouble").textContent, script.troubleshooting);
  const files = demo.sourceFiles;
  assert.match(dom.window.document.querySelector("#commands").textContent, /demo\.py run/);
  for (const key of ["sql", "demo", "setup", "editor", "compose", "checks", "folder", "sqlFolder"]) {
    const button = dom.window.document.querySelector('[data-source="' + key + '"]');
    if (!files[key === "folder" ? "demo" : key === "sqlFolder" ? "sql" : key]) {
      assert.equal(button, null);
      continue;
    }
    button.click();
    await new Promise(resolve => setImmediate(resolve));
    const file = path.join(courseRoot, files[key === "folder" ? "demo" : key === "sqlFolder" ? "sql" : key]);
    if (key === "folder" || key === "sqlFolder") {
      assert.equal(state.layoutCommands.at(-1).name, "revealFileInOS");
      assert.equal(state.layoutCommands.at(-1).args[0].fsPath, file);
    } else {
      const { doc, options } = state.documents.at(-1);
      assert.equal(doc.uri.fsPath, file);
      assert.equal(options.viewColumn, notesPanel.viewColumn);
      if (key === "demo") assert.ok(doc.getText().split("\n")[options.selection.line].startsWith("def " + demo.entryPoint + "("));
    }
  }
  dom.window.document.querySelector("#demo-toggle").click();
  select.value = "0";
  select.dispatchEvent(new dom.window.Event("change"));
  }
  outbound.length = 0;
  const checkCue = number => {
    const expected = expectedWarning(unit, number, language);
    assert.equal(cue.textContent, expected, label + " warning " + number);
    assert.equal(cue.hidden, !expected, label + " visibility " + number);
  };
  const progress = n => expectedProgress(language, n, unit.liveSlides, expectedNotes.length);
  function assertBar(page) {
    const live = unit.liveSlides;
    const fraction = page <= live ? page / live : (page - live) / (expectedNotes.length - live);
    const width = parseFloat(dom.window.document.querySelector("#progress-fill").style.width);
    assert.ok(Math.abs(width - 100 * fraction) < 0.001, label + " progress bar on " + page);
  }
  assert.equal(dom.window.document.documentElement.lang, language);
  assert.equal(dom.window.document.querySelector("#progress").textContent, progress(1), `${label}: initial slide`);
  for (let index = 0; index < expectedNotes.length; index += 1) {
    assert.equal(dom.window.document.querySelector("#progress").textContent, progress(index + 1), `${label}: progress ${index + 1}`);
    assert.equal(dom.window.document.querySelector("#note").textContent, displayedNote(expectedNotes[index]), `${label}: note ${index + 1}`);
    const question = expectedNotes[index].split("\n").find(l => l.startsWith("**"));
    if (question) {
      assert.equal(dom.window.document.querySelector("#note strong").textContent, displayedNote(question));
      assert.ok(dom.window.document.querySelector("#note em").textContent.trim());
    }
    const selected = unit.demos.find(d => d.triggerSlide === index + 1);
    if (selected) assert.equal(dom.window.document.querySelector("#demo-select").selectedIndex, unit.demos.indexOf(selected));
    assertBar(index + 1);
    checkCue(index + 1);
    const section = dom.window.document.querySelector("#sources");
    assert.equal(section.hidden, !links[index].length);
    assert.equal(section.open, false);
    const buttons = [...section.querySelectorAll("button")];
    assert.deepEqual(buttons.map(b => b.title), links[index]);
    if (buttons.length) {
      section.querySelector("summary").click();
      assert.equal(section.open, true);
      buttons[0].click();
      assert.equal(state.opened.at(-1), links[index][0]);
    }
    if (index < expectedNotes.length - 1) {
      outbound.length = 0;
      dom.window.document.querySelector("#next").click();
      assert.equal(outbound.length, 1, `${label}: next message ${index + 1}`);
      assert.equal(outbound[0].type, "setIndex", `${label}: next message type ${index + 1}`);
      assert.equal(outbound[0].index, index + 1, `${label}: next message index ${index + 1}`);
      dom.window.dispatchEvent(new dom.window.MessageEvent("message", { data: { type: "setIndex", index: index + 1 } }));
    }
  }
  for (let index = expectedNotes.length - 1; index > 0; index -= 1) {
    outbound.length = 0;
    dom.window.document.querySelector("#previous").click();
    assert.equal(outbound.length, 1, `${label}: previous message ${index}`);
    assert.equal(outbound[0].index, index - 1, `${label}: previous message index ${index}`);
    dom.window.dispatchEvent(new dom.window.MessageEvent("message", { data: { type: "setIndex", index: index - 1 } }));
    assertBar(index);
    assert.equal(dom.window.document.querySelector("#progress").textContent, progress(index));
    checkCue(index);
  }
  // Simulate host jumps without stepping through the intervening slides.
  outbound.length = 0;
  for (const index of [expectedNotes.length - 1, 10, 11, 0].filter(i => i < expectedNotes.length)) {
    dom.window.dispatchEvent(new dom.window.MessageEvent("message", { data: { type: "setIndex", index } }));
    assertBar(index + 1);
    checkCue(index + 1);
    assert.equal(outbound.length, 0);
  }
  dom.window.close();
}

async function exerciseDemoPhases(api, notesPanel, label, i) {
  for (const phase of phases) {
    notesPanel.webview.messages.length = 0;
    const { dom, outbound } = executeNotesWebview(notesPanel, (message) => {
      if (message.type === "runDemoPhase") return notesPanel.webview.receiveMessage(message);
      return undefined;
    });
    const select = dom.window.document.querySelector("#demo-select");
    select.value = String(i);
    select.dispatchEvent(new dom.window.Event("change"));
    dom.window.document.querySelector("#demo-toggle").click();
    assert.equal(dom.window.document.querySelector("#demo-content").hidden, false);
    const button = dom.window.document.querySelector(`[data-phase="${phase}"]`);
    assert.ok(button, `${label}: ${phase} button missing`);
    button.click();
    assert.equal(outbound.length, 1, `${label}: ${phase} button message`);
    assert.equal(outbound[0].type, "runDemoPhase", `${label}: ${phase} message type`);
    assert.equal(outbound[0].phase, phase, `${label}: ${phase} message phase`);
    await waitForMessage(notesPanel, (message) => message.type === "demoStatus" && message.running === false, `${label}: ${phase} completion`);
    assert.equal(notesPanel.webview.messages.some((message) => message.type === "demoOutput"), true, `${label}: ${phase} output`);
    dom.window.close();
  }
}

test("INF1099 exhaustive UI validation covers every slide, language, layout and demo", { timeout: 120000 }, async () => {
  assert.equal(fs.existsSync(manifestPath), true, `Course manifest missing: ${manifestPath}`);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const refs = JSON.parse(fs.readFileSync(path.join(courseRoot, "teacher/source/slide-references.json"), "utf8"));
  const { getDocument } = require("pdfjs-dist/build/pdf.js");
  const vscode = createMockVscode();
  const extension = loadExtensionWithMock(vscode, createSuccessfulSpawn(vscode.__state));
  const context = vscode.__createContext({
    "marpPresentation.courseManifest": manifestPath,
    "marpPresentation.presentationLayout": "two-screen",
  });
  const api = extension.activate(context);
  const sidebar = vscode.__createWebviewView();
  api.courseProvider.resolveWebviewView(sidebar);

  let presentationCount = 0;
  let demoCount = 0;
  let slideStates = 0;
  let demoPhaseExecutions = 0;
  for (const [unitKey, unit] of Object.entries(manifest.units)) {
    const weekKey = resolveWeekKey(unitKey);
    for (const language of languages) {
      const presentation = unit.presentation[language];
      const instructorPath = path.join(courseRoot, presentation.instructorMarkdown);
      const studentPdfPath = path.join(courseRoot, presentation.studentPdf);
      assert.equal(fs.existsSync(instructorPath), true, `${unitKey}/${language}: instructor deck missing`);
      assert.equal(fs.existsSync(studentPdfPath), true, `${unitKey}/${language}: student PDF missing`);
      const expectedNotes = extractNotesBySlide(fs.readFileSync(instructorPath, "utf8"));
      assert.ok(expectedNotes.length > 0, `${unitKey}/${language}: no slides`);
      const pdfDocument = await getDocument({
        data: new Uint8Array(fs.readFileSync(studentPdfPath)),
      }).promise;
      assert.equal(pdfDocument.numPages, expectedNotes.length, `${unitKey}/${language}: PDF and instructor slide counts differ`);
      await pdfDocument.destroy();
      for (const layout of layouts) {
        const { notes, presentation } = await openCourseWeek(api, vscode, language, layout, weekKey);
        assert.ok(!presentation.webview.html.includes('id="checkpoint"'));
        assert.ok(!presentation.webview.html.includes('id="sources"'));
        const links = Object.values(refs.slides[unitKey]).map(row => row.ids.map(id => refs.sources[id].url));
        await exerciseEverySlide(notes, expectedNotes, `${unitKey}/${language}/${layout}`, unit, language, links, vscode.__state);
        for (const kind of ["assignment", "quiz", "lab"]) {
          if (!unit[kind]) continue;
          await api.courseProvider.openResource(kind);
          const { doc, options } = vscode.__state.documents.at(-1);
          assert.equal(doc.uri.fsPath, path.join(courseRoot, unit[kind][language]));
          assert.equal(options, notes.viewColumn);
        }
        presentationCount += 1;
        slideStates += expectedNotes.length;
        for (const [i, demo] of unit.demos.entries()) {
          const start = vscode.__state.spawned.length;
          assert.match(notes.webview.html, language === "en" ? /Demo checkpoint/ : /Démo maintenant/);
          await exerciseDemoPhases(api, notes, weekKey, i);
          const spawned = vscode.__state.spawned.slice(start);
          for (const call of spawned.filter(s => s.args.includes("demo.py"))) {
            assert.equal(call.options.cwd, path.join(courseRoot, demo.folder));
          }
          const calls = spawned.filter(s => s.args.includes("tooling/dbeaver.py"));
          assert.deepEqual(spawned.filter(s => s.args.includes("demo.py")).map(s => s.args.slice(-1)),
            phases.map(phase => [phase]));
          assert.equal(calls.length, Number(Boolean(demo.sourceFiles.editor)));
          if (calls.length) {
            assert.deepEqual(calls.at(-1).args.slice(-4), ["--week", String(Number(weekKey)), "--sql", demo.sourceFiles.sql]);
            assert.match(vscode.__state.terminals.at(-1).output, /demo.py prepare[\s\S]+dbeaver.py --week [0-9]+[\s\S]+PREPARE complete/);
          }
          demoCount += 1;
          demoPhaseExecutions += phases.length;
        }
      }
    }
  }

  assert.equal(presentationCount, Object.keys(manifest.units).length * languages.length * layouts.length);
  assert.equal(demoCount, Object.values(manifest.units).flatMap(unit => unit.demos).length * languages.length * layouts.length);
  assert.equal(vscode.__state.errors.length, 0, `Unexpected UI errors: ${vscode.__state.errors.join(" | ")}`);
  assert.ok(vscode.__state.spawned.length > 0, "Demo phases did not invoke the mocked process boundary");
  console.log(`Exhaustive coverage: ${presentationCount} presentation sessions, ${slideStates} slide states, ${demoCount} demo sessions, ${demoPhaseExecutions} mocked demo phases.`);
  extension.deactivate();
});

test("failed preparation preserves terminal diagnostics and never reports readiness", async () => {
  for (const failAt of ["demo.py", "dbeaver.py"]) {
    const vscode = createMockVscode();
    const state = vscode.__state;
    const success = createSuccessfulSpawn(state);
    const extension = loadExtensionWithMock(vscode, (program, args, options) => {
      const child = success(program, args, options);
      if (args.some(arg => arg.endsWith(failAt))) {
        // Replace the simulated child outcome before the queued close event.
        const emit = child.emit.bind(child);
        child.emit = (event, ...values) => {
          if (event !== "close") return emit(event, ...values);
          child.stderr.emit("data", Buffer.from("Lab setup interrupted\\n"));
          return emit("close", 1);
        };
      }
      return child;
    });
    const api = extension.activate(vscode.__createContext({ "marpPresentation.courseManifest": manifestPath }));
    api.courseProvider.resolveWebviewView(vscode.__createWebviewView());
    await api.courseProvider.loadWeek("03", "fr", "one-screen");
    await api.courseProvider.presentCurrent();
    assert.equal(state.spawned.length, 0);
    await state.panels.at(-1).webview.receiveMessage({type: "runDemoPhase", phase: "prepare", demoIndex: 0});
    assert.equal(state.spawned.length, failAt === "demo.py" ? 1 : 2);
    const terminal = state.terminals.at(-1);
    assert.ok(terminal.showCount > 0);
    assert.match(terminal.output, /Lab setup interrupted/);
    assert.match(terminal.output, /FAILED/);
    assert.doesNotMatch(terminal.output, /PREPARE complete/);
    assert.equal(state.errors.length, 1);
    assert.match(state.panels.at(-1).webview.messages.at(-1).label, /failed/);
    extension.deactivate();
  }
});
