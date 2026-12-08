# Upgrading a PostgreSQL install to 3.6 stops at the Funding plugin's funders, leaving the database half-upgraded

- **Severity** high
- **Effort** small
- **Kind** defect
- **Crash** server
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: none (no 3.6 upgrade step)
  - 3.4: none (code; no 3.6 upgrade step)
  - 3.3: none (code; no 3.6 upgrade step)
- **Environment** only on PostgreSQL (walked on 18.6); not on MySQL 8.0 or MariaDB 10.11 (read in the code, not walked)
- **Introduced** `pkp/pkp-lib#12397` for `pkp/pkp-lib#12392` · [d50c812aaf](https://github.com/pkp/pkp-lib/commit/d50c812aafac618e68553843b09c4dddb86fda4e) · 2026-07-06 · Antti-Jussi Nygård (ajnyga)
- **Upstream** `pkp/pkp-lib#13436` (open), about how the same step maps Funder Registry IDs to ROR records; there, on 2026-12-07, bozana asked for this fix to go into its open PR `pkp/pkp-lib#13917`, which does not carry it yet
- **Tracked in** spec U43 [A19](https://github.com/pkp/e2e/blob/main/docs/specs/U43-funding.md#a19)
- **Checked** 2026-12-08, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

On an install whose database is PostgreSQL, the upgrade to 3.6 fails
when the Funding plugin holds funders, at least one of them with a
Funder Registry ID. The administrator expects each
submission's funders moved into its new funders list. Instead the
upgrade stops at that step with the database error
`column "id" does not exist`.

The install is left half-upgraded: still marked 3.5, with the later
3.6 steps not run, and a second upgrade run fails too. The funders are
still in the database, in the plugin's tables under new names, but no
screen shows them. The way out is to restore the backup and stay on 3.5.

3.6 is not released: only `main` has the step, so no install meets it
yet. When 3.6 comes out, every PostgreSQL install that used the
Funding plugin with a registry funder will meet it, upgrading from
3.3, 3.4 or 3.5, whether or not the plugin is still enabled.

## Impact

- **Lost**: the upgrade to 3.6. The failed run's changes stay in the
  database until the backup is restored.
- **Who**: the administrator of every PostgreSQL install whose Funding
  plugin holds at least one funder, at the upgrade to 3.6.
- **Way round**: none in the upgrade tool or on screen.

High: in an ordinary setup that is not the default (PostgreSQL with
the Funding plugin), the move to 3.6 cannot be made at all.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for `stable-3_5_0`, OJS (OMP and OPS the
  same way), on an install of `stable-3_5_0` whose database is
  PostgreSQL.
- The Funding plugin 3.5.0.3, enabled for `publicknowledge`, with one
  funder on submission 5 "Genetic transformation of forest trees" (OMP:
  4 "How Canadians Communicate: Contexts of Canadian Popular Culture";
  OPS: 1 "The influence of lactation on the quantity and quality of
  cashmere production"). On an install that reaches the Plugin Gallery
  and Crossref, that is: install "Funding" from the gallery, then in the
  submission's Publication › "Funding data" press "Add funder" and pick
  "National Science Foundation" with the grant number `u43ir1208f-1`.
  The walk wrote the same rows the plugin writes (its
  `SchemaMigration::up()`, `FunderDAO::insertObject()`,
  `FunderAwardDAO::insertObject()`, its `versions` row and its `enabled`
  setting), for OJS (on OMP use submission 4, on OPS submission 1; the
  context is 1 in all three):

```sql
BEGIN;
CREATE TABLE funders (funder_id bigserial NOT NULL PRIMARY KEY, funder_identification varchar(255) NOT NULL, submission_id bigint NOT NULL, context_id bigint NOT NULL);
CREATE TABLE funder_settings (funder_setting_id bigserial NOT NULL PRIMARY KEY, funder_id bigint NOT NULL, locale varchar(14) NOT NULL DEFAULT '', setting_name varchar(255) NOT NULL, setting_value text NULL, setting_type varchar(6) NOT NULL);
CREATE INDEX funder_settings_id ON funder_settings (funder_id);
ALTER TABLE funder_settings ADD CONSTRAINT funder_settings_f_l_s_pkey UNIQUE (funder_id, locale, setting_name);
CREATE TABLE funder_awards (funder_award_id bigserial NOT NULL PRIMARY KEY, funder_id bigint NOT NULL, funder_award_number varchar(255) NOT NULL);
CREATE TABLE funder_award_settings (funding_award_setting_id bigserial NOT NULL PRIMARY KEY, funder_award_id bigint NOT NULL, locale varchar(14) NOT NULL DEFAULT '', setting_name varchar(255) NOT NULL, setting_value text NULL, setting_type varchar(6) NOT NULL);
CREATE INDEX funder_award_settings_id ON funder_award_settings (funder_award_id);
ALTER TABLE funder_award_settings ADD CONSTRAINT funder_award_settings_f_l_s_pkey UNIQUE (funder_award_id, locale, setting_name);
INSERT INTO versions (major, minor, revision, build, date_installed, current, product_type, product, product_class_name, lazy_load, sitewide)
  VALUES (3, 5, 0, 3, now(), 1, 'plugins.generic', 'funding', 'FundingPlugin', 1, 0);
INSERT INTO plugin_settings (plugin_name, context_id, setting_name, setting_value, setting_type)
  VALUES ('fundingplugin', 1, 'enabled', '1', 'bool');
INSERT INTO funders (funder_identification, submission_id, context_id)
  VALUES ('http://dx.doi.org/10.13039/100000001', 5, 1);
INSERT INTO funder_settings (funder_id, locale, setting_name, setting_value, setting_type)
  VALUES (currval('funders_funder_id_seq'), '', 'funderName', 'National Science Foundation', 'string');
INSERT INTO funder_awards (funder_id, funder_award_number)
  VALUES (currval('funders_funder_id_seq'), 'u43ir1208f-1');
COMMIT;
```

Steps:

1. Back up the database. Check out `main` (the coming 3.6) in the
   app's folder, keeping `config.inc.php`, and run
   `git submodule update --init --recursive`. Without the submodules the
   step stops earlier, at "ROR-Fundref mapping file not found".
2. Run `php tools/upgrade.php upgrade`.
3. Sign in as `dbarnes`, open the same submission, and in its
   Publication menu "Funding".
4. Run `php tools/upgrade.php upgrade` again.

**Expected**: step 2 ends `Successfully upgraded to version 3.6.0.0`.
In step 3 the submission's "Funding" entry opens "Publication: Funding"
("Preprint: Funding" on OPS), whose "Funders" list holds "U.S. National
Science Foundation" (the funder's name in the ROR registry), carrying
the grant `u43ir1208f-1`. Step 4 is not needed.

**Observed**: step 2 stops at the Funders step (PostgreSQL 18.6, PHP
8.3.36; OJS):

```
[migration: PKP\migration\upgrade\v3_6_0\I12392_Funders]
[revert migration: PKP\migration\upgrade\v3_5_0\I12133_FixCategorySort]
[revert migration: APP\migration\upgrade\v3_6_0\I12948_RemoveRFC1807Plugin]
[downgrade for "APP\migration\upgrade\v3_6_0\I12948_RemoveRFC1807Plugin" unsupported: Downgrade not supported]
ERROR: Upgrade failed: DB: SQLSTATE[42703]: Undefined column: 7 ERROR:  column "id" does not exist
LINE 1: ...ission_id", "ror", "seq") values ($1, $2, $3) returning "id"
                                                                   ^ (Connection: pgsql, Host: 127.0.0.1, Port: , Database: …, SQL: insert into "funders" ("submission_id", "ror", "seq") values (5, https://ror.org/021nxhr62, 0) returning "id")
```

On OMP and OPS the second `revert migration` line and the `downgrade`
line name `PKP\migration\upgrade\v3_6_0\I12799_MovePublishedSubmissionsToDone`
instead. The core version in the database
(`SELECT major, minor, revision, build FROM versions WHERE product_type = 'core' AND current = 1`)
is still 3.5.0.7. In step 3 the site opens on the new code and `dbarnes`
signs in, but the submission's Publication menu has no "Funding"
entry. Step 4 stops at another step and sets the core version to
3.5.9.9:

```
[An upgrade step failed! Fallback set to 3.5.9.9. Check and correct the error and try the upgrade again. We recommend restoring from backup, though you may be able to continue without doing so.]
ERROR: Upgrade failed: DB: SQLSTATE[42P07]: Duplicate table: 7 ERROR:  relation "reviewer_recommendations" already exists (…)
```

Without the Funding plugin's rows, the same upgrade of the same
install completes.

## Cause

`PKP\migration\upgrade\v3_6_0\I12392_Funders::up()`
(`lib/pkp/classes/migration/upgrade/v3_6_0/I12392_Funders.php`, line
185) writes each moved funder with
`DB::table('funders')->insertGetId([...])` and no second argument. On
PostgreSQL, Laravel's `PostgresGrammar::compileInsertGetId()` then
appends `returning "id"` (`$sequence ?: 'id'`), and
`PostgresProcessor::processInsertGetId()` reads `id` from the row. The
new `funders` table, created at line 66 of the same method, has its key
in `funder_id`, so PostgreSQL refuses the insert. The rule broken:
`insertGetId()` on a table whose key is not `id` must name the key
column, as every other call in pkp-lib and the apps does.

On MySQL and MariaDB the same call works:
`MySqlProcessor::processInsertGetId()` runs a plain insert and reads
the connection's last insert ID, and the MariaDB grammar and processor
extend the MySQL ones, keeping the base `compileInsertGetId()` with no
`returning`.

`Installer::executeAction()` catches the exception, records it as the
upgrade's database error, and backs out earlier steps only until the
first that cannot be undone. So the steps already run stay run,
including this step's renames and new tables, which run outside the
transaction around the inserts. The plugin's tables are left as
`funders_legacy`, `funder_settings_legacy`, `funder_awards_legacy` and
`funder_award_settings_legacy`, beside new, empty `funders` and
`funder_settings`. The later 3.6 steps never run.

The backout stops before the first step of the 3.6 block,
`PreflightCheckMigration`, so the version stays 3.5.0.7. A second run
starts that block again and fails at its second step,
`ReviewerRecommendationsMigration`, whose table the first run created.
This time the backout does reach `PreflightCheckMigration::down()`,
which sets the block's `fallback="3.5.9.9"`. A third run stays in the
same block (`maxversion="3.5.9.9"`) and fails the same way (code).

Reach:

- OJS, OMP and OPS: the migration is pkp-lib's, and each app's
  `dbscripts/xml/upgrade.xml` runs it for upgrades from 3.3.0.0 to
  3.5.9.9. The Funding plugin's 3.4 release creates the same `funders`
  table, so upgrades from 3.3 and 3.4 meet it too (code).
- The inserts run only when at least one legacy funder on an existing
  submission has a Funder Registry ID (`if (!empty($neededIds))`, line
  115), and the plugin's enabled setting is not read before them (code).
- A separate fault of the same step, not this report's: when no legacy
  funder has a Funder Registry ID, the step skips the inserts and still
  drops the plugin's tables (lines 242–245), so funders entered with a
  name alone are lost without a warning (walked once on OMP).
- The other `insertGetId()` calls name their key: `doi_id`
  (`PKPI7014_DoiMigration`), `file_id` (`PKPv3_3_0UpgradeMigration`,
  `PKPFileService`), `edit_task_template_id`
  (`I12593_EmailToTaskTemplates`, OMP's
  `I12593_DiscussionInternalReviewTemplate`), `log_id`
  (`I12799_MovePublishedSubmissionsToDone`), `contributor_role_id`
  (`I857_ContributorRolesTypes`), `type_id` (`AnnouncementTypeDAO`),
  `highlight_id` (OMP's `I9262_Highlights`) and `institution_id` (OJS's
  `I6895_Institutions`) (code).
- After the upgrade, the core funders' own saves go through
  `SettingsBuilder::insertGetId()`, which falls back to the model's key.
  Its comment names this same PostgreSQL failure (code).
- Stored data: nothing is written wrong that the fix must repair; an
  install that hit it restores its backup.

## Proposed fix

Name the key column in the insert, as the rest of the code base does.
The paths are relative to the app's folder (in a pkp-lib PR, drop
`lib/pkp/`)
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/upgrade-funding-plugin-postgresql-fails/fix.diff)):

