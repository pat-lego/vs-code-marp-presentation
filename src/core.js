"use strict";

const path = require("node:path");

const FRONT_MATTER = /^---\r?\n[\s\S]*?\r?\n---\r?\n/;
const SLIDE_SEPARATOR = /\r?\n---\r?\n/;
const SPEAKER_NOTES = /<!--\s*Speaker notes \((?:English only|en|fr)\):\s*([\s\S]*?)\s*-->/gi;
const DEMO_PHASES = ["prepare", "run", "verify", "stop", "cleanup"];
const PRESENTATION_LAYOUTS = ["two-screen", "one-screen"];

/** Split a Marp Markdown document into front matter and slide bodies. */
function splitMarpSlides(markdown) {
  if (typeof markdown !== "string") {
    throw new TypeError("Marp Markdown must be a string");
  }
  const match = markdown.match(FRONT_MATTER);
  const frontMatter = match ? match[0] : "";
  const body = match ? markdown.slice(frontMatter.length) : markdown;
  return { frontMatter, slides: body.split(SLIDE_SEPARATOR) };
}

/** Extract the speaker note text from one slide. */
function extractSpeakerNotes(slide) {
  if (typeof slide !== "string") {
    throw new TypeError("Slide must be a string");
  }
  const match = SPEAKER_NOTES.exec(slide);
  SPEAKER_NOTES.lastIndex = 0;
  return match ? match[1].split(/\r?\n\s*Sources:\s*\r?\n/)[0].trim() : "";
}

/** Only explicitly cited HTTPS links inside private note comments are actionable. */
function extractReferencesBySlide(markdown) {
  return splitMarpSlides(markdown).slides.map(slide => {
    const block = slide.matchAll(SPEAKER_NOTES).next().value?.[1];
    const lines = block?.split(/\r?\n\s*Sources:\s*\r?\n/)[1]?.split(/\r?\n/) || [];
    return lines.flatMap(line => {
      const link = /^\[([^\]]+)\]\((https:\/\/[^\s<>]+)\)$/.exec(line.trim());
      if (!link) return [];
      try {
        const url = new URL(link[2]);
        if (url.username || url.password) return [];
        return [{ title: link[1], url: url.href }];
      } catch { return []; }
    });
  });
}

/** Extract one localized note per slide from an instructor Marp deck. */
function extractNotesBySlide(instructorMarkdown) {
  const { slides } = splitMarpSlides(instructorMarkdown);
  return slides.map(extractSpeakerNotes);
}

/** Build the model consumed by the presenter views. */
function buildPresentationModel(studentMarkdown, instructorMarkdown) {
  const student = splitMarpSlides(studentMarkdown);
  const notes = extractNotesBySlide(instructorMarkdown);
  if (student.slides.length !== notes.length) {
    throw new Error(`Student and instructor slide counts differ: ${student.slides.length} vs ${notes.length}`);
  }
  return {
    slideCount: student.slides.length,
    notes,
    hasStudentSlides: student.slides.length > 0,
  };
}

/** Keep a slide index within the available range. */
function clampSlideIndex(index, slideCount) {
  if (!Number.isInteger(index)) {
    throw new TypeError("Slide index must be an integer");
  }
  if (!Number.isInteger(slideCount) || slideCount < 1) {
    throw new RangeError("Slide count must be a positive integer");
  }
  return Math.min(Math.max(index, 0), slideCount - 1);
}

/** Escape text before inserting it into an HTML attribute or element. */
function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Resolve the remembered instructor screen layout. */
function resolvePresentationLayout(value, fallback = "two-screen") {
  const candidate = typeof value === "string" ? value : fallback;
  return PRESENTATION_LAYOUTS.includes(candidate) ? candidate : fallback;
}

/** Parse coordinates such as INF1099:week-01 or INF1099:week-01:fr. */
function parseCourseCoordinate(coordinate) {
  if (typeof coordinate !== "string" || !coordinate.trim()) {
    throw new TypeError("Course coordinate must be a non-empty string");
  }
  const parts = coordinate.trim().split(":");
  if (parts.length < 2 || parts.length > 3 || !parts[0]) {
    throw new Error("Use course:week or course:week:language, for example INF1099:week-01:fr");
  }
  const weekMatch = parts[1].match(/^(?:(?:week|semaine)[-_ ]?)?(\d{1,2})$/i);
  if (!weekMatch) {
    throw new Error("The week must look like week-01 or 01");
  }
  const language = parts[2] ? parts[2].toLowerCase() : undefined;
  if (language && !["en", "fr"].includes(language)) {
    throw new Error("Language must be en or fr");
  }
  const weekNumber = Number(weekMatch[1]);
  return { courseId: parts[0], weekNumber, weekKey: String(weekNumber).padStart(2, "0"), language };
}

