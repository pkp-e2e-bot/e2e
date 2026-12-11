# An editor's change of a book's work type snaps back on books submitted under OMP 3.2 to 3.3.0-8

- **Severity** medium
- **Effort** medium
- **Kind** intention gap
- **Affects**
  - main: OMP
  - 3.5: OMP
  - 3.4: OMP (code)
  - 3.3: OMP (code; only the wizard's "Submission Type" of an unfinished book, from 3.3.0-9)
- **Introduced** `pkp/omp#1026` for `pkp/pkp-lib#7434` · [4efc283de](https://github.com/pkp/omp/commit/4efc283de78936d248e051f4043c2dd3bc1d8d74) · 2021-11-17 · Nate Wright (NateWr)
- **Upstream** pkp/pkp-lib#12387 (open), this report's origin; no pull request names it. pkp/pkp-lib#7434 (closed), the earlier issue whose fix added the data migration that never runs
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#12387`
- **Checked** 2026-12-11, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

On a press that ran OMP 3.2.0, 3.2.1 (before 3.2.1-5) or 3.3.0 (before
3.3.0-9) and was later upgraded, an editor opens a book submitted
under one of those releases. In the workflow header, the editor picks
the other work type from the "Monograph" or "Edited Volume" button. The
button keeps showing the old type, both straight away and after a
reload, and no message appears.

The book stays the type it was submitted as, and nothing on screen can
change it. Every book submitted under those releases is caught. Books
submitted after the upgrade are not.

## Impact

- **Lost**: the editor's choice of work type. The save is accepted
  without an error, but the book keeps its old type everywhere, and
  nobody is told why.
- **Who**: press managers and editors on presses that ran OMP 3.2.0,
  3.2.1 up to 3.2.1-4 or 3.3.0 up to 3.3.0-8 (the releases of 2020 to
  2022) and have upgraded since, for every book submitted on those
  releases.
- **Way round**: none on screen; only an edit of the database. It does
  not get worse with time.

Medium: a secondary task fails with no way round, but only on books
that presses submitted under those releases. If a press could not
correct a book's type at all, for example after a wrong choice at
import, this would weigh more.

## Steps to reproduce

Preconditions:

- PKP's OMP `stable-3_2_0` test dataset
  ([pkp/datasets](https://github.com/pkp/datasets) `omp/stable-3_2_0/pgsql`,
  written by OMP 3.2.0). Load it on an OMP `stable-3_4_0` install and
  run `php tools/upgrade.php upgrade`. Then upgrade the same database
  and files with OMP `main` (`php tools/upgrade.php upgrade`). This
  stands for a press that ran OMP 3.2 and moved to 3.4 and later.
  (`main` refuses an upgrade from before 3.3, so the data goes through
  3.4. On 3.5, the second upgrade uses `stable-3_5_0`.)

Steps:

1. Sign in as `dbarnes`.
2. From Submissions, open "The West and Beyond: New Perspectives on an
   Imagined Region" (ID 2). The header's work-type button reads
   "Edited Volume".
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

From 3.2.0 to 3.3.0-8 (and 3.2.1 to 3.2.1-4), OMP stored `workType` as
a submission setting. Their `SubmissionDAO` had no
`'workType' => 'work_type'` in `$primaryTableColumns`, so
`SchemaDAO::insertObject()` and `updateObject()` wrote the type to
`submission_settings` and left `submissions.work_type` at its default
of 0. The dataset shows it: all 17 books carry a `workType` row, and
every `work_type` is 0.

`pkp/pkp-lib#7434` fixed the DAO: omp `175b94f1c` went into 3.3.0-9,
with backports to 3.2.1-5 and `main` (`a9e6d9f48`). On `main`,
`pkp/omp#1026` also added
`classes/migration/upgrade/v3_4_0/I7434_WorkType.php`, "just for
instances that were running 3.2 and 3.3 before this fix is applied" (as
the issue thread puts it). The migration copies each `workType` row into
`work_type` and deletes the rows. But no `<upgrade>` block of
`dbscripts/xml/upgrade.xml` lists it, on `main`, `stable-3_5_0` or
`stable-3_4_0`. No upgrade has ever run it, so the rows survive every
upgrade to 3.4, 3.5 and `main`.

The stale row then wins on every read. `EntityDAO::fromRow()`
(`lib/pkp/classes/core/EntityDAO.php`, lines 123–166) first sets the
primary-column properties, then sets every settings row that the
schema knows, and `workType` is one of them. A save goes through
`EntityDAO::_update()`. `getPrimaryDbProps()` writes the new value to
`work_type`, but `EntityUpdate::updateSettings()` skips every property
that `isSetting()` maps to a column. So the row is neither updated nor
deleted. The PUT in the Steps writes 2 into the column and answers
with the row's 1.

Reach:

- Every book that OMP 3.2.0 to 3.3.0-8 saved, on every press upgraded
  since. On screen: books 1 and 2, in both directions. In the database:
  all 17 books of the dataset keep their row after the upgrades to 3.4,
  3.5 and `main`.
- Every other reader of `getData('workType')` reads the row as well:
  the chapter form's "License URL", `PublicationLicenseForm`, the chapter
  licenses written at publishing, and `CatalogBookHandler`'s chapter
  pages. So the book shows its original type consistently, and only a
  change is lost (checked in the code).
- The wizard's `ReconfigureSubmission` "Submission Type" for an
  unfinished book from those releases writes through the same path
  (checked in the code).
- OJS and OPS have no work type (checked in the code).

## Proposed fix

Run the existing migration in the upgrade to 3.6. Add one line at the
end of the `3.3.0.0`–`3.5.9.9` block of OMP's
`dbscripts/xml/upgrade.xml`
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/work-type-change-does-not-stick/fix.diff)):

