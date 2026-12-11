# A reader who opens the same page twice within one second is counted twice in the usage statistics

- **Severity** medium
- **Effort** small
- **Kind** defect
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: OJS, OMP, OPS (code)
  - 3.3: none (code; the usageStats plugin merges a repeat in the same second)
- **Introduced** `pkp/pkp-lib#8109` for `pkp/pkp-lib#6782` · [86acb07066](https://github.com/pkp/pkp-lib/commit/86acb0706615cf3217756418176987e8a599c4ac) · 2021-07-16 · Bozana Bokan (bozana)
- **Upstream** pkp/pkp-lib#13000 (open) is this report's origin. Its PR pkp/pkp-lib#14017 (open, against `stable-3_5_0`) carries the fix among many other usage statistics changes; `main` has no PR yet. PRs pkp/ojs#6235, pkp/omp#2652 and pkp/ops#1579 (open) belong to the same issue. pkp/pkp-lib#8404 (open) asks for a test of this case.
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13000`
- **Checked** 2026-12-11, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

A reader opens an article's page twice within the same second, for
example by pressing Reload as soon as the page shows. Once the day is
processed, Statistics › "Articles" shows 2 "Abstract Views" for that
visit. Expected: 1, as for two loads 1 to 29 seconds apart, which the
processing already counts once.

Every extra load in that second adds one view, whether of a work's
page, a file download or an issue's page. The unique counts stay
right. No screen shows the excess.

## Impact

- **Lost**: correct usage figures. The extra view goes into the
  Statistics pages and into the COUNTER "Total_Item_Investigations"
  (and "Total_Item_Requests" for a file), where COUNTER's rules say a
  repeat within 30 seconds counts once. Nobody is told.
- **Who**: the views of readers whose browser asks for the same address
  twice in one second: a quick reload or a double click on a link. On
  released versions that is a small share of ordinary reading. On OJS
  `main` only, a separate fault adds such repeats to every view of an
  HTML galley that names a picture or style sheet that was never
  uploaded: the browser's request for the missing file is answered with
  the galley and logged as another view in the same second
  ([U64 OJS2](https://github.com/pkp/e2e/blob/main/docs/specs/U64-usage-statistics.md#ojs2),
  unreleased; 3.5 and older answer such a request with 404).
- **Way round**: none on screen. After the fix, an administrator can
  recount a month with `lib/pkp/tools/reprocessUsageStatsMonth.php`
  from the log files the install keeps in `usageStats/archive`.

Medium: totals that journals report to funders and that libraries read
in COUNTER reports are too high, silently, but on released versions
only for the rare same-second repeats. It would be high if ordinary
single views produced such repeats on most installs; the one case that
does is OJS2's, on unreleased `main`, with its own fix.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for `main`, journal `publicknowledge`
  (press and server `publicknowledge` for OMP and OPS), installed or
  loaded no later than yesterday: step 3 dates the visits yesterday,
  and the processing refuses a log dated before the install.
- A shell on the server, in the directory of the usage logs,
  `<files_dir>/usageStats/usageEventLogs` (`files_dir` as in
  `config.inc.php`).

Steps (OJS; OMP and OPS in brackets):

1. Request the page of submission 17, "Antimicrobial, heavy metal
   resistance and plasmid profile of coliforms isolated from nosocomial
   infections in a hospital in Isfahan, Iran", twice in a row, signed
   out, naming an ordinary browser (the processing drops requests from
   `curl`'s own name as a robot's):

   ```sh
   url=<base URL>/index.php/publicknowledge/en/article/view/17
   ua='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
   curl -s -o /dev/null -A "$ua" "$url"; curl -s -o /dev/null -A "$ua" "$url"
   ```

   [OMP: `/index.php/publicknowledge/en/catalog/book/5`, "Bomb Canada and
   Other Unkind Remarks in the American Media". OPS:
   `/index.php/publicknowledge/en/preprint/view/2`, "The Facets Of Job
   Satisfaction: A Nine-Nation Comparative Study Of Construct
   Equivalence".]
2. Check that the two loads share one second:
   `tail -n 2 usage_events_$(date +%Y%m%d).log` shows two lines for the
   work with the same `"time"`. If the times differ, remove the two
   lines (`sed -i '$d' usage_events_$(date +%Y%m%d).log`, twice) and
   take step 1 again.
3. Let the day be processed. The daily "Usage statistics file loader
   task" processes the previous day's log, and the Statistics pages end
   their ranges at yesterday. To see it the same day, move today's lines
   to yesterday, then run the task and the job queue from the app's
   root:

   ```sh
   today=$(date +%Y%m%d); yesterday=$(date -d yesterday +%Y%m%d)
   sed -E "s/\"time\":\"$(date +%F) /\"time\":\"$(date -d yesterday +%F) /" usage_events_$today.log >> usage_events_$yesterday.log
   rm usage_events_$today.log

   cd <the app's root>
   php lib/pkp/tools/scheduler.php test '--name=APP\tasks\UsageStatsLoader'
   php lib/pkp/tools/jobs.php work --stop-when-empty
   ```
4. Sign in as `dbarnes` and open Statistics › "Articles" [OMP
   "Monographs", OPS "Preprints"]. Read the work's row.

**Expected.** "Abstract Views" 1 and "Total" 1.

**Observed.** The log's two lines (OJS):

```
{"time":"2026-12-11 12:23:46", ..., "canonicalUrl":".../index.php/publicknowledge/article/view/17", "assocType":1048585, "submissionId":17, ...}
{"time":"2026-12-11 12:23:46", ..., "canonicalUrl":".../index.php/publicknowledge/article/view/17", "assocType":1048585, "submissionId":17, ...}
```

After step 4 the row reads "Abstract Views" 2 and "Total" 2 in all
three apps, on `main` and on 3.5. The day's COUNTER figures for the
work read 2 total investigations and 1 unique investigation. No error
shows and the server logs none.

With the second load two seconds after the first, the row reads 1; with
a third load 35 seconds after that, 2. So repeats 1 to 29 seconds apart
are merged, and only the same second is missed.

## Cause

Before the figures are compiled, the job `RemoveDoubleClicks` calls
`PKPTemporaryTotalsDAO::removeDoubleClicks()`, which applies COUNTER's
rule (Code of Practice 7.2): two requests for the same address by the
same user (IP address and browser) within 30 seconds count once, and
the earlier one is removed. The statement removes a line only when a
later line of the same user and address comes more than 0 seconds after
it
([line 104](https://github.com/pkp/pkp-lib/blob/6d030f98dd218b3afc1629a2534c4f21ef139835/classes/statistics/PKPTemporaryTotalsDAO.php#L104),
and line 123 in the MySQL branch):

```sql
EXTRACT(EPOCH FROM (ustt.date - ust.date)) < ? AND
EXTRACT(EPOCH FROM (ustt.date - ust.date)) > 0 AND
ust.line_number < ustt.line_number
```

The log records times to the second, so two requests in the same
second have a difference of 0 and both stay. The condition
`ust.line_number < ustt.line_number` already tells the earlier line
from the later one, so the `> 0` is not needed to keep a line from
matching itself; it only drops the same-second case.

Reach:

- One shared DAO method serves OJS, OMP and OPS, on PostgreSQL and on
  MySQL and MariaDB: both branches have `> 0` (code; the three apps
  walked on PostgreSQL).
- Every kind of line goes through it: a work's page, file downloads,
  issue pages, issue galleys, the context's home page (code; work pages
  walked).
- The Statistics pages' views (`metrics_submission`) and the COUNTER
  daily and monthly totals are built from what is left (walked).
- The unique investigations and requests do not use this statement.
  They count one per user, work and hour, comparing hours instead of
  seconds: on PostgreSQL, the same clock hour
  (`EXTRACT(HOUR FROM …) = EXTRACT(HOUR FROM …)`); on MySQL, less than
  an hour apart (`TIMESTAMPDIFF(HOUR, …) = 0`). A same-second pair is
  one unique on both (walked on PostgreSQL: 2 total, 1 unique).
- On OJS `main`, U64 OJS2's extra galley views come in the same second
  as the view, so they stay for this reason too.

## Proposed fix

A proposal, tried on `main`:
[`fix.diff`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/same-second-view-counts-twice/fix.diff)
holds only the change PR pkp/pkp-lib#14017 makes to
`removeDoubleClicks()`, applied to OJS, OMP and OPS. With it the Steps
give Expected: the two same-second lines leave one, and the row reads
"Abstract Views" 1 in all three apps. The control (a second load two
seconds later and a third 35 seconds after that) reads 2 with the fix
and without it.

Recommended: count a same-second repeat as a double click, in both
branches of `PKPTemporaryTotalsDAO::removeDoubleClicks()`:

```diff
-                        EXTRACT(EPOCH FROM (ustt.date - ust.date)) > 0 AND
+                        EXTRACT(EPOCH FROM (ustt.date - ust.date)) >= 0 AND
…
-                    TIMESTAMPDIFF(SECOND, ust.date, ustt.date) > 0 AND
+                    TIMESTAMPDIFF(SECOND, ust.date, ustt.date) >= 0 AND
```

**Alternatives:**

- Drop the lower bound altogether. The same result, since the log is
  written in time order, but `>= 0` keeps the statement safe for a log
  whose lines are not in order.
- Filter repeats when the log is written, in `LogUsageEvent`. It would
  need state across requests and change what the log holds; the
  processing is where COUNTER's rules live.

**What goes with it:**

- A release note: total views and downloads can be slightly lower
  than before for the same visits.
- No repair: figures already compiled stay; a month can be recounted
  from its archived logs with `lib/pkp/tools/reprocessUsageStatsMonth.php`.
- `main` needs its own port: PR pkp/pkp-lib#14017 is against
  `stable-3_5_0` and also reworks the monthly compile job, adds jobs
  that clear the compiled day-by-day figures, adds date indexes and
  changes other statistics code (39 files). The two lines apply alone.
  Backport: the same two lines on 3.5 and 3.4.
- A test of the statement on a real database, PostgreSQL and MySQL:
  rows in `usage_stats_total_temporary_records` with two lines of one
  user in the same second, then `removeDoubleClicks()`, then one line
  left, as `pkp/pkp-lib#8404` asks. The existing `RemoveDoubleClicksTest`
  mocks the DAO, so this needs fixtures.

Small: two operators in one method, and a test with fixture rows.

## Evidence

- Kept script, which takes the Steps on an install freshly loaded from
  PKP's default test dataset (pkp/datasets 3369007d, 2026-12-10, the
  `main` and `stable-3_5_0` PostgreSQL dumps):
  [`shared/playwright/checks/issues/same-second-view-counts-twice/walk.js`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/same-second-view-counts-twice/walk.js),
  with `lib.js` beside it. `MODE=nb` runs the control. The fix was tried
  by applying `fix.diff` to the three checkouts, running the script and
  the control, then the control again without the fix.
