# Clicking a task deleted since the "Tasks" window opened does nothing, and the server answers an error

- **Severity** low
- **Effort** small
- **Kind** defect
- **Crash** server
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: OJS, OMP, OPS (code)
  - 3.3: OJS, OMP, OPS (code)
- **Introduced** `pkp/pkp-lib#115` for PKP bug 8814 · [beeb5bb6a1](https://github.com/pkp/pkp-lib/commit/beeb5bb6a13ffd07d3b6e6587e8a7b8548a2c8b8) · 2014-06-23 · Alec Smecher (asmecher)
- **Upstream** `pkp/pkp-lib#13797` (open), this report's origin; fix in PRs `pkp/pkp-lib#13801` (`main`), `pkp/pkp-lib#13800` (`stable-3_5_0`), `pkp/pkp-lib#13799` (`stable-3_4_0`) and `pkp/pkp-lib#13798` (`stable-3_3_0`), all open, none merged
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13797`
- **Checked** 2026-12-08, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5


## Summary

When a user clicks a task in the "Tasks" window after that task was
removed, the server answers with an error and nothing happens on
screen: the task stays listed and no message says why. The user
expects the list to refresh without it.

The window only shows a removed task while it stays open across the
removal: it reads the list afresh each time it opens. What removes a
task in that time is the user's own "Delete" in another tab, or
another person's action that ends the task, such as assigning an
editor to a submission (which ends every manager's "… an editor needs
to be assigned" task) or deleting a discussion (its participants'
tasks).

## Impact

- **Lost**: nothing, since the task is already gone; each click adds
  a fatal error to the server's log.
- **Who**: any signed-in user with tasks, in the "Tasks" window, only
  when it was opened before the removal.
- **Way round**: "Close", then "Tasks" again.

Low: the click's target no longer exists and a reopen clears the dead
row; it would be medium if a dead row could not be cleared on screen.

## Steps to reproduce

Preconditions: PKP's default test dataset for OJS, OMP or OPS `main`,
context `publicknowledge`. No setup beyond it: `dbuskins` (David
Buskins: section editor in OJS, series editor in OMP, moderator in
OPS) already has tasks in each app.

1. Sign in as `dbuskins` (password `dbuskinsdbuskins`) at
   `/index.php/publicknowledge/login`.
2. Press "Tasks" in the top bar. The window lists his tasks; the
   first is, in OJS and OMP, the discussion task "Minoti Inoue started
   a discussion: Editor Recommendation: …" and, in OPS, "A new version
   of a submission was created".
3. Open `/index.php/publicknowledge/dashboard` in a second browser
   tab, press "Tasks" there, tick that first task's box and press
   "Delete". The task leaves that tab's list.
4. Back in the first tab, the window still lists the task. Click its
   text.

**Expected**: the window refreshes without the deleted task.

**Observed**: the window stays as it was. The request behind the
click answers HTTP 500:

```
POST /index.php/publicknowledge/$$$call$$$/grid/notifications/task-notifications-grid/mark-read?redirect=1&selectedElements[]=54
HTTP 500
```

and the server log has (PHP 8.3, OJS; OPS logs the same lines, OMP
names `PKP\notification\PKPNotificationManager::getNotificationUrl()`):

```
PHP Warning:  Attempt to read property "userId" on null in lib/pkp/controllers/grid/notifications/NotificationsGridHandler.php on line 226
PHP Fatal error:  Uncaught TypeError: APP\notification\NotificationManager::getNotificationUrl(): Argument #2 ($notification) must be of type PKP\notification\Notification, null given, called in lib/pkp/controllers/grid/notifications/NotificationsGridHandler.php on line 235
```

Ticking the deleted task's box in another tab that still lists it and
pressing "Mark Read" or "Mark New" refreshes the list without it, but
each logs the same warning (line 226, or line 197 for "Mark New").
Clicking a task that exists opens its submission and marks it read.

## Cause

`NotificationsGridHandler::markRead()` (lib/pkp
`controllers/grid/notifications/NotificationsGridHandler.php`, lines
216 to 243 on `main`) looks up each id in `selectedElements`, keeps the
last lookup in `$notification`, and, when the request carries
`redirect=1`, passes `$notification` to
`NotificationManager::getNotificationUrl()` without checking that the
lookup found anything. Every row's link sends `redirect=1`
(`NotificationsGridCellProvider::getCellActions()`), with the id the
window was drawn with. The rule it breaks: an action on ids the
browser sends must allow for an id that is gone, as
`deleteNotifications()` in the same class does
(`if ($notification && …)`).

The redirect branch came with
[beeb5bb6a1](https://github.com/pkp/pkp-lib/commit/beeb5bb6a13ffd07d3b6e6587e8a7b8548a2c8b8)
(2014, "Mark read on task view"), which made a click on a task mark it
read and open its page. On `main` and 3.5, `getNotificationUrl()` is
typed `Notification $notification`, so the null is refused at the
handler's call with a `TypeError`.

On 3.4 and 3.3 the loop reads
`if ($notification = $notificationDao->getById($id, $userId))`, which
leaves `$notification` null for a missing id without any warning, and
the same redirect line passes it to an untyped
`getNotificationUrl()`. The fatal error is then raised inside the
manager: "Call to a member function getContextId() on null"
(`PKPNotificationManager::getNotificationUrl()`, used by OMP, and
OJS's override) or "Call to a member function getType() on null"
(OPS's override). The request answers HTTP 500 all the same.

On `main` and 3.5 the lookup has been `Notification::find()` since the
conversion of notifications to Eloquent
([22af741d44](https://github.com/pkp/pkp-lib/commit/22af741d448e394dcbaeb8cc652530f5705666e1),
`pkp/pkp-lib#10253`, 2024), and the loops of `markRead()` and
`markNew()` read `$notification->userId` from it unchecked. PHP 8 only
warns on that read; `null == $userId` is false, so the loop skips the
id and the bulk buttons answer as usual.

What removes a task while a window shows it, read in the code on
`main`: the "Delete" button (`deleteNotifications()`); assigning an
editor on Participants, which deletes every manager's "A new article
has been submitted to which an editor needs to be assigned." task (OJS
wording) for the submission
(`StageParticipantGridHandler`); deleting a discussion, which deletes
its participants' tasks (`EditorialTask::booted()`); deleting a
review assignment, a publication or a submission (their repositories
and DAOs delete the notifications tied to them); and a reviewer's own
submitted review (`PKPReviewerReviewStep3Form`). Only the first was
walked. `deleteNotifications()` and
`NotificationHandler::_validateUnsubscribeRequest()`, the other two
`Notification::find()` callers, already check for null. No stored
data is affected.

