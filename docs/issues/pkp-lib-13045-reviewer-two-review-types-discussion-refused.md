# A reviewer asked again with a different review type cannot share a discussion with the editors: "Cannot disclose the identity of reviewers"

- **Severity** medium
- **Effort** small
- **Kind** regression
- **Affects**
  - main: OJS, OMP
  - 3.5: none
  - 3.4: none (code)
  - 3.3: none (code)
- **Introduced** `pkp/pkp-lib#12218` for `pkp/pkp-lib#12206` · [ad12812c58](https://github.com/pkp/pkp-lib/commit/ad12812c58de862c2069211c67d12c3fe39dee10) · 2026-01-21 · Vitaliy Bezsheiko (Vitaliy-1)
- **Upstream** pkp/pkp-lib#13045 (open), this report's origin; no pull request names it
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `pkp/pkp-lib#13045`
- **Checked** 2026-12-09, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

When a reviewer who did an anonymous review of a submission is asked
again with an "Open" review (a later round, or on a press the other
review stage), nobody can start a discussion or task that includes
them. The editor who adds the reviewer, and the reviewer who adds an
editor from their review form, both have "Save" refused with "Cannot
disclose the identity of reviewers in the task/discussion.", although
the item holds only one reviewer and no author.

The editor and that reviewer cannot talk on the submission from the
moment the second request is sent, and finishing either review does
not end it. The order does not matter: an open review first and an
anonymous one later trips it too.

It is on `main` only, in no released version.

## Impact

- **Lost**: the discussion with that reviewer on the submission: the
  question, the reply and the record of both stay outside the
  workflow. A discussion that already includes the reviewer can still
  be read and replied to, but no longer edited, not even renamed.
- **Who**: the editors and the reviewer, on the review stage's "Review
  Tasks & Discussions" (the editor's workflow and the reviewer's review
  form), on a submission where one reviewer holds an anonymous review
  ("Anonymous Reviewer/Anonymous Author" or "Anonymous
  Reviewer/Disclosed Author") and an "Open" one.
- **Way round**: none. The editor can only write to the reviewer
  outside the submission, or change the new review's type to
  anonymous, which gives up the open review the editor chose.

Medium: a core task (talking to a reviewer about the submission) fails
with no way round, but only once a reviewer holds reviews of two
types, which few journals do, and the window says that it refused. A
journal that re-invites reviewers under another type as a matter of
course would meet it on every such reviewer, which would make it high.

## Steps to reproduce

Preconditions:

- The default dataset, OJS `main` and OMP `main`.
- OJS: "Developing efficacy beliefs in the classroom" (submission 7)
  is in Review, round 1, where Paul Hudson (`phudson`) completed an
  "Anonymous Reviewer/Anonymous Author" review.
- OMP: "A Designer's Log: Case Studies in Instructional Design"
  (submission 16) is in External Review, round 1, where Adela Gallego
  (`agallego`) completed an "Anonymous Reviewer/Anonymous Author"
  review.

A second round with the same reviewer, under "Open":

1. Sign in as `dbarnes` and open submission 7 from "Assigned to me" on
   the dashboard (OMP: submission 16 from "Active submissions", since
   `dbarnes` is not assigned to it). The workflow opens at "Review
   (Round 1)" (OMP: "External Review (Round 1)").
2. Press "Create New Review Round", go through the decision page with
   "Continue" and press "Record Decision".
3. On round 2, press "Add Reviewer", search "Hudson" (OMP: "Gallego"),
   press "Select Reviewer" on Paul Hudson's entry (OMP: Adela
   Gallego's), choose "Open" under "Review Type" and press "Add
   Reviewer". The Reviewers list shows "Paul Hudson Request Sent Open".

The editor's discussion:

4. Still on round 2, press "Add" on "Review Tasks & Discussions". Type
   "pllr1209j editor question" in "Name", tick Paul Hudson (OMP: Adela
   Gallego) under "Participants", type "Please look at figure 2
   again." in the message box and press "Save".

The reviewer's discussion (OJS):

5. Sign in as `phudson`, open the review request of submission 7,
   press "Accept Review, Continue to Step #2", then "Continue to Step
   #3".
6. Press "Add" on "Review Tasks & Discussions". Type "pllr1209j
   reviewer question" in "Name", tick Daniel Barnes, type "A question
   about the round 2 files." in the message box and press "Save".

**Expected**: each discussion saves and is listed under "In progress".
It holds one reviewer and the editors, so it discloses no reviewer to
another reviewer or to the author.

**Observed**: "Save" is refused in steps 4 and 6 on OJS and in step 4
on OMP, and the window stays open, with this under "Participants":

```
Cannot disclose the identity of reviewers in the task/discussion.
```

The request answers:

```
POST /index.php/publicknowledge/api/v1/submissions/7/tasks
422 {"participants":["Cannot disclose the identity of reviewers in the task/discussion."]}
```

In step 6 the reviewer's window lists them as "Paul Hudson (phudson)
(Me) Reviewer Round 1 - Anonymous Reviewer/Anonymous Author, Round 2 -
Open". On 3.5, the same steps through the stage's "Discussions" list
("Add discussion", "Subject", "Message", "OK") save both discussions
on OJS and the editor's on OMP.

## Cause

`EditTask::rules()` (pkp-lib
`api/v1/submissions/tasks/formRequests/EditTask.php`, the anonymity
closure on `participants`; `AddTask` inherits it) loops over the
submission's review assignments and, for each one whose reviewer is a
participant, sets `$blindedReviewerIds[$reviewerId] = true` when its
method is "Anonymous Reviewer/Anonymous Author" or "Anonymous
Reviewer/Disclosed Author", and `$nonBlindedReviewerIds[$reviewerId] = true`
otherwise. The lists are keyed by reviewer (since 8fb92743be,
`pkp/pkp-lib#12359`), but a reviewer with one assignment of each kind
lands in both, in whichever order the assignments come.

The check that follows, added by ad12812c58 so that an anonymous
reviewer never shares an item with an open one, reads the two lists as
two different people:

```php
if (count($blindedReviewerIds) > 1 || !empty($nonBlindedReviewerIds)) {
    return $fail(__('submission.task.validation.error.reviewer.anonymous'));
}
```

So one reviewer is refused as "another reviewer" of themselves.
Nothing removes a reviewer from the open list when they are also in
the anonymous one.

Reach:

- Adding and editing an item, discussions and tasks alike: the closure
  runs on every save that sends `participants`, and the "Edit" window
  always sends them, so editing an item that already includes the
  reviewer (even a rename) is refused the same way. Reading the item,
  replying (`AddNote`), and closing, reopening or starting it run no
  such check (code).
- The collector is filtered by submission only, so declined and
  cancelled requests count, and the assignments of every stage count:
  on OMP an internal review and an external review of one reviewer
  under different types trip it with a single round each (code).
- Editors and the reviewer meet it (walked, OJS; editors on OMP). The
  Author is refused either way, since the reviewer has an anonymous
  review (code; the fix keeps that).
- 3.5, 3.4 and 3.3 do not have it: `QueryForm::validate()` marks each
  participant blind once if any of their assignments in the query's
  stage is not open, and counts people, not assignments (code; walked
  on 3.5).

## Proposed fix

Treat a reviewer as anonymous when any of their reviews of the
submission is anonymous, and take them out of the open list before
counting, so that the "another reviewer" check counts people:

```diff
                     if (empty($blindedReviewerIds)) {
                         return true;
                     }
 
+                    // A reviewer with an anonymous review of the submission counts as anonymous, whatever their other reviews
+                    $nonBlindedReviewerIds = array_diff_key($nonBlindedReviewerIds, $blindedReviewerIds);
+
                     // Don't disclose anonymous reviewer to other reviewers
                     if (count($blindedReviewerIds) > 1 || !empty($nonBlindedReviewerIds)) {
```

([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/reviewer-two-review-types-discussion-refused/fix.diff),
`lib/pkp`.) It takes 3.5's per-person rule from
`QueryForm::validate()` (a participant with any anonymous assignment
is one anonymous reviewer), and it keeps what ad12812c58 was for: an
anonymous reviewer still shares an item with no second reviewer, open
or not, and with no author. As on 3.5, a declined or cancelled
anonymous request still makes the reviewer count as anonymous.

It does not take 3.5's stage limit (3.5 reads only the assignments of
the query's own stage). So on OMP a reviewer who is anonymous in
external review counts as anonymous in an internal-review item too,
where 3.5 judged by the internal-review assignment alone. That keeps
how `main` reads assignments today, and it is the cautious choice, so
I recommend the fix as it stands. Whether a press should judge each
review stage on its own is a question for the developer.

Tried on `main`, OJS and OMP. With the fix, the walk's discussions
save and are listed (steps 4 and 6). The control cases, the items that
must stay refused, stay refused with the fix in and out:

- OJS submission 10: Aisla McCrae re-asked under "Open" on round 2,
  with Adela Gallego, and with the author John Novak.
- OMP submission 16: Adela Gallego re-asked under "Open" on round 2,
  with the author Michael Power.

**Alternatives**

- Judge each reviewer by their latest round's review type only. That
  would let the author into an item with a reviewer whose earlier
  anonymous review the author has read, and `pkp/pkp-lib#12880` asks
  the same question for the Author's list; it is a product decision,
  not this fix.
- Add 3.5's stage limit as well (`filterByStageId()` on the collector,
  as `EditorialTaskController::getReviewers()` does). It changes only
  OMP, where a reviewer's other review stage would stop counting.
  Alone, without the change above, it would leave the fault for two
  rounds of one stage.

