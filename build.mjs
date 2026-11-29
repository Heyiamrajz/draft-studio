import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { build } from "esbuild";

await rm("dist", { recursive: true, force: true });
await mkdir("dist/vendor/pdf", { recursive: true });
const pdfDirectory = "node_modules/pdfjs-dist";
const appFiles = ["index.html", "app.js", "engine.js", "style.css", "documents.js", ".nojekyll"];
const pdfFiles = ["pdf.min.mjs", "pdf.worker.min.mjs"];
const pdfResources = ["cmaps", "standard_fonts", "LICENSE"];

const [word] = await Promise.all([
  build({
    entryPoints: ["word-reader.js"],
    outfile: "dist/vendor/word.js",
    target: ["es2022"],
    bundle: true,
    minify: true,
    legalComments: "external",
    metafile: true
  }),
  ...appFiles.map(file => cp(file, "dist/" + file)),
  ...pdfFiles.map(file => cp(pdfDirectory + "/legacy/build/" + file, "dist/vendor/pdf/" + file)),
  ...pdfResources.map(file => cp(pdfDirectory + "/" + file, "dist/vendor/pdf/" + file, { recursive: true }))
]);

const directories = new Set();
for (const input of Object.keys(word.metafile.inputs)) {
  const pkg = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input);
  if (pkg) directories.add(pkg[1]);
}
const notices = [];
for (const directory of [...directories].sort()) {
  const names = await readdir(directory);
  const files = names.filter(name => /^(?:licen[cs]e|copying|notice)(?:$|[.-])/i.test(name));
  for (const file of files) {
    notices.push(directory + "/" + file + "\n" + await readFile(directory + "/" + file, "utf8"));
  }
}
await writeFile("dist/vendor/word-notices.txt", notices.join("\n\n"));
