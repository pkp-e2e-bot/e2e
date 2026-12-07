# Saving, copying or (de)activating a review form after another manager added one breaks the "Review Forms" list

- **Severity** low
- **Effort** small
- **Kind** defect
- **Crash** script
- **Affects**
  - main: OJS, OMP
  - 3.5: OJS, OMP
  - 3.4: OJS, OMP (read in the code)
  - 3.3: OJS, OMP (read in the code)
- **Introduced** a direct commit (no pull request) for PKP bug 6434 · [8f42c17a3c](https://github.com/pkp/pkp-lib/commit/8f42c17a3c29f9d85f460cd10e5a856027fb8438) · 2012-11-26 · Bruno Beghelli (beghelli)
- **Upstream** none found (2026-12-07)
- **Tracked in** spec U29 [A21](https://github.com/pkp/e2e/blob/main/docs/specs/U29-review-setup-and-review-forms.md#a21)
- **Checked** 2026-12-07, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

Update 2026-12-07: re-verified end to end.

## Summary

A journal or press manager has Settings › Workflow › "Review" ›
"Review Forms" open while another manager, or the same one in another
browser tab, creates or copies a review form. Back on the first page, the
manager saves a form's "Edit" window, ticks or unticks a form's
"Active", or copies a form.

The change is saved and "Your changes have been saved." shows, but
then the page's own script fails, with no error shown. For every form
that was listed before, pressing the arrow before it (its "Settings")
no longer opens its "Edit", "Copy", "Preview" and "Delete" links, and
the other manager's form is not listed. After a "Copy", the copy is
listed first, and the links the manager opened to make the copy stay
on screen on their own, above the first row.

Nothing is lost. Reloading the page, or creating a form there with
"Create Review Form", lists every form with its links again; going to
another side tab and back does not.

## Impact

- **Lost**: nothing.
- **Who**: journal and press managers, rarely: it takes two managers
  (or two tabs) on one settings page at once, one of them adding a
  form. Only a form added elsewhere, created or copied, sets it off;
  another manager's edit, "Active" tick, "Delete" or new order does
  not (read in the code).
- **Way round**: a reload, or "Create Review Form".

Low; it would be higher if a change were lost or a reload did not
restore the list.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for `main` (or `stable-3_5_0`), OJS or OMP,
  freshly loaded. It holds no review form.
- Two browsers (or a browser and a private window), so two managers are
  signed in at once.

Setting up:

1. In the first browser, sign in as `rvaca` (Journal manager; Press
   manager on OMP) and open Settings › Workflow, the "Review" tab, side
   tab "Review Forms". The list reads "No Items".
2. Press "Create Review Form", type `Form A u29r1` in "Title" and press
   "Save". Do the same with `Form B u29r1`. Both are listed, "Form A
   u29r1" first.
3. In the second browser, sign in as `dbarnes` (Journal editor; Press
   editor on OMP), open the same page and create `Form C u29r1` the same
   way.

Saving a form:

4. Back in the first browser, without reloading, press the arrow before
   "Form A u29r1" (its "Settings"), then "Edit". On the window's
   "Review Form" tab, change "Title" to `Form A u29r1 renamed` and press
   "Save".
5. Press the arrow before "Form A u29r1 renamed", then the arrow before
   "Form B u29r1".
6. Press the side tab "Setup", then "Review Forms" again, and press the
   arrow before "Form B u29r1".
7. Press "Create Review Form", type `Form D u29r1` and press "Save".
8. Press the arrows before "Form A u29r1 renamed" and "Form B u29r1".

Ticking and unticking "Active":

9. In the first browser, reload the page and open "Review" › "Review
   Forms". In the second browser, create `Form E u29r1`.
10. In the first browser, tick "Active" on the row "Form B u29r1" (a new
    form starts unticked) and press "OK" in the "Confirm" window.
11. Press the arrows before "Form A u29r1 renamed" and "Form B u29r1".
12. Repeat steps 9 to 11 with `Form F u29r1`, this time unticking
    "Active" on "Form B u29r1".

Copying a form:

13. In the first browser, reload the page and open "Review" › "Review
    Forms". In the second browser, create `Form G u29r1`.
14. In the first browser, press the arrow before "Form B u29r1", then
    "Copy", and "OK" in the "Confirm" window.
15. Press the arrow before "Form A u29r1 renamed", then the arrow
    before each "Form B u29r1".
16. Reload the page and open "Review" › "Review Forms" again.

**Expected**: steps 4, 10, 12 and 14 each show "Your changes have been
saved." and bring the list up to date: it then lists the other
manager's form too ("Form C u29r1", "Form E u29r1", "Form F u29r1",
"Form G u29r1"), and the copy of step 14 last, where a reload puts it.
Every arrow pressed in steps 5, 6, 8, 11 and 15 shows the row's
"Edit", "Copy", "Preview" and "Delete".

**Observed**: each of steps 4, 10, 12 and 14 shows "Your changes have
been saved." and the change (the new title, the tick, the copy), but
the other manager's form is not listed. The request for the changed
row answers 200, and the browser console then shows an uncaught error;
for step 4:

```
POST /index.php/publicknowledge/$$$call$$$/grid/settings/review-forms/review-form-grid/update-review-form  → 200
GET  /index.php/publicknowledge/$$$call$$$/grid/settings/review-forms/review-form-grid/fetch-row?rowId=1  → 200
Uncaught Error: Row with id 3 not found!
```

(3 is the id of "Form C u29r1"; step 10 answers `activate-review-form`
and logs `Row with id 5 not found!`, step 12 `deactivate-review-form`
and `Row with id 6 not found!`, step 14 `copy-review-form` and
`Row with id 7 not found!`, each the other manager's form.)

- Steps 5 and 11: the arrows before "Form A u29r1 renamed" and "Form
  B u29r1" turn, but nothing shows under the rows.
- Step 6: the list is unchanged, and the arrow before "Form B u29r1"
  still shows nothing.
- Step 7: the window closes with the notice and the whole list is
  fetched again: it lists forms A to D, and in step 8 both arrows show
  "Edit", "Copy", "Preview" and "Delete", with no error.
- Step 14: the list reads "Form B u29r1" (the copy), "Form A u29r1
  renamed", "Form B u29r1", then C to F; "Form G u29r1" is missing.
  The "Edit Copy Preview Delete" links opened in step 14 to make the
  copy stay on screen on their own, above the first row. In step 15 the first row's arrow (the
  copy's) shows its four controls; the arrows before "Form A u29r1
  renamed" and the second "Form B u29r1" show nothing.
- Step 16 lists "Form A u29r1 renamed" to "Form G u29r1", then the copy
  last, and every arrow shows its four controls again. The reload at
  the start of step 12 showed "Form B u29r1" still ticked, so step
  10's tick had been stored.

Control: on such a page, deleting a form ("Delete", "OK") logs no
error, and the arrows keep their links. The other manager's form is
still not listed until a reload.

## Cause

After a change to one form, `ReviewFormGridHandler`
(lib/pkp, `controllers/grid/settings/reviewForms/ReviewFormGridHandler.php`)
answers `DAO::getDataChangedEvent(<id>)`: redraw that one row. Four
actions do so: `updateReviewForm()` (line 363), `copyReviewForm()`
(line 409, with the copy's id), `activateReviewForm()` (line 444) and
`deactivateReviewForm()` (line 480). The page asks for the row through
`GridHandler::fetchRow()` (`classes/controllers/grid/GridHandler.php`
lines 795–817), which returns the row and a `sequenceMap`, so that the
page can place it: the ids of every row the list holds in the
database, in order (`getRowsSequence()`, line 896).

On the page, `GridHandler.replaceElementResponseHandler()`
(`js/controllers/grid/GridHandler.js` line 727) puts the row in (a row
the page does not hold yet, such as a copy, is appended with its
controls line) and calls `resequenceRows(sequenceMap)` (line 358). That
method moves each listed `tr` to the end of the table body in turn,
and throws `Row with id … not found!` (line 371) on an id the page does
not hold. A form another manager created after the page loaded is such
an id.

Since `sequenceMap` comes from the database, an id the page does not
hold means the page is out of date, not that the answer is wrong. The
method throws instead, halfway through:

- Each `tr` before the unknown id has been moved to the end of the
  table body without its `tr.row_controls`, which now sits above it.
  `updateControlRowsPosition()` (line 375), which would move each
  `tr.row_controls` back under its row, never runs. The arrow opens the
  next sibling `tr` when it is a `.row_controls` (`.next('.row_controls')`),
  so it opens nothing. New forms are stored last
  (`ReviewFormForm::execute()` and `copyReviewForm()` give them
  `REALLY_BIG_NUMBER`), so every form listed before the other manager's
  is moved, and loses its controls.
- A copy is appended before the move, so the moved rows end up under
  it, while the copy keeps its controls line right after it. The
  controls line the manager opened to copy stays where it was, shown,
  above the rows.
- Nothing redraws the list, so the new form stays unlisted.

pkp-lib [8f42c17a3c](https://github.com/pkp/pkp-lib/commit/8f42c17a3c29f9d85f460cd10e5a856027fb8438)
("Handle grid item addition with paging", 2012) added both halves at
once: the `sequenceMap` in `fetchRow()`, so that a redrawn row lands in
its place, and the throw in `resequenceRows()`, which until then
appended an empty set for an unknown id and went on.

Reach:

- The same page, walked: a save, a "Copy" and the "Active" tick, both
  ways, fail as above. "Create Review Form" does not: a new form's
  save calls `getDataChangedEvent()` with id 0, which sends no id, so
  the page fetches the whole list, which is also why it ends the
  broken state. "Delete" does not fail either: its row request is
  answered with `elementNotFound`, which carries no order, so the page
  stays out of date without an error.
- What sets it off (read in the code): only an id the page lacks, so
  only a form added elsewhere, by "Create Review Form" or "Copy".
  Another manager's edit or "Active" tick changes no id. A form
  deleted elsewhere is missing from `sequenceMap`, which
  `resequenceRows()` never looks for: that row stays listed, with its
  links, until a reload. A new order set elsewhere holds the same ids.
- Every other legacy list that redraws one row after an action goes
  through the same two methods: 23 more plain lists (handlers that
  answer `getDataChangedEvent()` with a row id, across lib/pkp, OJS, OMP
  and OPS), among them Sections (OJS, OPS), Series (OMP), Components,
  User Roles, Users, Navigation Menus and their items, Announcement
  Types, Languages, a review form's items, galleys (OJS, OPS) and issue
  galleys, issues, subscriptions and their types (OJS), Hosted Journals
  and the reviewers of a submission. Each fails the same way when the
  page lacks a row the database lists (read in the code).
- Five category lists (OMP's chapters, publication formats and
  representatives, the plugins list, a submission's participants) send
  the order of one category's rows
  (`CategoryGridHandler::getRowsSequence()`, line 309), so a row added
  to that category elsewhere fails the same way (read in the code).
- Lists with paging (User Roles; Settings › Users & Roles › Users; OJS's
  subscriptions and subscription types):
  before the row request, `PagingFeature.refreshGrid()`
  (`js/classes/features/PagingFeature.js` line 75) puts the page shown
  and the page size into its parameters, and `loadData()` reads them
  through `getGridRangeInfo()`, so `sequenceMap` holds that page's rows
  as stored. The same failure comes when a row added elsewhere falls on
  the page shown, and not when it falls on a later page. The paging
  feature's own update of the page links
  (`PagingFeature.replaceElementResponseHandler()`, line 108) runs after
  `resequenceRows()` and is skipped too (read in the code).
- Lists narrowed by a search (Settings › Users & Roles › Users): the
  row request does not carry the search (`refreshGridWithFilterHandler_()`
  posts it once to `fetchGrid`, and `fetchExtraParams_` does not keep
  it), so `sequenceMap` holds the unfiltered list, and a row redrawn on
  a narrowed list most likely fails the same way today (read in the
  code, not walked).

## Proposed fix

In `GridHandler.prototype.resequenceRows()`, treat an id the page does
not hold as a sign that the page is out of date, and redraw the whole
list instead of throwing
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/review-form-save-stale-list-loses-controls/fix.diff)):

```diff
 			if ($row.length == 0) {
-				throw new Error('Row with id ' + id + ' not found!');
+				// The server lists a row this page never received (one added
+				// since the page loaded, by another user or in another tab):
+				// the page is out of date, so redraw the whole grid instead.
+				this.refreshGridHandler();
+				return;
 			}
```

`refreshGridHandler()` with no element id is how the grid handlers
already redraw a whole list on their own (`UserGridHandler.js` line 39,
`StageParticipantGridHandler.js` line 37), and the path a new form's
save already takes. It runs the features' `refreshGrid` hook first, so
a list with paging asks for the page it shows, and
`CategoryGridHandler`'s override passes a call without an id on to the
whole-list redraw. It also fires `gridRefreshRequested` and the grid's
change events again, as the row redraw did a moment before. A page
that holds every row takes the same path as today, with no extra
request.

After the early return, `replaceElementResponseHandler()` goes on to
the features' `replaceElementResponseHandler` hook, which the throw
skips today. That is harmless (read in the code): `PagingFeature` is
the only feature with such a hook, and on a row that was found it
only gets `pagingInfo` and redraws the page links, which the
whole-list answer then replaces. Its `loadLastPage`, `newTopRow` and
`deletedRowReplacement` are set only when the row was not found
(`PagingFeature::fetchRow()`), and that answer never reaches
`resequenceRows()`, so no second whole-list request is sent.

A limit of the fix: on a list narrowed by a search, the whole-list
request carries no search either, so the list comes back unfiltered,
with an empty search form (read in the code). That is how
`UserGridHandler.js` already redraws the Users list after a merge, and
better than today's broken list; keeping the search would need the
grid to remember it in `fetchExtraParams_`, a change of its own.

Tried on `main`, on OJS and OMP. With the fix, each of steps 4, 10, 12
and 14 is followed by one request for the whole list; the list then
holds the other manager's form (the copy last), no error is logged,
and every arrow pressed shows "Edit", "Copy", "Preview" and "Delete".
A page that is up to date behaved the same with the fix and without
it: one manager alone saved a form, ticked a form's "Active" and copied
a form, each row redrawn alone with no whole-list request and no
error, then pressed "Order" and "Cancel ordering", the other caller of
`resequenceRows()`, which kept the order.

**Alternatives**:

- Build the whole-list request in place
  (`$.get(this.fetchGridUrl_, …, this.replaceGridResponseHandler_)`,
  as `insertOrReplaceElement()` at line 405 does for a row with another
  number of columns): it skips the features' `refreshGrid` hook, so a
  list with paging would ask with whatever page parameters were left
  from the last request.
- Skip an unknown id and go on: the error and the lost controls go,
  but the list stays out of date, and the new form is missing until a
  reload.
- Answer the four review-form actions with a whole-list redraw
  (`DAO::getDataChangedEvent()` without an id): fixes this page only
  and leaves the 28 other lists as they are.
- Have the page send the ids it holds with the row request so the
  server can tell: a change to every list's requests for the same
  outcome.

**What goes with it**:

- No stored data is wrong; nothing to repair.
- Backport: `resequenceRows()` reads the same on 3.5, 3.4 and 3.3, and
  the diff applies to each as written (`patch -p1 --dry-run` from the
  app's root, since its paths start `lib/pkp/`; in a pkp-lib clone, use
  `-p3`). Those
  branches ship `enable_minified = On` in `config.TEMPLATE.inc.php`, so
  `js/pkp.min.js` must be rebuilt with the change.
- A test: no test opens "Review Forms" today (lib/pkp's and the apps'
  `cypress/`). A Cypress test under lib/pkp's
  `cypress/tests/integration/` fits, signed in as a manager:
  1. Open "Review Forms" and create forms A and B on screen.
  2. Create form C from outside the page:
     `cy.window()` for `pkp.currentUser.csrfToken`, then a `cy.request()`
     POST (form-encoded) to
     `/index.php/publicknowledge/$$$call$$$/grid/settings/review-forms/review-form-grid/update-review-form`
     with `csrfToken=<token>`, `reviewFormId=` (empty, a new form) and
     `title[en]=Form C` (`ReviewFormForm::readInputData()` reads
     `title` and `description`; `title` is required in the primary
     locale).
  3. Without reloading, edit form A's "Title" and save on screen, then
     check all three forms are listed and the arrows of A and B show
     "Edit".
  Cypress fails a test on an uncaught page error by default, so
  today's throw fails it at step 3.

Small: one pkp-lib method and one Cypress test.

## Evidence

- The kept script, which takes steps 1 to 16 and the Control on an
  install freshly loaded from the default dataset and records, per
  step, the list's rows and lines in order, each action's requests and
  notices, the page errors and what each arrow shows:
  [walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/review-form-save-stale-list-loses-controls/walk.js)
  (helpers in `lib.js` beside it; the argument `neighbour` checks a
  page that is up to date, with and without the fix: one manager alone
  saves, ticks "Active", copies, then "Order" and "Cancel ordering"). In pkp-e2e:
  `PROBE_FEATURE=<dataset fleet's feature> PROBE_AGENT=<run folder> node bin/probe.js all shared/playwright/checks/issues/review-form-save-stale-list-loses-controls/walk.js`.
- Walked on `main` and 3.5, OJS and OMP, Chromium on PostgreSQL;
  datasets pkp/datasets 30f2f199 (2026-12-06). Both versions showed the
  same: the four errors, the ids, the lists and the arrows above. The
  fix was tried on `main` only, applied to OJS and OMP (the same
  pkp-lib commit).
- Branch tips. `main`: OJS 9e3ce0d0ef, OMP 885125980, OPS 9de7e67e13,
  each on pkp-lib 0b62383932; ui-library e5c1010d. 3.5: OJS ee8eb496d5,
  OMP e0274aa19, each on pkp-lib b02a51381d. 3.4: OJS 792fe5d38b, OMP
  a8de4e90f, both pinning pkp-lib c0bff44f51, the branch's tip. 3.3: OJS
  51f4b53f37, OMP 3dac4736c, both pinning pkp-lib 1b0700cb7f, the
  branch's tip.
- Code read on `main` and 3.5: the line numbers in Cause, the same on
  both (`GridHandler.js`, `GridHandler.php`, `ReviewFormGridHandler.php`).
  For 3.4 (`GridHandler.php`, `ReviewFormGridHandler.php`) and 3.3
  (`GridHandler.inc.php`, `ReviewFormGridHandler.inc.php`): the same
  `sequenceMap` in `fetchRow()`, the same throw, and the same one-row
  answer from `updateReviewForm()`, `copyReviewForm()`,
  `activateReviewForm()` and `deactivateReviewForm()`, with the page
  under Settings › Workflow › "Review" › "Review Forms"
  (`templates/management/workflow.tpl`). OPS has no "Review" tab under
  Settings › Workflow (walked: "Submission", "Preprint Server Library",
  "Emails", "Tasks and Discussions"), so no review forms.
- Upstream: the same error text shows in `pkp/pkp-lib#4319` and
  `pkp/pkp-lib#4318` (2018, a plugin switched on or off) and in a
  comment on `pkp/pkp-lib#2661`. There the plugins list sent ids the
  page could not match to its own rows, a different cause, fixed in
  `pkp/pkp-lib#4322`. `pkp/pkp-lib#2751` (2017, a redrawn row no longer
  editable) was a markup regression of its time, and `pkp/pkp-lib#8968`
  (representatives not redrawn, fixed by `pkp/pkp-lib#9036`) another
  cause in a category list.
- Related report: U74 A20
  ([U74-A20-first-representative-not-listed.md](https://github.com/pkp/e2e/blob/main/docs/issues/U74-A20-first-representative-not-listed.md))
  meets this throw too when a representative is added a second time,
  after a first row request failed on the server. Its cause and fix are
  in `CategoryGridHandler::getRowDataElement()`; with this fix that
  second add would redraw the list instead of throwing.
- The walk differs from the text in one way: the second browser opens
  "Review Forms" afresh before each form it creates.
- Not walked: what another manager's edit, tick, delete or new order
  does to an open page (read in the code, Reach); the other lists
  under Reach, including the paged and the searched ones
  (on `main` the User Roles list has a fault of its own, U54 A1 and
  A5), the untick of step 12 kept after a reload (the page was next
  reloaded for step 13 without reading it), and the fix on 3.5.
