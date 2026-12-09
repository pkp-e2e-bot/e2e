# Upgrading a large 3.3 install stops halfway with "Allowed memory size exhausted" and cannot be rerun

- **Severity** medium
- **Effort** medium
- **Kind** defect
- **Crash** server
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: OJS, OMP, OPS (code)
  - 3.3: none (code; the step came with 3.4)
- **Introduced** `pkp/pkp-lib#8941` for `pkp/pkp-lib#8933` · [25123ae8f5](https://github.com/pkp/pkp-lib/commit/25123ae8f56b6e289033c95682f14e7db7de7787) · 2023-05-31 · Vitalii Bezsheiko (Vitaliy-1)
- **Upstream** pkp/pkp-lib#9085 (open), this report's origin; open PR pkp/pkp-lib#9096 (with pkp/ojs#3948, which only moves OJS's pkp-lib pointer to it; OMP and OPS have no counterpart) proposes a fix that deletes event log entries, see Proposed fix
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#9085`
- **Checked** 2026-12-09, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

When an administrator upgrades a large 3.3 journal, press or preprint
server to 3.4 or later from the command line under a 128 MB memory
limit, the upgrade stops with PHP's "Allowed memory size of 134217728
bytes exhausted". It stops in the 3.4 step that renames the file-name
details of the activity log.

The database is left half converted. Running the upgrade again fails
at once with "A pre-flight check failed … column best.assoc_id does
not exist", and the site's home page answers with a server error.

It happens once the install's activity log holds about 200,000 "file
edited" entries, about 100,000 edits of submission files' details,
counted over the whole install: 225,000 entries failed and 150,000
passed. 128 MB is the limit `php.ini-production` sets; Debian's and
Ubuntu's command-line PHP sets none. The open pull request for the
origin issue makes the upgrade finish, but it deletes activity log
entries on the way.

## Impact

- **Lost:** the upgrade, and the site until the database is restored
  from the backup taken before it. There is no supported repair of the
  half-converted database, so without a backup the install can be
  neither upgraded nor used.
- **Who:** administrators upgrading a large install from 3.3 or older,
  such as a long-running journal or a host with many journals, where
  the command line limits PHP's memory to 128 MB or so; and, by the
  same code, the web upgrade page under the web server's limit (not
  tried). Upgrades from 3.4 or 3.5 do not run the 3.4 step.
- **Way round:** before upgrading, count the activity log by type:
  `SELECT event_type, count(*) FROM event_log GROUP BY event_type ORDER BY 2 DESC;`
  The install is at risk when `1342177296` ("file edited") or another
  type the step renames (`1342177281`, `1342177288`, `268435465`,
  `1073741849`, `1073741841`) counts more than 150,000; such an
  install is upgraded with a higher limit from the first run
  (`php -d memory_limit=4096M tools/upgrade.php upgrade`, as PKP's own
  staff advise in the origin issue). After a failure, restore the
  backup and run it that way. The `-d` flag is a command-line option,
  which a host can still forbid.

Medium: the upgrade every 3.3 install must take fails, but only for
large installs under a capped command-line limit, and raising the
limit gets round it. It would be high if such installs often had no
backup to return to.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for `stable-3_3_0` (a 3.3 install), OJS,
  OMP or OPS, on PostgreSQL.
