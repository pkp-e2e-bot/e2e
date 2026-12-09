# The "Tasks" window shows only an error when one task is about a deleted submission or review assignment

- **Severity** medium
- **Effort** small
- **Kind** defect
- **Crash** server
- **Affects**
  - main: OJS, OMP (code), OPS (code)
  - 3.5: OJS, OMP (code), OPS (code)
  - 3.4: OJS (code), OMP (code), OPS (code)
  - 3.3: OJS (code), OMP (code), OPS (code)
- **Introduced** not traced; present since at least [fd7710b5d4](https://github.com/pkp/pkp-lib/commit/fd7710b5d4b5d380cc262563d5ce329d36a0474e) (2013-02-26)
- **Upstream** pkp/pkp-lib#13757 (open), this report's origin; no pull request names it (2026-12-09)
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13757`
- **Checked** 2026-12-09, each branch's tip (the commits in Evidence)
- **Model** claude-mythos-5-2, parts on claude-opus-5-5

## Summary

When one of a user's tasks is about a submission, a review assignment
or a discussion that no longer exists, pressing "Tasks" fails on the
server. The window opens on "An unexpected error has occurred. Please
reload the page and try again." and lists nothing, so none of the
user's tasks can be read or cleared there and the window stays broken
for that user. The user expects their tasks, with the dead one shown
without a title.

On a journal that charges an article processing charge, the screens
alone leave such a task: the authors asked for the fee hold one once
the submission is deleted. On any app, data from older versions can
hold one: a reviewer's task whose review assignment the upgrade to 3.4
removed, or a discussion's task that 3.5.0-0 left when it deleted a
submission.

## Impact

- **Lost**: the user's whole task list, for as long as the dead task is
  stored; each press of "Tasks" logs a fatal error. No data is lost.
- **Who**:
  - On a journal with an article processing charge, the authors of a
    submission that was asked for the fee and then deleted. Only a
    journal manager or an administrator can delete a submission, and
    the workflow offers "Delete" only once it is declined; a fee is
    asked when the submission is accepted, so the editor has first sent
    it back to an earlier stage and declined it (steps 3 to 5).
  - A reviewer (OJS, OMP) whose review assignment the upgrade to 3.4
    deleted. It deletes only the assignments whose submission, reviewer
    or review round was already missing, so only installs whose data
    was already broken hold such a task, and those whose reviewer was
    missing lose the task with the user. The pkp-lib issue's reporter
    found tasks whose review assignment was gone in their production
    data, without a count or how they came about.
  - On all three apps, the participants of a discussion on a submission
    deleted under 3.5.0-0, the first 3.5 release (3.5.0-1 deletes the
    tasks with the discussion).
- **Way round**: none on screen. The task has to be deleted in the
  database.

Medium: one window is lost for one user, in a rarely met state. On a
journal it takes an accepted submission whose fee was asked being taken
back, declined and deleted, and the stored rows come only from data
already broken before the 3.4 upgrade or from one release, 3.5.0-0. The
user's submissions stay reachable from the dashboard. It would be high
if an everyday action on a current version left such a task on every
install.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for `main`, OJS, journal
  `publicknowledge`. Payments are off in it.
- Signed in as `dbarnes` (password `dbarnesdbarnes`), Settings ›
  Distribution › "Payments": tick "Enable", choose "US Dollar" under
  "Currency" and "Manual Fee Payment" under "Payment Plugins", type
  "Pay by bank transfer." in "Manual Payment Instructions", press
  "Save".
- The side menu now has "Payments": open it, then "Payment Types", type
  50 in "Article Processing Charge", press "Save".

Requesting the fee, then deleting the submission:

1. As `dbarnes`, open submission 4, "Computer Skill Requirements for New
   and Existing Teachers: Implications for Policy and Practice", and
   press "Accept and Skip Review".
2. On "Accept and Skip Review: Request Payment", keep "Request
   publication fee (50 USD)" chosen. Press "Continue", "Continue",
   "Record Decision".
3. Open submission 4 again (now in Copyediting), press "Move to Review"
   [3.5: "Cancel Copyediting"], then "Record Decision".
4. Open submission 4 again (now in Submission), press "Decline
   Submission", then "Record Decision".
5. In the dashboard's side menu open the "Declined" view, press "View"
   on submission 4's row, press "Delete", then "Confirm" in the dialog
   "Are you sure you want to permanently delete this submission?".

What the author sees:

6. Sign in as `cmontgomerie` (password `cmontgomeriecmontgomerie`),
   the author of submission 4, at `/index.php/publicknowledge/login`.
   "Tasks" in the top bar shows 1.
7. Press "Tasks".

**Expected**: the "Tasks" window opens and lists his tasks.

**Observed**: the window opens empty, under a dialog "Error": "An
unexpected error has occurred. Please reload the page and try again."
with "OK". The list's request fails:

```
GET /index.php/publicknowledge/$$$call$$$/grid/notifications/task-notifications-grid/fetch-grid
HTTP 500
```

and the server log has (PHP 8.3; line 126 on 3.5):

```
PHP Fatal error:  Uncaught Error: Call to a member function getCurrentPublication() on null in lib/pkp/controllers/grid/notifications/NotificationsGridCellProvider.php:129
```

When submission 8, "Traditions and Trends in the Study of the Commons",
gets the same fee request and is not deleted, its author `eostrom` opens
"Tasks" on "The publication fee is due for payment." with the article's
title under it.

## Cause

The "Tasks" window's list is one request that draws every row, and each
row reads the object its task is about twice, with no check that the
object is still there. One task whose object is gone takes the whole
list down for that user.

The title under each task comes from
`NotificationsGridCellProvider::_getTitle()` (lib/pkp
`controllers/grid/notifications/NotificationsGridCellProvider.php`,
lines 118 to 201 on `main`). Three of its reads are reached by a task
whose object is gone:

- line 129, the submission of a fee request
  (`ASSOC_TYPE_QUEUED_PAYMENT`), the read the steps reach; a fee
  request that is itself gone reaches `assert(false); return '—';`
  (lines 132 to 133);
- line 150, the review assignment of a reviewer's task;
- line 161, the discussion: `switch ($query->assocType)` on a null is
  only a warning, and the fatal error comes at line 197,
  `Repo::submission()->get()` called without an id.

The sentence above the title comes next, from
`getNotificationMessage()` (line 67). For a discussion's task,
`QueryNotificationManager::getNotificationMessage()` (line 43) passes
the missing discussion's id to `Repo::note()->getHeadNote()`, a second
fatal error in the same row.

The method's other reads, the review round (line 156), a discussion's
publication format and publication (lines 168 to 169), the submission
file (line 194) and the submission (line 200), are reached by no task
without its object on `main`: no task points at a review round (the one
`ASSOC_TYPE_REVIEW_ROUND` notification, `DecisionType.php` lines 533 to
539, has no user and is not a task), every discussion is made on a
submission, no task points at a submission file, and the tasks that
point at a submission are deleted with it.

The `assert()` calls before some reads do nothing where
`zend.assertions` is `-1`, PHP's production setting, and throw an
`AssertionError` elsewhere. Either way the request ends in a fatal
error. Its announcement, reader comment and comment report cases
already return `null` when the object is gone, and lib/pkp
`templates/controllers/grid/tasks/task.tpl` (line 29) prints no title
line for `null`.

How a task comes to point at nothing:

- **A fee request whose submission is deleted** (OJS, walked).
  `RequestPayment::requestPayment()` stores the request as a queued
  payment and gives each author a task that points at the queued
  payment. `PKP\submission\DAO::deleteById()` deletes the tasks that
  point at the submission (`ASSOC_TYPE_SUBMISSION`) and leaves the
  queued payment and its tasks. `QueuedPaymentDAO::deleteById()`
  deletes a queued payment with its tasks, and its one caller is
  `OJSPaymentManager::fulfillQueuedPayment()`, when the fee is paid.
  `QueuedPaymentDAO::deleteExpired()` (called from
  `PaymentManager::queuePayment()`) deletes expired ones without their
  tasks, but a fee request is queued with no expiry date
  (`RequestPayment.php` line 74), so it is no route here.
- **The upgrade to 3.4** (OJS and OMP, code).
  `v3_4_0/UpgradeMigration::up()` and `PreflightCheckMigration` delete
  `review_assignments` rows whose submission, reviewer or review round
  is missing, by SQL. They delete a notification only when its user or
  its context is missing, so a reviewer's task
  (`EditorAction::addReviewer()`) outlives an assignment whose round or
  submission was gone.
- **3.5.0-0** (all three apps, code). Its
  `PKP\submission\DAO::deleteById()` deleted the submission's
  discussions in one query, which skips the model's delete event, and so
  left their participants' tasks. 24478b6ecb (`pkp/pkp-lib#11559`, in
  3.5.0-1 and `main`) deletes them one by one so that the tasks go too.
  No upgrade removes the rows already left.
