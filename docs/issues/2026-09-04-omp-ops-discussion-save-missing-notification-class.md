# On a press or a preprint server, saving a discussion or a reply shows an error and nobody is notified

- **Severity** critical
- **Effort** small
- **Kind** regression
- **Crash** server
- **Affects**
  - main: OMP, OPS
  - 3.5: none
  - 3.4: none (code; OMP and OPS ship `APP\notification\Notification`)
  - 3.3: none (code; OMP and OPS ship `APP\notification\Notification`)
- **Introduced** `pkp/pkp-lib#12323` for `pkp/pkp-lib#12322` · [139bde1e65](https://github.com/pkp/pkp-lib/commit/139bde1e6574f8a55e8c27c4e250d41e7b6bfa1f) · committed 2026-02-10, merged 2026-02-11 · Vitaliy Bezsheiko (Vitaliy-1)
- **Upstream** pkp/pkp-lib#13072 (open), fix in PR pkp/pkp-lib#14006, not yet in main
- **Tracked in** spec U37 [A1](https://github.com/pkp/e2e/blob/main/docs/specs/U37-tasks-and-discussions.md#a1) · app-changes row 12
- **Checked** 2026-12-09 (walked on `main` and 3.5), each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

Update 2026-12-09: re-verified end to end. An edit that adds a
participant fails the same way.

## Summary

On the development branch only (no released version has it), "Save" on
a press or a preprint server, on a new discussion or task, on a reply,
or on an edit that adds a participant, shows an error window reading
`Class "APP\notification\Notification" not found`. The item, the reply
or the new participant is stored and shows once the page is reloaded,
but no participant gets an entry in their Tasks list or an email.

A discussion opened this way goes unread until someone happens to look.
There is no way round on screen: the writer has to tell the participants
by other means. Only discussions and tasks are hit: the other
notifications of a press or a preprint server do not use the missing
class.

## Impact

- **Lost**: the notice to each participant of a new discussion, a reply
  or being added. A writer who presses "Save" again in the window the
  error leaves open stores a second copy of the discussion or the reply
  (read in the code), which someone has to delete by hand.
- **Who**: every editor, author or other participant who opens, answers
  or extends a discussion or task on a press or a preprint server.
- **Way round**: none on screen; a participant sees the item only if
  they open the submission and look at its list.

Critical: the message is kept, but telling the people it is for fails
on every save, on every press and preprint server that runs this code,
with no way round on screen. A message nobody is told of does not reach
its reader, so talking to the others on a submission, a core task,
fails; that it is not released yet makes it cheap to fix, not less
severe.

## Steps to reproduce

Preconditions: the default dataset, OMP or OPS `main`.

| | Submission | Stage | Ticked on "Add" | Ticked on "Edit" |
|---|---|---|---|---|
| OMP | 7, "Accessible Elements: Teaching Science Online and at a Distance" | Copyediting | Maria Fritz (`mfritz`) | Dietmar Kennepohl (`dkennepohl`) |
| OPS | 1, "The influence of lactation on the quantity and quality of cashmere production" | Production | David Buskins (`dbuskins`) | Stephanie Berardo (`sberardo`) |

Adding:

1. Sign in as `dbarnes` and open the submission's workflow page at the
   stage in the table.
2. Under "Copyediting Tasks & Discussions" (OPS: "Production Tasks &
   Discussions"), press "Add".
3. Enter "Reference check" as the name, tick the first participant
   (Daniel Barnes is ticked already), type "Please check the
   references." as the message, and press "Save".

Replying:

4. Reload the page, press "Reference check", press "Add New Message",
   type "One more: check the DOIs too.", and press "Save".

Editing:

5. Reload the page, open the row's menu › "Edit", tick the second
   participant, and press "Save".

Checking:

6. Sign in as the first and the second participant and as `dbarnes`,
   and open "Tasks" in the header; look in their mailboxes.

**Expected**: each window closes (the reply shows "Saved"), and:

- the first participant has two entries in their Tasks list, both
  reading "Daniel Barnes started a discussion: Reference check: Please
  check the references." (one for the opening, one for the reply), and
  two emails with the subject "Reference check", from Daniel Barnes;
- the second participant has one such entry and one email, from being
  added;
- `dbarnes` has the same two entries and two emails as the first
  participant: the code tells the writer too, which pkp-e2e#420 reports
  as a fault of its own.

**Observed**: each "Save" opens a window over the form, which stays
open behind it:

```
Error
Class "APP\notification\Notification" not found
OK
```

The requests answer 500 with
`{"error":"Class \"APP\\notification\\Notification\" not found"}`:
`POST /api/v1/submissions/{id}/tasks` (add),
`POST …/tasks/{taskId}/notes` (reply) and `POST …/tasks/{taskId}`
(edit, a PUT sent as POST). The server log has, on PHP 8.3:

```
production.ERROR: Class "APP\notification\Notification" not found {"exception":"[object] (Error(code: 0): Class \"APP\\notification\\Notification\" not found at …/lib/pkp/api/v1/submissions/tasks/EditorialTaskController.php:1048)
```

After a reload the discussion is listed, holds both messages, and has
the second participant ticked. Neither participant has an entry in
their Tasks list or an email.

The same steps on a journal (OJS submission 3, "The Facets Of Job
Satisfaction: …", Copyediting, Maria Fritz then Stephanie Berardo) show
the Expected for both participants.

## Cause

`lib/pkp/api/v1/submissions/tasks/EditorialTaskController.php` imports
`APP\notification\Notification` (line 21) and reads its constants in
`notifyParticipants()` (lines 1025–1105). On Copyediting and Production
that method first refreshes the stage's status notifications through
`updateNotification()` (`NOTIFICATION_TYPE_ASSIGN_COPYEDITOR` and three
more, line 1048). Then, for each participant, it creates a
`NOTIFICATION_TYPE_NEW_QUERY` notification at `NOTIFICATION_LEVEL_TASK`,
the Tasks list entry, and sends the email unless the participant has
turned it off (lines 1067–1086).

Only OJS ships `classes/notification/Notification.php`. OMP and OPS
removed theirs on 2024-07-29 ("Adapt notifications to Eloquent model"),
so PHP fails on the first constant the method reads. Every constant it
reads (`NOTIFICATION_TYPE_ASSIGN_COPYEDITOR`, `…_AWAITING_COPYEDITS`,
`…_ASSIGN_PRODUCTIONUSER`, `…_AWAITING_REPRESENTATIONS`, `…_NEW_QUERY`,
`NOTIFICATION_LEVEL_TASK`) is defined on `PKP\notification\Notification`;
OJS's subclass only adds OJS-specific types. The 3.5 discussion code
this controller replaced (`QueryForm`, `QueriesGridHandler`,
`QueryNotesGridHandler`) imported `PKP\notification\Notification`.

`addTask()`, `addNote()` and `editTask()` store their change before they
call `notifyParticipants()`, which is why the item is kept while the
request fails. The window does not learn of the stored item: on a
failed answer `useDiscussionManagerForm.js` neither closes it nor
records the new item's id, so a second "Save" sends the same `POST`
again and `addTask()` or `addNote()` stores a second copy. Reach:

- adding a discussion or task, on any stage (seen on screen on
  Copyediting and Production; on the other stages the failure comes at
  line 1067, read in the code);
- replying, on any stage (seen on screen); the History entry for files
  attached to the reply is written after the call and is lost too (read
  in the code);
- editing, on any stage when the edit adds a participant (seen on
  screen), and on Copyediting and Production on every edit, through the
  status refresh at line 1048 (read in the code); the History entries
  for the participants, files, due date and owner are written after the
  call and are lost (read in the code). A second "Save" of an edit
  stores nothing new;
- nothing else on a press or a preprint server goes through the missing
  class (read in the code): no other file in lib/pkp imports
  `APP\notification\Notification` on `main`, the 83 lib/pkp files that
  raise the other notifications (decisions, review requests,
  announcements and the rest, which run on all three apps) import
  `PKP\notification\Notification`, and so do the 17 OMP and 8 OPS
  files of the apps' own code that read notification constants.

A reply's Tasks entry and email are worded as the discussion's start
("started a discussion: …" with the first message) where 3.5 said
"replied to …": that is a separate fault, reported as pkp-e2e#848, and
this fix leaves it as it is.

## Proposed fix

A proposal; the team decides.

Import the shared class in `EditorialTaskController.php`, in the place
pkp-lib's alphabetical import order puts it
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/sync/pkp-lib-12323/fix.diff)):

```diff
 use APP\log\event\SubmissionEventLogEntry;
-use APP\notification\Notification;
 use APP\notification\NotificationManager;
@@
 use PKP\note\Note;
+use PKP\notification\Notification;
 use PKP\notification\NotificationSubscriptionSettingsDAO;
```

This is how the rest of pkp-lib reads these constants: 83 files there
import `PKP\notification\Notification`, the 3.5 discussion code among
them. It keeps what `pkp/pkp-lib#12322` restored (the Tasks list entry,
the email and the status refresh) and changes nothing a journal sees,
because OJS's subclass adds no constant the controller reads. No data
needs repair: the items saved meanwhile are complete; only the
notifications for them were never sent.

Tried on the three apps: with the fix in, the Steps show the Expected on
OMP and OPS, and OJS is unchanged. A participant who has turned
"Discussion added." off still gets neither the Tasks list entry nor the
email, while the other participant gets both. That is the same with the
fix in and on the test installs without it, where an added copy of the
class stands in for the fix.

- **Alternatives**: add an empty
  `APP\notification\Notification extends PKP\notification\Notification`
  to OMP and OPS, as OJS has. It works, but it brings back a class both
  apps removed on purpose, in two repos instead of one.
- **Other instances**: OPS's Crossref plugin (`pkp/crossref-ops`,
  `CrossrefExportPlugin.php` line 19) also imports
  `APP\notification\Notification`, for `depositOnPublish()`, which no
  hook registers on `main` or 3.5, so nothing reaches it. Left out of
  this fix; the same one-line change would cover it.
- **What goes with it**: a test that saves a discussion on OMP and OPS
  and checks the participant's Tasks list entry and email.

Small: one import changed in one pkp-lib file, tried on the three apps,
and a test.

## Evidence

- Kept script:
  [shared/playwright/checks/sync/pkp-lib-12323/walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/sync/pkp-lib-12323/walk.js)
  (helpers in `lib.js` beside it), on a fleet freshly loaded from the
  default dataset:
  `PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/sync/pkp-lib-12323/walk.js`
  (`neighbour` as an argument for the neighbour check). The test
  installs carry an overlay that adds the class to OMP and OPS
  ([apps/omp/php/classes/notification/Notification.php](https://github.com/pkp/e2e/blob/main/apps/omp/php/classes/notification/Notification.php),
  [apps/ops/php/classes/notification/Notification.php](https://github.com/pkp/e2e/blob/main/apps/ops/php/classes/notification/Notification.php)),
  so a walk of the applications as shipped takes it out for its length:
  `node bin/try-fix.js apply shared/playwright/checks/sync/pkp-lib-12323/shipped-<app>.diff <app>`,
  then `revert`. The overlay is removed when upstream picks a fix.
- Walked 2026-12-09 on `main`, PostgreSQL, PHP 8.3: OMP and OPS without
  the overlay showed the Observed on all three saves (each request 500,
  the log line at `EditorialTaskController.php:1048`, no Tasks entry
  and no mail for either participant); OJS showed the Expected (both
  participants with their entries and mails). Tips: ojs `a57f39a5c9`,
  omp `fd3bb1bfe3`, ops `309f8eef78`, pkp-lib `ec9b4fe8c2` (the three
  apps' submodule).
- Walked 2026-12-09 on 3.5 (OJS, and OMP and OPS without the overlay),
  the 3.5 screens: the stage's "Discussions" grid, "Add discussion"
  (participant, "Subject", "Message", "OK"), then the subject › "Add
  Message" › "OK"; the Edit step not walked. Every save answered 200 and
  the participant had "Daniel Barnes started a discussion: …" and
  "Daniel Barnes replied to …" entries and both emails. Code read at
  the 3.5 tips (ojs `de74352074`, omp `9728fe15e9`, ops `d32fe2c0b1`,
  pkp-lib `ce61febf00`): no tasks API, and no file in lib/pkp imports
  `APP\notification\Notification`; the discussion grid's classes import
  `PKP\notification\Notification`.
- 3.4 and 3.3, code only: OMP and OPS ship
  `classes/notification/Notification.php` on `stable-3_4_0` (omp
  `a8de4e90f`, ops `145015da42`) and `Notification.inc.php` on
  `stable-3_3_0` (omp `d63a38982`, ops `38428a2f62`); their pkp-lib
  (`c0bff44f51`, `1b0700cb7f`) has no tasks API.
- The introducing change: `git blame` gives line 21 to `139bde1e65`
  (Vitaliy-1, 2026-02-10), and `git log -L` shows no later change to
  it; `commits/<sha>/pulls` gives `pkp/pkp-lib#12323`, merged
  2026-02-11. OMP removed its class
  in `ab69a6907` and OPS in `09c29ef431` (Alec Smecher, 2024-07-29).
- Upstream searched 2026-12-09 (pkp/pkp-lib, pkp/omp, pkp/ops,
  pkp/ui-library; the symptom's words, then `EditorialTaskController`
  and `APP\notification\Notification`): pkp/pkp-lib#13072 is this
  fault, open, assigned 2026-12-08; pkp/pkp-lib#14006 (open, not
  merged) changes the import as proposed here, with the test-only
  submodule PRs pkp/omp#2648 and pkp/ops#1573.
- Code reads at the `main` tips: the import sweep over lib/pkp and the
  OMP and OPS trees (vendor left out); the Crossref plugin at ops `main`
  (`1b8340e`) and 3.5 (`e45d4a5`), where `depositOnPublish` appears only
  in its own definition; ui-library `33d2f897`,
  `src/managers/DiscussionManager/useDiscussionManagerForm.js`
  (`handleFormSubmission()`, `saveWorkItem()`, `addNewMessage()`) and
  `src/composables/useFetch.js`, for what a second "Save" sends.
- The walk names the discussion "Reference check u37hr" where the
  Steps say "Reference check", and reads the mailboxes through the
  test installs' mail catcher.
- Unverified on screen (read in the code only): a second "Save" in the
  window the error leaves open; the edit on Copyediting or Production
  that adds no participant; the add on other stages; what `dbarnes`
  gets (the walk read the two participants only). MySQL not checked
  (the fault does not depend on the database).
- Fix trial, 2026-12-09 on `main`: `fix.diff` was applied to the three
  apps' lib/pkp, with the overlay taken out of OMP and OPS so that the
  fixed import is what serves them. The walk then answered 200 on each
  save on the three apps; the first participant had two Tasks list
  entries and two mails, the second one of each. The opt-out check
  (`walk.js neighbour`: Maria Fritz, or David Buskins on OPS, unticks
  "Enable these types of notifications." under "Discussion added.", and
  `dbarnes` adds "Scope check u37hr" with both participants) gave the
  first participant nothing and the second the entry and the mail. It
  ran again after the revert, with the overlay back in OMP and OPS, and
  gave the same result. Each run started from a freshly loaded
  dataset.
