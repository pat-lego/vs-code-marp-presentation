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