**What goes with it**

- No stored data to repair; the API answers 200 where it answered 422.
- No backport: 3.5 and older do not have the fault.
- Guard: the e2e scenario here (a Planned item in the Tasks &
  Discussions spec's review-stage scenario, the steps above). A unit
  test of `EditTask` would need fixtures built for it: lib/pkp `tests/`
  has none for `EditTask` or `AddTask`, and `rules()` reads the route,
  `EditorialTask::find()`, `Repo` and `StageAssignment`.

Small: one line in one pkp-lib form request, tried, with the e2e
scenario as its guard; a unit test with its own fixtures would make it
medium.

## Evidence

- Kept script:
  [shared/playwright/checks/issues/reviewer-two-review-types-discussion-refused/walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/reviewer-two-review-types-discussion-refused/walk.js)
  with its `lib.js`; its header says how to run the walk, the control
  cases and the 3.5 walk on an install freshly loaded with the default
  dataset. It opens each workflow by its address
  (`dashboard/editorial?workflowSubmissionId=<id>`) rather than from
  the list. PHP 8.3, PostgreSQL; nothing here depends on the database.
  Datasets pkp/datasets 0ffd2c0c.
- main (ojs a3b42f6959, omp 7f411086e3; lib/pkp 2aa65595d9 in OJS,
  ec9b4fe8c2 in OMP, `EditTask.php` identical): steps 1–4 walked on
  OJS and OMP, 5–6 on OJS. The OMP reviewer's side was not walked: a
  reviewer is offered only the editors assigned to the stage, and none
  is assigned to submission 16, so the reviewer's "Add" offers only
  themselves; the same closure decides it. No server error, no page
  error.
- Fix trial on `main`, OJS and OMP, with `bin/try-fix.js` applying and
  reverting the diff. With the fix in, the author control case is
  refused with "Cannot allow participation of authors together with
  reviewers in a task/discussion during anonymous reviews."; with it
  out, with "Cannot disclose the identity of reviewers in the
  task/discussion.".
- 3.5 (ojs de74352074, omp f9910f58ef; lib/pkp ce61febf00): walked.
  Code read: `QueryForm::validate()`
  (`controllers/grid/queries/form/QueryForm.php`).
- 3.4 and 3.3, code only: lib/pkp `origin/stable-3_4_0` c0bff44f51 and
  `origin/stable-3_3_0` 1b0700cb7f, `QueryForm::validate()` (3.3:
  `QueryForm.inc.php`), the same per-person count as 3.5; neither
  carries ad12812c58 nor the tasks API.
- Code reads on main for the reach: `EditorialTaskController`
  (`editTask()` takes `EditTask`, `addNote()` takes `AddNote`, which
  has no anonymity check; `closeTask()`, `openTask()`, `startTask()`
  take a plain request), and `reviewAssignment\Collector`, whose
  declined and cancelled conditions apply only under its own filters.
- Introduced: blame of the check's line in `EditTask.php` on main gives
  ad12812c58 (PR `pkp/pkp-lib#12218`, merged 2026-01-22 into `main`;
  also on `ore`). Before it the check was
  `count($blindedReviewerIds) > 1` (4b9c8326c8), which a reviewer
  with one anonymous and one open assignment passed.
- Upstream search 2026-12-09 (pkp/pkp-lib, pkp/ojs, pkp/omp,
  pkp/ui-library; the refusal's words, `nonBlindedReviewerIds`,
  `EditTask`): the fault was first noted in a comment on
  `pkp/pkp-lib#11923` (closed), which led to `pkp/pkp-lib#13045`.
  `pkp/pkp-lib#12880` (open) is about which reviewers the Author is
  offered in the same mixed state, another fault.
- Read in the code, not walked: changing the new review's type
  to anonymous lets the discussion save (all assignments anonymous,
  one reviewer); an open review first and an anonymous one later trips
  the check the same way; an edit of an item that already includes the
  reviewer is refused.
