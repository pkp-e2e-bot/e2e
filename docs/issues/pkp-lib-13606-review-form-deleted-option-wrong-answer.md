# Editors see another answer than the reviewer chose on a radio or checkbox review-form question that had an option deleted

- **Severity** high
- **Effort** small
- **Kind** regression
- **Affects**
  - main: OJS, OMP
  - 3.5: OJS, OMP (in the XML and PDF downloads)
  - 3.4: none (code; every reader takes the answer as a position)
  - 3.3: none (code; every reader takes the answer as a position)
- **Introduced** the downloads: `pkp/pkp-lib#10226` for `pkp/pkp-lib#9873` · [d5d08a789a](https://github.com/pkp/pkp-lib/commit/d5d08a789a7d2a1b0defe13e643c500b828409b8) · 2024-11-14 · RobA (MrRob100); the Review Details window, on `main` only: `pkp/pkp-lib#13176` for `pkp/pkp-lib#13117` · [b5c86a8cb7](https://github.com/pkp/pkp-lib/commit/b5c86a8cb74d5f3c3a910f58e9e1e62cd659181f) · 2026-08-18 · Taslan Graham (taslangraham)
- **Upstream** pkp/pkp-lib#13606 (open), this report's origin; no pull request names it. pkp/pkp-lib#2477 (open), covering the cause: radio and checkbox answers stored as the option's position
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13606`
- **Checked** 2026-12-09, each branch's tip (the commits in Evidence)
- **Model** claude-mythos-5-2, parts on claude-opus-5-5

## Summary

An editor who opens a review made on a review form is shown other
answers than the reviewer gave, on a "Radio buttons" or "Checkboxes"
question that had one of its response options deleted. On a question
of four options whose second option was deleted, a reviewer who chose
the fourth is shown as having chosen the third, and one who ticked the
third and the fourth is shown as having ticked only the third.

On `main` the Review Details window shows the wrong answers and the
review's XML download carries them. On 3.5 the review window is right,
and the XML and PDF downloads are wrong. Nothing tells the editor, and
the answer the reviewer saved is intact.

The deletion is an ordinary edit: the form editor offers it on every
option, with no warning, until the form is first given to a reviewer,
and again on every copy of a form, which is how a form in use is
changed. A "Drop-down box" question that lost an option reads right.

## Impact

- **Lost**: the reviewer's answer, as the editor reads it. An answer on
  an option listed after the deleted one is shown as the option just
  above the chosen one, and an answer on the option right after the
  deleted one is not shown.
- **Who**: journal or press managers, editors, section or series
  editors and assistants, who read and download reviews. Authors read
  the answers right, in their own "Read Review" and in the reviews
  quoted into decision emails; a wrong answer reaches them only in an
  author's download an editor sends on, and on OJS `main` in the
  published peer reviews (all read in the code).
- **Way round**: on `main`, for a review already in, none in the
  editor's screens. The PDF download fails there on any review made on
  a form, and the right answers show only in the reviews a decision
  email to the author quotes, for the questions "Included in message to
  author" (read in the code). On 3.5 the review window is right. For
  later reviews a manager can "Copy" the form, delete the question in
  the copy, create it again with the options wanted and make the copy
  the active form.

High: on `main` the window an editor reads a review in shows an answer
the reviewer did not give, with nothing to tell it apart, after an edit
the form editor offers freely. That `main` is not released does not
lower it; 3.5 alone, where only the downloads are wrong, would be
medium.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for `main` or for 3.5: OJS or OMP, the
  context `publicknowledge`. The two hold the submissions, users and
  review assignments below with the same ids.
- On OJS, submission 7, "Developing efficacy beliefs in the
  classroom": Aisla McCrae (`amccrae`) has an unanswered review
  request, and Paul Hudson's review (no form) is completed. On OMP,
  submission 16, "A Designer's Log: Case Studies in Instructional
  Design": Al Zacharia (`alzacharia`) has an unanswered request, and
  Adela Gallego's review (no form) is completed.
- On a freshly loaded dataset an XML entry of "Download Review Form"
  works only after a first review PDF has been downloaded (spec U27
  [A49](https://github.com/pkp/e2e/blob/main/docs/specs/U27-reviewer-assignment-and-management.md#a49)),
  so step 7 downloads one.

Steps (OJS; OMP in brackets):

1. Sign in as `dbarnes` (password `dbarnesdbarnes`). Open Settings ›
   Workflow › "Review" › "Review Forms", press "Create Review Form",
   type the Title "lv9d review form" and press "Save".
2. On the form's row press "Edit", open the "Form Items" tab and press
   "Create New Item". Type the Item "lv9d radio", choose the Item type
   "Radio buttons (you can only choose one)", add the response options
   "lv9d Alpha", "lv9d Beta", "lv9d Gamma" and "lv9d Delta" with "Add
   Item", and press "Save". Create a second item the same way: "lv9d
   checkboxes", type "Checkboxes (you can choose one or more)",
   options "lv9d Red", "lv9d Yellow", "lv9d Green" and "lv9d Blue".
3. On the item "lv9d radio" press "Edit", press the red "×" at the end
   of the "lv9d Beta" row under "Response Options", and press "Save".
   Do the same on "lv9d checkboxes" with the "lv9d Yellow" row. Close
   the window.
4. Tick the form's "Active" box and press "OK".
5. Open the submission's workflow
   (`/index.php/publicknowledge/en/dashboard/editorial?workflowSubmissionId=7`,
   16 on OMP). On Aisla McCrae's [Al Zacharia's] row choose "Edit",
   choose "lv9d review form" under "Review Form" and press "OK".
6. Sign in as `amccrae` [`alzacharia`] and open the review
   (`/index.php/publicknowledge/en/reviewer/submission/7`, 16 on OMP).
   Press "Accept Review, Continue to Step #2" (tick the privacy box
   when it shows), then "Continue to Step #3". Choose "lv9d Delta"
   under "lv9d radio", and tick "lv9d Green" and "lv9d Blue" under
   "lv9d checkboxes". On OJS, choose "Accept Submission" under
   "Recommendation" [OMP: the step has no "Recommendation"]. Press
   "Submit Review", then "OK".
7. Sign in as `dbarnes` and open the workflow of step 5. Press "Read
   Review" on Paul Hudson's [Adela Gallego's] row, then "Download
   Review Form" › "Editor Form Shows All Review Sections (PDF)", and
   close the window.
8. Press "Read Review" on Aisla McCrae's [Al Zacharia's] row. The
   "Review Details" window opens [3.5: it is headed "Review:" and the
   submission's title, and shows the reviewer's form read-only].
9. Press "Download Review Form", pick "Editor Form Shows All Review
   Sections (XML)" and open the file.
10. [3.5 only: press "Download Review Form", pick "Editor Form Shows
    All Review Sections (PDF)" and open the file. On `main` this entry
    opens an "Error" window on any review made on a form, a separate
    fault:
    [U27 A55](https://github.com/pkp/e2e/blob/main/docs/issues/U27-A55-review-form-pdf-download-error-window.md).]

**Expected**: in step 8 the window shows "lv9d Delta" under "lv9d
radio" and "lv9d Green" and "lv9d Blue" under "lv9d checkboxes". The
XML file of step 9 reads

```xml
<custom-meta><meta-name>lv9d radio</meta-name><meta-value>lv9d Delta</meta-value></custom-meta>
<custom-meta><meta-name>lv9d checkboxes</meta-name><meta-value>lv9d Green, lv9d Blue</meta-value></custom-meta>
```

and the PDF of step 10 marks the same three options.

**Observed**: in step 8 Review Details shows "lv9d Gamma" under "lv9d
radio" and only "lv9d Green" under "lv9d checkboxes" [3.5: the
read-only form shows "lv9d Delta" chosen and "lv9d Green" and "lv9d
Blue" ticked, as the reviewer left them]. The file of step 9,
`submission_review_7-11.xml` [OMP: `submission_review_16-22.xml`],
reads, on `main` and on 3.5:

```xml
<custom-meta><meta-name>lv9d radio</meta-name><meta-value>lv9d Gamma</meta-value></custom-meta>
<custom-meta><meta-name>lv9d checkboxes</meta-name><meta-value>lv9d Green</meta-value></custom-meta>
```

On 3.5 the PDF of step 10, `submission_review_7-11.pdf` [OMP:
`submission_review_16-22.pdf`], marks "lv9d Gamma" under "lv9d radio"
and only "lv9d Green" under "lv9d checkboxes".

Control: the same steps without the deletions of step 3 show and
download "lv9d Delta" and "lv9d Green, lv9d Blue"; and a "Drop-down
box" question that lost its second option shows and downloads the
option the reviewer chose.

## Cause

The reviewer's form stores a radio or checkbox answer as the option's
position in the list. In
`templates/reviewer/review/reviewFormResponse.tpl` (lib/pkp, lines 38
to 60) each box and button takes
`value=$smarty.foreach.responses.index`, as it has since 2014. A
drop-down on the same form posts the option's key (line 64).

Position and key part ways once an option is deleted.
`ReviewFormElementForm::deleteEntry()`
(`controllers/grid/settings/reviewForms/form/ReviewFormElementForm.php`,
line 192) unsets the option's key, and nothing renumbers the rest.
After step 3 the radio question is stored as
`{"0":"lv9d Alpha","2":"lv9d Gamma","3":"lv9d Delta"}`, and step 6
stores "lv9d Delta" as `2` and the two ticks as `[1,2]`.

The form editor offers that deletion, with no confirmation, for as long
as the form can be edited: `ReviewFormGridRow` gives a form its "Edit"
action only while its complete and incomplete counts are 0, and
`ReviewFormDAO` counts every review assignment on the form that was
not declined. A form is locked from the moment it is first given to a
reviewer, and "Copy" makes an unlocked form with the same items.

The readers that predate 3.5 take the answers as positions, and still
do. The template itself does, for the reviewer's and the author's
read-only copy, and on 3.5 for the editor's review window too.
`ReviewerComments::getReviewFormComments()`
(`classes/mail/traits/ReviewerComments.php`, lines 125 to 126; the
reviews quoted into decision emails) and the Review Report plugin
first renumber the list with `ksort()` and `array_values()`, the fix
of `pkp/pkp-lib#2437` in 2017.

The review download that 3.5 added looks the answer up as a key
instead. `PKPReviewController::generateXML()`
(`api/v1/reviews/PKPReviewController.php`, lines 683 to 693) reads
`getLocalizedPossibleResponses()[$index]`, and
`templates/controllers/grid/users/reviewer/reviewDownload.tpl` (lines
75 to 90) compares the answer with each option's `$key`. In the radio
list key 2 is "lv9d Gamma", so the answer `2` prints as "lv9d Gamma".
In the checkbox list key 2 is "lv9d Green" and key 1 does not exist,
so the tick on "lv9d Blue" (position 2) prints as "lv9d Green" and the
tick on "lv9d Green" (position 1) is dropped.

On `main`, `pkp/pkp-lib#13176` built the Review Details window on the
same reading. `ReviewResource`
(`api/v1/submissions/reviewAssignments/resources/ReviewResource.php`,
lines 170 to 185) gives each option its key as `value`, and the window
prints the option whose value equals the stored answer. On 3.5 the
window drew the reviewer's own template, which is why it reads right
there.

Reach:

- Both XML entries of "Download Review Form": "Editor Form Shows All
  Review Sections" walked on `main` and 3.5, OJS and OMP; "Author-Only
  Sections Displayed" runs the same lines (read in the code).
- Both PDF entries: the editor's entry walked on 3.5. On `main` they
  fail before they print an answer
  ([U27 A55](https://github.com/pkp/e2e/blob/main/docs/issues/U27-A55-review-form-pdf-download-error-window.md)).
- Review Details on `main`: walked, OJS and OMP.
- "Modify Review" on `main` (read in the code): the form is filled
  from the same `ReviewResource`, and `EditReview` checks a posted
  answer with `array_key_exists()`, so an editor's save stores an
  option key where the reviewer's form, the decision emails and the
  Review Report read a position. The activity log entry of the edit
  (`Repository::formatReviewFormElementResponseForLogEntry()`) reads
  keys too.
- The public peer reviews on `main` (read in the code):
  `SubmissionPeerReviewResource::getReviewFormQuestions()`, behind
  `api/v1/peerReviews` and OJS's article page.
- A radio answer on the option right after the deleted one (here
  "lv9d Gamma", position 1) finds no key and reads as no answer (read
  in the code; the tick on "lv9d Green" in the Steps is dropped the
  same way).
- Stored data: the answers are right as positions. A question keeps
  its gap for good, and "Copy" carries it into the new form
  (`ReviewFormGridHandler::copyReviewForm()` inserts each item whole;
  read in the code).
- A question whose stored keys start at 1, as the listing in
  `pkp/pkp-lib#2477` shows from an install of 2017, has every answer
  read one option early by the same lines (read in the code; none
  could be made on screen).

## Proposed fix

A proposal: return the list of a radio or checkbox question keyed by
position from the one accessor every reader uses,
`ReviewFormElement::getLocalizedPossibleResponses()`
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/review-form-deleted-option-wrong-answer/fix.diff)):

```diff
     public function getLocalizedPossibleResponses()
     {
-        return $this->getLocalizedData('possibleResponses');
+        $possibleResponses = $this->getLocalizedData('possibleResponses');
+        if (is_array($possibleResponses) && in_array($this->getElementType(), [self::REVIEW_FORM_ELEMENT_TYPE_CHECKBOXES, self::REVIEW_FORM_ELEMENT_TYPE_RADIO_BUTTONS])) {
+            return array_values($possibleResponses);
+        }
+        return $possibleResponses;
     }
```

It is the `array_values()` that `ReviewerComments::getReviewFormComments()`
and the Review Report plugin each apply for themselves, moved to the
class that knows the question's type. Their `ksort()` is left out
because the stored order already is the key order: `insertEntry()`
appends a new option with `[]`, `deleteEntry()` only unsets one, the
"Response Options" list cannot be reordered, and the reviewer's
template counts positions in that stored order.

Every reader named in the Cause calls this accessor, so each reads
what the reviewer's form wrote, with no change of its own. A
drop-down's list keeps its keys, because its answers are keys. The
form editor and its "Response Options" list read
`getPossibleResponses(null)`, so they keep the stored keys they need
for their rows. A question whose stored keys start at 1
(`pkp/pkp-lib#2477`'s listing) is renumbered from 0 the same way, so
the change corrects it too (read in the code).

Tried on `main`, on OJS and OMP. With the fix, Review Details shows
"lv9d Delta" and "lv9d Green", "lv9d Blue" at step 8, and the XML of
step 9 reads as Expected. It applies as written to 3.5: on 3.5's OJS
it gave the XML and the PDF of step 10 as Expected too. The control
cases read the same with the fix in and out: two questions that never
lost an option, and a drop-down that lost its second one, show and
download the options the reviewer chose.

Read in the code, not tried: "Modify Review" then offers, checks and
saves positions, and the public peer reviews print the option at the
stored position.

**Alternatives**

- Store the option's key for radio buttons and checkboxes, as the
  drop-down does, which is what `pkp/pkp-lib#2477` asks for: change
  the reviewer's template, take the renumbering out of
  `ReviewerComments` and the plugin, and convert the stored answers.
  The readers added since 3.5 would then be right as they are. It
  needs a migration of `review_form_responses` and a plugin release,
  so it is not a change for 3.5; the accessor change does not stand
  in its way.
- Renumber the options when an item is saved (`array_values()` in
  `ReviewFormElementForm::execute()`), with a migration for the items
  already stored, the issue's second option. It stops new gaps, but
  the items already stored need the migration, which the accessor
  change does without.
- Renumber in each reader, the issue's first option. That is six
  places on `main`, and the next reader misses it again, as the
  download did.

**What goes with it**

- No data repair: stored answers are positions and stay valid. The
  one exception is an answer an editor saved through "Modify Review"
  on such a question on `main`, which holds a key; no release has that
  screen.
- On `main`, `ReviewResource` then gives the options of such a
  question the values 0, 1, 2… instead of the stored keys, and
  `EditReview` accepts the same values back (read in the code).
- The activity log draws each entry from the snapshot of options and
  answers it stored when it was written
  (`SubmissionReviewEventLogGridHandler::formatReviewFormOptions()`).
  Entries written after the fix hold positions; entries already
  written keep their keyed snapshot, which reads right on its own.
- The copies of the renumbering in `ReviewerComments` and the Review
  Report plugin become no-ops and can go later.
- The test to add: a unit test of
  `ReviewFormElement::getLocalizedPossibleResponses()` with the lists
  `[0 => 'a', 2 => 'c', 3 => 'd']` and `[1 => 'a', 2 => 'b', 3 => 'c']`
  for each of the three types (lib/pkp has no test for review forms
  yet), and an end-to-end scenario that downloads a review answered on
  a question that lost an option.

Small, for this accessor change: one method in lib/pkp and a unit test.
Storing the option's key instead, as `pkp/pkp-lib#2477` asks, is the
larger alternative above, with its migration.

## Evidence

- Kept script:
  [walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/review-form-deleted-option-wrong-answer/walk.js)
  (helpers in `lib.js` beside it) takes Steps 1 to 9 on OJS and OMP
  and presses the entry of step 10 on every version. It keeps each
  download, and a PDF's first page as a picture, because which options
  a PDF marks is drawn and not text. `MODE=nb` walks the control cases
  alone, which the fix trial uses as its neighbour check (what the fix
  must leave as it is): no option deleted from the two questions, and
  a third question, "lv9d drop-down" ("lv9d One" to "lv9d Four"), with "lv9d
  Two" deleted; the reviewer also chooses "lv9d Four". Run on a
  dataset install:
  `PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/review-form-deleted-option-wrong-answer/walk.js`,
  with `PKP_E2E_LINE=stable-3_5_0` in front for 3.5.
- Where the walk differed from the Steps: on `main` it pressed the PDF
  entry of step 10 as well, which answered 500 with
  `Class "ReviewFormElement" not found` (U27 A55), the only server
  errors of the walks. After the downloads it read the stored options
  and answers from the database. It downloaded the PDF of step 7 first,
  as the precondition on a first review PDF (U27 A49) says, and did not
  try an XML entry without it.
- The Preconditions' ids: submissions 7 (OJS) and 16 (OMP), their
  titles, and the review assignments 10 and 11 (`phudson`, `amccrae`)
  and 21 and 22 (`agallego`, `alzacharia`) are the same in the `main`
  and the `stable-3_5_0` datasets (both loaded from pkp/datasets
  4442b7e2 and read in the database).
- The fix trial: `fix.diff` applied to the app root (OJS, then OMP),
  the walk, the walk with `MODE=nb`, the diff reverted, then `MODE=nb`
  again. On 3.5 the diff was applied to OJS alone and the walk run
  once with it; OMP's 3.5 and the neighbour on 3.5 were not tried.
  "Modify Review" was not pressed, with or without the fix.
- Tips walked (PostgreSQL, PHP 8.3, the dataset of pkp/datasets
  4442b7e2, 2026-12-08, reloaded before each walk): `main` OJS
  67511606bb with pkp-lib fdc4d352a9, OMP adc1dc6a7 with pkp-lib
  35856bd380, ui-library 285b8d8f; `stable-3_5_0` OJS de74352074, OMP
  9728fe15e, pkp-lib ce61febf00, ui-library da8eeb50. The fault does
  not depend on the database.
- 3.5 code: `generateXML()` lines 604 to 614, `reviewDownload.tpl`
  lines 75 to 90.
- `main` code behind Impact and the form editor: `authorReadReview.tpl`
  (the author's "Read Review") includes `reviewFormResponse.tpl`; the
  decision emails' `{$allReviewerComments}` comes from
  `getReviewFormComments()` and holds only items "Included in message
  to author"; the export routes of `PKPReviewController` admit only
  the site admin, managers, section editors and assistants; `ReviewFormGridRow::initialize()`
  and `ReviewFormDAO`'s counts lock a form once it has a review
  assignment not declined (the same on 3.4); the listbuilder's delete
  (`ListbuilderHandler.js`, `deleteItemHandler_`) asks for no
  confirmation, and the walk's deletions met none.
- 3.4 and 3.3 (lib/pkp `origin/stable-3_4_0` c0bff44f51 and
  `origin/stable-3_3_0` 1b0700cb7f; OJS `upstream/` 792fe5d38b and
  51f4b53f37, OMP a8de4e90f and 3dac4736c): d5d08a789a is on neither
  branch. The only readers of a radio or checkbox answer are
  `reviewFormResponse.tpl`, by position, and the import of reviews
  into an email (`ReviewerComments` on 3.4,
  `PKPEditorDecisionHandler` on 3.3), which renumbers the list first.
  The Review Report plugin was read at the commit `main` pins
  (c791ddd) only.
- Introduced: `git blame` on the lookups of `generateXML()` and of
  `reviewDownload.tpl` names d5d08a789a ("download review label
  added", authored 2024-07-01, committed 2024-11-14), which the GitHub
  API's `commits/<sha>/pulls` gives to `pkp/pkp-lib#10226` ("Download
  reviews from modal", merged 2024-11-14, for `pkp/pkp-lib#9873`). Blame on
  `ReviewResource::getReviewFormElementPossibleResponses()`, on
  `EditReview` and on the log formatter names b5c86a8cb7
  (`pkp/pkp-lib#13176`, merged 2026-08-18). The public peer reviews'
  lookup came with 222d16a881 (`pkp/pkp-lib#11922`, 2025-10-15). The
  reviewer's template has posted positions since fb94512f88
  (2014-04-09), and 8ec91ecd0b (`pkp/pkp-lib#2437`, 2017-04-26) made
  the email import read them so.
- Upstream search (2026-12-09; pkp/pkp-lib, pkp/ojs, pkp/omp and
  pkp/ui-library): `pkp/pkp-lib#13606` and `pkp/pkp-lib#2477` are this
  fault. `pkp/pkp-lib#2437` (closed in 2017) is the same mismatch in
  the email import, fixed there; `pkp/pkp-lib#11896` (closed) is about
  options not shown in another language.
- Unverified: a question keyed from 1 (the issue names one from an
  older install; none could be made on screen). The way round for
  later reviews follows from the Cause and was not walked; nor were the
  decision emails and the author's "Read Review" that Impact names. The
  unit test was not written.
- The issue says its authors did not check whether deleting an option
  in the 3.5 form editor still leaves the gap: step 3 does, on `main`
  and on 3.5 (stored keys 0, 2, 3).
- OPS has no review and was not walked.
