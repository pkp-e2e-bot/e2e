# "Return to Done" ends on an "Error" window for a published submission returned to a stage before Production

- **Severity** medium
- **Effort** small
- **Kind** regression
- **Affects**
  - main: OJS, OMP
  - 3.5: none (no Done stage)
  - 3.4: none (code; no Done stage)
  - 3.3: none (code; no Done stage)
  - ore: OJS (code)
- **Introduced** `pkp/pkp-lib#13804` for `pkp/pkp-lib#13803` · [e9d749cb30](https://github.com/pkp/pkp-lib/commit/e9d749cb3057817a84a2019b37cddedd7dec05b2) · 2026-11-13 · Erik Hanson (ewhanson)
- **Upstream** `pkp/pkp-lib#13893` (open), this report's origin; no pull request names it
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13893`
- **Checked** 2026-12-07, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

An editor publishes a submission while it is still in Copyediting,
presses "Return to Workflow", and the submission goes back to
Copyediting with "Return to Done" offered in its header. Pressing
"Return to Done" and "Confirm" opens an "Error" window reading "The
submission is not at the appropriate stage of the workflow to take this
decision.", and the submission stays where it is. A submission published from the Submission or Review stage
fails the same way; one published from Production goes back and forth
without trouble.

The published item stays published but sits among the active
submissions until the editor finds the way round below. Only the
unreleased 3.6 code has the Done stage, so no released version is
affected: `main`, and `ore`, the branch of OJS the ORE project runs
ahead of 3.6 (pkp has no such branch for OMP).

## Impact

- **Lost**: no stored data; the editor's action does not happen.
- **Who**: editors and managers of a journal or press, on a submission
  published before Production and then returned to the workflow. A
  preprint server always returns to Production, so it does not meet
  this.
- **Way round**: from Copyediting, "Send To Production" (whose first
  page offers to email the author), then "Return to Done" works; it
  costs a decision the submission did not need.

Medium, not low: the action itself never succeeds from that stage, and
the way round adds a decision to the record, so the task is not done as
asked; it would be higher if publishing before Production were the
usual path.

## Steps to reproduce

Preconditions: PKP's default test dataset for `main` (OJS or OMP).

1. Sign in as `dbarnes` (password `dbarnesdbarnes`).
2. Open submission 19, "Finocchiaro: Arguments About Arguments"
   (Copyediting). [OMP: book 7, "Accessible Elements: Teaching Science
   Online and at a Distance", also in Copyediting.]
3. In the side menu, "Publication" › "Title & Abstract"; press
   "Schedule For Publication". [OMP: "Publish".]
4. In "Review Publishing Details" choose "Assign To Current/Back
   Issue" and "Vol. 1 No. 2 (2014)", press "Confirm", then "Publish"
   in the window reading "All publication requirements have been met.
   This will be published immediately in Vol. 1 No. 2 (2014)." [OMP:
   no issue; the one window's "Publish".] The stage bubble reads
   "Published" and the header offers "Return to Workflow".
5. Press "Return to Workflow", then "Confirm". The bubble reads
   "Copyediting" and the header offers "Return to Done".
6. Press "Return to Done"; the dialog reads "Return this submission to
   the Done stage."; press "Confirm".

**Expected**: the bubble reads "Published" again, the header offers
"Return to Workflow", and the Activity Log gains "Daniel Barnes
returned this submission to the Done stage."

**Observed**: an "Error" window opens:

```
Error
The submission is not at the appropriate stage of the workflow to take this decision.
OK
```

After "OK" the bubble still reads "Copyediting" and the header still
offers "Return to Done", also after a reload. The request behind
"Confirm":

```
POST /index.php/publicknowledge/api/v1/submissions/19/returnToDone
401 {"error":"editor.submission.workflowDecision.invalidStage","errorMessage":"The submission is not at the appropriate stage of the workflow to take this decision."}
```

(401 is what the API answers for any refused authorization policy.)

Control: the same two buttons on a submission published from
Production (OJS 17, OMP 14, OPS 12 in the dataset) return it to
Production and back to Done without an error.

## Cause

`PKPSubmissionController::authorize()`
(`lib/pkp/api/v1/submissions/PKPSubmissionController.php`, line 430)
guards the `returnToDone` route with
`DecisionWritePolicy($request, $args, Decision::RETURN_TO_DONE, …)`.
That policy bundles four checks (`ContextRequiredPolicy` from its
parent `ContextPolicy`, `DecisionTypeRequiredPolicy`,
`DecisionStageValidPolicy`, `DecisionAllowedPolicy`), and one of them,
`DecisionStageValidPolicy::effect()`, permits a decision only when the
submission's `stageId` equals the decision type's `getStageId()`.
`ReturnToDone::getStageId()` returns `WORKFLOW_STAGE_ID_PRODUCTION`
(`classes/decision/types/ReturnToDone.php`, line 36), so the request is
refused, with `editor.submission.workflowDecision.invalidStage`, in
every stage but Production.

The rest of the feature expects the opposite. When a version of record
is published, `ApplyDoneWorkflowStage` records `MOVE_TO_DONE` with the
stage the submission was in, and `ReturnToWorkflow::getNewStageId()`
returns it there. The apps' `getAvailableEditorialDecisions()` offer
`ReturnToDone` "in any active stage" (OJS and OMP
`classes/submission/maps/Schema.php`), and the controller's own
docblock for `returnToDone()` says it "Bypasses
DecisionStageValidPolicy so it can be called from any active stage";
the method itself checks that the submission is not in Done, has been
in Done before, and has a published version.

The Done stage and the route came with
[d52aa4c84b](https://github.com/pkp/pkp-lib/commit/d52aa4c84b740ec537b13141f88401e8d2e4cdc4)
(PR `pkp/pkp-lib#12881` for `pkp/pkp-lib#12799`), which guarded the
route with `DecisionAllowedPolicy` alone. That policy reads the
decision type from the authorized context, which nothing had put
there. For an editor assigned to the stage it called `getDecision()`
on that null, a PHP error that `PolicyAuthorizer` catches and answers
as a 401 refusal (`pkp/pkp-lib#13803`). e9d749cb30 fixed that by
switching to the whole `DecisionWritePolicy`, which supplies the
decision type through `DecisionTypeRequiredPolicy` but also brings
`DecisionStageValidPolicy` in. Before it, a manager not assigned to
the submission could return it to Done from any stage (read in the
code); since it, the action works only from Production.

Reach:

- OJS and OMP, every role the button is offered to, on a submission
  published from the Submission, Review or Copyediting stage: walked
  from Copyediting on both; the Submission and Review stages read in
  the code (the same route and stage check, and the apps offer the
  button there too).
- OPS: a preprint is published from Production and returns there, so
  "Return to Done" is never refused this way (walked: preprint 12).
- `DecisionWritePolicy` is also used by `addDecision` and the decision
  pages (`pages/decision/DecisionHandler.php`); there the stage check
  is right, since those decisions belong to one stage (code).

## Proposed fix

In `PKPSubmissionController::authorize()`, guard `returnToDone` with
the two parts of `DecisionWritePolicy` it needs, leaving out the stage
check, as the method's docblock intends
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/return-to-done-other-stage-refused/fix.diff)):

