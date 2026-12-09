# Upload wizard: "Cancel" on a revision of a renamed file does nothing, and the upload replaces the file

- **Severity** medium
- **Effort** small
- **Kind** defect
- **Affects**
  - main: none (since `pkp/pkp-lib#13288`, "Cancel" restores what the window replaced without reading the history)
  - 3.5: OJS, OMP, OPS (OJS and OMP file lists after a rename; OPS galleys without one)
  - 3.4: OJS, OMP, OPS (code)
  - 3.3: OJS, OMP, OPS (code)
- **Introduced** `pkp/pkp-lib#8941` for `pkp/pkp-lib#8933` · [13653090ce](https://github.com/pkp/pkp-lib/commit/13653090ce48072081ca249544e3ec468b53ddee) · 2023-05-17 · Vitalii Bezsheiko (Vitaliy-1); on 3.3 `pkp/pkp-lib#10836` for `pkp/pkp-lib#10660` · [f8eee017de](https://github.com/pkp/pkp-lib/commit/f8eee017dee65a4ad3af80f9a6ad1771644ee0bb) · 2025-02-28 · Taslan A. Graham (taslangraham)
- **Upstream** pkp/pkp-lib#13286 (open), this report's origin; its pull requests pkp/pkp-lib#13288 (merged, fixed it on `main` only) and pkp/pkp-lib#13411 (open, on `main`)
- **Tracked in** [`docs/tracking/pkp-lib-triage.md`](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `pkp/pkp-lib#13286`
- **Checked** 2026-12-09, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

An editor renames an author's file, uploads a revision of it in the
upload wizard, then presses "Cancel", expecting the file as it was.
The window stays open on step 1 with no message. A second "Cancel"
closes it, and the file is now the cancelled upload: the list shows
the upload's file name, and the editor is its uploader.

Everyone who opens that file from then on gets the cancelled upload.
The editor sees the window refuse to close and the list naming the
upload, but nothing says the original was not put back; it comes back
only if someone uploads it again.

It happens when the person cancelling is not the file's uploader and
the file's name was changed after its upload, by anyone. On a preprint
server in two languages a galley can need no rename: in PKP's 3.5 test
data every galley's stored name carries an empty French name, and
"Change File" then "Cancel" by an editor fails on each.

## Impact

- **Lost**: the file the window was opened on. Whoever opens the file
  afterwards (editors, the author, and on a galley its readers once the
  version is public) gets the cancelled upload.
- **Who**: editors, section editors, moderators and assistants who
  revise a file someone else uploaded, on any file list's "Upload" or a
  galley's "Change File", after a rename (on OPS galleys, without one).
- **Way round**: upload the original again as a revision and give it
  its name back. The original has to come from the author or the
  editor's own copy; whether a 3.5 screen still offers its download was
  not checked.

Medium: the person who cancelled sees that the window did not close
and that the list names their upload, and can put the original back by
hand. By the code a posted preprint's galley is reached too: 3.5
offers editors "Change File" on any version, published or not, and
neither the upload nor the cancel checks the version's status. That was
not walked; a walk showing readers served the cancelled upload would
make it high.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for `stable-3_5_0`, context
  `publicknowledge`.
- A PDF on your disk named `lr13x-revision.pdf`.

A file renamed by an editor (OJS submission 4, "Computer Skill
Requirements for New and Existing Teachers: Implications for Policy and
Practice", whose file its author `cmontgomerie` uploaded; or OMP
submission 3, "The Political Economy of Workplace Injury in Canada",
its file "chapter1.pdf" uploaded by `bbarnetson`):

1. Sign in as `dbarnes` (password `dbarnesdbarnes`).
2. Open the submission and find "Submission Files".
3. On the author's file, "More Actions" › "Edit"; type
   `lr13x renamed.pdf` as its name; "Save". The list shows
   `lr13x renamed.pdf`.
4. "Upload" above "Submission Files".
5. Under "If you are uploading a revision of an existing file, please
   indicate which file.", choose `lr13x renamed.pdf`.
6. "Upload File", choose `lr13x-revision.pdf`, and wait until the
   window names it under the upload box (a "Cancel" before that sends
   nothing to the server).
7. "Cancel".
8. Reload the page and read "Submission Files"; then the file's "More
   Actions" › "More Information".

A preprint's galley (OPS preprint 1, "The influence of lactation on the
quantity and quality of cashmere production", its galley "PDF" uploaded
by `ccorino`), with no rename:

1. Sign in as `dbarnes`.
2. Open preprint 1, "Publication" › "Galleys".
3. On "PDF", "More Actions" › "Change File".
4. "Upload File", choose `lr13x-revision.pdf`, and wait until the
   window reads "Current file lr13x-revision.pdf".
5. "Cancel".
6. Reload the page.

On 3.5 the galley list shows neither the galley's file name nor its
uploader, and the galley's menu has no "More Information". The
database is the place to read both, and the empty French name the
galley path rests on: `submission_files` row 1 (`file_id`,
`uploader_user_id`) and its `name` rows in `submission_file_settings`
(`en`, and `fr_CA` empty).

**Expected**: "Cancel" closes the window and the file is as it was
before the upload: `lr13x renamed.pdf` (the galley's own file on OPS),
with the author as its uploader, and the cancelled upload removed.

**Observed**: the window stays on step 1 with the upload in place and
no message. The cancel request answers:

```
POST …/api/file/manage-file-api/cancel-file-upload
{"status":false,"content":"","elementId":"0","events":[]}
```

A second "Cancel" closes the window without asking the server again.
After the reload "Submission Files" lists `lr13x-revision.pdf`
uploaded by `dbarnes`, and "More Information" › "History" reads "A
file revision "lr13x renamed.pdf" was uploaded for submission 4 by
dbarnes." On OPS, `submission_files` row 1 now points at the upload's
file, named `lr13x-revision.pdf`, uploader `dbarnes`.

Control: the same steps without step 3 put the author's file back on
OJS and OMP.

## Cause

On 3.5, `PKPManageFileApiHandler::cancelFileUpload()`
(`lib/pkp/controllers/api/file/PKPManageFileApiHandler.php`) does not
restore the values the page posts as `originalFile` (file id, name,
uploader). It uses them to look up a history entry with
`findMatchedLogEntry()`, and restores the file id, the name and the
uploader from that entry (lines 145 to 151). The lookup reads the
submission file's own entries and wants one that holds the posted
uploader's username, the posted name (compared as an array with `==`)
and the posted file id. When none does, the cancel answers
`{"status":false}` with no message, and nothing is restored or
deleted.

`submissionFile\Repository::edit()` writes each entry through
`getSubmissionFileLogData()` from the file as it was before the save
(its file id and its name), under the username of the person saving.
So the current name is held only by entries of whoever saved the file
after the name changed:

- after an editor's rename, the rename's entry holds the old name, and
  the editor's revision upload holds the new name with the original
  file id, both under the editor; no entry pairs the author with the
  current name (a rename by the author leaves the same gap, by the
  code);
- the OPS galley's stored name is `{"en": "…", "fr_CA": ""}`, last
  saved by its author, but each of the author's entries holds only the
  English name, from before that save.

The control works because without a rename the stored name on OJS and
OMP holds only English: the page posts no `fr_CA`, and the author's
upload entry matches. The "Edit" form saves a name for every form
language, empty ones included, so after the rename the page posts
`fr_CA=` too, and only the editor's own entries carry that name.

The page script, `FileUploadWizardHandler.js`, shows a refused cancel's
`content`, which is empty here, and forgets the upload before the
answer comes, so the window stays open and the second "Cancel" closes
it without a request.

Where else:

- every upload wizard that revises a file: the file lists of every
  stage and a galley's "Change File" (code; "Submission Files" and the
  OPS galley walked);
- 3.4: the same handler and logging (code); 3.3: the same username
  condition, the name checked by `in_array()` against the localized
  name, so empty languages do not matter there (code);
- `main`: `cancelFileUpload()` restores what `FileUploadWizardHandler::uploadFile()`
  stored in the session before the upload, with no history lookup
  (walked);
- stored data: each refused cancel leaves the cancelled upload as the
  file and among its revisions, with nothing that tells it from a
  revision that was meant.

## Proposed fix

A proposal for 3.5 and 3.4: look up the name and the uploader in the
history separately. The name may come from any entry for the original
file id, empty languages ignored; the uploader must be the user of the
first entry for that file id, the one written when that file was
uploaded. The restore then writes that user as uploader, not the user
of the entry that held the name.
[`fix.diff`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/revision-upload-cancel-keeps-new-file/fix.diff):

```diff
-                    'uploaderUserId' => Repo::user()->getByUsername($matchedLogEntry->getData('username'))->getId(),
+                    'uploaderUserId' => $originalUserId,
…
+        $withoutEmpty = fn ($name) => array_filter((array) $name, fn ($value) => $value !== null && $value !== '');
+        $originalFileName = $withoutEmpty($originalFileName);
+
+        $firstEntry = null;
         $match = null;
         foreach ($logEntries as $logEntry) {
-            …
-            if (
-                $loggedUsername === $originalUsername &&
-                $loggedFileName == $originalFileName &&
-                $loggedFileId === $originalFileId
-            ) {
+            if ($logEntry->getData('fileId') !== $originalFileId) {
+                continue;
+            }
+            if (!$firstEntry || $logEntry->getId() < $firstEntry->getId()) {
+                $firstEntry = $logEntry;
+            }
+            $loggedFileName = $withoutEmpty($logEntry->getData('filename'));
+            if (!$match && $loggedFileName && $loggedFileName == $originalFileName) {
                 $match = $logEntry;
-                break;
             }
         }
+        if (!$match || $firstEntry->getData('username') !== $originalUsername) {
+            return null;
+        }
         return $match;
```

`pkp/pkp-lib#8941` added the lookup so that the cancel writes back only
what this file's history recorded, never whatever the page posts. The
fix keeps that: the file id and the name still come from an entry of
this file, and the uploader must be the person whose upload brought
that file id in. Only the demand that one entry hold all three is
dropped, since an entry names whoever acted, not the uploader. The fix
leans on `edit()` recording the file id from before the save: the
editor's revision entry carries the original file id with the current
name.

Tried on 3.5 in OJS, OMP and OPS: with the diff in, the Steps end as
Expected (file id, name and uploader back, the cancelled upload
removed), and a revision cancelled without a rename, on OJS and OMP
file lists and an OJS galley, is restored as before.

`pkp/pkp-lib#13288` does not carry to 3.5 as it stands: its removal of
the cancelled upload's history entries finds them by the upload's file
id, which 3.5's entries, written from the file before each save, do
not hold. `pkp/pkp-lib#13411`, the open follow-up on `main`, ties the
session record to the file it replaced, for two faults `#13288`
brought: a second pick on step 1, and one file revised in two windows.

**Alternatives**:

- Backport `main`'s session record (`#13288` with `#13411`, without
  its history cleanup). It needs no history, so it also covers a file
  imported with none, but it touches the upload wizard, the handler and
  the page script, and its first version brought the two faults above.
