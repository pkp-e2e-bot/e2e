# Activity Log stuck on "Loading", or the workflow will not open, for a submission holding a retired "note"-stage file

- **Severity** medium
- **Effort** small
- **Kind** regression
- **Crash** server
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: OJS, OMP, OPS (code)
  - 3.3: OJS, OMP, OPS (code)
- **Introduced** `pkp/pkp-lib#6292` for `pkp/pkp-lib#6057` · [74b21f6309](https://github.com/pkp/pkp-lib/commit/74b21f6309684a54b77703289172eb37010e597a) · 2020-10-27 · Nate Wright (NateWr)
- **Upstream** pkp/pkp-lib#13731 (open), this report's origin; PR pkp/pkp-lib#13732 (open, `stable-3_3_0` only; its change for this fault is the one-line fix proposed here)
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13731d`
- **Checked** 2026-12-08, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

Some submissions hold a file whose file stage the app no longer uses:
the retired "note" stage, or the old "fair copy" and "editor" stages.
When the submission's Activity Log has a line recording that file's
upload, an editor who presses "Activity Log" sees the window stay on
"Loading" for good, because the server fails. On a journal or preprint
server, when that file is a galley's file, the workflow window of the
submission does not open either: it shows "Error" and the server's
internal message.

The submission's history cannot be read, and in the galley case the
editor cannot work on the submission at all. Nothing on screen lists
such a file, so nobody can remove it.

Journals and presses upgraded from 3.2 or older keep these files, and
the upgrade keeps any upload line recorded for them pointing at the
file. A Native XML import makes one when the imported
XML gives a `submission_file` the stage `note`; that is the only way
found to make a galley's file carry such a stage.

## Impact

- **Lost**: the submission's Activity Log and Notes; in the galley
  case, the whole workflow of the submission. Nothing is deleted, and
  no one is told why.
- **Who**: editors and managers opening such a submission: older
  submissions of an upgraded install that hold a retired-stage file, or
  one imported as above. PKP's test dataset holds no such file; the
  one count is the pkp issue's, about 2,200 rows in the four databases
  its reporter checked.
- **Way round**: none on screen.

Medium: the Activity Log, a secondary screen, fails with no way round
for the submissions that hold such a file. The workflow lockout, which
alone would be high, needs a galley's file of a retired stage, which
only a hand-edited import was found to make.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for `main` (OJS, OMP or OPS), context
  `publicknowledge`.

Steps (OJS; OMP and OPS in brackets):

1. Sign in as `rvaca` (`rvacarvaca`).
2. Open Tools › Import/Export › "Native XML Plugin".
3. On the "Export Articles" tab [OMP "Export", OPS "Export Preprints"],
   tick submission 4, "Computer Skill Requirements for New and
   Existing Teachers: Implications for Policy and Practice" [OMP 3,
   "The Political Economy of Workplace Injury in Canada"; OPS 1, "The
   influence of lactation on the quantity and quality of cashmere
   production"], press "Export Articles" [OMP "Export Submissions",
   OPS "Export Preprints"], then "Download Exported File".
4. In a text editor, change the first `<submission_file … stage="submission">`
   [OPS `stage="proof"`] to `stage="note"` and save the file.
5. On the "Import" tab, upload the edited file and press "Import".
   The results say "The import completed successfully." and name the
   new submission (21 [OMP 19, OPS 20]). [OJS also lists "The issue
   identification element is missing", which does not stop the
   import.]
6. Open the new submission (Dashboard › "Active submissions", "View"
   on submission 21 [19, 20]).
7. Press "Activity Log" in the submission's header.

**Expected**: the "Activity Log & Notes" window lists the submission's
history, among it `Revision "<file name>" was uploaded for file <id>.`
The retired-stage file itself cannot be downloaded: with the fix
proposed below, its line still offers "Download", and the server
refuses it.

**Observed** (OJS and OMP): the window opens on its "History" tab and
stays on "Loading". Its request answers HTTP 500 (server log, PHP 8.3):

```
GET /index.php/publicknowledge/$$$call$$$/grid/event-log/submission-event-log-grid/fetch-grid?submissionId=21  → 500
PHP Fatal error:  Uncaught Exception: Could not determine the workflow stage id from submission file 47 with file stage 3 in …/lib/pkp/classes/submissionFile/Repository.php:780
```

**Observed** (OPS, where the changed file is the preprint's galley
file): step 6 already fails. The workflow window shows only

```
Error
Could not determine the workflow stage id from submission file 21 with file stage 3
OK
```

and `GET /index.php/publicknowledge/api/v1/submissions/20` answers 500
(twice). There is no "Activity Log" to press.

Control: step 7 on the exported submission itself (OJS 4, OMP 3, OPS
1) lists its history (10, 17 and 7 lines).

## Cause

`PKP\submissionFile\Repository::getWorkflowStageId()`
(`lib/pkp/classes/submissionFile/Repository.php`, line 780 on `main`)
maps each file stage it knows to a workflow stage and ends in

```php
throw new Exception('Could not determine the workflow stage id from submission file ' . $submissionFile->getId() . ' with file stage ' . $submissionFile->getData('fileStage'));
```

Its return type is `?int`, and every case it cannot settle inside the
known stages already returns `null` (a review file without a review
round, a discussion file whose note or discussion is gone, a dependent
file without its parent). Only an unknown stage throws. The stage
`SubmissionFile::SUBMISSION_FILE_NOTE` (3) is still a constant, still in
each app's `Repository::getFileStages()` (OJS, OMP, OPS) and in the
Native XML stage map, but has no case here; stages 7 and 8 (the old
fair copy and editor files) have no constant left at all.

Until 3.2 the same method (`SubmissionFileDAO::getWorkflowStageId()`)
fell through its `switch` and returned `null`. The submission-files
rewrite for 3.3 (`pkp/pkp-lib#6057`, PR `pkp/pkp-lib#6292`) moved it to
`PKPSubmissionFileService` and, in the review round "Address code
review" (74b21f6309), replaced that `return null` with the `throw`.

Where the rows come from:

- Upgrades: `PKPv3_3_0UpgradeMigration::_fileStageToPath()` and OJS's
  `Upgrade::_fileStageToPath()` carry stage 3 files over with the
  directory `note` and keep their `file_stage`; the same migration
  renames every log entry's `fileId` to `submissionFileId`, so the
  upload lines written before 3.3 point at those files (code).
- Import: `PKPNativeImportExportDeployment::getStageNameStageIdMapping()`
  maps `note` to 3 and `pkp-native.xsd` allows it; the import adds the
  file with an upload log line (on screen, steps 4 and 5).
- A plugin that adds a stage through the `SubmissionFile::fileStages`
  hook has no way to extend this method, so its files throw too (code).

Callers that fail on such a file:

- `EventLogGridRow::initialize()` builds the download link of an
  upload line whose file revision still exists: the Activity Log of a
  submission with such a line (on screen, OJS and OMP; the same row
  class in OPS, code).
- `submissionFile\maps\Schema` (`url`, `revisions`): any API answer
  that maps the file, including a galley's file inside
  `GET /submissions/{id}` (`galley\maps\Schema`, `file`): the workflow
  window (on screen, OPS; OJS shares the galley map, code). OMP's
  `publication\maps\Schema` maps each format's files too, but its
  collector takes only `SUBMISSION_FILE_PROOF` files, so a retired
  stage never reaches it and OMP's workflow opens (code).
- `SubmissionFileMatchesWorkflowStageIdPolicy`: a download or file
  request for the file answers 500 instead of being refused (code).
- `ReviewFiles` (review attachments only) and the Native XML export
  with `use-file-urls` (the submission export leaves note files out
  and skips a stage it has no name for): not reached by these stages
  (code).

## Proposed fix

Return `null` for a stage the method does not know, as it does for
every other file it cannot place, which is what the open PR
`pkp/pkp-lib#13732` does on 3.3. The same line on `main`
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/activity-log-fails-note-stage-file/fix.diff),
the same file in OJS, OMP and OPS):

