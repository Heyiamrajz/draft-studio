# Draft Studio

Draft Studio is a browser-based writing checker, plain-language editor, and Laurea referencing helper for students.

- **Check text** counts words, sentences, and paragraphs. It highlights long sentences and frequently repeated terms. These measurements describe writing style.
- **Humanize** offers optional, rule-based wording edits in English and Finnish. Select the changes you want and inspect the revised text before copying or downloading it. The editor skips recognised quotations, citations, links, and reference sections.
- **References** flags common Laurea author–date formatting issues and formats books, web pages, and journal articles with a DOI from details you enter. Verify source details, which passages need attribution, and whether each citation has a matching reference entry.

The page runs without an account, API, analytics, or server-side text processing. Drafts are not stored by the application. There is no application word cap. Very large texts are limited by the browser and device.

## Run locally

Run `python3 -m http.server 8000` from the repository root and open `http://localhost:8000`. The language tools use a Web Worker.

## Publish

In the repository’s **Settings → Pages**, select **Deploy from a branch**, **main**, and **/(root)**.

## References and inspiration

The referencing helper follows the common examples in Sebastian King's *Guidelines for Referencing*, Laurea University of Applied Sciences, 7 May 2026, sections 3 and 4. The supplied PDF is not included.

The browser-first design draws on [Harper](https://github.com/Automattic/harper). The Finnish rules take inspiration from [suomi-finnish-skill](https://github.com/akunikkola/suomi-finnish-skill). The wording engine is implemented in this repository.
