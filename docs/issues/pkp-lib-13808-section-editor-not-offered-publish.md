# Section editors, series editors and moderators assigned to a submission get no "Publish", "Unpublish" or "Create New Version"

- **Severity** medium
- **Effort** small
- **Kind** regression
- **Affects**
  - main: OJS, OMP, OPS
  - ore: OJS (code; same code as main)
  - 3.5: OJS, OMP, OPS
  - 3.4: none (code)
  - 3.3: none (code)
- **Introduced** `pkp/ui-library#418` for `pkp/pkp-lib#7495` · [619f90a9](https://github.com/pkp/ui-library/commit/619f90a9a38cf0e88aab74bd0b081ea4b7ed9f70) · 2024-10-03 · Jarda Kotěšovec (jardakotesovec)
- **Upstream** pkp/pkp-lib#13808 (open), this report's origin; no pull request names it
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13808`; spec U49 [A2](https://github.com/pkp/e2e/blob/main/docs/specs/U49-publish-schedule-and-versions.md#a2)
- **Checked** 2026-12-08, each branch's tip (the commits in Evidence)
- **Model** claude-mythos-5-2

## Summary

A section editor assigned to a submission (a series editor on a press,
a moderator on a preprint server) opens its "Publication" pages and
finds no button to publish, none to unpublish and no "Create New
Version". The publish button reads "Schedule For Publication" on a
journal, "Publish" on a press and "Post" on a preprint server.

On 3.4 these editors had all three, unless their assignment limited
them to recommending. The server still lets them publish, unpublish and
start a version; only the page stopped showing the controls. A journal
or preprint server still shows such an editor a "Schedule For
Publication" ("Post the preprint") button on the workflow stage, and it
leads to the page without the controls.

Nothing on screen says why the controls are missing. A user with a
manager's role (journal manager or editor, press manager or editor,
preprint server manager) sees them and has to publish in the editor's
place.

It needs no setting: every assigned section editor, series editor and
moderator meets it on every submission. An editor assigned "recommend
only" is rightly without the controls and is not meant here.

## Impact

- **Lost**: no data. The step waits until someone else takes it.
- **Who**: installs that leave publishing to section editors, series
  editors or moderators, from the upgrade to 3.5 on. On a preprint
  server posting is the moderator's main task.
- **Way round**: none the editor can take alone. The manager can give
  the editor a manager's role instead of publishing for them, but that
  role also gives access to the settings and to every submission.

Medium, not high: the role cannot do a core task, but every install has
a manager who can do it on the same page, so the task gets done and
nothing is published wrongly. A preprint server pays most, since every
post then goes through a manager; were there no way round at all, it
would be high.

## Steps to reproduce

Preconditions: PKP's default test dataset for `main` (OJS, OMP or OPS).
It already holds what the steps need: `dbuskins` (Section editor on the
journal, Series editor on the press, Moderator on the preprint server)
is assigned to the submissions below, and not as "recommend only". The
steps run unchanged on the `stable-3_5_0` dataset; the one difference
on screen is in the bracket under Expected.

1. Sign in as `dbuskins` (password `dbuskinsdbuskins`).
2. Open submission 5, "Genetic transformation of forest trees", which
   is in Production:
   `/index.php/publicknowledge/en/dashboard/editorial?workflowSubmissionId=5`.
   [OMP: book 1, "The ABCs of Human Survival: A Paradigm for Global
   Citizenship", in Copyediting. OPS: preprint 1, "The influence of
   lactation on the quantity and quality of cashmere production".]
3. In the side menu press "Production", then the button "Schedule For
   Publication". [OPS: "Post the preprint". OMP: skip this step, the
   book is not in Production.]
4. The page is now "Publication: Title & Abstract" [OPS: "Preprint:
   Title & Abstract"; OMP: press "Title & Abstract" under "Publication"
   in the side menu]. Look at its top right, across from "Status:
   Unscheduled" [OPS: "Status: Unposted"], and in the side menu under
   "Publication" [OPS: "Preprint"], below the last page of the version
   listed there.
5. Open submission 17, "Antimicrobial, heavy metal resistance and
   plasmid profile of coliforms isolated from nosocomial infections in
   a hospital in Isfahan, Iran", which is published
   (`…?workflowSubmissionId=17`), press "Title & Abstract" and look at
   the same two places. [OPS: preprint 2, "The Facets Of Job
   Satisfaction: A Nine-Nation Comparative Study Of Construct
   Equivalence". OMP: skip, no published book of the dataset has a
   series editor assigned.]

**Expected**: at step 4 the top right offers "Preview" and "Schedule
For Publication" [OMP: "Preview", "Publish"; OPS: "Preview", "Post"],
and in the side menu "Create New Version" follows the version's pages
as the last entry under "Publication". At step 5 the top right offers
"Unpublish" [OPS: "Unpost"], and "Create New Version" is in the same
place in the menu. [3.5: the menu never holds "Create New Version"; it
is a button beside "Unpublish" at step 5.]

**Observed**: at both steps the top right of the page is empty and
there is no "Create New Version". The rest of the page is as it should
be: at step 4 the form, "Current Submission Language: English" with
"Change", and "Status: Unscheduled" [OPS: "Status: Unposted"]; at
step 5 the form and "Status: Published" [OPS: "Status: Posted"].
Step 3's button opens this page and nothing else. No message is shown
and no request is refused.

Control: `dbarnes` (Journal editor; Press editor; on the preprint
server a manager) sees every one of these controls on the same pages.

## Cause

Since 3.5 the workflow page decides in the browser who gets the
publishing controls. `useWorkflowPermissions()` in ui-library
(`src/pages/workflow/composables/useWorkflowPermissions.js`) sets
`canPublish` only for a manager or site administrator:

```js
if (
	!productionStage.currentUserCanRecommendOnly &&
	hasIntersection(productionStage.currentUserAssignedRoles, [
		pkp.const.ROLE_ID_SITE_ADMIN,
		pkp.const.ROLE_ID_MANAGER,
	])
) {
	canPublish = true;
}
```

An assigned section editor, series editor or moderator arrives with
`ROLE_ID_SUB_EDITOR` on the Production stage, so `canPublish` stays
false. Every publishing control hangs on that flag:
`getPrimaryControlsRight()` in `workflowConfigEditorialOJS.js`,
`workflowConfigEditorialOMP.js` and `workflowConfigEditorialOPS.js`
returns no buttons without it. "Create New Version" needs it too: on
`main` it is a menu entry added in `useWorkflowNavigationConfigOJS.js`,
`useWorkflowNavigationConfigOMP.js` and
`useWorkflowNavigationConfigOPS.js`; on 3.5 it is one of the
`getPrimaryControlsRight()` buttons.

The stage views' "Schedule For Publication" button
(`action: 'navigateToMenu'`) does not read the flag, so it is offered
and leads to a page with nothing to press. It sits in three
`getActionItems()` (checked in the code):

- `workflowConfigEditorialOJS.js`, the Production stage's, pushed
  without a condition (the one step 3 presses);
- `workflowConfigEditorialOJS.js`, the Submission stage's, also without
  a condition, on `main` only (3.5 has just the Production one), so a
  journal offers the dead end on a submission in Submission too;
- `workflowConfigEditorialOPS.js`, shown while the preprint's active
  stage is Production (step 3 on a preprint server).

`workflowConfigEditorialOMP.js` has none.

The server is less strict than the page: it lets an assigned sub-editor
publish. `PKPSubmissionController::authorize()` admits `publishPublication`,
`unpublishPublication` and `versionPublication` for
`$productionStageAccessRoles` (manager, sub-editor, assistant) through
`new StageRolePolicy(…, WORKFLOW_STAGE_ID_PRODUCTION, false)`: a role
on the Production stage whose assignment is not "recommend only".

3.4 drew the buttons by that same rule. `PKPWorkflowHandler` set
`$canPublish` for any editorial stage assignment on Production that was
not "recommend only" (from `pkp/pkp-lib#5234`), and the templates
showed the buttons on it. In `pkp/pkp-lib#6875` the team put it in
words: "Subeditors (section editors, series editors, moderators) should
be allowed to publish as long as their user group is assigned to the
production stage (yes by default)."

The managers-only list came with the first version of the new workflow
page. A later change to the same function, titled "Permission logic
improvements to be consistent with 3.4" (`pkp/pkp-lib#10769`), left the
list as it was.

Reach:

- The function is shared, so the journal, the press and the preprint
  server all show it (checked on screen, `main` and 3.5).
- Publish and schedule, unpublish, and "Create New Version" all follow
  the flag (checked on screen); so does "Unschedule" (checked in the
  code).
- `canChangeSubmissionLanguage` is `canPublish || canEditPublication`.
  An assigned editor still gets the language "Change", because their
  assignment allows publication edits by default (checked on screen).
- Assistants assigned on Production (Layout Editor, Proofreader): 3.4's
  rule gave them the buttons too and the three endpoints admit them
  (checked in the code); on `main` they see none (checked on screen for
  a Layout Editor). The fix below leaves them as they are.

## Proposed fix

A proposal: in `useWorkflowPermissions()`, let `ROLE_ID_SUB_EDITOR` on
the Production stage set `canPublish` as well, still never for a
"recommend only" assignment
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/section-editor-not-offered-publish/fix.diff)):