## Proposed fix

The whole change of the open pull request `pkp/pkp-lib#13801`, which
touches only this file and is applied unchanged
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/deleted-task-click-server-error/fix.diff)):
skip a missing notification in both loops, start `$notification` at
null, and redirect only when a notification was found. A click on a
deleted task then falls through to the existing "marked read" answer,
which refreshes the window without it.

```diff
@@ markNew()
-            if ($notification->userId == $user->getId()) {
+            if ($notification && $notification->userId == $user->getId()) {
@@ markRead()
+        $notification = null;
         foreach ($selectedElements as $notificationId) {
             $notification = Notification::find($notificationId);
-            if ($notification->userId == $user->getId()) {
+            if ($notification && $notification->userId == $user->getId()) {
@@
-        if ($request->getUserVar('redirect')) {
+        if ($request->getUserVar('redirect') && $notification) {
```

Tried on `main` (OJS, OMP, OPS): with it in, step 4 answers 200, the
window refreshes without the deleted task, and "Mark Read" and "Mark
New" leave nothing in the log. The neighbour check, a click on a task
that exists, opened the same submission page and marked the task read
with the fix in and out. The check sits in the shared handler behind
all three apps' "Tasks" window, the layer that reads the ids.

**Alternatives**

- Answer with a message ("This task no longer exists"): it needs a new
  locale key, and the refreshed list already shows the task is gone.
