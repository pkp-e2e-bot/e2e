# A discussion or task message refuses attachments over 2 MB, whatever upload size the server allows

- **Severity** medium
- **Effort** small
- **Kind** regression
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: none
  - 3.4: none (code)
  - 3.3: none (code)
- **Introduced** `pkp/ui-library#749` for `pkp/pkp-lib#11825` · [5dac6df4](https://github.com/pkp/ui-library/commit/5dac6df4f92c7e1adfc3b17267d718a4e62bd170) · 2025-12-17 · Blesilda Biazon (blesildaramirez)
- **Upstream** `pkp/pkp-lib#13945` (open), this report's origin; fix in PR `pkp/ui-library#1073`, not yet in main
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `pkp/pkp-lib#13945`
- **Checked** 2026-12-07, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

Anyone writing a discussion or task message who attaches a file
through "Attach Files" › "Upload File" has any file over 2 MB refused
at once: "File is too big (3MiB). Max filesize: 2MiB." The file never
reaches the server, even when the server takes far larger uploads and
the stage's own file lists accept the same file.

The message can still be sent without the file. A journal's or press's
editorial staff can attach it another way; authors cannot.

The fault is in the development branch only: no released version has
it, because 3.5 and older attach discussion files through the old
upload window, which follows the server's limit. Once released, it
hits every install whose PHP upload limit has been raised above 2 MB,
PHP's own default.

## Impact

- **Lost**: the attachment; the refusal is shown.
- **Who**: every participant of a new discussion, a task or a reply
  whose file is over 2 MB.
- **Way round**: upload the file to a stage's file list (such as
  "Production Ready Files"), then attach it from "Attach Files" ›
  "Attach Workflow Files". That source is offered to journal and press
  managers and site administrators, and to section editors and
  assistants assigned to the submission. Authors and reviewers do not
  get it. A preprint server lists no files on its workflow, so this way
  round is not open there.

Medium: the discussion itself still works and the refusal is shown;
what fails is one kind of input, a file over 2 MB. Authors, and
editors on a preprint server, have no way round, but the core task
(talking to the others on the submission) does not fail for them, so
the scale's "high" (a core task failing with no way round) does not
apply.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for `main` (OJS, OMP or OPS), loaded
  from pkp/datasets on 2026-12-07.
