"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  buildPresentationModel,
  buildDemoInstructions,
  clampSlideIndex,
  escapeHtml,
  extractNotesBySlide,
  extractSpeakerNotes,
  extractReferencesBySlide,
  parseCourseCoordinate,
  resolveCommand,
  resolveCourseLayout,
  resolveCourseCoordinate,
  resolveDemoPhase,
  resolveDemoPlan,
  resolveDemoSteps,
  resolveManifestPath,
  resolvePresentationLayout,
  splitMarpSlides,
  getDemoCheckpoint,
  buildEventWarnings,
} = require("../src/core");

const deck = `---\nmarp: true\n---\n# One\n\n---\n# Two`;
const instructorDeck = `---\nmarp: true\n---\n# One\n<!--\nSpeaker notes (English only):\nFirst note\n-->\n\n---\n# Two\n<!--\nSpeaker notes (English only):\nSecond note\n-->`;

test("splitMarpSlides separates front matter and slides", () => {
  const result = splitMarpSlides(deck);
  assert.match(result.frontMatter, /marp: true/);
  assert.equal(result.slides.length, 2);
  assert.match(result.slides[0], /# One/);
});

test("extractSpeakerNotes reads one HTML speaker note", () => {
  assert.equal(extractSpeakerNotes(instructorDeck.split("\n---\n")[1]), "First note");
});

test("extractNotesBySlide returns notes in slide order", () => {
  assert.deepEqual(extractNotesBySlide(instructorDeck), ["First note", "Second note"]);
});

test("buildPresentationModel combines student slides and instructor notes", () => {
  const model = buildPresentationModel(deck, instructorDeck);
  assert.equal(model.slideCount, 2);
  assert.equal(model.hasStudentSlides, true);
  assert.deepEqual(model.notes, ["First note", "Second note"]);
});

test("buildPresentationModel rejects mismatched slide counts", () => {
  assert.throws(() => buildPresentationModel(deck, instructorDeck + "\n\n---\n# Extra"), /slide counts differ/);
});

test("clampSlideIndex keeps values in range", () => {
  assert.equal(clampSlideIndex(-2, 3), 0);
  assert.equal(clampSlideIndex(1, 3), 1);
  assert.equal(clampSlideIndex(9, 3), 2);
});

test("clampSlideIndex rejects invalid inputs", () => {
  assert.throws(() => clampSlideIndex(1.5, 3), TypeError);
  assert.throws(() => clampSlideIndex(1, 0), RangeError);
});

test("escapeHtml protects HTML-sensitive characters", () => {
  assert.equal(escapeHtml(`<x a=\"b\">&'`), "&lt;x a=&quot;b&quot;&gt;&amp;&#39;");
});

test("resolvePresentationLayout keeps screen arrangement explicit", () => {
  assert.equal(resolvePresentationLayout("one-screen"), "one-screen");
  assert.equal(resolvePresentationLayout("two-screen"), "two-screen");
  assert.equal(resolvePresentationLayout("unknown"), "two-screen");
  assert.equal(resolvePresentationLayout(undefined, "one-screen"), "one-screen");
});

test("parseCourseCoordinate accepts a week and optional language", () => {
  assert.deepEqual(parseCourseCoordinate("INF1099:week-03:fr"), {
    courseId: "INF1099",
    weekNumber: 3,
    weekKey: "03",
    language: "fr",
  });
});

test("Course 0 accepts short and localized coordinates", () => {
  for (const part of ["0", "week-00", "semaine-00"]) {
    assert.equal(parseCourseCoordinate("INF1099:" + part + ":fr").weekKey, "00");
  }
  assert.throws(() => parseCourseCoordinate("INF1099:-1"));
});

test("parseCourseCoordinate rejects malformed coordinates", () => {
  assert.throws(() => parseCourseCoordinate("INF1099"), /course:week/);
  assert.throws(() => parseCourseCoordinate("INF1099:week-03:es"), /Language/);
});

test("resolveCourseLayout provides audience-first defaults and accepts overrides", () => {
  assert.deepEqual(resolveCourseLayout({}), {
    teacher: "teacher",
    student: "student",
    tooling: "tooling",
  });
  assert.deepEqual(resolveCourseLayout({ layout: { teacher: "instructor", student: "learners" } }), {
    teacher: "instructor",
    student: "learners",
    tooling: "tooling",
  });
  assert.throws(() => resolveCourseLayout({ layout: { student: "../private" } }), /inside the course root/);
});

test("resolveCourseCoordinate maps a generic manifest unit", () => {
  const manifest = {
    course: { id: "INF1099" },
    units: {
      "week-03": {
        title: { en: "Users", fr: "Utilisateurs" },
        objective: { en: "Explain users", fr: "Expliquer les utilisateurs" },
        presentation: {
          en: { studentPdf: "en.pdf", instructorMarkdown: "en.md" },
          fr: { studentPdf: "fr.pdf", instructorMarkdown: "fr.md" },
        },
        lab: { en: "en/lab.md", fr: "fr/lab.md" },
        quiz: null,
        demo: null,
      },
    },
  };
  const result = resolveCourseCoordinate(manifest, "INF1099:week-03:fr");
  assert.equal(result.title, "Utilisateurs");
  assert.equal(result.presentation.pdf, "fr.pdf");
  assert.equal(result.presentation.instructor, "fr.md");
  assert.equal(result.objective, "Expliquer les utilisateurs");
  assert.equal(result.lab, "fr/lab.md");
  assert.deepEqual(result.layout, {
    teacher: "teacher",
    student: "student",
    tooling: "tooling",
  });
});

test("resolveManifestPath rejects paths outside the manifest root", () => {
  assert.throws(() => resolveManifestPath("/courses/INF1099", "../secrets.txt"), /escapes/);
});

test("resolveCommand normalizes portable Python runtimes", () => {
  assert.deepEqual(resolveCommand({ runtime: "python", script: "tooling/bootstrap.py" }, "win32"), {
    program: "py",
    args: ["-3", "tooling/bootstrap.py"],
  });
  assert.deepEqual(resolveCommand({ runtime: "python", script: "tooling/bootstrap.py" }, "darwin"), {
    program: "python3",
    args: ["tooling/bootstrap.py"],
  });
});

test("resolveCommand rejects unsupported or incomplete runtimes", () => {
  assert.throws(() => resolveCommand({ runtime: "python" }, "darwin"), /require a script/);
  assert.throws(() => resolveCommand({ runtime: "shell", script: "demo.sh" }, "darwin"), /Unsupported demo runtime/);
});

test("resolveDemoSteps expands bootstrap and showcase steps", () => {
  const steps = resolveDemoSteps({
    bootstrap: { runtime: "python", script: "bootstrap.py" },
    showcase: { runtime: "python", script: "demo.py" },
  }, "darwin");
  assert.equal(steps.length, 2);
  assert.equal(steps[0].label, "Bootstrap demo");
  assert.equal(steps[1].label, "Run showcase");
});

test("resolveDemoPlan resolves lifecycle phases and checkpoint metadata", () => {
  const demo = {
    id: "sample-demo",
    triggerSlide: 9,
    diagram: "tooling/demo.mmd",
    talkTrack: ["Explain the boundary."],
    phases: {
      preflight: [{ label: "Check Docker", command: { runtime: "python", script: "demo.py", arguments: ["preflight"] } }],
      prepare: [{ label: "Start services", command: { runtime: "python", script: "demo.py", arguments: ["prepare"] } }],
      run: [{ label: "Show result", command: { runtime: "python", script: "demo.py", arguments: ["run"] } }],
      verify: [{ label: "Verify", command: { runtime: "python", script: "demo.py", arguments: ["verify"] } }],
      cleanup: [{ label: "Clean up", command: { runtime: "python", script: "demo.py", arguments: ["cleanup"] } }],
    },
  };
  const plan = resolveDemoPlan(demo, "darwin");
  assert.equal(plan.phases.prepare[0].program, "python3");
  assert.deepEqual(plan.phases.run[0].args, ["demo.py", "run"]);
  assert.equal(plan.diagram, "tooling/demo.mmd");
  assert.equal(resolveDemoPhase(demo, "verify", "darwin").length, 1);
  assert.deepEqual(getDemoCheckpoint(demo, 8), { kind: "upcoming", distance: 1, message: "Demo in 1 slide" });
  assert.deepEqual(getDemoCheckpoint(demo, 9), { kind: "checkpoint", distance: 0, message: "Demo checkpoint — pause here" });
  assert.equal(getDemoCheckpoint(demo, 10).kind, "passed");
});

test("event countdown starts five slides out, includes the checkpoint and clears", () => {
  assert.deepEqual(buildEventWarnings({ triggerSlide: 7 }, [], 8), [
    "", "Demo in 5 slides", "Demo in 4 slides", "Demo in 3 slides", "Demo in 2 slides",
    "Demo in 1 slide", "Demo checkpoint", "",
  ]);
  assert.deepEqual(buildEventWarnings(null, [{ label: "Quiz 1", triggerSlide: 2 }], 3),
    ["Quiz 1 in 1 slide", "Quiz 1 now", ""]);
});

test("event cues coexist in time order and ignore duplicates and invalid slide numbers", () => {
  assert.deepEqual(buildEventWarnings({ triggerSlide: 2 }, [
    { label: "Break", triggerSlide: 3 }, { label: "Demo", triggerSlide: 2 },
    { label: " Check ", triggerSlide: 2 },
  ], 3), ["Demo in 1 slide  ·  Check in 1 slide  ·  Break in 2 slides",
    "Demo checkpoint  ·  Check now  ·  Break in 1 slide", "Break now"]);
  assert.deepEqual(buildEventWarnings(null, undefined, 1), [""]);
  assert.deepEqual(buildEventWarnings({ triggerSlide: 3 }, [null, {}, { label: " ", triggerSlide: 1 },
    ...[0, -1, 1.5, "1", 3].map(triggerSlide => ({ label: "Lab", triggerSlide }))], 2), ["", ""]);
});

test("buildDemoInstructions explains a demo to the instructor", () => {
  const lines = buildDemoInstructions({
    description: "Start the database stack.",
    requirements: ["Docker Desktop"],
    steps: [{ label: "Bootstrap", command: { runtime: "python", script: "bootstrap.py" } }],
  }, "darwin");
  assert.match(lines.join("\n"), /Docker Desktop/);
  assert.match(lines.join("\n"), /python3 bootstrap.py/);
});

test("only explicit HTTPS citations in instructor notes can be opened", () => {
  const md = `[not a reference](https://example.com)
<!--
Speaker notes (fr):
Identifier le rôle.
Tester la lecture.

Sources:
[Documentation](https://www.postgresql.org/docs/16/)
[Local](file:///etc/hosts)
[Injected](command:Example)
[Invalid](https://)
[Credentials](https://a:b@example.org)
-->`;
  assert.deepEqual(extractNotesBySlide(md), ["Identifier le rôle.\nTester la lecture."]);
  assert.deepEqual(extractReferencesBySlide(md), [[{ title: "Documentation", url: "https://www.postgresql.org/docs/16/" }]]);
  assert.deepEqual(extractReferencesBySlide(instructorDeck), [[], []]);
});
