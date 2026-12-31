"use strict";
const { expectedWarning, displayedNote, expectedProgress } = require("../test/support/event-expectations");

const assert = require("node:assert/strict");
const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { chromium } = require("playwright-core");
const { assertUprightCover } = require("../test/support/cover");
const { extractNotesBySlide } = require("../src/core");
const { name, version } = require("../package.json");

const app = "/Applications/Visual Studio Code.app/Contents";
const root = path.resolve(__dirname, "../../courses/INF1099");
const manifest = path.join(root, "course.json");
const { units } = require(manifest);
const packages = process.argv.includes("--packages");
const matrix = process.argv.includes("--live-all");
const live = process.argv.includes("--live-demo");
const exhaustive = process.argv.includes("--all");
const work = fs.mkdtempSync(path.join(os.tmpdir(), "presenter-smoke-"));
const vsix = path.resolve(__dirname, "..", name + "-" + version + ".vsix");

async function until(description, read) {
  for (let attempt = 0; attempt < 150; attempt++) {
    const result = await read();
    if (result) return result;
    await delay(150);
  }
  throw new Error("Timed out waiting for " + description);
}

async function findFrame(page, selector, previous = new Set()) {
  return until(selector, async () => {
    for (const frame of page.frames()) {
      if (previous.has(frame)) continue;
      if (await frame.locator(selector).count().catch(() => 0)) return frame;
    }
  });
}

async function checkSlide(student, notes, expected, language, number, liveSlides) {
  await student.waitForFunction(n =>
    document.querySelector("#page").dataset.page === String(n) || !document.querySelector("#error").hidden,
  number, { timeout: 15000 });
  assert.equal(await student.locator("#error").textContent(), "");
  assert.equal(await student.locator("#loading").isVisible(), false);
  assert.equal(await student.locator("#page").isVisible(), true);
  assert.equal(await notes.locator("#note").textContent(), displayedNote(expected[number - 1]));
  assert.equal(await notes.locator("#progress").textContent(), expectedProgress(language, number, liveSlides, expected.length));
  assert.ok(await notes.locator("#note").evaluate(el => {
    const bounds = el.getBoundingClientRect();
    return bounds.top >= 0 && bounds.bottom <= innerHeight;
  }));
}

async function openWeek(page, sidebar, key, language, layout) {
  const week = key.slice(-2);
  const before = new Set(page.context().pages().flatMap(p => p.frames()));
  await sidebar.selectOption("#week", week);
  await sidebar.selectOption("#language", language);
  await sidebar.selectOption("#layout", layout);
  await sidebar.click("#load");
  await sidebar.waitForFunction(label => document.querySelector("#header").textContent.includes(label),
    (week === "00" ? (language === "fr" ? "Plan et outils" : "Course Outline") : "Week " + week) + " · " + language.toUpperCase());
  const count = units[key].demos.length;
  const copy = language === "fr" ? "démo" : "demo";
  assert.equal(await sidebar.textContent("#demo-count"), count
    ? count + " " + copy + (count > 1 ? "s" : "") : language === "fr" ? "Aucune démo" : "No demos");
  assert.equal(await sidebar.locator("#demo-row button").count(), 0);
  await sidebar.click("#present");
  const student = await findFrame(matrix && layout === "two-screen"
    ? { frames: () => page.context().pages().flatMap(p => p.frames()) } : page, "#viewer canvas#page", before);
  const notes = await findFrame(page, "#note", before);
  const deck = path.join(root, units[key].presentation[language].instructorMarkdown);
  const expected = extractNotesBySlide(fs.readFileSync(deck, "utf8"));
  await checkSlide(student, notes, expected, language, 1, units[key].liveSlides);
  assert.equal(await notes.locator("html").getAttribute("lang"), language);
  const cited = fs.readFileSync(deck, "utf8").split("\n---\n")[1].includes("\nSources:\n");
  const summary = notes.locator("#sources summary");
  assert.equal(await summary.isVisible(), cited);
  if (cited) {
    await summary.click();
    assert.ok(await notes.locator("#sources button").first().isVisible());
    await summary.click();
  }
  const slide = await student.locator("#page").boundingBox();
  const note = await notes.locator("#note").boundingBox();
  if (student.page() === page) {
    assert.ok(layout === "one-screen" ? slide.y + slide.height <= note.y : note.x + note.width <= slide.x);
  } else {
    assert.equal(layout, "two-screen");
  }
  return { student, notes, expected, language };
}

