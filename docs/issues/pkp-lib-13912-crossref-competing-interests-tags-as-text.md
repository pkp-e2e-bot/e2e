# An open review's competing interests statement reaches Crossref with its HTML tags shown as text

- **Severity** low
- **Effort** small
- **Kind** defect
- **Affects**
  - main: OJS
  - ore: OJS (code; `ore` is the OJS branch the ORE project runs in production until 3.6; its crossref-ojs holds the same line)
  - 3.5: none (no peer review DOIs)
  - 3.4: none (code; no peer review DOIs)
  - 3.3: none (code; no peer review DOIs)
- **Introduced** `pkp/crossref-ojs#93` for `pkp/pkp-lib#12509` · [8e2a12d756](https://github.com/pkp/crossref-ojs/commit/8e2a12d756d057373669d5a6f4b58a9f32d765a8) · 2026-04-20 · Taslan A. Graham (taslangraham)
- **Upstream** `pkp/pkp-lib#13912` (open), this report's origin, which also reports the abstract ([its own report](https://github.com/pkp/e2e/blob/main/docs/issues/pkp-lib-13912-crossref-abstract-paragraphs-merged.md)). Fix for `main`, for this field and the abstract: PR `pkp/crossref-ojs#128` (open), with the submodule update `pkp/ojs#6148`. Fix for `ore`: `pkp/pkp-lib#13932` with `pkp/ojs#6150`
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13912`
- **Checked** 2026-12-07, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

When a journal registers DOIs for its public peer reviews with
Crossref, an open review's competing interests statement is sent with
its HTML markup as visible text. A reviewer who declares "I co-authored
a paper with the *first* author." appears in the Crossref record as
`<p>I co-authored a paper with the <em>first</em> author.</p>`, tags
included. Crossref accepts italics and bold in this field, so the
statement should arrive as text with its formatting.

No OJS release has it: peer review DOIs exist only on `main` and on
`ore`, the branch the ORE project runs in production. Nothing warns:
the export and the deposit succeed, and the statement shows correctly
in the editor's "Review Details". There is no way round on screen: the
reviewer's statement box always stores its text as HTML.

## Impact

- **Lost:** nothing of the statement's text; the public Crossref record
  of each open review that has a statement shows that text wrapped in
  raw tags, at least the `<p>` every statement is stored with.
- **Who:** journals on `main` or `ore` that deposit peer review DOIs
  with Crossref and run open reviews; every open review whose reviewer
  declares competing interests. Records already deposited keep the tags
  until the journal deposits them again (What goes with it).
- **Way round:** none on screen.

Low: the deposit is made and the statement's words are all there and
readable, only wrapped in markup, in a field of open reviews on
journals running unreleased code. It would be medium if the tags made
statements unreadable or reached every review deposit.

## Steps to reproduce

Preconditions:

- PKP's default test dataset, OJS `main`.
- The server reaches crossref.org: the Crossref plugin checks every file
  against Crossref's schema, which it fetches from there at each export.

1. Sign in as `dbarnes`.
2. Open Settings › Workflow › "Review" › "Reviewer Guidance". In
   "Competing Interests" type `Please declare any competing interests.`
   and press "Save". (Until this is set, a reviewer is not offered the
   declaration.)
3. Settings › Website › "Plugins": tick "Crossref Manager Plugin".
4. Settings › Distribution › "DOIs" › "Setup": "DOI Prefix" `10.1234`,
   tick "Peer Review"; "Save".
5. Settings › Distribution › "DOIs" › "Registration": "Crossref";
   "Depositor name" `Public Knowledge Project`, "Depositor email"
   `dbarnes@mailinator.com`; "Save".
6. Open submission 17, "Antimicrobial, heavy metal resistance and
   plasmid profile of coliforms isolated from nosocomial infections in a
   hospital in Isfahan, Iran" (published), and its review round. In
   Julie Janssen's row choose "Edit"; set "Review Type" to "Open", tick
   "Publicly Show Reviewer Comments", and press "OK".
7. Sign out and sign in as `jjanssen`. Open the review request of
   submission 17.
8. In "1. Request" choose "I may have competing interests (Specify
   below)" and type in the box `I co-authored a paper with the `, press
   Ctrl+I, type `first`, press Ctrl+I, type ` author.`. Press "Accept
   Review, Continue to Step #2", then "Continue to Step #3".
9. Type a review in "For author and editor", choose "Accept Submission"
   under "Recommendation", and press "Submit Review", then "OK".
10. Sign out and sign in as `dbarnes`. Open submission 17's review
    round, press "Read Review" in Julie Janssen's row, then "Mark as
    Complete" and "Mark as Complete" again.
11. Open DOIs › "Articles" (the "DOIs" item of the side menu), tick
    submission 17's row, and choose Bulk Actions › "Assign DOIs", then
    "Assign DOIs".
12. Tick the row again and choose Bulk Actions › "Export DOIs", then
    "Export DOIs". Two files download, the article's and the peer
    reviews' (`crossrefplugin-<date>-<time>-peerReviews-1.xml`).
13. Open the peer reviews file and find `<competing_interest_statement>`.

**Expected**: the statement as text with Crossref's italics, no tag
shown as text (`<i>` with the open PR as it stands; `<em>`, which
Crossref accepts too, with the three-line change alone, Proposed fix):

```xml
<competing_interest_statement>I co-authored a paper with the <i>first</i> author.</competing_interest_statement>
```

**Observed**: step 8 stores
`<p>I co-authored a paper with the <em>first</em> author.</p>`. The
peer reviews file holds:

```xml
<competing_interest_statement>&lt;p&gt;I co-authored a paper with the &lt;em&gt;first&lt;/em&gt; author.&lt;/p&gt;</competing_interest_statement>
```

## Cause

`PeerReviewCrossrefXmlFilter::createCompetingInterestNode()`
(crossref-ojs `filter/PeerReviewCrossrefXmlFilter.php`, line 308)
writes the statement as

```php
$doc->createElementNS($deployment->getNamespace(), 'competing_interest_statement', htmlspecialchars($reviewAssignment->getCompetingInterests(), ENT_COMPAT, 'UTF-8'))
```

The reviewer's "Competing Interests" box is a rich-text box, so the
statement is stored as HTML. `htmlspecialchars()` escapes that HTML
into text, so every tag reaches Crossref as visible characters.
Crossref's schema lets `competing_interest_statement` hold its face
markup elements (`b`, `i`, `em`, `strong`, `u`, `sup`, `sub` and
others), as it lets a title. The plugin already writes the article
titles that way, through `CrossrefFilterBuilder::appendFaceMarkup()`
in `ArticleCrossrefXmlFilter` (`pkp/pkp-lib#13807`); this filter's own
review `<title>` is built from the publication's plain-text title and
needs no helper. The statement was written before the helper existed
and never moved to it.

Line 308 came with peer review deposits (`pkp/crossref-ojs#93`). A
later change, 03d0752 (`pkp/pkp-lib#13766`, Bozana Bokan, 2026-11-24),
made the method send the statement for open reviews only and added
`PeerReviewCompetingInterestTest`; it left line 308 as it was. The
open-review check is right and stays.

Reach:

- Every peer review file: "Export DOIs", "Deposit DOIs" and the
  automatic deposit run the same filter (read in the code; "Export
  DOIs" walked).
- The same statement in jatsTemplate's peer review JATS goes through
  `appendSanitizedContent()` and is written as markup (read in the
  code).
- Nothing is stored wrong; only the files built from it.

## Proposed fix

Write the statement through the helper the article titles use. This is
the open PR `pkp/crossref-ojs#128`'s change to the method:

```diff
-        return $doc->createElementNS($deployment->getNamespace(), 'competing_interest_statement', htmlspecialchars($reviewAssignment->getCompetingInterests(), ENT_COMPAT, 'UTF-8'));
+        $competingInterestNode = $doc->createElementNS($deployment->getNamespace(), 'competing_interest_statement');
+        $this->appendFaceMarkup($doc, $competingInterestNode, $reviewAssignment->getCompetingInterests());
+        return $competingInterestNode->hasChildNodes() ? $competingInterestNode : null;
```

These three lines alone remove the visible tags: today's
`appendFaceMarkup()` keeps `em` and `strong` as they are (Crossref
accepts them), turns a line break into a space and keeps the newline
the rich-text box writes between paragraphs (read in the code, not
tried alone). The same PR also rebuilds `appendFaceMarkup()` on a new
`classes/HtmlConverter.php`, which the abstract's fix needs: `strong`
and `em` are written as `b` and `i`, paragraphs are separated by a
space and list items by "; ", and whitespace is collapsed. For this
field the rewrite only adds the separation of paragraphs stored with
nothing between them.

The PR's part for this fault was tried on `main`: the three lines, the
helper's rewrite and the tests, without the abstract's
`appendJatsContent()`
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/crossref-competing-interests-tags-as-text/fix.diff)).
With it in, the Steps show the Expected and the export passes the
plugin's check against Crossref's schema. A neighbour check, which runs
the Steps for a case the fix must leave alone and compares the files
with the fix in and out, passed too: Paul Hudson's review of submission
17, its "Review Type" left "Anonymous Reviewer/Anonymous Author" but
"Publicly Show Reviewer Comments" ticked, and his own statement typed
in step 8, was exported without a statement both times, and both files
(the article's and the reviews') were the same in the two runs apart
from the batch id, the timestamp and the DOI suffixes, which "Assign
DOIs" draws at random. (The neighbour check ran with an earlier cut
that also carried `appendJatsContent()`, which nothing in it called.)
A proposal: merge the PR, or the three lines
first if the PR waits on the abstract's review.