- **Every other deletion the screens offer** removes the tasks with the
  object (code): `Repo::reviewAssignment()->delete()`,
  `ReviewRoundDAO::deleteById()`, `EditorialTask::booted()` and
  `editorialTask\Repository::deleteBySubmissionId()` for discussions,
  and `PKP\submission\DAO::deleteById()` for the submission's own
  tasks.

Reach:

- OMP and OPS run the same code. With a reviewer's task, or a
  discussion's task, whose object does not exist, the window fails the
  same way on all three apps (seen on screen with the row put in by
  SQL, the pkp-lib issue's own route; Evidence).
- 3.5 has the same reads (`Query` in place of `EditorialTask`), and so
  do 3.4 and 3.3, where the title is read from the submission itself
  (code).

## Proposed fix

Make `_getTitle()` return `null` when the fee request, the review
assignment or the discussion is gone, and make
`QueryNotificationManager::getNotificationMessage()` answer the plain
"Discussion added." (or "Discussion activity.") when the discussion is
gone
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/tasks-window-fails-on-task-of-deleted-object/fix.diff),
two lib/pkp files). Those are the three kinds of task left without
their object (Cause). Each is then listed without a title line, and the
rest of the list is drawn:

```diff
@@ QueryNotificationManager::getNotificationMessage()
     $query = EditorialTask::find($notification->assocId);
+    if (!$query) {
+        return $notification->type == Notification::NOTIFICATION_TYPE_QUERY_ACTIVITY
+            ? __('notification.type.queryActivity')
+            : __('notification.type.queryAdded');
+    }
@@ _getTitle(), case Application::ASSOC_TYPE_QUEUED_PAYMENT:
-    return Repo::submission()->get($queuedPayment->getAssocId())->getCurrentPublication()->getLocalizedTitle();
+    return Repo::submission()->get($queuedPayment->getAssocId())?->getCurrentPublication()->getLocalizedTitle();
     ...
-    assert(false);
-    return '—';
+    return null;
@@ _getTitle(), case Application::ASSOC_TYPE_REVIEW_ASSIGNMENT:
-    assert($reviewAssignment instanceof \PKP\submission\reviewAssignment\ReviewAssignment);
+    if (!$reviewAssignment) {
+        return null;
+    }
@@ _getTitle(), case Application::ASSOC_TYPE_QUERY:
-    assert($query instanceof \PKP\editorialTask\EditorialTask);
+    if (!$query) {
+        return null;
+    }
```

