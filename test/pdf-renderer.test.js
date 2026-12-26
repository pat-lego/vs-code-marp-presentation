"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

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
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const documentRef = await getDocument({ data: makeMinimalPdf(), disableWorker: true }).promise;
  assert.equal(documentRef.numPages, 1);
  const page = await documentRef.getPage(1);
  assert.deepEqual(page.view, [0, 0, 300, 200]);
  await documentRef.destroy();
});