async function checkDeck(session, unit, capture) {
  const { student, notes, expected, language } = session;
  for (let number = 1; number <= expected.length; number++) {
    if (number > 1) {
      await notes.evaluate(() => document.getElementById("next").click());
      await checkSlide(student, notes, expected, language, number, unit.liveSlides);
    }
    const status = await notes.evaluate(() => {
      const cue = document.querySelector("#checkpoint");
      if (cue.hidden) return "";
      const bounds = cue.getBoundingClientRect();
      if (bounds.height === 0 || bounds.top < 0 || Number(getComputedStyle(cue).fontWeight) < 700 ||
          bounds.bottom > document.querySelector("#note").getBoundingClientRect().top) {
        throw new Error("Expected a visible bold cue above the instructor note");
      }
      return cue.textContent;
    });
    assert.equal(status, expectedWarning(unit, number, language));
    if (unit.demos.some(d => d.triggerSlide === number + 2)) {
      const install = student.locator('#links a[href="https://docs.docker.com/get-docker/"]').first();
      assert.ok(await install.isVisible(), "Docker installation link missing on " + number);
      // Verify hit testing without opening a real browser during the smoke run.
      await install.click({ trial: true, timeout: 5000 });
    }
    const activeDemo = unit.demos.find(d => d.triggerSlide === number);
    if (activeDemo) {
      assert.equal(await notes.locator("[data-phase]:visible").count(), 5);
      assert.equal(await notes.locator("[data-package]:visible").count(), 3);
      const script = language === "fr" ? activeDemo.translations.fr : activeDemo;
      assert.ok((await notes.textContent("#result-hint")).includes(script.expected));
      assert.equal(await notes.locator("#demo-select").inputValue(), String(unit.demos.indexOf(activeDemo)));
    }
    if (capture && number === unit.demos[0].triggerSlide - 5) await capture();
  }
  return expected.length;
}

