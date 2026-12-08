# A workflow address with a stage number the app does not have shows a blank server error instead of a refusal

- **Severity** low
- **Effort** small
- **Kind** defect
- **Crash** server
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS (only where PHP runs assertions)
  - 3.4: OJS, OMP, OPS (code; only where PHP runs assertions)
  - 3.3: OJS, OMP, OPS (code; only on PHP 8 with assertions on)
- **Introduced** not traced; present since at least [da854f819f](https://github.com/pkp/pkp-lib/commit/da854f819fdaf5e85b9515057a923281990232c9) (2014-06-16)
- **Upstream** pkp/pkp-lib#13731 (open), this report's origin; PR pkp/pkp-lib#13732 (open, `stable-3_3_0` only; its call to `Dispatcher::handle404()` does not exist on 3.5 and `main`, so it does not carry forward)
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13731c`
- **Checked** 2026-12-08, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

When an editor opens a submission's workflow address with a stage
number the app does not have (`…/workflow/index/1/7`, `/0`, or no
number at all), the server fails and the browser shows a blank page.
The app means to answer such an address with its "Error" page, "A
workflow stage was not specified."

Nothing is lost: the address leads to no stage either way, and no
link the app builds carries such a number.

It happens only where PHP runs assertions (`zend.assertions = 1`).
A production server set up from PHP's `php.ini-production` does not
(it sets -1) and shows the "Error" page. A PHP with no `php.ini` at
all runs them, as the production server in the pkp issue did (a PHP
8.2 container image without one). On `main`, a stage part that is not
a number (`…/workflow/index/1/abc`) fails on every server.

## Impact

- **Lost**: nothing; the visitor gets a blank page instead of a
  refusal, and each request writes a fatal error to the server log.
- **Who**: an editor or manager who types or edits a workflow address
  by hand, and crawlers that follow such addresses, as in the pkp
  issue's logs. A visitor who is not signed in gets the same page,
  because the failure comes before any access check (read in the
  code, not walked).
- **Way round**: open the submission from the dashboard.

Low: nothing is lost and only addresses made by hand or by a crawler
reach it. It would be medium if a link the app sends or shows carried
an unknown stage number, which no code read found.

## Steps to reproduce

Preconditions:

- PKP's default test dataset, OJS `main` (OMP and OPS alike): the
  journal (press, server) `publicknowledge`, its editor `dbarnes` and
  submission 1 ("The Signalling Theory Dividends…" on the journal,
  "The ABCs of Human Survival…" on the press, "The influence of
  lactation…" on the preprint server).
- PHP runs assertions: `zend.assertions = 1` in `php.ini`, the value
  `php.ini-development` sets and PHP's own default when no `php.ini`
  is loaded (`php.ini-production` sets -1). Step 5 on `main` needs no
  such setting.
- `display_errors = Off` in `config.inc.php` (the dataset's default).

Steps, each address typed in the browser's address bar:

1. Sign in as `dbarnes` (password `dbarnesdbarnes`).
2. `/index.php/publicknowledge/en/workflow/index/1/7` (no stage 7)
3. `/index.php/publicknowledge/en/workflow/index/1/0`
4. `/index.php/publicknowledge/en/workflow/index/1` (no stage number)
5. `/index.php/publicknowledge/en/workflow/index/1/abc`
6. `/index.php/publicknowledge/en/workflow/index/1/6` [on `main` stage
   6 is "Done", which the app accepts; on 3.5 there is no stage 6]

**Expected**: what the same addresses answer when PHP skips
assertions.

- Steps 2 to 5: the "Error" page with "A workflow stage was not
  specified.", at
  `/user/authorizationDenied?message=user.authorization.workflowStageRequired`.
- Step 6 on `main`, the journal: submission 1 is "Done", and opens in
  its workflow on the dashboard.
- Step 6 on `main`, the press and the server: submission 1 is not
  done, and gets the "Error" page "You don't currently have access to
  that stage of the workflow."
- Step 6 on 3.5: the page of steps 2 to 5.

**Observed** (PHP 8.3): every step answers HTTP 500 with an empty
body, and the browser shows a blank page on the typed address. The
server log, at steps 2, 3 and 6:

```
PHP Fatal error:  Uncaught AssertionError: assert(WorkflowStageDAO::getPathFromId($stageId) !== null) in lib/pkp/pages/workflow/PKPWorkflowHandler.php:227
```

At step 4 (`null given`) and step 5 (`string given`):

```
PHP Fatal error:  Uncaught TypeError: PKP\workflow\WorkflowStageDAO::getPathFromId(): Argument #1 ($stageId) must be of type int, null given, called in lib/pkp/pages/workflow/PKPWorkflowHandler.php on line 227 and defined in lib/pkp/classes/workflow/WorkflowStageDAO.php:33
```

With assertions off, steps 2, 3, 4 and 6 show what Expected says, and
step 5 on `main` still answers HTTP 500 with a blank page:

```
PHP Fatal error:  Uncaught TypeError: PKP\security\authorization\internal\WorkflowStageRequiredPolicy::__construct(): Argument #1 ($stageId) must be of type ?int, string given, called in lib/pkp/classes/security/authorization/WorkflowStageAccessPolicy.php on line 44
```

Control: `…/workflow/index/1/1` (on the preprint server
`…/workflow/index/1/5`) forwards `dbarnes` to submission 1's workflow
on the dashboard, with assertions on or off.

## Cause

`PKPWorkflowHandler::identifyStageId()` (pkp-lib
`pages/workflow/PKPWorkflowHandler.php`, lines 222–228 on `main`)
takes the stage from the address's third part, `$args[1]`, as it
stands, and its only check is
`assert(WorkflowStageDAO::getPathFromId($stageId) !== null)`.
`authorize()` calls the method while it
builds its policies (line 89), so where PHP runs assertions an unknown
number throws an `AssertionError` before any policy answers. Since
PHP 8.0 a failed assertion throws by default (`assert.exception = 1`);
on PHP 7 it only logged a warning.

The refusal does not need the check. `authorize()` adds
`SubmissionCompletePolicy`, then `WorkflowStageAccessPolicy`, whose
first policy after its context check is `WorkflowStageRequiredPolicy`.
That policy denies a missing stage and any stage outside
`Application::getValidStages()` with "A workflow stage was not
specified."

Three later changes widen it:

- `WorkflowStageDAO::getPathFromId(int $stageId)` is typed
  (pkp-lib
  [c92d00a12f](https://github.com/pkp/pkp-lib/commit/c92d00a12f71b79163ed026454e086a3df873d56),
  2024, also on 3.5), so a
  missing or non-numeric stage throws a `TypeError` inside the same
  `assert()` (steps 4 and 5).
- `WorkflowStageRequiredPolicy::__construct(protected ?int $stageId, …)`
  is typed (pkp-lib
  [134f6f077b](https://github.com/pkp/pkp-lib/commit/134f6f077b893e139675ed3fedc2cb4645df4c3a),
  `pkp/pkp-lib#11587` for `pkp/pkp-lib#10406`, main only), so the raw `"abc"` fails there too,
  whatever the assertion setting (step 5).
- Stage 6, `WORKFLOW_STAGE_ID_DONE` (`pkp/pkp-lib#12799`, main only),
  is a valid stage for the policy (`getNonWorkflowStages()`,
  `pkp/pkp-lib#13109`) but has no path, so the `assert()` now also
  rejects a stage the app accepts (step 6).

Reach:

- Only the workflow page's `index` operation with a stage typed in
  the address, on the three apps (walked on `main` and 3.5). The stage
  operations (`workflow/submission/1`, …) take the stage from their
  own name and forward to `index` with a valid one, and the `stageId`
  query variable is cast already, so neither reaches the `assert()`.
- OPS's `AuthorDashboardHandler::identifyStageId()`
  (`pages/authorDashboard/AuthorDashboardHandler.php`, lines 124–143)
  has the same lines, but nothing calls it on `main` or 3.5:
  `PKPAuthorDashboardHandler` never asks for a stage (read in the
  code).
- Six grid handlers pass the request's `stageId` to a stage policy
  without a cast. On `main` a non-numeric value from any of them
  meets the same typed constructor. The screens always send a number
  to them, so they were read in the code, not walked.
  - `PKPReviewerGridHandler::authorize()` and
    `AuthorReviewerGridHandler::authorize()` read it at line 132 and
    pass it to `WorkflowStageAccessPolicy` at line 138.
  - `ReviewerReviewFilesGridDataProvider::getAuthorizationPolicy()`
    (lines 54–55) and `UserGroupGridHandler::authorize()` (line 93)
    pass it to `WorkflowStageRequiredPolicy` directly.
  - `LimitReviewFilesGridHandler::authorize()` (line 67) and
    `ReviewerReviewAttachmentGridDataProvider::getAuthorizationPolicy()`
    (line 60) pass it to `ReviewStageAccessPolicy`, which hands it to
    `WorkflowStageAccessPolicy` (line 44) and
    `WorkflowStageRequiredPolicy` (line 49).

## Proposed fix

Recommended: cast the stage from the address to an integer and drop
the `assert()`, leaving the decision to `WorkflowStageRequiredPolicy`
as for every other stage source
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/workflow-unknown-stage-server-error/fix.diff),
the same for OJS, OMP and OPS):

