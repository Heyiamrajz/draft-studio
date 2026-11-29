"use strict";

const rules = {
  en: {
    "at all times": "always",
    "at the present time": "now",
    "by means of": "using",
    "conduct an analysis of": "analyse",
    "conducted an analysis of": "analysed",
    "due to the fact that": "because",
    "during the course of": "during",
    "for a period of": "for",
    "in advance of": "before",
    "in close proximity to": "near",
    "in conjunction with": "together with",
    "in excess of": "more than",
    "in lieu of": "instead of",
    "in order to": "to",
    "in spite of the fact that": "although",
    "in the absence of": "without",
    "in the event that": "if",
    "in the process of reviewing": "reviewing",
    "made a decision to": "decided to",
    "make a decision about": "decide on",
    "on a daily basis": "daily",
    "on a regular basis": "regularly",
    "on an annual basis": "annually",
    "on account of": "because of",
    "prior to": "before",
    "subsequent to": "after",
    "take into consideration": "consider",
    "the majority of": "most",
    "until such time as": "until",
    "with regard to": "about",
    "with the exception of": "except for"
  },
  fi: {
    "lopputuloksena syntyi": "tuloksena syntyi",
    "nykyisellä hetkellä": "nyt",
    "suorittaa analyysi": "tehdä analyysi",
    "teimme päätöksen": "päätimme",
    "toteutettiin kysely": "tehtiin kysely",
    "tulevaisuudessa myöhemmin": "myöhemmin",
    "yhteistyössä yhdessä": "yhteistyössä"
  }
};

const stopWords = {
  en: new Set("about after again also among another because before being both could each from have many might more most much only other over same should some such than that their them then there these they this those through thus under very want were what when where which while will with would your into does been".split(" ")),
  fi: new Set("ajan aina asti että ehkä eikä ennen enää ilman joka jonka jossa josta jotta jälkeen kanssa koska kuten mutta myös näin nämä ovat olevan sekä siellä siksi sillä siitä siihen siinä sitä sitten tämä tämän tässä tätä tulee vain vaikka vielä vuoksi".split(" "))
};
const wordPattern = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['’‑-][\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*/gu;
const referenceHeading = /^[ \t]*(?:#{1,6}[ \t]+)?(?:\d+(?:\.\d+)*\.?[ \t]+)?(?:references|reference list|list of references|bibliography|lähteet|lähdeluettelo)[ \t]*:?[ \t]*$/im;
const yearSource = String.raw`(?:\d{4}[a-z]?|n\.\s*d\.)`;
const yearInside = new RegExp(yearSource, "iu");
const sentenceSegmenters = typeof Intl.Segmenter === "function"
  ? Object.fromEntries(["en", "fi"].map(language => [language, new Intl.Segmenter(language, { granularity: "sentence" })]))
  : {};
const quoteSource = String.raw`“[^”\n]+”|”[^”\n]+”|„[^“\n]+“|«[^»\n]+»|"[^"\n]+"|‘[^’\n]+’`;
const quoteFollowedByCitation = new RegExp("(" + quoteSource + ")[ \\t]*(\\([^()\\n]+\\))", "gu");

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const phrasePatterns = Object.fromEntries(Object.entries(rules).map(([language, phrases]) => {
  const alternatives = Object.keys(phrases).sort((a, b) => b.length - a.length)
    .map(phrase => escapeRegExp(phrase).replaceAll(" ", "[ \\t]+"));
  return [language, new RegExp("(?<![\\p{L}\\p{M}\\p{N}'’–‑-])(?:" + alternatives.join("|") +
    ")(?![\\p{L}\\p{M}\\p{N}'’–‑-])", "giu")];
}));

function referenceIndex(text) {
  return referenceHeading.exec(text)?.index ?? text.length;
}

function protectedSpans(text, protectedTerms) {
  const markdownAndLinks = /(?:^[ \t]*>[^\n]*|^[ \t]{4,}\S[^\n]*(?:\n[ \t]{4,}\S[^\n]*)*|(?:https?:\/\/|www\.)[^\s<>]+|[\w.+-]+@[\w.-]+\.[a-z]{2,}|<[^<>\r\n]+>|\[[^\]\r\n]*\]\([^)\r\n]*\)|\[(?:\d+[-–, ]*)+\])/gim;
  const fencedAndInlineCode = new RegExp("\x60{3}[\\s\\S]*?(?:\x60{3}|$)|\x60[^\x60\\n]+\x60", "g");
  const spans = [];
  const addSpans = (pattern, filter = () => true) => {
    for (const match of text.matchAll(pattern)) {
      if (filter(match[0])) spans.push([match.index, match.index + match[0].length]);
    }
  };
  addSpans(fencedAndInlineCode);
  addSpans(markdownAndLinks);
  addSpans(new RegExp(quoteSource.replaceAll("\\n", ""), "gu"));
  addSpans(/(?<![\p{L}\p{N}])'[^'\n]+'(?![\p{L}\p{N}])/gu);
  addSpans(/\([^()]+\)/g, candidate => yearInside.test(candidate));
  const terms = [...new Set(protectedTerms.split(/\r?\n/).map(term => term.trim()).filter(Boolean))];
  if (terms.length) {
    const alternatives = terms.sort((a, b) => b.length - a.length)
      .map(term => escapeRegExp(term).replace(/[ \t]+/g, "[ \\t]+"));
    const termPattern = new RegExp("(?<![\\p{L}\\p{M}\\p{N}])(?=(" + alternatives.join("|") + ")(?![\\p{L}\\p{M}\\p{N}]))", "giu");
    for (const match of text.matchAll(termPattern)) {
      spans.push([match.index, match.index + match[1].length]);
    }
  }
  const listStart = referenceIndex(text);
  if (listStart < text.length) spans.push([listStart, text.length]);

  spans.sort((left, right) => left[0] - right[0]);
  const merged = [];
  for (const span of spans) {
    const last = merged.at(-1);
    if (last && span[0] <= last[1]) last[1] = Math.max(last[1], span[1]);
    else merged.push(span);
  }
  return merged;
}

