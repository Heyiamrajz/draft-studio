"use strict";

const $ = id => document.getElementById(id);
const draft = $("draft");
const language = $("language");
const run = $("run");
const status = $("status");
const preview = $("preview");
const protectedTerms = $("protected-terms");
const suggestionsPerPage = 4;
const modes = ["check", "rewrite", "compare", "references"];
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
let expectedVersions;
let comparisonChanges = [];
let shownChanges = 0;
const originalVersion = $("original-version");
const finalVersion = $("final-version");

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

function clearRewrite() {
  rewrite = null;
  preview.value = "";
  $("rewrite-results").hidden = true;
  $("rewrite-empty").hidden = false;
}

function draftChanged() {
  activeImport?.abort();
  activeImport = undefined;
  run.disabled = working;
  revision++;
  clearRewrite();
  $("clear").disabled = !draft.value;
  $("check-results").hidden = true;
  $("check-empty").hidden = false;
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
  run.hidden = mode === "compare";
  if (mode === "compare") {
    if (!originalVersion.value && !finalVersion.value) originalVersion.value = draft.value;
  } else run.textContent = actions[mode];
  if (focus) $(mode + "-tab").focus();
}

function locate(start, end, editor) {
  editor.focus();
  editor.setSelectionRange(start, end);
}

function issue(message, text, range, editor = draft) {
  const row = element("p", "", "issue");
  if (range) {
    const link = element("button", message, "text-button");
    link.type = "button";
    link.addEventListener("click", () => locate(range.start, range.end, editor));
    row.append(link);
  } else row.append(element("strong", message));
  if (text) row.append(element("small", text));
  return row;
}

function numberLabel(number, noun) {
  return counts.format(number) + " " + noun + (number === 1 ? "" : "s");
}

function renderCheck(result) {
  const ratio = result.sentences ? Math.round(100 * result.flagged / result.sentences) : 0;
  $("score").textContent = counts.format(ratio) + "% of sentences flagged for review";
  $("score-details").textContent = counts.format(result.flagged) + " of " + counts.format(result.sentences) +
    " sentences have 30 or more words or a suggested wording edit.";
  $("recommend-edits").hidden = !result.editCount;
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
  for (const id of ["copy", "use", "review-preview", "download"]) $(id).disabled = disabled;
  if (!rewrite?.selected.size) $("use").disabled = true;
}

async function renderPreview() {
  const current = ++previewRevision;
  const snapshot = rewrite;
  const edits = [...snapshot.selected].sort((a, b) => a - b).map(index => snapshot.edits[index]);
  setPreviewButtons(true);
  try {
    const updated = edits.length ? await request("preview", snapshot.source, { edits }) : snapshot.source;
    if (snapshot !== rewrite || current !== previewRevision) return;
    preview.value = updated;
    setPreviewButtons(false);
    $("edit-count").textContent = snapshot.edits.length
      ? counts.format(edits.length) + " of " + counts.format(snapshot.edits.length) + " edits selected"
      : "No matching wording suggestions. Your draft is shown below.";
  } catch (error) {
    if (snapshot === rewrite && current === previewRevision) report("The preview could not be updated. Try generating suggestions again.");
  }
}

function contextAround(source, edit, segmenter) {
  const start = Math.max(0, edit.start - 260);
  const end = Math.min(source.length, edit.end + 260);
  const nearby = source.slice(start, end);
  const hit = segmenter?.segment(nearby).containing(edit.start - start);
  const left = hit ? start + hit.index : start;
  const right = hit ? Math.max(edit.end, left + hit.segment.length) : end;
  return {
    lead: (left === start && start > 0 ? "…" : "") + source.slice(left, edit.start).trimStart(),
    tail: source.slice(edit.end, right).trimEnd() + (right === end && end < source.length ? "…" : "")
  };
}

