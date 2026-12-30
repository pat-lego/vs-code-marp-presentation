"use strict";

// Serialized into the student webview. Keep this function self-contained.
function startStudentRenderer(encodedWorker, encodedPdf, expectedPages) {
  const viewer = document.getElementById("viewer");
  const loading = document.getElementById("loading");
  const error = document.getElementById("error");
  const vscode = window.acquireVsCodeApi?.();
  const links = document.getElementById("links");
  let pdf;
  let index = 0;
  let revision = 0;
  let rendering = false;
  let activeTask;
  let resizeTimer;
  let timeout;

  function showError(reason) {
    clearTimeout(timeout);
    links.replaceChildren();
    loading.hidden = true;
    document.getElementById("page").hidden = true;
    error.textContent = "Student PDF could not be rendered.\n\n" + (reason.message || String(reason));
    error.hidden = false;
  }

  function watchRender() {
    clearTimeout(timeout);
    timeout = setTimeout(() => showError("Rendering timed out. Reopen the presentation."), 15000);
  }

  // Let VS Code handle ordinary HTTPS links. Never forward PDF actions,
  // local files or command URIs to the extension host.
  function slideLinks(annotations, viewport) {
    const fragment = document.createDocumentFragment();
    for (const { subtype, url, rect } of annotations) {
      if (subtype !== "Link" || !url || rect?.length !== 4 || !rect.every(Number.isFinite)) continue;
      let target;
      try { target = new URL(url); } catch { continue; }
      if (target.protocol !== "https:" || target.username || target.password) continue;
      const [x, y, x2, y2] = viewport.convertToViewportRectangle(rect);
      const link = document.createElement("a");
      link.href = target.href;
      link.title = target.href;
      link.setAttribute("aria-label", target.href);
      Object.assign(link.style, {
        left: 100 * Math.min(x, x2) / viewport.width + "%",
        top: 100 * Math.min(y, y2) / viewport.height + "%",
        width: 100 * Math.abs(x2 - x) / viewport.width + "%",
        height: 100 * Math.abs(y2 - y) / viewport.height + "%",
      });
      fragment.append(link);
    }
    return fragment;
  }

  // Only one render may be in flight. Each job owns a fresh, detached canvas.
  // Never resize or expose a surface while PDF.js is drawing into it.
  async function drain() {
    if (!pdf || rendering) return;
    rendering = true;
    try {
      for (;;) {
        const ticket = revision;
        const number = Math.max(1, Math.min(index + 1, pdf.numPages));
        try {
          const page = await pdf.getPage(number);
          if (ticket !== revision) continue;
          const base = page.getViewport({ scale: 1 });
          const scale = Math.min(Math.max(1, viewer.clientWidth - 24) / base.width,
            Math.max(1, viewer.clientHeight - 24) / base.height);
          const ratio = Math.min(window.devicePixelRatio || 1, 2);
          const viewport = page.getViewport({ scale: scale * ratio });
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          canvas.style.width = viewport.width / ratio + "px";
          canvas.style.height = viewport.height / ratio + "px";
          activeTask = page.render({ canvasContext: canvas.getContext("2d", { alpha: false }), viewport });
          const [annotations] = await Promise.all([
            page.getAnnotations({ intent: "display" }).catch(() => []), activeTask.promise,
          ]);
          if (ticket !== revision) continue;
          canvas.id = "page";
          canvas.dataset.page = String(number);
          canvas.setAttribute("aria-label", "Slide " + number + " of " + pdf.numPages);
          const anchors = slideLinks(annotations, viewport);
          document.getElementById("page").replaceWith(canvas);
          links.style.width = canvas.style.width;
          links.style.height = canvas.style.height;
          links.replaceChildren(anchors);
          loading.hidden = true;
          error.hidden = true;
          error.textContent = "";
          clearTimeout(timeout);
          return;
        } catch (reason) {
          if (ticket !== revision) continue;
          showError(reason);
          return;
        } finally {
          activeTask = undefined;
        }
      }
    } finally {
      rendering = false;
    }
  }

  function requestRender() {
    revision++;
    links.replaceChildren();
    if (!pdf) return;
    activeTask?.cancel();
    watchRender();
    void drain();
  }

  document.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        event.isComposing || ![" ", "Backspace", "ArrowRight", "ArrowLeft"].includes(event.key)) return;
    event.preventDefault();
    if (!event.repeat) vscode?.postMessage({ type: "navigate", delta: [" ", "ArrowRight"].includes(event.key) ? 1 : -1 });
  });
  window.addEventListener("message", ({ data }) => {
    if (data?.type !== "setPage" || !Number.isInteger(data.index) || data.index === index) return;
    index = data.index;
    requestRender();
  });
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(requestRender, 75);
  });
  // Replay the latest host selection even if notes were ready before this webview.
  vscode?.postMessage({ type: "viewerReady" });

  async function open() {
    watchRender();
    const lib = window.pdfjsLib;
    if (!lib) throw new Error("PDF.js failed to initialize.");
    const decode = value => Uint8Array.from(atob(value), character => character.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([decode(encodedWorker)], { type: "application/javascript" }));
    const worker = new Worker(url);
    URL.revokeObjectURL(url);
    worker.addEventListener("error", event => showError(event.message || "PDF worker failed to start."));
    lib.GlobalWorkerOptions.workerPort = worker;
    const data = decode(encodedPdf);
    const documentRef = await lib.getDocument({ data, isEvalSupported: false }).promise;
    if (expectedPages && expectedPages !== documentRef.numPages) {
      throw new Error("The student PDF and instructor notes have different slide counts.");
    }
    pdf = documentRef;
    requestRender();
  }
  open().catch(showError);
}

module.exports = { startStudentRenderer };