function matchCase(original, replacement, language) {
  if (original === original.toLocaleUpperCase(language)) return replacement.toLocaleUpperCase(language);
  if (/^\p{Lu}/u.test(original)) return replacement[0].toLocaleUpperCase(language) + replacement.slice(1);
  return replacement;
}

function findEdits(text, language, protectedTerms) {
  const phrase = phrasePatterns[language];
  const edits = [];
  for (const match of text.matchAll(phrase)) {
    const before = match[0];
    const key = before.toLocaleLowerCase(language).replace(/[ \t]+/g, " ");
    edits.push({
      start: match.index, end: match.index + before.length, before,
      after: matchCase(before, rules[language][key], language)
    });
  }
  if (!edits.length) return edits;
  const spans = protectedSpans(text, protectedTerms);
  let spanIndex = 0;
  return edits.filter(edit => {
    while (spanIndex < spans.length && spans[spanIndex][1] <= edit.start) spanIndex++;
    return spanIndex === spans.length || spans[spanIndex][0] >= edit.end;
  });
}

function applyEdits(text, edits) {
  const fragments = [];
  let cursor = 0;
  for (const edit of edits) {
    fragments.push(text.slice(cursor, edit.start), edit.after);
    cursor = edit.end;
  }
  fragments.push(text.slice(cursor));
  return fragments.join("");
}

function* paragraphsOf(text) {
  for (const match of text.matchAll(/[^\r\n]+(?:\r?\n(?![ \t]*\r?\n)[^\r\n]+)*/g)) {
    if (/\S/.test(match[0])) yield match;
  }
}

