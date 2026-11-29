import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { build } from "esbuild";

const appFiles = ["app.js", "engine.js", "style.css", "documents.js"];
const sources = [...appFiles, "word-reader.js", "package-lock.json", "build.mjs"];
const hash = createHash("sha256");
for (const source of sources) hash.update(source).update(await readFile(source));
const assetPath = "assets/" + hash.digest("hex").slice(0, 16);
const output = "dist/" + assetPath;
const vendor = output + "/vendor";
const html = await readFile("index.html", "utf8");

await rm("dist", { recursive: true, force: true });
await mkdir(vendor + "/pdf", { recursive: true });
const pdfDirectory = "node_modules/pdfjs-dist";
const pdfFiles = ["pdf.min.mjs", "pdf.worker.min.mjs"];
const pdfResources = ["cmaps", "standard_fonts", "LICENSE"];

const [word] = await Promise.all([
  build({
    entryPoints: ["word-reader.js"],
    outfile: vendor + "/word.js",
    target: ["es2022"],
    bundle: true,
    minify: true,
    legalComments: "external",
    metafile: true
  }),
  writeFile("dist/index.html", html.replace("./style.css", "./" + assetPath + "/style.css").replace("./app.js", "./" + assetPath + "/app.js")),
  cp(".nojekyll", "dist/.nojekyll"),
  ...appFiles.map(file => cp(file, output + "/" + file)),
  ...pdfFiles.map(file => cp(pdfDirectory + "/legacy/build/" + file, vendor + "/pdf/" + file)),
  ...pdfResources.map(file => cp(pdfDirectory + "/" + file, vendor + "/pdf/" + file, { recursive: true }))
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
await writeFile(vendor + "/word-notices.txt", notices.join("\n\n"));
