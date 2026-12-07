# With OpenSearch, searching by a reviewer's name misses articles whose open review went public after publication

- **Severity** low
- **Effort** small
- **Kind** defect
- **Affects**
  - main: OJS (code), OMP (code; a press's book page shows no review, but its Search page takes the same reviewer search)
  - ore (the branch of pkp/ojs, pkp-lib and ui-library that the ORE project runs OJS from in production until the 3.6 release): OJS (code; same search code as main)
  - 3.5: none (code; no reviewer search)
  - 3.4: none (code; no reviewer search)
  - 3.3: none (code; no reviewer search)
- **Walked** no: the steps need an OpenSearch server, which no test install has
- **Introduced** [f68d98d24c](https://github.com/pkp/pkp-lib/commit/f68d98d24c80ad2b437a5307ac491792ef30f83d) for `pkp/dev-team#273`, committed directly (no pull request) · 2026-07-16 · Alec Smecher (asmecher)
- **Upstream** `pkp/pkp-lib#13899` (open), this report's origin, which also asks for two new search filters; PR `pkp/pkp-lib#13900` (open, not merged) names it and carries a fix
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13899`
- **Checked** 2026-12-07, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

This fault was read in the code, not seen on screen. On a site that
uses the OpenSearch search driver, a search by the name of an open
reviewer finds an article only if that review was already public and
confirmed by the editor at the moment the article was published. A
review that the editor makes public, or confirms, any time after that
moment is never found by its reviewer's name, and nothing tells the
editor or the reader.

No theme or plugin that ships with OJS or OMP offers the reviewer
search, so reaching it takes typing the Search page's address (or a
third-party plugin that builds one). Sites on the default database
search driver are not affected.

## Impact

- **Lost**: readers cannot find an article by the name of a reviewer
  whose open review was made public after publication. No data is
  lost; the review itself shows as the journal set it.
- **Who**: readers of journals on the OpenSearch driver that publish
  open reviews. A journal that publishes first and reviews afterwards
  misses nearly every reviewer this way; a journal that reviews first
  misses only the reviews it confirms or makes public after publishing.
- **Way round**: the name becomes searchable when the article is
  published again ("Create New Version" and publishing it, which adds a
  version readers see, or "Unpublish" and publishing again, which takes
  it off the site meanwhile), or when someone with shell access to the
  server runs `php tools/rebuildSearchIndex.php`. A hosted journal
  manager without that access has only the first two.

Low: the missed articles can be many for a journal that publishes
before review, but only on a driver that is not the default, through a
search no shipped screen offers, and nothing is lost. A reviewer-name
control on the Search page or a browse page (which the origin issue
asks for) would raise it to medium.

## Steps to reproduce

Preconditions:
- PKP's default test dataset, OJS `main`, journal `publicknowledge`.
- An OpenSearch server, and in `config.inc.php` under `[search]`:
  `driver = opensearch`, with `opensearch_hosts`,
  `opensearch_username` and `opensearch_password` set for it, and
  `search_index_name` left at `submissions`.
- `php tools/rebuildSearchIndex.php` run once on the server, which
  creates the index and indexes the published articles. Reading article
  1's entry from OpenSearch shows it with no reviewers, since none of
  its three review requests is open, public and confirmed:

  ```
  curl -u <opensearch_username>:<opensearch_password> "<opensearch host>/submissions/_doc/1"
  ...  "reviewers": [] ...
  ```

1. Sign in as `dbarnes` and open article 1 "The Signalling Theory
   Dividends" (status "Published") at
   `/index.php/publicknowledge/en/dashboard/editorial?workflowSubmissionId=1`.
2. In the side menu, open Workflow › Review › "Review Round 1".
3. On Julie Janssen's row, open the menu › "Edit". Under "Review Type"
   choose "Open", tick "Publicly Show Reviewer Comments", and press
   "Save".
4. On the same row, open "Review Details" › "Modify Review", confirm,
   pick a "Recommendation" and press "Save Changes". This submits the
   review for the reviewer.
5. Press "Mark as Complete". The dialog opens with "This review will be
   made publicly visible alongside the article."; confirm it: "The
   review has been marked as complete."
6. Signed out, open
   `/index.php/publicknowledge/search/search?reviewers[]=Janssen`.
7. On the server, run `php tools/rebuildSearchIndex.php` again.
8. Open the address of step 6 again.

**Expected**: step 6 lists article 1, whose review by Julie Janssen is
now open, public and confirmed, just as step 8 does.

**Observed** (read in the code): step 6 answers "No Results" and step 8
lists article 1. Article 1's entry in OpenSearch (the `curl` above)
still reads `"reviewers": []` after step 5 and holds Julie Janssen's
name only after step 7. The difference between steps 6 and 8 is the
fault: the search matches the reviewer once the entry is rewritten,
and nothing in steps 3 to 5 rewrites it.

Control (read in the code): with `driver = database`, step 6 lists the
article, since that driver checks the review assignments when the
search runs. It counts a review as confirmed only once the editor has
confirmed it (`date_considered`, set by "Mark as Complete"), where the
OpenSearch index also counts a thanked review ("Thank Reviewer"), so
the two drivers can differ on a review that was only thanked.

## Cause

`PKP\search\engines\OpenSearchEngine::update()` (lines 159–177 on
`main`) builds the article's index entry. Since f68d98d24c it writes
into it the reviewers whose review assignment, at that moment, has the
open review method (`SUBMISSION_REVIEW_METHOD_OPEN`), is publicly
visible, and is confirmed by the editor (`whereConfirmedByEditor()`:
`date_considered` or `date_acknowledged` set, and not marked
unconsidered). `buildQuery()` matches the `reviewers[]` parameter
against that stored list only. So the list must be rewritten whenever a
published article's review enters or leaves that state.

Nothing rewrites it. The index is refreshed only by
`PKP\observers\listeners\UpdateSubmissionInSearchIndex`, on
`PublicationPublished` and `PublicationUnpublished`. Every change to a
review assignment goes through
`PKP\submission\reviewAssignment\Repository::add()`, `edit()` or
`delete()`. Those three methods update the review round's status and
run their hooks (`ReviewAssignment::add`, `ReviewAssignment::edit`,
`ReviewAssignment::delete::before` and `ReviewAssignment::delete`).
None of them refreshes the index or fires an event the listener hears.

Reach (each read in the code, none walked):
- "Mark as Complete" in Review Details
  (`ReviewAssignmentController::markReviewConsidered()`), "Thank
  Reviewer" (`ThankReviewerForm`, which sets `dateAcknowledged`) and the
  "Edit" window (`EditReviewForm::execute()`) all change the method,
  the visibility or the confirmation through `Repository::edit()`.
- Merging users (`PKP\user\Repository`) moves a review to the other
  account through `Repository::edit()` (`reviewerId`), which changes
  whose name the entry should hold.
- OMP indexes its reviewers the same way (the same `lib/pkp`); OPS has
  no review.
- The same listener misses edits to a published article's title,
  abstract and contributors:
  [U15-A3-published-edits-never-reach-search.md](https://github.com/pkp/e2e/blob/main/docs/issues/U15-A3-published-edits-never-reach-search.md)
  (pkp-e2e#704). The fix that report proposes, a handler in this
  listener for the `MetadataChanged` event, does not cover review
  assignments, which fire no such event.
- A reviewer's own name or affiliation changed after publication stays
  stale in the index the same way, as an author's does; the fix below
  does not cover profile edits.

## Proposed fix

Proposed (the team decides): queue a reindex from the review-assignment
Repository, but only when the change alters the index entry: when a
review enters or leaves "open, publicly visible and confirmed", or when
an indexed review's `reviewerId` changes. `edit()` already compares the
old and new assignment this way for DOIs (`canHaveDoi()`), and the new
check is `canHaveDoi()` plus the open review method, exactly the
condition `OpenSearchEngine::update()` indexes on. The job is
`ReindexSubmissionJob` from `pkp/pkp-lib#13900`, queued only for a
submission with a published version:

```diff
--- a/lib/pkp/classes/submission/reviewAssignment/Repository.php
+++ b/lib/pkp/classes/submission/reviewAssignment/Repository.php
@@ public function edit(ReviewAssignment $reviewAssignment, array $params)
             $this->removeUnregisteredDoi($newReviewAssignment);
         }
+
+        $wasIndexed = $this->isInSearchIndex($reviewAssignment);
+        $isIndexed = $this->isInSearchIndex($newReviewAssignment);
+        if ($wasIndexed !== $isIndexed || ($isIndexed && $reviewAssignment->getReviewerId() != $newReviewAssignment->getReviewerId())) {
+            $this->updateSearchIndex($newReviewAssignment);
+        }
     }
@@
+    protected function isInSearchIndex(ReviewAssignment $reviewAssignment): bool
+    {
+        return (int) $reviewAssignment->getReviewMethod() === ReviewAssignment::SUBMISSION_REVIEW_METHOD_OPEN
+            && $this->canHaveDoi($reviewAssignment);
+    }
+
+    protected function updateSearchIndex(ReviewAssignment $reviewAssignment): void
+    {
+        $submission = Repo::submission()->get($reviewAssignment->getSubmissionId());
+        if ($submission && !empty($submission->getPublishedPublications())) {
+            dispatch(new ReindexSubmissionJob($submission->getId()));
+        }
+    }
```

`add()` and `delete()` queue it when the assignment added or deleted
is indexed. The full diff, with the job class, is
[fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/opensearch-reviewers-stale/fix.diff),
against the app root. Placed in the Repository, it covers every screen
and API path in the reach list at once, and it calls the
engine-agnostic `update()` the publish listener already calls. A
queued job keeps galley parsing out of the editor's request. Not
tried, for the reason in the Walked bullet.

It differs from `pkp/pkp-lib#13900` in the guard. The pull request
queues the job on every `add()`, `edit()` and `delete()` of an
assignment on a published submission. On the default database driver
the reindex is not needed (its reviewer match is live), yet
`DatabaseEngine::update()` deletes the article's `submissions_fulltext`
rows at once and queues `UpdateSubmissionSearchJob` to write them
again. So on that driver every assignment change on a published article
(a due date, a reminder, the editor opening a review) would take the
article out of search until `UpdateSubmissionSearchJob` runs. The pull
request also calls the reindex before the DOI branch, and
`assignDoiOnCreation()` calls `edit()` again, so a confirmation on a
journal that assigns DOIs on creation queues two jobs. With the guard,
the inner `edit()` changes nothing the index holds and queues none.

**Alternatives**:
- A handler in `UpdateSubmissionInSearchIndex` for a review-assignment
  event: there is no such event today, so it means adding one to the
  Repository first, for the same effect.
- Read reviewers live at query time in `OpenSearchEngine`, as the
  database driver does: it would give up the index, which is what
  OpenSearch is for, and the database driver's rule for "confirmed"
  (only `date_considered`) differs from the index's, so copying its
  query would bring that difference along.

**What goes with it**:
- Data: an OpenSearch site already running this code (`ore`) needs one
  `php tools/rebuildSearchIndex.php` after the fix to pick up the
  reviews made public since each article's last publication. `main` is
  unreleased.
- Guard: a pkp-lib unit test with `Queue::fake()`: confirming a public
  open review of a published submission queues `ReindexSubmissionJob`;
  changing its due date, or confirming one on an unpublished
  submission, queues nothing.

Small: one pkp-lib Repository and a short job class, following the
before/after comparison `edit()` already makes for DOIs, with a unit
test.

## Evidence

- Severity rests on the code alone. Steps 1 and 2 were opened on a
  `main` install loaded from the default dataset (PostgreSQL): `dbarnes`
  reaches "Review Round 1" of the published article 1 from its
  workflow. Steps 3 to 8 were not taken; their labels come from the
  templates and locale files (`editReviewForm.tpl`,
  `manager.setup.reviewOptions.publicReviewerComments.show`,
  `editor.review.markAsComplete`, `search.noResults`) and ui-library's
  `useReviewDetails.js`.
- fix.diff applies to `main` (`git apply --check`) and passes `php -l`;
  it was not run.
- Tips: `main` OJS baf7bfcec1, OMP 8ce492d9bc, OPS 8302ec2302 (each
  `lib/pkp` 33a47e07db); OJS `ore` 9ee8911008 (`lib/pkp` pointer
  7e01282a4e, identical search code; `ore-alpha2` and every later ORE
  tag contain f68d98d24c); `stable-3_5_0` OJS 2a8ff45160, OMP
  a8787f4f6c, OPS 92278a87ad (`lib/pkp` c9944f479a); `stable-3_4_0` and
  `stable-3_3_0` read at `lib/pkp` `origin/stable-3_4_0` c0bff44f51 and
  `origin/stable-3_3_0` 1b0700cb7f.
- Code reads on `main`: `OpenSearchEngine::update()`, `buildQuery()`
  and `createIndex()`, `DatabaseEngine::buildQuery()` and `update()`,
  `SubmissionSearchResult::builderFromRequest()` (reads `reviewers`
  from the request), `UpdateSubmissionInSearchIndex`,
  `reviewAssignment\Repository`, `ReviewAssignment::isConfirmedByEditor()`,
  `reviewAssignment\DAO::whereConfirmedByEditor()`, `EditReviewForm`,
  `ThankReviewerForm`, `ReviewAssignmentController::markReviewConsidered()`,
  `PKP\user\Repository` (the merge), and ui-library
  `useReviewAssignment.js` ("Mark as Complete" sends
  `considered: REVIEW_ASSIGNMENT_CONSIDERED`). No other writer of
  `review_assignments` bypasses the Repository. No template of the
  Default or Eidos theme, no bundled plugin and no ui-library frontend
  component sends `reviewers`. On 3.5, 3.4 and 3.3
  `lib/pkp/classes/search` has no engines and its indexer reads no
  reviewer.
- Introduced: `git blame` puts the reviewer block of `update()` on
  f68d98d24c ("pkp/dev-team#273 Add searching and indexing for
  reviewers"); GitHub lists no pull request for the commit.
- Unverified: that `buildQuery()`'s `multi_match` on `reviewers.*`
  matches the stored `reviewers[].name.<locale>`, given a mapping that
  declares `reviewers.<locale>`. The mapping is not strict, so the
  nested fields are mapped dynamically and the wildcard should reach
  them, and author search has the same shape; steps 7 and 8 settle it
  on a live server. If it does not match, the fix changes nothing a
  reader sees. Also unverified: how soon the queued job runs on a site
  whose jobs run from a worker.