- Restore the posted values without any lookup: it drops what
  `pkp/pkp-lib#8941` checks.

**What goes with it**:

- 3.4: the same change; its handler is the same.
- 3.3: drop the username condition the same way in its own
  `findMatchedLogEntry()`, and change the restore's uploader line,
  `PKPManageFileApiHandler.inc.php` line 230,
  `$userDao->getByUsername($matchedLogEntryParams['username'])`, which
  would otherwise write the editor as uploader; its name check already
  ignores empty languages.
- A file imported with no history entry for its uploader stays refused,
  as it is today.
- No data repair is possible (Cause, stored data).
- A test: an e2e scenario on 3.5 (an editor renames an author's file,
  uploads a revision, presses "Cancel"). `findMatchedLogEntry()` is a
  protected handler method, so a unit test would first need it moved
  somewhere testable.

Small: one method and one line in one pkp-lib file, tried, plus the
scenario.

## Evidence

- Kept script:
  [`shared/playwright/checks/issues/revision-upload-cancel-keeps-new-file/walk.js`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/revision-upload-cancel-keeps-new-file/walk.js)
  (helpers in `lib.js` beside it). It takes the Steps as `dbarnes`:
  the rename path on OJS submission 4 and OMP submission 3, the galley
  path on OPS preprint 1, and records the file as stored before and
  after (file id, name, uploader, revisions), the history, the wizard's
  requests and answers, and the server log. `MODE=nb` is the control
  run: no rename, OJS and OMP file lists and OJS submission 1's galley
  "PDF Version 2". Run:
  `PROBE_FEATURE=<f> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/revision-upload-cancel-keeps-new-file/walk.js`
  after a reset to the dataset (`PKP_E2E_LINE=stable-3_5_0` in front
  for 3.5, `MODE=nb` for the control run).
