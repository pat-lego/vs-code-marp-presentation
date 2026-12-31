"use strict";
const { expectedWarning, displayedNote } = require("./support/event-expectations");

const assert = require("node:assert/strict");
const fs = require("node:fs");
const { extractNotesBySlide } = require("../src/core");
const path = require("node:path");
const { test, before, after } = require("node:test");
const { chromium } = require("playwright-core");
const { assertUprightCover } = require("./support/cover");
const { createMockVscode } = require("./support/mock-vscode");
const { loadExtensionWithMock } = require("./support/extension-harness");

const root = path.resolve(__dirname, "../../courses/INF1099");
const { units } = require(path.join(root, "course.json"));
const origin = "http://127.0.0.1:8019";
const extension = loadExtensionWithMock(createMockVscode());
const pdf = path.join(root, units["week-01"].presentation.en.studentPdf);
let browser;

before(async () => {
  browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : { channel: "chrome" });
});
after(async () => browser?.close());

async function openViewer(t, html, deviceScaleFactor = 2) {
  const page = await browser.newPage({ viewport: { width: 1096, height: 478 }, deviceScaleFactor });
  t.after(() => page.close());
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.route("**/*", route => {
    const url = route.request().url();
    if (url === origin + "/") return route.fulfill({ contentType: "text/html", body: typeof html === "function" ? html() : html });
    return route.abort();
  });
  return page;
}

test("Week 1 EN survives resize and navigation during first paint at 2x", async t => {
  const page = await openViewer(t, extension.__test.presentationHtml(pdf));
  await page.addInitScript(() => {
    // Recreate editor split and host events while a real PDF.js job owns its canvas.
    const render = CanvasRenderingContext2D.prototype.fillRect;
    CanvasRenderingContext2D.prototype.fillRect = function (...args) {
      if (!window.interrupted && this.canvas.width > 500) {
        window.interrupted = true;
        queueMicrotask(() => {
          for (const index of [3, 1, 0]) {
            window.dispatchEvent(new MessageEvent("message", { data: { type: "setPage", index } }));
            window.dispatchEvent(new Event("resize"));
          }
        });
      }
      return render.apply(this, args);
    };
  });
  await page.goto(origin);
  await waitForPage(page, 1);
  assert.equal(await page.evaluate(() => window.interrupted), true);
  assert.ok(page.workers().some(worker => worker.url().startsWith("blob:")));
  await assertUprightCover(page);
  for (const height of [270, 490, 180, 415, 310]) {
    await page.setViewportSize({ width: 876, height });
  }
  await page.waitForFunction(() => Math.abs(document.querySelector("#page").height - 572) <= 1);
  await waitForPage(page, 1);
  await assertUprightCover(page);
});

async function waitForPage(page, number, darkCover = false, topic = false) {
  await page.waitForFunction(n => !document.querySelector("#error").hidden ||
    document.querySelector("#page").dataset.page === String(n), number, { timeout: 10000 });
  const result = await page.evaluate(([dark, isTopic]) => {
    const canvas = document.querySelector("#page");
    const visible = selector => document.querySelector(selector).getClientRects().length > 0;
    const sample = document.createElement("canvas");
    sample.width = 160;
    sample.height = 90;
    const ctx = sample.getContext("2d");
    ctx.drawImage(canvas, 0, 0, sample.width, sample.height);
    const values = ctx.getImageData(0, 0, sample.width, sample.height).data;
    let paper = 0, ink = 0, navy = 0, lettering = 0, tint = 0, stripe = 0, text = 0;
    for (let i = 0; i < values.length; i += 4) {
      if (values[i] < 30 && values[i + 1] > 40 && values[i + 2] > 65) navy++;
      if (values[i] > 150 && values[i + 1] > 150 && values[i + 2] > 150) lettering++;
      // Section previews have a pale blue background and a teal left edge.
      // Require actual ink inside the page, independent of the edge.
      const [r, g, b] = values.subarray(i, i + 3);
      const x = i / 4 % sample.width;
      if (r >= 236 && r <= 242 && g >= 243 && b >= 247) tint++;
      if (x < 3 && r < 55 && g > 90 && b > 80) stripe++;
      if (x > 10 && x < 145 && r < 190 && g < 210) text++;
      if (values[i] > 240) paper++;
      if (values[i] < 215) ink++;
    }
    return { error: document.querySelector("#error").textContent, visible: visible("#page"),
      loading: visible("#loading"), failed: visible("#error"), number: Number(canvas.dataset.page),
      content: isTopic ? tint > 10000 && stripe > 65 && text > 20
        : dark ? navy > 10000 && lettering > 50 : paper > 100 && ink > 10 };
  }, [darkCover, topic]);
  assert.deepEqual(result, { error: "", visible: true, loading: false, failed: false, number, content: true });
}

