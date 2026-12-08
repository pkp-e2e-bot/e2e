# Native XML import into another install fails for submissions whose files a decision copied to a later stage

- **Severity** high
- **Effort** medium
- **Kind** defect
- **Affects**
  - main: OJS, OMP
  - 3.5: OJS, OMP
  - 3.4: OJS, OMP (code)
  - 3.3: none (code; no foreign key)
- **Introduced** `pkp/pkp-lib#6292` for `pkp/pkp-lib#6057` · [5f383f87c3](https://github.com/pkp/pkp-lib/commit/5f383f87c30496e3de612aeb1bb2f4f5f80f4629) · 2020-11-13 (merged) · Nate Wright (NateWr)
- **Upstream** pkp/pkp-lib#12276 (open), this report's origin; no pull request names it
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#12276`
- **Checked** 2026-12-08, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

A journal or press manager who moves submissions to another install
with Tools › "Native XML Plugin" gets "The process failed" with a
database error, and nothing in the XML file is imported. This happens
whenever one of the submissions has a file that an editor's decision
copied to a later stage, as "Accept and Skip Review", "Accept
Submission" and "Send to Production" do with the files they offer
ticked. Published articles and books that went through those decisions
are caught too.

When the same XML file is imported back into the install it came from,
the import succeeds. But each copied file of the new submission stays
linked to the original submission's file, and when an editor later
deletes that original file, the new submission's file is deleted with
it, without a word.

The import from the command line fails the same way. The only way round
is to edit the XML by hand.

## Impact

- **Lost**: every submission in the XML file, when one of them has a
  copied file. After an import into the same install, the new
  submission's copied files disappear once the original's file is
  deleted, and nobody is told.
- **Who**: journal and press managers moving content between installs
  (a migration, a merger, a test copy), for submissions in or past
  Copyediting whose editor accepted them or sent them to production with
  the files ticked, which is how the screens offer them.
- **Way round**: none on screen or on the command line. Removing every
  `source_submission_file_id` attribute from the XML lets the import
  through and loses nothing a manager sees: the link only feeds a copied
  file's "Earlier Revision Notes", and the export carries no notes.

High: an ordinary migration fails outright for any submission or
publication that went through the accept or production decisions, and
the only way round is editing the XML by hand.

## Steps to reproduce

These steps use one install for both ends. Deleting the original file in
step 7 leaves its id pointing nowhere, which is the state the import
meets on an install that never held that file. Steps 5 and 6 show the
import back into the same install first.

Preconditions:

- PKP's default test dataset for `main`, OJS (OMP in brackets). On
  `stable-3_5_0` its own dataset gives the same screens and the same ids.

Steps:

1. Sign in as `dbarnes`.
2. Open submission 4, "Computer Skill Requirements for New and Existing
   Teachers: Implications for Policy and Practice" [OMP: submission 3,
   "The Political Economy of Workplace Injury in Canada", which has no
   editor assigned; `dbarnes`, a Press editor, is offered the decisions
   without assigning himself], at the Submission stage.
3. Press "Accept and Skip Review", "Continue" past "Notify Authors", and
   on "Select Files" leave the submission's file ticked as offered [OMP:
   its five chapter files]. Press "Record Decision". "Draft Files" at
   Copyediting now lists a copy of the file.
