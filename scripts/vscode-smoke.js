"use strict";
const { expectedWarning } = require("../test/support/event-expectations");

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

async function checkSlide(student, notes, expected, number) {
  await student.waitForFunction(n =>
    document.querySelector("#page").dataset.page === String(n) || !document.querySelector("#error").hidden,
  number, { timeout: 15000 });
  assert.equal(await student.locator("#error").textContent(), "");
  assert.equal(await student.locator("#loading").isVisible(), false);
  assert.equal(await student.locator("#page").isVisible(), true);
  assert.equal(await notes.locator("#note").textContent(), expected[number - 1]);
  assert.equal(await notes.locator("#progress").textContent(), "Slide " + number + " of " + expected.length);
  assert.ok(await notes.locator("#note").evaluate(el => {
    const bounds = el.getBoundingClientRect();
    return bounds.top >= 0 && bounds.bottom <= innerHeight;
  }));
}

async function openWeek(page, sidebar, key, language, layout) {
  const week = key.slice(-2);
  const before = new Set(page.frames());
  await sidebar.selectOption("#week", week);
  await sidebar.selectOption("#language", language);
  await sidebar.selectOption("#layout", layout);
  await sidebar.click("#load");
  await sidebar.waitForFunction(label => document.querySelector("#header").textContent.includes(label),
    "Week " + week + " · " + language.toUpperCase());
  await sidebar.click("#present");
  const student = await findFrame(page, "#viewer canvas#page", before);
  const notes = await findFrame(page, "#note", before);
  const deck = path.join(root, units[key].presentation[language].instructorMarkdown);
  const expected = extractNotesBySlide(fs.readFileSync(deck, "utf8"));
  await checkSlide(student, notes, expected, 1);
  const slide = await student.locator("#page").boundingBox();
  const note = await notes.locator("#note").boundingBox();
  assert.ok(layout === "one-screen" ? slide.y + slide.height <= note.y : note.x + note.width <= slide.x);
  return { student, notes, expected };
}

async function checkDeck(session, unit, capture) {
  const { student, notes, expected } = session;
  for (let number = 1; number <= expected.length; number++) {
    if (number > 1) {
      await notes.evaluate(() => document.getElementById("next").click());
      await checkSlide(student, notes, expected, number);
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
    assert.equal(status, expectedWarning(unit, number));
    if (capture && number === unit.demo.triggerSlide - 5) await capture();
  }
  return expected.length;
}

async function run(language, layout) {
  const profile = path.join(work, language + "-" + layout);
  const dirs = ["--user-data-dir=" + profile, "--extensions-dir=" + path.join(work, "extensions")];
  execFileSync(path.join(app, "Resources/app/bin/code"), [...dirs, "--install-extension", vsix, "--force"],
    { stdio: "inherit", timeout: 60000 });
  const child = spawn(path.join(app, "MacOS/Code"), [...dirs, "--new-window",
    "--skip-welcome", "--skip-release-notes", "--disable-updates",
    "--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1",
    "--extensionDevelopmentPath=" + path.join(__dirname, "smoke-host")], {
    env: { ...process.env, PRESENTER_MANIFEST: manifest, PRESENTER_VERSION: version },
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
    const first = await openWeek(page, sidebar, "week-01", language, layout);
    const { student, notes, expected } = first;
    await assertUprightCover(student);
    assert.equal(await notes.locator("#demo-content").isVisible(), false);
    await notes.click("#next");
    await checkSlide(student, notes, expected, 2);
    // Make the host deliver several messages while a page can still be painting.
    await notes.evaluate(() => {
      for (let i = 0; i < 6; i++) document.getElementById("next").click();
      for (let i = 0; i < 3; i++) document.getElementById("previous").click();
    });
    await checkSlide(student, notes, expected, 5);
    for (let n = 4; n >= 2; n--) {
      await notes.click("#previous");
      await checkSlide(student, notes, expected, n);
    }
    await notes.click("#previous");
    await checkSlide(student, notes, expected, 1);
    await assertUprightCover(student);
    const capture = path.join(work, "Week-01-" + language + "-" + layout + ".png");
    await page.screenshot({ path: capture, scale: "css" });
    console.log("Verified", version, language, layout, "1 → 2 → burst → 5 → 4 → 3 → 2 → 1", capture);
    if (exhaustive) {
      let count = 0;
      for (const [key, unit] of Object.entries(units)) {
        const session = key === "week-01" ? first : await openWeek(page, sidebar, key, language, layout);
        count += await checkDeck(session, unit, key === "week-01" ? () =>
          page.screenshot({ path: path.join(work, "Countdown-" + language + "-" + layout + ".png"), scale: "css" })
          : null);
      }
      console.log("VS Code rendered", count, "slides across", Object.keys(units).length, "weeks", language, layout);
    }
  } catch (error) {
    console.error(logs.slice(-1200), page?.frames().map(f => f.url().split("?")[0].slice(0, 120)));
    await page?.screenshot({ path: path.join(work, "failure.png"), scale: "css" }).catch(() => {});
    throw error;
  } finally {
    await browser?.close();
    child.kill();
  }
}

async function main() {
  console.log("Test profile and screenshots", work);
  await run("en", "one-screen");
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
