# In the submission wizard, the "Chapters" (press) and "Files" (preprint server) lists' own headings sit at level 4 under a level-2 section

- **Severity** low
- **Effort** medium
- **Kind** defect
- **Affects**
  - main: OMP, OPS
  - 3.5: OMP, OPS
  - 3.4: OMP, OPS (code)
  - 3.3: OMP, OPS (code; the older wizard, from level 1 to level 4)
- **Introduced** not traced; present since at least [6f68fc9819](https://github.com/pkp/pkp-lib/commit/6f68fc9819c6294f8d69ef3df3d50a8c224dd3a3) (2015-08-05)
- **Upstream** pkp/pkp-lib#9342 (open), covering the Tasks window only
- **Tracked in** spec U21 [A31](https://github.com/pkp/e2e/blob/main/docs/specs/U21-submission-wizard.md#a31)
- **Checked** 2026-12-09, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

An author who moves through a submission wizard step by its headings,
as screen-reader users do, finds a list's heading two levels below the
section it belongs to. On a preprint server's "Upload Files" step, the
section's level-2 "Upload Files" is followed by the list's level-4
"Files". On a press's "Details" step, the section's level-2 "Chapters"
is followed by the chapters list's own level-4 "Chapters". They expect
level 3, one below the section.

Nothing is lost and the submission goes through. The heading list
reads as if a section were missing between the two, so a screen-reader
user may look for content that is not there.

The level comes from one shared template that every older-style list
uses, so one shared change plus one setting per app fixes both. The
same template is behind the Tasks window's skipped level
(`pkp/pkp-lib#9342`), so the two can be fixed together. Journals are
not hit: their wizard holds no list of the older kind.

## Impact

- **Lost**: the page outline is wrong at one point per step.
- **Who**: authors (and editors submitting) who navigate by headings with
  a screen reader, on a press's "Details" and a preprint server's
  "Upload Files", once per submission; no setting is needed.
- **Way round**: none needed; the list and its controls work as usual.

Low: a skipped heading level fails no WCAG success criterion, so only
the outline misleads.

## Steps to reproduce

Preconditions:

- PKP's default test dataset, OMP and OPS `main`.
- A way to read the page's headings with their levels: a screen
  reader's heading list (NVDA: Elements List › Headings; VoiceOver: the
  rotor's Headings), or Chrome DevTools › Elements › Accessibility.

A preprint server's "Upload Files" (OPS):

1. Sign in as `ccorino`.
2. Open "Make a Submission" (`/index.php/publicknowledge/en/submission`).
3. Type the title "u21ir1209a heading levels", keep "English", tick the
   submission requirements box and the privacy box, and press "Begin
   Submission".
4. On "Upload Files", read the heading list. [3.5: the wizard opens on
   "Details"; press "Continue" first to reach "Upload Files".]

A press's "Details" (OMP):

1. Sign in as `aclark`.
2. Open "Make a Submission" (`/index.php/publicknowledge/en/submission`).
3. Type the same title, keep "Monograph" and "English", tick the two
   boxes, and press "Begin Submission".
4. On "Upload Files", press "Continue". [3.5: leave this step out; the
   wizard opens on "Details".]
5. On "Details", read the heading list.

**Expected**: each list's heading one level below its section's:

```
OPS  h1 Make a Submission: Upload Files · h2 Upload Files · h3 Files
OMP  … h2 Chapters · h3 Chapters
```

**Observed**:

```
OPS  h1 Make a Submission: Upload Files Save for Later · h2 Upload Files · h4 Files
OMP  h1 Make a Submission: Details Save for Later · h2 Submission Details · h2 · h2 Funding · h3 Funders · h2 Chapters · h4 Chapters
```

(The empty h2 on "Details" is a separate fault, `pkp/pkp-lib#9356`.)

A journal's wizard holds no older-style list (its files list is a Vue
panel): its "Upload Files" reads h2 "Upload Files", h2 "Files", and its
"Details" has no level 4.

## Cause

`lib/pkp/templates/controllers/grid/gridHeader.tpl` writes the title of
every legacy grid as a fixed `<h4>`, whatever page or section the grid
is loaded into (line 13). A heading's level has to follow the heading
of the section it sits in, and the grid has no way to learn it: the
page that loads a grid passes only the grid's data arguments.

The wizard's step sections each open with `<h2>{{ section.name }}</h2>`
(`lib/pkp/templates/submission/wizard.tpl`). Two apps load a legacy
grid straight into such a section: OPS's `templates/submission/galleys.tpl`
(`PreprintGalleyGridHandler`, title "Files", in the "Upload Files"
section added by `APP\pages\submission\SubmissionHandler::getFilesStep()`)
and OMP's `templates/submission/chapters.tpl`
(`ChapterGridHandler`, title "Chapters", in the "Chapters" section of
"Details", added by `APP\pages\submission\SubmissionHandler::getDetailsStep()`).
So a level 4 follows a level 2.

Other screens where a grid's fixed level 4 skips a level:

- OMP's editorial workflow, "Chapters": the same chapters grid under the
  workflow's level-2 "Publication: Chapters" heading (on screen); the
  "Publication Formats" and the representatives lists load their grids
  the same way, through ui-library's `GridWrapper` (code).
- The Tasks window's grid (`pkp/pkp-lib#9342`; code).
- Settings pages that load grids into tabs under the page's level-1
  heading, such as Settings › Workflow › "Components" (on screen).

Where a grid sits under a level-3 heading, level 4 is right today: the
editor's "Edit Review" window puts the files grid under its level-3
"Files To Be Reviewed" heading
(`lib/pkp/templates/controllers/grid/users/reviewer/form/editReviewForm.tpl`;
code).

## Proposed fix

Let the page that loads a grid say the level of its title's heading.
The fix for `pkp/pkp-lib#9358`, not merged yet, does the same for the
wizard's Vue lists: `pkp/ui-library#1039` adds a `headingLevel` prop to
the Contributors, Submission Files and Reviewer Suggestions list panels
(`ListPanel` already has one), and `pkp/pkp-lib#13673` sets it to `h3`
in `wizard.tpl`.

In `PKP\controllers\grid\GridHandler`, the grid gets a heading level,
default 4, with a getter and a setter. `initialize()` sets it from an
optional `headingLevel` request argument (2 to 6). `setUrls()` adds the
level to `fetchGridUrl` alone, so a grid redrawn whole keeps it; rows
fetched on their own do not render the header. `CategoryGridHandler::setUrls()`
calls the parent, so the chapters grid gets it too. `gridHeader.tpl`
writes `<h{$grid->getHeadingLevel()}>`. Every other grid, and every
listbuilder (`templates/controllers/listbuilder/listbuilder.tpl` also
includes `gridHeader.tpl`), keeps level 4. The two wizard templates then
ask for level 3:

```diff
-{capture assign=galleysGridUrl}{url … op="fetchGrid" submissionId=$submission->getId() publicationId=$submission->getCurrentPublication()->getId() escape=false}{/capture}
+{capture assign=galleysGridUrl}{url … op="fetchGrid" submissionId=$submission->getId() publicationId=$submission->getCurrentPublication()->getId() headingLevel=3 escape=false}{/capture}
```

The full diffs: [fix-omp.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/wizard-grid-heading-skips-level/fix-omp.diff)
and [fix-ops.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/wizard-grid-heading-skips-level/fix-ops.diff)
(the same pkp-lib part, then each app's template). Tried on `main`: with
it, OPS's "Upload Files" reads h2 "Upload Files", h3 "Files" and OMP's
"Details" h2 "Chapters", h3 "Chapters"; the same chapters grid in OMP's
workflow and the "Components" grid in Settings › Workflow keep their
`<h4>`, with the fix in and out.

**Alternatives**:

- `<h3>` for every grid in `gridHeader.tpl`: one line, and right under
  the wizard's and the workflow's level-2 headings, but a grid under a
  level-3 heading ("Edit Review") would then sit beside it rather than
  under it, and grids under a level-1 heading would still skip.
- Leave out the grid's own title in the wizard, since the section
  heading names it: OMP's double "Chapters" goes, but OPS's list loses
  its "Files" label, and the grid still needs a switch from the page.
- Replace the two grids with Vue components, as the workflow already
  did for galleys: the direction of `pkp/pkp-lib#12826` (remove grid
  code), and much larger.

**What goes with it**:

- The same argument from OMP's workflow `ChapterManager`,
  `PublicationFormatManager` and `RepresentativeManager` (ui-library,
  `GridWrapper` params) would fix the workflow's lists; left out here.
- Backport: the pkp-lib part applies to 3.5 and 3.4 as written; their
  two app templates still name the router `$smarty.const.ROUTE_COMPONENT`,
  so `headingLevel=3` is added there by hand. On 3.3 the change goes
  into the `.inc.php` classes, and the older wizard's
  `ops/templates/submission/form/step2.tpl` and
  `omp/templates/submission/form/step3.tpl` ask for level 2.
- Guard: a heading-order check of the wizard's steps in the e2e suite
  (a **Planned** item in U21).

Medium: a few lines in pkp-lib's `GridHandler` and grid header plus one
argument in each of two apps, so three repositories; nothing stored
changes.

## Evidence

- Kept script: `shared/playwright/checks/issues/wizard-grid-heading-skips-level/walk.js`
  (helpers in `lib.js` beside it). It takes the Steps on OJS, OMP and
  OPS and reads the heading list from Chromium's accessibility tree,
  with the markup behind each heading. Run on `main`:
  `npm run fleet-prep -- --feature issues-ir1209a --dataset 1 --reset`, then
  `PROBE_FEATURE=issues-ir1209a PROBE_AGENT=ir1209a node bin/probe.js all shared/playwright/checks/issues/wizard-grid-heading-skips-level/walk.js`;
  on 3.5 the same with `PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35` and
  the feature `issues-ir1209a-3_5`. `MODE=nb` runs the neighbour check
  alone.
- Walked 2026-12-09 on PKP's default test dataset (pkp/datasets
  `4442b7e2`, 2026-12-08), PostgreSQL, PHP 8.3. Tips: `main` OJS
  `a57f39a5c9`, OMP `7f411086e`, OPS `309f8eef78`, lib/pkp `ec9b4fe8c2`,
  ui-library `33d2f897`; `stable-3_5_0` OJS `de74352074`, OMP
  `f9910f58e`, OPS `d32fe2c0b1`, lib/pkp `ce61febf00`, ui-library
  `da8eeb50`. Both versions showed the Observed lists; the walks
  recorded no server error and no page error.
- Code reads. 3.5: `gridHeader.tpl` `<h4>`, `wizard.tpl`'s section
  `<h2>`, `galleys.tpl` and `chapters.tpl` as on `main`. 3.4
  (`upstream/stable-3_4_0` OMP `a8de4e90f`, OPS `145015da42`; lib/pkp
  `origin/stable-3_4_0` `c0bff44f51`): the same four templates, and the
  chapters section and galleys section in each app's
  `SubmissionHandler`. 3.3 (`upstream/stable-3_3_0` in the `main` app
  checkouts, OMP `d63a38982` and OPS `38428a2f62`, 2026-12-08; lib/pkp
  `origin/stable-3_3_0` `1b0700cb7f`; the two step templates and
  `gridHeader.tpl` are identical at the older tips OMP `3dac4736c` and
  OPS `d9d32f946c`): the older wizard's step pages (`submission/form/index.tpl`'s
  `<h1>`, OPS `step2.tpl`'s galley grid "Galleys", OMP `step3.tpl`'s
  chapters grid) put the grid's `<h4>` straight under the level-1 page
  heading; the steps there differ and were not walked.