4. Tools › Import/Export › "Native XML Plugin" › "Export Articles" [OMP:
   "Export"]: tick the submission, press "Export Articles" ["Export
   Submissions"], then "Download Exported File".
5. Open the "Import" tab, upload the file, press "Import". The results
   list the new submission (21 [OMP: 19]).
6. Open the new submission › Copyediting. "Draft Files" lists its file.
7. Open the original submission › "Submission" › "Submission Files". In
   the file's row [OMP: "chapter1.pdf"] press "More Actions" › "Delete",
   then "OK".
8. Open the new submission › Copyediting again.
9. Tools › Import/Export › "Native XML Plugin" › "Import": upload the
   same file again and press "Import".

**Expected**: in step 8 "Draft Files" still lists the new submission's
file, which belongs to it alone. In step 9 the import completes and lists
another new submission, as in step 5.

**Observed**: in step 8 "Draft Files" reads "No Items" [OMP: the
"chapter1.pdf" row is gone, the other four remain]. In step 9 the
results tab ("Import Results" [OMP: "Results"]) reads:

```
The process failed. Check below for errors/warnings.
Errors occured:
Generic Items
```

followed by the database's refusal of the foreign key
`submission_files_source_submission_file_id_foreign`, naming the id of
the deleted file, on PostgreSQL
`Key (source_submission_file_id)=(18) is not present in table "submission_files"`
[OMP: 16]. No submission is imported.

## Cause

`NativeXmlSubmissionFileFilter::handleElement()` (lib/pkp
`plugins/importexport/native/filter/NativeXmlSubmissionFileFilter.php`,
lines 153–155) copies the XML's `source_submission_file_id` into the new
file's `sourceSubmissionFileId` unchanged. That number is the id of a
file on the exporting install. Every other id the import reads is
mapped to the row it created through the deployment
(`$deployment->getSubmissionFileDBId()`, as the same method does for
`submission_file_ref`); this one is not. Before 5f383f87c3 the filter
read a `source` attribute and mapped it through
`$deployment->getFileDBId()`; the refactor dropped the mapping.

`SubmissionFileNativeXmlFilter` writes the attribute for every file that
records a source. Three writers set one, each to a file of the same
submission:

- A decision's "Select Files" step: the decision page sends
  `PUT submissions/{id}/files/{fileId}/copy` for each ticked file,
  `PKPSubmissionFileController::copy()` calls `Repository::copy()`.
  "Accept and Skip Review" offers the submission files, "Accept
  Submission" the round's revisions and "Send to Production" the
  copyedited files, all ticked; the "Send to Review" decisions copy the
  submission files into review files, which the export leaves out, so
  they alone do not trigger it.
- "Upload/Select Files" on a stage's file list:
  `ManageSubmissionFilesForm::importFile()` clones the file, sets the
  source and calls `Repository::add()`.
- A recommendation (`IsRecommendation`).

Since `pkp/pkp-lib#6093` ([b9e93cca93](https://github.com/pkp/pkp-lib/commit/b9e93cca930f570ea88d21bfc1a40ca71a4db32b),
2022, Alec Smecher) the column has a foreign key to `submission_files`
with `ON DELETE CASCADE`. On an install that holds no file with that id,
the insert is refused and `PKPImportExportDeployment::import()` rolls
back the whole XML file. On an install that does hold one (the
exporting install, or any install whose ids run that high), the copy is
linked to that unrelated file, and the cascade deletes the copy whenever
that file is deleted: by an editor removing it from a file list, or with
its whole submission (`Submission\DAO::deleteById()` deletes each file;
on screen a submission can be deleted once declined).

Mapping the id inside `handleElement()` is not enough on its own: the
export lists a submission's files newest first
(`Collector::getQueryBuilder()` orders by `created_at` and
`submission_file_id`, both descending), so a copy comes before the file
it was made from.

Reach:

- OPS: none of its decisions copies files
  (`classes/decision/Repository.php`), and the dataset holds no file
  with a source (code).
- The command-line import
  (`tools/importExport.php NativeImportExportPlugin import …`) runs
  `PKPNativeImportExportPlugin::executeCLI()`, which calls the same
  `$deployment->import()` and the same filters (code).
- A file copied from a review file or a revision names a file the export
  leaves out, so its source id cannot be mapped at all (code).
- The test dataset's OMP book 5, "Bomb Canada and Other Unkind Remarks
  in the American Media", already holds such a file: its publication
  format's file (id 41) names submission file 34 (read in the dump).
- 3.3 writes the same unmapped id but has no foreign key: the import
  succeeds, the copy is linked to whatever file holds that id on the
  target, and nothing is deleted with it. The 3.4 upgrade's
  `PreflightCheckMigration` clears only ids that name no file (code).
- Installs that imported into the install the XML came from hold copies
  linked to another submission's file (code).

## Proposed fix

Stop setting `sourceSubmissionFileId` in
`NativeXmlSubmissionFileFilter::handleElement()`, and link the files in
`NativeXmlSubmissionFilter::handleElement()` once all of the
submission's files are imported: for each `<submission_file>` with a
`source_submission_file_id`, look up both ids in the deployment's map
and, when both were imported, save the new source id with
`Repo::submissionFile()->edit($file, ['sourceSubmissionFileId' => $id], false)`,
which writes no activity log entry. When the source is not among the
XML's files, the link stays unset. The diff, in lib/pkp only:
[fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/native-import-fails-on-promoted-files/fix.diff).

Tried on OJS and OMP `main`: with the fix, the steps show the Expected.
The new submission's draft files name its own submission files as their
source and stay after step 7, and the second import lists a new
submission. As a control, the export and import of a submission with no
copied file (OJS 8, OMP 10) lists the same files with the fix in and
out.

**Alternatives**

- Drop the attribute when its id is not on the target install (the
  workaround in the pkp issue): the import passes, but on an install
  that holds that id the copy stays linked to an unrelated file.
- Map the id in `handleElement()` and export the files oldest first:
  files exported by today's releases would still fail.

**What goes with it**

- The backport: on `stable-3_5_0` and `stable-3_4_0`
  `Repository::edit()` has no `$log` parameter (it came with
  `pkp/pkp-lib#13286`, 960cbf5883, on `main` only). The diff applies
  there, but PHP drops the extra argument and each linked file gets two
  "file edited" log entries under the importing user. Save the link
  with `$submissionFile->setData('sourceSubmissionFileId', $id)` and
  `Repo::submissionFile()->dao->update($submissionFile)` on those
  branches instead.
- A repair for links already stored wrong: an upgrade migration that
  sets `source_submission_file_id` to null where it names a file of
  another submission (every writer copies within one submission), in
  `classes/migration/upgrade/v3_6_0/` for `main` and in `v3_5_0/` for a
  3.5 patch release. `PreflightCheckMigration::cleanOptionalReference()`
  of the 3.4 upgrade, which nulls source ids naming no file, is the
  precedent.
- The guard: the importer has no PHPUnit test to extend. The Cypress
  data test `lib/pkp/cypress/tests/integration/NativeXmlImportExportSubmission.cy.js`
  exports and imports within one install, so it passes today; it
  catches this fault only with these steps added (a decision that copies
  files, the source file deleted, the import again). Here, a Planned
  item in the import/export spec (U63).
- Left out: a dependent file's `submission_file_ref` is looked up in
  `handleElement()` the same way and may come before its parent in the
  export. Whether dependent files lose their parent on import today was
  not checked; if they do, that lookup belongs in the same pass.

Medium: the fix is small and stays in one pkp-lib plugin, but it needs
an upgrade migration for the links already stored wrong.

## Evidence

- Kept script:
  [walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/native-import-fails-on-promoted-files/walk.js)
  with its
  [lib.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/native-import-fails-on-promoted-files/lib.js),
  on an install loaded from PKP's default test dataset (pkp/datasets
  2ffd9235, 2026-12-08), PostgreSQL, PHP 8.3, as `dbarnes`; run with
  `node bin/probe.js ojs,omp shared/playwright/checks/issues/native-import-fails-on-promoted-files/walk.js`
  (`nb` as its argument runs the control). It also reads each
  submission's stored files (`submission_files`): after step 5 the new
  submission's draft file 48 names file 18 of submission 4 as its
  source; with the fix it names 49, its own.
- Tips walked: OJS `main` c7f0f52e80, OMP `main` adc1dc6a7, pkp-lib
  `main` 35856bd380; OJS `stable-3_5_0` e7a46dfeba, OMP `stable-3_5_0`
  9728fe15e, pkp-lib `stable-3_5_0` ce61febf00.
- 3.4 (code): pkp-lib `stable-3_4_0` c0bff44f51 has the same unmapped
  line (`NativeXmlSubmissionFileFilter.php` line 154) and the foreign key
  with `ON DELETE CASCADE` (`SubmissionFilesMigration.php` line 64);
  OJS 792fe5d38b and OMP a8de4e90f7 use the shared filter.
- 3.3 (code): pkp-lib `stable-3_3_0` 1b0700cb7f has the same line (139);
  `SubmissionFilesMigration.inc.php` declares the column without a
  foreign key (OJS 51f4b53f37, OMP 3dac4736c4).
- Not walked: the command-line import, the deletion of a whole
  submission, the 3.5 and 3.4 backport of the fix. MySQL not checked;
  the pkp issue reports the same refusal on MySQL (`1452`).