```diff
 // lib/pkp/classes/submissionFile/Repository.php, getWorkflowStageId()
-        throw new Exception('Could not determine the workflow stage id from submission file ' . $submissionFile->getId() . ' with file stage ' . $submissionFile->getData('fileStage'));
+        return null;
```

Every caller already copes with `null`: the map and the log row build
a link without `stageId`, and a request for the file is refused. The
refusal comes from `WorkflowStageRequiredPolicy`, which every role
branch of `SubmissionFileAccessPolicy` runs (inside
`WorkflowStageAccessPolicy`, or directly for the site administrator)
and which denies the missing stage, 0. It does not come from
`SubmissionFileMatchesWorkflowStageIdPolicy`: that policy compares
loosely (`$workflowStageId != $this->_stageId`, with
`_stageId = (int) $stageId`), and `null != 0` is false, so it lets a
file of unknown stage through when the request carries no `stageId`.
This is already so today for the files the method returns `null` for.

Tried on `main` (OJS, OMP and OPS): with the fix in, the steps show
Expected. The Activity Log lists the imported files' upload lines,
OPS's workflow opens, and the server log stays clean. The "note" file's
"Download" is refused ("The current role does not have access to this
operation."). As a control, the exported submission's own
upload line still downloads its file, with the fix in and out alike.

**Alternatives**

- A `case` for `SUBMISSION_FILE_NOTE`: there is no workflow stage a
  note file belongs to, and it leaves 7, 8 and plugin stages throwing.
- Catching the exception in `EventLogGridRow` and the map: three or
  more callers to guard, and the next caller would fail again.
- Refusing `stage="note"` in the Native XML import: closes one way in,
  not the upgraded rows.

**What goes with it**

- The match policy should deny `null` itself, so the refusal no
  longer rests on the pairing: in
  `SubmissionFileMatchesWorkflowStageIdPolicy::effect()`, deny when
  `$workflowStageId === null`, then compare strictly. No request that
  is allowed today changes, since every branch that runs it also
  requires a stage. Not tried.
- The log row's download link: with `null` the row still offers
  "Download", and pressing it opens the refusal as raw JSON
  (`{"status":false,"content":"The current role does not have access to this operation.",…}`).
  Offering the link only when the stage is known
  (`if ($workflowStageId)` in `EventLogGridRow::initialize()`, today
  `$workflowStageId || fileStage != SUBMISSION_FILE_QUERY`) would end
  that. It also drops the link for a review file without a review
  round and a dependent file without its parent, whose links are
  refused the same way today, so only links that cannot work go. Not
  needed to end the failure; not tried.
- A unit test in pkp-lib (none exists for `submissionFile\Repository`):
  `getWorkflowStageId()` on a new `SubmissionFile` of stage 3 returns
  `null`, and on each stage mapped without a lookup (2, 6, 9, 10, 11,
  21, 22, 23) the same workflow stage as before. The review-round,
  discussion and dependent cases need database rows and can stay
  out.
- Backport: the same one line applies to 3.5 and 3.4
  (`classes/submissionFile/Repository.php`); on 3.3 it is the
  `PKPSubmissionFileService.inc.php` hunk of `pkp/pkp-lib#13732`.
- No data repair is needed; such files stay unlisted, as they were
  in 3.2.

Small: one line in the shared repository class and a unit test, with
two lines in the match policy as the guard.

## Evidence

- Kept script:
  [shared/playwright/checks/issues/activity-log-fails-note-stage-file/walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/activity-log-fails-note-stage-file/walk.js)
  (helpers in `lib.js` beside it) takes steps 1 to 7 as `rvaca`,
  reads the imported files' `file_stage` in the database and the
  server log, then opens the exported submission's Activity Log as
  the control; `nb` as its argument runs only the control download (below).
  Run from the pkp-e2e repo against an install loaded from PKP's
  default dataset:
  `PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/activity-log-fails-note-stage-file/walk.js`.
  Walked on `main` and `stable-3_5_0`, OJS, OMP and OPS, each install
  freshly reset to the default dataset (PostgreSQL, PHP 8.3). 3.5
  showed the same as `main` in every app (`Repository.php:741`).
- Fix trial: `fix.diff` applied to `main`'s OJS, OMP and OPS, the
  script run as above, then `… walk.js nb` (the control: the exported
  submission's first upload line's "Download") with the fix in and
  again with it reverted.
- Tips: `main` OJS c7f0f52e80, OMP adc1dc6a7, OPS 27c52bbb45 (each
  `lib/pkp` 35856bd380); `stable-3_5_0` OJS e7a46dfeba, OMP 9728fe15e,
  OPS d32fe2c0b1 (`lib/pkp` ce61febf00); 3.4 and 3.3 read at `lib/pkp`
  `origin/stable-3_4_0` c0bff44f51 and `origin/stable-3_3_0`
  1b0700cb7f (apps `upstream/stable-3_4_0` OJS 792fe5d38b, OMP
  a8de4e90f, OPS 145015da42; `upstream/stable-3_3_0` OJS 51f4b53f37,
  OMP 3dac4736c, OPS d9d32f946c).
- 3.4 code read: `classes/submissionFile/Repository.php` line 728 has
  the same `throw`; `EventLogGridRow.php` line 93 and
  `submissionFile/maps/Schema.php` lines 189 and 219 call it;
  `PKPNativeImportExportDeployment.php` maps `note` and the XSD
  allows it.
- 3.3 code read: `classes/services/PKPSubmissionFileService.inc.php`
  line 800 has the same `throw`, called by `EventLogGridRow.inc.php`
  line 79 and the service's own `url` and `revisions` properties
  (lines 172, 190); `PKPNativeImportExportDeployment.inc.php` maps
  `note`.
- 3.2 code read (`origin/stable-3_2_0` b8ab063fe1):
  `SubmissionFileDAO::getWorkflowStageId()` ends its `switch` without
  a `return`, so an unknown stage gave `null`.
- Introduced: `git blame` on line 780 names 129da5afb9 (2021, a move to
  `Repository.inc.php`); `git log -S` on the message finds 74b21f6309,
  whose diff turns `return null;` into the `throw`; the GitHub API's
  `commits/74b21f6309/pulls` names PR `pkp/pkp-lib#6292`
  ("pkp/pkp-lib#6057 Refactor submission files", NateWr, merged for
  3.3.0).
- Upstream search 2026-12-08 (pkp/pkp-lib, pkp/ojs, pkp/omp, pkp/ops,
  pkp/ui-library; the exception's text, `getWorkflowStageId`, the
  symptom's words): only `pkp/pkp-lib#13731` has this
  fault. `pkp/pkp-lib#7306`, `#7453`, `#7563`, `#7644`, `#7937` and
  `#8948` are Activity Logs failing in the same method on other
  nulls (a deleted discussion or review round, a dependent file),
  each since handled by a `null` return; `pkp/pkp-lib#9454` is OJS's
  3.3 upgrade stopping on a stage 8 file.
- Not driven: 3.4 and 3.3 (code only); an install upgraded from 3.2
  or older (none of the datasets holds a file of stage 3, 7 or 8, so
  the upgrade path is read in the code); stages 7 and 8 (no screen
  makes one); MySQL and MariaDB (the fault does not touch the
  database).
- Unverified: whether 3.2 and older logged the upload of a note-stage
  file (if not, an upgraded file has no line to fail on); how many
  upgraded installs hold such files and log lines naming them
  (`pkp/pkp-lib#13731` reports about 2,200 rows in four databases).
