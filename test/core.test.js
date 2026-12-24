"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  buildPresentationModel,
  clampSlideIndex,
  escapeHtml,
  extractNotesBySlide,
  extractSpeakerNotes,
  splitMarpSlides,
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
