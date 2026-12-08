# One file revised in two windows: one "Cancel" does nothing, and a cancelled upload stays as the file

- **Severity** medium
- **Effort** medium
- **Kind** regression
- **Affects**
  - main: OJS, OMP, OPS (OPS through a galley's "Change File")
  - 3.5: OPS (another cause); OJS, OMP (another cause, window A cancelled first only: the file comes back, window B's "Cancel" is refused)
  - 3.4: OJS, OMP, OPS (code; as 3.5's OJS)
  - 3.3: OJS, OMP, OPS (code; as 3.5's OJS)
- **Introduced** `pkp/pkp-lib#13288` for `pkp/pkp-lib#13286` · [11c86d536f](https://github.com/pkp/pkp-lib/commit/11c86d536fa291cbadbaa9094c4cb770f5046bdf) · 2026-09-08 · Touhidur Rahman (touhidurabir); merged 2026-09-27 as [f38c4a4a10](https://github.com/pkp/pkp-lib/commit/f38c4a4a10c13a0764a7fd93f0bce1b51d947660)
- **Upstream** fix in PR `pkp/pkp-lib#13411`, not yet in main, covering the case where window B is cancelled first; `pkp/pkp-lib#13286` (open) is the change's own issue
- **Tracked in** spec U36 [A24](https://github.com/pkp/e2e/blob/main/docs/specs/U36-submission-files.md#a24); ci-triage row
- **Checked** 2026-12-08, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

Update 2026-12-08: re-verified end to end. The Steps now start from
PKP's default test dataset; window A cancelled first turned out to fail
on 3.5 too, in another way; and the Proposed fix is now
`pkp/pkp-lib#13411` with one addition, tried on `main`.

## Summary

The same person opens the upload wizard on the same file in two browser
windows. Window A uploads a revision; window B then uploads another
revision of the same file. They expect each "Cancel" to close its
window and, once both are cancelled, the file to be as it was before
either opened.

Instead, window A's "Cancel" does nothing and shows no message, and
window A stays open, in whichever order the two are cancelled. Either
way the file ends up as window A's cancelled upload, under that
person's name, and nothing says so. On a published galley that is the
file readers download.

When window B is cancelled first, this worked until the September 2026
change that moved what "Cancel" restores from the browser to the
server.

## Impact

- **Lost**: the file's current version becomes an upload its uploader
  cancelled, under their name. The original is not deleted; it stays in
  the file's "History".
- **Who**: an editor, section editor or assistant (or an author on their
  own revisions) with two windows on one submission, who revises the
  same file in both and cancels both: on any file list's "Upload" or a
  galley's "Change File". Reviewers then get the cancelled upload from a
  revised review file, and readers from a revised published galley
  (read in the code). The window that stays open is the only hint; the
  list shows the wrong name after a reload.
- **Way round**: a second press of "Cancel" closes the window; download
  the original from the file's "More Information" › "History" and
  upload it again as a revision.

Medium: it needs one file revised in two windows at once, which is
unusual, but the wrong file then becomes current silently and can reach
reviewers or readers.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for `main`, OJS (or OMP).
- Two PDF files on your computer, `u36ir1208e-a.pdf` and
  `u36ir1208e-b.pdf` (any PDFs).

Revising a file in "Submission Files":

1. Window A: sign in as `dbarnes` and open submission 4, "Computer
   Skill Requirements for New and Existing Teachers: Implications for
   Policy and Practice" (OMP: submission 3, "The Political Economy of
   Workplace Injury in Canada"). "Submission Files" lists "Computer
   Skill Requirements for New and Existing Teachers: Implications for
   Policy and Practice.pdf", uploaded by `cmontgomerie` (OMP:
   `chapter1.pdf`, by `bbarnetson`).
2. Window A: press "Upload" above "Submission Files". Under "If you are
   uploading a revision of an existing file, please indicate which
   file.", choose that file; press "Upload File" and choose
   `u36ir1208e-a.pdf`. Wait until the box names it, and leave the
   window on "1. Upload File".
3. Window B (a second tab of the same browser, so the same sign-in):
   open the same submission. "Submission Files" now lists
   `u36ir1208e-a.pdf`.
4. Window B: press "Upload", choose `u36ir1208e-a.pdf` as the file being
   revised, press "Upload File" and choose `u36ir1208e-b.pdf`. Wait
   until the box names it.
5. Window B: press "Cancel".
6. Window A: press "Cancel", with the browser's network panel open.
7. Reload, and read "Submission Files", the file's "More Information"
   (row menu) › "History", and "Activity Log".

A galley's "Change File" (OJS and OPS): in window A open submission 1,
"The Signalling Theory Dividends…", on its latest version, "Galleys"
(OPS: preprint 1, "The influence of lactation on the quantity and
quality of cashmere production", "Galleys"); on the galley "PDF Version
2" (OPS: "PDF") press "More Actions" › "Change File" and upload
`u36ir1208e-a.pdf`. Only then, in window B, open the same galley's
"Change File" and upload `u36ir1208e-b.pdf`. Then steps 5 to 7, reading
the galley's "More Actions" › "More Information" › "History" (3.5: the
galley's menu has no "More Information"; read the workflow's "Activity
Log", which lists the same revision lines).

**Expected** (as before the change): each window closes, and the list
shows the file under its original name, uploaded by `cmontgomerie`
(OMP: `chapter1.pdf`, by `bbarnetson`); the galley serves its original
file again.

**Observed**: window B closes. In the network panel, window A's
`cancel-file-upload` request answers

```
{"status":false,"content":"","elementId":"0","events":[]}
```

Nothing is shown and window A stays open; a second press closes it
without a request. After the reload "Submission Files" shows
`u36ir1208e-a.pdf`, uploaded by `dbarnes`. The file's "History" (titled
"Information Center: u36ir1208e-a.pdf") and the Activity Log both keep,
under Daniel Barnes:

```
A file revision "u36ir1208e-a.pdf" was uploaded for submission 4 by dbarnes.
```

with a "Download" that serves `u36ir1208e-a.pdf` (OMP: the same line
for submission 3). The galleys end the same way: OJS's "PDF Version 2"
and OPS's "PDF" keep `u36ir1208e-a.pdf` and its line.

Cancelled the other way round (window A at step 5, window B at step 6),
on `main`: window A's "Cancel" answers the same and stays open; window
B's closes, and the file again reads `u36ir1208e-a.pdf`. On 3.5 this
order fails differently: window A's "Cancel" restores the original,
then window B's is refused and stays open, and `u36ir1208e-b.pdf` stays
in the file's revisions.

## Cause

`FileUploadWizardHandler::uploadFile()`
(`lib/pkp/controllers/wizard/fileUpload/FileUploadWizardHandler.php`,
lines 447 to 456), on an upload that revises a file, records in the
session the state of the file it replaces (file id, name, uploader).
There is one record per submission file,
`getOriginalFileSessionKey($uploadedFile->getId())`, the submission
file's id. Window B's upload overwrites window A's record with A's
upload (`u36ir1208e-a.pdf`, `dbarnes`) as "the original".

`PKPManageFileApiHandler::cancelFileUpload()`
(`lib/pkp/controllers/api/file/PKPManageFileApiHandler.php`) then:

- when window B is cancelled first, its cancel restores
  `u36ir1208e-a.pdf` from that record and removes it
  (`$request->getSession()->remove(…)`, line 122); window A's cancel
  then finds no record and returns `JSONMessage(false)` (line 131);
- when window A is cancelled first, its cancel is refused (lines 109 to
  113) because A's upload is no longer the file's newest revision, and
  B's cancel later restores A's upload from the record.

The code before the change restored the state each wizard posted
(`originalFile`), which the page script keeps from its own first
upload, so the two windows shared nothing. The page script
(`js/controllers/wizard/fileUpload/FileUploadWizardHandler.js`) shows a
refused cancel's `content` through `handleJson()`, and it is empty
here. `wizardCancelRequested()` forgets the upload before the answer
comes, so the second press closes the window without a request.

On 3.5, 3.4 and 3.3 the posted state is still what is restored, and
two other faults show:

- window A cancelled first restores the original and deletes A's
  upload, so B's posted original (A's upload) is no longer among the
  revisions, and the `in_array($originalFile['fileId'], $revisionIds)`
  check refuses B's cancel;
- on the 3.5 OPS galley, `findMatchedLogEntry()` compares the posted
  name with the original upload's log entry by array `==`, and the
  posted name carries an empty French name (`fr_CA: ""`) the log entry
  lacks, so every cancel that should restore that galley's original is
  refused. This is `pkp/pkp-lib#13286`'s own fault; the comparison is
  in every release since 3.4.0 (`13653090ce`, `pkp/pkp-lib#8933`).

Reach on `main`:

- every file list that offers "Upload" with a revision: "Submission
  Files" in OJS and OMP (walked), the review, copyediting and production
  lists by the code (the same wizard and handlers); every screen that
  offers the file serves its current revision;
- two people revising one file at once are not hit when the later
  upload is cancelled first: each session has its own record (read in
  the code, not walked);
- the same single record is what fails when a second file is chosen in
  one wizard before "Cancel", a separate issue report
  (https://github.com/pkp/e2e/blob/main/docs/issues/2026-09-27-pkp-lib-13288.md).

## Proposed fix

A proposal: merge `pkp/pkp-lib#13411`, which the change's author opened
on 2026-09-29, with one addition
([fix-two-windows.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/sync/pkp-lib-13288/fix-two-windows.diff),
the pull request's three files on today's `main` plus the addition).

The pull request keeps the change's idea, a state the server recorded,
and makes it one record per upload:

- `uploadFile()` keys the record by the file it replaced as well
  (`getOriginalFileSessionKey($submissionFileId, $originalFileId)`), so
  window B's upload adds a record instead of overwriting A's;
- the page script posts the file ids its own wizard uploaded
  (`uploadedFileIds`, in place of `originalFile`);
- `finishFileSubmission()`, which serves the wizard's last step, marks
  the record of the file the upload replaced `confirmed`; that flag, in
  the session, is the only place a completed upload is recorded;
- `cancelFileUpload()` starts at the cancelled upload and steps down the
  revisions, one at a time, while the revision it is leaving was posted
  in `uploadedFileIds` and the one below has a record; a `confirmed`
  record stops it, except the one the cancelled upload made, so a
  cancel on the last step still works. It restores the lowest revision
  it reaches and deletes the files and log lines of every revision it
  stepped over. Window B's cancel stops at A's upload, and A's cancel
  then finds its own record;
- a refused cancel answers "An unexpected error has occurred. Please
  reload the page and try again." instead of an empty message.

That fixes the case where window B is cancelled first. When window A is
cancelled first, the pull request alone still refuses A's cancel (now
with that message) and B's cancel still leaves A's upload as the file;
tried on OJS, it does. The addition, `cancelSupersededUpload()` in
`PKPManageFileApiHandler`, handles that case: when the cancelled upload
has a newer revision on top, and the record that newer upload made of
it is in the same session and not `confirmed`, it forgets that record
and deletes the cancelled upload with its log lines. The revision row
goes with the file, so B's upload now sits on the original, and B's
cancel restores it from A's record. A newer revision from another
person, or a completed one, is still refused.

Tried on `main` in OJS, OMP and OPS: with it in, both orders end with
the original file and its uploader, both windows close, and neither
upload is left among the revisions or in "History". The case that must
not change, window A completing its revision while window B's wizard is
open, then B revising it again and cancelling, keeps A's completed
revision with the fix in as without it.

Two questions for the review, read in the code and not walked:

- A page script loaded before the update posts no `uploadedFileIds`.
  The walk then runs unbounded and stops only at a missing or
  `confirmed` record: window B's cancel would restore the original and
  delete A's upload too, and A's cancel would then be refused with the
  message. The file ends right; only the message is wrong.
- Pages share one session, and the database session store writes the
  whole session back at the end of each request without a lock. Two
  cancels in flight together can each undo the other's `forget`; a
  record left that way names a file no longer among the revisions and
  is never matched again. The second cancel can also read the revisions
  before the first has changed them and be refused.

**Alternatives**:

- Restore the posted `originalFile` again when a record for it exists:
  a smaller change, but window A cancelled first then fails as on 3.5.

**What goes with it**: an end-to-end test that revises one file in two
windows and cancels both, in either order, expecting the original back.
Nothing to repair in stored data: a file left on a cancelled upload
cannot be told from a chosen one. No backport for this fault, which only
`main` has. The 3.5 faults above are older and not fixed by this: the
OPS galley's needs `pkp/pkp-lib#13286`'s own fix on `stable-3_5_0`; the
other-order one leaves the file right and only window B's "Cancel"
refused, a separate low fault.

Medium: the pull request exists, but the addition is a new code path
that deletes a revision from under another, needing its own review and
test, and the cancel request changes what it posts, with a JavaScript
build.

## Evidence

- **Kept script**:
  [`two-windows.js`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/sync/pkp-lib-13288/two-windows.js)
  (helpers in `two-windows-lib.js` beside it), two tabs of one browser
  signed in as `dbarnes` on an install of the default dataset:
  `PROBE_FEATURE=<feature> PROBE_AGENT=<agent> node bin/probe.js all shared/playwright/checks/sync/pkp-lib-13288/two-windows.js`;
  `MODE=rev` cancels window A first, `MODE=nb` runs the unchanged case
  alone. It records per path the file as stored before and after, each
  cancel's answer and whether its window closed, "History", the Activity
  Log and the wizard's requests; `<path>-verdict.back` is true when the
  file is as expected.
- **Walked** 2026-12-08 on PostgreSQL, PHP 8.3, datasets pkp/datasets
  `e4e9f49d`: `main` OJS `baf7bfcec1`, OMP `8ce492d9b`, OPS
  `8302ec2302` (lib/pkp `33a47e07db`); `stable-3_5_0` OJS
  `2a8ff45160`, OMP `a8787f4f6`, OPS `92278a87ad` (lib/pkp
  `c9944f479a`). The galley walks used unpublished versions (OJS
  submission 1's 1.1, OPS preprint 1); the published-galley reach is
  read in the code.
  - `main`, the Steps: OJS submission file 18 went from fileId 10
    (`cmontgomerie`) to 28 `u36ir1208e-a.pdf` (`dbarnes`); OJS galley
    file 13 from fileId 7 to 30; OMP submission file 16 from fileId 9
    (`bbarnetson`) to 77; OPS galley file 1 from fileId 1 (`ccorino`) to
    20. No request failed, no page script error, nothing in the server
    log.
  - `main`, window A first: OMP (file 16 left on fileId 77) and OPS
    (galley file 1 left on fileId 20); OJS not walked in this order
    unpatched.
  - 3.5, the Steps: OJS (both paths) and OMP restored the original. OPS
    galley: A refused, the galley left on `u36ir1208e-a.pdf`.
  - 3.5, window A first: OJS (both paths) and OMP: the original back,
    B refused, B's upload left among the revisions (OJS file 18's
    revisions `10,29`). OPS: A refused, the galley on `u36ir1208e-a.pdf`.
  - MySQL not checked (the fault is in the session record and the
    restore, not a query).
- **Fix trial** on `main`, OJS, OMP and OPS: with the diff in, every
  cancel answered `status:true` and closed its window, the cancel
  requests posted `uploadedFileIds[]`, and OJS files 18 and 13, OMP
  file 16 and OPS file 1 ended on their original file ids with no other
  revision and no log line for either upload, in both orders; the
  unchanged case kept `u36ir1208e-a.pdf` with the diff in and out. The
  pull request alone
  ([`fix.diff`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/sync/pkp-lib-13288/fix.diff),
  OJS, window A first): A answered `status:false` with the message as
  an alert, and files 18 and 13 ended on `u36ir1208e-a.pdf`.
- **Code reads**: `main` lib/pkp `33a47e07db`: `uploadFile()` lines 447
  to 456 and the conditions of `cancelFileUpload()` (lines 109 to 112,
  116 to 124, 126 to 130) blame to `11c86d536f`; lines 113 to 115, 125
  and 131 are older `return new JSONMessage(false)` and blank lines
  (`13653090ce`, 2023; `c76f5d47bf`, 2025) the change kept. The
  handler's later commits, `17a1f01fed` (2026-09-21, in the same pull
  request) and `14be02ceee` (`pkp/pkp-lib#13967`, 2026-12-03), leave
  them as they were. The session store is Laravel's database driver
  (`PKPContainer`, `'session' => ['driver' => 'database', …]`). 3.5
  lib/pkp `c9944f479a`, 3.4 (`origin/stable-3_4_0` lib/pkp
  `c0bff44f51`, app `upstream/stable-3_4_0` `792fe5d38b`) and 3.3
  (`origin/stable-3_3_0` `1b0700cb7f`, app `51f4b53f37`): no session
  record and no `pkp/pkp-lib#13286` commit; `cancelFileUpload()`
  restores the posted `originalFile` after the `in_array` check and
  `findMatchedLogEntry()`: on 3.5 and 3.4 from `13653090ce`
  (`pkp/pkp-lib#8933`, in every tag from `3_4_0-0`, the name compared by
  array `==`), on 3.3 from `f8eee017de` (`pkp/pkp-lib#10660`, compared
  by `in_array`, so the OPS galley fault is not read there).
- **Upstream**: `pkp/pkp-lib#13411` is open at head `fbca201f8e`;
  `pkp/pkp-lib#13825` is another fault (a cancelled first upload failing
  on the server). Searched 2026-12-08.
