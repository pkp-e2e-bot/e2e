# Reprocessing an older month's usage statistics can wipe its geographical figures when the monthly job is retried

- **Severity** medium
- **Effort** medium
- **Kind** defect
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: OJS, OMP, OPS (code)
  - 3.3: none (code; no monthly job)
- **Introduced** `pkp/pkp-lib#8184` for `pkp/pkp-lib#6782` · [0de87f3c53](https://github.com/pkp/pkp-lib/commit/0de87f3c5348cc8ea74470309e3ebd2e1b087332) · 2022-08-19 · Bozana Bokan (bozana)
- **Upstream** pkp/pkp-lib#13000 (open) is this report's origin. Its PR pkp/pkp-lib#14017 (open, against `stable-3_5_0`) carries a fix among many other usage statistics changes; `main` has no PR yet. PRs pkp/ojs#6235, pkp/omp#2652 and pkp/ops#1579 (open) belong to the same issue.
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13000`
- **Checked** 2026-12-11, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

An administrator reprocesses the usage statistics of a month older than
last month, with "Only track monthly statistics" (the default). If the
monthly job that compiles the month's totals runs a second time, for
example after it failed part way and is retried, the month's
geographical figures are gone: the "Download Geographic" file of the
Statistics pages lists no country for that month. Nothing says the
figures were lost. Reprocessing the month again from the log files the
install keeps restores them.

## Impact

- **Lost**: the month's geographical usage figures (countries, regions,
  cities), silently. A second run after a complete first run wipes the
  month's COUNTER totals too.
- **Who**: administrators who reprocess a month older than last month
  with `lib/pkp/tools/reprocessUsageStatsMonth.php`, on an install that
  keeps monthly statistics only, when the monthly job then runs twice.
  The job queue retries it by itself (up to three times) after a
  database error or a run past the job's 60-second limit, and an
  administrator can press "Try Again" under Administration › "View
  Failed Jobs". The daily processing never meets it: it compiles only
  the current month and last month, whose day-by-day figures the job
  keeps, so a second run there rebuilds the same totals.
- **Way round**: reprocess the month once more. The processed log files
  stay in `<files_dir>/usageStats/archive` (left in place by default,
  or compressed to `.gz` with "Compress Logs", which the processing
  reads too); nothing in the app deletes them. An install whose
  administrator cleared that folder has lost the month for good.

Medium: a month's figures are lost silently, but only when an older
month is reprocessed and its job runs twice, and the kept log files
rebuild them. It would be high if the daily processing reached it.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for `main`, journal `publicknowledge`
  (press and server `publicknowledge` for OMP and OPS), with "Monthly
  or Daily Statistics" at "Only track monthly statistics" (the
  default).
- A shell on the server, and `psql` on the install's database.

The month is September 2026 (`202609`), read in December 2026; any month
older than last month does.

Steps (OJS; OMP and OPS in brackets):

1. Sign in as `admin`. Under Administration › "Site Settings" ›
   "Statistics", set "Geographical Statistics" to "Collect the
   visitor's country" and press "Save".
2. Put log files of the month into `<files_dir>/usageStats/stage`, as
   the archived files of a month with visits from abroad would be: three
   views of submission 17 [OMP: 5, `catalog/book/5`; OPS: 2,
   `preprint/view/2`], two on 10 September (one from Germany, one from
   Canada) and one on 11 September (Germany). `usage_events_20260910.log`
   holds two lines like this one (the second with `"time":"2026-09-10 09:20:00"`,
   another `"ip"` and `"country":"CA"`), and `usage_events_20260911.log`
   one, dated `2026-09-11 10:05:00`:

   ```
   {"time":"2026-09-10 08:15:00","ip":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","userAgent":"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36","canonicalUrl":"<base URL>/index.php/publicknowledge/article/view/17","assocType":1048585,"contextId":1,"submissionId":17,"representationId":null,"submissionFileId":null,"fileType":null,"country":"DE","region":null,"city":null,"institutionIds":[],"version":"3.6.0.0","issueId":null,"issueGalleyId":null}
   ```

   (`"version"` is the install's version.) On an install with visits of
   its own, copy the month's files from `usageStats/archive` instead.
3. From the app's root, run
   `php lib/pkp/tools/reprocessUsageStatsMonth.php 202609`. It queues
   the month's jobs. Open no page of the site until step 7, so that the
   jobs wait for the queue.
4. Stand in for a monthly job that fails after its geographical part:
   make the COUNTER totals table refuse changes for a while. In `psql`:

   ```sql
   ALTER DATABASE <database> SET lock_timeout = '3s';
   ```

   and, in a second `psql` session left open:

   ```sql
   BEGIN; LOCK TABLE metrics_counter_submission_monthly IN SHARE MODE;
   ```

   (On a large install a run past the job's time limit, or any database
   error in the COUNTER part, does the same.)
5. Run the job queue from the app's root,
   `php lib/pkp/tools/jobs.php work --stop-when-empty`, again until the
   `jobs` table is empty (the queue waits 5 seconds between attempts).
   `CompileMonthlyMetrics` fails three times on the lock and moves to
   the failed jobs.
6. End the second session (`ROLLBACK;`), then run
   `ALTER DATABASE <database> RESET lock_timeout;`.
7. As `admin`, open Administration › "View Failed Jobs" and press "Try
   Again" on the `PKP\jobs\statistics\CompileMonthlyMetrics` row. Run
   `jobs.php work --stop-when-empty` again.
8. Sign in as `dbarnes`, open Statistics › "Articles" [OMP
   "Monographs", OPS "Preprints"], open the date range, type the Custom
   Range 2026-09-01 to 2026-09-30 and press "Apply". ("All dates" starts
   at the journal's first publication, which on the dataset is the day
   it was built.) Press "Download Report", then "Download Geographic".

**Expected.** The file lists the month's views by country (OJS):

```
"Date Range","2026-09-01 to 2026-09-30"
"Sections","All Sections"
"Issues","All Issues"
Country,Total,Unique
Germany,2,2
Canada,1,1
```

**Observed.** On all three apps, on `main` and on 3.5, the file holds
only its first lines and no country (OJS):

```
"Date Range","2026-09-01 to 2026-09-30"
"Sections","All Sections"
"Issues","All Issues"
Country,Total,Unique
```

"Try Again" answers "Failed job redispatched successfully." and the job
then succeeds. In the database, after step 5 the month's geographical
totals and day-by-day geographical rows are both empty, while its
COUNTER day-by-day rows are still there; after step 7 the COUNTER
totals are back and the COUNTER day-by-day rows are cleared. No error
shows on screen. Without steps 4 to 7 (the job runs once), the file
lists the two countries.

## Cause

`PKP\jobs\statistics\CompileMonthlyMetrics::handle()`
([`jobs/statistics/CompileMonthlyMetrics.php`](https://github.com/pkp/pkp-lib/blob/6d030f98dd218b3afc1629a2534c4f21ef139835/jobs/statistics/CompileMonthlyMetrics.php#L46-L64))
does, in one job and without a transaction, for a month older than last
month while daily figures are not kept:

1. delete the month's geographical totals, rebuild them from the
   day-by-day geographical rows, delete those rows;
2. the same for the COUNTER totals.

So the job destroys its own source. A second run deletes the month's
totals again and rebuilds them from day-by-day rows that are no longer
there. After a run that stopped in part 2, that wipes the geographical
totals; after a complete run, both kinds.

0de87f3c53 brought the delete-then-rebuild into the same job as the
deletion of the day-by-day rows (OJS's job before it, 8a756b6b33, only
added totals). The job was limited to one attempt until
7a0db7c633 (`pkp/pkp-lib#9762`, PR `pkp/pkp-lib#9763`, 2024-02-23, on
`stable-3_4_0`; 1fec34e984 is its cherry-pick on `main`) removed
`$tries = 1`; since then the queue repeats it up to three times
(`BaseJob::$tries`), and before then the "Try Again" of the failed jobs
did.

Reach:

- Only a month older than last month: for the current and last month
  the job deletes no day-by-day rows (see
  [pkp-lib-13000-monthly-only-keeps-daily-figures](https://github.com/pkp/e2e/blob/main/docs/issues/pkp-lib-13000-monthly-only-keeps-daily-figures.md)).
  That is a month reprocessed with `reprocessUsageStatsMonth.php`, or a
  late log file of an older month that was never processed (the loader
  refuses one for a month that already has totals) (code).
- The reprocess tool itself deletes the month's geographical and COUNTER
  totals before it queues the jobs, and the reprocessed logs rebuild the
  day-by-day rows before the monthly job runs, so the tool alone is
  safe (walked: the job run once lists the countries).
- The geographical totals (`metrics_submission_geo_monthly`), read by
  "Download Geographic" (walked). The COUNTER totals (`metrics_counter_submission_monthly`
  and `metrics_counter_submission_institution_monthly`) are wiped only
  by a second run after a complete one (code); while the job fails in
  its COUNTER part they are missing, and come back when a run succeeds
  (walked).

## Proposed fix

A proposal, tried on `main`:
[`fix.diff`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/monthly-job-retry-wipes-month/fix.diff)
holds the change PR pkp/pkp-lib#14017 makes for this part, applied
alone to OJS, OMP and OPS. With it the Steps give Expected in all
three apps: after step 5 the month's geographical totals and day-by-day
rows are still there, and after step 7 the file lists Germany 2 and
Canada 1 while the month's day-by-day rows are cleared. The control
(the job run once) lists the same with the fix and without it.

Recommended: that change.

- `CompileMonthlyMetrics` no longer deletes day-by-day rows. It calls
  the geo and SUSHI services' new `compileMonthlyMetrics()`, which
  deletes and rebuilds the month's totals inside one transaction, and
  does nothing for a month older than last month that has no day-by-day
  rows left, so the totals a first run built stay.
- The deletion moves to a new job, `DeleteCompiledDailyMetrics`, queued
  by the loader after the compile jobs for each month older than last
  month, one job per day-by-day table. It deletes a month's rows only
  when their sums equal the month's totals.

**Alternatives:**

- A transaction around each part of the current job. A run that stops
  in the COUNTER part has already committed the geographical part, and
  the next run wipes it as before: the early return for a month without
  day-by-day rows is what keeps the totals.
- Restore `$tries = 1`. The queue no longer repeats the job, but "Try
  Again" still does, and so does any second dispatch.

**What goes with it:**

- The fix for
  [pkp-lib-13000-monthly-only-keeps-daily-figures](https://github.com/pkp/e2e/blob/main/docs/issues/pkp-lib-13000-monthly-only-keeps-daily-figures.md)
  (the day-by-day rows never removed) builds on the same deletion job,
  and the same PR carries both.
- `main` needs its own port; the part applies there as it stands.
  Backport: 3.5 and 3.4 have the same job.
- A test: run `CompileMonthlyMetrics` for a month older than last month
  twice in a row; the month's geographical and COUNTER totals are the
  same after the second run. A second case stops the first run after
  its geographical part.

Medium: the job, two services and three query builders, a new job, and
tests.

## Evidence

- Kept script, which takes the Steps on an install freshly loaded from
  PKP's default test dataset (pkp/datasets 3369007d, 2026-12-10, the
  `main` and `stable-3_5_0` PostgreSQL dumps):
  [`shared/playwright/checks/issues/monthly-job-retry-wipes-month/walk.js`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/monthly-job-retry-wipes-month/walk.js),
  with `lib.js` beside it. `MODE=control` runs the same without steps
  4 to 7. The fix was tried by applying `fix.diff` to the three
  checkouts, running the script and the control, then the control again
  without the fix.
- Where the walk differs from the Steps: the script writes the log
  files, holds the table and runs the queue itself, and reads the
  month's rows in the database after steps 5 and 7.
- `fix.diff` is the PR's change at its head 275f97250e (2026-12-10) to
  `CompileMonthlyMetrics`, the geo and SUSHI services and query
  builders, the new `DeleteCompiledDailyMetrics` and the loader, cut
  from the rest of the PR: the jobs extend `BaseJob` in place of the
  PR's new `UsageStatsJob`, and the PR's scheduled task, CLI tool and
  indexes are left out. It applies to `main` and to 3.5.
- Branch tips: OJS `main` 8e9a4c06ac, OMP 6a5931fa9, OPS 6971e67294,
  lib/pkp 6d030f98dd (2026-12-10); OJS `stable-3_5_0` de74352074, OMP
  f9910f58e, OPS d32fe2c0b1, lib/pkp ce61febf00; lib/pkp
  `stable-3_4_0` c0bff44f51. MySQL not walked.
- Code read on `main`: `jobs/statistics/CompileMonthlyMetrics.php`,
  `jobs/BaseJob.php` (`$tries = 3`, `$maxExceptions = 3`,
  `$timeout = 60`, `$failOnTimeout = false`, `$backoff = 5`),
  `classes/task/PKPUsageStatsLoader.php` (`processFile()` skips the date
  and month checks for files the reprocess tool names),
  `tools/reprocessUsageStatsMonth.php`,
  `jobs/statistics/ArchiveUsageStatsLogFile.php`, the geo and SUSHI
  query builders' `addMonthlyMetrics()`, `deleteMonthlyMetrics()` and
  `deleteDailyMetrics()`.
- 3.4 (code): lib/pkp c0bff44f51: the same job (`Services::get()`),
  `BaseJob::$tries = 3`, and the failed jobs' redispatch in
  `api/v1/jobs/PKPJobHandler.php`.
- 3.3 (code): no such job; the usageStats plugin (efdd448eee) writes
  one `metrics` table.
- Introduced: `git blame` on the job's lines gives 0de87f3c53
  (2022-08-19), which created the pkp-lib job with
  `deleteMonthlyMetrics()` before `addMonthlyMetrics()`; GitHub lists
  its PR as `pkp/pkp-lib#8184`.
- Unverified: how long the job runs on a large install, and so how
  often the time limit stops it; a second complete run was read in the
  code, not walked.
