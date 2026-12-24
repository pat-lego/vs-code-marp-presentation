"use strict";

const FRONT_MATTER = /^---\r?\n[\s\S]*?\r?\n---\r?\n/;
const SLIDE_SEPARATOR = /\r?\n---\r?\n/;
const SPEAKER_NOTES = /<!--\s*Speaker notes \(English only\):\s*([\s\S]*?)\s*-->/gi;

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
  return match ? match[1].trim() : "";
}

/** Extract one English note per slide from an instructor Marp deck. */
function extractNotesBySlide(instructorMarkdown) {
  const { slides } = splitMarpSlides(instructorMarkdown);
  return slides.map(extractSpeakerNotes);
}

/** Build the model consumed by the presenter views. */
function buildPresentationModel(studentMarkdown, instructorMarkdown) {
  const student = splitMarpSlides(studentMarkdown);
  const notes = extractNotesBySlide(instructorMarkdown);
  return {
    slideCount: Math.max(student.slides.length, notes.length),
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

module.exports = {
  splitMarpSlides,
  extractSpeakerNotes,
  extractNotesBySlide,
  buildPresentationModel,
  clampSlideIndex,
  escapeHtml,
};
