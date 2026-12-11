# With "Only track monthly statistics", the day-by-day usage figures are never removed

- **Severity** low
- **Effort** medium
- **Kind** defect
- **Affects**
  - main: OJS, OMP, OPS (code)
  - 3.5: OJS, OMP, OPS (code)
  - 3.4: OJS, OMP, OPS (code)
  - 3.3: none (code; no "Monthly or Daily Statistics" setting)
- **Walked** no: the day-by-day rows must be loaded while their month is the current or last month and looked at once it has become older, so the steps need the clock to move on by two months, which no test install's can; a log of an older month processed today shows the opposite, since the job clears that month at once
- **Introduced** `pkp/pkp-lib#8184` for `pkp/pkp-lib#6782` · [0de87f3c53](https://github.com/pkp/pkp-lib/commit/0de87f3c5348cc8ea74470309e3ebd2e1b087332) · 2022-08-19 · Bozana Bokan (bozana)
- **Upstream** pkp/pkp-lib#13000 (open) is this report's origin. Its PR pkp/pkp-lib#14017 (open, against `stable-3_5_0`) carries a fix among many other usage statistics changes; `main` has no PR yet. PRs pkp/ojs#6235, pkp/omp#2652 and pkp/ops#1579 (open) belong to the same issue.
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13000`
- **Checked** 2026-12-11, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

Under Administration › Site Settings › "Statistics", "Monthly or Daily
Statistics" offers "Only track monthly statistics", the default, with
the note "Tracking daily statistics may increase your database size
considerably." With it chosen, the day-by-day COUNTER, institution and
geographical figures of each month are still kept for good: no job adds
them up into the monthly figures and then deletes them, so the database
grows as it would with "Track daily and monthly statistics".

Every figure the screens and reports show is right. The cost is the
database: its size, and the time of the daily statistics jobs, which
search these tables by date without an index and so slow down as the
tables grow.

## Impact

- **Lost**: nothing a user reads. The site keeps the day-by-day figures
  that the administrator chose not to keep, one row per work and day
  (per institution, and per country, region and city for the
  geographical ones), and each day's processing searches them all.
- **Who**: every installation with "Only track monthly statistics",
  from the day it starts processing visits. The rows grow with the
  number of works read each day.
- **Way round**: none on screen. On the server, an administrator can
  clear one month older than last month at a time with
  `lib/pkp/tools/reprocessUsageStatsMonth.php YYYYMM`, after copying
  that month's log files from `usageStats/archive` into
  `usageStats/stage`; it recompiles the month and deletes its
  day-by-day rows. A database administrator can also delete the rows of
  those months from the three day-by-day tables by hand.

Low: no figure is wrong and no task fails; the setting silently does
not do what it says, and the daily jobs grow slower with the tables. It
would be medium if that growth were shown to push the daily jobs past
their time limit on large installs, which was not measured.

## Steps to reproduce

Preconditions:

- An install of OJS, OMP or OPS whose "Usage statistics file loader
  task" and job queue have run every day since at least the start of a
  month older than last month (for example since 2026-10-01, read on
  2026-12-11).
- Readers visited the journal in that month.
- Administration › Site Settings › "Statistics": "Monthly or Daily
  Statistics" reads "Only track monthly statistics" (the default).

Steps:

1. After the day's task and its jobs have run, read the months the
   day-by-day tables hold:

   ```sql
   SELECT 'counter' AS t, to_char(date, 'YYYYMM') AS month, count(*) FROM metrics_counter_submission_daily GROUP BY 2
   UNION ALL SELECT 'institution', to_char(date, 'YYYYMM'), count(*) FROM metrics_counter_submission_institution_daily GROUP BY 2
   UNION ALL SELECT 'geo', to_char(date, 'YYYYMM'), count(*) FROM metrics_submission_geo_daily GROUP BY 2
   ORDER BY 1, 2;
   ```

   (On MySQL and MariaDB, `DATE_FORMAT(date, '%Y%m')`.)

**Expected.** Rows only for this month and last month (2026-12 and
2026-11). October's were compiled into the monthly tables
(`metrics_counter_submission_monthly`,
`metrics_counter_submission_institution_monthly` and
`metrics_submission_geo_monthly`) and removed.

**Observed (code).** Rows for every month since the install began
processing visits, October included.

## Cause

Nothing ever clears a month's day-by-day rows once the month is older
than last month. The loader deletes a day's rows only to replace them,
before it reloads that day
(`PKPTemporaryTotalsDAO::deleteCounterSubmissionDailyByLoadId()` and its
two siblings, by `load_id` or date). The only other delete is in the job
`PKP\jobs\statistics\CompileMonthlyMetrics`
([`jobs/statistics/CompileMonthlyMetrics.php`](https://github.com/pkp/pkp-lib/blob/6d030f98dd218b3afc1629a2534c4f21ef139835/jobs/statistics/CompileMonthlyMetrics.php#L52-L63)),
and only for a month that is neither the current month nor last month:

```php
if (!$this->site->getData('keepDailyUsageStats') && $this->month != $currentMonth && $this->month != $lastMonth) {
    $geoService->deleteDailyMetrics($this->month);
}
```

`PKPUsageStatsLoader::executeActions()` queues that job only for the
months of the log files it processed in that run
(`considerMonthForStatsAggregation()`). The daily task processes
yesterday's log, whose month is the current month, or last month on
the 1st. So in ordinary running the job never meets a month it may
clear, and a month's rows stay after it becomes older than last month.
Only reprocessing an older month (`lib/pkp/tools/reprocessUsageStatsMonth.php`)
removes that month's rows.

The job came to pkp-lib in 0de87f3c53 ("fix CompileMonthlyMetrics
job", no motive given). The OJS job it replaced (8a756b6b33, 2022-03-09)
excepted only the current month, so the run on the 1st cleared the
month that had just ended. 0de87f3c53 excepted last month too, but
added nothing that clears that month later. The loader's `isMonthValid()`
then still refused a late log of last month; since a4717a10fd
(`pkp/pkp-lib#9679`, 2024-02-01, "allow processing of the log files
from the last month") it accepts one, and that needs last month's
day-by-day rows, because the month's totals are rebuilt from them.

The daily jobs search these tables by date. Each day's load deletes the
day's rows with `where load_id = ? or date = ?`, and each run's monthly
job filters by `to_char(date, 'YYYYMM') = ?` (the SUSHI and geo query
builders' `addMonthlyMetrics()`). On `main` the day-by-day tables have
no index on `date` (`MetricsMigration`: `load_id`, `context_id`,
`submission_id`, and unique keys that start with `load_id`), so both
read the whole table, which only grows.

Reach:

- The three day-by-day tables: `metrics_counter_submission_daily`,
  `metrics_counter_submission_institution_daily` and
  `metrics_submission_geo_daily` (code).
- No screen, download or COUNTER report reads these tables; the
  geographical and COUNTER reads use the monthly tables only
  (`PKPStatsGeoQueryBuilder`, `PKPStatsSushiQueryBuilder`) (code).
- Rows kept from before the setting was switched to "Only track
  monthly statistics" stay too (code).

## Proposed fix

A proposal, not tried: its check needs the same two months as the
Steps.

Recommended: the change PR pkp/pkp-lib#14017 makes for this part, in
three pieces:

- A scheduled task, `PKP\task\DeleteCompiledDailyUsageStats`, runs on
  the 1st of each month at noon and, while "Only track monthly
  statistics" is chosen, queues `DeleteCompiledDailyMetrics` for the
  month two months back, one job per day-by-day table.
- Each job deletes that month's day-by-day rows only when their sums
  equal the month's totals, so rows that were not compiled yet stay.
- A CLI tool, `tools/deleteCompiledDailyUsageStats.php`, clears the
  older months already stored.

It keeps last month's rows until the 1st after it, so a late log of
last month still finds them, as a4717a10fd needs. The same PR's
`I13000_UsageStatsIndexes` adds the missing `date` indexes to the
day-by-day tables (and `month` indexes to the monthly ones); it serves
installs that keep daily figures too, and can go in on its own.

**Alternatives:**

- Drop the `!= $lastMonth` exception again, so the 1st's run clears
  the month that just ended. A late log of that month, which the loader
  accepts since a4717a10fd, would then rebuild the month's totals from
  its own day alone and lose the rest.
- Add the month two months back to the loader's months, so each daily
  run compiles and clears it. It repeats the work every day, and every
  repeat meets the fault of
  [pkp-lib-13000-monthly-job-retry-wipes-month](https://github.com/pkp/e2e/blob/main/docs/issues/pkp-lib-13000-monthly-job-retry-wipes-month.md):
  a second run of the monthly job for a cleared month wipes its totals.
  A clearing step needs the sums check of the recommended fix.

**What goes with it:**

- The rows already stored: the PR's CLI tool, which an administrator
  runs once. The PR has no upgrade step that runs it.
- The fix of the retry fault named above, which the same PR carries;
  this fix should not go in without it.
- `main` needs its own port; PR pkp/pkp-lib#14017 is against
  `stable-3_5_0`.
- A test: with "Only track monthly statistics", the task run on a 1st
  deletes the day-by-day rows of the month two months back whose sums
  match the monthly totals, and keeps those that do not.

Medium: a new scheduled task and job, a CLI tool for stored rows, their
tests, and a port to `main`.

## Evidence

- No kept script and no fix trial. The test installs run on the real
  clock (no libfaketime on the VM, and no root to add it), and seeding
  October's day-by-day rows with SQL is not a precondition a person
  could take through the screens. A log of an older month does not help:
  processed today through the daily task (with `counterR5StartDate` set
  earlier than the install) or through the reprocess tool, its month is
  already older than last month, and `CompileMonthlyMetrics` deletes its
  day-by-day rows at once.
- Code read on `main` (lib/pkp 6d030f98dd, 2026-12-10, the same in OJS
  8e9a4c06ac, OMP 6a5931fa9 and OPS 6971e67294):
  `jobs/statistics/CompileMonthlyMetrics.php`,
  `classes/task/PKPUsageStatsLoader.php` (`executeActions()`,
  `isMonthValid()`, `considerMonthForStatsAggregation()`),
  `classes/statistics/PKPTemporaryTotalsDAO.php` (lines 178–192),
  `classes/migration/install/MetricsMigration.php`,
  `tools/reprocessUsageStatsMonth.php`, the geo and SUSHI query
  builders' reads and deletes.
- 3.5 (code): lib/pkp ce61febf00: the job and the loader's
  `executeActions()` are the same as `main`.
- 3.4 (code): lib/pkp `stable-3_4_0` c0bff44f51: the same job
  (`Services::get()` in place of `app()->get()`) and the same
  `isMonthValid()` exceptions.
- 3.3 (code): no such setting or job; the usageStats plugin
  (efdd448eee) writes one `metrics` table.
- Introduced: `git blame` on the condition gives 0de87f3c53
  (2022-08-19), which created the pkp-lib job with the
  `!= $lastMonth` exception; GitHub lists its PR as `pkp/pkp-lib#8184`.
  OJS 648b038a12 removed the app's job of 8a756b6b33 the same day,
  whose condition was `$this->month != $currentMonth` alone.
  `git show 0de87f3c53:classes/task/PKPUsageStatsLoader.php`:
  `isMonthValid()` excepted only the current month until a4717a10fd.
- The PR's change was read at its head 275f97250e (2026-12-10), not
  applied.
- Unverified: how much the growth slows the daily jobs on a large
  install.