test("2x setup links survive resize, activate by keyboard and clear on navigation", async t => {
  const page = await openViewer(t, extension.__test.presentationHtml(pdf));
  await page.goto(origin);
  await waitForPage(page, 1);
  const setup = units["week-01"].demos[0].triggerSlide - 2;
  await page.evaluate(n => {
    window.opened = [];
    document.addEventListener("click", event => {
      event.preventDefault();
      window.opened.push(event.target.href);
    });
    window.dispatchEvent(new MessageEvent("message", { data: { type: "setPage", index: n - 1 } }));
  }, setup);
  await waitForPage(page, setup);
  const link = page.locator('#links a[href="https://docs.docker.com/get-docker/"]').first();
  await link.click();
  const oldWidth = await page.locator("#page").evaluate(canvas => canvas.width);
  await page.setViewportSize({ width: 588, height: 400 });
  await page.waitForFunction(width => document.querySelector("#page").width !== width, oldWidth);
  await link.focus();
  await page.keyboard.press("Enter");
  assert.deepEqual(await page.evaluate(() => window.opened), Array(2).fill("https://docs.docker.com/get-docker/"));
  await page.evaluate(index => window.dispatchEvent(new MessageEvent("message", {
    data: { type: "setPage", index },
  })), setup);
  await waitForPage(page, setup + 1);
  assert.equal(await page.locator("#links a").count(), 0);
});

test("a failed document load displays one error without loading text or a canvas", async t => {
  const page = await openViewer(t, extension.__test.presentationHtml(pdf, 1));
  await page.goto(origin);
  await page.locator("#error").waitFor({ state: "visible", timeout: 6000 });
  assert.match(await page.locator("#error").textContent(), /different slide counts/);
  assert.equal(await page.locator("#loading").isVisible(), false);
  assert.equal(await page.locator("#page").isVisible(), false);
});

test("latest pre-load selection survives worker startup and burst navigation", async t => {
  const page = await openViewer(t, extension.__test.presentationHtml(pdf));
  await page.addInitScript(() => {
    window.selectPage = index => window.dispatchEvent(new MessageEvent("message",
      { data: { type: "setPage", index } }));
    window.acquireVsCodeApi = () => ({ postMessage: msg => {
      if (msg.type === "viewerReady") window.selectPage(3);
    } });
  });
  await page.goto(origin);
  await waitForPage(page, 4);
  await page.evaluate(() => [5, 6, 8, 4, 7, 9, 2, 1].forEach(window.selectPage));
  await waitForPage(page, 2, false, true);
  await page.evaluate(() => window.selectPage(0));
  await waitForPage(page, 1);
  await assertUprightCover(page);
});