- The install's activity log holds 300,000 "file edited" entries
  (`submission.event.fileEdited`). 3.3 writes two of them each time a
  submission file's details are saved without a new file, one for the
  file and one for the submission. The dataset holds 42 (OJS), 110
  (OMP) and 38 (OPS). The SQL below copies them, with their details,
  until there are 300,000:

  ```sql
  BEGIN;
  CREATE TEMP TABLE grow_src AS SELECT log_id FROM event_log WHERE event_type = 1342177296;
  CREATE TEMP TABLE grow_base AS SELECT max(log_id) AS m FROM event_log;
  CREATE TEMP TABLE grow_n AS SELECT ceil(300000.0 / count(*))::int - 1 AS k FROM grow_src;
  INSERT INTO event_log (log_id, assoc_type, assoc_id, user_id, date_logged, event_type, message, is_translated)
    SELECT e.log_id + b.m * g, e.assoc_type, e.assoc_id, e.user_id, e.date_logged, e.event_type, e.message, e.is_translated
    FROM event_log e JOIN grow_src s USING (log_id) CROSS JOIN grow_base b CROSS JOIN grow_n n CROSS JOIN generate_series(1, n.k) g;
  INSERT INTO event_log_settings (log_id, setting_name, setting_value, setting_type)
    SELECT es.log_id + b.m * g, es.setting_name, es.setting_value, es.setting_type
    FROM event_log_settings es JOIN grow_src s USING (log_id) CROSS JOIN grow_base b CROSS JOIN grow_n n CROSS JOIN generate_series(1, n.k) g;
  SELECT setval('event_log_log_id_seq', (SELECT max(log_id) FROM event_log));
  COMMIT;
  ```


Steps:

1. Replace the 3.3 code with the `main` code (3.5: the `stable-3_5_0`
   code), keeping `config.inc.php` and the files directory.
2. On the server, run the upgrade with a 128 MB limit, the value
   `php.ini-production` sets (Debian's and Ubuntu's command-line PHP
   sets none, so the flag is needed there):
   `php -d memory_limit=128M tools/upgrade.php upgrade`.
3. Run the upgrade again with the limit lifted:
   `php -d memory_limit=-1 tools/upgrade.php upgrade`.
4. Open the journal's home page, `/index.php/publicknowledge`.

**Expected:** step 2 runs every migration and ends with "Successfully
upgraded to version 3.6.0.0" (3.5: "3.5.0.7"), and the home page
opens.

**Observed:** step 2 stops after
`[migration: APP\migration\upgrade\v3_4_0\I8933_EventLogLocalized]`,
after about 15 seconds, with (PHP 8.3):

```
PHP Fatal error:  Allowed memory size of 134217728 bytes exhausted (tried to allocate 2097152 bytes) in lib/pkp/lib/vendor/laravel/framework/src/Illuminate/Database/Connection.php on line 427
```

Step 3 fails at once:

```
[A pre-flight check failed. The software was successfully upgraded to 3.3.9.9 but could not be upgraded further (to 3.6.0.0). Check and correct the error, then try again.]
ERROR: Upgrade failed: DB: SQLSTATE[42703]: Undefined column: 7 ERROR:  column best.assoc_id does not exist
```

Step 4 answers 500 with an empty page. The server log reads
`Uncaught PDOException: SQLSTATE[42703]: Undefined column: 7 ERROR:  column "id" does not exist`.

Control: with the dataset as shipped, or with 150,000 entries, step 2
ends with "Successfully upgraded to version 3.6.0.0" at 128M. With
225,000 entries it fails as above (OJS).

## Cause

`I8933_EventLogLocalized::renameSettings()` (pkp-lib,
`classes/migration/upgrade/v3_4_0/I8933_EventLogLocalized.php`) renames
the event log's file-name settings. For each event type in
`mapSettings()` it first loads the id of every entry of that type with
`DB::table('event_log')->where('event_type', $eventType)->pluck('log_id')`
(line 194). Only then does it cut the ids into chunks of
`CHUNK_SIZE` for the updates. Before that, the same method loads every
"revised" or "edited" entry that has a `name` setting
(`->pluck('e.log_id')`, line 181), which it uses to delete the
duplicate `originalFileName`.

`pluck()` fetches the whole result into PHP (`PDOStatement::fetchAll()`)
before it reduces it to ids, so memory grows with the number of
entries. The walk ran out at the "file edited" type (`0x50000010`):
the "uploaded" and "revised" types had already been renamed. The origin
issue's trace stops at the same query:
`select log_id from event_log where event_type = 1342177296`.

