"use strict";

const $ = id => document.getElementById(id);
const draft = $("draft");
const language = $("language");
const run = $("run");
const status = $("status");
const preview = $("preview");
const modes = ["check", "rewrite", "references"];
const actions = { check: "Check writing", rewrite: "Suggest edits", references: "Check references" };
const worker = new Worker(new URL("./engine.js", document.currentScript.src));
const pending = new Map();
const counts = new Intl.NumberFormat();
let requestId = 0;
let revision = 0;
let mode = "check";
let working = false;
let workerFailed = false;
let rewrite = null;
let previewRevision = 0;
let activeImport;

const examples = {
  en: "In order to understand what students needed, we conducted an analysis of feedback from a large number of participants. We decided to review the feedback on a regular basis. As Rivera puts it, “students use feedback to plan their next steps” (2025, 34).\n\nPrior to making changes, we discussed the results with students. Due to the fact that some students worked evenings, we also offered a morning session.\n\nReferences\nRivera, M. 2025. Feedback in practice. Helsinki: Example Press.",
  fi: "Nykyisellä hetkellä on mahdollista, että osa opiskelijoista ei pääse iltatapaamisiin. Teimme päätöksen järjestää tapaamisia myös aamuisin. Tämän kyseisen muutoksen jälkeen toteutettiin kysely.\n\nKysely toteutettiin yhteistyössä yhdessä opiskelijoiden kanssa. On syytä huomioida, että palaute koski vain yhtä kurssia."
};

worker.addEventListener("message", ({ data }) => {
  const job = pending.get(data.id);
  if (!job) return;
  pending.delete(data.id);
  if (data.error) job.reject(new Error("Processing failed"));
  else job.resolve(data.value);
});
worker.addEventListener("error", () => {
  workerFailed = true;
  for (const job of pending.values()) job.reject(new Error("Worker unavailable"));
  pending.clear();
});

function request(kind, text, details = {}) {
  return new Promise((resolve, reject) => {
    if (workerFailed) {
      reject(new Error("Worker unavailable"));
      return;
    }
    const id = ++requestId;
    worker.postMessage({ id, kind, text, language: language.value, ...details });
    pending.set(id, { resolve, reject });
  });
}

function element(tag, value, className) {
  const node = document.createElement(tag);
  if (value) node.textContent = value;
  if (className) node.className = className;
  return node;
}

function report(message) {
  status.textContent = message;
}

function draftChanged() {
  activeImport?.abort();
  activeImport = undefined;
  run.disabled = working;
  revision++;
  rewrite = null;
  preview.value = "";
  $("clear").disabled = !draft.value;
  $("check-results").hidden = true;
  $("check-empty").hidden = false;
  $("rewrite-results").hidden = true;
  $("rewrite-empty").hidden = false;
  $("reference-results").hidden = true;
  report("");
}

function selectMode(next, focus = false) {
  mode = next;
  for (const option of modes) {
    const tab = $(option + "-tab");
    const selected = option === mode;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
    $(option + "-panel").hidden = !selected;
  }
  run.textContent = actions[mode];
  if (focus) $(mode + "-tab").focus();
}

function locate(start, end) {
  draft.focus();
  draft.setSelectionRange(start, end);
}

function issue(message, text, range) {
  const row = element("p", "", "issue");
  if (range) {
    const link = element("button", message, "text-button");
    link.type = "button";
    link.addEventListener("click", () => locate(range.start, range.end));
    row.append(link);
  } else row.append(element("strong", message));
  if (text) row.append(element("small", text));
  return row;
}

function numberLabel(number, noun) {
  return counts.format(number) + " " + noun + (number === 1 ? "" : "s");
}

