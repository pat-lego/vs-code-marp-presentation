"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");

test("extension manifest declares the Course Presenter Activity Bar view", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(manifest.contributes.viewsContainers.activitybar[0].id, "marpCourse");
  assert.equal(manifest.contributes.views.marpCourse[0].id, "marpCourse.navigator");
  assert.equal(manifest.contributes.commands.some((command) => command.command === "marpPresentation.setCourseRoot"), true);
});

test("extension includes its icon and launch configuration", () => {
  assert.equal(fs.existsSync(path.join(root, "media", "course-presenter.svg")), true);
  assert.equal(fs.existsSync(path.join(root, ".vscode", "launch.json")), true);
});

test("presenter exposes the instructor-first week picker and resource card", () => {
  const source = fs.readFileSync(path.join(root, "src", "extension.js"), "utf8");
  assert.match(source, /Choose cloned courses folder/);
  assert.match(source, /Class week/);
  assert.match(source, /Presentation language/);
  assert.match(source, /type: 'loadWeek'/);
  assert.match(source, /Open lab/);
  assert.match(source, /Open quiz/);
});

test("presenter exposes the managed demo lifecycle and visible terminal", () => {
  const source = fs.readFileSync(path.join(root, "src", "extension.js"), "utf8");
  for (const phase of ["preflight", "prepare", "run", "verify", "cleanup"]) {
    assert.match(source, new RegExp(`data-phase=\\"${phase}\\"`));
  }
  assert.match(source, /Demo in /);
  assert.match(source, /createTerminal/);
  assert.match(source, /shell: false/);
  assert.match(source, /see terminal/);
});
