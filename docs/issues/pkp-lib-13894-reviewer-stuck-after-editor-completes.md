# A reviewer whose review an editor completed for them cannot open it again: the review page stays locked on "1. Request"

- **Severity** medium
- **Effort** small
- **Kind** defect
- **Affects**
  - main: OJS, OMP (reviews completed this way before upgrading to `main`, the coming 3.6)
  - 3.5: OJS, OMP
  - 3.4: OJS, OMP (code)
  - 3.3: OJS, OMP (code)
- **Introduced** `pkp/pkp-lib#1065` for `pkp/pkp-lib#788` · [3f98a28905](https://github.com/pkp/pkp-lib/commit/3f98a28905e494f469a3bb0fda12ac1f64f77bc5) · 2016-02-04 · Bozana Bokan (bozana)
- **Upstream** `pkp/pkp-lib#13894` (open), this report's origin; no pull request names it. `pkp/pkp-lib#10544` (closed as its duplicate). `pkp/pkp-lib#13337` and `pkp/pkp-lib#13653` (closed) fixed new completions on `main` only, covering neither the reviews stored before nor 3.5
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `pkp/pkp-lib#13894`
- **Checked** 2026-12-07, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

When an editor completes a review on the reviewer's behalf (the review
arrived by email, so the editor uploads it in "Review Details" and
presses "Confirm"), the reviewer's list then shows "Review submitted
on …" with "View", but "View" opens the review on "1. Request" with
"Save and continue" disabled and the other three steps greyed out.
The reviewer expects the completed review, read-only, on
"4. Completion".

The reviewer can never see the review recorded in their name, the file
the editor uploaded for them, or the review's discussions, and nothing
on their screens unlocks it.

`main` (the coming 3.6) no longer locks new reviews completed this way,
but it leaves every review locked before the upgrade locked for good: a
fix must either open a completed review whatever its stored state (the
fix proposed here, which needs no data repair) or repair the stored
reviews with a migration.

## Impact

- **Lost**: the reviewer's access to their own completed review (the
  file and recommendation recorded for them) and to the review's
  discussions, so a question the editor asks them there cannot be
  answered on screen. Nothing is deleted, and the editor still sees the
  review in full.
- **Who**: every reviewer whose review an editor entered through
  "Review Details", which is how an editor records a review that arrived
  by email.
- **Way round**: none for the reviewer. The editor can send the review
  and any question to the reviewer by email. A locked review stays
  locked, through upgrades too, so their number only grows.

Medium: a secondary task (the reviewer reading their completed review
and its discussions) fails for every review completed this way, with a
way round by email.

## Steps to reproduce

Preconditions:

