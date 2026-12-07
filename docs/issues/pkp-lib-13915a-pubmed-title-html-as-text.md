# A journal's PubMed file shows a title's "&" and italics as visible codes: the title is escaped twice

- **Severity** medium
- **Effort** small
- **Kind** regression
- **Affects**
  - main: OJS
  - 3.5: OJS
  - 3.4: OJS (code)
  - 3.3: none (code; plain-text "Title" box)
- **Introduced** `pkp/ojs#3731` for `pkp/pkp-lib#2564` · [f84e8ddd69](https://github.com/pkp/ojs/commit/f84e8ddd69bfd8fd70f3e2eeed57e2f4f7075ef6) · 2023-02-07 · Touhidur Rahman (touhidurabir)
- **Upstream** `pkp/pkp-lib#13915` (open), this report's origin, which names this fault among other exports to check; no pull request names it. `pkp/pkp-lib#13807` (closed): the same double escaping in the Crossref export, fixed there only; its report listed this PubMed export as having it too
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13915a`
- **Checked** 2026-12-07, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

A journal manager or editor who exports an article with the "PubMed
XML Export Plugin" gets a file whose title is escaped twice whenever
the "Title" box holds an "&", a "<", or bold, italic, superscript or
subscript text, such as an italic species name. For "Signalling Theory
& *Dividends*" the file holds
`Signalling Theory &amp;amp; &lt;i&gt;Dividends&lt;/i&gt;`,
so the title text it carries is
`Signalling Theory &amp; <i>Dividends</i>`. PubMed's format accepts
italics, bold, underline, superscript and subscript in a title, so the
file should carry them as formatting.

Nothing warns: the export plugin checks the file against PubMed's
format, the check passes, and the file downloads as usual. There is no
way round on screen that keeps the title.

## Impact

- **Lost:** a correct article title in the file a journal sends to
  PubMed, which PubMed's citation record is built from. A file already
  sent stays wrong until the journal sends a corrected one.
- **Who:** journals that send their articles to PubMed, for each
  article whose title holds an "&", a "<" or formatting.
- **Way round:** the manager can correct each downloaded file by hand
  before uploading it, or retype the title without "&" and formatting,
  which also changes it on the journal's own pages.

Medium: the title in the PubMed file is wrong, silently, while the
journal's own pages and data stay right. A
person uploads each file, so one who opens it can catch the codes, but
nothing points them there. It would be high if the plugin sent the file
to PubMed itself, as the DOI plugins send theirs.

## Steps to reproduce

Preconditions:

- PKP's default test dataset, OJS `main`.
- The server reaches NLM's website: the export plugin checks every
  file against PubMed's format, which it fetches from there at each
  export.

1. Sign in as `dbarnes`.
2. Open submission 1, "The Signalling Theory Dividends". The workflow
   opens on its unpublished version. Open Publication › "Title &
   Abstract".
3. In "Title", replace the text with `Signalling Theory & Dividends`,
   select "Dividends" and press Ctrl+I to put it in italics. Press
   "Save".
4. Press "Publish". In "Review Publishing Details" press "Confirm", then
   "Publish" in "Schedule For Publication" (the version is in the
   published issue "Vol. 1 No. 2 (2014)"). [3.5: "Review Publishing
   Details" does not appear; "Schedule For Publication" opens at once.]
5. Open Tools › "Import/Export" › "PubMed XML Export Plugin"
   (`/index.php/publicknowledge/en/management/importexport/plugin/PubMedExportPlugin`)
   and its "Export Articles" tab.
6. Tick "The Signalling Theory & Dividends: A Review Of The Literature
   And Empirical Evidence" and press "Export Articles".
7. Open the downloaded file (`pubmed-<date>-<time>-articles-1.xml`) and
   find `<ArticleTitle>`.

**Expected**: the title with one "&" and the italics as PubMed's own
element, the prefix "The" in front:

```xml
<ArticleTitle>The Signalling Theory &amp; <i>Dividends</i></ArticleTitle>
```

**Observed**: step 3 stores `Signalling Theory &amp; <i>Dividends</i>`.
The downloaded file holds:

```xml
<ArticleTitle>The Signalling Theory &amp;amp; &lt;i&gt;Dividends&lt;/i&gt;</ArticleTitle>
```

## Cause

`ArticlePubMedXmlFilter::process()` (ojs
`plugins/importexport/pubmed/filter/ArticlePubMedXmlFilter.php`, lines
91 and 93) writes the title with
`$doc->createTextNode($publication->getLocalizedTitle($publicationLocale, 'html'))`.
`getLocalizedTitle(…, 'html')` returns the title as stored, which is
HTML: the "Title" box is a rich-text field, so it stores "&" as `&amp;`
and an italic word as `<i>…</i>`. It also runs `htmlspecialchars()` on
the plain-text prefix ("The"), so the joined string is all HTML.
`createTextNode()` takes plain text and escapes it again, so every
entity and tag ends up as literal text in `<ArticleTitle>` (or
`<VernacularTitle>`, for an article whose language is not English).

The line came with `pkp/pkp-lib#2564`, which made titles HTML in 3.4.
Before it the filter called `getLocalizedTitle($locale)`, plain text,
and the file was right apart from formatting. The change switched the
call to `'html'` to keep the formatting in the file, but left the
`createTextNode()` that writes it, so the markup is escaped instead of
written as elements. PubMed's DTD (2.8, `PubMed.dtd` line 142) allows
`b`, `i`, `u`, `sup`, `sub` and `inf` in `ArticleTitle` and
`VernacularTitle`.

Reach:

- "Export Articles" and "Export Issues" on the tool's page and the
  command-line export (`tools/importExport.php PubMedExportPlugin`) all
  run this filter (code; "Export Articles" walked).
- The abstract and plain language summary go through
  `PKPString::html2text()`, which decodes entities once: right, with
  formatting dropped (code).
- No other export in ojs or lib/pkp passes an `'html'` title to
  `createTextNode()`; the Crossref plugin now writes face markup through
  `CrossrefFilterBuilder::appendFaceMarkup()` (`pkp/pkp-lib#13807`)
  (code: a search of ojs and lib/pkp for every title read with
  `'html'`).
- Nothing wrong is stored; only the files made from it, so no data
  needs repair. A journal resends what it already sent.

## Proposed fix

A proposal: write the title's HTML into the file as PubMed markup, the
way the Crossref plugin writes Crossref face markup since
`pkp/pkp-lib#13807`. In `ArticlePubMedXmlFilter`, add
`appendTitleMarkup()` and the recursive `copyTitleMarkup()` it calls.
They filter the title with
`PKPString::stripUnsafeHtml()` (what the journal's own pages show),
parse it once with `loadHTML()`, and copy it into the
`ArticleTitle` or `VernacularTitle` node: text nodes as text, `b`,
`strong`, `i`, `em`, `u`, `sup` and `sub` as PubMed's `b`, `i`, `u`,
`sup` and `sub`, `br` as a space, any other tag dropped with its text
kept. Both title lines call it:

```diff
-                $articleNode->appendChild($doc->createElement('ArticleTitle'))->appendChild($doc->createTextNode($publication->getLocalizedTitle($publicationLocale, 'html')));
+                $this->appendTitleMarkup($doc, $articleNode->appendChild($doc->createElement('ArticleTitle')), $publication->getLocalizedTitle($publicationLocale, 'html'));
```

The whole change, with a unit test, is
[fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/pubmed-title-html-as-text/fix.diff).
The rule belongs to the PubMed plugin, which owns its format, and
plugins cannot call each other's code, so the methods sit beside their
two callers. It keeps what `pkp/pkp-lib#2564` wanted, the title's
formatting in the file, and entities come out escaped once because the
parsed text is written by `createTextNode()`.

Tried on `main`: with the fix in, step 7's file holds
`<ArticleTitle>The Signalling Theory &amp; <i>Dividends</i></ArticleTitle>`
and passes the export plugin's check against PubMed's DTD. The file of
the dataset's two published articles, 1 and 17, as loaded (a prefix,
plain titles), was byte for byte the same with the fix in and out. The
dataset has no published title with a bare "&"; that case is in the
unit test.

**Alternatives**:

- Send the plain title (`getLocalizedTitle(…, 'text')`, as before
  3.4): one word, but it drops the italics PubMed accepts, which
  `pkp/pkp-lib#2564` meant to keep.
- Wait for the shared helper `pkp/pkp-lib#13915` proposes. This fix is
  a third copy of the HTML-to-markup walk, after jatsTemplate's
  `JatsHelper` and Crossref's `CrossrefFilterBuilder`, and the helper
  would replace all three. But it is a design across many exports that
  has not started, and the PubMed file is wrong today: the fix should
  go first, and the helper would swap in for its one call.

**What goes with it**:

- A stored title with a bare "<" followed by a letter (possible in
  titles saved before 3.4, which were plain text) loses that text in
  the file, as it already does on the journal's pages, because
  `stripUnsafeHtml()` reads it as a tag. Today's code writes it right.
  Crossref's `appendFaceMarkup()` makes the same trade (shown by
  running the conversion from the command line, not by an export).
