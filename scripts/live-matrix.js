"use strict";

// Run the installed Course Presenter through its visible controls. No mock host or demo CLI fallback.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { displayedNote } = require("../test/support/event-expectations");
const { execFileSync } = require("node:child_process");

function lines(program, args) {
  return execFileSync(program, args, { encoding: "utf8", timeout: 30000 })
    .trim().split(/\r?\n/).filter(Boolean).sort();
}

function dockerResources(project, kind, extra = []) {
  return lines("docker", [...kind.split(" "), ...extra, "--filter",
    "label=com.docker.compose.project=" + project]);
}

function assertEmpty(project) {
  for (const kind of ["ps -aq", "volume ls -q", "network ls -q"]) {
    assert.deepEqual(dockerResources(project, kind), [], project + " still has " + kind);
  }
}

// Keep verified exports separate from previously downloaded student copies.
async function exportZip(notes, demo, work, until) {
  const downloads = path.join(os.homedir(), "Downloads");
  const before = new Set(fs.readdirSync(downloads));
  const base = "INF1099-" + demo.id;
  await notes.click('[data-package="export"]');
  const name = await until(base, () => fs.readdirSync(downloads).find(file =>
    !before.has(file) && (file === base + ".zip" ||
      (file.startsWith(base + " (") && /^ \(\d+\)\.zip$/.test(file.slice(base.length))))));
  const source = path.join(downloads, name);
  assert.deepEqual(lines("unzip", ["-Z1", source]), [...demo.files].sort());
  const dir = path.join(work, "exports");
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, base + ".zip");
  fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
  console.log("EXPORT", demo.id, name);
}

// Compare the terminal receipt to real Docker state after each action.
async function clickPhase(page, notes, demo, phase, work) {
  const project = demo.managedProject + "-test";
  const start = (await notes.textContent("#demo-output")).length;
  await notes.click('[data-phase="' + phase + '"]');
  await notes.waitForFunction(p => {
    const status = document.querySelector("#demo-status").textContent;
    return status === p + " complete" || status.startsWith(p + " failed");
  }, phase, { timeout: 360000 });
  const output = (await notes.textContent("#demo-output")).slice(start);
  fs.writeFileSync(path.join(work, demo.id + "-" + phase + ".log"), output);
  assert.equal(await notes.textContent("#demo-status"), phase + " complete", output.slice(-600));
  assert.ok(output.includes(project + " " + phase + " OK"), output.slice(-400));
  await page.locator(".part.panel .xterm:visible").first().waitFor();
  if (phase === "cleanup") assertEmpty(project);
  else if (phase === "stop") {
    assert.deepEqual(dockerResources(project, "ps -q"), []);
    assert.equal(dockerResources(project, "ps -aq").length, demo.services.length);
  } else {
    const services = dockerResources(project, "ps", ["--format", '{{.Label "com.docker.compose.service"}}']);
    assert.deepEqual(services, [...demo.services].sort());
    if (phase === "prepare" && demo.phases.prepare.some(step => step.instructor)) {
      assert.match(output, /READY .*SQL attached to PostgreSQL/);
      const postgres = dockerResources(project, "ps -q", ["--filter", "label=com.docker.compose.service=postgres"]);
      assert.equal(postgres.length, 1);
      assert.ok(lines("docker", ["port", postgres[0], "5432/tcp"]).includes("127.0.0.1:15432"));
    }
  }
  console.log("PHASE", demo.id, phase);
}

async function liveMatrix(page, units, open, work, until, filter) {
  const requested = new Set(filter);
  const ids = Object.values(units).flatMap(u => u.demos.map(d => d.id));
  for (const id of requested) assert.ok(ids.includes(id), "Unknown demo " + id);
  const errors = [];
  let count = 0;
  for (const [key, unit] of Object.entries(units)) {
    const demos = unit.demos.filter(d => !requested.size || requested.has(d.id));
    if (!demos.length) continue;
    const { notes, student, language, expected, projector } = await open(key);
    let slide = 1;
    for (const demo of demos) {
      console.log("START", demo.id, "slide", demo.triggerSlide);
      while (slide < demo.triggerSlide) {
        await notes.click("#next");
        slide++;
      }
      await student.waitForFunction(n => document.querySelector("#page").dataset.page === String(n), slide);
      assert.equal(await notes.locator("#demo-select").inputValue(), String(unit.demos.indexOf(demo)));
      const fr = language === "fr";
      const copy = fr ? demo.translations.fr : demo;
      const editor = demo.phases.prepare.some(step => step.instructor);
      assert.equal(await notes.textContent("#demo-title"), copy.title);
      assert.equal(await notes.textContent("#trouble"), copy.troubleshooting);
      assert.ok((await notes.textContent("#result-hint")).includes(copy.expected));
      assert.equal(await notes.textContent("#note"), displayedNote(expected[slide - 1]));
      assert.equal(await notes.textContent('[data-package="export"]'), fr ? "Exporter le ZIP" : "Export demo ZIP");
      assert.deepEqual(await notes.locator("[data-phase]:visible").allTextContents(), fr
        ? [editor ? "Préparer et ouvrir DBeaver" : "Préparer", "Lancer la démo", "Vérifier la démo", "Arrêter", "Nettoyer"]
        : [editor ? "Prepare and open DBeaver" : "Prepare environment", "Run demo", "Verify demo", "Stop", "Clean up"]);
      assert.equal(await student.locator("#error").textContent(), "");
      assert.ok(await student.locator("#page").isVisible());
      assertEmpty(demo.managedProject + "-test");
      await exportZip(notes, demo, work, until);
      const positions = {};
      const check = async phase => {
        if (projector) {
          const { verifyDisplays } = require("./dual-display");
          positions[phase] = await verifyDisplays(page, projector, student, slide);
          fs.writeFileSync(path.join(work, demo.id + "-displays.json"), JSON.stringify(positions));
        }
      };
      try {
        try {
          for (const phase of ["prepare", "run", "verify", "stop"]) {
            await clickPhase(page, notes, demo, phase, work);
            await check(phase);
            if (phase === "verify" && projector) {
              await projector.screenshot({ path: path.join(work, demo.id + "-student.png"), scale: "css" });
            }
            if (phase === "verify") await page.screenshot({ path: path.join(work, demo.id + ".png"), scale: "css" });
          }
        } finally {
          await clickPhase(page, notes, demo, "cleanup", work);
          await check("cleanup");
        }
        assert.equal(await student.locator("#page").getAttribute("data-page"), String(slide));
        assert.equal(await notes.textContent("#note"), displayedNote(expected[slide - 1]));
        console.log("PASS", demo.id);
        count++;
      } catch (error) {
        console.error("FAIL", demo.id, error.message);
        errors.push(demo.id);
        await page.screenshot({ path: path.join(work, demo.id + "-failure.png"), scale: "css" });
      }
    }
  }
  assert.deepEqual(errors, []);
  assert.equal(count, requested.size || ids.length);
  console.log("PASS installed VSIX", count, "demos");
}

module.exports = { liveMatrix };