function renderCheck(result) {
  const metrics = $("metrics");
  metrics.replaceChildren();
  const average = result.sentences ? counts.format(Math.round(10 * result.words / result.sentences) / 10) : "—";
  for (const [label, value] of [
    ["Words", counts.format(result.words)], ["Sentences", counts.format(result.sentences)],
    ["Paragraphs", counts.format(result.paragraphs)], ["Words per sentence", average]
  ]) {
    const cell = element("div");
    cell.append(element("dt", label), element("dd", value));
    metrics.append(cell);
  }
  const issues = $("issues");
  issues.replaceChildren();
  if (result.longCount) {
    issues.append(issue(numberLabel(result.longCount, "long sentence"), "Read sentences of 30 or more words aloud and check whether the ideas are easy to follow."));
    for (const sentence of result.examples) {
      issues.append(issue(numberLabel(sentence.length, "word"), sentence.excerpt + (sentence.excerpt.length >= 110 ? "…" : ""), sentence));
    }
  }
  if (result.repeated.length) {
    issues.append(issue("Repeated terms", "Keep consistent terminology where it helps. Review words that recur without adding meaning."));
    for (const term of result.repeated) {
      issues.append(issue(term.token + " · " + counts.format(term.count) + " uses", "", term));
    }
  }
  if (!result.longCount && !result.repeated.length) {
    issues.append(issue("No long sentences or frequently repeated terms found", ""));
  }
  if (result.excludedReferences) issues.append(element("p", "Counts exclude the References section.", "muted"));
  $("check-empty").hidden = true;
  $("check-results").hidden = false;
}

function setPreviewButtons(disabled) {
  for (const id of ["copy", "use", "download"]) $(id).disabled = disabled;
}

async function renderPreview() {
  const current = ++previewRevision;
  const snapshot = rewrite;
  const keys = [...$("suggestions").querySelectorAll("input:checked")].map(input => input.value);
  setPreviewButtons(true);
  try {
    const updated = await request("preview", snapshot.source, { edits: snapshot.edits, keys });
    if (snapshot !== rewrite || current !== previewRevision) return;
    preview.value = updated;
    setPreviewButtons(false);
    $("edit-count").textContent = snapshot.edits.length
      ? numberLabel(keys.length, "wording option") + " selected"
      : "No matching wording suggestions. Your draft is shown below.";
  } catch (error) {
    if (snapshot === rewrite && current === previewRevision) report("The preview could not be updated. Try generating suggestions again.");
  }
}

async function renderRewrite(source, result) {
  rewrite = { source, edits: result.edits };
  const suggestions = $("suggestions");
  for (const row of suggestions.querySelectorAll("label")) row.remove();
  suggestions.hidden = !result.groups.length;
  for (const group of result.groups) {
    const label = element("label", "", "suggestion");
    const toggle = element("input");
    toggle.type = "checkbox";
    toggle.value = group.key;
    toggle.addEventListener("change", renderPreview);
    const wording = element("span");
    wording.append(
      element("del", group.before), " → ", element("strong", group.after),
      " ", element("small", "· " + numberLabel(group.count, "match"))
    );
    label.append(toggle, wording);
    suggestions.append(label);
  }
  $("rewrite-empty").hidden = true;
  $("rewrite-results").hidden = false;
  await renderPreview();
}

function renderReferences(result) {
  $("reference-results").hidden = false;
  $("reference-summary").textContent = numberLabel(result.count, "possible citation") + " found. " +
    (result.warningCount ? numberLabel(result.warningCount, "item") + " to review." : "No common formatting issues flagged.");
  const issues = $("reference-issues");
  issues.replaceChildren();
  for (const warning of result.warnings) issues.append(issue(warning.message, warning.excerpt, warning.start === undefined ? null : warning));
  if (result.warningCount > result.warnings.length) {
    issues.append(element("p", "Showing the first " + result.warnings.length + " review items.", "muted"));
  }
}

async function processDraft() {
  if (working || activeImport) return;
  const source = draft.value;
  if (!source.trim()) {
    report("Paste, type, or open some text to get started.");
    draft.focus();
    return;
  }
  const current = revision;
  const selected = mode;
  working = true;
  run.disabled = true;
  report("Working on your draft…");
  try {
    const result = await request(selected, source);
    if (current !== revision) return;
    if (selected === "check") renderCheck(result);
    if (selected === "rewrite") await renderRewrite(source, result);
    if (selected === "references") renderReferences(result);
    if (current === revision) report({
      check: "Writing review ready.",
      rewrite: "Wording review ready. Select suggestions to update the preview.",
      references: "Reference review ready."
    }[selected]);
    if (current === revision && selected === mode && window.matchMedia("(max-width: 760px)").matches) {
      $(selected + "-panel").focus({ preventScroll: true });
      $(selected + "-tab").scrollIntoView({ block: "start" });
    }
  } catch {
    if (current === revision) report("The draft could not be processed. Reload the page or try a smaller section.");
  } finally {
    working = false;
    run.disabled = Boolean(activeImport);
  }
}