```diff
         // Finally, retrieve the requested operation, if the stage id is
-        // passed in via an argument in the URL, like index/submissionId/stageId
-        $stageId = $args[1];
-
-        // Translate the operation to a workflow stage identifier.
-        assert(WorkflowStageDAO::getPathFromId($stageId) !== null);
-        return $stageId;
+        // passed in via an argument in the URL, like index/submissionId/stageId.
+        // A missing or unknown stage becomes 0 or a number the application does not have,
+        // which WorkflowStageAccessPolicy refuses (WorkflowStageRequiredPolicy).
+        return (int) ($args[1] ?? 0);
```

This is how the same method already treats the `stageId` query
variable (`return (int) $stageId;`, line 211), and how
`pkp/pkp-lib#12814` fixed `SubmissionFileAccessPolicy`
(`(int) $request->getUserVar('stageId')`). The policy then decides
which stages exist, including `main`'s Done stage, which a check on
`getPathFromId()` would refuse.

Tried on `main` (OJS, OMP and OPS, PHP with assertions on): with the
fix in, steps 2 to 6 show what Expected says, with nothing in the
server log. The valid stage addresses, the `?stageId=` form, an old
stage path (`workflow/submission/1`) and `workflow/access/1` answer
the same with the fix in and out.

The open PR `pkp/pkp-lib#13732` was tried first, its hunk for this
method ported to `main`'s file: every step still answers HTTP 500
(`Call to undefined method PKP\core\Dispatcher::handle404()` at steps
2, 3 and 6, the `TypeError` at steps 4 and 5). It fits 3.3 only:
`Dispatcher::handle404()` was removed on the way to 3.5 (it still
exists on 3.4), and the PR has no cast for steps 4 and 5.