- The unit test in the diff was not run, because it reads the
  install's `config.inc.php` through `stripUnsafeHtml()` (as the
  Crossref plugin's `TitleFaceMarkupTest` does) and the test checkout
  has none.
- Backport: the diff's filter change applies to `stable-3_5_0` as it
  stands (the same lines and imports; the test file there differs, so
  the test goes in by hand); `stable-3_4_0` needs the same change on
  lines 83 and 85 and a `use DOMDocument; use DOMElement;`.

Small: two methods in one plugin file, following the Crossref plugin's
pattern, and a unit test; tried on screen.

## Evidence

- Kept script:
  [shared/playwright/checks/issues/pubmed-title-html-as-text/walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/pubmed-title-html-as-text/walk.js)
  with its `lib.js`; its header gives the commands (main, 3.5, the
  `neighbour` mode). It runs on an install loaded from PKP's default
  dataset (pkp/datasets
  [e4e9f49d](https://github.com/pkp/datasets/commit/e4e9f49d5c45389c7beeb7a72551a99ef4ce76d2),
  2026-12-07), PHP 8.3 (libxml 2.15), PostgreSQL. The test installs
  point `[proxy]` at a dead port, which makes every PubMed export fail
  its DTD check (the U63 OJS4 report); the script empties
  `http_proxy` and `https_proxy` in the install's config, as the
  Preconditions' "the server reaches NLM's website" says.
- main (ojs baf7bfcec1, lib/pkp 33a47e07db): steps 1–7 walked; Observed
  as above, no server error.
- 3.5 (ojs 2a8ff45160, lib/pkp c9944f479a): steps 1–7 walked; the
  only difference is the one step 4's [3.5] note gives; the same stored title and the
  same `<ArticleTitle>` line. Code: `ArticlePubMedXmlFilter.php` lines
  91 and 93 and `PKPPublication::getLocalizedTitle()` as on main.
- 3.4 (code; ojs `upstream/stable-3_4_0` 792fe5d38b, lib/pkp
  `origin/stable-3_4_0` c0bff44f51): f84e8ddd69 is on the branch;
  `ArticlePubMedXmlFilter.php` lines 83 and 85 pass
  `getLocalizedTitle($locale, 'html')` to `createTextNode()`;
  `getLocalizedTitle()` returns the stored HTML for `'html'`; the
  "Title" box is a `FieldRichText` (`PKPTitleAbstractForm`).
- 3.3 (code; ojs `upstream/stable-3_3_0` 51f4b53f37, lib/pkp
  `origin/stable-3_3_0` 1b0700cb7f): `ArticlePubMedXmlFilter.inc.php`
  line 85 passes `getLocalizedTitle($locale)`, which has no format and
  returns the title as stored; the "Title" box is a `FieldText`, so the
  title is plain text and escaped once.
- Introduced: `git blame` on line 91 gives eb8c7889d2 (2025,
  `pkp/pkp-lib#10683`), which renamed `$locale` to
  `$publicationLocale`; `git log -L` goes back to f84e8ddd69
  ("pkp/pkp-lib#2564 Applied HTML tag for PubMed Plugin"), which
  changed `getLocalizedTitle($locale)` to
  `getLocalizedTitle($locale, 'html')`. The GitHub API names
  `pkp/ojs#3731` ("Minimal HTML editor for submission title", merged
  2023-02-16) as its pull request.
- The fix, tried 2026-12-07 on the main tip above:
  `node bin/try-fix.js apply shared/playwright/checks/issues/pubmed-title-html-as-text/fix.diff ojs`,
  a reset, walk.js (Expected shown), `node bin/try-fix.js revert …/fix.diff ojs`.
  The neighbour (walk.js `neighbour`, the file of submissions 1 and
  17) was run with the fix in and again after the revert, on the same
  untouched data, and the two files compared equal with `cmp`.
- The unit test in the diff was not run: `PKPTestCase` reads the
  checkout's `config.inc.php`, which the test checkout lacks (the five
  existing tests of the file passed with the fix in). The conversion
  was checked from the command line with HTMLPurifier and the default
  `allowed_html`: `Hansen &amp; Pinto` and `Hansen & Pinto` both give
  `Hansen &amp; Pinto`; `<strong>`, `<sub>` and a `<span>` map as the
  test expects; `x<y and a < b & c > d` gives `x d`.
- PubMed's DTD was read from
  `https://dtd.nlm.nih.gov/ncbi/pubmed/in/PubMed.dtd` on 2026-12-07
  (lines 85, 142, 143).
- Unverified: how PubMed shows a title that arrives with these codes,
  and whether NLM's own checks refuse it.
- Seen on the way: exporting an article that is not yet published
  (submission 9, in Production) fails with a server error (500,
  "Validation errors: Element Journal content does not follow the DTD",
  no `PubDate`), as `pkp/pkp-lib#10251` reports; this report's steps
  publish the version first.
- Upstream searched 2026-12-07 on pkp/pkp-lib, pkp/ojs and
  pkp/ui-library ("pubmed title", "pubmed html", "pubmed italic",
  "pubmed amp", `ArticlePubMedXmlFilter`); `pkp/pkp-lib#8791` (closed)
  is about the DTD check, not the title.