```diff
-			if (
-				!productionStage.currentUserCanRecommendOnly &&
-				hasIntersection(productionStage.currentUserAssignedRoles, [
-					pkp.const.ROLE_ID_SITE_ADMIN,
-					pkp.const.ROLE_ID_MANAGER,
-				])
-			) {
-				canPublish = true;
+			if (!productionStage.currentUserCanRecommendOnly) {
+				isManagerOnProduction = hasIntersection(
+					productionStage.currentUserAssignedRoles,
+					[pkp.const.ROLE_ID_SITE_ADMIN, pkp.const.ROLE_ID_MANAGER],
+				);
+				canPublish =
+					isManagerOnProduction ||
+					productionStage.currentUserAssignedRoles.includes(
+						pkp.const.ROLE_ID_SUB_EDITOR,
+					);
 			}
…
-		if (canPublish || canEditPublication) {
+		if (isManagerOnProduction || canEditPublication) {
 			canChangeSubmissionLanguage = true;
 		}
```

The full diff also declares `isManagerOnProduction`. The function
already names `ROLE_ID_SUB_EDITOR` the same way for
`canAccessEditorialHistory`. The second hunk keeps the language
"Change" exactly where it is today: without it, an editor whose
assignment does not allow publication edits would newly be offered
"Change", which the server refuses them.