- The default dataset, OJS `stable-3_5_0` (OMP: the same with
  submission 17, "Open Development: Networked Innovations in
  International Development", in Internal Review). Submission 12,
  "Sodium butyrate improves growth performance of weaned piglets during
  the first period after weaning", is in Review, round 1, where Paul
  Hudson (`phudson`) has not answered his request ("Request Sent").
- A small PDF, `lt1207g-review.pdf`: the review the reviewer sent by
  email.

Editor:

1. Sign in as `dbarnes` and open submission 12 from the dashboard's
   "Active submissions" (on OMP `dbarnes` is not assigned to
   submission 17, so "Assigned to me" does not list it).
2. In "Reviewers", Paul Hudson's row: "More Actions" › "Review Details".
3. Under "Reviewer Files", "Upload File": choose `lt1207g-review.pdf`,
   "Continue", "Continue", "Complete".
4. {OJS} "Recommendation": choose "Accept Submission".
5. "Confirm". The row now reads "Complete".

Reviewer:

6. Sign in as `phudson`.
7. "My Assignments as Reviewer" › "All assignments": the row for
   submission 12 reads "Review submitted on <today>"; press "View".
8. Look at the step tabs and the open step.
9. Add `?step=4` to the page's address
   (`/index.php/publicknowledge/en/reviewer/submission/12?step=4`).

On `main`: take steps 1–5 on a 3.5 install, upgrade it to `main`
(`php tools/upgrade.php upgrade`), then take steps 6–9.

**Expected**: the review opens on "4. Completion" ("Review Submitted",
"Thank you for completing the review of this submission."), every tab
can be selected, and "3. Download & Review" shows the review read-only
with the uploaded file and the review's discussions.

**Observed** (3.5, and `main` after the upgrade, OJS and OMP): the
review opens on "1. Request" ("Request for Review", the submission's
title, abstract and files) with "Save and continue" disabled. "2.
Guidelines", "3. Download & Review" and "4. Completion" are disabled
and cannot be selected. With `?step=4` the page opens on "1. Request"
again, unchanged. No error is shown or logged.

Control: on a fresh `main` install, Paul Hudson's request on
submission 12 (OMP: 17) completed by the editor and then opened by
`phudson` opens on "4. Completion", every tab open. On `main` the
editor completes it through "Review Details" › "Modify Review" (answered
"Modify Review") › {OJS} "Recommendation" › "Save Changes": that window
has no "Confirm", and its "Mark as Complete" stays disabled ("This
review is incomplete and cannot be marked as complete yet.") until a
review is submitted.

## Cause

`PKPReviewerHandler::submission()` and `::step()`
(`lib/pkp/pages/reviewer/PKPReviewerHandler.php`) let the reviewer open
only the steps up to the one saved with the assignment,
`$reviewStep = max($reviewAssignment->getStep(), 1)`, and fall back to
it for any step asked beyond it ("Reviewer can't go past incomplete
steps"). The saved step is only moved forward by the reviewer's own
forms (`ReviewerReviewForm::execute()`); submitting step 3 sets 4.

An editor's "Confirm" in "Review Details",
`PKPReviewerGridHandler::reviewRead()`, completes a review that was not
submitted by setting `dateConfirmed` and `dateCompleted` and nothing
else, so the saved step stays where the reviewer left it: 1 for an
unanswered request, 2 or 3 for an accepted one. That block came with
pkp-lib 3f98a28905 (`pkp/pkp-lib#788`, letting an editor upload the
reviewer's files and confirm). The step's templates already treat a completed review as
closed (`ReviewerReviewForm` passes `reviewIsClosed`, which disables
"Save and continue"), so the reviewer cannot move the step either.

On `main`, pkp-lib 2dbdd585a6 (`pkp/pkp-lib#13337`) makes
`ReviewAssignmentController::editReview()` (the "Modify Review" save)
set step 4 when it completes a review, and 3ed5d1c3b3
(`pkp/pkp-lib#13653`) does the same in
`PKPReviewerGridHandler::reviewRead()`. No upgrade migration on
`main` touches the step of a review already stored, so the reviews
completed before the upgrade keep their old step.

Reach:

- Both apps with a review stage, the same pkp-lib code (walked on OJS
  and OMP, 3.5 and `main`); OPS has no review.
- 3.4 and 3.3: `reviewRead()` sets only the two dates and the reviewer
  handler caps at the saved step in the same way (read). On 3.3 the
  step is not on `ReviewAssignment` but on the app's
  `ReviewerSubmission`, which the handler loads through
  `ReviewerSubmissionDAO`.
- No other code reads the saved step: `getStep()` is called only by
  `PKPReviewerHandler` and `ReviewerReviewForm` (read on `main`).

## Proposed fix

A proposal; the team decides. Let the handler open every step of a
completed review, whatever step was saved with it. One method in
`PKPReviewerHandler`, used by `submission()` and `step()`
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/reviewer-stuck-after-editor-completes/fix.diff)):

```php
protected function getReviewStep(ReviewAssignment $reviewAssignment): int
{
    return $reviewAssignment->getDateCompleted() ? 4 : max((int) $reviewAssignment->getStep(), 1);
}
```

The handler owns the rule "a reviewer can't go past incomplete steps",
and a completed review has none, so the rule belongs here. Because the
step is decided when the page is shown, every review already stored
with a step below 4 opens without any data being touched and without a
migration, and on 3.5 the reviews an editor completes from now on are
covered too, since `reviewRead()` there still leaves the step. In
`submission()` the call must stay before the `foreach` that reuses
`$reviewAssignment` for the round history.

Tried on `main` (OJS and OMP), on the install upgraded from 3.5 with
the locked review: with the fix, the review opens on "4. Completion"
with every tab open and "Review Tasks & Discussions" under it, and
step 3 lists the uploaded file. To check the fix opens nothing it
should not, Julie Janssen, whose request on the same submission is
unanswered, opened it with `?step=4` with the fix in and out: both
times it stayed on "1. Request" with tabs 2–4 disabled.

**Alternatives**

- A migration setting step 4 where `date_completed` is set (the
  issue's proposal). In the 3.6 upgrade it mends the reviews stored
  before the upgrade, but journals that stay on 3.5 keep their locked
  reviews until they upgrade. Shipped in a 3.5 patch release instead,
  it mends the reviews stored then, but 3.5's `reviewRead()` goes on
  locking new ones unless its step-4 line from `pkp/pkp-lib#13653` is
  backported too. It keeps the column consistent and could accompany
  the fix, but does not replace it.
- Backporting only that step-4 line of `pkp/pkp-lib#13653` to 3.5's
  `reviewRead()`: no new locked reviews on 3.5, every stored one stays
  locked.

**What goes with it**

- Backport to `stable-3_5_0` and `stable-3_4_0` as written. On
  `stable-3_3_0` the method takes the `ReviewerSubmission` the handler
  already loads, which carries the assignment's dates and step
  (`getDateCompleted()`, `getStep()`), in that branch's un-namespaced
  `.inc.php` style.
- The guard: an e2e scenario (the editor completes an unanswered
  request through "Review Details", the reviewer's "View" opens
  "4. Completion"). A protected handler method has no unit test
  without a full request; if the team wants one, the rule can live on
  `ReviewAssignment` as a public method (`getReviewerStep()`) that the
  handler calls, tested with a bare `ReviewAssignment`. That variant
  was not tried.

Small: one method in one shared class, no data repair (the stored
reviews are mended by the display-time check), and a test.

## Evidence

- Kept script:
  [shared/playwright/checks/issues/reviewer-stuck-after-editor-completes/walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/reviewer-stuck-after-editor-completes/walk.js)
  with its `lib.js`; its header gives the commands for 3.5, `main`
  (the control and the upgraded install) and the check of an
  unanswered request. The upgraded `main` install is the walked 3.5
  install (database, files, the dataset's config) upgraded with
  `php tools/upgrade.php upgrade`. Datasets pkp/datasets e4e9f49d
  (2026-12-07). PHP 8.3, PostgreSQL; nothing here depends on the
  database.
- 3.5 (ojs 2a8ff45160, omp a8787f4f6; lib/pkp c9944f479a): steps 1–9
  walked on OJS (submission 12) and OMP (submission 17). After
  "Confirm", `review_assignments` held step 1 with `date_confirmed` and
  `date_completed` set. No server error, no page error.
- main (ojs baf7bfcec1, omp 8ce492d9b; lib/pkp 33a47e07db; ui-library
  45fea10b): the control walked on OJS and OMP; the upgraded install
  walked on OJS and OMP (3.5.0.7 → 3.6.0.0, step 1 kept, locked as on
  3.5).
- Fix trial on `main`, OJS and OMP, with the fix applied to the
  checkouts and taken out again: the results are in "Proposed fix". No
  server error, no page error.
- 3.4 and 3.3, code only: lib/pkp `origin/stable-3_4_0` c0bff44f51 and
  `origin/stable-3_3_0` 1b0700cb7f (`PKPReviewerGridHandler`,
  `PKPReviewerHandler`); ojs `upstream/stable-3_4_0` 792fe5d38b,
  `upstream/stable-3_3_0` 51f4b53f37 and omp a8de4e90f, 3dac4736c
  (`pages/reviewer/ReviewerHandler`, which overrides neither method).
- Introduced: blame of `reviewRead()`'s completing block on 3.5 leads
  through the PSR-12 reformat e3f570bc37 to 3f98a28905 (2016-02-04,
  PR `pkp/pkp-lib#1065`, merged 2016-02-10).
- Not driven: the reviewer's discussions on a locked review (steps 3
  and 4 hold the discussions list in 3.5's `step3.tpl` and
  `reviewCompleted.tpl`; read), and an accepted request (saved step 2
  or 3) completed by the editor, read in the code only.