/** Resolve the audience-first course layout, with portable defaults. */
function resolveCourseLayout(manifest) {
  if (!manifest || typeof manifest !== "object") {
    throw new TypeError("Course manifest must be an object");
  }
  const configured = manifest.layout || {};
  if (typeof configured !== "object" || Array.isArray(configured)) {
    throw new TypeError("Course layout must be an object");
  }
  const defaults = { teacher: "teacher", student: "student", tooling: "tooling" };
  const layout = {};
  for (const area of Object.keys(defaults)) {
    const value = configured[area] || defaults[area];
    if (typeof value !== "string" || !value.trim()) {
      throw new Error(`Course layout area ${area} must be a relative path`);
    }
    const portable = value.replaceAll("\\", "/");
    const normalized = path.posix.normalize(portable);
    if (path.posix.isAbsolute(normalized) || normalized === "." || normalized === ".." || normalized.startsWith("../")) {
      throw new Error(`Course layout area ${area} must stay inside the course root`);
    }
    layout[area] = normalized;
  }
  return layout;
}

/** Resolve a coordinate against a generic course.json manifest. */
function resolveCourseCoordinate(manifest, coordinate, requestedLanguage) {
  if (!manifest || typeof manifest !== "object") {
    throw new TypeError("Course manifest must be an object");
  }
  const parsed = parseCourseCoordinate(coordinate);
  const manifestCourse = typeof manifest.course === "object"
    ? manifest.course.id
    : (manifest.course || manifest.courseId || manifest.id);
  if (!manifestCourse || String(manifestCourse).toLowerCase() !== parsed.courseId.toLowerCase()) {
    throw new Error(`Course ${parsed.courseId} is not defined by this manifest`);
  }
  const layout = resolveCourseLayout(manifest);
  const language = (parsed.language || requestedLanguage || manifest.defaultLanguage || "en").toLowerCase();
  if (!["en", "fr"].includes(language)) {
    throw new Error("Language must be en or fr");
  }
  const units = manifest.units || manifest.weeks || {};
  const week = units[`week-${parsed.weekKey}`]
    || units[parsed.weekKey]
    || units[String(parsed.weekNumber)]
    || units[`week_${parsed.weekKey}`];
  if (!week) {
    throw new Error(`Week ${parsed.weekKey} is not defined by this manifest`);
  }
  const sourcePresentation = (week.presentation || {})[language];
  const presentation = sourcePresentation && {
    pdf: sourcePresentation.pdf || sourcePresentation.studentPdf,
    studentMarkdown: sourcePresentation.studentMarkdown,
    instructor: sourcePresentation.instructor || sourcePresentation.instructorMarkdown,
  };
  if (!presentation || !presentation.pdf || !presentation.instructor) {
    throw new Error(`Week ${parsed.weekKey} has no complete ${language} presentation`);
  }
  const localized = (value) => {
    if (!value) return null;
    if (typeof value === "string") return value;
    return value[language] || value.en || value.fr || null;
  };
  const demos = (week.demos ?? (week.demo ? [week.demo] : []))
    .map(demo => localizeDemo(demo, language))
    .sort((a, b) => a.triggerSlide - b.triggerSlide);
  if (demos.length > 1 && (new Set(demos.map(d => d.id)).size !== demos.length ||
      demos.some((d, i) => !d.id || !Number.isInteger(d.triggerSlide) || d.triggerSlide < 1 ||
        d.triggerSlide === demos[i - 1]?.triggerSlide))) {
    throw new Error("Provide a distinct ID and trigger slide for every demo");
  }
  return {
    courseId: manifestCourse,
    weekNumber: parsed.weekNumber,
    weekKey: parsed.weekKey,
    language,
    layout,
    title: typeof week.title === "object"
      ? (week.title[language] || week.title.en || week.title.fr)
      : (week.title || `Week ${parsed.weekKey}`),
    objective: localized(week.objective),
    liveSlides: week.liveSlides,
    presentation,
    lab: localized(week.lab),
    quiz: localized(week.quiz),
    demos, demo: demos[0] || null,
    assignment: localized(week.assignment),
    events: Array.isArray(week.events) ? week.events : [],
  };
}