**Alternatives**

- A "404 Not Found" for an unknown stage, as the PR does on 3.3
  (`throw new NotFoundHttpException()` on `main`): it needs the cast
  as well, judges stages by `getPathFromId()` and so refuses `main`'s
  Done stage, and answers differently from the policy that already
  refuses OPS's missing stages.
- Loosening `WorkflowStageRequiredPolicy`'s `?int`: fixes step 5 only;
  the `assert()` stays.

**What goes with it**

- The same cast in the six grid handlers named in the Cause's reach
  (`PKPReviewerGridHandler`, `AuthorReviewerGridHandler`,
  `ReviewerReviewFilesGridDataProvider`, `UserGroupGridHandler`,
  `LimitReviewFilesGridHandler`,
  `ReviewerReviewAttachmentGridDataProvider`), so a non-numeric
  `stageId` is refused rather than failing on `main`'s typed
  constructor; optional, since no screen sends one. A grep for
  `getUserVar('stageId')` finds every caller; the others cast
  already or do not pass it to a policy.
- Removing OPS's unused `AuthorDashboardHandler::identifyStageId()`,
  a tidy-up.
- Backport: applies as written to 3.5 and 3.4; 3.3's
  `PKPWorkflowHandler.inc.php` needs the same lines with tabs.
- Test: typed `…/workflow/index/<id>/7` and `/abc` addresses showing
  "A workflow stage was not specified." in the e2e suite, run on a
  PHP with assertions on.

Small: one method in pkp-lib, three lines.

## Evidence

