# Components, Sections and the other "Order" lists can be reordered only by dragging with a mouse

- **Severity** medium
- **Effort** medium
- **Kind** defect
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: OJS, OMP, OPS (code)
  - 3.3: OJS, OMP, OPS (code)
- **Introduced** no PR, for PKP bug 6434 · [7e1e5c5fa5](https://github.com/pkp/pkp-lib/commit/7e1e5c5fa5fbe7586c400eb5ea6147063244b95b) · 2012-04-02 · Bruno Beghelli (beghelli)
- **Upstream** pkp/pkp-lib#12664 (open), this report's origin; no pull request names it. pkp/pkp-lib#1671 (closed without a fix in 2017), the same fault, closed in favour of moving the lists to the newer list components
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#12664`
- **Checked** 2026-12-11, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

A manager who works from the keyboard presses "Order" above Settings ›
Workflow › Submission › "Components" to change the order of the file
types. The list switches to ordering mode, but nothing in it moves a
row: the only way is to drag it with a mouse. Tab stops on each row's
drag handle, a screen reader announces it as a link with no name, and
the arrow keys, Space and Enter do nothing there.

"Done" then saves the order unchanged, and nothing on screen tells the
user why. A keyboard or screen reader user cannot change the order.

The same "Order" mode serves the journal's Sections, the press's Series
and a book's Chapters, the Review Forms and their items, the hosted
journals (presses, servers) in Administration, and an issue's Table of
Contents, its galleys and the Back Issues list.

## Impact

- **Lost**: the order the user wanted. Nothing else is lost or saved
  wrong.
- **Who**: managers and editors who cannot use a pointer (keyboard only,
  screen reader, switch access), each time one of these lists needs a
  new order.
- **Way round**: a book's new chapter goes to the end of its list, so
  chapters added in reading order need no reordering. For the other
  lists there is none on screen; a colleague with a mouse has to do it.

Medium: publishing still works and every article and chapter reaches
readers; what fails is setting their order, and only for users who
cannot use a pointer. The issue's Table of Contents is the hardest case
(articles carry no order until an editor sets one, so within a section
they stand in the order the database returns), but the issue is still
published whole and readable, so it is a narrow group losing a
presentation choice, not a core task failing for an ordinary setup.

## Steps to reproduce

The steps are written for OMP; the OJS and OPS rows are in brackets.

Preconditions:

- PKP's default test dataset for `main` (OMP; OJS and OPS the same).
  Nothing else.

Steps:

1. Sign in as `dbarnes`.
2. Open Settings › Workflow
   (`/index.php/publicknowledge/en/management/settings/workflow`), click
   the tab "Submission", then click the side tab "Components". The
   focus stays on "Components". The list starts "Appendix",
   "Bibliography" (OJS: "Article Text", "Research Instrument"; OPS:
   "Preprint Text", "Research Instrument").
3. From here use the keyboard only. Press Tab once: the focus is on
   "Order". Press Enter.
4. Press Tab, stop by stop, until the focus reaches "Done", noting what
   each stop is.
5. Press Shift+Tab back to the stop in the "Appendix" row (OJS:
   "Article Text"; OPS: "Preprint Text") and press the Down arrow, then
   Space, then Enter.
6. Press Tab to "Done" and press Enter. Reload the page and open
   "Components" again.

**Expected**: in ordering mode each row offers buttons that move it,
named after the component, as the newer lists do ("Increase position of
Appendix", "Decrease position of Appendix"). Enter on "Decrease
position of Appendix" moves "Appendix" below "Bibliography", and after
"Done" and the reload the list starts "Bibliography", "Appendix" (OJS:
"Research Instrument", "Article Text"; OPS: "Research Instrument",
"Preprint Text").

**Observed**: "Order" switches the list to ordering mode, with "Done"
and "Cancel ordering" under it. Tab then stops on "Add a Component",
"Restore Defaults", once on each row's drag handle (15 rows in OMP, 12
in OJS and OPS), then "Done". Every handle is announced as a link with
no name:

```
- link "":
  - /url: "#"
```

The Down arrow, Space and Enter on the first row's handle move nothing.
"Done" saves the unchanged order, and after the reload the list starts
as in step 2.

With the mouse, dragging the first row below the second and pressing
"Done" saves the new order.

## Cause

The legacy grids' ordering mode moves rows only by a mouse drag.
`lib/pkp/js/classes/features/OrderItemsFeature.js`
`applySortPlgOnElements()` makes a container a jQuery UI `sortable`
with the orderable rows as its `items`, enabled while ordering
(`disabled: !isOrdering`). The base `setupSortablePlugin()` is empty;
the subclasses call it: `OrderGridItemsFeature.js` on the grid with
`tr.orderable`, `OrderCategoryGridItemsFeature.js` on the grid with
`tbody.orderable` and on each category with `tr.orderable`. jQuery UI's
sortable is built on its mouse widget and has no keyboard interaction.
Nothing else in the feature changes the order, apart from "Cancel
ordering" putting it back.

The per-row control does not make up for it.
`OrderItemsFeature::addRowOrderAction()`
(`lib/pkp/classes/controllers/grid/feature/OrderItemsFeature.php`) adds
`new LinkAction('moveItem', new NullAction(), '', 'order_items')`: a
link with an empty title and an action that does nothing, drawn as the
sort icon. It is a drag cue, but as a focusable link with no name it
puts a silent, inert Tab stop on every row (WCAG 2.1.1 Keyboard, 4.1.2
Name, Role, Value). Both are in the feature's first version; the newer
list components that were to replace these grids order with buttons
(ui-library `Orderer.vue`), but the lists below still use the grid.

Reach: every grid whose handler returns `OrderGridItemsFeature` or
`OrderCategoryGridItemsFeature` from `initFeatures()`:

- Settings › Workflow › Submission › "Components", `GenreGridHandler`
  (walked, OJS, OMP, OPS, on `main` and 3.5).
- Settings › Workflow › Review › "Review Forms" and a review form's
  "Form Items", `ReviewFormGridHandler`, `ReviewFormElementsGridHandler`
  (OJS, OMP; code).
- Administration › "Hosted Journals" ("Hosted Presses", "Hosted
  Servers"), `ContextGridHandler` (code).
- OJS and OPS Settings › Journal (Server) › "Sections", each app's
  `SectionGridHandler`; OMP Settings › Press › "Series",
  `SeriesGridHandler` (code).
- OMP a book's "Chapters", `ChapterGridHandler`, a category grid (code).
- OJS Issues › "Back Issues", an issue's "Table of Contents" (a category
  grid) and "Issue Galleys": `BackIssueGridHandler`, `TocGridHandler`,
  `IssueGalleyGridHandler` (code).
- `ArticleGalleyGridHandler` (OJS) and `PreprintGalleyGridHandler`
  (OPS) also declare the feature, but the publication's galleys are drawn
  by the newer list on `main` and 3.5, which has up and down buttons
  (code). `OrderListbuilderItemsFeature` has no user. The "Checklists"
  tab the pkp issue names is gone on 3.5 and `main`.

## Proposed fix

A proposal; the team decides. Give the grids' ordering mode the keyboard
path the newer lists already have: two buttons on each orderable row,
"Increase position of {title}" and "Decrease position of {title}"
(`common.orderUp`, `common.orderDown`, the strings `Orderer.vue` uses),
each moving the row one place among its orderable neighbours. The drag
handle stays for the pointer and is hidden from assistive technology
with `aria-hidden="true"`, as `Orderer.vue` hides its own; since the
grid's handle is a link, not a `<span>`, it also takes `tabindex="-1"`
to leave the Tab order.

The change sits in the base feature, so every grid and both subclasses
get it:

- `OrderItemsFeature::setOptions()`
  (`lib/pkp/classes/controllers/grid/feature/OrderItemsFeature.php`)
  passes the two strings to the script as `orderUpLabel` and
  `orderDownLabel`, beside `saveItemsSequenceUrl`. The script does not
  read them from `pkp.localeKeys`: they are there on `main` only because
  the JavaScript build collects the keys `Orderer.vue` uses into
  `registry/uiLocaleKeysBackend.json`, which a change to that component
  would undo.
- In `lib/pkp/js/classes/features/OrderItemsFeature.js`,
  `toggleMoveItemRowAction()` calls a new `toggleOrderButtons_()`,
  which adds the buttons beside each handle when ordering starts (the
  title read from the handle's cell) and removes them when it ends.
- `moveItemHandler_()` moves `closest('.orderable')` (a row, or a
  category's `tbody` in a category grid) before or after its orderable
  sibling, calls `gridHandler.updateControlRowsPosition()` and keeps the
  focus on the button. "Done" saves and "Cancel ordering" restores
  through the existing handlers, as after a drag.
- `lib/pkp/styles/controllers/grid/grid.less`, in the `.ordering`
  block: a left padding of 5rem on the first cell, room for the handle
  and the two buttons, and a plain style for `.pkp_order_button`.

The diff is
[fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/components-order-mouse-only/fix.diff)
(three files in pkp-lib). It was tried on OJS, OMP and OPS, and the Steps then show
Expected, with the buttons drawn beside the names. The neighbour check
was walked with the fix in and with it out (the fix in on OMP alone
after the style rule was added). Both times, Tab reached no ordering
control before "Order" was pressed. A mouse drag followed by "Done"
still saved the new order. "Cancel ordering" still put the order back
and left no button behind. No request failed and no page script failed
in any of these walks.

**Alternatives**:

- Arrow keys on the focused handle (the pkp issue's suggestion: pick up,
  move, drop): needs a live region to tell a screen reader user where
  the row went, and screen readers take the arrow keys in browse mode;
  buttons are the pattern the product already uses.
- Moving each list to the newer components (`pkp/pkp-lib#12826`,
  removing the grid code): the lasting answer, but many screens away;
  this fix would be removed with the grid code.
- Naming the handle only (`grid.action.moveItem`, "Move Item", exists
  unused): fixes the name, not the keyboard.

**What goes with it**:

- No API or data change. A plugin grid that uses the feature gets the
  buttons too.
- The category grids (OMP Chapters, OJS Table of Contents), where the
  buttons move a whole category's `tbody` as well as rows within it,
  were not walked with the fix.
- Backport: the diff applies to 3.5 as it stands; 3.5 serves the
  minified `js/pkp.min.js` by default, which is rebuilt. On 3.4 and 3.3
  the JavaScript file and the `.ordering` style block are the same, but
  the PHP hunk's context line reads `getCsrfToken()` (3.3:
  `OrderItemsFeature.inc.php`), so it is applied by hand there.
- The guard: an end-to-end test that orders the Components list with the
  keyboard (Tab to "Decrease position of …", Enter, "Done", reload) and
  one category grid (OMP Chapters).

Medium: three files in pkp-lib, but they change the ordering mode of
about a dozen lists in three apps, category grids included, and each
needs a look.

## Evidence

- Kept script:
  [walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/components-order-mouse-only/walk.js)
  with its
  [lib.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/components-order-mouse-only/lib.js),
  on installs loaded from PKP's default test dataset (pkp/datasets
  3369007d, 2026-12-10), PostgreSQL, PHP 8.3, as `dbarnes`. It records
  every Tab stop's role and name in ordering mode; its `neighbour` mode
  is the check named in Proposed fix.
- Tips walked: `main` OJS 8e9a4c06ac, OMP 6a5931fa9, OPS 6971e67294,
  pkp-lib 6d030f98dd, ui-library 964319d1; `stable-3_5_0` OJS
  de74352074, OMP f9910f58e, OPS d32fe2c0b1, pkp-lib ce61febf00.
- Code reads: `OrderItemsFeature.js` is identical on pkp-lib `main`,
  `stable-3_5_0` ce61febf00, `stable-3_4_0` c0bff44f51 and
  `stable-3_3_0` 1b0700cb7f; `addRowOrderAction()` adds the same
  unnamed `moveItem` link on all four, and
  `GenreGridHandler::initFeatures()` returns `OrderGridItemsFeature`
  with the "Components" tab in `templates/management/workflow.tpl` on
  each. The reach list is read from each handler's `initFeatures()` on
  `main` and the templates or ui-library components that load the grid.
  The default orders in Impact: `ChapterForm::execute()` gives a new
  chapter `REALLY_BIG_NUMBER` and resequences; a publication's `seq`
  defaults to 0 (`schemas/publication.json`) and the submission
  collector orders an issue's articles by `po.seq` alone.
- Introduced: `git blame` leads through the 2021 rename (e3f570bc37) to
  7e1e5c5fa5, which brings both the sortable and the `moveItem` link.
- Not walked: the other lists of the reach (code only), the fix on 3.5,
  3.4 and 3.3.
- Upstream search 2026-12-11 (pkp/pkp-lib, pkp/ojs, pkp/omp, pkp/ops,
  pkp/ui-library; "keyboard order", "reorder keyboard", "drag drop
  keyboard", `OrderItemsFeature`, "sortable accessibility", "Move Item",
  `moveItem`).
