# A journal editor's "Cancel" on a new galley's upload fails, and the galley goes out with a missing file

- **Severity** high
- **Effort** small
- **Kind** regression
- **Crash** both
- **Affects**
  - main: OJS
  - 3.5: OJS
  - 3.4: OJS (code)
  - 3.3: OJS, OMP, OPS (code; every new file's cancelled upload, not only a galley's)
- **Introduced** `pkp/pkp-lib#10811` for `pkp/pkp-lib#10705` · [c76f5d47bf](https://github.com/pkp/pkp-lib/commit/c76f5d47bf3c9e254989a3a126050e1eb04e3bd6) · 2025-01-15 · Taslan A. Graham (taslangraham); on 3.4 its twin `pkp/pkp-lib#10812` ([6725503176](https://github.com/pkp/pkp-lib/commit/6725503176f6b04ef0faf56e2dc7fe84d25b476f)); on 3.3 `pkp/pkp-lib#10836` for `pkp/pkp-lib#10660` · [f8eee017de](https://github.com/pkp/pkp-lib/commit/f8eee017dee65a4ad3af80f9a6ad1771644ee0bb) · 2025-02-28 · Taslan A. Graham (taslangraham)
- **Upstream** `pkp/pkp-lib#13825` (open), this report's origin, which describes the 3.3 form of the fault; fix in PRs `pkp/pkp-lib#13829` (main), `pkp/pkp-lib#13828` (stable-3_5_0), `pkp/pkp-lib#13827` (stable-3_4_0) and `pkp/pkp-lib#13826` (stable-3_3_0), open, not yet merged. `pkp/pkp-lib#12942` (open) reports the same fault on OJS 3.3 as a reviewer's file listed after "Cancel" whose download fails
- **Tracked in** [`docs/tracking/pkp-lib-triage.md`](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `pkp/pkp-lib#13825`
- **Checked** 2026-12-08, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

On a journal, an editor adds a galley, uploads its file in the window
"Upload a File Ready for Publication" and presses "Cancel". The window
stays open with no message; behind it the server answered the cancel
with an HTTP 500. A second "Cancel" closes the window.

The galley stays, listed as if it had the cancelled file, but the
stored file is already deleted. Nothing stops the article being
published that way: readers then get the galley's link, an empty
viewer and no file. The editor can repair the galley only if they
notice.

This happens with the first file of every journal galley. Two
neighbouring cases work: cancelling a replacement for a file that
already exists, and cancelling a new galley's file on a preprint server
or a new format's file on a press.

## Impact

- **Lost**: the galley's file, silently. The galley keeps pointing at a
  file that no longer exists, and the published article offers it to
  readers, who get "404" for it.
- **Who**: editors and layout editors adding a journal's galleys who
  cancel after choosing a file (a wrong file, a change of mind), on step
  2 or 3. On 3.3 (read in the code) it is every new file's cancelled
  upload in all three apps: a submission, review or production file, a
  reviewer's own file (as `pkp/pkp-lib#12942` reports), a galley or a
  format.
- **Way round**: "More Actions" › "Delete" on the galley removes it
  cleanly, and it is added again. The list gives no sign that this is
  needed, and readers have none.

High: the article goes out with a galley readers cannot open, and
nothing between the failed cancel and publication shows it; a cancel
that only failed with an error would be medium.

## Steps to reproduce

Preconditions: PKP's default test dataset, OJS `main` (the same on
`stable-3_5_0`); any small PDF at hand, here `lr8ir.pdf`.

1. Sign in as `dbarnes` (password `dbarnesdbarnes`).
2. Open submission 5, "Genetic transformation of forest trees" (in
   Production), and its "Publication" › "Galleys" page. It reads "No
   Items".
3. Press "Add galley", type the label "lr8ir PDF" and press "Save". The
   window "Upload a File Ready for Publication" opens by itself on "1.
   Upload File".
4. Choose "Article Text" as the component and upload `lr8ir.pdf`.
5. Press "Continue". The window shows "2. Review Details".
6. Press "Cancel".

Checking the galley, after step 6:

7. Reload the page and press the galley's label "lr8ir PDF".

Publishing it, after step 6 (from a fresh dataset, instead of step 7):

8. Press "Cancel" again, then "Schedule For Publication"; choose
   "Assign To Current/Back Issue" and "Vol. 1 No. 2 (2014)", press
   "Confirm", then "Publish".
9. Sign out, open the article's page
   (`/index.php/publicknowledge/en/article/view/5`) and press "lr8ir PDF".

**Expected**: at step 6 the window closes and the galley "lr8ir PDF"
is listed without a file, as when "Cancel" is pressed before a file is
chosen. At step 7 the label is not a link.

**Observed**: at step 6 the window stays on "2. Review Details", with
no message: the request answered HTTP 500. A second "Cancel" closes it
without asking the server again. The server log (PHP 8.3, PostgreSQL):

```
PHP Fatal error:  Uncaught PDOException: SQLSTATE[23503]: Foreign key violation: 7 ERROR:  update or delete on table "submission_files" violates foreign key constraint "publication_galleys_submission_file_id_foreign" on table "publication_galleys"
127.0.0.1:37240 [500]: POST /index.php/publicknowledge/$$$call$$$/api/file/manage-file-api/cancel-file-upload?submissionId=5&stageId=5&fileStage=10
```

At step 7 the list reads "lr8ir PDF English" with the label as a link;
pressing it opens a tab reading "404 Not Found" (`…/api/file/file-api/download-file?submissionFileId=47…`).
"More Actions" › "Delete" then removes the galley without an error.

At step 8 the article is published ("Status: Published"); no check
refuses it. At step 9 the article's page lists "lr8ir PDF"; its page,
"View of Genetic transformation of forest trees", shows an empty viewer
and "Download". The viewer's request for
`/index.php/publicknowledge/en/article/download/5/4/47` answers 404 and
the page's script fails (`ResponseException`).

The same steps 1 to 6 on a preprint server (preprint 1, "Preprint" ›
"Galleys", component "Preprint Text") close the window and leave the
galley without a file. On a press the window does not open by itself:
book 4's "Publication Formats", "Add publication format" "lr8ir PDF",
"OK", then the new format's "Change File" opens it; with "Book
Manuscript" and the same upload, "Cancel" closes it and the format has
no file.

## Cause

`PKPManageFileApiHandler::cancelFileUpload()`
(`lib/pkp/controllers/api/file/PKPManageFileApiHandler.php`, line 150
on `main`) ends every cancel with
`app()->get('file')->delete($fileIdToCancel)`. When the upload was a
revision, the handler first points the submission file back at the
earlier revision, so deleting the upload's file is right. When it was
the submission file's first upload, nothing points it elsewhere: the
handler deletes the `files` row the submission file still uses and
leaves the removal of the submission file itself to the database's
`ON DELETE CASCADE` on `submission_files.file_id`. That skips
`Repo::submissionFile()->delete()`, the one place that removes a
submission file with what hangs on it.

On a journal, what hangs on it is the galley. OJS
`SubmissionFile\Repository::add()` points the galley at the new
submission file as soon as the file is uploaded (step 4), and only
`Repository::deleteRelatedSubmissionFileObjects()`, called from
`delete()`, clears that pointer. `publication_galleys.submission_file_id`
has no `ON DELETE` action (`OJSMigration`, line 296), so the cascade
is refused and the request fails. By then `PKPFileService::delete()`
has already removed the stored copy (it deletes the copy before the
row), so the
galley is left pointing at a `files` row with no file behind it.

The bare delete for a first upload came with `pkp/pkp-lib#10811`
(issue `pkp/pkp-lib#10705`, a cancelled first upload that stayed in
the list). Until then the handler, added by `pkp/pkp-lib#8941` (issue
`pkp/pkp-lib#8933`) to put the original back when a revision is
cancelled, refused any cancel that carried no original file and deleted
nothing. `pkp/pkp-lib#10811` let a first upload through to the same
final file delete the revision path uses, relying on the cascade.
Before `pkp/pkp-lib#8941`, the wizard's "Cancel" posted to
`deleteFile`, which goes through `Repo::submissionFile()->delete()`.

Reach:

- OJS galleys, every first file ("Add galley" › "Save" opens the
  wizard): on screen, steps 2 to 7. "Cancel" on step 3 posts the same
  request (code).
- OPS galleys: the same key is `ON DELETE SET NULL` (`OPSMigration`,
  line 138), so the cascade clears the pointer (on screen, `main` and
  3.5).
- OMP formats and every other file list: no key restricts the delete,
  so the cascade removes the submission file cleanly (on screen, OMP's
  "Publication Formats"; the file lists in the code). The repository's
  other work (notes, dependent files, the `SubmissionFile::delete`
  hook, task notifications) is still skipped for these, with nothing
  attached to a file uploaded seconds before (code).
- 3.5 and 3.4: the same final call
  (`Services::get('file')->delete()` on 3.4, line 160) with the same
  keys (code; 3.5 also on screen).
- 3.3: `submission_files.file_id` and
  `submission_file_revisions.file_id` have no cascade at all
  (`SubmissionFilesMigration`), so every first upload's "Cancel" in all
  three apps deletes the stored copy, then fails on
  `submission_files_file_id_foreign`, leaving a listed file that cannot
  be downloaded (code). That is the account of `pkp/pkp-lib#13825` and
  `pkp/pkp-lib#12942`.
- Stored data: each failed cancel leaves a galley (on 3.3, any
  submission file) whose `files` row names a path that no longer exists.

## Proposed fix

Delete a first upload through the repository, as `deleteFile` does, and
keep the bare file delete for a cancelled revision. This is the change
of the open pull request `pkp/pkp-lib#13829`, in
[`fix.diff`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/galley-upload-cancel-server-error/fix.diff):

```diff
         // Remove uploaded file
-        app()->get('file')->delete($fileIdToCancel);
+        if ($previousRevision) {
+            app()->get('file')->delete($fileIdToCancel);
+        } else {
+            // A first upload: delete the submission file through the repository, which also
+            // detaches a journal's galley (publication_galleys_submission_file_id_foreign).
+            Repo::submissionFile()->delete($submissionFile);
+        }
```

`Repo::submissionFile()->delete()` owns the rule: it detaches the
galley (OJS), removes dependent files and notes, updates tasks and then
deletes the file only when no other submission file shares it, so every
app and every file list is covered by one change in the shared handler.
It keeps what both earlier changes were for: `pkp/pkp-lib#8933`'s
restore of the earlier file when a revision is cancelled, and
`pkp/pkp-lib#10705`'s removal of a cancelled first upload.

Tried on `main` in the three apps: with it, step 6 answers 200, the
window closes and "lr8ir PDF" is listed without a file; the press and
preprint server cases stay clean. The comment in the diff above is
reworded from the pull request's, which names
`submission_files_file_id_foreign`, a key that cascades on `main`. The neighbour check, a cancelled
revision (OJS submission 4 and OMP book 3's "Submission Files", OPS
preprint 1's galley "PDF" › "Change File"), put the earlier file back
and kept its stored copy both with the fix in and out.

**Alternatives**

- `ON DELETE SET NULL` on `publication_galleys.submission_file_id`, as
  OPS has: needs a migration and keeps the bypass of the repository,
  which would still skip the galley's search-index event and the rest
  of `delete()`.
- Clearing the galley pointer in the handler: duplicates
  `deleteRelatedSubmissionFileObjects()` in one caller.

**What goes with it**

- What it touches: a cancelled first upload now goes through the
  repository's delete, so the submission's activity log gains its two
  "A file … was deleted" lines (seen in the trial, all three apps),
  where today it gains none.
- Stored data: galleys left by earlier failed cancels keep a missing
  file; "Delete" or "Change File" on screen repairs each. No migration
  is proposed.
- Backport: `$previousRevision` exists only on `main`. On 3.5, 3.4 and
  3.3 the handler tells a first upload by `empty($originalFile)`, so
  this diff does not apply there as it stands; the open PRs
  `pkp/pkp-lib#13828`, `pkp/pkp-lib#13827` and `pkp/pkp-lib#13826`
  carry their own forms of the change. Not tried.
- Guard: an e2e scenario on a journal's "Galleys" page, "Add galley",
  upload, "Cancel" on step 2, expecting the galley listed without a file
  and no server error (a **Planned** item for spec U46).

Small: one branch in one shared handler, following `deleteFile`, and one
e2e scenario. It is a proposal; the team decides.

## Evidence

- Kept script:
  [`shared/playwright/checks/issues/galley-upload-cancel-server-error/walk.js`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/galley-upload-cancel-server-error/walk.js)
  (helpers in `lib.js` beside it). It takes the Steps as `dbarnes` on
  OJS submission 5, OPS preprint 1 and (formats) OMP book 4, records
  the cancel's answer, the server log, the galley's stored state (its
  `submission_file_id`, the `files` row, whether the copy is on disk),
  the label link's answer and the "Delete" after it; `MODE=publish`
  (OJS) takes steps 1 to 6, 8 and 9. From the repo
  root, after `npm run fleet-prep -- --feature <f> --dataset <n> --reset`:
  `PROBE_FEATURE=<f> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/galley-upload-cancel-server-error/walk.js`
  (`MODE=nb` or `MODE=publish` in front, each after its own reset;
  `PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35` in front for 3.5).
- Walked 2026-12-08 on PostgreSQL, PHP 8.3.36, the datasets of
  pkp/datasets `e4e9f49d` (2026-12-07): `main` OJS `baf7bfcec1`, OMP
  `8ce492d9bc`, OPS `8302ec2302`, each with pkp-lib `33a47e07db`;
  `stable-3_5_0` OJS `2a8ff45160`, OMP `a8787f4f6c`, OPS `92278a87ad`,
  each with pkp-lib `c9944f479a`. Both versions gave the same Observed
  on OJS (the copy gone from disk, the `files` row and the galley's
  pointer kept) and a clean cancel on OMP and OPS. The 3.5 screens are
  the same for these steps. Steps 8 and 9 were walked on `main` only
  (3.5's `ArticleHandler::download()` and publish checks read the same).
  MySQL not checked (the 3.3 error quoted in
  `pkp/pkp-lib#13825` is MySQL's, for the other key).
- Fix trial: `node bin/try-fix.js apply shared/playwright/checks/issues/galley-upload-cancel-server-error/fix.diff ojs omp ops`,
  the fleet reset, the steps walk and `MODE=nb` with the fix in, the
  revert, the reset, then `MODE=nb` on the reverted code. `fix.diff` is
  `pkp/pkp-lib#13829`'s diff with the paths moved under `lib/pkp/` and
  the comment reworded (the trial ran the PR's own comment; the code is
  the same). Not tried on 3.5.
- Publish checks (code, `main`): OJS `publication\Repository::validatePublish()`
  and pkp-lib's check the issue, the publication fee, a declined
  submission and a PMUR's review round, nothing about galleys or their
  files. `ArticleHandler::download()` answers 404 when the galley's
  stored copy is missing (`fs->has()`).
- Code read on `main`: `PKPManageFileApiHandler::cancelFileUpload()`
  and `deleteFile()`; `FileUploadWizardHandler.js`
  `wizardCancelRequested()` and `wizardCancelSuccess()` (the window
  closes only on a successful answer, and `uploadedFile_` is cleared
  before it, so the second "Cancel" sends nothing);
  `PKPFileService::delete()`; pkp-lib
  `submissionFile\Repository::delete()`; OJS and OPS
  `submissionFile\Repository::add()` and
  `deleteRelatedSubmissionFileObjects()`; the foreign keys in
  `SubmissionFilesMigration`, `OJSMigration` and `OPSMigration`; every
  other `app()->get('file')->delete()` caller (the submission file API,
  body text, JATS, media files, each deleting a file no submission file
  still points at).
- Introduced: `git blame` on `main` line 150 gives `c76f5d47bf`
  (`pkp/pkp-lib#10705`, PR `pkp/pkp-lib#10811` per the GitHub API). It
  wrapped the restore in `if (!empty($originalFile))`, so a cancel
  without an original now reaches the final delete. From `7f93ddb052`
  (PR `pkp/pkp-lib#8941`) until then, `cancelFileUpload()` returned
  early for such a cancel and deleted nothing. `app()->get()` replaced
  `Services::get()` earlier, in `4c31a12403` (`pkp/pkp-lib#9913`).
  `c76f5d47bf` is in every 3.5 tag from `3_5_0-0`; its 3.4 twin
  `6725503176` (PR `pkp/pkp-lib#10812`) in 3.4 tags from `3_4_0-9`;
  on 3.3 the method arrived with `f8eee017de`, already in its later form
  (tags from `3_3_0-21`).
- 3.4 (code): pkp-lib `origin/stable-3_4_0` `c0bff44f51`
  (`PKPManageFileApiHandler.php` line 160, `SubmissionFilesMigration`
  with the cascade), OJS `upstream/stable-3_4_0` `792fe5d38b`
  (`OJSMigration` line 274 without one, `Repository::add()` pointing the
  galley); OPS `stable-3_4_0` `OPSMigration` with `SET NULL`.
- 3.3 (code): pkp-lib `origin/stable-3_3_0` `1b0700cb7f`
  (`PKPManageFileApiHandler.inc.php` `cancelFileUpload()`,
  `PKPFileService::delete()` deleting the copy and the revision rows
  before the `files` row, `SubmissionFilesMigration.inc.php` without a
  cascade), OJS `upstream/stable-3_3_0` `51f4b53f37`.
- Tracker search (2026-12-08): pkp/pkp-lib, pkp/ojs and pkp/ui-library
  for "cancel upload galley", "cancel file upload foreign key",
  "galley cancel error", `cancel-file-upload`, `cancelFileUpload`,
  `publication_galleys_submission_file_id_foreign`. Besides the origin
  and its PRs, `pkp/pkp-lib#12942` matches (3.3); `pkp/pkp-lib#9764`
  (closed) asked that "Cancel" remove a first upload at all, and `pkp/pkp-lib#11900` is a submission
  delete refused by the same key for another reason.
- Unverified: that the header "Close" behaves as "Cancel" (code only).