The installer has its own recovery for a failed upgrade, and a memory
error defeats it. `Installer::executeAction()` catches an exception
from a migration and calls `down()` on the ones already run, and
`PreflightCheckMigration` (`fallback="3.3.9.9"` in `upgrade.xml`)
records a fallback version so that a failed upgrade can resume. A PHP
fatal error cannot be caught, so neither runs: the process ends with
the version still 3.3.0.25 and the schema half converted. The 3.4
migrations before this one have already run outside any transaction;
`I9039_DropDeprecatedFields`, just before it, has dropped
`user_settings.assoc_id`.

The rerun therefore starts the 3.4 steps again. Its pre-flight check,
`PreflightCheckMigration::clearDuplicatedUserSettings()`, queries
`user_settings.assoc_id` (`LEFT JOIN user_settings best`) and fails on
the missing column. The 3.3.9.9 in step 3's message is the fallback
version that this second failure records.

Before [25123ae8f5](https://github.com/pkp/pkp-lib/commit/25123ae8f56b6e289033c95682f14e7db7de7787),
`renameSettings()` walked the entries with the query builder's
`each()`, 1,000 rows at a time, and ran a few queries per entry. That
change ("Optimize event log migration performance") made the step set
based for speed, and brought in the two unbounded `pluck()` calls.

Reach:

- OJS, OMP and OPS all run the shared method (seen in the runs). OMP's
  own `I8933_EventLogLocalized::up()` adds a third `pluck('log_id')`,
  over the publication format entries of each press (read in the code
  only).
- `I7245_UpdateUserLocaleStringToParsableJsonString::up()` (pkp-lib,
  3.4) walks every user with `cursor()`. On MySQL and MariaDB, PDO
  buffers the whole result in PHP's memory, which is the origin issue's
  first trace (`PDOStatement->execute()` while the migration reads
  `users`). On PostgreSQL, libpq holds the whole result in memory that
  PHP's limit does not count, so it does not cause this error there.
  Read in the code only: the MySQL and MariaDB test installs cannot
  load a 3.3 dataset.
- `I10362_EventLogEditorNames::up()` (pkp-lib, 3.5) loads every
  editorial decision and recommendation entry with `pluck()`, and builds
  every insert in one array. It runs on upgrades from 3.4 too. The set
  is smaller, since there is one entry per decision (read in the code
  only).
- The other `pluck()` and `get()` calls of the 3.4, 3.5 and 3.6
  migrations read per-context settings, email templates or rows that a
  pre-flight check found broken, so their sets stay small (read in the
  code only).

## Proposed fix

The open pull request pkp/pkp-lib#9096 was tried first, cut to its
`renameSettings()` and `I7245` changes
([pr-9096.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/upgrade-runs-out-of-memory/pr-9096.diff)).
With it the upgrade finishes, but it deletes activity log entries:
every "file edited" or "revised" entry that carries both a `name` and
an `originalFileName`, half of the "file edited" entries in the
dataset and in the 300,000-entry run (Evidence). Upgrading the dataset
as shipped with the change in and out, and comparing the event log
afterwards, shows the loss.

The cause is its delete,
`DB::table('event_log AS e')->join('event_log_settings AS es', …)->delete()`.
Laravel deletes from the builder's own table, `event_log`, not from
the joined settings rows. On PostgreSQL it deletes by `ctid` (seen in
the runs); on MySQL it writes `delete e from …` (read in Laravel's
grammar).

Recommended instead: keep the set-based updates of 25123ae8f5, and
read the ids a chunk at a time with `chunkById()`, which pages by
`log_id` and never holds more than one chunk. The class already does
this in `fixConflictingSubmissionLogConstants()`
(`lazyById(1000, 'log_id')`).

```php
DB::table('event_log')
    ->where('event_type', $eventType)
    ->select('log_id')
    ->chunkById(self::CHUNK_SIZE, function (Collection $rows) use ($settings) {
        $ids = $rows->pluck('log_id')->all();
        foreach ($settings as $oldSettingName => $newSettingName) {
            DB::table('event_log_settings')
                ->whereIn('log_id', $ids)
                ->where('setting_name', $oldSettingName)
                ->update(['setting_name' => $newSettingName]);
        }
    }, 'log_id');
```

The same change goes in each instance:

- the `name` / `originalFileName` delete in `renameSettings()`
  (`chunkById(…, 'e.log_id', 'log_id')`);
- OMP's own `I8933_EventLogLocalized::up()`;
- `I7245`'s `cursor()`, which becomes `lazyById(1000, 'user_id')`;
- `I10362_EventLogEditorNames::up()`, which inserts per chunk.

The diffs:
[fix-ojs.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/upgrade-runs-out-of-memory/fix-ojs.diff)
and
[fix-ops.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/upgrade-runs-out-of-memory/fix-ops.diff)
(pkp-lib only),
[fix-omp.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/upgrade-runs-out-of-memory/fix-omp.diff)
(pkp-lib and OMP). `I10362` gains a
`use Illuminate\Support\Collection;` for its callback's type.

Tried on `main` on the three apps. With the fix, the Steps end in
"Successfully upgraded to version 3.6.0.0" at 128M and keep every
entry. The dataset as shipped, upgraded with the fix in and out, ends
with the same event log: the same entries, one `filename` per file
entry, and an `editorName` on every decision. An upgrade from the
`stable-3_4_0` dataset, whose decisions have no `editorName` yet and
so give `I10362` rows to work on, gives the same result in and out
too.

**Alternatives:**

- Raise `memory_limit` inside the upgrade tool, which the origin issue
  first suggested: it overrides the administrator's setting and still
  fails on a larger install.
- Make the installer's recovery (`down()` and the fallback version)
  survive a fatal error, or run the 3.4 migrations in one transaction:
  MySQL cannot roll back schema changes, and neither would make the
  upgrade finish.

**What goes with it:**

- Backport: the diffs apply as written to 3.5 (checked with
  `patch --dry-run`). 3.4 holds the same `I8933`, `I7245` and OMP
  files, and takes the diffs without the `I10362` part, which 3.4
  does not have.
- Speed is a separate matter. The step that localizes file names
  still runs two queries per entry, so the fixed upgrade took four to
  five minutes at 300,000 entries. That is the enhancement half of
  the origin issue.
- Guard: upgrade tests at `memory_limit=128M` from the 3.3 dataset
  with an event log of a few hundred thousand entries, and from the
  3.4 dataset, which is the case `I10362` exists for; each checks that
  the upgrade keeps every event log entry.

Medium: four migrations in two repos, pkp-lib and OMP, and two upgrade
tests.

## Evidence

- Kept script:
  [shared/playwright/checks/issues/upgrade-runs-out-of-memory/walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/upgrade-runs-out-of-memory/walk.js)
  and `lib.js` beside it; its header gives the commands. It loads the `stable-3_3_0` dataset's `database.sql` and
  files, grows the event log by the SQL in Steps
  (`lib.js growEventLog`), runs
  `php -d memory_limit=128M tools/upgrade.php upgrade`, and on a
  failure reruns it at `-1` and opens the home page.
- Walked on PKP's default test dataset for `stable-3_3_0` (pkp/datasets
  0ffd2c0c), PostgreSQL, PHP 8.3.36, on OJS, OMP and OPS of `main` and
  `stable-3_5_0`: all six ended as Observed, with 300,000 entries (3.5:
  the same failure in the same migration, and the rerun's pre-flight
  message naming 3.5.0.7).
  The 150,000 / 225,000 bound was narrowed on OJS `main` only.