- Let `getNotificationUrl()` accept null: it moves the check into the
  application's `getNotificationUrl()` subclasses and leaves the
  handler's own unchecked reads in place.

**What goes with it**

- 3.5: the file is the same as on `main`, so the diff applies as
  written.
- 3.4 and 3.3: the loop already assigns and tests the lookup, so the
  loop needs no change. A backport needs `&& $notification` on the
  redirect, and `$notification = null` before the loop, which matters
  only when `selectedElements` is empty.
- No REST API or plugin hook is affected; only the answer to an id
  that no longer exists changes.
- The guard: an e2e scenario in the notifications spec (U05) that
  deletes a task in a second tab and clicks it in the first, expecting
  the list to refresh and no 500.

Small: one pkp-lib file, already written and tried, plus one e2e
scenario.

## Evidence

- Kept script:
  `shared/playwright/checks/issues/deleted-task-click-server-error/walk.js`
  (helpers in `lib.js` beside it), on an install loaded from PKP's
  default dataset:
  `PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/deleted-task-click-server-error/walk.js`;
  `MODE=neighbour` in front for the neighbour check; for 3.5
  `PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35` in front. The fix trial:
  `node bin/try-fix.js apply shared/playwright/checks/issues/deleted-task-click-server-error/fix.diff ojs omp ops`,
  the walk, the neighbour, the revert, the neighbour again.
- Walked on `main` and `stable-3_5_0`, OJS, OMP and OPS, PHP 8.3.36
  and PostgreSQL. The script opens two more tabs on "Tasks" before
  step 3, for "Mark Read" and "Mark New" on the deleted task. Tasks
  clicked: OJS 54, OMP 143, OPS 29 on `main`; OJS 50, OMP 141, OPS 26
  on 3.5. The `main` click's status was read from the browser's
  request log.
- Tips: `main` OJS baf7bfcec1, OMP 8ce492d9bc, OPS 8302ec2302 (each
  `lib/pkp` 33a47e07db); `stable-3_5_0` OJS 2a8ff45160, OMP a8787f4f6c,
  OPS 92278a87ad (`lib/pkp` c9944f479a, its
  `NotificationsGridHandler.php` identical to `main`'s); 3.4 read at
  `lib/pkp` `origin/stable-3_4_0` c0bff44f51 and the apps'
  `upstream/stable-3_4_0` (OJS 792fe5d38b, OMP a8de4e90f7, OPS
  145015da42); 3.3 at `lib/pkp` `origin/stable-3_3_0` 1b0700cb7f and
  `upstream/stable-3_3_0` (OJS 51f4b53f37, OMP 3dac4736c4, OPS
  d9d32f946c). 3.4 and 3.3 were read in the code only: `markRead()`,
  `NotificationDAO::getById()` and each app's `getNotificationUrl()`.
- Introduced: `git blame` on `main` puts the `redirect` branch at
  e3f570bc37 (2021, PSR-12 formatting); `git log -S` on
  `getUserVar('redirect')` finds it added by beeb5bb6a1, whose PR is
  `pkp/pkp-lib#115`.
- The removals other than "Delete" (Cause, last paragraph) were read in
  the code, not walked. Three mail fallbacks (`AssignEditors`,
  `PKPReviewerReviewStep3Form`, `EditReviewForm`) pass a notification
  just created by `createNotification()`, which returns null for a user
  who blocked that notification type; that is another path, not
  walked and left out here.
- Upstream search 2026-12-08 (pkp/pkp-lib, pkp/ojs, pkp/omp, pkp/ops,
  pkp/ui-library, by symptom and by `markRead`,
  `NotificationsGridHandler`, `getNotificationUrl`): only
  `pkp/pkp-lib#13797` and its four PRs cover this fault.
  `pkp/pkp-lib#13757` (deleted review assignment or submission behind
  a task, the list fails), `pkp/pkp-lib#11970` (null assoc type) and
  `pkp/pkp-lib#10495` (click did not redirect) are other faults.
- MySQL not checked; nothing here depends on the database.