The fee case's `assert(false)` goes: a fee request that is gone is a
state the list must survive, and no task points at a queued payment of
another type. The diff leaves `default: assert(false);` (line 171): it
is reached only by a discussion made on neither a submission nor a
publication format, which `main` never makes.

Tried on `main` (OJS, OMP, OPS), one row of each kind:

- the fee task (the walk): step 7 answers 200 and the window lists "The
  publication fee is due for payment." without a title;
- a reviewer's task whose review assignment is gone (put in by SQL):
  "Review pending." without a title, above the user's other tasks with
  theirs, on each app;
- a discussion's task whose discussion is gone (put in by SQL):
  "Discussion added." without a title, on each app. With only the title
  checks, the list still answered 500, at `getHeadNote()`.

As a check that the diff reaches no further, the "Tasks" windows of
`dbuskins` on the three apps and of `eostrom` on OJS, whose fee task is
about submission 8, which exists, list the same rows, sentences and
titles with the diff in and out.

The checks belong in these two methods because they are where the list
reads a task's object, and because rows already stored can only be
handled where they are read. This is a proposal; the team decides.

**Alternatives**

- Delete the tasks where the object is deleted, as the fix for
  `pkp/pkp-lib#11559` did for discussions: right for new rows (below),
  but it cannot reach the rows installs already hold.
- Drop or delete a dead task when the list loads: it would clear the
  count on "Tasks" too, but it needs a check of every object type
  before each list, and a list request that deletes rows is a new
  pattern.
- Catch the error around each row: it would also hide any other fault
  in a row.

**What goes with it**