- Where the walk differs from the Steps:
  - The walk loads the page in a browser: it opens the list, presses
    the work's title just after a whole second, and presses Reload at
    once, so the two loads (about 0.3 s each) share one second.
  - Step 1's two `curl` requests were checked separately on `main`
    (OJS), up to the log: three pairs, each pair's two lines in one
    second (each request took 0.1 to 0.2 s). The address needs the
    `/en/`: without it the app answers with a redirect, which is not
    logged.
  - The browser named itself as an ordinary desktop Chrome, since 3.5's
    list of robots holds the test browser's own name.
  - The dataset carries a usage log of the day pkp's CI built it, which
    the task processes too. Its compile jobs replace a day's figures by
    date, so the walk added the moved lines to yesterday's log rather
    than giving them a file of their own. That log holds no visit to the
    three works.
- Branch tips: OJS `main` 8e9a4c06ac, OMP 6a5931fa9, OPS 6971e67294,
  lib/pkp 6d030f98dd (2026-12-10); OJS `stable-3_5_0` de74352074, OMP
  f9910f58e, OPS d32fe2c0b1, lib/pkp ce61febf00; OJS `stable-3_4_0`
  792fe5d38b, OMP a8de4e90f, OPS 145015da42, lib/pkp c0bff44f51; OJS
  `stable-3_3_0` 8c435cf489 with usageStats plugin efdd448eee. MySQL
  not walked.