test("paint every INF1099 page and check matching visible notes in both layouts", { timeout: 300000 }, async t => {
  const vscode = createMockVscode();
  const plugin = loadExtensionWithMock(vscode);
  t.after(() => plugin.deactivate());
  const { courseProvider } = plugin.activate(vscode.__createContext({
    "marpPresentation.courseManifest": path.join(root, "course.json"),
  }));
  let html;
  const viewer = await openViewer(t, () => html, 1);
  const notes = await browser.newPage();
  t.after(() => notes.close());
  await notes.addInitScript(() => {
    window.acquireVsCodeApi = () => ({ postMessage: message => window.messages.push(message) });
    window.messages = [];
  });
  let notesHtml;
  await notes.route("**/*", route => route.fulfill({ contentType: "text/html", body: notesHtml }));
  let sessions = 0, states = 0, partPages = 0;
  for (const [key, unit] of Object.entries(units)) {
    for (const [language, deck] of Object.entries(unit.presentation)) {
      const expected = extractNotesBySlide(fs.readFileSync(path.join(root, deck.instructorMarkdown), "utf8"));
      const studentSlides = fs.readFileSync(path.join(root, deck.studentMarkdown), "utf8").split("\n---\n").slice(1);
      for (const layout of ["one-screen", "two-screen"]) {
        const stacked = layout === "one-screen";
        await courseProvider.loadWeek(key.slice(-2), language, layout);
        await courseProvider.presentCurrent();
        const [studentPanel, notesPanel] = vscode.__state.panels.slice(-2);
        html = studentPanel.webview.html;
        notesHtml = notesPanel.webview.html;
        await viewer.setViewportSize(stacked ? { width: 1096, height: 478 } : { width: 820, height: 680 });
        await notes.setViewportSize(stacked ? { width: 1096, height: 240 } : { width: 480, height: 680 });
        await Promise.all([viewer.goto(origin), notes.goto(origin)]);
        let nextPosition;
        for (let index = 0; index < expected.length; index++) {
          const label = [key, language, layout, index + 1].join("/");
          const state = await notes.evaluate(advance => {
            const next = document.querySelector("#next");
            if (advance) next.click();
            const note = document.querySelector("#note");
            const box = note.getBoundingClientRect();
            const nav = next.getBoundingClientRect();
            const checkpoint = document.querySelector("#checkpoint");
            const bounds = checkpoint.getBoundingClientRect();
            return { cueFits: checkpoint.hidden || (bounds.height > 0 && bounds.top >= nav.bottom &&
                bounds.bottom <= box.top && bounds.right <= innerWidth &&
                Number(getComputedStyle(checkpoint).fontWeight) >= 700),
              text: note.textContent, messages: window.messages.splice(0),
              fits: box.top >= 0 && box.height > 0 && box.bottom <= innerHeight && nav.bottom <= innerHeight,
              nav: [nav.left, nav.top], warning: !checkpoint || checkpoint.hidden ? "" : checkpoint.textContent,
              demo: Boolean(document.querySelector("#demo-content")?.getClientRects().length) };
          }, index > 0);
          assert.equal(state.text, displayedNote(expected[index]), label);
          assert.ok(state.fits, label);
          nextPosition ??= state.nav;
          assert.deepEqual(state.nav, nextPosition, label);
          const distance = unit.demos.find(d => d.triggerSlide > index)?.triggerSlide - index - 1;
          assert.equal(state.warning, expectedWarning(unit, index + 1, language), label);
          assert.ok(state.cueFits, label);
          assert.equal(state.demo, distance === 0, label);
          if (index > 0) {
            assert.deepEqual(state.messages, [{ type: "setIndex", index }], label);
            await notesPanel.webview.receiveMessage(state.messages[0]);
            const message = studentPanel.webview.messages.at(-1);
            assert.deepEqual(message, { type: "setPage", index }, label);
            await viewer.evaluate(data => window.dispatchEvent(new MessageEvent("message", { data })), message);
          }
          await waitForPage(viewer, index + 1, /_class: lead/.test(studentSlides[index]), /_class: topic/.test(studentSlides[index]));
          if (key !== "week-00" && index > 0 && index < unit.liveSlides) {
            // Check the displayed canvas, including the bottom edge in a short split editor.
            const visible = await viewer.evaluate(() => {
              const canvas = document.querySelector("#page");
              const { width, height } = canvas;
              const area = canvas.getBoundingClientRect();
              if (area.bottom > innerHeight + 1 || area.left < -1 || area.right > innerWidth + 1) return false;
              const band = canvas.getContext("2d").getImageData(0, Math.floor(height * .94), width, Math.floor(height * .04)).data;
              let left = 0, right = 0;
              for (let i = 0; i < band.length; i += 4) {
                const x = (i / 4 % width) / width;
                if (x > .04 && x < .24 && band[i] < 180 && band[i + 1] > band[i] + 20) left++;
                if (x > .93 && band[i] < 215) right++;
              }
              return left > 5 && right > 1;
            });
            assert.ok(visible, key + "/" + language + "/" + layout + " footer " + (index + 1));
            partPages++;
          }
          if (/_class: case (rule|relation|rejects)/.test(studentSlides[index])) {
            const marked = await viewer.locator("#page").evaluate(canvas => {
              const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
              let accepted = 0, rejected = 0;
              for (let i = 0; i < pixels.length; i += 4) {
                const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
                if (g > 230 && g - r > 20 && g - b > 10) accepted++;
                if (r > 240 && r - g > 20 && r - b > 20) rejected++;
              }
              return accepted > 500 && rejected > 500;
            });
            assert.ok(marked, label + " missing color cues for accepted or rejected rows");
          }
          if (distance === 2) {
            const targets = await viewer.locator("#links a").evaluateAll(links => links.map(link => {
              const box = link.getBoundingClientRect();
              const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
              return hit === link ? link.href : "miss";
            }));
            assert.ok(targets.includes("https://docs.docker.com/get-docker/"), label);
            assert.ok(targets.includes("https://www.python.org/downloads/"), label);
            assert.ok(targets.every(url => url.startsWith("https://")), label);
          }
          if (distance === 1) assert.equal(await viewer.locator("#links a").count(), 0, label);
          const preview = distance === 1 || unit.events?.some(e => e.label === "Restore demo" && e.triggerSlide === index + 2);
          if (preview) {
            const colors = await viewer.evaluate(() => {
              const canvas = document.querySelector("#page");
              const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
              let blue = 0, result = 0;
              for (let i = 0; i < data.length; i += 4) {
                const r = data[i], g = data[i+1], b = data[i+2];
                if (r >= 220 && r <= 235 && g > r && b >= 250) blue++;
                if ((r < 225 && g > 235 && b > 220 && b < 242) || (r > 245 && g > 226 && b < 230)) result++;
              }
              return { blue, result };
            });
            assert.ok(colors.blue > 150 && colors.result > 150, label + " missing diagram nodes " + JSON.stringify(colors));
          }
          if (key === "week-01" && !index && language === "en") await assertUprightCover(viewer);
          states++;
        }
        sessions++;
      }
    }
  }
  console.log("Chromium rendered", states, "PDF pages with matching notes in", sessions, "sessions.");
  assert.equal(sessions, 60);
  // Count each page independently of the instructor markdown used for navigation.
  const { getDocument } = require("pdfjs-dist/build/pdf.js");
  let pages = 0;
  for (const unit of Object.values(units)) {
    for (const { studentPdf } of Object.values(unit.presentation)) {
      const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(path.join(root, studentPdf))) }).promise;
      pages += doc.numPages;
      await doc.destroy();
    }
  }
  assert.equal(states, 2 * pages);
  assert.equal(partPages, 1580, "Every teaching footer in both layouts");
  assert.equal(pages, 1128, "Update the reviewed course baseline if pages change");
});
