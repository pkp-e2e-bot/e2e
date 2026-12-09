# After an upgrade from 3.4, editors cannot open a submission the Native XML plugin imported into a review stage

- **Severity** medium
- **Effort** medium
- **Kind** regression
- **Crash** both
- **Affects**
  - main: OJS, OMP
  - 3.5: OJS, OMP
  - 3.4: none (code; the workflow opens without the round)
  - 3.3: none (code; the workflow opens without the round)
- **Introduced** `pkp/omp#1738` and `pkp/ojs#4484` for
  `pkp/pkp-lib#10537` ·
  [62cd8e9f5](https://github.com/pkp/omp/commit/62cd8e9f5587e4918fd080b99175296cd82ca06b)
  (OMP),
  [3f8fd1fa10](https://github.com/pkp/ojs/commit/3f8fd1fa10abb3166f0f971cf717ebceb85c951b)
  (OJS) · 2024-10-26 (merged) · Taslan Graham (taslangraham)
- **Upstream** pkp/pkp-lib#13728 (open), this report's origin; no pull
  request names it
- **Tracked in**
  [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md),
  row `#13728`
- **Checked** 2026-12-09, each branch's tip (the commits in Evidence)
- **Model** claude-mythos-5-2

## Summary

The server and the page's script both fail. After an install is
upgraded from 3.4 or 3.3, an editor who presses "View" on a submission
that the Native XML plugin imported while it was in a review stage gets
an empty workflow window and a dialog reading "Error", "Call to a member
function getId() on null". On the Dashboard that submission's "Stage"
and "Editorial activity" cells are empty.

The editors can no longer reach the submission, and no screen repairs
it.

It needs a submission imported into Review (a journal) or into Internal
or External Review (a press) on 3.4 or 3.3. That import creates no
review round for the submission. On 3.4 the submission still opens, but
its review stage offers no decision, no reviewer and no new round, so
it has no round when the upgrade runs, and the upgrade creates none. A
submission imported on 3.5 or later gets its round at the import.

## Impact

- **Lost** Nothing stored is lost. The editors lose their access to the
  submission: on 3.4 they could still open it and use its participants,
  files and discussions, and after the upgrade it does not open.
- **Who** The managers and editors of a journal or press that imported
  submissions in a review stage on 3.4 or 3.3, for every such import.
  The pkp-lib issue reports it from a press upgraded from 3.3 to 3.5.
  The author is not hit: the import assigns no participants, so the
  submission is in no author's list.
- **Way round** None on screen. One row added to the database, round 1
  for the submission's review stage, repairs it: the submission then
  opens on "Round 1" and offers the decisions and "Add Reviewer" of a
  submission just sent to review.

Medium: only submissions the Native XML plugin imported while they were
in a review stage are hit, a narrow input, and their review could not
go on before the upgrade either.

## Steps to reproduce

The state is written only by the import of 3.4 and 3.3, so the steps
start on a 3.4 install and upgrade it. They name a press; the journal's
words and numbers are in brackets.

Preconditions:

- A 3.4 install loaded with PKP's default test dataset for
  `stable-3_4_0` (pkp/datasets, the commit of 2026-12-08). It was walked
  on PHP 8.2; 3.4's own tests run on PHP 8.1 to 8.3.
- An install of the version under test (`main` or `stable-3_5_0`), with
  its own `config.inc.php`.

On the 3.4 install:

1. Sign in as `dbarnes` and open Tools › "Import/Export" › "Native XML
   Plugin".
2. On the "Export" tab [OJS: "Export Articles"], tick submission 9,
   "Enabling Openness: The future of the information society in Latin
   America and the Caribbean" (Internal Review), submission 15,
   "Expansive Discourses: Urban Sprawl in Calgary, 1945-1978" (External
   Review), and submission 1, "The ABCs of Human Survival: A Paradigm for
   Global Citizenship" (Copyediting). [OJS: 7, "Developing efficacy
   beliefs in the classroom" (Review), and 3, "The Facets Of Job
   Satisfaction: A Nine-Nation Comparative Study Of Construct
   Equivalence" (Copyediting).]
3. Press "Export Submissions" [OJS: "Export Articles"], then "Download
   Exported File".
4. On the "Import" tab, upload the downloaded file and press "Import".
   The results read "The import completed successfully." and list the
   new submissions: "18" (the copy of 15, External Review), "19" (the
   copy of 9, Internal Review) and "20" (the copy of 1, Copyediting).
   [OJS: "20" (the copy of 7, Review) and "21" (the copy of 3,
   Copyediting).] Under the list the results also print "Warnings
   encountered:" with "Unknown element sequence" [OJS: "Errors
   occured:" with "The issue identification element is missing for the
   article …"]; both come with a successful import.

The upgrade:

5. Point the `config.inc.php` of the install of the version under test
   at the 3.4 install's database and files directory (or at a copy of
   both), and run `php tools/upgrade.php upgrade` there. It ends with
   "Successfully upgraded to version 3.6.0.0" (3.5: "3.5.0.7").

On the upgraded install:

6. Sign in as `dbarnes` and open the Dashboard's "Active submissions".
7. Press "View" on submission 19, then on 18. [OJS: on 20.]

**Expected** Each copy's row reads "Internal Review (Round 1)"
("External Review (Round 1)" for 18, "Review (Round 1)" on OJS) under
"Stage" and "Assign Reviewers" under "Editorial activity", and "View"
opens the workflow on "Round 1" with the status "Waiting for reviewers
to be assigned."

**Observed** (`main` and 3.5, OJS and OMP alike) In step 6 the rows of
the copies in a review stage have nothing under "Stage" and nothing
under "Editorial activity", and the browser console shows:

```
TypeError: Cannot read properties of undefined (reading 'round')
TypeError: Cannot read properties of null (reading 'statusId')
```

In step 7 the workflow window opens with only the submission's number
and author in its header, and over it a dialog titled "Error" with the
text "Call to a member function getId() on null" and an "OK" button.
The request behind it:

```
GET /index.php/publicknowledge/api/v1/submissions/19
500 {"error":"Call to a member function getId() on null"}
```

The server log for that request, submission 19 on a press (`main`, PHP
8.3):

```
production.ERROR: Call to a member function getId() on null {"exception":"[object] (Error(code: 0): Call to a member function getId() on null at …/classes/submission/maps/Schema.php:225)
```

For submission 18 the log names line 246 of the same file, and for a
journal's submission 20 line 163 of the journal's file of that name.

Control: submission 9 [OJS: 7], which copy 19 [OJS: 20] was exported
from, reads "Internal Review (Round 1)" [OJS: "Review (Round 1)"] in the
list and opens. Copy 20 [OJS: 21], imported in Copyediting with no
review round, reads "Copyediting" in the list and opens too.

## Cause

On 3.4 and 3.3, `NativeXmlSubmissionFilter::handleElement()` sets the
submission's `stageId` from the file's `stage` attribute and creates no
row in `review_rounds`. An editorial decision that moves a submission
into a review stage does create round 1 when the stage has none
(`DecisionType::runAdditionalActions()`). `pkp/pkp-lib#10697` (for
`pkp/pkp-lib#10606`,
[5d4345dbda](https://github.com/pkp/pkp-lib/commit/5d4345dbda20a834e6f9a135dd4a52e4b3f9bfc2),
in 3.5.0 and `main`) added `createReviewRound()` to that filter, so an
import on 3.5 or `main` gets its round. Nothing repairs the earlier
imports: no migration of the 3.5 or the 3.6 upgrade inserts into
`review_rounds`, and the 3.4 and 3.3 branches still carry the old
filter.

On 3.4 and 3.3 such a submission opens and stays without its round. The
review tab (`templates/controllers/tab/workflow/review.tpl`) draws the
round tabs, which hold the reviewers and the decisions, and the "New
Review Round" link only when the stage has a round. Without one it
prints "The review process has not yet been initiated." and nothing
else.

3.5 added code that takes the round for granted. The workflow loads the
submission through `GET submissions/{id}`, whose full map carries
`availableEditorialDecisions`. For a user who may record a decision on
the active stage, `APP\submission\maps\Schema::getAvailableEditorialDecisions()`
asks `ReviewRoundDAO::getLastReviewRoundBySubmissionId()` for the
stage's last round and calls `getId()` on the answer, which is null
here: `classes/submission/maps/Schema.php` line 163 in OJS, lines 225
(Internal Review) and 246 (External Review) in OMP. `pkp/pkp-lib#10537`
brought the method in.

The Dashboard's list request succeeds, because the list's properties
leave out `availableEditorialDecisions`: the server returns the copies
with the other submissions. Their rows then fail in the browser, where
ui-library reads the round without a null check in three places:

- `getExtendedStageLabel()` in `src/composables/useSubmission.js` reads
  `rounds[rounds.length - 1].round`. The Dashboard's "Stage" cell calls
  it, and so does the workflow window for the stage label beside the
  title (`workflowStore.js`).
- `getEditorialActivityForEditorialDashboard()` in
  `src/pages/dashboard/composables/useDashboardConfigEditorialActivity.js`
  reads `activeRound.statusId` of the null that
  `getCurrentReviewRound()` returns, for the "Editorial activity" cell.
- `getEditorialActivityForMySubmissions()` in the same file reads it the
  same way for an author's "My Submissions" list.

Reach:

- OJS in Review, OMP in Internal Review and in External Review (on
  screen, `main` and 3.5).
- A preprint server has no review stage (code).
- Any submission whose `stage_id` is a review stage with no round for
  that stage fails the same way, whatever wrote it; the import is the
  only writer found (code).
- A submission imported past review, with no round at all, is not
  touched: no reader asks for the round of a stage that is not active
  (on screen, copy 20 [OJS: 21]).
- A user who may not record a decision on the stage (an assistant, a
  manager whose role only recommends, an author) gets the submission
  from the server, because `getAvailableEditorialDecisions()` returns
  before it reads the round. The workflow window then runs
  `getExtendedStageLabel()` for them (code).
- The import assigns no participants, so no author has the copy in "My
  Submissions" (on screen: no `stage_assignments` row). An author whom
  an editor added on 3.4, where the "Participants" list still works,
  would meet the third read above (code).
- `NewExternalReviewRound::runAdditionalActions()` reads
  `$reviewRound->getRound()` of the same last round, so a "New Review
  Round" decision on such a submission would fail too (code).

## Proposed fix

Repair the data in an upgrade migration: give each submission that sits
in a review stage without a round for that stage a round 1 with the
status `REVIEW_ROUND_STATUS_PENDING_REVIEWERS`, as `createReviewRound()`
builds for a new import. The code that stores submissions is the right
place for the round, and the import, the one place that left it out,
is fixed. Once the stored submissions have their round, none of the
code that reads it needs to change: `getAvailableEditorialDecisions()`,
the three ui-library reads and the "New Review Round" decision all find
it.

[fix-omp.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/native-import-in-review-unopenable-after-upgrade/fix-omp.diff)
and
[fix-ojs.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/native-import-in-review-unopenable-after-upgrade/fix-ojs.diff)
add `PKP\migration\upgrade\v3_5_0\I13728_AddMissingReviewRounds` to
pkp-lib and one line to each app's `dbscripts/xml/upgrade.xml`. Its
`up()`:

```php
DB::table('review_rounds')->insertUsing(
    ['submission_id', 'stage_id', 'round', 'status'],
    DB::table('submissions AS s')
        ->whereIn('s.stage_id', [2, 3]) // WORKFLOW_STAGE_ID_INTERNAL_REVIEW, WORKFLOW_STAGE_ID_EXTERNAL_REVIEW
        ->whereNotExists(
            fn (Builder $query) => $query
                ->from('review_rounds AS rr')
                ->whereColumn('rr.submission_id', '=', 's.submission_id')
                ->whereColumn('rr.stage_id', '=', 's.stage_id')
        )
        ->select(['s.submission_id', 's.stage_id', DB::raw('1'), DB::raw((string) self::REVIEW_ROUND_STATUS_PENDING_REVIEWERS)])
);
```

The constant is 6, the value of
`ReviewRound::REVIEW_ROUND_STATUS_PENDING_REVIEWERS`.

It is a data repair listed on both branches, as pkp-lib's
`v3_5_0\I12133_FixCategorySort` and OMP's own
`v3_5_0\I13617_FixSeriesSort` are.

On `main` the line must stay before
`I11913_AssociatePublicationsWithReviewRounds` in the
`3.3.0.0`–`3.5.9.9` block. That migration adds
`review_rounds.publication_id`, fills it for every round and leaves it
NOT NULL with a foreign key until
`I12800_ReviewPublicationAssociationNullable`, and the insert names no
`publication_id`. Listed between the two, the insert would fail and
stop the upgrade; listed after `I12800`, the new rounds would have no
publication. One choice comes with this place: `I11913` gives every
round the submission's oldest publication, where `createReviewRound()`
on `main` uses the current one. The two differ only for an import with
more than one version.

Tried on `main` and on 3.5, OJS and OMP, each on the upgrade from 3.4.
With the diffs applied the upgrade gives copies 18 and 19 [OJS: 20]
their round, and the steps show the Expected above with no failed
request and no script error. The fix reaches nothing else: with it and
without it every other submission has the same rounds after the
upgrade, copy 20 [OJS: 21] in Copyediting still has none and opens, and
submission 9 [OJS: 7] opens on its own round 1.

**Alternatives**

- Null checks in the readers instead: `getAvailableEditorialDecisions()`
  of both apps and the three ui-library reads, four files in three
  repositories. The window would open, but on a review stage that
  cannot be used: the workflow's menu builds one review entry per round
  (`getReviewItems()` in `useWorkflowNavigationConfigOJS.js`, which
  OMP's menu calls too), so the stage has no entry, and the "New Review
  Round" decision reads the same missing round. Worth adding as
  hardening beside the migration, not instead of it. Not tried.
- The row inserted by hand, per install: it repairs one site and leaves
  the rest.

**What goes with it**

- 3.5:
  [fix-3_5-omp.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/native-import-in-review-unopenable-after-upgrade/fix-3_5-omp.diff)
  and
  [fix-3_5-ojs.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/native-import-in-review-unopenable-after-upgrade/fix-3_5-ojs.diff)
  add the same class and list it twice in `stable-3_5_0`'s descriptor,
  each time after `I13778_RepairRenamedLocaleDefaults`, the last
  migration of the block: in the `3.1.0.0`–`3.4.9.9` block, for upgrades
  from 3.4 and 3.3, and in the `3.5.0.0`–`3.5.0.99` block, for installs
  already on 3.5, where the issue was reported. Nothing on 3.5
  constrains the place: its `review_rounds` has no `publication_id`.
  The trial ran the first block. The second was not run: the upgrade
  tool only runs on a database older than the code, and the branch's
  tip is still 3.5.0.7.
- The insert adds nothing on a second run, so an install that got it on
  3.5 loses nothing when `main`'s upgrade runs it again.
- No stored data beyond the missing rows is wrong, and no API or hook
  changes.
- No test is proposed for PKP's suites. Their scheduled upgrade tests
  run the upgrade on the stored datasets, and the 3.4 dataset holds no
  such import: every submission it has in a review stage has its round.
  The check is the script in Evidence, which imports on 3.4, upgrades
  and opens the copies.
- No change is proposed on the 3.4 and 3.3 branches.

Medium: one new migration in pkp-lib and a descriptor line in two apps,
on two branches.

## Evidence

- Kept script:
  [walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/native-import-in-review-unopenable-after-upgrade/walk.js)
  with its `lib.js`. Steps 1 to 4 run on a `stable-3_4_0` dataset
  install and keep that install (database and files):
  `PKP_E2E_LINE=stable-3_4_0 PROBE_FEATURE=<3.4 dataset fleet feature> PROBE_AGENT=<id> node bin/probe.js ojs,omp shared/playwright/checks/issues/native-import-in-review-unopenable-after-upgrade/walk.js import34`.
  Steps 5 to 7 run on a dataset install of the version under test
  (`PKP_E2E_LINE=stable-3_5_0` in front for 3.5):
  `PROBE_FEATURE=<dataset fleet feature> PROBE_AGENT=<id> node bin/probe.js ojs,omp shared/playwright/checks/issues/native-import-in-review-unopenable-after-upgrade/walk.js`.
  The neighbour check is the same command with `nb` at the end, and
  `look34` at the end (on the 3.4 install) opens the copies' workflow
  pages on 3.4 and reads each stage tab.
- Step 5 as walked: the script copies the kept 3.4 database
  (`pg_dump`, `pg_restore`) and files directory into the test install
  of the version under test, whose config is that version's dataset
  `config.inc.php`, and runs `php tools/upgrade.php upgrade` there.
  Both upgrades started from 3.4.0.13 and ended with exit 0. Switching
  the 3.4 tree itself to the new branch was not walked.
- Walked 2026-12-09 on PostgreSQL: `main` and 3.5 on PHP 8.3, the 3.4
  install of steps 1 to 4 on PHP 8.2. The fault is a missing row, not a
  database behaviour; MySQL not checked, for the fault or for the
  migration's insert.
- Tips. `main`: ojs 67511606bb (pkp-lib fdc4d352a9, ui-library
  285b8d8f), omp adc1dc6a7 (pkp-lib 35856bd380, ui-library 285b8d8f).
  `stable-3_5_0`: ojs de74352074, omp 9728fe15e (pkp-lib ce61febf00,
  ui-library da8eeb50). `stable-3_4_0`: ojs 792fe5d38b, omp a8de4e90f
  (pkp-lib c0bff44f51). Datasets: pkp/datasets 4442b7e2 (2026-12-08).
- After the import on 3.4 the database held the copies with `stage_id`
  3, 2 and 4 [OJS: 3 and 4], no `review_rounds` row and no
  `stage_assignments` row; after the upgrade the same. The author's
  view was not walked: no author account has the copy.
- What 3.4 offers on a copy (on screen, `look34`, OJS copy 20 and OMP
  copies 18 and 19): the page opens with no failed request; each review
  tab holds only "The review process has not yet been initiated."; the
  "Submission" tab reads "Submission accepted for review." with its
  participants ("Assign"), files and discussions and no decision; the
  "Copyediting" and "Production" tabs hold participants, files and
  discussions and no decision. Pressing those controls was not walked.
- 3.5 code read: `classes/submission/maps/Schema.php` of both apps
  (`$reviewRound->getId()` at OJS line 148, OMP lines 212 and 233), the
  three ui-library reads (`useSubmission.js` line 303,
  `useDashboardConfigEditorialActivity.js` lines 124 and 456) and
  `workflowStore.js` line 75, `createReviewRound()` in the import
  filter, and the `v3_5_0` migrations (none writes to `review_rounds`).
- 3.4 and 3.3 code read (`git show` of pkp's branches): the apps'
  `Schema.php` has no `getAvailableEditorialDecisions()`, ui-library has
  none of the readers, the filter's `stageId` line dates from pkp-lib
  cb6fa16ad6 (2016-02-12), no commit for `pkp/pkp-lib#10606` is on
  either branch, and `review.tpl` has the same branch on both. 3.3 was
  not driven.
- Introduced: `git blame` on the `canRetract(…, $reviewRound->getId())`
  lines gives omp 62cd8e9f5 and ojs 3f8fd1fa10, both "pkp/pkp-lib#10537
  Add available editorial decisions to submission's stages data". The
  ui-library reads date from 3f196c2b9 (2024-12-12) and f1305cce5
  (2025-02-10).
- Upstream search 2026-12-09, pkp/pkp-lib, pkp/ojs, pkp/omp and
  pkp/ui-library: "native import review round", "imported submission
  review stage error workflow", `getAvailableEditorialDecisions`,
  "getId() on null review round". Only pkp/pkp-lib#13728 and the closed
  `pkp/pkp-lib#10606` with its `pkp/pkp-lib#10697` match.
- Fix trial on `main`: `node bin/try-fix.js apply <fix-ojs.diff> ojs`
  and `apply <fix-omp.diff> omp`, a reset, the walk
  (`PROBE_RUN=fix`), the neighbour on the same upgraded install
  (`UPGRADED=1 PROBE_RUN=nb-in … walk.js nb`), the reverts, a reset and
  the neighbour again (`PROBE_RUN=nb-out … walk.js nb`). On 3.5 the same
  with `PKP_E2E_LINE=stable-3_5_0` in front and the `fix-3_5-<app>.diff`
  files. The repaired rounds read round 1, status 6, for stage 3 and 2.
- The repaired copy's controls, read from the fix walk's record of the
  workflow window: "Add Reviewer", "Request Revisions", "Send to
  External Review" (OMP), "Accept Submission", "Create New Review
  Round", "Cancel Review Round" and "Decline Submission", the same
  buttons as on submission 9. None was pressed.
- Read in the code, not on screen: the `publication_id` reasoning of the
  Proposed fix (`I11913`, `I12800`; the upgrade with the fix ended with
  exit 0 and the rounds showed in the workflow), the "New Review Round"
  failure, what a user who may not decide or an added author meets, and
  the menu built per round.
- Unverified: whether anything besides the old import leaves a
  submission in a review stage without a round.
