# Posting a discussion message fails after the writer deletes its blank row in another tab: "OK" spins forever

- **Severity** low
- **Effort** small
- **Kind** defect
- **Crash** server
- **Affects**
  - main: none (code; no "Discussions" grid)
  - 3.5: OJS, OMP, OPS
  - 3.4: OJS, OMP, OPS (code)
  - 3.3: OJS, OMP, OPS (code)
- **Introduced** `pkp/pkp-lib#565` for `pkp/pkp-lib#519` · [8ba624dd46](https://github.com/pkp/pkp-lib/commit/8ba624dd46e7aa3e2502f2dd923352c623923aff) · 2015-06-02 · Alec Smecher (asmecher)
- **Upstream** pkp/pkp-lib#13719 (open), this report's origin; fix in PRs pkp/pkp-lib#13722 (`stable-3_5_0`), pkp/pkp-lib#13721 (`stable-3_4_0`) and pkp/pkp-lib#13720 (`stable-3_3_0`), all open, none merged
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13719`
- **Checked** 2026-12-08, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

A participant presses "Add Message" in a submission's discussion and
starts typing. That press already saves a blank message under their
name. The writer's other tabs then show it in the discussion's window
as an empty row with a "Delete" action, which looks like a stray blank
message. When the writer deletes that row in another tab before
pressing "OK", the server fails on "OK". The button stays greyed with
a spinner beside it, no message or error appears, and the message is
not posted.

The typed text stays in the box. Pasted into a fresh "Add Message", it
posts.

No one else can cause this: other participants, editors and managers
are never shown the blank row. A manager who deletes the whole
discussion meanwhile gets a clean refusal instead ("Invalid
discussion.").

## Impact

- **Lost:** the message, unless the writer copies it before closing
  the window.
- **Who:** a participant writing a message in a stage's "Discussions"
  who, in a second tab of their own, deletes the blank row the open
  box left.
- **Way round:** copy the text, close the window, "Add Message" again,
  paste.

Low: only the writer's own delete in a second tab triggers it, and the
text is still on screen when it fails.

## Steps to reproduce

Preconditions:

- PKP's default test dataset, `stable-3_5_0`.
- OJS: submission 2, "The influence of lactation on the quantity and
  quality of cashmere production", Review stage, discussion "Editor
  Recommendation". OMP: submission 6, "The Information Literacy User's
  Guide", Internal Review stage, discussion "Editor Recommendation".
  `dbarnes` takes part in both.
- OPS: the dataset holds no discussion. As `dbarnes`, open submission
  1, "The influence of lactation on the quantity and quality of
  cashmere production", Production stage. In "Discussions" press "Add
  discussion", tick "David Buskins", enter the subject "Production
  check u1208k" and the message "Please check the galley.", then press
  "OK".

Steps:

1. Sign in as `dbarnes` and open the submission listed above. It opens
   on the stage that holds the discussion. In "Discussions", press the
   discussion's subject.
2. In the discussion's window, press "Add Message" and type "Second
   thoughts u1208k". Leave the window open.
3. In a second browser tab, open the same submission and press the
   same discussion's subject. Under "Messages", the window lists an
   empty row "dbarnes" with today's time.
4. In the second tab, open that row's actions (its "Settings" arrow),
   press "Delete", then "OK" in "Are you sure you wish to delete this
   item? This action cannot be undone."
5. Back in the first tab, press "OK" under the message.

**Expected:** "Second thoughts u1208k" is posted to the discussion and
listed under "Messages". If it can no longer be saved, the window
says so and keeps the text.

**Observed:** "OK" stays greyed with a spinner beside it, and no
message or error window appears. The typed text stays in the box.
After a reload the discussion lists no new message. The save request
answers HTTP 500:

```
POST /index.php/publicknowledge/$$$call$$$/grid/queries/query-notes-grid/insert-note?noteId=2&submissionId=2&stageId=3&queryId=1  → 500
PHP Fatal error:  Uncaught Error: Attempt to assign property "userId" on null in lib/pkp/controllers/grid/queries/form/QueryNoteForm.php:141
```

That log line was seen on PHP 8.3. Without steps 3–4, the same "OK"
posts the message.

## Cause

"Add Message" (`QueryNotesGridHandler::addNote()`) builds
`QueryNoteForm` with no note id. The constructor then saves an empty
placeholder note owned by the writer and puts its id in the form.
`QueryNotesGridHandler::loadData()` lists a note with no contents to
its writer only, and `QueryNotesGridRow` gives that row a "Delete"
action like any other reply. That is the row step 4 deletes.

On "OK", `QueryNotesGridHandler::insertNote()` builds the form with
the posted `noteId`. `QueryNoteForm::execute()` loads it with
`Note::find($this->_noteId)` and sets `$note->userId` with no check,
so a placeholder deleted in the meantime ends in a fatal error. The
save-into-placeholder design came with `pkp/pkp-lib#519`'s change.
Before it, `execute()` created the note.

The older branches fail on the same statement:

- 3.4 at `QueryNoteForm.php:143`
- 3.3 at `QueryNoteForm.inc.php:117`

Both use `$noteDao->getById()`, then fail with "Call to a member
function setUserId() on null". On 3.5 and 3.4, `insertNote()` then
passes the result to `insertedNoteNotify(Note $note)`. An `execute()`
that returns null therefore fails again there unless `insertNote()`
checks it, as the pull request does.

Reach:

- Who can remove the placeholder. `loadData()` shows an empty note to
  its writer only. The manager `rvaca`, opening the same discussion in
  a session of their own while the box was open, was not shown the
  row. "Delete" is a row action, so no one but the writer reaches it on
  screen (walked on 3.5, three apps).
- Deleting the whole discussion while the box is open (the manager's
  "Delete" on the discussion's row) is refused before the form runs.
  `QueryRequiredPolicy` denies a missing discussion, and "OK" shows an
  alert, "Invalid discussion.", with the text kept and "OK" enabled.
  No server error (walked on 3.5, three apps).
- `main` has no such path. `pkp/pkp-lib#12242` removed the legacy grid
  (pkp-lib 1b200a5549), and "Tasks & Discussions" adds a message with
  one `POST …/tasks/{taskId}/notes`, which creates the note itself
  (`EditorialTaskController::addNote()`; code).
- The "Attached Files" list inside the same box
  (`controllers/grid/files/query/QueryNoteFilesGridDataProvider.php`,
  `loadData()`) reads the note with `Note::find($this->_noteId)` and
  checks its `assocType`/`assocId` against the discussion. On a
  missing note that check reads a property of null and throws
  "Invalid note ID specified!", so a refresh of the list after the
  delete ends in a server error (code). "Upload File" after the delete
  is refused: the upload wizard's `NoteAccessPolicy` denies a missing
  note (code).
- `deleteNote()` already answers a missing note with a refusal
  (`JSONMessage(false)`), so "Cancel" after the delete does not fail
  (code).

## Proposed fix

The open pull request (pkp/pkp-lib#13722 on 3.5) was tried first. It
returns `null` from `execute()` for a missing note and skips the
notification. With it the 500 is gone, but the message is dropped
without a word. The window closes after "OK", "Messages" does not
list the text, and nothing tells the writer. That fails the Expected
above.

Recommended instead: when the placeholder is gone, `execute()` saves
the text as a new message of the same discussion. It builds the note
the way the constructor builds the placeholder:

```diff
         $note = Note::find($this->_noteId);
+        if (!$note) {
+            // The empty message "Add Message" created was deleted while this form was
+            // open (in another tab, for example): save the text as a new message.
+            $note = new Note();
+            $note->assocType = Application::ASSOC_TYPE_QUERY;
+            $note->assocId = $this->getQuery()->id;
+        }
         $note->userId = $request->getUser()->getId();
```

The whole diff for 3.5 is
[fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/discussion-message-deleted-meanwhile-server-error/fix.diff).
`execute()` then always returns a saved note, so `insertNote()` and
`insertedNoteNotify()` stay as they are, and the participants are
notified as for any reply. The fix belongs in the form, the one place
that turns the posted id into a note.

Tried on 3.5 in OJS, OMP and OPS. With the fix, the Steps end with
"Second thoughts u1208k" listed and no server error. A control reply
with no delete in between also posts and lists the message. That held
on the unchanged code, with this fix, and with the pull request's
change.

**Alternatives:**

- The pull request's early return: no crash, but the message is
  silently dropped (above).
- Refusing with a message ("This message was removed before it was
  saved…"): the text survives, but the writer still has to start over,
  and it needs a new locale key in every language.

**What goes with it:**

- The "Attached Files" list: `QueryNoteFilesGridDataProvider::loadData()`
  should return an empty list when the note no longer exists
  (`if (!$note) { return []; }` ahead of its `assocType`/`assocId`
  check), so the box shows "No Files" instead of a server error until
  "OK" is pressed. This guard is not in the tried diff.
- Files: anything attached to the placeholder stays on the deleted
  note's id. On 3.5 a deleted note keeps its files (the gap
  `pkp/pkp-lib#13392` describes), so with the fix the new message posts
  without them. Carrying them over would mean moving the files'
  `assoc_id` to the new note. That is left out as a rarer case.
- Backport to 3.4 (`QueryNoteForm.php`, the DAO in place of Eloquent):

  ```php
  $note = $noteDao->getById($this->_noteId);
  if (!$note) {
      $note = $noteDao->newDataObject();
      $note->setAssocType(Application::ASSOC_TYPE_QUERY);
      $note->setAssocId($this->getQuery()->getId());
      $note->setDateCreated(Core::getCurrentDate());
  }
  $note->setUserId($request->getUser()->getId());
  $note->setContents($this->getData('comment'));
  $note->getId() ? $noteDao->updateObject($note) : $noteDao->insertObject($note);
  ```

- Backport to 3.3 (`QueryNoteForm.inc.php`): the same block, with the
  bare constant `ASSOC_TYPE_QUERY`. On 3.3, `insertNote()` does not use
  the result.
- Test: a unit test of `QueryNoteForm::execute()` with a deleted
  placeholder id, expecting one new note on the discussion with the
  posted text.

Small: two short changes in pkp-lib, the form and the file list's
guard, with one unit test.

## Evidence

- Kept script:
  `shared/playwright/checks/issues/discussion-message-deleted-meanwhile-server-error/walk.js`
  (helpers in `lib.js` beside it), run on a `stable-3_5_0` install
  loaded from PKP's default dataset:
  `PKP_E2E_LINE=stable-3_5_0 PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/discussion-message-deleted-meanwhile-server-error/walk.js [neighbour|others]`.
  - The default mode takes the Steps, with step 3's second tab as a
    second page of the same browser session.
  - `neighbour` is the control reply without the delete.
  - `others` has the manager `rvaca`, in a browser of their own, open
    the discussion and then delete it while `dbarnes`'s box is open.
- The pull request's change, as a diff against the app root, is
  `pr-13722.diff` beside the script. It and `fix.diff` were each
  applied to the `stable-3_5_0` checkouts in turn, with a fresh dataset
  load before every walk.
- Walked on `stable-3_5_0` (OJS, OMP, OPS; PHP 8.3.36, PostgreSQL)
  with `lib/pkp` ce61febf00, the three apps' copies of the two files
  identical. Read in the code:
  - `main` at `lib/pkp` 35856bd380: `EditorialTaskController::addNote()`
    and `deleteNote()`, and `QueryNoteForm` and
    `QueryNotesGridHandler` gone since 1b200a5549.
  - 3.4 at `lib/pkp` `origin/stable-3_4_0` c0bff44f51 and 3.3 at
    `origin/stable-3_3_0` 1b0700cb7f: `QueryNoteForm::execute()`,
    `insertNote()`, `loadData()` and `QueryNotesGridRow`'s
    `deleteNote` action.
  - MySQL not checked; the fault does not depend on the database.
- The pkp-lib issue reports 24 occurrences on an OJS 3.3.0-24
  production install. Which paths removed the placeholder there is
  not known. Every path searched (the writer's own delete, another
  user's view and delete, the discussion's delete, "Cancel", the
  closed window) either needs the writer's own second tab or ends in a
  refusal.
