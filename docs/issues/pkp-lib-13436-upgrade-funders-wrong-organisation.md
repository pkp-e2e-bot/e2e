# After the upgrade to 3.6, a submission's funders show another organisation, or one funder twice

- **Severity** medium
- **Effort** medium
- **Kind** defect
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: none (no 3.6 upgrade step)
  - 3.4: none (code; no 3.6 upgrade step)
  - 3.3: none (code; no 3.6 upgrade step)
- **Introduced** `pkp/pkp-lib#12397` for `pkp/pkp-lib#12392` · [d50c812aaf](https://github.com/pkp/pkp-lib/commit/d50c812aafac618e68553843b09c4dddb86fda4e) · 2026-07-06 · Antti-Jussi Nygård (ajnyga)
- **Upstream** pkp/pkp-lib#13436 (open), this report's origin; fix in PR pkp/pkp-lib#13917 (open, covering both cases), not yet in main
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13436`
- **Checked** 2026-12-09, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

When a journal, press or preprint server whose database holds the
Funding plugin's funders upgrades to 3.6, those funders move into the
new "Funders" list, each matched to an organisation's ROR record. Two
kinds come out wrong. Funders that are programmes of one organisation
(the "European Commission" and its "Seventh Framework Programme") become
that organisation listed twice, the grants split between the two
entries. A funder whose Funder Registry ID belongs to two ROR records
is given one of them by chance: "Badan Penelitian dan Pengembangan
Pertanian" becomes "Research Organization for Agriculture and Food".

The upgrade reports success and warns of neither. It keeps neither
the funder's original name nor its registry ID, so a wrong organisation
can only be found by comparing with a backup taken before the upgrade.
The public pages and the DOI deposits carry the wrong entries. 3.6 is
not released yet.

## Impact

- **Lost**: the funder's own name and registry ID, for every funder
  matched to a ROR record. For a programme, its name (the "Seventh
  Framework Programme" shows as "European Commission"). For a few
  funders, the right organisation. The grants are all kept.
- **Who**: at the upgrade to 3.6, every install whose database holds
  the plugin's funders, enabled or not. Duplicates hit each submission
  citing two programmes of one funder (the European Commission has 55
  registry IDs). A wrong organisation hits only the 5 registry IDs
  with two ROR records.
- **Way round**: an editor can delete an entry and correct the other on
  the submission's "Funding" page, under "More Actions". Duplicates can
  be found with a query (Cause); a wrong organisation only by comparing
  with a backup.

Medium: the funders on the public pages and in the DOI deposits are
wrong in a field, silently, but no grant is lost and the duplicates show
plainly on the "Funding" page and on the public page. It would be high
if the wrong-organisation case reached many funders; it reaches 5
registry IDs.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for `stable-3_5_0`, OJS (OMP and OPS the
  same way), on an install of `stable-3_5_0` whose database is
  PostgreSQL.
- The install's ROR registry holds the records the names on screen come
  from. The dataset holds them; any install fills its registry when it
  is installed, and the scheduled task "UpdateRorRegistryDataset"
  refreshes it. This returns three rows:
  `SELECT ror FROM rors WHERE ror IN ('https://ror.org/038v7z909', 'https://ror.org/008d63v91', 'https://ror.org/00k4n6c32');`
- The Funding plugin 3.5.0.3, enabled for `publicknowledge`, with three
  funders on submission 5 "Genetic transformation of forest trees" (OMP:
  4 "How Canadians Communicate: Contexts of Canadian Popular Culture";
  OPS: 1 "The influence of lactation on the quantity and quality of
  cashmere production"), and no other funder in the install:
  - "Badan Penelitian dan Pengembangan Pertanian" (Funder Registry ID
    501100018965), grant `lr1209d-1`;
  - "European Commission" (501100000780), grant `lr1209d-2`;
  - "Seventh Framework Programme" (501100004963), grant `lr1209d-3`.

  On an install that reaches the Plugin Gallery and Crossref, that is:
  install "Funding" from the gallery, then in the submission's
  Publication › "Funding data" press "Add funder" for each. The SQL
  below writes the rows the plugin writes (its `SchemaMigration::up()`,
  `FunderDAO::insertObject()`, `FunderAwardDAO::insertObject()`, its
  `versions` row and its `enabled` setting), for OJS (on OMP use
  submission 4, on OPS submission 1; the context is 1 in all three):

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
INSERT INTO funders (funder_identification, submission_id, context_id) VALUES ('http://dx.doi.org/10.13039/501100018965', 5, 1);
INSERT INTO funder_settings (funder_id, locale, setting_name, setting_value, setting_type)
  VALUES (currval('funders_funder_id_seq'), '', 'funderName', 'Badan Penelitian dan Pengembangan Pertanian', 'string');
INSERT INTO funder_awards (funder_id, funder_award_number) VALUES (currval('funders_funder_id_seq'), 'lr1209d-1');
INSERT INTO funders (funder_identification, submission_id, context_id) VALUES ('http://dx.doi.org/10.13039/501100000780', 5, 1);
INSERT INTO funder_settings (funder_id, locale, setting_name, setting_value, setting_type)
  VALUES (currval('funders_funder_id_seq'), '', 'funderName', 'European Commission', 'string');
INSERT INTO funder_awards (funder_id, funder_award_number) VALUES (currval('funders_funder_id_seq'), 'lr1209d-2');
INSERT INTO funders (funder_identification, submission_id, context_id) VALUES ('http://dx.doi.org/10.13039/501100004963', 5, 1);
INSERT INTO funder_settings (funder_id, locale, setting_name, setting_value, setting_type)
  VALUES (currval('funders_funder_id_seq'), '', 'funderName', 'Seventh Framework Programme', 'string');
INSERT INTO funder_awards (funder_id, funder_award_number) VALUES (currval('funders_funder_id_seq'), 'lr1209d-3');
COMMIT;
```

Steps:

1. Back up the database. Check out `main` (the coming 3.6) in the
   app's folder, keeping `config.inc.php`, and run
   `git submodule update --init --recursive`. On PostgreSQL, also add
   the one argument [pkp-e2e#1187](https://github.com/pkp/e2e/issues/1187)
   proposes (`'funder_id'` as the second argument of the step's
   `insertGetId()`): without it the upgrade fails at this step before
   writing any funder.
2. Run `php tools/upgrade.php upgrade`.
3. Sign in as `dbarnes`, open the same submission, and in its
   Publication menu choose "Funding".
4. The list shows names only. Read each entry's ROR and grants in the
   database (each entry's "Edit" form, under "More Actions", holds its grants too):
   `SELECT f.funder_id, f.ror, s.setting_name, s.setting_value FROM funders f JOIN funder_settings s ON s.funder_id = f.funder_id WHERE f.submission_id = 5 ORDER BY 1, 3;`

**Expected**: step 2 ends `Successfully upgraded to version 3.6.0.0`.
On "Publication: Funding" ("Preprint: Funding" on OPS), the "Funders"
list holds two funders. The first is "Badan Penelitian dan
Pengembangan Pertanian" under that name with no ROR, since its registry
ID has two ROR records and nothing says which is meant; with grant
`lr1209d-1`. The second is "European Commission" once, with grants
`lr1209d-2` and `lr1209d-3`.

**Observed** (PostgreSQL 18.7, PHP 8.3.36; the same on the three apps):
step 2 ends `Successfully upgraded to version 3.6.0.0` and logs no
warning about funders. The "Funders" list reads:

```
FUNDER NAME
Research Organization for Agriculture and Food
European Commission
European Commission
```

In step 4, "Research Organization for Agriculture and Food" is
`https://ror.org/008d63v91` with grant `lr1209d-1`, and the two
"European Commission" entries are both `https://ror.org/00k4n6c32`,
one with `lr1209d-2` and one with `lr1209d-3`. No entry has a `name` or
`fundrefId` setting.

Control: the same upgrade with "Badan Penelitian dan Pengembangan
Pertanian" as the install's only funder lists it as "Indonesian Agency
for Agricultural Research and Development" (`https://ror.org/038v7z909`),
the other of the ID's two ROR records.

## Cause

`PKP\migration\upgrade\v3_6_0\I12392_Funders::up()`
(`lib/pkp/classes/migration/upgrade/v3_6_0/I12392_Funders.php`, lines
114–136) reads the ROR–Funder Registry file `ror_fundref.csv` (the
`lib/rorFundrefData` submodule) into `$fundrefToRor`, one ROR per
Funder Registry ID. `$fundrefToRor[$fundrefId] = $rorId` overwrites on
every matching line, and the loop `break`s as soon as every ID the
install needs has an entry. The file is many-to-many in both
directions. In the copy `main` pins (21,985 data lines after the
header), 6 Funder Registry IDs have two or more ROR records, and 2,052
ROR records have two or more Funder Registry IDs (the European
Commission's has 55).

So an ID with two ROR records gets the one the loop last read before
its `break`, which depends on the install's other funders. For
501100018965 the file's lines 12310 (`038v7z909`) and 19146
(`008d63v91`) match. If 501100018965 is the install's only funder ID,
the loop breaks at line 12310. If another needed ID first appears after
line 19146 (the European Commission's 501100000780 is on line 21214),
the loop reads on, and line 19146 overwrites line 12310.

Lines 164–231 then write one new funder per legacy funder, so two
legacy funders on one submission whose IDs share a ROR become two
entries with the same `ror`, each with its own grants. When a ROR is
found, neither the plugin's `funderName` nor the Funder Registry ID is
written (the `fundrefId` setting is written only in the `if (!$ror)`
branch, as a plain string), and lines 242–245 drop the plugin's tables
in the same step.

Reach:

- OJS, OMP and OPS: the migration is pkp-lib's, and each app's
  `dbscripts/xml/upgrade.xml` runs it (walked on the three).
- Other IDs with two ROR records in the file `main` pins (code):
  501100004200 "Olle Engkvists Stiftelse" (lines 2407 `05apbp152`,
  "Signhild Engkvists Stiftelse", a different foundation, and 20837
  `00r9xw041`) gets the wrong foundation unless another needed ID first
  appears after line 20837. 100005956 (Kavli Institute for Theoretical
  Physics) gets the institute or "University of California, Santa
  Barbara". 100024216 and 501100013129 pair an active record with a
  withdrawn one.
- Readers of the wrong entries (code): the article, book and preprint
  pages (`article_details.tpl`, `monograph_full.tpl`,
  `preprint_details.tpl`), DataCite, JATS, PFL, OMP's ONIX export and
  the Crossref deposits of OJS and OPS. `ArticleCrossrefXmlFilter`
  writes one `fundgroup` per entry, so the European Commission is
  deposited twice, each `fundgroup` with one `award_number`. Each
  reader takes the name from the entry's ROR record (`Funder::name()`).
- After the upgrade, duplicates can be listed with
  `SELECT submission_id, ror, count(*) FROM funders WHERE ror IS NOT NULL GROUP BY 1, 2 HAVING count(*) > 1;`.
  A wrong organisation cannot be told from a right one in the upgraded
  database; a backup's `funders.funder_identification` shows what each
  funder was.
- The file is regenerated upstream; a later copy has more IDs with two
  ROR records, which pkp/pkp-lib#13436 counts (not checked here).
- `ror_fundref.csv` is read nowhere else in pkp-lib or the apps.

## Proposed fix

Merge the change of `pkp/pkp-lib#13917`, with the `'funder_id'`
argument of pkp-e2e#1187 for PostgreSQL. It fixes both cases. It
gathers every ROR record for each needed ID over the whole file (no
`break`). When an ID has more than one, the funder gets no ROR and
keeps its name. Every funder keeps its Funder Registry ID. Entries that
share a ROR within a submission are merged, their grants combined,
their order numbered, and each ambiguous ID and each merge is logged.
[fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/upgrade-funders-wrong-organisation/fix.diff)
is the PR's file at its head `ddee357262` plus that argument, with
paths relative to the app's folder.

With the fix, on OJS, OMP and OPS, the list reads "Badan Penelitian dan
Pengembangan Pertanian" (no ROR) and "European Commission" once with
both grants, and the upgrade logs:

```
WARNING: Fundref ID 501100018965 maps to multiple RORs (https://ror.org/038v7z909, https://ror.org/008d63v91); funders using it are migrated with name and Fundref ID only, without a ROR.
Merged 2 funders with ROR https://ror.org/00k4n6c32 for submission ID 5 into funder ID 2 (Fundref IDs: 501100000780, 501100004963; 2 grants).
```

The neighbour check, two funders with one ROR record each ("National
Science Foundation" and "National Institutes of Health"), gives the
same result with the fix in and out: "U.S. National Science
Foundation" and "National Institutes of Health", each with its grant.
With the fix each also keeps its Funder Registry ID, and the two are
numbered 0 and 1 instead of both 0, in the same order on the list.

**Alternatives**:

- Keeping the first ROR line and dropping only the `break`: the answer
  stops depending on the other funders but still depends on line order
  in a file that is regenerated upstream, and some pairs are different
  organisations.
- Choosing by the funder's stored name: names differ between the two
  registries and repeat across records (two ROR records are both
  "Ministry of SMEs and Startups"), so a name match is a guess too.

**What goes with it**:

- The kept Funder Registry ID changes shape: today's `if (!$ror)`
  branch stores it as a plain string (`501100018965`), the fix as a
  JSON array (`["501100018965"]`), which a merged entry needs for its
  several IDs. Nothing reads it today: `fundrefId` is not declared in
  `schemas/funder.json`, so no screen, API or export sees it. Declaring
  it later means declaring an array.
- A funder with an ambiguous ID and no stored name is now dropped. The
  fix gives it no ROR, so the existing guard (lines 176–183,
  `!$ror && empty($funderName)`) skips it with a warning naming its
  legacy and submission IDs only; before, it got one of the RORs. The
  plugin can store an empty name: its `FunderForm` requires only the
  combined field (line 88), and `execute()` (lines 179–199) takes the
  name as the text outside the brackets, so a funder typed as
  `[http://dx.doi.org/10.13039/501100018965]` alone is saved with
  `funderName` empty. The warning should then name the Funder Registry
  ID, the candidate RORs and the grants, so an administrator can
  re-enter the funder; a team member asked for this on pkp/pkp-lib#13436
  on 2026-12-07.
- The guard: a unit test of the mapping against a small fixture file
  (one ID with two ROR records, two IDs sharing one), which needs the
  read moved into a method of its own; and, as pkp-e2e#1187 says,
  Funding plugin data in the `stable-3_5_0` dump in pkp/datasets, so
  that an upgrade test reaches this step.
- Nothing stored needs repair, and no released branch needs a backport.

Medium: an upgrade migration's logic in several places (the read, the
write, a merge pass), the nameless case's warning, and the tests.

## Evidence

- The kept script:
  `shared/playwright/checks/issues/upgrade-funders-wrong-organisation/walk.js`
  (with `lib.js`). Per app it copies a 3.5 dataset install's database,
  writes the precondition's rows, runs `main`'s upgrade on the copy
  under the 3.5 install's config, and takes step 3 on a server of its
  own; its header gives the command. Its `alone` mode is the control and
  its `nb` mode the neighbour check, run on `main` with the pkp-e2e#1187
  argument alone (without it no funder is written on PostgreSQL).
- Walked on PostgreSQL only, with the pkp-e2e#1187 argument added; the
  MySQL and MariaDB test installs hold no 3.5 install to upgrade from.
  The mapping code does not depend on the database. MySQL not checked.
- The precondition is SQL because the test installs reach neither the
  Plugin Gallery nor Crossref, and 3.5 does not ship the plugin; the
  rows follow those of pkp-e2e#1187 (the plugin's 3.5.0.3 package). The
  funder names are the Crossref Funder Registry's names for the three
  IDs. The ROR records come from the `stable-3_5_0` dataset's own `rors`
  table (all three present in OJS, OMP and OPS).
- Step 4's results were read in the upgraded database; the "Edit" form's
  grants field is read in the code (`FunderEditForm`,
  `FieldFunderGrants`), not opened. The Crossref deposit is read in the
  code, not generated or sent; whether Crossref merges two `fundgroup`s
  of one funder is not checked.
- The Funding plugin's form and DAO were read on pkp/funding
  `stable-3_5_0` (`controllers/grid/form/FunderForm.php`,
  `classes/FunderDAO.php`); the nameless case was not walked.
- `fix.diff` was compared with the PR's head: `lib/pkp` fetched
  `pull/13917/head` (`ddee357262`), whose `I12392_Funders.php` equals
  the file `fix.diff` produces apart from the `'funder_id'` argument.
- Branch heads: main OJS `a57f39a5c9`, OMP `fd3bb1bfe`, OPS
  `309f8eef78`, `lib/pkp` `ec9b4fe8c2`, `lib/rorFundrefData` `a9cf0de`.
  pkp-lib `main` on GitHub still has the overwrite and `break` (lines
  130–132). stable-3_5_0 OJS `de74352074`, OMP `9728fe15e`, OPS
  `d32fe2c0b1`, `lib/pkp` `ce61febf00`; read only: stable-3_4_0
  `lib/pkp` `c0bff44f51`, stable-3_3_0 `lib/pkp` `1b0700cb7f`.
  Dataset: pkp/datasets `4442b7e2` (2026-12-08), `pgsql`.
- 3.5, walked: the same precondition, then 3.5's own upgrade tool, which
  ended `Successfully upgraded to version 3.5.0.7` with the plugin's
  tables untouched. 3.5, 3.4 and 3.3 have no `v3_6_0` folder in
  `lib/pkp`, and 3.5's apps no Funders step in `upgrade.xml`.
- The file's counts and line numbers come from a read of `main`'s
  `ror_fundref.csv`; the Olle Engkvists, Kavli and other pairs in the
  Cause were read from it and from the ROR registry's records, not
  walked. The count of 5 registry IDs leaves out a sixth, `10`, which is
  not a valid Funder Registry ID.