- 3.5 (walked, and read): `removeDoubleClicks()` has the same two
  conditions.
- 3.4 (code): `classes/statistics/PKPTemporaryTotalsDAO.php` (lib/pkp
  c0bff44f51) lines 103 and 122 hold `> 0`. OJS, OMP and OPS's
  `classes/tasks/UsageStatsLoader.php` chain the job `RemoveDoubleClicks`,
  which calls it. OJS's older job `CompileUsageStatsFromTemporaryRecords`
  also calls it, but nothing creates that job.
- 3.3 (code): `plugins/generic/usageStats/UsageStatsLoader.inc.php`
  (efdd448eee) deletes the earlier record when
  `$secondsBetweenRequests < $timeFilter`, so a repeat in the same
  second is merged.
- Introduced: `git blame` on line 104 gives cdca81c767
  (`pkp/pkp-lib#9627`, 2024-01-18), which only split the statement
  over lines; `git log -S` finds the `> 0` first in 86acb07066
  (2021-07-16, "New Usage Stats Implementation"), whose PR GitHub
  lists as `pkp/pkp-lib#8109` (merged 2022-07-23).
- Upstream search (2026-12-11) by the symptom's words and by
  `removeDoubleClicks`: `pkp/pkp-lib#9627`, `pkp/pkp-lib#9636`,
  `pkp/pkp-lib#9822` and `pkp/pkp-lib#11717` are about the same
  statement's speed, not this case.
- Unverified: a file download or an issue page repeated in the same
  second was not walked (read in the code); the COUNTER reports were
  not downloaded, the figures were read in
  `metrics_counter_submission_daily`.