- Walked 2026-12-09 on PostgreSQL, PHP 8.3.36, the datasets of
  pkp/datasets `4442b7e2` (2026-12-08): `main` OJS `a57f39a5c9`, OMP
  `7f411086e`, OPS `309f8eef78`, each with pkp-lib `ec9b4fe8c2`: all
  three cancels answered `status:true` and the files came back.
  `stable-3_5_0` OJS `de74352074`, OMP `f9910f58e`, OPS `d32fe2c0b1`,
  each with pkp-lib `ce61febf00`: all three answered `status:false`;
  OJS file 18 ended on file id 28, OMP file 16 on 77, OPS galley file 1
  on 20, each named `lr13x-revision.pdf` with `dbarnes` as uploader.
  No request failed and no page script error on either version. On
  `main` the file menu's entry is "Update File Details". MySQL not
  checked (the fault is in PHP comparisons, not a query).
- The 3.5 history of OJS file 18 (submission-file entries): the
  author's upload and edits (file id 10, `{en: original name}`,
  `cmontgomerie`); the rename's entry (the original name, `dbarnes`);
  the revision upload's entry (`{en: "lr13x renamed.pdf", fr_CA: ""}`,
  file id 10, `dbarnes`). The page posted `originalFile[name][fr_CA]=`
  after the rename and for the galleys, and only `en` in the file-list
  controls. Every OPS galley file in the 3.5 data (20, 18 of them on
  posted preprints) stores an empty `fr_CA` name and has no history
  entry holding one. The OJS galley of the control stores one too, but
  an entry of its uploader holds it, so it was restored.