```diff
--- a/lib/pkp/classes/migration/upgrade/v3_6_0/I12392_Funders.php
+++ b/lib/pkp/classes/migration/upgrade/v3_6_0/I12392_Funders.php
@@ -186,7 +186,7 @@
                                     'submission_id' => $legacyFunder->submission_id,
                                     'ror' => $ror,
                                     'seq' => 0,
-                                ]);
+                                ], 'funder_id');
 
                                 if (!$ror) {
                                     // No ROR mapping found; preserve name and original Fundref ID
```

The 3.4 DOI migration got the same fix for the same error
(`pkp/pkp-lib#9123`, fixed by `pkp/pkp-lib#9122` with `'doi_id'`).
Tried on OJS, OMP and OPS: with it, the Steps end as Expected. Without
the Funding plugin's rows, the upgrade gives the same result with the
fix in and out: no funder, and the context's funder metadata left
switched off.

**Alternatives**:

- Writing the funders through the new `Funder` model, whose builder
  supplies the key: a migration should not depend on a model that later
  versions may change.

**What goes with it**:

- `pkp/pkp-lib#13917` already rewrites this method for
  `pkp/pkp-lib#13436`; the fix fits in it, or lands on its own if that
  PR waits.
- The guard: pkp-lib has no test that runs a migration's `up()`, and
  PKP's test datasets hold no Funding plugin data, so no upgrade test
  ever reached this insert. Adding the plugin's tables with one funder
  to the `stable-3_5_0` dump in pkp/datasets would let an upgrade from
  it reach this step on each database the upgrade is tested on.

