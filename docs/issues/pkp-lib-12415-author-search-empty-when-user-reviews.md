# Section editors and assistants who ever had a review request find no submission by author name

- **Severity** medium
- **Effort** small
- **Kind** regression
- **Affects**
  - main: OJS, OMP
  - 3.5: OJS, OMP
  - 3.4: OJS, OMP (code)
  - 3.3: none (code; its search never withheld author names)
- **Introduced** `pkp/pkp-lib#7560` (no PR; committed to `main`) · [0be8e2eacc](https://github.com/pkp/pkp-lib/commit/0be8e2eacc6b4944fd724340d9fbde5bb4be483f) · 2021-12-29 · Alec Smecher (asmecher); narrowed to today's form by `pkp/pkp-lib#8912` for `pkp/pkp-lib#8710` · [1d49d30e97](https://github.com/pkp/pkp-lib/commit/1d49d30e97194d4f1d4041aaf4a6e96458c582d0) · 2023-04-12 · Jonas Raoni Soares da Silva (jonasraoni)
- **Upstream** pkp/pkp-lib#12415 (open), this report's origin; fix in PR pkp/pkp-lib#12416 (open, against `stable-3_4_0`), not yet in main; pkp/pkp-lib#9989 (closed as a duplicate), the same fault reported on 3.4; pkp/pkp-lib#2824 (open), the wider wish that reviewers under single-anonymous or open review may search by author name, which the PR's change also grants
- **Tracked in** [`docs/tracking/pkp-lib-triage.md`](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), the row for pkp/pkp-lib#12415
- **Checked** 2026-12-11, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

A section editor or an assistant (copyeditor, layout editor,
proofreader) who has ever had a review request finds nothing when they
search their submissions by an author's name. The search answers
"Search Results (0)" and "No Items" with no error, although the
submission is in their "Assigned to me" list with that name on its
row, and a colleague on the same submission finds it by that name.

Every review request the user ever had counts: in any journal or press
of the site, and declined, cancelled and completed ones too. So author
search stays broken for that user from their first review request on.

Managers and administrators are hit only when they search inside
"Assigned to me" with the box above the list after having had a review
request; their side-menu search of the whole journal is not affected.

## Impact

- **Lost**: time. A search that should find a submission says there is
  none.
- **Who**: section editors and assistants who are also asked to review
  for their journal or press, and reviewers later given an editorial
  role (the case reported from a live journal in pkp/pkp-lib#9989).
- **Way round**: search by a title word or the submission's ID, or read
  through "Assigned to me".

Medium: it misleads with no way to tell why, but there is a way round
on screen. It would be high if no other search found the submission.

## Steps to reproduce

Preconditions: PKP's default test dataset for `main`, OJS. Nothing is
created. In it, Stephen Hellier (`shellier`) is the Layout Editor on
submission 9, "Hansen & Pinto: Reason Reclaimed" by Fabio Paglieri,
and on submission 15, and has a review request (not responded) on
submission 20. Sarah Vogt (`svogt`) is the Copyeditor on submission 9
and has no review request. [OMP: Graham Cox (`gcox`), Layout Editor on
book 4, "How Canadians Communicate" by Bart Beaty, with a review
request on book 18; Maria Fritz (`mfritz`), Copyeditor on book 4; the
phrases "Canadians" and "Beaty".]

1. Sign in as `shellier`.
2. Open Submissions: the Editor Dashboard opens on "Assigned to me
   (2)", listing submissions 15 and 9. Row 9 reads "Paglieri — Hansen &
   Pinto: Reason Reclaimed".
3. In the side menu's "Search submissions" box type "Hansen" and press
   Enter. [3.5: the box above the list, "Search submissions, ID,
   authors, keywords, etc.", on "Assigned to me".]
4. In the same box type "Paglieri" instead and press Enter.
5. Sign out, sign in as `svogt`, open Submissions, and search
   "Paglieri" the same way.

**Expected**: step 3 shows "Search Results (1)" with submission 9, and
so do steps 4 and 5: the box promises "authors", and both users work
on submission 9 with its author's name on screen.

**Observed**: step 3 shows "Search Results (1)" with submission 9.
Step 4 shows "Search Results (0)" and a single "No Items" row; the
browser's request answers 200 with no items:

```
GET /index.php/publicknowledge/api/v1/_submissions/assigned?searchPhrase=Paglieri&assignedWithRoles[]=1&assignedWithRoles[]=16&assignedWithRoles[]=17&assignedWithRoles[]=4097&offset=0&count=30&page=1&perPage=30
200, "itemsMax": 0
```

Step 5 shows "Search Results (1)" with submission 9 for `svogt`. On
OMP, `gcox` finds book 4 by "Canadians" and not by "Beaty", and
`mfritz` finds it by "Beaty". On 3.5 the list's box gives the same
answers, with the heading "Assigned to me (0)" at step 4.

## Cause

`PKP\submission\Collector::getQueryBuilder()`
(`lib/pkp/classes/submission/Collector.php`, the "Search phrase"
block) decides once for the whole query, not per submission, whether
to withhold author-name matches. When `assignedTo` is set, it
left-joins a one-row subquery, `any_assignment`, that asks only
whether the user has any row at all in `review_assignments`. It
filters by no submission, context or review method, and keeps
declined, cancelled and completed requests.

The subquery that matches author names then drops given-name and
family-name matches on every submission whenever that row exists:
`->whereNull('any_assignment.value')->orWhereNotIn('aus.setting_name', [GIVENNAME, FAMILYNAME])`.
The comment above it states the purpose, "Don't permit reviewers to
search on author names": a reviewer must not learn who wrote a
submission under anonymous review. That is a fact about a submission
the user reviews, not about the user. The code that withholds author
data from the API today decides per submission and per review method
(`AnonymizeData::submissionsToAnonymizeByAuthor()`,
`EditorialTask::anonymizeAuthors()`).

3.3 never withheld author names here. In its
`PKPSubmissionQueryBuilder::getQuery()` the `whereNull('ra.reviewer_id')`
follows the chain title OR given name OR family name OR ORCID inside
one closure, so it binds to the ORCID clause only. Author names
matched for everyone.

The 3.4 rewrite brought the fault in two steps:

- `0be8e2eacc` (`pkp/pkp-lib#7560`, "Fix isAssigned handling") moved
  the check into the author subquery as
  `leftJoin('review_assignments AS ra', …)->whereIn('ra.reviewer_id', $this->assignedTo)->whereNull('ra.reviewer_id')`.
  That condition can never hold, so no user with `assignedTo` set
  matched any author name or ORCID. 3.4.0-0 to 3.4.0-2 shipped this.
- `1d49d30e97` (`pkp/pkp-lib#8710`, a rework of the search for speed
  and OR matching) replaced it with today's global `any_assignment`
  flag. Users with no review request at all could search author names
  again; those with one still cannot. 3.4.0-3 onward ship this.

These requests set `assignedTo` to the current user:

- `PKPBackendSubmissionsController::assigned()` (`_submissions/assigned`):
  "Assigned to me" for every user; for section editors and assistants
  also "Active submissions", the stage views and the side-menu search
  (`Repository::getSearchView()`).
- `PKPBackendSubmissionsController::reviews()` (`_submissions/reviews`):
  for section editors and assistants, the review views ("Needs
  reviews", "Awaiting reviews", "Reviews submitted", "Reviews overdue",
  "Revisions requested", "Revisions submitted").
- `PKPSubmissionController::getMany()` (`GET /submissions`): for every
  user who is not a manager or administrator.

The reach, each marked as seen:

- Assistants (layout editor, copyeditor), side-menu search on `main`
  and the list's box on 3.5, OJS and OMP: on screen.
- Section editors, on the same requests: in the code.
- Managers and administrators searching inside "Assigned to me" with
  the list's box: in the code. Their side-menu search does not set
  `assignedTo`.
- Authors on "My Submissions as Author", and REST API clients without
  a manager role: in the code.
- Title, abstract, keyword, ORCID and ID matches are not withheld: the
  title on screen, the rest in the code.
- 3.5 and 3.4 have a second copy of the check on the search index
  (`submission_search_objects` rows of type author), gated by the same
  flag: in the code. `main` no longer searches the index here.
- OPS has no review requests, so the flag never holds there: in the
  code.

## Proposed fix

Take pkp/pkp-lib#12416's change. It drops the `any_assignment` join
and withholds a given-name or family-name match only on a submission
where the user has a double-anonymous review and no stage assignment.
The PR is written against `stable-3_4_0`. Cut to the author subquery
and moved onto `main`'s code it is
[`fix.diff`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/author-search-empty-when-user-reviews/fix.diff),
one file. The import and the user IDs replace the join:

```php
use PKP\submission\reviewAssignment\ReviewAssignment;
// …in getQueryBuilder(), "Search phrase", in place of the any_assignment join:
$assignedToIds = !empty($this->assignedTo) && !$this->isUnassigned
    ? (array) $this->assignedTo
    : [];
// …in the author subquery, in place of the any_assignment condition:
// Don't permit double-blind reviewers to search on author names
->when(!empty($assignedToIds), fn (Builder $q) => $q->where(fn (Builder $q) => $q
    ->whereNotIn('aus.setting_name', [Identity::IDENTITY_SETTING_GIVENNAME, Identity::IDENTITY_SETTING_FAMILYNAME])
    ->orWhereExists(fn (Builder $q) => $q->from('stage_assignments', 'sa_search2')
        ->whereColumn('sa_search2.submission_id', '=', 'p.submission_id')
        ->whereIn('sa_search2.user_id', $assignedToIds))
    ->orWhereNotExists(fn (Builder $q) => $q->from('review_assignments', 'ra_search2')
        ->whereColumn('ra_search2.submission_id', '=', 'p.submission_id')
        ->whereIn('ra_search2.reviewer_id', $assignedToIds)
        ->where('ra_search2.review_method', '=', ReviewAssignment::SUBMISSION_REVIEW_METHOD_DOUBLEANONYMOUS))))
```

Tried on `main`, OJS and OMP. With the change in, `shellier` finds
submission 9 by "Paglieri" and `gcox` finds book 4 by "Beaty". What it
must leave alone stays the same with the change in and out: `svogt`
and `mfritz`, who have no review request, find the same submission by
the author's name, and the title searches give the same one result.

The change fixes the one query every caller shares, and it decides per
submission. Its two allowances are the ones proposed on the issue: a
user assigned to the submission's workflow sees its authors anyway,
and so does a reviewer under single-anonymous or open review.

**Alternatives**

- Withhold author matches on every submission the user reviews,
  whatever the method: it also fixes the Steps, but keeps withholding
  names that single-anonymous and open reviewers are shown.
- Exempt editorial roles from the check: the flag would still count
  every review request the user ever had, so a reviewer's own search
  through the REST API stays wrong.

**What goes with it**

- Declined and cancelled requests: the change still withholds names
  for a double-anonymous request the user declined or that was
  cancelled, as `AnonymizeData` and `EditorialTask::anonymizeAuthors()`
  do. That is the cautious choice, because the review request email
  ("The submission's title and abstract are below") has already shown
  the submission to that user.
- The stage-assignment allowance is wider than both
  `AnonymizeData::submissionsToAnonymizeByAuthor()` and
  `EditorialTask::anonymizeAuthors()`. They hide author data from a
  double-anonymous reviewer of a submission even when that user is also
  assigned to its workflow. The difference shows only for a user who
  holds both on the same submission. The team decides which rule all
  three follow.
- Backport: on 3.5 and 3.4, the search-index check
  (`orWhereExists` on `submission_search_objects` as `sso`) needs the
  same two clauses, matched on `sso.submission_id` instead of
  `p.submission_id`, in place of `whereNull('any_assignment.value')`
  beside `sso.type != SUBMISSION_SEARCH_AUTHOR`. The PR does exactly
  this on 3.4.
- Tests: `lib/pkp/tests` has no test of the Collector's search query.
  Add a database-backed test of `getQueryBuilder()` / `getMany()` with
  a search phrase and `assignedTo`. The user edits submission A and
  has a double-anonymous review on submission B. A must be found by
  its author's name and B must not. Add an e2e scenario on the
  dashboard's search too (spec U23, Rules 6 and 7).

Small: one query in one shared class, with a new test; no stored data
changes.

## Evidence

- Kept script:
  [`shared/playwright/checks/issues/author-search-empty-when-user-reviews/walk.js`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/author-search-empty-when-user-reviews/walk.js)
  (helpers in `lib.js` beside it). It takes the Steps on OJS and OMP
  on a fresh load of the default dataset:
  `PROBE_FEATURE=issues-lt11a PROBE_AGENT=lt11a node bin/probe.js all shared/playwright/checks/issues/author-search-empty-when-user-reviews/walk.js`,
  with `PKP_E2E_LINE=stable-3_5_0` in front on 3.5. The change was
  tried with `node bin/try-fix.js apply …/fix.diff ojs omp`, the same
  walk, and `revert`.
- Also checked with the change in and out: `shellier` and `gcox`
  searching "Zedd", the author of the submission each reviews, find
  nothing either way (`LT11A_MODE=nb`). This shows only that the change
  adds no submission to their lists. The dashboard never lists a
  submission the user only reviews, so the search does not reach the
  case the change still refuses.
- Tips: `main` OJS b1ec034783, OMP 49428969e, pkp-lib 8b5643375d,
  ui-library 964319d1; `stable-3_5_0` OJS de74352074, OMP f9910f58e,
  pkp-lib ce61febf00, ui-library da8eeb50; `stable-3_4_0` OJS
  792fe5d38b, OMP a8de4e90f, pkp-lib c0bff44f51; `stable-3_3_0` OJS
  8c435cf489, pkp-lib 1b0700cb7f. Datasets: pkp/datasets 3369007d
  (2026-12-10), PostgreSQL. The fault is in query logic, not a
  database-specific construct; MySQL not checked.
- Code reads: `main` and 3.5 `classes/submission/Collector.php`
  (`getQueryBuilder()`, the search block), `Repository::getDashboardViews()`
  and `getSearchView()`, `PKPBackendSubmissionsController::assigned()`
  and `reviews()`, `PKPSubmissionController::getMany()`, `AnonymizeData`,
  `EditorialTask::anonymizeAuthors()`. 3.4: `classes/submission/Collector.php`
  on `origin/stable-3_4_0` (the same flag, both checks; f8d67f86a2,
  the 3.4 copy of 1d49d30e97 through `pkp/pkp-lib#9258`, first in tag
  `3_4_0-3`). 3.3:
  `classes/services/queryBuilders/PKPSubmissionQueryBuilder.inc.php`
  on `origin/stable-3_3_0`, the search-phrase block.
- Introduced, trace: blame of the `whereNull('any_assignment.value')`
  line gives 4155f5be39 (`pkp/pkp-lib#13080`, a reformat), then
  1d49d30e97 (PR 8912). Blame at its parent gives 6ae9f94a20
  (`pkp/pkp-lib#8710`, 2023-04-11), which let ORCID matches through on
  submissions the user reviews, and before it 0be8e2eacc. Before
  0be8e2eacc, the 3.4 development code applied `whereNull('ra.reviewer_id')`
  to the outer query, where `ra` exists only in a subquery, so it
  failed whenever an assigned user searched; that code was never
  released. 0be8e2eacc has no PR (GitHub lists none; it is on `main`'s
  first-parent line). Tags `3_4_0-0` to `3_4_0-2` contain 0be8e2eacc
  and not f8d67f86a2.
- Not walked: OPS (no review requests), section editors and managers
  (the dataset has none with a review request; the requests and query
  are the same as for the assistants walked), the REST API and the
  author's list, 3.4 and 3.3 (by the team's choice).
- Unverified: the case the change still refuses (a double-anonymous
  reviewer of that very submission with no stage assignment on it) is
  read in the code only. The dataset's review requests in question are
  all double-anonymous and not responded. A declined, cancelled or
  completed request, or one in another context, is read in the code
  only: the subquery filters none of them.