```diff
         if ($actionName === 'returnToDone') {
             $this->addPolicy(new SubmissionCompletePolicy($request, $args));
-            $this->addPolicy(new DecisionWritePolicy($request, $args, Decision::RETURN_TO_DONE, $request->getUser()));
+            $this->addPolicy(new DecisionTypeRequiredPolicy($request, $args, Decision::RETURN_TO_DONE));
+            $this->addPolicy(new DecisionAllowedPolicy($request->getUser()));
         }
```

with `use` lines for `PKP\security\authorization\internal\DecisionAllowedPolicy`
and `…\DecisionTypeRequiredPolicy`. It keeps what e9d749cb30 was for:
the decision type is in the authorized context, so an assigned editor
passes `DecisionAllowedPolicy`, and a recommending or unassigned
section editor is still refused by it. The fourth check,
`ContextRequiredPolicy`, is already on the route through
`ContextAccessPolicy`, which extends the same `ContextPolicy`.
`returnToDone()` already rejects a submission in Done, never in Done
before, or without a published version.

Tried on `main`: with the fix in, the Steps end as Expected on OJS and
OMP (the bubble reads "Published", the Activity Log gains the line);
the control, a submission published from Production, goes to
Production and back to Done on all three apps with the fix in and out.

**Alternatives**:

- Make `ReturnToDone::getStageId()` follow the submission's stage: it
  takes no submission, and other code reads it as the decision's one
  stage.