function renderSuggestions() {
  const { source, edits, selected, page } = rewrite;
  const list = $("suggestion-list");
  list.replaceChildren();
  $("suggestions").hidden = !edits.length;
  $("suggestion-pages").hidden = edits.length <= suggestionsPerPage;
  if (!edits.length) return;
  const start = page * suggestionsPerPage;
  const end = Math.min(edits.length, start + suggestionsPerPage);
  $("previous-suggestions").disabled = start === 0;
  $("next-suggestions").disabled = end === edits.length;
  $("suggestion-range").textContent = counts.format(start + 1) + "–" + counts.format(end) + " of " + counts.format(edits.length);
  const segmenter = typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(language.value, { granularity: "sentence" })
    : undefined;
  for (let index = start; index < end; index++) {
    const edit = edits[index];
    const row = element("div", "", "suggestion");
    const label = element("label");
    const toggle = element("input");
    toggle.type = "checkbox";
    toggle.checked = selected.has(index);
    toggle.setAttribute("aria-label", "Use this edit (" + edit.before + " → " + edit.after + "), suggestion " + counts.format(index + 1));
    toggle.addEventListener("change", () => {
      if (toggle.checked) selected.add(index);
      else selected.delete(index);
      renderPreview();
    });
    label.append(toggle, "Use this edit");
    const context = contextAround(source, edit, segmenter);
    const comparison = element("div", "", "comparison");
    for (const [heading, phrase] of [["Original", edit.before], ["Suggested", edit.after]]) {
      const excerpt = element("p");
      excerpt.append(element("strong", heading), context.lead, element("mark", phrase), context.tail);
      comparison.append(excerpt);
    }
    row.append(label, comparison);
    list.append(row);
  }
}

function renderRewrite(source, edits) {
  rewrite = { source, edits, selected: new Set(), page: 0 };
  renderSuggestions();
  $("rewrite-empty").hidden = true;
  $("rewrite-results").hidden = false;
  renderPreview();
}

function renderReferenceFindings(result, prefix = "", locateIn = draft) {
  const warnings = result.warningCount ? numberLabel(result.warningCount, "item") + " to review."
    : "No common formatting issues flagged.";
  const entryLabel = result.entryCount === 1 ? "reference entry" : "reference entries";
  $(prefix + "reference-summary").textContent = numberLabel(result.count, "possible citation") + " found. " +
    (result.hasList ? counts.format(result.matched) + " matched. " + counts.format(result.entryCount) + " " + entryLabel + " recognised. " : "") + warnings;
  const issues = $(prefix + "reference-issues");
  issues.replaceChildren();
  if (!result.count && !result.hasList) {
    issues.append(element("p", "No citations or reference list were recognised. If the draft uses sources, check that they are cited.", "muted"));
  }
  for (const warning of result.warnings) {
    issues.append(issue(warning.message, warning.excerpt, warning.start === undefined ? null : warning, locateIn));
  }
  if (result.warningCount > result.warnings.length) {
    issues.append(element("p", "Showing the first " + result.warnings.length + " review items.", "muted"));
  }
}

function renderReferences(result) {
  $("reference-results").hidden = false;
  renderReferenceFindings(result);
}

function loadComparison(original, revised) {
  expectedVersions = { original, revised };
  originalVersion.value = original;
  finalVersion.value = revised;
  $("compare-results").hidden = true;
}

function showMoreChanges() {
  const list = $("changes");
  const end = Math.min(comparisonChanges.length, shownChanges + 6);
  for (const change of comparisonChanges.slice(shownChanges, end)) {
    const row = element("div", "", "suggestion");
    const comparison = element("div", "", "comparison");
    for (const [label, value] of [["Previous", change.original], ["Final", change.final]]) {
      const part = element("p");
      part.append(element("strong", label), value || "—");
      comparison.append(part);
    }
    row.append(comparison);
    if (change.flags.length) row.append(element("small", change.flags.join(" · "), "change-flags"));
    list.append(row);
  }
  shownChanges = end;
  $("more-changes").hidden = end >= comparisonChanges.length;
}

function renderComparison(result) {
  const alerts = $("meaning-alerts");
  alerts.replaceChildren();
  for (const [changed, message] of [
    [result.quoteChange, "Quoted wording changed. Compare it with the original source."],
    [result.citationChange, "Recognised in-text citations changed."],
    [result.referenceChange, "The reference list changed."]
  ]) {
    if (changed) alerts.append(element("li", message));
  }
  alerts.hidden = !alerts.children.length;
  $("meaning-summary").textContent = result.exact ? "The two versions are identical."
    : (result.onlySelected ? "The final text matches the edits you approved. " : "") +
      (result.changes.length ? numberLabel(result.changes.length, "changed passage") + ". Read each change to confirm the meaning." :
        "No changes were detected in the prose after normalising spacing. Review any citation or reference changes below.");
  comparisonChanges = result.changes;
  shownChanges = 0;
  $("changes").replaceChildren();
  showMoreChanges();
  renderReferenceFindings(result.references, "final-", finalVersion);
  $("compare-results").hidden = false;
}