- The SQL copies the dataset's 3.3 `event_log` rows of type
  `SUBMISSION_LOG_FILE_EDIT` and their `event_log_settings` rows, and
  writes nothing else. 3.3's `PKPSubmissionFileService::edit()` writes
  two such entries per edit: one through `SubmissionFileLog::logEvent()`
  (the file, `originalFileName` only) and one through
  `SubmissionLog::logEvent()` (the submission, `originalFileName` and
  `name`). That is why half the entries carry `name`, and why 300,000
  entries stand for 150,000 edits.
- The install's version after the failed first run was still 3.3.0.25;
  3.3.9.9 appeared only after the rerun's pre-flight failure. The
  release tag 3_4_0-0 contains 25123ae8f5, so every 3.4 release has the
  `pluck()` calls.
- Fix trials on `main`, the three apps:
  - pr-9096.diff: the Steps succeeded (about 3 minutes per app) and
    kept 150,003 / 150,040 / 150,005 of the 300,006 / 300,080 /
    300,010 entries. The dataset as shipped, upgraded at 128M with the
    diff in, lost 21 of 42 / 55 of 110 / 19 of 38 "file edited"
    entries (OJS / OMP / OPS); with it out, none.
  - fix-ojs.diff, fix-omp.diff, fix-ops.diff (each on its own app):
    the Steps succeeded in 283, 240 and 246 seconds, keeping 300,006,
    300,080 and 300,010 entries. The dataset as shipped, upgraded at
    128M, gave the same counts with the fixes in and out (OJS 271
    entries, OMP 499, OPS 184). The `stable-3_4_0` dataset (3.4.0.13,
    30 / 30 / 3 decisions without `editorName`), upgraded to 3.6.0.0
    with the fixes in and out: both succeeded, with 294 / 525 / 163
    entries and an `editorName` on all 32 / 32 / 20 decisions and
    recommendations. That run used the harness's unlimited limit,
    and was taken after the first trial's diffs lacked the
    `Collection` import that `I10362`'s callback needs (the 3.3
    dataset gives that callback no rows, so the first trial never
    called it).