async function run(language, layout) {
  const profile = path.join(work, language + "-" + layout);
  const dirs = ["--user-data-dir=" + profile, "--extensions-dir=" + path.join(work, "extensions")];
  execFileSync(path.join(app, "Resources/app/bin/code"), [...dirs, "--install-extension", vsix, "--force"],
    { stdio: "inherit", timeout: 60000 });
  const workspace = path.join(work, "DemoTools.code-workspace");
  if (packages) {
    fs.mkdirSync(path.join(work, "scratch"));
    fs.writeFileSync(workspace, JSON.stringify({ folders: [{ path: "./scratch" }] }));
  }
  const child = spawn(path.join(app, "MacOS/Code"), [...dirs, "--new-window", ...(packages ? ["--disable-workspace-trust", workspace] : []),
    "--skip-welcome", "--skip-release-notes", "--disable-updates",
    "--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1",
    "--extensionDevelopmentPath=" + path.join(__dirname, "smoke-host")], {
    env: { ...process.env, ...(live || matrix ? { INF1099_REVIEW: "1", INF1099_REVIEW_EDITOR: path.join(work, "editor") } : {}), PRESENTER_MANIFEST: manifest, PRESENTER_VERSION: version },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let logs = "", browser, page;
  child.stderr.on("data", chunk => { logs = (logs + chunk).slice(-5000); });
  try {
    const socket = await until("isolated VS Code", () => {
      if (child.exitCode !== null) throw new Error("VS Code exited during startup");
      return logs.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[\w-]+)/)?.[1];
    });
    browser = await chromium.connectOverCDP(socket);
    page = await until("workbench", () => browser.contexts()[0].pages().find(p => p.url().includes("workbench")));
    page.setDefaultTimeout(10000);
    page.on("console", message => {
      if (/pdf\.js|pdfjs|worker-src|Content Security Policy/i.test(message.text())) {
        console.log(message.text().slice(0, 300));
      }
    });
    const sidebar = await findFrame(page, "#week option[value='01']");
    if (matrix) {
      const { liveMatrix } = require("./live-matrix");
      const open = async key => {
        const session = await openWeek(page, sidebar, key, language, layout);
        if (layout === "one-screen") return session;
        const { separate } = require("./dual-display");
        return separate(page, session, until, findFrame, child.pid);
      };
      return await liveMatrix(page, units, open, work, until, process.argv.slice(process.argv.indexOf("--live-all") + 1));
    }
    const first = await openWeek(page, sidebar, "week-01", language, layout);
    const { student, notes, expected } = first;
    await assertUprightCover(student);
    assert.equal(await notes.locator("#demo-content").isVisible(), false);
    for (const [frame, selector] of [[student, "#page"], [notes, "#note"]]) {
      await frame.click(selector);
      await page.keyboard.press("Space");
      await checkSlide(student, notes, expected, language, 2, units["week-01"].liveSlides);
      await page.keyboard.press("Backspace");
      await checkSlide(student, notes, expected, language, 1, units["week-01"].liveSlides);
    }
    await notes.click("#next");
    await checkSlide(student, notes, expected, language, 2, units["week-01"].liveSlides);
    await page.keyboard.press("Space");
    await checkSlide(student, notes, expected, language, 3, units["week-01"].liveSlides);
    assert.equal(await notes.locator("#note strong").count(), 1);
    assert.equal(await notes.locator("#note em").count(), 1);
    await page.screenshot({ path: path.join(work, "Question-" + language + "-" + layout + ".png"), scale: "css" });
    await page.keyboard.press("Backspace");
    await checkSlide(student, notes, expected, language, 2, units["week-01"].liveSlides);
    // Make the host deliver several messages while a page can still be painting.
    await notes.evaluate(() => {
      for (let i = 0; i < 6; i++) document.getElementById("next").click();
      for (let i = 0; i < 3; i++) document.getElementById("previous").click();
    });
    await checkSlide(student, notes, expected, language, 5, units["week-01"].liveSlides);
    for (let n = 4; n >= 2; n--) {
      await notes.click("#previous");
      await checkSlide(student, notes, expected, language, n, units["week-01"].liveSlides);
    }
    await notes.click("#previous");
    await checkSlide(student, notes, expected, language, 1, units["week-01"].liveSlides);
    await assertUprightCover(student);
    const capture = path.join(work, "Week-01-" + language + "-" + layout + ".png");
    await page.screenshot({ path: capture, scale: "css" });
    console.log("Verified", version, language, layout, "1 → 2 → burst → 5 → 4 → 3 → 2 → 1", capture);
    if (packages) {
      await notes.click("#demo-toggle");
      const picker = notes.locator("#demo-select");
      for (const index of [0, 1, 2]) {
        await picker.selectOption(String(index));
        const demo = units["week-01"].demos[index];
        await notes.click('[data-package="workspace"]');
        await until("Only the chosen demo added to Explorer", () => {
          try {
            const folders = JSON.parse(fs.readFileSync(workspace)).folders;
            return folders.length === 2 && folders[0].path.endsWith("scratch") &&
              folders[1].name === "Demo · " + demo.id;
          } catch { return false; }
        });
        await page.locator(".explorer-viewlet").first().waitFor();
        await checkSlide(student, notes, expected, language, 1, units["week-01"].liveSlides);
      }
      await page.screenshot({ path: path.join(work, "DemoFolder.png"), scale: "css" });
      await notes.click('[data-package="terminal"]');
      await page.locator(".part.panel .xterm:visible").first().waitFor({timeout: 20000});
      const downloads = path.join(os.homedir(), "Downloads");
      const before = new Set(fs.readdirSync(downloads));
      await notes.click('[data-package="export"]');
      const archive = await until("ZIP in Downloads", () => fs.readdirSync(downloads).find(
        f => !before.has(f) && /^INF1099-week-01-index( \(\d+\))?\.zip$/.test(f)));
      const names = execFileSync("unzip", ["-Z1", path.join(downloads, archive)], {encoding: "utf8"});
      assert.deepEqual(names.trim().split("\n"), units["week-01"].demos[2].files);
      console.log("Verified selected folders, both panels, terminal and", archive);
      return;
    }
    if (live) {
      await notes.click("#demo-toggle");
      assert.equal(await notes.locator("#diagram-visual").count(), 0);
      await notes.locator("#source-actions").scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(work, "SourceActions.png"), scale: "css" });
      await notes.click('[data-source="sql"]');
      await page.getByRole("tab", { name: /week-01.sql/ }).first().waitFor();
      await page.getByRole("tab", { name: /Instructor Notes/ }).first().click();
      await notes.click('[data-source="demo"]');
      await page.getByRole("tab", { name: /lesson.py/ }).first().waitFor();
      await page.locator(".monaco-editor .view-lines").filter({ hasText: /def\s+connections\(/ }).first().waitFor();
      await page.screenshot({ path: path.join(work, "DemoCode.png"), scale: "css" });
      await page.getByRole("tab", { name: /Instructor Notes/ }).first().click();
      await notes.click('[data-phase="prepare"]');
      await page.locator(".part.panel .xterm:visible").first().waitFor({ state: "visible", timeout: 30000 });
      await notes.waitForFunction(() => /complete|failed/.test(document.querySelector("#demo-status").textContent),
        null, { timeout: 300000 });
      const output = await notes.locator("#demo-output").textContent();
      await page.screenshot({ path: path.join(work, "Terminal.png"), scale: "css" });
      assert.equal(await notes.locator("#demo-status").textContent(), "prepare complete", output.slice(-600));
      assert.match(output, /READY .*Week 01 SQL attached to PostgreSQL/);
      await notes.click('[data-phase="cleanup"]');
      await notes.waitForFunction(() => /cleanup (complete|failed)/.test(document.querySelector("#demo-status").textContent),
        null, { timeout: 120000 });
      assert.equal(await notes.locator("#demo-status").textContent(), "cleanup complete");
      assert.match(await notes.locator("#demo-output").textContent(), /inf1099-lab-week-01-test cleanup OK/);
      await page.screenshot({ path: path.join(work, "Cleanup.png"), scale: "css" });
      console.log("Verified live DBeaver preparation through the installed VSIX", path.join(work, "editor"));
      return;
    }
    if (exhaustive) {
      let count = 0;
      for (const [key, unit] of Object.entries(units)) {
        const session = key === "week-01" && count === 0 ? first : await openWeek(page, sidebar, key, language, layout);
        count += await checkDeck(session, unit, key === "week-01" ? () =>
          page.screenshot({ path: path.join(work, "Countdown-" + language + "-" + layout + ".png"), scale: "css" })
          : null);
      }
      console.log("VS Code rendered", count, "slides across", Object.keys(units).length, "decks", language, layout);
    }
  } catch (error) {
    console.error(logs.slice(-1200), page?.frames().map(f => f.url().split("?")[0].slice(0, 120)));
    await page?.screenshot({ path: path.join(work, "failure.png"), scale: "css" }).catch(() => {});
    throw error;
  } finally {
    await browser?.close();
    child.kill();
    child.stderr.destroy();
    if (live) {
      execFileSync("python3", ["-B", "demo.py", "cleanup"], {
        cwd: path.join(root, units["week-01"].demos[0].folder), stdio: "inherit", timeout: 120000, env: { ...process.env, INF1099_REVIEW: "1" }
      });
    }
  }
}

async function main() {
  console.log("Test profile and screenshots", work);
  if (matrix) {
    const language = process.env.PRESENTER_LANGUAGE || "en";
    const layout = process.env.PRESENTER_LAYOUT || "one-screen";
    assert.ok(["en", "fr"].includes(language));
    assert.ok(["one-screen", "two-screen"].includes(layout));
    console.log("LIVE", language, layout);
    return run(language, layout);
  }
  await run("en", "one-screen");
  if (live || packages) return;
  await run("fr", "two-screen");
  if (exhaustive) {
    await run("fr", "one-screen");
    await run("en", "two-screen");
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
