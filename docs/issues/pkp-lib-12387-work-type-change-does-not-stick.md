# An editor's change of a book's work type snaps back on books submitted under OMP 3.2 to 3.3.0-8

- **Severity** medium
- **Effort** medium
- **Kind** intention gap
- **Affects**
  - main: OMP
  - 3.5: OMP
  - 3.4: OMP (code)
  - 3.3: OMP (code; on 3.3.0-9 and later, only the wizard's "Submission Type" of a book started earlier and not yet submitted)
- **Introduced** `pkp/omp#1026` for `pkp/pkp-lib#7434` · [4efc283de](https://github.com/pkp/omp/commit/4efc283de78936d248e051f4043c2dd3bc1d8d74) · 2021-11-17 · Nate Wright (NateWr)
- **Upstream** pkp/pkp-lib#12387 (open), this report's origin; no pull request names it. pkp/pkp-lib#7434 (closed), the earlier issue whose fix added the data migration that never runs
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#12387`
- **Checked** 2026-12-11, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

On a press upgraded from OMP 3.2, or from 3.3 before 3.3.0-9, an
editor opens a book submitted under that release. In the workflow header, the
editor picks the other work type from the "Monograph" or "Edited
Volume" button. The button keeps showing the old type, both straight
away and after a reload, and no message appears.

The book keeps the type it was submitted as, wherever the type
matters: the contributor list on its public page, and whether its
chapters carry a license. Nothing on screen can change it. Books
submitted after the upgrade are not affected.

## Impact

- **Lost**: the editor's correction. A book submitted with the wrong
  type keeps it on its public page: an edited volume submitted as a
  monograph lists its volume editors as plain authors, and its chapters
  get no license at publishing. The native XML export carries the old
  type too.
- **Who**: press managers and editors, for every book of those
  releases. The catalog lists and the ONIX export do not use the type.
- **Way round**: none on screen. Someone with database access can copy
  each book's stored type into the column and delete the old setting
  (the two statements of the migration in the Proposed fix). It does
  not get worse with time.

Medium: correcting a book's type, a secondary task, fails with no way
round on screen. The public pages stay as they were, and they are wrong
only for a book whose type was wrong from the start.

## Steps to reproduce

Preconditions: a press upgraded from OMP 3.2 data. PKP's OMP
`stable-3_2_0` test dataset is such data
([pkp/datasets](https://github.com/pkp/datasets),
`omp/stable-3_2_0/pgsql`, written by OMP 3.2.0). PostgreSQL is used
here.

1. Load the dump into an empty database, as it is, with psql (this is
   what pkp/datasets' `tools/loaddb.sh stable-3_2_0` does):
   `psql -d <db> < omp/stable-3_2_0/pgsql/database.sql`. The errors it
   prints are expected and leave the data whole: the `--clean` drops of
   objects that do not exist yet, `role "omp-ci" does not exist`, and
   `must be owner of extension plpgsql`.
2. In an OMP `stable-3_4_0` checkout, use the dataset's
   `config.inc.php` with your database settings, and copy the dataset's
   `files/` into its `files_dir` and `public/` into `public/` (this is
   what `tools/loadfiles.sh stable-3_2_0` does). Then run
   `php tools/upgrade.php upgrade` on PHP 8.2.
3. Point an OMP `main` checkout's `config.inc.php` at the same
   database, `files_dir` and public files, and run
   `php tools/upgrade.php upgrade` again, on PHP 8.3. (`main` refuses an
   upgrade from before 3.3, so the data goes through 3.4. For 3.5, use a
   `stable-3_5_0` checkout here.)

Steps:

1. Sign in as `dbarnes`.
2. Under Submissions, the "Assigned to me" view that opens lists "The
   West and Beyond: New Perspectives on an Imagined Region" (ID 2), with
   `dbarnes` as its Press editor. Open it ("View"; or
   `/index.php/publicknowledge/dashboard/editorial?workflowSubmissionId=2`).
   The header's work-type button reads "Edited Volume".
3. Press "Edited Volume" and choose "Monograph".
4. Reload the page.

**Expected**: the button reads "Monograph" after step 3 and after the
reload.

**Observed**: the button reads "Edited Volume" right after step 3 and
again after the reload. No message appears. The request the button
sends is accepted, but the answer carries the old type:

```
PUT /index.php/publicknowledge/api/v1/submissions/2   {"workType":2}
200   {…, "workType":1, …}
```

The other direction fails the same way. On "The ABCs of Human Survival:
A Paradigm for Global Citizenship" (ID 1), the button reads
"Monograph". Choosing "Edited Volume" sends `{"workType":1}`, the answer
is 200 with `"workType":2`, and the button reads "Monograph" again.

Control: on PKP's `stable-3_5_0` dataset upgraded by `main`, which
OMP 3.5 wrote, the same choice on the same book sticks.

## Cause

OMP 3.2.0 up to 3.3.0-8, and 3.2.1 up to 3.2.1-4, stored `workType` as
a submission setting. Their `SubmissionDAO` had no
`'workType' => 'work_type'` in `$primaryTableColumns`, so
`SchemaDAO::insertObject()` and `updateObject()` wrote the type to
`submission_settings` and left `submissions.work_type` at its default
of 0. In the dataset, every book has such a row and a 0 in the column.

`pkp/pkp-lib#7434` fixed the DAO: omp `175b94f1c` went into 3.3.0-9,
with a backport to 3.2.1-5 and a forward port to `main` (`a9e6d9f48`,
in `classes/submission/DAO.inc.php`). On `main`, `pkp/omp#1026` also
added `classes/migration/upgrade/v3_4_0/I7434_WorkType.inc.php` (today
`I7434_WorkType.php`), "just for instances that were running 3.2 and
3.3 before this fix is applied" (as the issue thread puts it). The
migration copies each `workType` setting into `work_type` and deletes
the settings. But no `<upgrade>` block of `dbscripts/xml/upgrade.xml`
lists it, on `main`, `stable-3_5_0` or `stable-3_4_0`. No upgrade has
ever run it, so the settings survive every upgrade to 3.4, 3.5 and
`main`.

The old setting then overrides the column on every read.
`EntityDAO::fromRow()` (`lib/pkp/classes/core/EntityDAO.php`, lines
123–166) first sets the primary-column properties, then sets every
settings row that the schema knows, and `workType` is one of them. A
save goes through `EntityDAO::_update()`. `getPrimaryDbProps()` writes
the new value to `work_type`, and `EntityUpdate::updateSettings()`
skips every property for which `isSetting()` returns false, which
means the keys of `$primaryTableColumns`. So the setting is neither
updated nor deleted. The PUT in the Steps writes 2 into the column and
answers with the setting's 1.

Reach:

- All 17 books of the dataset keep their setting through the upgrades
  to 3.4, 3.5 and `main` (in the database). Books 1 and 2 fail in both
  directions on screen.
- Every reader of `getData('workType')` reads the old setting too, so
  the book shows its original type consistently and only a change is
  lost (checked in the code). The readers are: the book page's
  contributor list (`CatalogBookHandler` and
  `templates/frontend/components/authors.tpl`, which name the volume
  editors only for an Edited Volume), the chapter form's "License URL",
  `PublicationLicenseForm`, the chapter licenses written at publishing
  (`publication\Repository`), the wizard (`SubmissionHandler`) and the
  native XML export (`MonographNativeXmlFilter`, the `work_type`
  attribute).
- The wizard's `ReconfigureSubmission` "Submission Type", for a book
  from those releases that is not yet submitted, writes through the
  same path (checked in the code).

## Proposed fix

Run the existing migration in the upgrade to 3.6. Add one line to the
`3.3.0.0`–`3.5.9.9` block of OMP's `dbscripts/xml/upgrade.xml`
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/work-type-change-does-not-stick/fix.diff)):

```diff
 		<migration class="PKP\migration\upgrade\v3_6_0\I13593_AddDateConfirmedAndDateRevertedToReviewRoundAuthorResponses"/>
+		<migration class="APP\migration\upgrade\v3_4_0\I7434_WorkType" /><!-- Never run by the 3.4 upgrade (pkp/pkp-lib#12387); idempotent -->
 		<code function="rebuildSearchIndex" />
```

The repair belongs in the upgrade, because the code that wrote the
settings is gone and they only have to go once. The block runs on
every upgrade from 3.3, 3.4 or 3.5 to 3.6. The line goes at its end,
beside the other re-run classes and before the closing search-index
rebuild. Nothing in the block depends on the work type, so any place
after the pre-flight check would do.

The block already re-runs earlier releases' classes this way:
`v3_5_0\I13128_FixEmailUrlLinks` ("Already executed since 3.5.0-5 but
idempotent") and `v3_5_0\I13617_FixSeriesSort`. Both `main` and
`stable-3_5_0` list `v3_4_0\I11758_RedispatchRegionCodesFixingJobs` in
their `3.5.0.0`–`3.5.0.99` block.

The migration keeps what #7434 intended: where a book has both, the
stored setting's value overwrites the column. That is the right way
round, because the setting is what every screen has shown since the
upgrade. A type that an editor tried to set since then is only in the
column, and the editor saw it fail.

What OMP 3.2.0 to 3.3.0-8 wrote is safe for the migration's
`CAST(setting_value AS INTEGER)`. `SchemaDAO` wrote the setting only
when the value was set, cast it with `(int)` in `convertToDB()`, and
always used the empty locale. The unique index on
`(submission_id, locale, setting_name)` then allows one row per book. So no empty or
non-numeric value, and no second row, comes from those releases.

Tried on `main`: with the line in, the upgrade of the Steps' data runs
the migration. All the settings go, each book's `work_type` takes its
setting's value, and both choices of the Steps stick after a reload.
The Control was walked with the line in and out: PKP's `stable-3_5_0`
dataset upgraded by `main` keeps every book's work type, and the same
choice on "The West and Beyond" sticks.

**Alternatives**:

- Make `EntityDAO::fromRow()` ignore settings named like a primary
  column. Every book stored as an Edited Volume (9 of the dataset's 17)
  would then read as a Monograph from its 0 column, losing its type.
- Make `updateSettings()` delete such a setting on save. A change would
  stick, but every book never changed would keep `work_type` 0, and the
  data would stay split between the table and its settings.
- Add a new `v3_6_0` class: it would only repeat the same SQL, while
  the existing class can run again unchanged.

**What goes with it**:

- Backport to 3.5: list the class in `stable-3_5_0`'s
  `3.1.0.0`–`3.4.9.9` block (for presses upgrading from 3.3 or 3.4) and
  in its `3.5.0.0`–`3.5.0.99` block (for presses already on 3.5). For
  3.4, list it in a `3.4.0.0`–`3.4.9.9` block if another 3.4 release
  comes. On 3.3 the fault reaches only the wizard, and a fix there would
  need the migration in a 3.3.0.x block.
- The migration's MySQL branch (`UPDATE … , … SET … CAST(… AS UNSIGNED)`)
  was not run here.
- The guard: an upgrade test that starts from the OMP `stable-3_2_0`
  dataset, upgrades through 3.4, and asserts that no `workType` setting
  is left and that every `work_type` is 1 or 2.
- The same mistake elsewhere: OMP's `upgrade.xml` lists neither
  `PKP\…\v3_6_0\I11914_MigrateCreditRoles` nor `I11993_MakeNotesUserIdNullable`,
  which OJS lists (OPS lists the first), and no app lists
  `v3_4_0\I7474_UpdateMimetypes`. Whether OMP needs them is a separate
  question, not checked here.

Medium, not small, although the class exists: the fix runs a repair of
stored data on every upgraded press, so its MySQL branch has to be
checked and it needs an upgrade test from data older than 3.3.0-9.
This is a proposal; the team decides.

## Evidence

- Kept walk: `shared/playwright/checks/issues/work-type-change-does-not-stick/`
  (`walk.js`, `lib.js`, `prepare.sh`, `fix.diff`). `prepare.sh build`
  builds the Preconditions' data once, on the campaign's `stable-3_4_0`
  install. `prepare.sh load` puts it on `main` (or `stable-3_5_0`) and
  upgrades it before each walk. `walk.js` takes the Steps, and
  `WALK_MODE=neighbour` takes the Control. Run it with
  `bin/app-lock.sh shared omp -- bash -c 'K=shared/playwright/checks/issues/work-type-change-does-not-stick; $K/prepare.sh load 2 && PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js omp $K/walk.js'`.
- How the walk built the Preconditions: the harness loads the dump
  with `ON_ERROR_STOP` in one transaction. So `prepare.sh` drops the
  dump's `CREATE SCHEMA public`, `CREATE EXTENSION plpgsql` and their
  comment and grant lines, which that strict load stops on. The
  upgraded 3.4 database is then dumped and reloaded for `main`, which
  is the same as pointing `main` at it. The plain psql load in step 1
  was checked separately on a scratch database: all 114 tables and the
  17 `workType` settings land, with only the errors listed there.
- The 3.4 step ran on the `stable-3_4_0` checkout (omp `f8ad1a2fb`,
  lib/pkp `5e655ff44c`) under PHP 8.2. The 3.4.0.12 database it left
  still holds every setting, with `work_type` 0.
- Why through 3.4 and not 3.3: going 3.2.0 → 3.3 → `main` stops on
  PostgreSQL at `I7249_UpdateUsersUniqueIndex` ("constraint
  "users_username" of relation "users" does not exist"). The 3.2-era
  unique index is not a constraint, and since the commit "Remove ADODB
  and upgrades <= 3.2.x" no block lists
  `I7249_UpdateUsersUniqueIndex_v3_1`. That is a different fault, not
  part of this report and not investigated further. The 3.3 upgrade
  also left every setting in place.
- Walked on PostgreSQL, PHP 8.3:
  - `main`: omp `49428969e`, lib/pkp `8b5643375d`, ui-library `964319d1`.
  - 3.5: omp `f9910f58e`, lib/pkp `ce61febf00`, ui-library `da8eeb50`.
  - Both versions show the Observed with the same requests and answers.
  - pkp/datasets at `3369007d`.
- Code reads:
  - `main` and 3.5: `dbscripts/xml/upgrade.xml` (no `I7434_WorkType`),
    `EntityDAO::fromRow()`, `_update()`, `EntityUpdate::updateSettings()`
    and `isSetting()`. Every `workType` reader in omp, lib/pkp and
    ui-library: no catalog-list or ONIX code reads it.
  - 3.4 (omp `upstream/stable-3_4_0` `a8de4e90f`, lib/pkp `origin/stable-3_4_0` `c0bff44f51`):
    `upgrade.xml` lists no `I7434_WorkType`. `EntityDAO::fromRow()` lets
    settings override columns, and `_update()` skips primary columns.
    `WorkflowPageOMP.vue` (ui-library `stable-3_4_0`) offers the
    work-type menu.
  - 3.3 (omp `upstream/stable-3_3_0` `d63a38982`, lib/pkp `origin/stable-3_3_0` `1b0700cb7f`):
    `SubmissionDAO` maps `work_type` since `175b94f1c` (3.3.0-9).
    `SchemaDAO::_fromRow()` lets settings override columns, and
    `updateObject()` skips primary columns. The only control is
    `SubmissionSubmitStep1Form`'s work type. No 3.3 upgrade step removes
    the settings.
  - What the old releases wrote: `SubmissionDAO.inc.php` at tags
    `3_2_0-0`, `3_2_1-0`, `3_2_1-4` and `3_3_0-8` has no `workType`
    column mapping, and `3_2_1-5` has it. lib/pkp `SchemaDAO.inc.php`
    at `3_2_0-0` and `3_3_0-8` inserts non-multilingual settings with
    locale `''` and skips unset values, and `DAO::convertToDB()` casts
    `integer` with `(int)`.
- Introduced: `git log -S I7434_WorkType` on OMP's `upgrade.xml` finds
  no commit, so the class has never been listed. It came in
  `4efc283de` (`pkp/omp#1026`, merged 2021-11-17, `commits/<sha>/pulls`).
- Not covered: the issue's other point, that PKP's 3.4-and-later
  datasets hold `work_type` 0 with no `workType` setting for 16 of 18
  books. That is a different cause (what writes 0 on a new submission)
  and stays unverified here. The fix does not touch those books.
- Unverified: MySQL and MariaDB (the migration's other branch), and the
  3.5 backport as written.
