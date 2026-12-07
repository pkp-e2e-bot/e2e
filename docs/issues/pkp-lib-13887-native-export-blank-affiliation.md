# Native XML export fails with "Process failed to parse authors" when a contributor has an affiliation without a name

- **Severity** medium
- **Effort** small
- **Kind** regression
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: none (code; an empty affiliation is left out of the file)
  - 3.3: none (code; an empty affiliation is left out of the file)
- **Introduced** `pkp/pkp-lib#10880` for `pkp/pkp-lib#7135` · [d7c67a46fe](https://github.com/pkp/pkp-lib/commit/d7c67a46fee724dfc003eb4b650021b5edb8e915) · 2025-02-06 (merged) · Bozana Bokan (bozana)
- **Upstream** `pkp/pkp-lib#13887` (open), this report's origin; no pull request names it
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13887`
- **Checked** 2026-12-07, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

A journal, press or server manager who exports an article, book or
preprint with the Native XML plugin gets "The process failed" and
"Process failed to parse authors", and no file, when one of its
contributors has an affiliation whose name is empty in every language.
They expect the file, with the empty affiliation left out, as the
item's public page already leaves it out.

The item cannot be exported until someone finds the contributor: their
edit form flags the affiliation in red ("The primary language English is
required"), and removing it there and saving lets the export through.
Nothing on the export page names the contributor, and an export of
several items or of a whole issue fails as a whole for one such
contributor.

Sites that were upgraded to 3.5 with a release from 3.5.0-0 to 3.5.0-5
hold these empty affiliations, and still hold them after any later
upgrade. A Native XML import whose `<affiliation>` holds an empty
`<name>` creates one on any install.

## Impact

- **Lost:** the Native XML file of the affected items. The data is
  intact and the failure is shown, not silent. Other outputs (the public
  page, Crossref deposits, JATS) skip the empty affiliation.
- **Who:** managers exporting with the Native XML plugin or its command
  line tool. PKP's 3.3 test data, entered through the forms, stores an
  empty affiliation for 2 of its 25 contributors, both added without
  one; an upgrade with 3.5.0-0 to 3.5.0-5 turns each into an empty
  affiliation. How many a real journal holds depends on how often its
  contributors were entered without one; PKP's 3.4 test data holds
  none.
- **Way round:** on screen, one contributor at a time, with "Remove
  institution" on the flagged row and "Save"; slow on an item or issue
  with many contributors.

Medium: a secondary task fails for the affected items, with a way round
on screen, only on sites that hold such affiliations. It would be high
if most contributors of an upgraded site were affected, which the test
data does not show. The fix only has to skip the empty names on export;
no stored data needs repair.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for `main` (OJS, OMP or OPS), context
  `publicknowledge`.
- A text editor for the downloaded file.

The dataset holds no nameless affiliation, and today's upgrade does not
create one, so the steps make it with a Native XML import.

1. Sign in as `admin` (password `admin`).
2. Open Tools › "Import/Export" › "Native XML Plugin"
   (`/index.php/publicknowledge/management/importexport/plugin/NativeImportExportPlugin`).
3. On "Export Articles" (OMP "Export", OPS "Export Preprints"), tick
   submission 8, "Traditions and Trends in the Study of the Commons"
   (OMP 2, "The West and Beyond: New Perspectives on an Imagined
   Region"; OPS 1, "The influence of lactation on the quantity and
   quality of cashmere production"). Press "Export Articles" ("Export
   Submissions", "Export Preprints"), then "Download Exported File".
4. In the file, find the first contributor's affiliation (Elinor
   Ostrom's "Indiana University"; OMP Alvin Finkel's "Athabasca
   University"; OPS Carlo Corino's "University of Bologna") and delete
   the name's text, so that it reads
   `<affiliation><name locale="en"></name></affiliation>`. Save the
   file.
5. On the same page, open "Import", upload the file and press "Import".
6. Back on the export tab, tick the new copy (the ID the import results
   name; the list shows the title twice) and press "Export Articles"
   ("Export Submissions", "Export Preprints").

**Expected:** "The export completed successfully. Download the exported
file from the button below.", with the copy's first contributor written
without an affiliation.

**Observed:** the import in step 5 succeeds ("The import completed
successfully. The following items were imported: Submission "21" -
"Traditions and Trends in the Study of the Commons""; OJS adds a line
that the article has no issue, which does not stop it), and stores the
affiliation with an empty English name. Step 6 shows:

```
The process failed. Check below for errors/warnings.
Errors occured:
Generic Items
Process failed to parse authors
Publication
Process failed to parse authors
```

("Preprint" in place of "Publication" on OPS), with no file to
download. The server log (PHP 8.3) holds:

```
[message] => Element '{http://pkp.sfu.ca}affiliation': Missing child element(s). Expected is ( {http://pkp.sfu.ca}name ).
```

The original submission exported in step 3 with its affiliation intact.

## Cause

`PKPAuthorNativeXmlFilter::createPKPAuthorNode()`
(`lib/pkp/plugins/importexport/native/filter/PKPAuthorNativeXmlFilter.php`,
line 124 on `main`) writes an `<affiliation>` element, for an
affiliation whose `getRorObject()` is null (no ROR, or one missing from
the install's registry copy), when `!empty($affiliation->getName())`. For a
nameless affiliation `getName()` returns `['en' => '']`, a non-empty
array, so the test passes. The names are then written with
`NativeExportFilter::createLocalizedNodes()`, which skips empty values,
and the `<affiliation>` is left with no `<name>`. `pkp-native.xsd`
requires at least one `<name>` there, so the schema check in
`XMLTypeDescription::checkType()` (`schemaValidate()`, which writes the
log line) fails, `Filter::execute()` returns null, and
`PKPPublicationNativeXmlFilter::addAuthors()` throws
`plugins.importexport.author.exportFailed`, which ends the whole
export.

The test came with the multiple-affiliations change for
`pkp/pkp-lib#7135`. Before it, 3.4 and 3.3 wrote the author's
affiliation straight through `createLocalizedNodes()`, so an empty one
produced no element at all.

Reach:

- Stored data (code): the upgrade in the pkp-lib tags 3_5_0-0 to
  3_5_0-5 (`I7135_CreateNewRorRegistryCacheTables::migrateNonRorAffiliations()`,
  a method that exists only in those tags) moved every non-null
  `author_settings` affiliation into `author_affiliations`, empty
  strings included. Its replacement for `pkp/pkp-lib#13274`
  (`migrateAffiliations()` in 3.5.0-6 and on `main`) skips blank names
  in new upgrades but repairs nothing already moved. PKP's own OJS 3.3 test
  data holds two such contributors (authors 2 and 4, empty in both
  languages). The 3.5 tool `tools/repairRorAffiliations.php` drops
  blank names on both sides of its comparison, so it leaves these rows
  alone.
- Native XML import (on screen): `NativeXmlPKPAuthorFilter` refuses an
  affiliation with no name in the submission's language, but checks
  only that the language key exists (`array_key_exists`), so an empty
  `<name>` passes and is stored. The contributor form and the REST API
  refuse the same value (`Affiliation\Repository::validate()`).
- Other readers of the same rows skip a blank name: the article page,
  the Crossref deposit and the JATS output (code). The contributor
  form flags the row and offers "Remove institution" (on screen).
- All three apps share the filter; OMP and OPS walked as OJS.

## Proposed fix

Write the `<affiliation>` only when at least one of its names has text
once trimmed. The Users XML export fixed the same schema error this way
(`PKPUserUserXmlFilter`, `pkp/pkp-lib#11063`, with a bare
`array_filter()`); the trimmed test is the one the `pkp/pkp-lib#13274`
upgrade, `repairRorAffiliations.php` and the Crossref filter use for an
affiliation name, so a name of only spaces counts as none here too, and
a name "0" is kept:

```diff
--- a/lib/pkp/plugins/importexport/native/filter/PKPAuthorNativeXmlFilter.php
+++ b/lib/pkp/plugins/importexport/native/filter/PKPAuthorNativeXmlFilter.php
@@ -121,7 +121,7 @@
                 $allowedLocales = $submission->getPublicationLanguages($context->getSupportedSubmissionMetadataLocales());
                 $this->createLocalizedNodes($doc, $rorAffiliationNode, 'name', $affiliation->getAffiliationName(null, $allowedLocales));
                 $authorNode->appendChild($rorAffiliationNode);
-            } elseif (!empty($affiliation->getName())) {
+            } elseif (count(array_filter($affiliation->getName() ?? [], fn ($name) => trim((string) $name) !== '')) > 0) {
                 $affiliationNode = $doc->createElementNS($deployment->getNamespace(), 'affiliation');
                 $this->createLocalizedNodes($doc, $affiliationNode, 'name', $affiliation->getName());
                 $authorNode->appendChild($affiliationNode);
```

([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/native-export-blank-affiliation/fix.diff),
against the app root.) It lets every affected site export again with no
data change, whatever stored the empty name, and it keeps the intent of
`pkp/pkp-lib#7135`: named affiliations and ROR affiliations are written
as before. It skips the stored empty names; nothing stored needs
repair. Tried on `main` in OJS (and the bare `array_filter()` form in
OJS, OMP and OPS): the Steps end in "The export completed
successfully", the contributor written without an affiliation, and the
dataset's own submission exports the same file with the fix in and out
(export dates aside).

**Alternatives:**

- A repair migration deleting affiliations with no ROR and no named
  value (the SQL in `pkp/pkp-lib#13887`): it removes the rows, but
  exports keep failing until the site upgrades, and an import can store
  new ones. Worth adding as a clean-up, not instead.
- Tightening the import's check to a non-empty name: it stops the
  import from writing new rows, but changes what the import accepts (a
  file that loads today would be refused or lose the affiliation), so
  it is a separate decision for the team, and it repairs nothing stored.

**What goes with it:**

- The same line on `stable-3_5_0`, where the code is identical (the
  diff applies with an offset); 3.4 and 3.3 need nothing.
- A PHPUnit test that runs `PKPAuthorNativeXmlFilter` on an author with
  an affiliation named `['en' => '']` and validates the result against
  `pkp-native.xsd`.

Small: one condition in a shared pkp-lib filter and a unit test; no
migration, since the export skips the stored rows rather than needing
them removed.

## Evidence

- Kept script:
  [shared/playwright/checks/issues/native-export-blank-affiliation/walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/native-export-blank-affiliation/walk.js)
  (helpers in `lib.js` beside it). Main:
  `npm run fleet-prep -- --feature issues-lt1207i --dataset 9 --reset`, then
  `PROBE_FEATURE=issues-lt1207i PROBE_AGENT=lt1207i node bin/probe.js all shared/playwright/checks/issues/native-export-blank-affiliation/walk.js`.
  3.5: the same with `PKP_E2E_LINE=stable-3_5_0`, feature
  `issues-lt1207i-3_5` and `PROBE_RUN=r35`. `WAYROUND=1` (after a walk,
  no reset) takes the way round on the copy; `NEIGHBOUR=1` exports the
  dataset submission alone, for the fix's neighbour check.
- Walked on PKP's default test dataset (pkp/datasets e4e9f49d,
  2026-12-07), PostgreSQL, PHP 8.3, as `admin`, on OJS, OMP and OPS of
  `main` and `stable-3_5_0`: all six showed the Observed failure and the
  same log line, and stored the affiliation as `en=''` with no ROR. No
  request answered an error status and the page raised no script error.
- Way round walked on `main`, all three apps: the copy's contributor
  form showed "The primary language English is required" and "0 of 2
  languages completed" on the row; "Remove institution", "Yes"
  ("Are you sure? The affiliation will be deleted."), "Save" (200); the
  copy then exported.
- Fix trial on `main`, the trimmed test in `fix.diff`: OJS, walk
  (`PROBE_RUN=fix2`) and neighbour (`nb2-in`, `nb2-out`), the same
  results as below. The first trial, of the bare `array_filter()` test,
  on OJS, OMP and OPS, one command under the slot's exclusive lock:
  `node bin/try-fix.js apply …/fix.diff ojs omp ops`, fleet reset, the
  walk (`PROBE_RUN=fix`): export completed, the first
  contributor written with no affiliation, the second (OJS) with
  "Indiana University". Neighbour: `NEIGHBOUR=1` with the fix in
  (`PROBE_RUN=nb-in`) and, after the revert, out (`PROBE_RUN=nb-out`):
  the dataset submission (OJS 8, OMP 2, OPS 1: named affiliations, and
  OMP contributors with none) gave the same file both times, export
  dates aside (SHA-1 ca505d27…, e3a0c417…, 6f6c3c93…). `try-fix status`
  clean afterwards.
- Code reads: `main` app tips OJS baf7bfcec1, OMP 8ce492d9b, OPS
  8302ec2302, pkp-lib 33a47e07db, ui-library 45fea10b; `stable-3_5_0`
  OJS 2a8ff45160, OMP a8787f4f6, OPS 92278a87ad, pkp-lib c9944f479a,
  ui-library da8eeb50 (the same filter, line 123, and the same import
  check); `stable-3_4_0` pkp-lib c0bff44f51 and `stable-3_3_0` pkp-lib
  1b0700cb7f, `PKPAuthorNativeXmlFilter` writing the affiliation through
  `createLocalizedNodes()`, which skips `''`.
- Upgrade code read at the pkp-lib tags: `migrateNonRorAffiliations()`
  filters only `NULL` at 3_5_0-0 to 3_5_0-5; 3_5_0-6 and `main`
  (5abf264858) drop blank names. The OJS 3.3 dataset's
  `author_settings` hold `''` affiliations for authors 2 and 4 (en_US
  and fr_CA). Upgrading through 3.5.0-0 to -5 was not walked (no such
  install); the stored shape it leaves (`author_affiliation_settings`
  name `''`, no ROR) is the one the import step stores, and the walk
  shows the export fails on it.
- Introduced: `git blame` on line 124 gives d7c67a46fe
  ("pkp/pkp-lib#7135 Multiple author affiliations (Ror)", authored by
  Gazi Yucel (GaziYucel)), the line unchanged since; the commit API
  names PR `pkp/pkp-lib#10880` (by bozana), merged 2025-02-06.
- Tracker search 2026-12-07 (pkp/pkp-lib, pkp/ojs, pkp/omp, pkp/ops,
  pkp/ui-library; user words and the class names): only
  `pkp/pkp-lib#13887`. `pkp/pkp-lib#11063` (closed) is the same schema
  error in the Users XML export, another filter, fixed there.
- The issue's reporter counts, on one live journal upgraded from 3.3
  with 3.5.0-4, 477 blank affiliations among 1,252, over 42 of 158
  submissions; not checked here.
- Read in the code, not walked: the command line export
  (`tools/importExport.php`, same filter), and an export of several
  items or of an issue failing as a whole (`addAuthors()` throws, which
  ends the deployment's run); MySQL not checked (the fault does not
  depend on the database).
