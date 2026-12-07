# Crossref deposits send an abstract as one paragraph: line breaks run words together and italics are lost

- **Severity** medium
- **Effort** medium
- **Kind** defect
- **Affects**
  - main: OJS, OPS
  - 3.5: OJS, OPS
  - ore: OJS (code; `ore` is the OJS branch the ORE project runs in production until 3.6; its crossref-ojs holds the same line)
  - 3.4: OJS, OPS (code)
  - 3.3: OJS (code)
- **Introduced** `pkp/ojs#726` for `pkp/pkp-lib#1097` · [91758e994a](https://github.com/pkp/ojs/commit/91758e994ac16ebae41c936df4b5983ebe9df6d7) · 2016-01-27 · Clinton Graham (ctgraham); OPS: `pkp/crossref-ops#5` for `pkp/pkp-lib#7302` · [ffcc8383f8](https://github.com/pkp/crossref-ops/commit/ffcc8383f84a108f8bbd1083e8bef6fb294f4049) · 2021-09-25 · Antti-Jussi Nygård (ajnyga)
- **Upstream** `pkp/pkp-lib#13912` (open), this report's origin, which also reports the reviewer's competing interests statement ([its own report](https://github.com/pkp/e2e/blob/main/docs/issues/pkp-lib-13912-crossref-competing-interests-tags-as-text.md)). Fix for `main`: PRs `pkp/crossref-ojs#128` and `pkp/crossref-ops#85` (open), with the submodule updates `pkp/ojs#6148` and `pkp/ops#1538`. Fix for `ore`: `pkp/pkp-lib#13932` with `pkp/ojs#6150`. `pkp/pkp-lib#13915` (open), a checklist of how each export sends stored HTML, names it too
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13912`
- **Checked** 2026-12-07, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

When a journal or preprint server registers its DOIs with Crossref, the
abstract reaches Crossref as one paragraph of plain text. Its italics,
bold, superscript and subscript are dropped. A paragraph break (Enter)
survives only as a newline inside that one paragraph, so the words stay
apart. A line break (Shift+Enter) leaves nothing, so the lines on either
side are joined with no space: "Second paragraph." and "Third line."
arrive as "Second paragraph.Third line.".

An abstract stored without the newline between paragraphs loses every
paragraph break the same way: `<p>First.</p><p>Second.</p>` arrives as
"First.Second.". The rich-text editor on screen writes that newline
(seen on `main` and 3.5); the REST API and the native XML import store the
abstract as the client or the file gives it, so abstracts loaded by a
tool or migrated from another system can lack it. How many installs
hold such abstracts is not known.

Nothing warns: the export and the deposit succeed, and the abstract
shows correctly on the journal's own pages. There is no way round on
screen; retyping the abstract without paragraphs and formatting would
change it on the journal's pages too.

## Impact

- **Lost:** the abstract's structure and formatting in the Crossref
  record of every deposited article or preprint whose abstract has more
  than one paragraph, a line break or formatting (an italic species
  name, a superscript). Words are joined at each line break, and at
  each paragraph break of an abstract stored without newlines. The
  services that take abstracts from Crossref's records receive the same.
- **Who:** journals and preprint servers that register DOIs with
  Crossref; every deposit, manual or automatic. Records already
  deposited stay wrong until the journal deposits them again (What goes
  with it).
- **Way round:** none on screen.

Medium: a field of the deposit is wrong, silently, for every work whose
abstract has paragraphs or formatting, while its text is all there and
readable in all but the joined words. It would be high if abstracts
stored without newlines, where every paragraph break joins words, were
common; they come only through the API or an import, and their number
is not known.

## Steps to reproduce

Preconditions:

- PKP's default test dataset, OJS `main` (OPS `main` for the second
  group).
- The server reaches crossref.org: the Crossref plugin checks every file
  against Crossref's schema, which it fetches from there at each export.

OJS:

1. Sign in as `dbarnes`.
2. Settings › Website › "Plugins": tick "Crossref Manager Plugin".
3. Settings › Distribution › "DOIs" › "Setup": "DOI Prefix" `10.1234`;
   "Save".
4. Settings › Distribution › "DOIs" › "Registration": "Crossref";
   "Depositor name" `Public Knowledge Project`, "Depositor email"
   `dbarnes@mailinator.com`; "Save".
5. Open submission 1, "The Signalling Theory Dividends". The workflow
   opens on its unpublished version 1.1. Open Publication › "Title &
   Abstract".
6. In "Abstract", select all and type
   `First paragraph with an italic word.`, press Enter, type
   `Second paragraph.`, press Shift+Enter, type `Third line.`. Select
   the word "italic" and press Ctrl+I. Press "Save".
7. Press "Publish", then "Confirm" in "Review Publishing Details", then
   "Publish" (the version is in the published issue "Vol. 1 No. 2
   (2014)"). [3.5: "Review Publishing Details" does not appear.]
8. Open DOIs › "Articles" (the "DOIs" item of the side menu), tick
   submission 1's row, and choose Bulk Actions › "Assign DOIs", then
   "Assign DOIs".
9. Tick the row again and choose Bulk Actions › "Export DOIs", then
   "Export DOIs". A file downloads
   (`crossrefplugin-<date>-<time>-articles-1.xml`).
10. Open it and find `<jats:abstract xml:lang="en">`.

OPS (preprint 2, "The Facets Of Job Satisfaction: A Nine-Nation
Comparative Study Of Construct Equivalence", posted):

1. Steps 1–4 as above.
2. Open preprint 2 and press "Unpost", then "Unpost".
3. Open Preprint › "Title & Abstract" and change "Abstract" as in OJS
   step 6; "Save".
4. Press "Post", then "Post".
5. Steps 8–10 as above, on DOIs › "Preprints" and preprint 2
   (`crossrefplugin-<date>-<time>-preprints-1.xml`).

**Expected**: a `<jats:p>` per paragraph and line, the italic word as
JATS italics, the namespace declaration as today:

```xml
<jats:abstract xmlns:jats="http://www.ncbi.nlm.nih.gov/JATS1" xml:lang="en">
  <jats:p>First paragraph with an <jats:italic>italic</jats:italic> word.</jats:p>
  <jats:p>Second paragraph.</jats:p>
  <jats:p>Third line.</jats:p>
</jats:abstract>
```

**Observed**: step 6 stores
`<p>First paragraph with an <em>italic</em> word.</p>\n<p>Second paragraph.<br>Third line.</p>`.
The downloaded file holds, in OJS and OPS alike:

```xml
<jats:abstract xmlns:jats="http://www.ncbi.nlm.nih.gov/JATS1" xml:lang="en">
  <jats:p>First paragraph with an italic word.
Second paragraph.Third line.</jats:p>
</jats:abstract>
```

## Cause

`ArticleCrossrefXmlFilter::appendAbstractNode()` (crossref-ojs
`filter/ArticleCrossrefXmlFilter.php`, line 508) writes each language's
abstract as

```php
$doc->createElementNS($deployment->getJATSNamespace(), 'jats:p', htmlspecialchars(html_entity_decode(strip_tags($abstract), ENT_COMPAT, 'UTF-8'), ENT_COMPAT, 'utf-8'))
```

The abstract is stored as HTML (a rich-text field). `strip_tags()`
removes every tag without leaving anything in its place, so `<p>`,
`<br>` and `<em>` vanish and the whole text goes into one `<jats:p>`;
only the newlines in the stored HTML are left. Crossref's schema takes
JATS paragraphs and inline formatting (`jats:p`, `jats:italic`,
`jats:bold`, `jats:sup`, `jats:sub`, lists) in `jats:abstract`. OPS has
the same line in `PreprintCrossrefXmlFilter::createPostedContentNode()`
(crossref-ops `filter/PreprintCrossrefXmlFilter.php`, line 194).

The stripping was deliberate. Before `pkp/ojs#726` (2016) the plugin
sent the stored HTML as text, tags and all; that change added
`strip_tags()` to stop it, and its description says "a superior
solution could perform a transform (as applicable) to JATS elements".
The 3.x rewrite of the plugin (`pkp/pkp-lib#383`) and the later
standalone crossref-ojs kept the line, and `pkp/crossref-ops#5` copied
it when OPS began sending abstracts.

Reach:

- Every OJS and OPS Crossref file: "Export DOIs", "Deposit DOIs" and
  the automatic deposit run the same filter (read in the code; "Export
  DOIs" walked on both apps), for every language the abstract has (read
  in the code).
- Other exports of the abstract: DataCite and PubMed turn it into text
  with `PKPString::html2text()`, which keeps line breaks, and both
  formats take plain text there; jatsTemplate writes JATS paragraphs
  through its own `JatsHelper` (read in the code). OMP has no Crossref
  plugin.
- The citations' `unstructured_citation` is stripped the same way and
  is tracked as `pkp/pkp-lib#13913`; it is left out here.
- Nothing is stored wrong; only the files built from the abstract.

## Proposed fix

The open PRs `pkp/crossref-ojs#128` and `pkp/crossref-ops#85` fix it.
Their part for this fault (the competing interests statement is the
other report's) was tried on `main`: with it in, the Steps show the
Expected on OJS and OPS and the export passes the plugin's check against
Crossref's schema. A neighbour check passed too: the file of a work the
Steps leave untouched (OJS submission 17, a plain-text abstract; OPS
preprint 2 on a fresh dataset, before the Steps) was the same with the
change in and out, apart from the batch id, the timestamp and the DOI
suffix, which "Assign DOIs" draws at random. A proposal: merge them.

They add an `HtmlConverter` class to each plugin
(`classes/HtmlConverter.php`). It reduces the stored HTML to
`allowed_html` with `PKPString::stripUnsafeHtml()` (what the journal's
pages show), parses it once, and writes a `jats:p` per paragraph and
line break, `jats:italic`, `jats:bold`, `jats:underline`, `jats:sup`
and `jats:sub` for the inline formatting, and `jats:list` inside a
paragraph for a list; attributes, links and other tags are dropped
with their text kept, whitespace is collapsed and empty paragraphs are
skipped. A line break becomes a paragraph of its own because the JATS
`p` that Crossref takes has no line-break element; the words on either
side stay apart, which is what matters to a reader of the record. The
abstract writer calls the class through a new `appendJatsContent()`
(OJS shown; OPS appends to `$postedContentNode`):

```diff
-            $abstractNode->appendChild($doc->createElementNS($deployment->getJATSNamespace(), 'jats:p', htmlspecialchars(html_entity_decode(strip_tags($abstract), ENT_COMPAT, 'UTF-8'), ENT_COMPAT, 'utf-8')));
-            $parentNode->appendChild($abstractNode);
+            $this->appendJatsContent($doc, $abstractNode, (string) $abstract);
+            if ($abstractNode->hasChildNodes()) {
+                $parentNode->appendChild($abstractNode);
+            }
```

In crossref-ojs `appendJatsContent()` sits in the `CrossrefFilterBuilder`
trait beside `appendFaceMarkup()`; crossref-ops has no such trait, so
there both methods sit in `PreprintCrossrefXmlFilter` itself. The tried
change is
[fix-ojs.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/crossref-abstract-paragraphs-merged/fix-ojs.diff)
and
[fix-ops.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/crossref-abstract-paragraphs-merged/fix-ops.diff)
(the PRs' files for this fault, with their unit tests). The rule
belongs to each Crossref plugin, which owns its format, and the plugins
cannot call each other's code, so each carries the class. It follows
the pattern the titles already use (`appendFaceMarkup()`,
`pkp/pkp-lib#13807`) and jatsTemplate's `JatsHelper`, and keeps what
`pkp/ojs#726` wanted: no tag reaches Crossref as text.

**Alternatives**:

- Replace each tag by a space before `strip_tags()`: one line, words no
  longer run together, but the paragraphs and formatting Crossref
  accepts are still lost.
- A shared converter in pkp-lib for every export, as
  `pkp/pkp-lib#13915` proposes (the `ore` PR `pkp/pkp-lib#13932` starts
  on it): the right end state, but a design across many exports; the
  plugin class can be swapped for it later.

**What goes with it**:

- The same PRs route the article titles' `appendFaceMarkup()` through
  the new class, which changes every article title deposit a little:
  `<strong>` and `<em>` are written as `b` and `i` (Crossref accepts
  both forms), paragraphs and list items are separated by a space and
  "; ", and whitespace is collapsed. The abstract fix does not need
  this change; it can be left out.
- An abstract that is empty after the reduction (`<p>&nbsp;</p>`) is
  now left out rather than sent as an empty paragraph.
- No data repair: a journal that wants its existing records corrected
  deposits the works again (DOIs › "Articles", Bulk Actions › "Mark
  DOIs Needs Sync", then "Deposit DOIs"); the new deposit replaces the
  Crossref record.
- Backport: 3.5 and 3.4 hold the same line (OJS
  `ArticleCrossrefXmlFilter.php` line 231 on 3.5 and 204 on 3.4, OPS
  `PreprintCrossrefXmlFilter.php` line 278 and 250) and have no
  `CrossrefFilterBuilder` trait. On OJS `appendFaceMarkup()` sits in
  `IssueCrossrefXmlFilter` (line 282 on both), which
  `ArticleCrossrefXmlFilter` extends, so `appendJatsContent()` goes
  there; on OPS it goes into `PreprintCrossrefXmlFilter`, as on `main`.
  The class applies as it stands; whether the titles' rewrite comes
  along is the team's call.
- Guard: the PRs' `AbstractJatsTest` (paragraphs, line breaks, lists,
  formatting, empty paragraphs, pasted styles). It was not run (Evidence).

Medium, though the code is written: a new class of about 230 lines and a changed
writer in each of two plugin repositories, the change to every article
title deposit above for the team to accept or cut, and unit tests not
yet run to a result.

## Evidence

- Kept script:
  [shared/playwright/checks/issues/crossref-abstract-paragraphs-merged/walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/crossref-abstract-paragraphs-merged/walk.js)
  with its `lib.js`; its header gives the commands (main, 3.5, the
  `neighbour` mode). It runs on an install loaded from PKP's default
  dataset (pkp/datasets
  [e4e9f49d](https://github.com/pkp/datasets/commit/e4e9f49d5c45389c7beeb7a72551a99ef4ce76d2),
  2026-12-07), PHP 8.3, PostgreSQL.
- main (ojs baf7bfcec1, crossref-ojs f5bf67b; ops 8302ec2302,
  crossref-ops 1b8340e; lib/pkp 33a47e07db): steps walked on OJS and
  OPS; Observed as above, no server error.
- 3.5 (ojs 2a8ff45160, crossref-ojs ca66178; ops 92278a87ad,
  crossref-ops e45d4a5; lib/pkp c9944f479a): steps walked on OJS and
  OPS, the only difference the one step 7's [3.5] note gives; the same
  stored abstract and the same `<jats:abstract>`.
- ore (code; ojs 785159b026 with crossref-ojs 4557b97):
  `ArticleCrossrefXmlFilter.php` line 508 holds the same expression.
- 3.4 (code; ojs `upstream/stable-3_4_0` 792fe5d38b with crossref-ojs
  599be04, ops `upstream/stable-3_4_0` 145015da42 with crossref-ops
  97e2fab972, lib/pkp `origin/stable-3_4_0` c0bff44f51): OJS
  `filter/ArticleCrossrefXmlFilter.php` line 204 and OPS
  `filter/PreprintCrossrefXmlFilter.php` line 250 hold the same
  `strip_tags()` into one `jats:p`.
- 3.3 (code; ojs `upstream/stable-3_3_0` 51f4b53f37, ops
  `upstream/stable-3_3_0` d9d32f946c, lib/pkp `origin/stable-3_3_0`
  1b0700cb7f): OJS `plugins/importexport/crossref/filter/ArticleCrossrefXmlFilter.inc.php`
  line 194 holds the same expression; OPS's
  `PreprintCrossrefXmlFilter.inc.php` writes no abstract at all.
- Introduced: `git log -S` on the expression in ojs's
  `plugins/importexport/crossref` (3.3 history) goes back to
  800f075fd7 (2016-06-28, `pkp/pkp-lib#383`, the 3.x plugin), which
  took the line from the 2.x `CrossRefExportDom.inc.php`, where
  91758e994a (`pkp/ojs#726`, merged 2016-01-28) wrapped the abstract in
  `strip_tags()`; before it ff10057815 (`pkp/pkp-lib#404`, 2015) sent
  the stored HTML unstripped. In crossref-ops, `git log -S` gives
  ffcc8383f8 (`pkp/crossref-ops#5`, merged 2021-10-19), the first
  abstract.
- The PRs' unit tests (`AbstractJatsTest`, `TitleFaceMarkupTest`) were
  not run: their data cases call `PKPString::stripUnsafeHtml()`, which
  reads the install's `config.inc.php`, and the checkout the campaign
  reads has none (the unchanged `TitleFaceMarkupTest` on `main` stops
  the same way). On an installed OJS with the change in, they run with
  `php lib/pkp/lib/vendor/bin/phpunit -c lib/pkp/tests/phpunit.xml plugins/generic/crossref/tests/AbstractJatsTest.php`
  (OPS alike).
- Upstream searched 2026-12-07 on pkp/pkp-lib, pkp/ojs, pkp/ops,
  pkp/ui-library, pkp/crossref-ojs and pkp/crossref-ops: no other issue
  about this fault; `pkp/pkp-lib#13807` (closed) fixed the titles only.
- Unverified: how Crossref and the services that read its records show
  an abstract sent this way; how many installs hold abstracts stored
  without newlines between paragraphs.