- Fix trial on 3.5 only (`main` does not show the fault): the diff
  applied to the three apps, the Steps and the control run with it in,
  the control run again with it out.
- Code reads: 3.5 lib/pkp `ce61febf00`: `cancelFileUpload()` and its
  restore (lines 145 to 151), `findMatchedLogEntry()` (lines 278 to 309
  blame to `13653090ce`, in every tag from `3_4_0-0`; the restore block
  to `c76f5d47bf`, `pkp/pkp-lib#10811`, which kept the condition),
  `submissionFile\Repository::edit()` and `getSubmissionFileLogData()`,
  `FileUploadWizardHandler::uploadFile()` and `_getUploadedFileInfo()`,
  `FileUploadWizardHandler.js` `wizardCancelRequested()` and
  `handleFileUploaded()`, `Handler.js` `handleJson()`, and ui-library's
  `useGalleyManagerConfig.js` (editors' "Change File" with no status
  condition). 3.4 (`origin/stable-3_4_0` lib/pkp `c0bff44f51`; apps OJS
  `792fe5d38b`, OPS `145015da42`, OMP `a8de4e90f`): the same condition,
  restore and logging; OPS's galley rows offer the same upload wizard
  (`PreprintGalleyGridRow`). 3.3 (`origin/stable-3_3_0` lib/pkp
  `1b0700cb7f`; apps OJS `8c435cf489`, OPS `38428a2f62`, OMP
  `d63a38982`): `findMatchedLogEntry()` from `f8eee017de` with the same
  username condition and `in_array()` for the name; the restore's
  uploader from the entry (line 230); `PKPSubmissionFileService::edit()`
  logs the file from before the save under the person saving. `main`
  lib/pkp `ec9b4fe8c2`: `cancelFileUpload()` reads the session record
  `FileUploadWizardHandler::uploadFile()` writes, and
  `deleteRevisionLogEntries()` finds entries by file id (both from
  `pkp/pkp-lib#13288`, `main` only).
- Upstream, searched 2026-12-09 in pkp/pkp-lib, pkp/ojs, pkp/omp,
  pkp/ops and pkp/ui-library: no other issue about this fault.
  `pkp/pkp-lib#12347` (closed, `main` only) made `edit()` record the
  file after the save rather than before; `pkp/pkp-lib#13825` and its
  pull requests are another fault of the same method (a cancelled first
  upload failing on the server). No 3.5 or 3.4 pull request names
  `pkp/pkp-lib#13286`.
- Unverified: a posted preprint's galley (the code says it is reached;
  not walked); whether a 3.5 screen offers the original's download
  after the failed cancel; a rename by the author followed by another
  person's cancel (code); how often a real two-language server's files
  carry an empty second-language name (the 3.5 "Edit" form saved one in
  the walk); 3.4 and 3.3 rest on the code.
