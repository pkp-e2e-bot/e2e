# A save refused for a wrong field is logged as a server error with a 55-line stack trace

- **Severity** low
- **Effort** small
- **Kind** defect
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP (OPS: no form of this kind)
  - 3.4: none (code; no Laravel form requests in the API)
  - 3.3: none (code; no Laravel form requests in the API)
- **Introduced** `pkp/pkp-lib#10497` for `pkp/pkp-lib#4787` · [08d4cf9c89](https://github.com/pkp/pkp-lib/commit/08d4cf9c89dbf559f3a3becb5af86f13d48fb849) · 2025-02-26 · Touhidur Rahman (touhidurabir)
- **Upstream** `pkp/pkp-lib#13858` (open), this report's origin; fix in PR `pkp/pkp-lib#13859` (open, for `main` only)
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `pkp/pkp-lib#13858`
- **Checked** 2026-12-08, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

A user saves a form with a wrong field, for example a discussion with
only one participant, or a reviewer suggestion whose email address has
no "@". The form does the right thing: it stays open and names the
field. The server, though, also writes the refusal to its error log as
an error, with the whole stack trace: 55 or 56 lines for one press of
"Save".

The user loses nothing and sees nothing wrong. The people who pay are
those who read the server log: every typing mistake looks like a server
fault, the entries pile up with use, and real faults are harder to find
among them, worse where the log is watched for errors.

It happens on every form whose fields the server checks with Laravel's
form requests: 18 in the shared PKP library and 3 more in OJS on
`main`, among them discussions and tasks, reviewer suggestions, task
templates, review responses and reader comments. On 3.5 only the
reviewer suggestion forms are of this kind. Every 3.5.0 release carries
it, from 3.5.0-0 (June 2025) to 3.5.0-7.

## Impact

- **Lost**: no data. Each refused save adds a false error entry of
  55–56 lines to the server log.
- **Who**: the administrators who read the log or are alerted from it,
  whenever anyone (editors, authors, signed-in readers) saves one of
  these forms with a wrong field.
- **Way round**: none that keeps the real errors. On `main` an
  administrator can raise `[logs] log_level` above `error`, or set
  `log_channel = null`; both drop the real error entries too. 3.5 has
  no log settings: the entry goes through PHP's `error_log()`, so only
  turning PHP's own error log off silences it, with every PHP error.

Low: no user task fails. What would raise it is an install that alerts
on error entries, where typing mistakes would page someone; how often
forms are refused was not measured.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for `main` (OJS, OMP or OPS,
  `publicknowledge`). Its `config.inc.php` sets
  `[logs] log_channel = errorlog`, so the entries go to the PHP error
  log. With the template's default, `log_channel = daily`, they go to
  `<files_dir>/logs/app-<date>.log` instead.
- Path B needs "Reviewer Suggestion at Submission", which is off in the
  dataset; steps 5–6 turn it on.

A. A discussion with one participant (OJS, OMP, OPS; `main` only):

1. Sign in as `dbarnes` / `dbarnesdbarnes`.
2. Open submission 5 "Genetic transformation of forest trees" [OMP:
   submission 4 "How Canadians Communicate: Contexts of Canadian
   Popular Culture"; OPS: submission 1 "The influence of lactation on
   the quantity and quality of cashmere production"], stage
   "Production", panel "Production Tasks & Discussions".
3. Press "Add" and type the name "lt8d one participant". "Participants"
   lists "Daniel Barnes (dbarnes) (Me)" first, ticked, in all three
   apps (OPS included). Untick him and tick only David Buskins [OMP:
   Graham Cox]. Type any message.
4. Press "Save".

B. A reviewer suggestion with a mistyped address (OJS and OMP; `main`
and 3.5):

5. Sign in as `rvaca` / `rvacarvaca`. Open Settings › Workflow, tab
   "Review", side tab "Setup".
6. Tick "Allow authors to suggest potential reviewers at submission
   process", press "Save", and sign out.
7. Sign in as `ccorino` / `ccorinoccorino` [OMP: `aclark` /
   `aclarkaclark`]. Open "New Submission", type the title "lt8d
   suggestion", choose the section "Articles" [OMP: no section], tick
   the requirement and privacy boxes and press "Begin Submission".
8. Press "Continue" until "Reviewer Suggestions" is the current step.
9. Press "Add Reviewer Suggestion": "Given Name" Kay, "Family Name"
   Suggested, "Email" `kay.suggested`, "Affiliation" Public Knowledge
   University, any reason. Press "Save".

**Expected:** the window stays open and names the field; the error log
gains no entry, since a refused field is the user's input, not a fault
of the server.

**Observed:** step 4 shows "At least two participants are required for
a discussion." under "Participants" and "Please correct one error.",
and the request answers:

```
POST /index.php/publicknowledge/api/v1/submissions/5/tasks   422
{"participants":["At least two participants are required for a discussion."]}
```

Step 9 shows "This is not a valid email address." under "Email", and
`POST …/api/v1/submissions/21/reviewers/suggestions` answers 422 with
`{"email":["This is not a valid email address."]}`.

Each press also writes one entry of 56 lines to the error log (PHP 8.3;
OJS, step 4):

```
[2026-12-08 10:38:53] production.ERROR: At least two participants are required for a discussion. {"exception":"[object] (Illuminate\\Validation\\ValidationException(code: 0): At least two participants are required for a discussion. at …/lib/pkp/lib/vendor/laravel/framework/src/Illuminate/Foundation/Http/FormRequest.php:168)
[stacktrace]
#0 …/lib/pkp/lib/vendor/laravel/framework/src/Illuminate/Validation/ValidatesWhenResolvedTrait.php(32): Illuminate\\Foundation\\Http\\FormRequest->failedValidation()
…
#51 …/index.php(21): PKP\\core\\PKPApplication->execute()
#52 {main}
"}
```

On 3.5 step 9 writes 55 lines in PHP's own format:

```
Illuminate\Validation\ValidationException: This is not a valid email address. in …/lib/pkp/lib/vendor/laravel/framework/src/Illuminate/Foundation/Http/FormRequest.php:168
Stack trace:
#0 …/lib/pkp/lib/vendor/laravel/framework/src/Illuminate/Validation/ValidatesWhenResolvedTrait.php(32): Illuminate\Foundation\Http\FormRequest->failedValidation()
…
#52 {main}
```

## Cause

A form request whose rules fail throws
`Illuminate\Validation\ValidationException`
(`FormRequest::failedValidation()`). On the API's Laravel routes,
`Illuminate\Routing\Pipeline::handleException()` passes every exception
to the bound exception handler: it calls `report()`, then `render()`.
It does not ask `shouldReport()`; whether to report is left to the
handler's own `report()`.

On `main` the handler is `PKP\core\PKPExceptionHandler`
(`lib/pkp/classes/core/PKPExceptionHandler.php`). Its `report()`
(lines 39–54) asks its own `shouldReport()` (line 41), which returns
`true` for every exception (lines 31–34), and then writes the exception
with `Log::error()`, which prints its stack trace.

Its `render()` (lines 59–80) already treats the exception as an
expected answer: the branch at lines 64–67 turns it into the field
messages with status 422. Laravel's own handler never reports it
(`Illuminate\Foundation\Exceptions\Handler::$internalDontReport` lists
`ValidationException`). PKP's handler does.

On 3.5 the handler is the anonymous class bound in
`PKPContainer::registerBaseBindings()`
(`lib/pkp/classes/core/PKPContainer.php`, lines 86–126). Its
`shouldReport()` returns `true` (line 90), but nothing calls it: its
`report()` (lines 93–96) calls `error_log($exception->__toString())`
unconditionally.

`shouldReport()` returning `true` is older than any form request, and
did no harm while no expected exception reached the handler. The first
form requests, `AddReviewerSuggestion` and `EditReviewerSuggestion`,
came with
[08d4cf9c89](https://github.com/pkp/pkp-lib/commit/08d4cf9c89dbf559f3a3becb5af86f13d48fb849)
(reviewer suggestions, `pkp/pkp-lib#4787`). That commit also added the
`ValidationException` branch to `render()` and left `report()` as it
was.

The reach:

- `main`: 18 form requests under pkp-lib's `api/`: `AddComment`,
  `AddReport` (reader comments), `AddReviewerSuggestion`,
  `EditReviewerSuggestion`, `AddTask`, `EditTask`, `AddNote` (tasks and
  discussions), `AddTaskTemplate`, `UpdateTaskTemplate`, `AddResponse`,
  `EditResponse`, `RequestAuthorResponse`,
  `EditAuthorReviewResponseConfirmation` (review responses),
  `EditReview`, `AddMediaFiles`, `EditMediaFile`, `LinkMediaFile`,
  `LinkManyMediaFiles`. OJS adds three for reviewer recommendations.
  `PKPSubmissionController::validateVersionStage()` throws the same
  exception itself. Read in the code; two of them walked (Steps).
- 3.5: `AddReviewerSuggestion` and `EditReviewerSuggestion` only; OPS
  has no reviewer suggestions (code).
- Every log channel `main` offers except `null`: with no
  `log_formatter` set, each takes Laravel's default line formatter
  (`LogManager::formatter()`), which includes stack traces (code; the
  `errorlog` channel walked).
- Not this fault (code): the `HttpException`s that authorization
  policies raise are caught by the `PolicyAuthorizer` middleware
  (`classes/middleware/PolicyAuthorizer.php`, lines 83–92), and the
  `AuthorizationException` `MediaFilesController` throws is caught in
  that controller; neither reaches the handler. The one that does,
  `DecodeApiTokenWithValidation`'s `AuthorizationException` when
  `api_key_secret` is not set, is a configuration fault the log should
  keep.

## Proposed fix

On `main`, the open PR `pkp/pkp-lib#13859`: `shouldReport()` answers
`false` for a `ValidationException`, and the existing check in
`report()` (line 41) then skips it
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/refused-form-logs-error-stack-trace/fix.diff),
the PR's change as it stands).

```diff
+use Illuminate\Validation\ValidationException;
 …
     public function shouldReport(Throwable $exception)
     {
-        return true;
+        return !$exception instanceof ValidationException;
     }
```

The PR covers `main` only. On 3.5 the same change to `shouldReport()`
would do nothing, because the anonymous `report()` never asks it; the
guard has to go into `report()` too
([fix-stable-3_5_0.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/refused-form-logs-error-stack-trace/fix-stable-3_5_0.diff)):

```diff
                 public function shouldReport(Throwable $exception)
                 {
-                    return true;
+                    return !$exception instanceof \Illuminate\Validation\ValidationException;
                 }

                 public function report(Throwable $exception)
                 {
+                    if (!$this->shouldReport($exception)) {
+                        return;
+                    }
+
                     error_log($exception->__toString());
                 }
```

Both were tried. With each in, the
[kept walk](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/refused-form-logs-error-stack-trace/walk.js)
ends as Expected: the same messages and 422 answers and no log entry,
on `main` in OJS, OMP and OPS, and on 3.5 in OJS and OMP. A second
check calls the handler directly, with each fix in and then reverted:
an ordinary server fault (a `RuntimeException`) is still written with
its stack trace, and a `ValidationException` is written only once the
fix is reverted.

The handler is the right place: every exception of the API's routes
passes through it, its `render()` already singles this one out, and its
`report()` is where the decision is taken.

**Alternatives:**

- Catch the exception in each form request or controller: 21 places,
  and every new form request would bring the fault back.
- Log refusals at `info` or `debug` instead: with the template's
  `log_level = debug` they would still be written, trace and all.
- Leave out Laravel's whole `$internalDontReport` list: would also hide
  the missing `api_key_secret` above and the `HttpException`s, among
  them the 404s `PKPApplication::execute()` reports on the file
  channels; a wider decision than this fault needs.

**What goes with it:**

- A unit test beside `testExceptionHandlerReportLogsToLogChannel()` in
  `lib/pkp/tests/classes/core/PKPLoggingTest.php`: `report()` of a
  `ValidationException` writes nothing; of a `RuntimeException`, its
  entry.
- No data repair; API clients get the same answers.

Small: one method on `main` and two lines more on 3.5, with a unit test.

## Evidence

- Kept script:
  `shared/playwright/checks/issues/refused-form-logs-error-stack-trace/walk.js`,
  with `lib.js`, `neighbour.php`, `fix.diff` and
  `fix-stable-3_5_0.diff` beside it. Run on a dataset install:
  `PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/refused-form-logs-error-stack-trace/walk.js`
  (`PKP_E2E_LINE=stable-3_5_0` in front for 3.5). `WALK_MODE=nb` runs
  the handler check alone: `neighbour.php` boots each app with the
  install's config and reports a `RuntimeException` and a
  `ValidationException` through the bound handler. Path A is skipped on
  3.5, where discussions are the legacy query form, and path B on OPS.
- Tips walked (PostgreSQL, PHP 8.3, the pkp/datasets dumps of commit
  e4e9f49d, 2026-12-07): `main` OJS baf7bfcec1, OMP 8ce492d9bc, OPS
  8302ec2302, each with pkp-lib 33a47e07db and ui-library 45fea10bf3;
  `stable-3_5_0` OJS 2a8ff45160, OMP a8787f4f6c, OPS 92278a87ad, each
  with pkp-lib c9944f479a. The handler does not depend on the database.
- Code reads: `main` `PKPExceptionHandler` (whole), `PKPContainer`'s
  logging configuration, `PKPApplication::execute()`,
  `PolicyAuthorizer`, `DecodeApiTokenWithValidation`,
  `MediaFilesController`, Laravel's `Routing\Pipeline::handleException()`,
  `Handler::$internalDontReport`, `LogManager::prepareHandler()` and
  `formatter()`; every form request and every `ValidationException`
  under `lib/pkp/api`, `lib/pkp/classes` and the three apps' `api/`,
  `classes/` and `plugins/`; ui-library's `getSelectedParticipants()`
  (a new discussion preselects the signed-in user). 3.5:
  `PKPContainer::registerBaseBindings()` and its form requests;
  `config.TEMPLATE.inc.php` (no `[logs]` section). Tags: pkp-lib
  `3_5_0-0` (2025-06-16) to `3_5_0-7` (2026-12-04) all contain
  08d4cf9c89 and the same handler. 3.4 (pkp-lib `origin/stable-3_4_0`
  c0bff44f51, OJS `upstream/stable-3_4_0`): `PKPContainer.inc.php` has
  the same `shouldReport()`, but no form request or
  `ValidationException` under `api/` or `classes/` (the API is Slim,
  with its own error handling). 3.3 (pkp-lib `origin/stable-3_3_0`
  1b0700cb7f): a handler in `PKPApplication.inc.php`, no form requests.
- Introduced: `git blame` on `shouldReport()` gives 6516f3673d
  (`pkp/pkp-lib#12841`, 2026-06-02), which moved the handler out of
  `PKPContainer` unchanged; there the line goes back past e3f570bc37
  (PSR-12 reformat, 2021), before any form request. 8dc866afa3
  (`pkp/pkp-lib#12841`) replaced `error_log()` by `Log::error()` on
  `main`. 08d4cf9c89 is the squash of PR `pkp/pkp-lib#10497`; the PR's
  discussion already quotes such a log line ("This can be seen in the
  PHP error log, for example: Illuminate\Validation\ValidationException:
  The email has already been taken.").
- Upstream: only the origin issue and its PR match;
  `pkp/pkp-lib#12091` (closed; a discussion with one participant) was a
  different fault, a `count()` error.
- Fix trial: `fix.diff` is the PR's change rebased to the app root,
  applied with `node bin/try-fix.js` to each `main` app;
  `fix-stable-3_5_0.diff` the same way with `PKP_E2E_LINE=stable-3_5_0`
  to OJS and OMP. Each: the walk with the fix in, the handler check
  with it in and after the revert.
- Not driven: 3.4 and 3.3 (code only); the `daily` channel's file (the
  dataset uses `errorlog`; the same default formatter, read in the
  code).