**Alternatives**:

- Strip the tags (`strip_tags()`), as the abstract does: no tags shown,
  but the formatting Crossref accepts is lost and paragraphs run
  together.

**What goes with it**:

- With the PR as it stands, the rewrite changes every article title
  deposit too: `strong` and `em` become `b` and `i`, whitespace is
  collapsed, and paragraphs are separated by a space. The PR's
  `TitleFaceMarkupTest` is changed to match. The neighbour check did
  not cover this (submission 17's title has no markup); the abstract's
  report weighs it. The three lines alone leave titles as they are.
- A statement that is empty after the reduction (`<p>&nbsp;</p>`) is
  now left out rather than sent.
- No data repair: a journal that wants its existing records corrected
  deposits the reviews again; the new deposit replaces the Crossref
  record.
- Backport: `ore` only, where `pkp/ojs#6150` moves crossref-ojs to a
  commit holding the same change (with `pkp/pkp-lib#13932`); 3.5 and
  older have no peer review deposits.
- Guard: the cases the PR adds to `PeerReviewCompetingInterestTest`
  (paragraphs, lists, line breaks, links, typed angle brackets). They
  were not run (Evidence).

Small: three lines in one method calling a helper the plugin already
has, and test cases; the helper's rewrite is sized in the abstract's
report.

## Evidence

- Kept script:
  [shared/playwright/checks/issues/crossref-competing-interests-tags-as-text/walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/crossref-competing-interests-tags-as-text/walk.js)
  with its `lib.js`; its header gives the commands (main, 3.5, the
  `neighbour` mode). It runs on an install loaded from PKP's default
  dataset (pkp/datasets
  [e4e9f49d](https://github.com/pkp/datasets/commit/e4e9f49d5c45389c7beeb7a72551a99ef4ce76d2),
  2026-12-07), PHP 8.3, PostgreSQL.
- main (ojs baf7bfcec1, crossref-ojs f5bf67b, lib/pkp 33a47e07db):
  steps 1–13 walked; Observed as above, no server error.
- ore (code; ojs 785159b026 with crossref-ojs 4557b97):
  `PeerReviewCrossrefXmlFilter.php` line 308 holds the same
  expression; the deployment tags `ore-2026-08-31`, `ore-2026-10-13` and
  `ore-2026-10-21` hold it at line 301.
- 3.5 (ojs 2a8ff45160, crossref-ojs ca66178, lib/pkp c9944f479a):
  steps 1–5 walked; "Setup" offers the kinds "Articles", "Issues"
  and "Article galleys, such as a published PDF" and no "Peer Review",
  so the walk stops there. The 3.5 plugin has no
  `PeerReviewCrossrefXmlFilter`.
- 3.4 and 3.3 (code; ojs `upstream/stable-3_4_0` 792fe5d38b with
  crossref-ojs 599be04, ojs `upstream/stable-3_3_0` 51f4b53f37): no
  peer review filter and no peer review DOI kind.
- Introduced: `git blame` on line 308 gives 8e2a12d756
  ("pkp/pkp-lib#12509 Include Peer Review DOIs in crossref metadata
  export"), which created the file; `pkp/crossref-ojs#93` was merged
  2026-07-01.
- The PR's unit tests (`PeerReviewCompetingInterestTest`,
  `TitleFaceMarkupTest`) were not run: their cases call
  `PKPString::stripUnsafeHtml()`, which reads the install's
  `config.inc.php`, and the checkout the campaign reads has none (the
  unchanged `TitleFaceMarkupTest` on `main` stops the same way). On an
  installed OJS with the change in, they run with
  `php lib/pkp/lib/vendor/bin/phpunit -c lib/pkp/tests/phpunit.xml plugins/generic/crossref/tests/PeerReviewCompetingInterestTest.php`.
- Upstream searched 2026-12-07 on pkp/pkp-lib, pkp/ojs, pkp/ui-library
  and pkp/crossref-ojs: no other issue about this fault;
  `pkp/pkp-lib#13884` (open) is about which public reviews each channel
  publishes, not this field.
- Crossref's schema read 2026-12-07 from
  `https://www.crossref.org/schemas/crossref5.4.0.xsd` (line 1101,
  `competing_interest_statement`) and `common5.4.0.xsd` (line 31, the
  `face_markup` group).
- Unverified: how Crossref shows the statement it receives; whether
  the ORE deployment deposits peer review DOIs.