Small: one argument in one migration; the guard is a dataset change.

## Evidence

- The reproduction script:
  `shared/playwright/checks/issues/upgrade-funding-plugin-postgresql-fails/walk.js`
  with `lib.js` beside it, run as
  `PROBE_FEATURE=issues-ir1208f PROBE_AGENT=ir1208f node bin/probe.js all shared/playwright/checks/issues/upgrade-funding-plugin-postgresql-fails/walk.js`.
  Per app it copies a `stable-3_5_0` dataset install's database to a
  scratch database, writes the precondition's SQL, points the 3.5
  install's own `config.inc.php` at the copy, runs `main`'s upgrade, and
  takes step 3 on a server of its own. `IR_MODE=nb` runs the control
  without the plugin's rows, and `IR_MODE=noid` the separate fault in
  the Cause (one funder with a name and an empty Funder Registry ID).
- The precondition is SQL because the test installs reach neither the
  Plugin Gallery nor Crossref, and 3.5 does not ship the plugin. The
  rows follow the gallery's `funding-stable-3_5_0.tar.gz` (3.5.0.3, md5
  `e1e0b75086d9de03d7c01b3ca8e86b77`). The plugin's own screens were
  not walked; their labels come from its `locale/en/locale.po`.
- Branch heads: main OJS `baf7bfcec1`, OMP `8ce492d9bc`, OPS
  `8302ec2302`, `lib/pkp` `33a47e07db` (pkp-lib `main` on GitHub,
  `c1aef3350a`, has the same line 185); stable-3_5_0 OJS `2a8ff45160`,
  OMP `a8787f4f6c`, OPS `92278a87ad`, `lib/pkp` `c9944f479a`; read only:
  stable-3_4_0 `lib/pkp` `c0bff44f51`, stable-3_3_0 `lib/pkp`
  `1b0700cb7f`, with each app's branch head. Dataset: pkp/datasets
  `e4e9f49d` (2026-12-07), `pgsql`.
