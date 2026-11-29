class DocumentImportError extends Error {
  name = "DocumentImportError";
}

const pdfAssets = new URL("./vendor/pdf/", import.meta.url);
const referencesHeading = /^(?:\d+(?:\.\d+)*\.?\s+)?(?:references|reference list|list of references|bibliography|lähteet|lähdeluettelo)\s*:?$/i;

function pdfLines(items) {
  const lines = [];
  let line = null;
  for (const item of items) {
    if (typeof item.str !== "string") continue;
    const y = item.transform[5];
    const height = Math.abs(item.height) || Math.hypot(item.transform[2], item.transform[3]) || 10;
    if (line && item.str.trim() && Math.abs(y - line.y) > Math.max(line.height, height) * .7) line = null;
    if (!line && item.str.trim()) {
      line = { fragments: [], y, height };
      lines.push(line);
    }
    if (line) line.fragments.push(item.str);
    if (item.hasEOL) line = null;
  }
  return lines.map(({ fragments, ...position }) => ({ text: fragments.join("").trim(), ...position }));
}

function pdfPageText(items, state) {
  const text = [];
  let previous;
  for (const line of pdfLines(items)) {
    const heading = referencesHeading.test(line.text);
    if (previous) {
      const paragraphGap = Math.abs(previous.y - line.y) > 1.6 * Math.max(previous.height, line.height);
      text.push(heading || previous.heading || paragraphGap ? "\n\n" : state.inReferences ? "\n" : " ");
    }
    text.push(line.text);
    if (heading) state.inReferences = true;
    previous = { ...line, heading };
  }
  return text.join("");
}

async function readPdf(data, signal, onPage) {
  const { getDocument, GlobalWorkerOptions, PasswordException } = await import("./vendor/pdf/pdf.min.mjs");
  signal.throwIfAborted();
  GlobalWorkerOptions.workerSrc = new URL("pdf.worker.min.mjs", pdfAssets).href;
  const task = getDocument({
    data: new Uint8Array(data),
    cMapUrl: new URL("cmaps/", pdfAssets).href,
    standardFontDataUrl: new URL("standard_fonts/", pdfAssets).href,
    disableFontFace: true,
    enableXfa: false,
    stopAtErrors: true,
    useWasm: false
  });
  let destruction;
  const destroy = () => (destruction ??= task.destroy().catch(() => {}));
  signal.addEventListener("abort", destroy, { once: true });
  try {
    const pdf = await task.promise;
    const pages = [];
    let unreadablePages = 0;
    const state = { inReferences: false };
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      signal.throwIfAborted();
      onPage(pageNumber, pdf.numPages);
      const page = await pdf.getPage(pageNumber);
      try {
        const { items } = await page.getTextContent();
        const text = pdfPageText(items, state);
        if (text) pages.push(text);
        else unreadablePages++;
      } finally {
        page.cleanup();
      }
    }
    if (!pages.length) {
      throw new DocumentImportError("This PDF has no readable text. If it’s a scan, run OCR first and open the searchable copy.");
    }
    return { text: pages.join("\n\n"), unreadablePages };
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof DocumentImportError) throw error;
    if (error instanceof PasswordException) {
      throw new DocumentImportError("This PDF is password protected. Unlock it first and open the unlocked copy.");
    }
    throw new DocumentImportError("This PDF couldn’t be read. Try opening a fresh export from your PDF or Word editor.");
  } finally {
    signal.removeEventListener("abort", destroy);
    await destroy();
  }
}

async function readWord(data, extension, signal) {
  const worker = new Worker(new URL("./vendor/word.js", import.meta.url));
  let abort;
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      worker.addEventListener("message", ({ data: result }) => {
        if (result?.encrypted) {
          reject(new DocumentImportError("This Word file is password protected. Unlock it and open the unlocked copy."));
        } else if (result?.failed) {
          reject(new DocumentImportError("This Word file couldn’t be read. Open it in Word and save a fresh .docx copy."));
        } else if (typeof result?.text === "string") resolve(result.text);
      });
      worker.addEventListener("error", () => reject(new Error("The Word reader couldn't start")), { once: true });
      worker.postMessage({ data, extension }, [data]);
    });
  } finally {
    signal.removeEventListener("abort", abort);
    worker.terminate();
  }
}

export async function openDocument(file, { signal, onPage = () => {} }) {
  const extension = file.name.split(".").at(-1).toLowerCase();
  if (!["txt", "pdf", "docx", "doc"].includes(extension)) {
    throw new DocumentImportError("Choose a PDF, Word (.docx or .doc), or plain-text (.txt) file.");
  }
  signal.throwIfAborted();
  if (extension === "pdf") return readPdf(await file.arrayBuffer(), signal, onPage);

  let text;
  if (extension === "txt") {
    text = await file.text();
  } else {
    const data = await file.arrayBuffer();
    signal.throwIfAborted();
    text = await readWord(data, extension, signal);
  }
  if (!text.trim()) throw new DocumentImportError("This file has no readable text.");
  return { text };
}