- OJS: delete a submission's fee requests with the submission, through
  `QueuedPaymentDAO::deleteById()`, which takes the authors' tasks with
  it. `queued_payments` has no submission column (the request is in
  `payment_data`, serialised), so the lookup is the one the fee task
  report proposes for a recorded fee
  ([U52 A2](https://github.com/pkp/e2e/blob/main/docs/issues/U52-A2-fee-task-stays-after-fee-recorded.md)).
  Not in the diff: it is a second, smaller fault with its own fix.
- A dead task stays listed until its user ticks it and presses
  "Delete", which removed each kind in the trial. Pressing the task
  itself answers differently per kind (seen in the trial): the fee task
  opens the payment page of the deleted submission's request ("Manual
  Fee Payment"); a reviewer's or a discussion's does nothing and logs a
  fatal error, since `PKPNotificationManager::getNotificationUrl()`
  reads the review assignment unchecked (line 76) and finds no address
  for a missing discussion. That is a separate request, after the list
  is drawn, and not in the diff.
- A repair of stored rows (an upgrade migration that deletes tasks
  whose review assignment or discussion is gone) is optional once the
  list copes, since the user can delete the dead row.
- Left out: the reads no task reaches without its object (Cause) keep
  their asserts. A task about a submission whose submission were gone
  would still fail: the sentences of four of those task types
  (`EDITOR_ASSIGN`, `COPYEDIT_ASSIGNMENT`, `LAYOUT_ASSIGNMENT`,
  `INDEX_ASSIGNMENT`) read the submission too, so a title check alone
  would not keep the list up.
- Backport: on 3.5 the diff's first hunk and its last name
  `EditorialTask` where 3.5 has `Query` (lib/pkp
  `classes/notification/managerDelegate/QueryNotificationManager.php`
  line 41, `NotificationsGridCellProvider.php` lines 156 to 157); with
  the class name changed they apply, and the others apply as they are.
  3.4 has the same reads in `NotificationsGridCellProvider.php` at
  lines 126 (the fee, `Repo::submission()->get()` then
  `getLocalizedTitle()`), 129 to 130, 147 and 159, and the discussion's
  sentence reads `$query->getHeadNote()` at
  `QueryNotificationManager.php` line 57. 3.3 has them in
  `NotificationsGridCellProvider.inc.php` at lines 98, 100 to 101, 117
  and 129, and `QueryNotificationManager.inc.php` line 51; 3.3 still
  runs on PHP 7.3, which has no `?->`, so its fee line takes an `if`.
- No REST API or plugin hook is touched: `getCellActions()` in the same
  class is `_getTitle()`'s one caller, and `getNotificationMessage()`
  only gains an answer where it threw.
- The guard: a unit test of `_getTitle()` with a task that points at a
  missing review assignment, and an e2e scenario in the payments spec
  (U52) that deletes a submission with an open fee request and opens
  its author's "Tasks".

Small: a few lines in two pkp-lib methods, plus a unit test. The OJS
clean-up and a repair migration are separate changes; taken together
with them it is medium.

## Evidence

- Kept script:
  [walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/tasks-window-fails-on-task-of-deleted-object/walk.js)
  (helpers in `lib.js` beside it) takes the steps on an OJS install
  loaded from PKP's default dataset:
  `PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js ojs shared/playwright/checks/issues/tasks-window-fails-on-task-of-deleted-object/walk.js`;
  for 3.5 `PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35` in front.
  `MODE=row` (a reviewer's task), `MODE=row KIND=discussion` and
  `MODE=neighbour` in front run the checks below on `all` three apps.
  The fix trial:
  `node bin/try-fix.js apply shared/playwright/checks/issues/tasks-window-fails-on-task-of-deleted-object/fix.diff ojs omp ops`,
  the walk, both `MODE=row` kinds, `MODE=neighbour`, the revert,
  `MODE=neighbour` again.
- Walked on `main` and `stable-3_5_0`, OJS, PHP 8.3.36 and PostgreSQL,
  on pkp/datasets `4442b7e2` (2026-12-08). Where the walk differs from
  the text: it gives submission 8 the fee request together with
  submission 4 (the control), and reopens the submission by its address
  in steps 1 to 4. The side menu had "Payments" (and "Institutions")
  right after "Save", before any reload. In step 5 the "Declined" view
  listed submission 4, and its "Delete" answered 200. The window sends
  the list request twice; both answered 500.
- `MODE=row`, the pkp-lib issue's own route, is a check and not the
  steps: no screen on `main` leaves such a task, so the script inserts
  one for `dbuskins` by SQL and deletes it at the end. A reviewer's task
  is the row `EditorAction::addReviewer()` writes (level 3, type
  16777227, assoc type 517), with an assoc id (999999) no review
  assignment has. On `main` and 3.5, OJS, OMP and OPS, his "Tasks"
  (count 3, 2 and 2) opened on the same "Error" dialog, the list
  request answered 500 and the log had "Call to a member function
  getSubmissionId() on null" at line 150 (147 on 3.5). With
  `KIND=discussion` the row is a discussion's task (type 16777249,
  assoc type 1048586) for a discussion id that does not exist: the same
  failure on the three apps on both branches, the warning at line 161
  (158 on 3.5) and the fatal `TypeError` from
  `PKP\submission\Repository::get()` at line 197 (182 on 3.5). With
  only the diff's title checks in, it failed at
  `QueryNotificationManager.php` line 43, the `getHeadNote()`
  `TypeError` (OJS). OMP and OPS read "(code)" in Affects because the
  steps cannot be taken there.
- The test installs run PHP with `zend.assertions = -1`. With
  assertions on, the failure is the `AssertionError` at line 149 that
  the pkp-lib issue quotes; that was not driven.
- On 3.4 and 3.3, "Tasks" in the top bar opens a window that loads the
  same grid (`TaskNotificationsGridHandler`, through lib/pkp
  `templates/controllers/page/tasks.tpl`) and the same `_getTitle()`,
  so by the code the list request fails the same way; how that window
  shows it was not seen.
- Tips: `main` OJS 67511606bb (`lib/pkp` fdc4d352a9), OMP adc1dc6a7c
  and OPS 27c52bbb45 (both `lib/pkp` 35856bd380); `stable-3_5_0` OJS
  de74352074, OMP 9728fe15e9, OPS d32fe2c0b1 (each `lib/pkp`
  ce61febf00). 3.4 read at `lib/pkp` `origin/stable-3_4_0` c0bff44f51
  and OJS `upstream/stable-3_4_0` 792fe5d38b; 3.3 at `lib/pkp`
  `origin/stable-3_3_0` 1b0700cb7f and OJS `upstream/stable-3_3_0`
  51f4b53f37. 3.5.0-0 read at the `lib/pkp` tag `3_5_0-0`
  (`classes/submission/DAO.php`, `classes/query/Query.php`).
- Also read, for other routes (none found): every place on `main` that
  creates a task (`NOTIFICATION_LEVEL_TASK`), `Repository::mergeUsers()`
  and the review tables' foreign keys. On 3.4 and 3.3 the fee task
  points at the queued payment (3.3: `PromoteForm`) and deleting a
  submission removes only the tasks that point at the submission; how
  their screens reach a deletion was not read.
- Introduced: `git blame` on `main` puts most of `_getTitle()` at
  e3f570bc37 (2021, PSR-12 formatting). `git log -S` on
  `$reviewAssignment->getSubmissionId()` ends at fd7710b5d4 ("Dashboard
  to OJS", 2013), which added the file to pkp-lib with the review
  assignment and review round reads already unchecked; it has no pull
  request. The fee case came later, with 30b09ab911 (2017-10-23, Alec
  Smecher, `pkp/pkp-lib#2929` for `pkp/pkp-lib#1816`).
- Not staged: the upgrade route, which needs 3.3 data that already
  holds a review assignment without its submission or round (made only
  by removing a row by SQL before the upgrade, which shows no more than
  `MODE=row` does), and the 3.5.0-0 route, which needs a 3.5.0-0
  install. That they leave the task is by code alone.
- The fix was not tried on 3.5: the diff's first and last hunks do not
  apply there (`patch --dry-run` on the 3.5 checkout; the other three
  apply with an offset of 3 lines), for the reason
  under "What goes with it".
- Upstream search 2026-12-09 (pkp/pkp-lib, pkp/ojs, pkp/omp, pkp/ops,
  pkp/ui-library, by symptom and by `NotificationsGridCellProvider`,
  `_getTitle`, `task-notifications-grid`): only `pkp/pkp-lib#13757`
  covers this fault. `pkp/pkp-lib#11559` (closed; a deleted
  discussion's task, fixed by deleting the task),
  `pkp/pkp-lib#10732` (closed; the fee task's title read a removed
  method), `pkp/pkp-lib#9228` (closed; a deleted journal's tasks),
  `pkp/pkp-lib#13797` (a click on a deleted task) and
  `pkp/pkp-lib#11858` (closed; the same dialog from another error) are
  other faults.
- MySQL not checked; nothing here depends on the database.