Tried on `main`, on the three apps. With the fix, `dbuskins` got the
controls of Expected at steps 4 and 5, and they work: the publish
button published, "Create New Version" made version 1.1, and
"Unpublish" ("Unpost") unpublished, with no request refused. The roles
the fix must not change were read with it in and out, and read the
same: an editor assigned "recommend only", an assigned Layout Editor
and the submission's author get no publishing control, and a journal
manager keeps them all.

One addition is recommended with it, and was not tried. A manager can
untick "Allow this person to make changes to the publication…" on an
editor's assignment (it is ticked by default). With `fix.diff` alone,
such a section editor on a journal is offered "Schedule For
Publication", and "Confirm" in "Review Publishing Details" opens an
"Error" window reading "You are not allowed to edit this publication.",
because that panel saves the issue and the version details as a
publication edit (tried). So in `getPrimaryControlsRight()` of
`workflowConfigEditorialOJS.js`, offer that button to a user without
`permissions.canEditPublication` only when the panel will not open,
which is the test `workflowAssignToIssueAndScheduleForPublication()`
already makes:

```js
const needsPublishingDetails =
	!selectedPublication.versionStage ||
	![
		pkp.const.publication.STATUS_READY_TO_PUBLISH,
		pkp.const.publication.STATUS_READY_TO_SCHEDULE,
	].includes(selectedPublication.status);
// push the schedule button only if
// permissions.canEditPublication || !needsPublishingDetails
```

That editor then gets the button once someone allowed to edit has saved
the issue and version on "Publication Settings", and keeps "Preview",
"Unpublish" and "Create New Version". Read in the code only: that the
window opened without the panel needs no edit permission
(`PublishHandler` and the publish endpoint ask for the Production stage
role alone). The press and the preprint server need no such condition:
there the same editor published without trouble (tried).

**Alternatives**

- `[...EditorialRoles]` in place of the list, which restores 3.4 fully,
  assistants included. Not recommended here: whether a Layout Editor
  should publish is a product decision the issue does not ask for.
- A flag computed by the server (as `canCurrentUserChangeMetadata` is),
  so the screen keeps no copy of the rule. The better end state, but a
  schema property, its map and three configs instead of one condition.
- Keeping publishing to managers and hiding the Production stage's
  "Schedule For Publication" from everyone else. It would end the dead
  end, but takes the moderator's and section editor's task away for
  good.

**What goes with it**

- No data repair. `fix.diff` applies as written to 3.5's and `ore`'s
  ui-library (`patch` places it with an offset on 3.5). The addition
  for the journal's button is written against `main`; 3.5's OJS opens
  an issue form instead of the panel, so its test would be
  `selectedPublication.issueId` (read in the code, not tried).
- The test to add: a unit test for `useWorkflowPermissions()` with a
  sub-editor, a "recommend only" sub-editor and an assistant on the
  Production stage. `src/pages/workflow` has no test yet. The function
  reads the global `pkp.const` and calls `useSubmission()`, so the test
  sets `global.pkp` with the role and stage constants (as
  `useUrl.test.js` sets its own) and passes a `ref` to a submission
  whose `stages[]` carry `currentUserAssignedRoles` and
  `currentUserCanRecommendOnly`. And an end-to-end scenario in which an
  assigned section editor publishes.

Small: two conditions in two ui-library files, and a unit test.

## Evidence