- Code reads: `main` OJS a3b42f6959 (pkp-lib 2aa65595d9), OMP 7f411086e
  and OPS 309f8eef78 (pkp-lib ec9b4fe8c2), the same `I8933`, `I7245`
  and `I10362`; `stable-3_5_0` OJS de74352074, OMP f9910f58e, OPS
  d32fe2c0b1, pkp-lib ce61febf00, the same files; `stable-3_4_0`
  pkp-lib c0bff44f51 (`origin/stable-3_4_0`), OJS 792fe5d38b and OMP
  a8de4e90f (`upstream/stable-3_4_0`): `I8933`, OMP's subclass and
  `I7245` identical to `main`'s; `stable-3_3_0` pkp-lib 1b0700cb7f: no
  `v3_4_0` migrations.
- Introduced: `git blame` on lines 181 and 194 gives 25123ae8f5
  (pkp-lib, 2023-05-31), which GitHub places in `pkp/pkp-lib#8941`.
  Its parent's `renameSettings()` used `each()` (chunks of 1,000).
  `pkp/pkp-lib#9074` (closed) is about the same step's speed (an hour
  for 440,000 entries), not its memory. `I7245`'s `cursor()`
  dates from a37282c73e (Touhidur Rahman, 2022-10-10).
- Upstream search (2026-12-09), pkp/pkp-lib, pkp/ojs, pkp/omp, pkp/ops,
  by the symptom ("Allowed memory size" upgrade, "memory_limit"
  upgrade, out of memory upgrade) and by the class names: only the
  origin issue and its pull requests concern this fault.
  `pkp/pkp-lib#8929` (closed) is the thread that led to the origin
  issue.
- Not driven: MySQL and MariaDB (the `I7245` read above), the web
  upgrade page (`InstallHandler::upgrade()`, under the web server's
  limit), and limits other than 128M.