- On main, the half-upgraded install's server log repeats
  `Failed opening required '…/plugins/generic/funding/index.php'` from
  `PluginRegistry.php:227`: the plugin's `versions` row, which the step
  deletes at its end, is still there.
- 3.5, walked: the same precondition, then 3.5's own upgrade tool, which
  ended `Successfully upgraded to version 3.5.0.7` with the plugin's
  tables untouched. 3.5, 3.4 and 3.3 have no `v3_6_0` folder in
  `lib/pkp` and no Funders step in the apps' `upgrade.xml`; the plugin's
  3.4.0.4 package's `FundingSchemaMigration.inc.php` creates the same
  `funders` table with `funder_identification`.
- MySQL and MariaDB were read in `lib/pkp/lib/vendor/laravel/framework`
  (`Query/Grammars/Grammar.php`, `PostgresGrammar.php`,
  `Query/Processors/MySqlProcessor.php`, `PostgresProcessor.php`), not
  walked: their test lines hold no 3.5 dataset to upgrade.
- Introduced: `git blame` on lines 185–189 gives `d50c812aaf`, the
  file's only commit, merged in `pkp/pkp-lib#12397` on 2026-07-06; the
  apps register the step in commits for the same issue (OJS
  `f396c7da65`, OMP `e2c27be06f`, OPS `c873b8d0be`).
- Upstream, searched 2026-12-08 in pkp/pkp-lib, pkp/ojs and pkp/funding:
  `pkp/pkp-lib#13436`'s comment of 2026-12-07 (item 2) names this
  fault; `pkp/pkp-lib#13917` at head `ddee357262` still has the bare
  `insertGetId([...])` at its line 197.
- The fix, tried per app on main: with it, the database held one
  `funders` row with `ror` `https://ror.org/021nxhr62` and the grant in
  its `grants` setting, the context setting `funders` = `enable`, and no
  `*_legacy` table or plugin row; the grant was read in the database,
  not opened on screen.
- The third run in the Cause is read in the code, not run.
