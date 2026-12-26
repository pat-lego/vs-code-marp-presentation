"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { JSDOM } = require("jsdom");
const { createMockVscode } = require("./support/mock-vscode");
const { loadExtensionWithMock } = require("./support/extension-harness");

function makeMinimalPdf() {
  const bodies = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R >>",
    "<< /Length 0 >>\nstream\n\nendstream",
  ];
  let output = "%PDF-1.4\n";
  const offsets = [];
  for (let index = 0; index < bodies.length; index += 1) {
    offsets.push(Buffer.byteLength(output, "latin1"));
    output += `${index + 1} 0 obj\n${bodies[index]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(output, "latin1");
  output += `xref\n0 ${bodies.length + 1}\n`;
  output += "0000000000 65535 f \n";
  output += offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  output += `trailer\n<< /Size ${bodies.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return new Uint8Array(Buffer.from(output, "latin1"));
}

test("PDF.js can load a real PDF document for the student canvas renderer", async () => {
  const { getDocument } = require("pdfjs-dist/legacy/build/pdf.js");
  const documentRef = await getDocument({ data: makeMinimalPdf(), disableWorker: true }).promise;
  assert.equal(documentRef.numPages, 1);
  const page = await documentRef.getPage(1);
  assert.deepEqual(page.view, [0, 0, 300, 200]);
  await documentRef.destroy();
});

test("student presentation webview boots past loading and renders the first canvas page", async () => {
  const vscode = createMockVscode();
  const extension = loadExtensionWithMock(vscode);
  const pdfPath = path.resolve(__dirname, "../../courses/INF1099/student/pdf/en/week_01/01_Week_01_Slides.pdf");
  assert.equal(fs.existsSync(pdfPath), true);
  const html = extension.__test.presentationHtml({
    cspSource: "mock-csp:",
    asWebviewUri(uri) { return "mock-webview://" + encodeURIComponent(uri.fsPath); },
  }, pdfPath);
  const scriptMatches = [...html.matchAll(/<script nonce="[^"]*">([\s\S]*?)<\/script>/g)];
  const pdfBundle = scriptMatches.reduce((largest, current) => (
    current[1].length > largest[1].length ? current : largest
  ));
  const pdfStub = [
    "window.pdfjsLib = { GlobalWorkerOptions: {},",
    "  getDocument() {",
    "    return {",
    "      promise: Promise.resolve({",
    "        numPages: 1,",
    "        getPage() {",
    "          return Promise.resolve({",
    "            getViewport() { return { width: 300, height: 200 }; },",
    "            render() { return { promise: Promise.resolve() }; },",
    "          });",
    "        },",
    "      }),",
    "    };",
    "  },",
    "};",
  ].join("\n");
  const bootHtml = html.replace(pdfBundle[0], '<script nonce="mock">' + pdfStub + "</script>");
  const dom = new JSDOM(bootHtml, {
    runScripts: "dangerously",
    pretendToBeVisual: true,
    beforeParse(window) {
      window.HTMLCanvasElement.prototype.getContext = () => ({});
    },
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(dom.window.document.querySelector("#loading").hidden, true);
  assert.equal(dom.window.document.querySelector("#page").hidden, false);
  assert.equal(dom.window.document.querySelector("#error").hidden, true);
  dom.window.close();
});