- Kept script:
  [shared/playwright/checks/issues/workflow-unknown-stage-server-error/walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/workflow-unknown-stage-server-error/walk.js),
  signs in as `dbarnes` and types the control and steps 2 to 6,
  recording each answer and the server log lines; `PROBE_MODE=nb`
  takes only the control addresses a fix must leave as they are (each
  app's valid stages, `?stageId=1`, `workflow/submission/1`,
  `workflow/access/1`, and on OPS stages 1 and 3). Run with
  `PROBE_FEATURE=<dataset feature> PROBE_AGENT=<id> node bin/probe.js all <script>`
  on a dataset fleet served by a PHP started with
  `-d zend.assertions=1` (a wrapper given as `PKP_E2E_PHP` to
  `npm run probe-servers -- --start --dataset <n>`), and on the stock
  server for the assertions-off answers. The PR's hunk ported to
  `main` is `fix-pr13732.diff` beside it.
- On 3.5 the walk (PostgreSQL, PHP 8.3) gave HTTP 500 at steps 2 to 6
  with assertions on, and the "A workflow stage was not specified."
  page with assertions off, step 5 included (3.5's
  `WorkflowStageRequiredPolicy::__construct($stageId)` is untyped).
- Tips: `main` OJS c7f0f52e80, OMP adc1dc6a7, OPS 27c52bbb45 (each
  `lib/pkp` 35856bd380); `stable-3_5_0` OJS e7a46dfeba, OMP 9728fe15e,
  OPS d32fe2c0b1 (`lib/pkp` ce61febf00); 3.4 and 3.3 read at `lib/pkp`
  `origin/stable-3_4_0` c0bff44f51 and `origin/stable-3_3_0`
  1b0700cb7f (apps `upstream/stable-3_4_0`: OJS 792fe5d38b, OMP
  a8de4e90f7, OPS 145015da42; `upstream/stable-3_3_0`: OJS 51f4b53f37,
  OMP 3dac4736c4, OPS d9d32f946c).
- 3.4 code read: `PKPWorkflowHandler::identifyStageId()` (line 788,
  the same `assert()`), `WorkflowStageDAO::getPathFromId($stageId)`
  untyped (`$stageMapping[$stageId] ?? null`),
  `WorkflowStageRequiredPolicy::__construct($stageId)` untyped: steps
  2 to 5 fail on the `assert()` with assertions on, and are refused
  with them off. 3.3 code read: `PKPWorkflowHandler.inc.php` line 740,
  the same; `Dispatcher::handle404()` exists there (and on 3.4), so
  the PR's hunk can work on 3.3. On 3.4 and 3.3, `…/workflow/index/<id>/<stage>` is
  the workflow page's own address, so a valid stage there is everyday
  use and only an unknown one fails.
- Introduced: `git log -S` on the `assert()` finds it in pkp-lib
  da854f819f (2014-06-16, Jason Nugent (jnugent), "*8710* introduce
  WorkflowStageDAO, refactor for index op", PKP's old tracker, no PR);
  later commits only restyled the line. "Not traced" because the 500
  comes from PHP 8.0's default and the later type declarations (Cause).
- `pkp/pkp-lib#13732`'s diff (read from github.com): its
  `pages/workflow/PKPWorkflowHandler.inc.php` hunk replaces the
  `assert()` with `if (WorkflowStageDAO::getPathFromId($stageId) === null) { $request->getDispatcher()->handle404(); }`.
  `Dispatcher::handle404()` was removed by pkp-lib 9570593771
  (`pkp/pkp-lib#10027`, 2025), so it is gone from `main` and 3.5.
- Upstream search 2026-12-08 (pkp/pkp-lib, the three apps,
  pkp/ui-library): no other issue. `pkp/pkp-lib#12814` (closed) is the
  `?int` constructor failing on another caller's string, fixed there
  by a cast.
- The pkp issue's production server: OJS 3.3.0-24 on PHP 8.2 with no
  `php.ini` ("our PHP 8.2 image ships none"), so assertions ran there.
- Not this report: `…/workflow/<stage op>` with no submission number
  ([pkp-e2e#559](https://github.com/pkp/e2e/issues/559), whose report
  leaves this `assert()` out as a separate tidy-up).
- Unverified: 3.4 and 3.3 on screen (read in the code only); MySQL
  and MariaDB (the code path does not touch the database).