- Kept script:
  [walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/section-editor-not-offered-publish/walk.js)
  (helpers in `lib.js` beside it) reads the control as `dbarnes`, then
  takes Steps 1–5 as `dbuskins` on the three apps, pressing through
  whatever is offered. `MODE=nb` is the neighbour check alone: `minoue`
  assigned "recommend only" (OJS 2, OMP 6; on OPS `dbarnes` first ticks
  the box on Stephanie Berardo's assignment on preprint 1, since the
  dataset's server has no such assignment), `gcox` as Layout Editor
  (OJS 5, OMP 4), the author (`ddiouf` OJS 5, `aclark` OMP 1, `ccorino`
  OPS 1), `rvaca` as manager, and an editor whose edit permission
  `dbarnes` unticks first (`sberardo` OJS 6, `dbuskins` OMP 1 and OPS
  1). Run on a dataset install:
  `PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/section-editor-not-offered-publish/walk.js`,
  with `PKP_E2E_LINE=stable-3_5_0` in front for 3.5.
- The fix trial: `fix.diff` applied to each app root (it rebuilds the
  JavaScript), the walk, the walk with `MODE=nb`, the diff reverted,
  then `MODE=nb` again. The addition for the journal's button
  (`workflowConfigEditorialOJS.js`) is not in `fix.diff` and was not
  tried.
- The walk reads the control (`dbarnes`) before `dbuskins`; otherwise
  it takes the Steps as written.
- The stage views' "Schedule For Publication" buttons were read in the
  code; on screen only the Production one was pressed (OJS, OPS).
- Tips walked (PostgreSQL, PHP 8.3, the dataset of pkp/datasets
  4442b7e2, 2026-12-08, reloaded before each walk): `main` OJS
  67511606bb, OMP adc1dc6a7, OPS 27c52bbb45, pkp-lib fdc4d352a9 (OJS)
  and 35856bd380 (OMP, OPS), ui-library 285b8d8f; `stable-3_5_0` OJS
  de74352074, OMP 9728fe15e, OPS d32fe2c0b1, pkp-lib ce61febf00,
  ui-library da8eeb50. On 3.5 the walk read the same as on `main` on
  the three apps; its ui-library holds the same managers-only list and
  its pkp-lib the same `authorize()` lines. The fault does not depend
  on the database.
- 3.4 and 3.3 (lib/pkp `origin/stable-3_4_0` c0bff44f51 and
  `origin/stable-3_3_0` 1b0700cb7f; apps `upstream/` OJS 792fe5d38b and
  51f4b53f37, OMP a8de4e90f and 3dac4736c, OPS 145015da42 and
  d9d32f946c): `PKPWorkflowHandler` sets `$canPublish` for a stage
  assignment on Production in any editorial user group (manager,
  sub-editor, assistant) unless it is "recommend only". OJS's and OPS's
  `templates/workflow/workflow.tpl` draw the buttons on `$canPublish`;
  OMP's draws them on `$canAccessProduction`, which a series editor
  assigned on Production also has.
- ore (`checkouts/ore/ojs` 785159b026, ui-library 8b799900, read only):
  the same managers-only list in `useWorkflowPermissions.js`.
- Introduced: `git blame` on the list names 80daa02d (2024-10-16),
  which moved the function into its own file; `git log -S` finds the
  list first in 619f90a9, "I7495 new workflow page (#418)", and the
  GitHub API's `commits/<sha>/pulls` names `pkp/ui-library#418` (merged
  2024-10-03). The commit is in ui-library's tag `3_5_0-0`. The later
  commit titled "Permission logic improvements to be consistent with
  3.4" is 4a065766 (2025-02-03); in this function it removed the author
  role from two other lists.
- Upstream search (2026-12-08; pkp/pkp-lib, pkp/ui-library, pkp/ojs,
  pkp/omp, pkp/ops, issues and pull requests, open and closed), by
  "section editor publish button missing", "sub-editor cannot publish",
  "moderator post button missing", "series editor publish unpublish
  workflow", `canPublish` and `useWorkflowPermissions`: only
  `pkp/pkp-lib#13808` is this fault. `pkp/pkp-lib#6875` and
  `pkp/pkp-lib#6324` (both closed in 2023) are an older fault on 3.2
  and 3.3: a user holding a manager's role and assigned as section
  editor or moderator could not publish.
- The refusal met by the editor without the edit permission: the
  panel's save is
  `PUT /api/v1/submissions/6/publications/7`, answered 401, through
  `PublicationWritePolicy` and `PublicationCanBeEditedPolicy`.
- Not driven: "Unschedule" (no scheduled version in the Steps); an
  assistant's publish request (the screens never offer it); a journal
  editor without the edit permission publishing a version whose issue
  and stage are already saved.
- The issue's one comment, by a team member, defers it to a 3.5 patch
  release.