- The web server's PHP takes uploads above 2 MB: `upload_max_filesize = 5M`
  in its `php.ini` (`post_max_size` left at PHP's default `8M`), and the
  server restarted.
- A file of 3 MiB on the desktop, `lt1207a-3mib.pdf` (any file between
  2 and 5 MiB will do).

Steps:

1. Sign in as `dbarnes`.
2. Open the submission's Production stage: OJS 5 "Genetic
   transformation of forest trees", OMP 4 "How Canadians Communicate:
   Contexts of Canadian Popular Culture", OPS 1 "The influence of
   lactation on the quantity and quality of cashmere production"
   (`/index.php/publicknowledge/dashboard/editorial?workflowSubmissionId=<id>&workflowMenuKey=workflow_5`).
3. Under "Production Tasks & Discussions", press "Add".
4. In the message box under "Discussion", press "Attach Files" in its
   toolbar.
5. In the "Attach Files" window, press the button "Upload File"; in the
   window that opens, press "Or upload a file" and choose
   `lt1207a-3mib.pdf`.

**Expected**: the file uploads, since the server takes files up to
5 MB, and is listed with "Remove"; "Attach Files" puts it under the
message.

**Observed**: the file is refused at once, with no upload request
sent:

```
lt1207a-3mib.pdf
File is too big (3MiB). Max filesize: 2MiB.
```

Control, the way round (OJS and OMP; a preprint server has no
"Production Ready Files" list):

6. Close the windows. Under "Production Ready Files", press "Upload",
   choose `lt1207a-3mib.pdf` and go through "Continue", "Continue",
   "Complete": the file is listed.
7. Repeat steps 3 and 4, then "Attach Workflow Files"; tick
   `lt1207a-3mib.pdf` under "Production" and press "Attach Selected":
   the file is listed under the message.

On 3.5 the same file attaches: under "Production Discussions", press
"Add discussion", then "Upload File" above "Attached Files", and the
upload window takes it.

## Cause

ui-library's `src/components/FileUploader/dropzoneDefaults.js` holds the
default Dropzone options for uploaders built in the browser, and it sets
`maxFilesize: 2` (line 4), a fixed 2 MB. The rule it breaks: an upload
box refuses in the browser only what the server would refuse. Every
uploader whose options come from pkp-lib already follows it, taking
`maxFilesize` from `Application::getIntMaxFileMBs()`:
`classes/components/fileAttachers/Upload.php` (the email window's
"Upload File"), `classes/components/forms/FieldUpload.php` and
`pages/submission/PKPSubmissionHandler.php` (the submission wizard).
The legacy upload wizard reads the same server value as
`$.pkp.cons.UPLOAD_MAX_FILESIZE` (`js/controllers/UploaderHandler.js`
line 263).

The discussion and task window builds its uploader in the browser:
`src/managers/DiscussionManager/useDiscussionMessages.js` passes
`createDropzoneOptions({url: temporaryFilesApiUrl})` (lines 33–35) with
no `maxFilesize`, so the fixed 2 MB applies, and Dropzone refuses a
larger file before sending it. Both lines came with the change that
gave the new discussion window its "Upload File" and "Workflow Files"
sources.

Reach:

- New discussions, new tasks and replies all build their message box
  from `useDiscussionMessages.js`, so all three refuse the same way
  (the new-discussion window walked on the three apps; tasks and
  replies read in the code).
- `createDropzoneOptions()` has no other caller (read in the code).
- On an install whose limit is below 2 MB the same fixed value lets a
  file through that the server then refuses (read in the code, not
  walked).
- The refusal's wording is Dropzone's own English, because the defaults'
  `dropzoneDict*` keys are not Dropzone's option names; that is a
  separate fault with
  [its own report](https://github.com/pkp/e2e/blob/main/docs/issues/U10-A12-upload-boxes-drop-text-english.md).

## Proposed fix

Proposed: take the open pull request `pkp/ui-library#1073`. It removes
the fixed `maxFilesize: 2` from `dropzoneDefaults.js`, and
`createDropzoneOptions()` derives the default from
`pkp.const.UPLOAD_MAX_FILESIZE`, the server's `upload_max_filesize` as
every back-office page receives it
(`PKPTemplateManager::setupBackendPage()`), falling back to 2 MB where
the value is missing, as on a reader-facing page
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/discussion-attachments-2mib/fix.diff)).
Setting the default in the shared defaults, rather than in the one
caller, covers any later uploader built from them.

Tried on the three apps with the server at 5 MB, the change shows the
Expected: the 3 MiB file uploads and is listed under the message. It
does not loosen the limit beyond the server's: a 6 MiB file is still
refused in the browser, now with "Max filesize: 5MiB.", and a 1 MiB
file uploads with and without the change.