```diff
 		<migration class="PKP\migration\upgrade\v3_6_0\I13593_AddDateConfirmedAndDateRevertedToReviewRoundAuthorResponses"/>
+		<migration class="APP\migration\upgrade\v3_4_0\I7434_WorkType" /><!-- Never run by the 3.4 upgrade (pkp/pkp-lib#12387); idempotent -->
 		<code function="rebuildSearchIndex" />
```

The repair belongs in the upgrade, because the code that wrote the
rows is gone and the rows only have to go once. The block already
re-runs earlier releases' classes this way:
`v3_5_0\I13128_FixEmailUrlLinks` ("Already executed since 3.5.0-5 but
idempotent") and `v3_5_0\I13617_FixSeriesSort`. On `stable-3_5_0`, the
`3.5.0.0`–`3.5.0.99` block does the same with
`v3_4_0\I11758_RedispatchRegionCodesFixingJobs`.

The migration is idempotent: it copies the rows into the column and
then deletes them. It keeps what #7434 intended, and lets the row win
over the column. That is the right way round: the row is what every
screen has shown since the upgrade. A type that an editor tried to set
since then sits only in the column, and the editor saw it fail.

Tried on `main`: with the line in, the upgrade of the Steps' data runs
the migration. All 17 rows go, each book's `work_type` takes its row's
value, and both choices of the Steps stick after a reload. The
neighbour check was walked with the line in and out: PKP's
`stable-3_5_0` dataset upgraded by `main` keeps every book's work type,
and the same choice on "The West and Beyond" sticks.

**Alternatives**:

- Make `EntityDAO::fromRow()` ignore settings rows named like a primary
  column. Every book stored as an Edited Volume would then read as a
  Monograph (column 0), so the type of half the books would be lost.
- Make `updateSettings()` delete such a row on save. A change would
  stick, but every book never changed would keep `work_type` 0, and the
  data would stay split between the table and its settings.
- Add a new `v3_6_0` class: it would only repeat the same SQL, while
  the existing class can run again unchanged.

**What goes with it**:

- Backport to 3.5: list the class in `stable-3_5_0`'s `3.1.0.0`–`3.4.9.9`
  block (for presses upgrading from 3.3 or 3.4) and in its
  `3.5.0.0`–`3.5.0.99` block (for presses already on 3.5). For 3.4,
  list it in a `3.4.0.0`–`3.4.9.9` block if another 3.4 release comes.
  On 3.3.0-9 and later, the same lock affects only the wizard's
  "Submission Type". A 3.3 fix would need the migration in a 3.3.0.x
  block.
- The migration's MySQL branch (`UPDATE … , … SET … CAST(… AS UNSIGNED)`)
  was not run here.
- The guard: an upgrade test that starts from the OMP `stable-3_2_0`
  dataset, upgrades through 3.4, and asserts that no `workType` row is
  left in `submission_settings` and that every `work_type` is 1 or 2.
- The same mistake elsewhere: OMP's `upgrade.xml` lists neither
  `PKP\…\v3_6_0\I11914_MigrateCreditRoles` nor `I11993_MakeNotesUserIdNullable`,
  which OJS lists (OPS lists the first), and no app lists
  `v3_4_0\I7474_UpdateMimetypes`. Whether OMP needs them is a separate
  question, not checked here.

Medium: one line on `main`, but it is an upgrade migration that
repairs stored data, and it wants an upgrade test from an old dataset.
This is a proposal; the team decides.

## Evidence

- Kept walk: `shared/playwright/checks/issues/work-type-change-does-not-stick/`
  (`walk.js`, `lib.js`, `prepare.sh`). Build the precondition once with
  `PKP_E2E_LINE=stable-3_4_0 bin/app-lock.sh shared omp -- shared/playwright/checks/issues/work-type-change-does-not-stick/prepare.sh build 2`,
  then walk with
  `bin/app-lock.sh shared omp -- bash -c 'K=shared/playwright/checks/issues/work-type-change-does-not-stick; $K/prepare.sh load 2 && PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js omp $K/walk.js'`
  (`PKP_E2E_LINE=stable-3_5_0` in front of both parts for 3.5).
  `WALK_MODE=neighbour` walks the neighbour after
  `PKP_E2E_DATASET_BRANCH=stable-3_5_0 npm run reset:omp -- --dataset 2`.
  The fix trial is `node bin/try-fix.js apply …/fix.diff omp`, then
  `prepare.sh load 2` and the walk, under `bin/app-lock.sh exclusive omp`.
- The precondition is PKP's own data, with no hand-written rows. The
  `omp/stable-3_2_0/pgsql` dump (pkp/datasets `3369007d`) is loaded
  through the harness's `PKP_E2E_DATASET_BRANCH` and upgraded by the
  `stable-3_4_0` checkout (omp `f8ad1a2fb`, lib/pkp `5e655ff44c`) to
  3.4.0.12. That database is dumped and then upgraded by the line
  walked. The 2021 dump's `CREATE SCHEMA public`, `CREATE EXTENSION plpgsql`
  and their comment and grant lines are dropped before the load,
  because the loader's database already has both.
- Why through 3.4 and not 3.3: going 3.2.0 → 3.3 → `main` stops on
  PostgreSQL at `I7249_UpdateUsersUniqueIndex` ("constraint
  "users_username" of relation "users" does not exist"). The 3.2-era
  unique index is not a constraint, and since the commit "Remove ADODB
  and upgrades <= 3.2.x" no block lists
  `I7249_UpdateUsersUniqueIndex_v3_1`.
  That is a different fault, not part of this report and not
  investigated further. The data state is the same either way: the 3.3
  upgrade also left all 17 rows with `work_type` 0.
- Walked on PostgreSQL, PHP 8.3, OMP only (OJS and OPS have no work
  type):
  - `main`: omp `49428969e`, lib/pkp `8b5643375d`, ui-library `964319d1`.
  - 3.5: omp `f9910f58e`, lib/pkp `ce61febf00`, ui-library `da8eeb50`.
  - Both versions show the Observed with the same requests and answers.
- Code reads:
  - `main` and 3.5: `dbscripts/xml/upgrade.xml` (no `I7434_WorkType`),
    `EntityDAO::fromRow()`, `_update()`, `EntityUpdate::updateSettings()`
    and `isSetting()`.
  - 3.4 (omp `upstream/stable-3_4_0` `a8de4e90f`, lib/pkp `origin/stable-3_4_0` `c0bff44f51`):
    `upgrade.xml` lists no `I7434_WorkType`. `EntityDAO::fromRow()` lets
    settings override columns, and `_update()` skips primary columns.
    `WorkflowPageOMP.vue` (ui-library `stable-3_4_0`) offers the
    work-type menu. The 3.4 upgrade of the dataset left all 17 rows.
  - 3.3 (omp `upstream/stable-3_3_0` `d63a38982`, lib/pkp `origin/stable-3_3_0` `1b0700cb7f`):
    `SubmissionDAO` maps `work_type` since `175b94f1c` (3.3.0-9; tags
    `3_3_0-0` to `3_3_0-8` lack it). `SchemaDAO::_fromRow()` lets
    settings override columns, and `updateObject()` skips primary
    columns. The only control is `SubmissionSubmitStep1Form`'s work
    type, so the same lock reaches only an unfinished book. No 3.3
    upgrade step removes the rows.
  - The writer of the rows: `SubmissionDAO.inc.php` at tags `3_2_0-0`,
    `3_2_1-0`, `3_2_1-4` and `3_3_0-8` has no `workType` column mapping,
    and `3_2_1-5` has it. `stable-3_2_0`'s tip never got it, which is
    why that dataset carries the rows.
- Introduced: `git log -S I7434_WorkType` on OMP's `upgrade.xml` finds
  no commit, so the class has never been listed. It came in
  `4efc283de` (`pkp/omp#1026`, merged 2021-11-17, `commits/<sha>/pulls`).
  `pkp/pkp-lib#7434`'s thread says the migration was meant for
  instances that ran 3.2 and 3.3 before the DAO fix.
- Upstream search (2026-12-11), pkp/pkp-lib, pkp/omp and
  pkp/ui-library, issues and PRs: `workType`, `"work type"` with
  monograph/edited volume, `I7434_WorkType`, and `"edited volume"`
  with upgrade and `submission_settings`. The only matches are #12387
  itself and #7434 with its PRs `pkp/omp#1024`, `#1025` and `#1026`.
- Not covered: the issue's other point, that PKP's 3.4-and-later
  datasets hold `work_type` 0 with no `workType` row for 16 of 18 books.
  That is a different cause (what writes 0 on a new submission) and
  stays unverified here. The fix does not touch those books.
- Unverified: MySQL and MariaDB (the migration's other branch), and the
  3.5 backport as written.