/** Resolve a relative manifest path without allowing path traversal. */
function resolveManifestPath(manifestRoot, relativePath) {
  if (typeof manifestRoot !== "string" || typeof relativePath !== "string") {
    throw new TypeError("Manifest root and relative path must be strings");
  }
  const root = path.resolve(manifestRoot);
  const resolved = path.resolve(root, relativePath);
  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) {
    throw new Error(`Manifest path escapes the course root: ${relativePath}`);
  }
  return resolved;
}

/** Select a platform-specific command from a manifest command definition. */
function resolveCommand(command, platform = process.platform) {
  if (!command) return null;
  if (command.runtime) {
    const script = command.script;
    const args = Array.isArray(command.arguments) ? command.arguments : [];
    if (command.runtime === "python") {
      if (typeof script !== "string" || !script) throw new Error("Python demo commands require a script");
      return platform === "win32"
        ? { program: "py", args: ["-3", script, ...args] }
        : { program: "python3", args: [script, ...args] };
    }
    if (command.runtime === "node") {
      if (typeof script !== "string" || !script) throw new Error("Node demo commands require a script");
      return { program: process.execPath, args: [script, ...args] };
    }
    if (command.runtime === "docker-compose") {
      return { program: "docker", args: ["compose", ...(Array.isArray(command.arguments) ? command.arguments : [])] };
    }
    throw new Error(`Unsupported demo runtime: ${command.runtime}`);
  }
  const selected = command[platform] || command.default || command;
  if (Array.isArray(selected)) {
    if (!selected.length) throw new Error("A demo command cannot be empty");
    return { program: selected[0], args: selected.slice(1) };
  }
  if (selected && typeof selected === "object" && selected.program) {
    return { program: selected.program, args: Array.isArray(selected.args) ? selected.args : [] };
  }
  throw new Error("A demo command must define a program and optional args");
}

/** Resolve one phase of a portable demo lifecycle. */
function resolveDemoPhase(demo, phase, platform = process.platform) {
  if (!demo || !DEMO_PHASES.includes(phase)) return [];
  let commands = demo.phases && demo.phases[phase];
  if (!Array.isArray(commands)) commands = commands ? [commands] : [];
  if (!commands.length && phase === "prepare" && demo.bootstrap) {
    commands = [{ label: "Bootstrap demo", command: demo.bootstrap }];
  }
  if (!commands.length && phase === "run" && demo.showcase) {
    commands = [{ label: "Run showcase", command: demo.showcase }];
  }
  if (!commands.length && phase === "run" && Array.isArray(demo.steps)) {
    commands = [...demo.steps];
  }
  if (phase === "prepare" && demo.phases?.preflight) {
    commands = [...[demo.phases.preflight].flat(), ...commands];
  }
  return commands.map((step, index) => ({
    ...(step.instructor ? { instructor: true } : {}),
    label: step.label || `Demo step ${index + 1}`,
    ...resolveCommand(step.command || step, platform),
  }));
}

/** Backwards-compatible alias for the runnable demo phase. */
function resolveDemoSteps(demo, platform = process.platform) {
  if (!demo) return [];
  if (Array.isArray(demo.steps)) return resolveDemoPhase(demo, "run", platform);
  const commands = [];
  if (demo.bootstrap) commands.push({ label: "Bootstrap demo", command: demo.bootstrap });
  if (demo.showcase) commands.push({ label: "Run showcase", command: demo.showcase });
  return commands.map((step, index) => ({
    label: step.label || `Demo step ${index + 1}`,
    ...resolveCommand(step.command || step, platform),
  }));
}

// Allow translated teaching text without accepting commands or paths from a translation.
function localizeDemo(demo, language) {
  const copy = demo?.translations?.[language];
  if (!copy) return demo || null;
  return {
    ...demo,
    expected: copy.expected || demo.expected,
    troubleshooting: copy.troubleshooting || demo.troubleshooting,
    title: copy.title || demo.title,
    description: copy.description || demo.description,
    talkTrack: Array.isArray(copy.talkTrack) ? copy.talkTrack : demo.talkTrack,
  };
}