Below 1 MB the change still lets through files the server refuses. Its
conversion rounds down to whole megabytes and never goes under 1, so a
server at `512K` gets a browser limit of 1 MB, and a file between
512 KB and 1 MB passes the browser and is refused by the server.
pkp-lib's `getIntMaxFileMBs()` gives 0 for the same setting. Dropping
the rounding and the floor of 1 (Dropzone takes a fractional
`maxFilesize`) would make the browser's limit exact; that variant was
not tried. Neither side reads `post_max_size`, which the
[report on files at the exact limit](https://github.com/pkp/e2e/blob/main/docs/issues/U36-A21-exact-limit-file-passes-size-check-then-refused.md)
takes up.

- **Alternatives**: passing `maxFilesize` in `useDiscussionMessages.js`
  alone fixes this window but leaves the shared default wrong for the
  next caller. Sending the PHP-converted value to the page as a
  constant of its own would keep one conversion instead of two, at the
  cost of a change in two repositories.
- **What goes with it**: a unit test in ui-library for the conversion:
  `"5M"` gives 5, `"1G"` 1024, a bare byte count `"2097152"` 2, an
  empty value 2, and `"512K"` 1 as the pull request stands (0.5 with
  the rounding dropped). No stored data, API or plugin hook changes;
  nothing to backport.

Small: one file in ui-library and a unit test.

## Evidence

- Kept script:
  [shared/playwright/checks/issues/discussion-attachments-2mib/walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/discussion-attachments-2mib/walk.js)
  with its `lib.js`; its header gives the commands (main, 3.5, the
  `neighbour` mode). It runs on an install loaded from PKP's default
  dataset (pkp/datasets e4e9f49d, 2026-12-07) whose PHP server was
  started with an extra ini directory holding `upload_max_filesize = 5M`
  and `post_max_size = 8M` (`PHP_INI_SCAN_DIR=:<dir>`); each walk's
  output notes the page's `pkp.const.UPLOAD_MAX_FILESIZE`, which read
  `5M` every time. PHP 8.3, PostgreSQL.
- main (ojs baf7bfcec1, omp 8ce492d9b, ops 8302ec2302; lib/pkp
  33a47e07db; ui-library 45fea10b): steps 1–5 walked on the three apps,
  each refusing the 3 MiB file with the line above and sending no
  `temporaryFiles` request; no server error, no page error. Steps 6–7
  (the way round) walked on OJS and OMP. On OPS, `dbarnes` (a manager,
  not assigned to preprint 1) was offered "Workflow Files"; a preprint
  server has no stage file list an editor uploads to, so the way round
  was not walked there.
- 3.5 (ojs 2a8ff45160, omp a8787f4f6, ops 92278a87ad; lib/pkp
  c9944f479a; ui-library da8eeb50): walked on the three apps, "Add
  discussion" › "Attached Files" › "Upload File" ("Upload a Discussion
  File"), the 3 MiB file uploaded and listed. Code: 3.5's
  `src/managers/DiscussionManager/` holds only `DiscussionManager.vue`,
  and there is no `dropzoneDefaults.js`; the wizard's plupload takes
  `$.pkp.cons.UPLOAD_MAX_FILESIZE` (`js/controllers/UploaderHandler.js`
  line 263).
- 3.4 and 3.3, code only (ojs `upstream/stable-3_4_0` 792fe5d38b,
  `upstream/stable-3_3_0` 51f4b53f37; lib/pkp `origin/stable-3_4_0`
  c0bff44f51, `origin/stable-3_3_0` 1b0700cb7f; ui-library ab1cff85,
  b5df2e8c): no `DiscussionManager` and no `dropzoneDefaults.js` in
  ui-library; the query form's "Attached Files" list
  (`controllers/grid/files/query/`) uploads through the same legacy
  wizard, whose `UploaderHandler.js` sets `max_file_size` from
  `$.pkp.cons.UPLOAD_MAX_FILESIZE` (line 263 on 3.4, 258 on 3.3).
- Introduced: `git blame` on `dropzoneDefaults.js` line 4 and
  `useDiscussionMessages.js` lines 33–35 names 5dac6df4 for both; the
  file was created there and the discussion window had no upload source
  before it (its parent's `useDiscussionMessages.js` opened the "Attach
  Files" window with no attachers). The GitHub API names
  `pkp/ui-library#749` (author blesildaramirez, merged 2025-12-17) for
  it.
- Upstream search 2026-12-07, pkp/pkp-lib, pkp/ojs and pkp/ui-library,
  by symptom words ("discussion attachment file too big", "Files larger
  than 2mb", "upload limit discussion 2MB") and by `maxFilesize`,
  `createDropzoneOptions`, `dropzoneDefaults`, `useDiscussionMessages`:
  only the origin issue and `pkp/ui-library#1073`.
- Fix trial: `pkp/ui-library#1073`'s change (head 60089d01, one file)
  as `fix.diff`, applied with
  `node bin/try-fix.js apply shared/playwright/checks/issues/discussion-attachments-2mib/fix.diff ojs omp ops`
  (ui-library rebuilt), the fleet reset before each walk: the walk
  (`PROBE_RUN=fix`) and the `neighbour` mode (`PROBE_RUN=nb-in`) with
  it, then `neighbour` again after the revert (`PROBE_RUN=nb-out`). No
  server error and no page error in any run.
- The script sets the file on the uploader's file input rather than
  pressing "Or upload a file", which opens the system's file chooser.
- Who gets "Workflow Files": read in the code; authors and reviewers
  not walked. `useDiscussionMessages.js` adds the source only when
  `hasCurrentUserAtLeastOneAssignedRoleInAnyStage()` finds one of
  `EditorialRoles` (site administrator, manager, section editor,
  assistant) in the submission's `currentUserAssignedRoles`, which
  pkp-lib's `classes/submission/maps/Schema.php` fills from the user's
  stage assignments and, for a manager or site administrator, from
  their context role even when unassigned (lines 976–979).
- Seen and not followed: with the refused file listed, the window's
  "Attach Files" button stays enabled (read on the three apps). What it
  attaches when pressed was not tried.
- MySQL not checked; the fault is in the browser and does not depend on
  the database.