async function copyText(field) {
  try {
    await navigator.clipboard.writeText(field.value);
    report("Copied to the clipboard.");
  } catch {
    field.focus();
    field.select();
    report("Text selected. Use your device’s copy command.");
  }
}

for (const tab of modes) $(tab + "-tab").addEventListener("click", () => selectMode(tab));
$("check-tab").closest("[role=tablist]").addEventListener("keydown", event => {
  const index = modes.indexOf(mode);
  const next = {
    ArrowLeft: modes[(index - 1 + modes.length) % modes.length],
    ArrowRight: modes[(index + 1) % modes.length],
    Home: modes[0],
    End: modes.at(-1)
  }[event.key];
  if (!next) return;
  event.preventDefault();
  selectMode(next, true);
});
draft.addEventListener("input", draftChanged);
language.addEventListener("change", () => {
  draft.lang = language.value;
  preview.lang = language.value;
  draftChanged();
});
$("sample").addEventListener("click", () => {
  if (draft.value.trim() && draft.value !== examples[language.value] && !confirm("Replace the text in the editor with an example?")) return;
  draft.value = examples[language.value];
  draftChanged();
  draft.focus();
});
$("clear").addEventListener("click", () => {
  if (!confirm("Clear the draft from the editor?")) return;
  draft.value = "";
  draftChanged();
  draft.focus();
});
$("upload").addEventListener("click", () => $("file").click());
$("file").addEventListener("change", async ({ currentTarget }) => {
  const file = currentTarget.files[0];
  currentTarget.value = "";
  if (!file) return;
  if (draft.value.trim() && !confirm("Replace the text in the editor with this file?")) return;
  const current = revision;
  activeImport?.abort();
  const controller = new AbortController();
  activeImport = controller;
  run.disabled = true;
  const isCurrent = () => activeImport === controller && current === revision;
  report("Opening " + file.name + " locally…");
  try {
    const { openDocument } = await import("./documents.js");
    const { text, unreadablePages } = await openDocument(file, {
      signal: controller.signal,
      onPage(page, total) {
        if (isCurrent()) report("Reading PDF page " + counts.format(page) + " of " + counts.format(total) + "…");
      }
    });
    if (!isCurrent()) return;
    draft.value = text;
    draftChanged();
    draft.focus();
    const pageNote = unreadablePages ? " " + numberLabel(unreadablePages, "page") + " had no readable text." : "";
    report("Opened " + file.name + "." + pageNote);
  } catch (error) {
    if (isCurrent()) report(error.name === "DocumentImportError" ? error.message : "The document reader couldn’t start. Reload Draft Studio and try again.");
  } finally {
    if (activeImport === controller) {
      activeImport = undefined;
      run.disabled = working;
    }
  }
});
run.addEventListener("click", processDraft);
draft.addEventListener("keydown", event => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) processDraft();
});
$("copy").addEventListener("click", () => copyText(preview));
$("use").addEventListener("click", () => {
  draft.value = preview.value;
  draftChanged();
  draft.focus();
  report("The revised text is now in your draft.");
});
$("download").addEventListener("click", () => {
  const url = URL.createObjectURL(new Blob([preview.value], { type: "text/plain;charset=utf-8" }));
  const link = element("a");
  link.href = url;
  link.download = "revised-draft.txt";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
document.querySelector(".about-link").addEventListener("click", () => { $("method").open = true; });

const sourceFields = {
  book: [
    ["place", "Place of publication", "text", true],
    ["publisher", "Publisher", "text", true],
    ["edition", "Edition, if applicable", "text", false]
  ],
  web: [
    ["site", "Website name, if different from author", "text", false],
    ["access", "Date you accessed the page", "date", true],
    ["url", "Page URL", "url", true]
  ],
  journal: [
    ["journal", "Journal name", "text", true],
    ["volume", "Volume", "text", true],
    ["issue", "Issue, if any", "text", false],
    ["pages", "Article page range or number", "text", true],
    ["doi", "DOI or doi.org URL", "text", true]
  ]
};
const fields = $("source-fields");
const form = $("reference-form");
const output = $("reference-output");
const formatDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function renderSourceFields() {
  fields.replaceChildren();
  $("formatted").hidden = true;
  for (const [name, label, type, required] of sourceFields[$("source-type").value]) {
    const field = element("label", label);
    const input = element("input");
    input.name = name;
    input.type = type;
    input.required = required;
    field.append(input);
    fields.append(field);
  }
}

function joinAuthors(names, conjunction) {
  return names.length < 2 ? names[0] : names.slice(0, -1).join(", ") + " " + conjunction + " " + names.at(-1);
}

function sentence(text) {
  return /[.!?]$/.test(text) ? text : text + ".";
}

function formatSource(event) {
  event.preventDefault();
  const fields = new FormData(form);
  const value = key => (fields.get(key) ?? "").trim();
  const authors = value("authors").split(/\r?\n/).map(author => author.trim()).filter(Boolean);
  const names = authors.map(author => author.split(",")[0].trim());
  const type = value("type");
  const year = value("year");
  const title = value("title");
  const locator = value("locator").replace(/^pp?\.\s*/i, "").replace(/(\d)\s*[–—]\s*(\d)/g, "$1-$2");
  const yearAndLocator = year + (locator ? ", " + locator : "");
  if (!names[0] || names.some(name => !name) || !title) {
    report("Enter names or an organisation and the source title.");
    return;
  }
  const sameAsTitle = authors.length === 1 && authors[0].replace(/[.!?]$/, "") === title.replace(/[.!?]$/, "");
  const authorLine = authors.map(author => author.replace(/,\s*(.+)$/, (_, initials) => ", " + sentence(initials)));
  const authorText = sentence(joinAuthors(authorLine, "&"));
  const shortNames = names.length >= 6 ? names[0] + " et al." : joinAuthors(names, "&");
  const runningNames = names.length >= 6 ? shortNames : joinAuthors(names, "and");
  const parts = [authorText, sentence(year)];
  if (!sameAsTitle) parts.push(sentence(title));
  if (type === "book") {
    if (value("edition")) {
      const edition = value("edition");
      parts.push(sentence(/\bed(?:ition)?\.?$/i.test(edition) ? edition : edition + " edition"));
    }
    parts.push(sentence(value("place") + ": " + value("publisher")));
  }
  if (type === "web") {
    const url = value("url");
    if (!/^https?:\/\/\S+$/i.test(url)) {
      report("Enter the web page’s full HTTP or HTTPS URL.");
      return;
    }
    const site = value("site");
    if (site) parts.push(sentence(site));
    parts.push("Accessed " + formatDate.format(new Date(value("access") + "T00:00:00Z")) + ".", url);
  }
  if (type === "journal") {
    const doi = value("doi").replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, "");
    if (!/^10\.\d{4,9}\/\S+$/.test(doi)) {
      report("Enter a DOI in the form 10.1234/example.");
      return;
    }
    const issue = value("issue");
    const volume = value("volume") + (issue ? " (" + issue + ")" : "");
    parts.push(sentence(value("journal") + ", " + volume + ", " + value("pages")), "https://doi.org/" + doi);
  }
  const formatted = [
    "Parenthetical  (" + shortNames + " " + yearAndLocator + ")",
    "Narrative  " + runningNames + " (" + yearAndLocator + ")",
    "Reference list  " + parts.join(" ")
  ];
  if (names.length >= 3 && names.length <= 5) formatted.splice(2, 0, "Later mention  (" + names[0] + " et al. " + yearAndLocator + ")");
  output.value = formatted.join("\n\n");
  $("formatted").hidden = false;
  report("Reference formats ready to review.");
}

renderSourceFields();
$("source-type").addEventListener("change", renderSourceFields);
form.addEventListener("input", () => { $("formatted").hidden = true; });
form.addEventListener("submit", formatSource);
$("reference-copy").addEventListener("click", () => copyText(output));
