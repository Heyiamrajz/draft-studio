import { parseMsDoc } from "@file-viewer/doc";
import mammoth from "mammoth";

function blockText(block) {
  if (block.type === "paragraph") {
    return block.inlines.map(node => {
      if (node.style?.revisionDeleted) return "";
      if (node.type === "text") return node.text;
      return node.type === "lineBreak" || node.type === "pageBreak" ? "\n" : "";
    }).join("");
  }
  if (block.type === "table") {
    return block.rows.map(row => row.cells.filter(cell => !cell.hidden).map(cell =>
      (cell.blocks ?? cell.paragraphs).map(blockText).join("\n")
    ).join("\t")).join("\n");
  }
  return "";
}

const compoundFileSignature = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

self.onmessage = async ({ data: { data, extension } }) => {
  try {
    let text;
    if (extension === "doc") {
      const document = parseMsDoc(data, { maxPictureBytes: 0 });
      text = document.blocks.map(blockText).filter(paragraph => paragraph.trim()).join("\n\n");
    } else {
      const bytes = new Uint8Array(data, 0, Math.min(data.byteLength, compoundFileSignature.length));
      if (compoundFileSignature.every((value, index) => bytes[index] === value)) {
        self.postMessage({ encrypted: true });
        return;
      }
      const result = await mammoth.extractRawText({ arrayBuffer: data });
      text = result.value;
    }
    self.postMessage({ text: text.trim() });
  } catch (error) {
    self.postMessage({ failed: true, encrypted: /password|encrypted/i.test(error.message) });
  }
};