- Teach `DecisionStageValidPolicy` an exception for this decision (or
  a nullable `getStageId()` it treats specially): a change to a policy
  every decision passes through, for one endpoint that already checks
  its own eligibility.

**What goes with it**:

- No stored data to repair: submissions left in a stage by the refusal
  can be returned to Done once the fix is in.
- `ore` carries the same line (pkp-lib 1a48c2f5b9, the cherry-pick of
  e9d749cb30 to `ore`), at line 427 there, so the same change applies
  with an offset. 3.5 and older have no Done stage.
- The guard: a test of the `returnToDone` route for a submission last
  moved to Done from Copyediting, and in the e2e suite the round
  trip of a submission published from Copyediting (spec U24, Rule
  18b).

Small: two policies in one method of one controller, plus a test.

## Evidence

- Kept script:
  [walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/return-to-done-other-stage-refused/walk.js)
  (helpers in `lib.js` beside it) takes Steps 1–6 on OJS and OMP; on
  OPS it records that there is no stage before Production. `NB=1` is
  the control (OJS 17, OMP 14, OPS 12: "Return to Workflow", then
  "Return to Done"); `WAY=1` takes Steps 1–5, then "Send To Production"
  through "Record Decision", then "Return to Done". Run on a dataset
  install:
  `PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/return-to-done-other-stage-refused/walk.js`,
  with `PKP_E2E_LINE=stable-3_5_0` in front for 3.5.
- The fix trial: `fix.diff` applied to each app root (OJS, OMP, OPS),
  the walk, the walk with `NB=1`, the diff reverted, then `NB=1` again.
- Tips walked (PostgreSQL, PHP 8.3, the dataset reloaded before each
  walk): `main` OJS baf7bfcec1, OMP 8ce492d9b, OPS 8302ec2302, pkp-lib
  33a47e07db, ui-library 45fea10b; `stable-3_5_0` OJS 2a8ff45160, OMP
  a8787f4f6, OPS 92278a87ad, pkp-lib c9944f479a, ui-library da8eeb50.
  On 3.5 the item publishes from Copyediting and the header offers
  neither "Return to Workflow" nor "Return to Done" (OJS 19, OMP 7);
  3.5's pkp-lib has no `ReturnToDone` and no `returnToDone` route.
- 3.4 and 3.3 (lib/pkp `origin/stable-3_4_0` c0bff44f51 and
  `origin/stable-3_3_0` 1b0700cb7f; apps `upstream/` OJS 792fe5d38b and
  51f4b53f37, OMP a8de4e90f and 3dac4736c, OPS 145015da42 and
  d9d32f946c): no `ReturnToDone` class, no `returnToDone` route, no Done
  stage.
- ore (`checkouts/ore/ojs` 785159b026, pkp-lib 37093c3bed, read only):
  `authorize()` holds the same `DecisionWritePolicy` line (pkp-lib
  1a48c2f5b9, `pkp/pkp-lib#13809`, merged into `ore` 2026-11-13).
- Introduced: `git blame` on line 430 names e9d749cb30; the GitHub
  API's `commits/<sha>/pulls` names `pkp/pkp-lib#13804` (main, merged
  2026-11-13) for it and `pkp/pkp-lib#12881` (main, merged 2026-06-29)
  for d52aa4c84b, whose commit message names `pkp/pkp-lib#12799`. The
  #13803 symptom before e9d749cb30 is read in the code:
  `DecisionAllowedPolicy::effect()` calls `$decisionType->getDecision()`
  on a null for a user with a stage assignment, and
  `PolicyAuthorizer::handle()` catches the error and answers 401 with
  the last authorization message. That a manager not
  assigned to the submission could return it to Done from Copyediting
  before e9d749cb30 is read in the code
  (`DecisionAllowedPolicy::effect()`'s branch for a user with no stage
  assignment does not read the decision type), not walked.
- Not driven: a return to the Submission or Review stage (the same
  route and check; read in the code); a recommending or unassigned
  section editor sending the request with the fix in (the screens do
  not offer them the button; `DecisionAllowedPolicy` is unchanged);
  unpublishing and publishing again as a way round.
- Tracker search 2026-12-07 (pkp/pkp-lib, pkp/ojs, pkp/ui-library:
  "Return to Done", `returnToDone`, `invalidStage`,
  `DecisionStageValidPolicy`): only `pkp/pkp-lib#13893` itself, and
  `pkp/pkp-lib#13803` with its PRs, the earlier fault the introducing
  change fixed.
