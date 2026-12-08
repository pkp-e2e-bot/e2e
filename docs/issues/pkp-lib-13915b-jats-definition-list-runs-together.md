# An abstract's pasted definition list reaches the generated JATS XML as one paragraph, with the lists beside it

- **Severity** low
- **Effort** small
- **Kind** regression
- **Affects**
  - main: OJS
  - 3.5: none (no abstract in the generated XML)
  - 3.4: none (code; no abstract in the generated XML)
  - 3.3: none (code; no JATS template plugin)
- **Introduced** `pkp/jatsTemplate#116` for `pkp/pkp-lib#12356` · [bf9aebd](https://github.com/pkp/jatsTemplate/commit/bf9aebd83bd167ec3206c199b4a6f2a3bd9029d3) · 2026-09-10 · Kaitlin Newson (kaitlinnewson)
- **Upstream** `pkp/pkp-lib#13915` (open), this report's origin, which names this fault among other exports to check; no pull request names it
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13915b`
- **Checked** 2026-12-08, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

An editor who pastes a definition list (terms, each with its
definition below it) into an article's "Abstract" sees each term and
each definition on a line of its own in the box. The JATS XML that
OJS generates from the metadata puts the whole definition list into
one paragraph instead, together with a bulleted or numbered list right
before or after it; an ordinary paragraph after it stays apart. The
text is all there, but a reader of the XML sees "Agrobacterium A soil
bacterium that carries genes into plant cells. Biolistics Gold
particles …" as one run of text.

Nothing warns. Readers and indexes get the generated XML only where
the journal publishes it: when an editor ticks "Make available with
publication" on the version's "JATS XML" page, or when the journal
turns on the OAI-PMH JATS format and the article has no JATS file of
its own. Both are off by default. The code converts the "Plain
Language Summary", a contributor's "Bio Statement" and "Competing
Interests", the "Data Availability Statement" and a version's "Summary
of Changes" the same way; only "Abstract" was tried on screen.

## Impact

- **Lost:** in the generated JATS XML, the paragraph boundaries
  between a definition list's terms and definitions, and between the
  definition list and a bulleted or numbered list right before or
  after it.
- **Who:** editors and authors whose abstract holds a definition list,
  which a paste from a web page brings in ("Abstract" has no button for
  one), and by the code the other boxes the Summary names.
- **Way round:** retype the definition list as paragraphs or as a
  bulleted list, which the XML keeps; or upload a JATS file made
  outside OJS on the "JATS XML" page.

Low: only the structure is flattened, for an input the box offers no
button for, in an XML that reaches readers only by the journal's
choice. It would be medium if the generated XML went out by
default, as an archive or index deposit.

## Steps to reproduce

Preconditions:

- PKP's default test dataset, OJS `main` (journal `publicknowledge`).
- A web page holding a definition list, for example a file
  `glossary.html` opened in the browser:

```html
<p>Forest trees were transformed by two methods.</p>
<dl>
<dt>Agrobacterium</dt><dd>A soil bacterium that carries genes into plant cells.</dd>
<dt>Biolistics</dt><dd>Gold particles coated with DNA, shot into the cells.</dd>
</dl>
<ul><li>Poplar</li><li>Pine</li></ul>
```

1. In the browser tab showing `glossary.html`, select all (Ctrl+A) and
   copy (Ctrl+C).
2. Sign in as `dbarnes`.
3. Open submission 5, "Genetic transformation of forest trees" (in
   Production).
4. In the side menu, under "Publication", choose "Title & Abstract".
5. Click into "Abstract", select all (Ctrl+A) and paste (Ctrl+V). The
   box shows the paragraph, then each term and each definition on a
   line of its own, then the two bullets. Press "Save".
6. In the side menu choose "JATS XML".

**Expected**: under "This JATS file is generated automatically by the
submission metadata", the `<abstract>` keeps the boundaries the box
shows: each term and each definition a paragraph of its own, and the
bulleted list apart from them:

```xml
<abstract>
  <p>Forest trees were transformed by two methods.</p>
  <p>Agrobacterium</p>
  <p>A soil bacterium that carries genes into plant cells.</p>
  <p>Biolistics</p>
  <p>Gold particles coated with DNA, shot into the cells.</p>
  <p><list list-type="bullet"><list-item><p>Poplar</p></list-item><list-item><p>Pine</p></list-item></list></p>
</abstract>
```

**Observed**: step 5 saves the abstract with its `<dl>`, `<dt>` and
`<dd>` elements. The `<abstract>` on the "JATS XML" page holds the
four parts of the definition list in one paragraph, separated only by
line breaks in the source, and the bulleted list inside the same
paragraph:

```xml
<abstract>
        <p>Forest trees were transformed by two methods.</p>
        <p>Agrobacterium
A soil bacterium that carries genes into plant cells.
Biolistics
Gold particles coated with DNA, shot into the cells.

<list list-type="bullet"><list-item><p>Poplar</p></list-item><list-item><p>Pine</p></list-item></list></p>
      </abstract>
```

A numbered list pasted after an ordinary paragraph comes out as a
list in a paragraph of its own, and a line break as the start of a new
paragraph.

## Cause

`JatsHelper::htmlToJatsContent()` (ojs
`plugins/generic/jatsTemplate/classes/JatsHelper.php`, lines 90–94)
first filters the stored HTML with `PKPString::stripUnsafeHtml()`, which
keeps what the `[security] allowed_html` setting allows, and then
runs `strip_tags()` with a fixed list: the inline tags, `<br>`, `<p>`,
`<li>`, and in block content `<ol>` and `<ul>`. Every other block
element the first filter keeps loses its tags and with them its
boundary. The default `allowed_html` keeps `dl`, `dt` and `dd`, so a
definition list's text is left as loose text outside any paragraph.
`normalizeParagraphs()` then gathers loose text into one paragraph,
and puts a list next to it into that same paragraph, until the next
`<p>` or `<br>` (code, converted from the command line).

The abstract and plain language summary came to this code with the
change Introduced names, which gave every field one conversion in
place of the XSL transform `xsl/htmlAbstractToJats.xsl` (ec8171e,
`pkp/pkp-lib#11200`). That transform gave every run of text outside a
`<p>` a paragraph of its own, so the same abstract came out as
separate paragraphs for each term and definition. It existed only on
`main` and was never released: the regression is in unreleased code.
The review of `pkp/jatsTemplate#116` (bozana, item 5) suggested
converting `<dl>`, `<dt>` and `<dd>` to JATS `<def-list>` later, and
the reply asked whether TinyMCE lets them in; step 5 shows a paste
does.

Reach:

- Every field converted with paragraphs allowed: "Abstract" (walked);
  "Plain Language Summary", a contributor's "Bio Statement" and
  "Competing Interests", "Data Availability Statement", a version's
  "Summary of Changes (Amendment Notice)" (`summaryOfChanges`) and the
  open peer review texts (`PeerReview`) (code).
- Fields converted as inline text (funding statement, titles): the
  definition list's parts run into the text around them the same way,
  keeping the editor's line breaks (code: `htmlToJatsContent(…, false)`
  on the editor's HTML gives "Intro. T", a line break, "D After."). The
  title boxes accept only bold, italic, underline, superscript and
  subscript, so no screen puts a definition list there.
- HTML stored without line breaks between elements (by an import or
  through the REST API, not by the editor, which writes one after each
  block) loses even those, in either mode: the words of the term and
  its definition are joined, "AgrobacteriumA soil bacterium" (code,
  converted from the command line).
- A journal that adds other block elements to `allowed_html` (`div`,
  `h2`, `blockquote`, a table) meets the same for them; with the
  default setting the site's own filter drops their tags as well, so
  the article page runs them together too (code).
- Readers get the generated XML by the two routes the Summary names
  (`PKPJatsController::publicDownload()`,
  `OAIMetadataFormat_JATS::findJats()`; code). Nothing wrong is
  stored, so no data needs repair.

## Proposed fix

A proposal, for the plugin's own repository, pkp/jatsTemplate
(bundled with OJS as the submodule `plugins/generic/jatsTemplate`): in
`classes/JatsHelper.php`, `htmlToJatsContent()`, before the
`strip_tags()`, turn every block element other than a paragraph or a
list into a paragraph, so that its text keeps its boundary. The rest
of the conversion already handles a paragraph in both modes: in block
content it becomes a `<p>` (a nested one is flattened by
`normalizeParagraphs()`), and in inline content it becomes a space.

```diff
+    protected const OTHER_BLOCK_ELEMENTS = 'address|blockquote|caption|center|dd|div|dl|dt|h[1-6]|pre|table|tbody|td|tfoot|th|thead|tr';
 …
         $html = PKPString::stripUnsafeHtml($html);
+        $html = preg_replace('/<(\/?)(?:' . self::OTHER_BLOCK_ELEMENTS . ')\b[^>]*>/i', '<$1p>', $html);
```

The whole change, with a unit test in
`tests/functional/JatsHelperTest.php`, is
[fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/jats-definition-list-runs-together/fix.diff).
Its paths start at the OJS root (`a/plugins/generic/jatsTemplate/…`);
in a pkp/jatsTemplate clone apply it with `git apply -p4 fix.diff`.
The list holds the HTML 4.01 block elements and table parts (the
site's filter reads HTML 4.01), so the elements a journal is likely to
add to `allowed_html` (`div`, headings, `blockquote`, tables) are
covered too.
The rule lives in the one converter every jatsTemplate field calls,
and it is the rule `pkp/pkp-lib#13915` proposes for all exports: where
paragraphs are allowed, each remaining block element is a paragraph;
where they are not, it becomes a space. It works on the filtered HTML
as the method's other tag rewrites do, after `stripUnsafeHtml()` has
escaped every "<" that is not a tag.

Tried on `main`: with the fix in, step 6 shows the Expected abstract,
each term and definition a paragraph and the list in a paragraph of
its own. The generated XML of submission 1 as the dataset holds it,
and of submission 9 after a paste of paragraphs, a line break, bold,
italic, an "&", a numbered list and a link, was byte for byte the same
with the fix in and out.

**Alternatives**:

- Convert `<dl>` to JATS `<def-list>`, `<def-item>`, `<term>` and
  `<def>`, the review's suggestion: it keeps
  the pairing of term and definition, but needs a `def-list` case in
  `normalizeParagraphs()` beside the `list` one and a separator form
  for inline fields, and still leaves `div` and headings to this rule.
  It can follow on top of this fix.
- The shared converter `pkp/pkp-lib#13915` proposes would replace
  `JatsHelper`; it is a design across many exports that has not
  started, and this fix is the rule it would carry.

**What goes with it**:

- The fallback in `htmlToJatsElement()` for markup that still fails
  to parse runs all text together with `strip_tags()`; it is left as
  it is.
- `<hr>` has no text and is left out of the list.
- The unit test in the diff was not run on the test install (it reads
  `config.inc.php` through `stripUnsafeHtml()`); its two assertions
  were checked from the command line with the patched class.
- Backport: none needed (Affects).

Small: one constant and one line in one method, following the
method's own tag rewrites, and a unit test; tried on screen.

## Evidence

- Kept script:
  [shared/playwright/checks/issues/jats-definition-list-runs-together/walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/jats-definition-list-runs-together/walk.js)
  with its `lib.js` and the pasted pages `lr6ir-glossary.html` (the
  Steps' `glossary.html`) and `lr6ir-neighbour.html`; its header gives
  the commands (main, 3.5, the `WALK=nb` neighbour). It runs on an
  install loaded from PKP's default dataset (pkp/datasets
  [e4e9f49d](https://github.com/pkp/datasets/commit/e4e9f49d5c45389c7beeb7a72551a99ef4ce76d2),
  2026-12-07), PHP 8.3, PostgreSQL. Step 1 opens the page in a second
  tab and copies it with Ctrl+A, Ctrl+C; step 5 pastes it with Ctrl+V
  (the browser's clipboard, no synthetic event).
- main (ojs baf7bfcec1, lib/pkp 33a47e07db, jatsTemplate d6ff313):
  steps 1–6 walked; Observed as above, no server error or script
  error. The save stored the editor's HTML with a line break after
  each block element.
- 3.5 (ojs 2a8ff45160, lib/pkp c9944f479a, jatsTemplate fc51429):
  steps 1–6 walked; the abstract saved the same, and the generated XML
  has no `<abstract>`. Code: `ArticleFront` there calls `JatsHelper`
  only for titles and subtitles, whose boxes keep only `b`, `i`, `u`,
  `sup`, `sub` (`FieldRichText`); 3.5's `JatsHelper::htmlToJatsElement()`
  has the same fixed-list `strip_tags()` (line 45), latent there.
- 3.4 (code; ojs `upstream/stable-3_4_0` 792fe5d38b): jatsTemplate is
  not bundled; its `origin/stable-3_4_0` (157c7d0) has no `JatsHelper`
  and writes no abstract; the biography goes in as purified HTML.
- 3.3 (code; ojs `upstream/stable-3_3_0` 51f4b53f37): no jatsTemplate
  in the app; the plugin has no 3.3 branch (`origin/stable-3_2_1`
  600d434 has no `JatsHelper`).
- Introduced: `git blame` on `JatsHelper.php` lines 90–94 gives
  85cf296 and 1065bb0 (both `pkp/pkp-lib#12356`, list and break
  handling), which moved the `strip_tags()` that 8d658b5
  (`pkp/pkp-lib#10432`) wrote for the inline funding statement; the
  abstract reached it with bf9aebd, merged to `main` in dfcb4ee
  (`pkp/jatsTemplate#116`, 2026-09-21). ec8171e, which brought the
  XSL, is only on jatsTemplate's `main`; its 3.5, 3.4 and 3.2 branches
  have no `xsl/htmlAbstractToJats.xsl`. The XSL at bf9aebd^ was run
  from the command line (PHP's `XSLTProcessor`, the old `loadHTML()`
  wrapping) on the Steps'
  abstract: it gave `<p>` for each term, each definition and each
  list item.
- The `pkp/jatsTemplate#116` review comment (2026-09-11) and reply
  (2026-09-15) were read through the GitHub API.
- The conversion was checked from the command line with the fleet's
  config (default `allowed_html`): `htmlToJatsContent()` on the
  Steps' HTML without line breaks gives
  `<p>AgrobacteriumA soil bacterium …</p>`; the editor's HTML (a line
  break after each block) with a list before the definition list, a
  list after it and a paragraph after that gives one `<p>` for both
  lists and the definition list, and keeps the paragraph apart;
  `<h2>A</h2><div>B</div>`
  is already "AB" after `stripUnsafeHtml()` with the default setting.
- The fix, tried 2026-12-08 on the main tip above:
  `node bin/try-fix.js apply shared/playwright/checks/issues/jats-definition-list-runs-together/fix.diff ojs`,
  a reset, walk.js (Expected shown), a reset, `WALK=nb walk.js`,
  `node bin/try-fix.js revert …/fix.diff ojs`, a reset, `WALK=nb walk.js`
  again; the two neighbour walks' XML of submissions 1 and 9 compared
  equal with `cmp`. No server or script error in any walk.
- Unverified: how a JATS reader or an OAI harvester shows the merged
  paragraph; MySQL not checked (nothing here depends on the database).
- Upstream searched 2026-12-08 on pkp/pkp-lib, pkp/jatsTemplate,
  pkp/ojs and pkp/ui-library ("jats definition list", "jats abstract
  paragraphs", "JatsHelper", "jatsTemplate abstract html", "jats
  strip_tags", "jats heading div abstract", "definition list"):
  `pkp/pkp-lib#13325` (lists in the abstract, closed) and
  `pkp/pkp-lib#13912` (Crossref's abstract) are other faults.