- Introduced: `git blame` on `gridHeader.tpl` line 13 gives
  `93e25388d3` (2015-08-05, indentation only), then `6f68fc9819`
  ("Manual rebase of Nate's header_ui branch", Alec Smecher, in
  `pkp/pkp-lib#640`, "Merge Nate's UI rewrite into master"), which
  turned the grid header's fixed `<h3>` into a fixed `<h4>`. The wizard
  placed these grids under its level-2 section headings with
  `pkp/pkp-lib#7191` (pkp-lib `e79fc21e20`, PR `pkp/pkp-lib#8495`,
  2022; OPS `8fd2c6d834`, OMP `a46e881a3`). The skip needs both, and
  the older wizard skipped from level 1 already, so no single change
  is named.
- WCAG: no success criterion requires heading levels in sequence;
  sequential levels are advised in technique G141 (for 1.3.1 Info and
  Relationships and 2.4.10 Section Headings, AAA) and checked by axe's
  best-practice rule `heading-order`. The campaign's pkp-lib triage
  read `pkp/pkp-lib#9342`, the same fixed level on the Tasks window, as
  an enhancement on that ground; pkp labels it `a11y:bug`. The severity
  here is low either way.
- Fix trial, `main`, OMP and OPS: `node bin/try-fix.js apply shared/playwright/checks/issues/wizard-grid-heading-skips-level/fix-<app>.diff <app>`
  for each app, a fleet reset, the walk (`PROBE_RUN=fix`) and the
  neighbour (`MODE=nb PROBE_RUN=nb-in`), then `revert`, a reset and
  `MODE=nb PROBE_RUN=nb-out`. The neighbour, read the same with the fix
  in and out: OMP book 4's workflow "Chapters", h1 "Beaty et al.", h2
  "Publication: Chapters", h4 "Chapters"; Settings › Workflow ›
  "Components", h1 "Workflow Settings", h4 "Monograph Components" (OMP)
  and "Preprint Components" (OPS). No server or page error in any run.
- Upstream search 2026-12-09 (pkp/pkp-lib, pkp/omp, pkp/ops,
  pkp/ui-library; by the symptom's words, then `gridHeader`): only
  `pkp/pkp-lib#9342` (the Tasks window), `pkp/pkp-lib#12826` (remove grid
  code, no mention of headings) and the `pkp/pkp-lib#9358` PRs, which
  leave these two grids alone at the developer's request.
- Unverified: that a grid refreshed after "Add File" (OPS) or "Add
  Chapter" (OMP) keeps level 3 with the fix (the diff carries the level
  in the grid's `fetchGridUrl` for that; no such refresh was walked).