async function compareDrafts() {
  const original = originalVersion.value;
  const revised = finalVersion.value;
  if (!original.trim() || !revised.trim()) {
    report("Enter both versions to compare them.");
    (original.trim() ? finalVersion : originalVersion).focus();
    return;
  }
  const button = $("compare-versions");
  if (button.disabled) return;
  const selectedLanguage = language.value;
  const isCurrent = () => originalVersion.value === original && finalVersion.value === revised && language.value === selectedLanguage;
  button.disabled = true;
  $("compare-results").hidden = true;
  report("Comparing drafts and checking final references…");
  try {
    const expected = expectedVersions?.original === original ? expectedVersions.revised : undefined;
    const result = await request("compare", original, { revised, expected });
    if (isCurrent()) {
      renderComparison(result);
      report("Final review ready.");
    }
  } catch {
    if (isCurrent()) report("The versions could not be compared. Try again.");
  } finally {
    button.disabled = false;
  }
}

async function processDraft() {
  if (mode === "compare") return compareDrafts();
  if (working || activeImport) return;
  const source = draft.value;
  if (!source.trim()) {
    report("Paste, type, or open some text to get started.");
    draft.focus();
    return;
  }
  const current = revision;
  const selected = mode;
  const terms = protectedTerms.value;
  const isCurrent = () => current === revision && (selected === "references" || terms === protectedTerms.value);
  working = true;
  run.disabled = true;
  report("Working on your draft…");
  try {
    const result = await request(selected, source, { protectedTerms: terms });
    if (!isCurrent()) return;
    if (selected === "check") renderCheck(result);
    if (selected === "rewrite") renderRewrite(source, result);
    if (selected === "references") renderReferences(result);
    report({
      check: "Writing review ready.",
      rewrite: "Wording review ready. Select suggestions to update the preview.",
      references: "Reference review ready."
    }[selected]);
    if (selected === mode && window.matchMedia("(max-width: 760px)").matches) {
      $(selected + "-panel").focus({ preventScroll: true });
      $(selected + "-tab").scrollIntoView({ block: "start" });
    }
  } catch {
    if (isCurrent()) report("The draft could not be processed. Reload the page or try a smaller section.");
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
protectedTerms.addEventListener("input", () => {
  clearRewrite();
  $("check-results").hidden = true;
  $("check-empty").hidden = false;
  report("Run Suggest edits to apply your protection list.");
});
for (const [id, step] of [["previous-suggestions", -1], ["next-suggestions", 1]]) {
  $(id).addEventListener("click", () => {
    rewrite.page += step;
    renderSuggestions();
  });
}
language.addEventListener("change", () => {
  draft.lang = language.value;
  preview.lang = language.value;
  originalVersion.lang = language.value;
  finalVersion.lang = language.value;
  $("compare-results").hidden = true;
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
$("recommend-edits").addEventListener("click", () => {
  selectMode("rewrite", true);
  processDraft();
});
$("review-preview").addEventListener("click", () => {
  loadComparison(rewrite.source, preview.value);
  selectMode("compare", true);
  compareDrafts();
});
$("compare-versions").addEventListener("click", compareDrafts);
$("more-changes").addEventListener("click", showMoreChanges);
for (const [field, id] of [[originalVersion, "editor-to-original"], [finalVersion, "editor-to-final"]]) {
  field.addEventListener("input", () => { $("compare-results").hidden = true; });
  $(id).addEventListener("click", () => {
    field.value = draft.value;
    $("compare-results").hidden = true;
    field.focus();
  });
}
draft.addEventListener("keydown", event => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) processDraft();
});
$("copy").addEventListener("click", () => copyText(preview));
$("use").addEventListener("click", () => {
  loadComparison(rewrite.source, preview.value);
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