function* sentencesOf(text, language) {
  if (text.length < 8192 && sentenceSegmenters[language]) {
    yield* sentenceSegmenters[language].segment(text);
  } else {
    for (const match of text.matchAll(/(?:\d+\.\d+|[^.!?…])+(?:[.!?…]+["”’]*)?|[.!?…]+/g)) {
      yield { segment: match[0], index: match.index };
    }
  }
}

function analyze(text, language, protectedTerms = "") {
  let words = 0;
  let sentences = 0;
  let paragraphs = 0;
  let longCount = 0;
  let flagged = 0;
  const examples = [];
  const frequencies = new Map();
  const listStart = referenceIndex(text);
  const body = text.slice(0, listStart);
  const edits = findEdits(body, language, protectedTerms);
  let editIndex = 0;
  for (const paragraph of paragraphsOf(body)) {
    const raw = paragraph[0];
    paragraphs++;
    for (const { segment, index } of sentencesOf(raw, language)) {
      let length = 0;
      for (const match of segment.matchAll(wordPattern)) {
        length++;
        const token = match[0].toLocaleLowerCase(language);
        if (token.length < 4 || !/^\p{L}/u.test(token) || stopWords[language].has(token)) continue;
        const entry = frequencies.get(token);
        if (entry) entry.count++;
        else {
          const start = paragraph.index + index + match.index;
          frequencies.set(token, { token, count: 1, start, end: start + match[0].length });
        }
      }
      if (!length) continue;
      words += length;
      sentences++;
      const start = paragraph.index + index;
      while (editIndex < edits.length && edits[editIndex].end <= start) editIndex++;
      if (length >= 30 || edits[editIndex]?.start < start + segment.length) flagged++;
      if (length < 30) continue;
      longCount++;
      if (examples.length < 6) {
        const start = paragraph.index + index + segment.length - segment.trimStart().length;
        examples.push({ length, start, end: paragraph.index + index + segment.trimEnd().length, excerpt: segment.trim().slice(0, 110) });
      }
    }
  }
  const repeated = [...frequencies.values()].filter(entry => entry.count >= 3)
    .sort((left, right) => right.count - left.count || left.start - right.start).slice(0, 6);
  return { words, sentences, paragraphs, longCount, examples, repeated, flagged, editCount: edits.length, excludedReferences: listStart < text.length };
}

const normalized = text => text.replace(/\s+/g, " ").trim();
const normalizedYear = year => year.replace(/\s+/g, "").toLowerCase();
const fullAuthorKey = author => normalized(author.replace(/,\s*$/u, "")).toLowerCase();
const authorKey = author => normalized(author.replace(/\s+et al\.?/iu, "")
  .split(/\s+(?:&|and|ja)\s+|,/iu)[0]).toLowerCase();
const citationYear = new RegExp("(?<![\\p{N}/])" + yearSource + "(?=[,.;\\s)]|$)", "iu");
const entryPattern = new RegExp("^([\\p{L}\\p{N}].*?)\\.\\s+(" + yearSource + ")(?:\\.?\\s|\\.?$)", "iu");

function checkReferences(text) {
  const index = referenceIndex(text);
  const body = text.slice(0, index);
  const hasList = index < text.length;
  const inText = [];
  const citations = [];
  const warnings = [];
  const addWarning = (message, match, excerpt = match[0]) => {
    warnings.push({ message, start: match.index, end: match.index + match[0].length, excerpt: excerpt.trim().slice(0, 120) });
  };

  const entries = [];
  if (hasList) {
    let section = 0;
    const headingEnd = text.indexOf("\n", index);
    const list = headingEnd < 0 ? "" : text.slice(headingEnd + 1);
    for (const line of list.matchAll(/[^\r\n]+/g)) {
      const value = line[0].trim();
      if (/^(?:published sources|unpublished sources|julkaistut lähteet|julkaisemattomat lähteet)\s*:?$/iu.test(value)) section++;
      const match = entryPattern.exec(value);
      if (match) {
        const authors = [...match[1].matchAll(/(?:^|[,;&]\s*)([\p{L}\p{M}][\p{L}\p{M} .’'-]*),\s*(?:\p{Lu}\.\s*)*\p{Lu}\.?(?=\s*[,;&]|$)/gu)]
          .map(author => author[1]);
        const key = authors.length ? fullAuthorKey(authors[0]) : fullAuthorKey(match[1]);
        entries.push({ key, authors, year: normalizedYear(match[2]), section, text: value,
          start: headingEnd + 1 + line.index, end: headingEnd + 1 + line.index + line[0].length });
      }
    }
  }
  const entriesByYear = new Map();
  for (const entry of entries) {
    if (!entriesByYear.has(entry.year)) entriesByYear.set(entry.year, new Map());
    const byAuthor = entriesByYear.get(entry.year);
    byAuthor.set(entry.key, entry);
  }
  const citedEntries = new Set();
  const uncertainYears = new Set();
  let matched = 0;

  for (const match of body.matchAll(/\([^()]{1,250}\)/g)) {
    for (const source of match[0].slice(1, -1).split(";")) {
      const inside = normalized(source);
      const year = citationYear.exec(inside);
      if (!year) continue;
      const author = inside.slice(0, year.index).trim();
      const tail = inside.slice(year.index + year[0].length).trim();
      if (author && !/^[\p{L}\p{N}][\p{L}\p{N}\p{M} .,’&'–…-]*$/u.test(author)) continue;
      const preceding = normalized(body.slice(Math.max(0, match.index - 140), match.index));
      if (!author && !/[\p{L}\p{M}.”"»’]$/u.test(preceding)) continue;
      if (tail && !/^[,.;]|^(?:pp?\.|\d)/i.test(tail)) continue;
      inText.push(match);
      const date = normalizedYear(year[0]);
      const byAuthor = entriesByYear.get(date);
      const candidate = authorKey(author);
      const narrative = preceding.match(/(?:[\p{Lu}][\p{L}\p{M}’'-]*)(?: +[\p{Lu}][\p{L}\p{M}’'-]*)*(?: et al\.)?$/u)?.[0];
      const prior = preceding.toLowerCase().replace(/\s+et al\.?$/u, "");
      const narrativeGroup = preceding.match(/([\p{Lu}][\p{L}\p{M}’'-]*(?:,\s*[\p{Lu}][\p{L}\p{M}’'-]*)*(?:\s+(?:and|ja|&)\s+[\p{Lu}][\p{L}\p{M}’'-]*)+)$/u)?.[1];
      const entry = candidate
        ? byAuthor?.get(fullAuthorKey(author)) ?? byAuthor?.get(candidate)
        : byAuthor?.get(authorKey(narrativeGroup ?? "")) ??
          [...(byAuthor?.values() ?? [])].find(item => prior === item.key || prior.endsWith(" " + item.key));
      citations.push((candidate || entry?.key || narrativeGroup || narrative || "") + " " + inside);
      if (entry) {
        const names = author || narrativeGroup || narrative || "";
        const matchesAll = entry.authors.every(name => new RegExp("(?<![\\p{L}\\p{M}])" + escapeRegExp(name) + "(?![\\p{L}\\p{M}])", "iu").test(names));
        if (!matchesAll && entry.authors.length === 2) {
          addWarning("Include both authors in the in-text citation.", match);
        }
        if (!matchesAll && entry.authors.length >= 3 && entry.authors.length <= 5 && !citedEntries.has(entry)) {
          addWarning("Include all surnames in the first citation of a source with three to five authors.", match);
        }
        citedEntries.add(entry);
        matched++;
      } else if (hasList && (candidate || narrative)) {
        addWarning("Possible missing reference-list entry for " + (author.replace(/,\s*$/u, "") || narrativeGroup || narrative) + " (" + date + ").", match);
      } else if (!author) {
        uncertainYears.add(date);
      }
      if (author.endsWith(",")) addWarning("Remove the comma between the author and the year.", match);
      if (entry?.authors.length > 1 && /\s+and\s+/u.test(author)) addWarning("Use & between authors inside parentheses in an English Laurea citation.", match);
      if (/^,?\s*pp?\.\s*\d/i.test(tail)) {
        addWarning("Use a comma and the page number without p. or pp.", match);
      } else if (/^\d/.test(tail)) {
        addWarning("Put a comma between the year and the page or locator.", match);
      } else if (/^,\s*\d+\s*[–—]\s*\d+/.test(tail)) {
        addWarning("Use a hyphen for a consecutive page range.", match);
      }
    }
  }

  for (const match of body.matchAll(quoteFollowedByCitation)) {
    if (!yearInside.test(match[2])) continue;
    const locator = /,\s*(?:\d|pp?\.\s*\d|s\.\s*\d|para\.\s*\d)|§/i.test(match[2]);
    if (!locator) addWarning("Check the locator for this direct quotation. Add the page number or an available section or paragraph locator.", match);
  }

  if (inText.length && !hasList) {
    warnings.unshift({ message: "Add or check the References section at the end of the draft." });
  }
  if (hasList) {
    if (!entries.length) warnings.push({ message: "No author–date entries could be recognised under the References heading. Check this section manually." });
    const collator = new Intl.Collator("en", { sensitivity: "base" });
    if (entries.some((entry, index) => index > 0 && entries[index - 1].section === entry.section && collator.compare(entries[index - 1].key, entry.key) > 0)) {
      warnings.push({ message: "Review the alphabetical order of the recognised reference entries." });
    }
    for (const entry of entries) {
      if (citedEntries.has(entry) || uncertainYears.has(entry.year)) continue;
      warnings.push({ message: "No matching in-text citation was recognised for this reference entry.", excerpt: entry.text.slice(0, 120), start: entry.start, end: entry.end });
    }
  }
  return { count: inText.length, matched, entryCount: entries.length, hasList, warnings: warnings.slice(0, 20), warningCount: warnings.length,
    citations, referenceText: normalized(text.slice(index)) };
}

function comparisonSentences(text, language) {
  const result = [];
  for (const [paragraph] of paragraphsOf(text.slice(0, referenceIndex(text)))) {
    for (const { segment } of sentencesOf(paragraph, language)) {
      const value = normalized(segment);
      if (value) result.push(value);
    }
  }
  return result;
}

const criticalWords = /(?<![\p{L}\p{M}])(?:not|never|neither|no|none|without|cannot|must|should|may|might|could|can|will|only|except|unless|because|despite|although|if|until|before|after|less|more|at least|at most|provided that|increase[ds]?|decrease[ds]?|all|some|most|likely|unlikely|possibly|probably|ei|eivät|eikä|emme|älä|ilman|vain|voi|voisi|saattaa|täytyy|pitää|ehkä|jos|ellei|jollei|koska|vaikka|ennen|jälkeen|ainakin|enintään|enemmän|vähemmän|kaikki|osa|todennäköisesti)(?![\p{L}\p{M}])|n['’]t(?![\p{L}\p{M}])/giu;
const quantities = /[-+−]?\d+(?:[.,]\d+)*(?:\s?[%€$])?/gu;
const valuesOf = (text, pattern) => [...text.toLowerCase().matchAll(pattern)].map(match => match[0].replace(/\s/g, "")).join("\n");

function compareVersions(text, revised, language, expected) {
  const originalSentences = comparisonSentences(text, language);
  const finalSentences = comparisonSentences(revised, language);
  const changes = [];
  let originalIndex = 0;
  let finalIndex = 0;
  while (originalIndex < originalSentences.length || finalIndex < finalSentences.length) {
    const before = originalSentences[originalIndex];
    const after = finalSentences[finalIndex];
    if (before === after) {
      originalIndex++;
      finalIndex++;
      continue;
    }
    let originalCount = Number(before !== undefined);
    let finalCount = Number(after !== undefined);
    // Match a nearby unchanged sentence to keep insertions and deletions aligned.
    let distance = 13;
    for (let left = 0; left < distance && originalIndex + left < originalSentences.length; left++) {
      for (let right = 0; left + right < distance && finalIndex + right < finalSentences.length; right++) {
        if (originalSentences[originalIndex + left] !== finalSentences[finalIndex + right]) continue;
        originalCount = left;
        finalCount = right;
        distance = left + right;
        break;
      }
    }
    const original = originalSentences.slice(originalIndex, originalIndex + originalCount).join(" ");
    const final = finalSentences.slice(finalIndex, finalIndex + finalCount).join(" ");
    const flags = [];
    if (!original || !final || originalCount !== finalCount) flags.push("Content added, removed, or split");
    if (valuesOf(original, quantities) !== valuesOf(final, quantities)) flags.push("Numbers, dates, or quantities changed");
    if (valuesOf(original, criticalWords) !== valuesOf(final, criticalWords)) flags.push("Check conditions, negation, and certainty");
    changes.push({ original, final, flags });
    originalIndex += originalCount;
    finalIndex += finalCount;
  }
  const originalReferences = checkReferences(text);
  const references = text === revised ? originalReferences : checkReferences(revised);
  const quotes = new RegExp(quoteSource.replaceAll("\\n", ""), "gu");
  const quotationsOf = draft => [...draft.slice(0, referenceIndex(draft)).matchAll(quotes)].map(match => normalized(match[0])).join("\n");
  return {
    exact: text === revised,
    onlySelected: expected !== undefined && expected === revised,
    changes,
    citationChange: originalReferences.citations.join("\n") !== references.citations.join("\n"),
    referenceChange: originalReferences.referenceText !== references.referenceText,
    quoteChange: quotationsOf(text) !== quotationsOf(revised),
    references
  };
}

function answer({ kind, text, language, edits, protectedTerms = "", revised, expected }) {
  if (kind === "check") return analyze(text, language, protectedTerms);
  if (kind === "rewrite") return findEdits(text, language, protectedTerms);
  if (kind === "references") return checkReferences(text);
  if (kind === "preview") return applyEdits(text, edits);
  if (kind === "compare") return compareVersions(text, revised, language, expected);
  throw new Error("Unknown request");
}

if (typeof self !== "undefined" && typeof self.postMessage === "function") {
  self.onmessage = ({ data }) => {
    try {
      self.postMessage({ id: data.id, value: answer(data) });
    } catch {
      self.postMessage({ id: data.id, error: true });
    }
  };
}
