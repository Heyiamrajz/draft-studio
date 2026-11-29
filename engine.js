"use strict";

const rules = {
  en: {
    "a large number of": "many",
    "a small number of": "a few",
    "at all times": "always",
    "at the present time": "now",
    "by means of": "using",
    "conduct an analysis of": "analyse",
    "conducted an analysis of": "analysed",
    "due to the fact that": "because",
    "during the course of": "during",
    "for a period of": "for",
    "for the purpose of": "for",
    "has the ability to": "can",
    "have the ability to": "can",
    "in a timely manner": "promptly",
    "in accordance with": "under",
    "in advance of": "before",
    "in close proximity to": "near",
    "in conjunction with": "together with",
    "in connection with": "about",
    "in excess of": "more than",
    "in lieu of": "instead of",
    "in order to": "to",
    "in spite of the fact that": "although",
    "in the absence of": "without",
    "in the event that": "if",
    "in the near future": "soon",
    "in the process of reviewing": "reviewing",
    "in the year": "in",
    "made a decision to": "decided to",
    "make a decision about": "decide on",
    "on a daily basis": "daily",
    "on a regular basis": "regularly",
    "on an annual basis": "annually",
    "on account of": "because of",
    "prior to": "before",
    "provided that": "if",
    "subsequent to": "after",
    "take into consideration": "consider",
    "the majority of": "most",
    "the question of whether": "whether",
    "until such time as": "until",
    "whether or not": "whether",
    "with regard to": "about",
    "with the exception of": "except for",
    "without further delay": "right away",
    "utilize": "use",
    "utilized": "used",
    "utilizing": "using"
  },
  fi: {
    "haluan tuoda esille, että": "haluan mainita, että",
    "johtuen siitä, että": "koska",
    "käydään läpi yksityiskohtaisesti": "käsitellään tarkasti",
    "lopputuloksena syntyi": "tuloksena syntyi",
    "niissä tapauksissa, joissa": "silloin, kun",
    "nykyisellä hetkellä": "nyt",
    "on mahdollista, että": "voi olla, että",
    "on syytä huomioida, että": "on hyvä huomata, että",
    "on tärkeää painottaa, että": "on tärkeää korostaa, että",
    "suorittaa analyysi": "tehdä analyysi",
    "tarkoituksenamme on": "tavoitteemme on",
    "teimme päätöksen": "päätimme",
    "toteutettiin kysely": "tehtiin kysely",
    "tulevaisuudessa myöhemmin": "myöhemmin",
    "tässä kyseisessä": "tässä",
    "tämän kyseisen": "tämän",
    "viikoittaisella tasolla": "viikoittain",
    "vuosittaisella tasolla": "vuosittain",
    "yhteistyössä yhdessä": "yhteistyössä",
    "implementoida": "ottaa käyttöön"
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

function protectedSpans(text) {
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
  addSpans(new RegExp(quoteSource, "gu"));
  addSpans(/(?<![\p{L}\p{N}])'[^'\n]+'(?![\p{L}\p{N}])/gu);
  addSpans(/\([^()\n]+\)/g, candidate => yearInside.test(candidate));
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

function findEdits(text, language) {
  const phrase = phrasePatterns[language];
  const edits = [];
  for (const match of text.matchAll(phrase)) {
    const before = match[0];
    const key = before.toLocaleLowerCase(language).replace(/[ \t]+/g, " ");
    edits.push({
      start: match.index, end: match.index + before.length, before,
      after: matchCase(before, rules[language][key], language), key
    });
  }
  if (!edits.length) return { edits, groups: [] };
  const spans = protectedSpans(text);
  let spanIndex = 0;
  const safeEdits = edits.filter(edit => {
    while (spanIndex < spans.length && spans[spanIndex][1] <= edit.start) spanIndex++;
    return spanIndex === spans.length || spans[spanIndex][0] >= edit.end;
  });
  const groups = new Map();
  for (const edit of safeEdits) {
    if (!groups.has(edit.key)) groups.set(edit.key, { key: edit.key, before: edit.key, after: rules[language][edit.key], count: 0 });
    groups.get(edit.key).count++;
  }
  return { edits: safeEdits, groups: [...groups.values()] };
}

function applyEdits(text, edits, enabledKeys) {
  const enabled = new Set(enabledKeys);
  const fragments = [];
  let cursor = 0;
  for (const edit of edits) {
    if (!enabled.has(edit.key)) continue;
    fragments.push(text.slice(cursor, edit.start), edit.after);
    cursor = edit.end;
  }
  fragments.push(text.slice(cursor));
  return fragments.join("");
}

function analyze(text, language) {
  let words = 0;
  let sentences = 0;
  let paragraphs = 0;
  let longCount = 0;
  const examples = [];
  const frequencies = new Map();
  const listStart = referenceIndex(text);
  const body = text.slice(0, listStart);
  for (const paragraph of body.matchAll(/[^\r\n]+(?:\r?\n(?![ \t]*\r?\n)[^\r\n]+)*/g)) {
    const raw = paragraph[0];
    if (!/\S/.test(raw)) continue;
    paragraphs++;
    const segments = raw.length < 8192 && sentenceSegmenters[language]
      ? sentenceSegmenters[language].segment(raw)
      : [...raw.matchAll(/[^.!?…]+(?:[.!?…]+["”’]*)?/g)].map(match => ({ segment: match[0], index: match.index }));
    for (const { segment, index } of segments) {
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
  return { words, sentences, paragraphs, longCount, examples, repeated, excludedReferences: listStart < text.length };
}

function checkReferences(text) {
  const index = referenceIndex(text);
  const body = text.slice(0, index);
  const hasList = index < text.length;
  const inText = [];
  const warnings = [];
  const addWarning = (message, match, excerpt = match[0]) => {
    warnings.push({ message, start: match.index, end: match.index + match[0].length, excerpt: excerpt.trim().slice(0, 120) });
  };

  for (const match of body.matchAll(/\([^()\n]{1,250}\)/g)) {
    const inside = match[0].slice(1, -1);
    const year = new RegExp("(?<![\\p{N}/])" + yearSource + "(?=[,.;\\s)]|$)", "iu").exec(inside);
    if (!year) continue;
    const author = inside.slice(0, year.index).trim();
    const tail = inside.slice(year.index + year[0].length).trim();
    if (author && !/^[\p{L}\p{N}][\p{L}\p{N}\p{M} .,’&'–…-]*$/u.test(author)) continue;
    if (!author && !/[\p{L}\p{M}.]$/u.test(body.slice(Math.max(0, match.index - 40), match.index).trimEnd())) continue;
    if (tail && !/^[,.;]|^(?:pp?\.|\d)/i.test(tail)) continue;
    inText.push(match);
    if (author.endsWith(",")) addWarning("Remove the comma between the author and the year.", match);
    if (/^,?\s*pp?\.\s*\d/i.test(tail)) {
      addWarning("Use a comma and the page number without p. or pp.", match);
    } else if (/^\d/.test(tail)) {
      addWarning("Put a comma between the year and the page or locator.", match);
    } else if (/^,\s*\d+\s*[–—]\s*\d+/.test(tail)) {
      addWarning("Use a hyphen for a consecutive page range.", match);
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
    const lines = text.slice(index).split(/\r?\n/);
    const entries = [];
    const entryPattern = new RegExp("^([\\p{L}\\p{N}][^.!?]*?)(?:\\..*?)?\\. +(" + yearSource + ")(?:\\. |\\s*$)", "iu");
    for (const line of lines.slice(1)) {
      const found = entryPattern.exec(line.trim());
      if (found) entries.push(found[1].split(",")[0].trim());
    }
    const collator = new Intl.Collator("en", { sensitivity: "base" });
    if (entries.some((entry, index) => index > 0 && collator.compare(entries[index - 1], entry) > 0)) {
      warnings.push({ message: "Review the alphabetical order of the recognised reference entries." });
    }
  }
  return { count: inText.length, hasList, warnings: warnings.slice(0, 20), warningCount: warnings.length };
}

function answer({ kind, text, language, edits, keys }) {
  if (kind === "check") return analyze(text, language);
  if (kind === "rewrite") return findEdits(text, language);
  if (kind === "references") return checkReferences(text);
  if (kind === "preview") return applyEdits(text, edits, keys);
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
