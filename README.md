# Draft Studio

Draft Studio is a browser-based writing checker, plain-language editor, and Laurea referencing helper for students.

- **Check text** counts words, sentences, and paragraphs. It highlights long sentences and frequently repeated terms. These measurements describe writing style.
- **Humanize** offers optional, rule-based wording edits in English and Finnish. Compare each edit in context and select it individually. Protect exact words or phrases with a case-insensitive list. The editor skips recognised quotations, citations, links, and reference sections.
- **References** flags common Laurea author–date formatting issues and formats books, web pages, and journal articles with a DOI from details you enter. Verify source details, which passages need attribution, and whether each citation has a matching reference entry.

Use **Open file** to extract text from a searchable PDF, a Word document (.docx or .doc), or a plain-text file. Review the extracted order for files with columns or tables. Scanned PDF pages need OCR before import. The source file is never modified. Revised drafts can be saved as plain text.

The page runs without an account, API, analytics, or server-side file or text processing. Drafts are not stored by the application. There is no application word cap. Very large documents are limited by the browser and device.

## Run locally

With Node.js 24, run `npm ci --ignore-scripts` and `npm run build` from the repository root. Serve the output with `python3 -m http.server 8000 --directory dist` and open `http://localhost:8000`.

## Publish

Select **GitHub Actions** as the Pages source. The Pages workflow builds the static assets from `main` and publishes the `dist` directory. Document parsers are served from the same site and loaded only when needed.

## References and inspiration

The referencing helper follows the common examples in Sebastian King's *Guidelines for Referencing*, Laurea University of Applied Sciences, 7 May 2026, sections 3 and 4. The supplied PDF is not included.

The browser-first design draws on [Harper](https://github.com/Automattic/harper). The Finnish rules take inspiration from [suomi-finnish-skill](https://github.com/akunikkola/suomi-finnish-skill). The wording engine is implemented in this repository.

File extraction uses [PDF.js](https://github.com/mozilla/pdf.js), [Mammoth](https://github.com/mwilliamson/mammoth.js), and [@file-viewer/doc](https://github.com/flyfish-dev/docjs).