/** Resolve all lifecycle phases and instructor-facing demo metadata. */
function resolveDemoPlan(demo, platform = process.platform) {
  if (!demo) return null;
  return {
    id: demo.id || "course-demo",
    title: demo.title || demo.description || "Classroom demo",
    description: demo.description || "Run the prepared classroom demonstration.",
    services: [...(demo.services || []), ...(demo.tools || [])],
    requirements: Array.isArray(demo.requirements) ? demo.requirements : [],
    urls: Array.isArray(demo.urls) ? demo.urls : [],
    diagram: typeof demo.diagram === "string" ? demo.diagram : null,
    talkTrack: Array.isArray(demo.talkTrack) ? demo.talkTrack : [],
    triggerSlide: Number.isInteger(demo.triggerSlide) ? demo.triggerSlide : null,
    durationMinutes: Number.isInteger(demo.durationMinutes) ? demo.durationMinutes : null,
    managedProject: demo.managedProject || null,
    phases: Object.fromEntries(DEMO_PHASES.map((phase) => [phase, resolveDemoPhase(demo, phase, platform)])),
  };
}

// Compute from slide numbers so jumping and stepping back give identical warnings.
function buildEventWarnings(demo, events, slideCount, language = "en") {
  const warnings = Array.from({ length: slideCount }, () => []);
  const schedule = [{ triggerSlide: demo?.triggerSlide, label: "Demo" },
    ...(Array.isArray(events) ? events : [])];
  const valid = schedule.filter(event =>
    Number.isInteger(event?.triggerSlide) && event.triggerSlide >= 1 && event.triggerSlide <= slideCount &&
    typeof event.label === "string" && event.label.trim());
  for (const { triggerSlide, label } of valid.sort((a, b) => a.triggerSlide - b.triggerSlide)) {
    const name = label.trim();
    for (let n = Math.max(1, triggerSlide - 5); n <= triggerSlide; n++) {
      const distance = triggerSlide - n;
      const message = language === "fr" ? frenchWarning(name, distance)
        : distance ? countdown(name, distance)
        : name === "Demo" ? "Demo checkpoint" : name + " now";
      if (!warnings[n - 1].includes(message)) warnings[n - 1].push(message);
    }
  }
  return warnings.map(messages => messages.join("  ·  "));
}

function frenchWarning(name, distance) {
  const names = { Demo: "Démo", Break: "Pause", Workshop: "Atelier", "Restore demo": "Démo de restauration",
    "Final exam": "Examen final", "Review stations": "Postes de révision" };
  const label = names[name] || name.replace(/^Assignment /, "Travail ");
  if (!distance) return label + " maintenant";
  return label + " dans " + distance + (distance === 1 ? " diapositive" : " diapositives");
}

function countdown(label, distance) {
  return `${label} in ${distance} slide${distance === 1 ? "" : "s"}`;
}

/** Describe the demo checkpoint relative to the current one-based slide number. */
function getDemoCheckpoint(demo, slideNumber) {
  const triggerSlide = demo && Number.isInteger(demo.triggerSlide) ? demo.triggerSlide : null;
  if (!triggerSlide || !Number.isInteger(slideNumber) || slideNumber < 1) {
    return { kind: "none", message: "" };
  }
  if (slideNumber < triggerSlide) {
    const distance = triggerSlide - slideNumber;
    return { kind: "upcoming", distance, message: countdown("Demo", distance) };
  }
  if (slideNumber === triggerSlide) {
    return { kind: "checkpoint", distance: 0, message: "Demo checkpoint — pause here" };
  }
  return { kind: "passed", distance: slideNumber - triggerSlide, message: "Demo checkpoint passed" };
}

/** Build plain-text instructions for the instructor notes view. */
function buildDemoInstructions(demo, platform = process.platform) {
  if (!demo) return ["No live demo is configured for this week."];
  const plan = resolveDemoPlan(demo, platform);
  const lines = [];
  if (plan.description) lines.push(plan.description);
  if (plan.requirements.length) {
    lines.push(`Requirements: ${plan.requirements.join(", ")}`);
  }
  for (const phase of DEMO_PHASES) {
    for (const step of plan.phases[phase]) {
      lines.push(`${phase.toUpperCase()} — ${step.label}: ${[step.program, ...step.args].join(" ")}`);
    }
  }
  return lines;
}

module.exports = {
  splitMarpSlides,
  extractSpeakerNotes,
  extractNotesBySlide,
  extractReferencesBySlide,
  buildPresentationModel,
  clampSlideIndex,
  escapeHtml,
  resolvePresentationLayout,
  parseCourseCoordinate,
  resolveCourseLayout,
  resolveCourseCoordinate,
  resolveManifestPath,
  resolveCommand,
  resolveDemoPhase,
  resolveDemoPlan,
  resolveDemoSteps,
  getDemoCheckpoint,
  buildEventWarnings,
  buildDemoInstructions,
};
