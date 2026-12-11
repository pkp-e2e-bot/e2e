# Editors and assistants with any review request find none of their submissions by author name

- **Severity** medium
- **Effort** small
- **Kind** regression
- **Affects**
  - main: OJS, OMP
  - 3.5: OJS, OMP
  - 3.4: OJS, OMP (code)
  - 3.3: none (code; the guard applied to the reviewed submission only)
- **Introduced** `pkp/pkp-lib#8912` for `pkp/pkp-lib#8710` · [1d49d30e97](https://github.com/pkp/pkp-lib/commit/1d49d30e97194d4f1d4041aaf4a6e96458c582d0) · 2023-04-12 · Jonas Raoni Soares da Silva (jonasraoni)
- **Upstream** pkp/pkp-lib#12415 (open), this report's origin; fix in PR pkp/pkp-lib#12416 (open, against `stable-3_4_0`), not yet in main; pkp/pkp-lib#9989 (closed as a duplicate), the same fault reported on 3.4; pkp/pkp-lib#2824 (open), covering the wider wish that reviewers under single-anonymous or open review may search by author name
- **Tracked in** [`docs/tracking/pkp-lib-triage.md`](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), the row for pkp/pkp-lib#12415
- **Checked** 2026-12-11, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

A section editor or an assistant (copyeditor, layout editor,
proofreader) who has ever had a review request finds nothing when they
search their submissions by an author's name. The search answers
"Search Results (0)" and "No Items", although the submission is in
their "Assigned to me" list with that name on its row, and a colleague
on the same submission finds it by the same name.

No error shows: the answer reads as if no submission of theirs had
that author. A word of the title or the submission's ID still finds it.

Any review request counts: in any journal or press of the site,
declined, cancelled and completed ones included, so once a user has
been asked to review, author search stays broken for them from then
on. Managers and administrators searching the whole journal are not
affected.

## Impact

- **Lost**: time. A search that should find a submission says there is
  none, with no hint why.
- **Who**: section editors and assistants who have ever had a review
  request; in the default test data three of the journal's assistants
  and three of the press's are such users.
- **Way round**: search by a title word or the ID, or read through
  "Assigned to me".

Medium: an everyday lookup gives an empty answer silently to every
editor or assistant who has ever reviewed, but a title or ID search
finds the same submission. It would be high if no other search found
it.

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
block) decides whether to withhold author-name matches from the user
once for the whole query, not per submission. When `assignedTo` is
set, it left-joins a one-row subquery, `any_assignment`, that asks only
whether the user has any row at all in `review_assignments`: no
submission, context, review method, or declined, cancelled or
completed filter.

The author branch then drops given-name and family-name matches on
every submission whenever that row exists:
`->whereNull('any_assignment.value')->orWhereNotIn('aus.setting_name', [GIVENNAME, FAMILYNAME])`.
The guard's own comment states its purpose, "Don't permit reviewers to
search on author names": a reviewer must not learn who wrote a
submission under anonymous review. That is a fact about one submission
the user reviews, not about the user. 3.3's `PKPSubmissionQueryBuilder`
joined `review_assignments` per submission (declined and cancelled
ones left out) and withheld matches only on those. The code that
withholds author data from the API today decides per submission and
per review method too (`AnonymizeData::submissionsToAnonymizeByAuthor()`,
`EditorialTask::anonymizeAuthors()`).

`1d49d30e97` (`pkp/pkp-lib#8710`, which reworked the search for speed
and OR matching) brought the global `any_assignment` flag in, replacing
a per-submission join that matched nothing at all.

`assignedTo([user])` is set by
`PKPBackendSubmissionsController::assigned()`, the `_submissions/assigned`
request behind "Assigned to me" for everyone and behind every view and
the side-menu search of section editors and assistants
(`Repository::getSearchView()`), and by `PKPSubmissionController::getMany()`
for any user who is not a manager or administrator. The reach:

- Assistants (layout editor, copyeditor) on the side-menu search of
  `main` and the list's search box of 3.5: on screen, OJS and OMP.
- Section editors, the same requests: in the code (the issue's own
  report is a section editor).
- Managers and administrators searching inside "Assigned to me" with
  the list's box: in the code; their side-menu search does not set
  `assignedTo`.
- Authors on "My Submissions as Author" and REST API clients calling
  `GET /submissions?searchPhrase=` without a manager role: in the code.
- Title, abstract, keyword, ORCID and ID matches are not withheld: on
  screen for the title.
- 3.5 and 3.4 carry a second copy of the guard on the search index
  (`submission_search_objects` rows of type author), gated by the same
  flag: in the code. `main` no longer searches the index here.
- OPS: no review assignments, so the flag never holds: in the code.

## Proposed fix

Take pkp/pkp-lib#12416's change: drop the `any_assignment` join and
withhold a given-name or family-name match only on a submission where
the user has a double-anonymous review and no stage assignment. Its
diff is written against `stable-3_4_0`; cut to the author-name branch
and moved onto `main`'s code it is
[`fix.diff`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/author-search-empty-when-user-reviews/fix.diff),
one file:

```php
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

Tried on `main`, OJS and OMP: with it the Steps show Expected (`shellier`
finds submission 9 by "Paglieri", `gcox` book 4 by "Beaty"), and the
same users' search for "Zedd", the author of the submission each
reviews under double-anonymous review, still finds nothing, with the
fix in and out.

It keeps the guard's intent and puts it where the rule lives, in the
one query every caller shares, decided per submission as
`EditorialTask::anonymizeAuthors()` does. Its two allowances are the
ones proposed on the issue: a user assigned to the submission's
workflow sees its authors anyway, and a reviewer under
single-anonymous or open review sees them too.

**Alternatives**

- 3.3's rule, withholding author matches on any submission the user
  reviews whatever the method: also fixes the Steps, but keeps
  withholding names that single-anonymous and open reviewers are shown.
- Exempting editorial roles from the guard: the flag would still read
  every review request the user ever had, so a reviewer-only search
  (the REST API) stays wrong.

**What goes with it**

- The stage-assignment allowance is wider than
  `AnonymizeData::submissionsToAnonymizeByAuthor()`, which hides
  author data from a double-anonymous reviewer of a submission even
  when they are also assigned to its workflow; it differs only for a
  user who is both on one submission. The team decides which rule both
  should follow.
- Backport: 3.5 and 3.4 need the same change on the search-index guard
  too, as the pull request does on 3.4.
- The guard: a unit test of `Collector::searchPhrase()` with a user who
  edits submission A and reviews submission B (double-anonymous), A
  found by its author's name and B not; and an e2e scenario on the
  dashboard's search (spec U23, Rules 6 and 7).

Small: one query in one shared class, following the per-submission
check the code base already uses, with its unit test; no stored data
changes.

## Evidence

- Kept script:
  [`shared/playwright/checks/issues/author-search-empty-when-user-reviews/walk.js`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/author-search-empty-when-user-reviews/walk.js)
  (helpers in `lib.js` beside it). It takes the Steps on OJS and OMP
  on a fresh load of the default dataset: `npm run fleet-prep -- --feature issues-lt11a --dataset 1 --reset`,
  then `PROBE_FEATURE=issues-lt11a PROBE_AGENT=lt11a node bin/probe.js all shared/playwright/checks/issues/author-search-empty-when-user-reviews/walk.js`;
  with `PKP_E2E_LINE=stable-3_5_0` (feature `issues-lt11a-3_5`) on 3.5.
  `LT11A_MODE=nb` runs the neighbour check alone.
- Fix trial: `node bin/try-fix.js apply …/fix.diff ojs omp`, the walk,
  then the neighbour with the fix in and, after `revert`, out.
- Tips: `main` OJS b1ec034783, OMP 49428969e, pkp-lib 8b5643375d,
  ui-library 964319d1; `stable-3_5_0` OJS de74352074, OMP f9910f58e,
  pkp-lib ce61febf00, ui-library da8eeb50; `stable-3_4_0` OJS
  792fe5d38b, OMP a8de4e90f, pkp-lib c0bff44f51; `stable-3_3_0` OJS
  8c435cf489, pkp-lib 1b0700cb7f. Datasets: pkp/datasets 3369007d
  (2026-12-10), PostgreSQL. The fault is in query logic, not in a
  database-specific construct; MySQL not checked.
- Code reads: `main` and 3.5 `classes/submission/Collector.php`
  (`getQueryBuilder()`, the search block), `Repository::getDashboardViews()`
  and `getSearchView()`, `PKPBackendSubmissionsController::assigned()`,
  `PKPSubmissionController::getMany()`, `AnonymizeData`; 3.4
  `classes/submission/Collector.php` on `origin/stable-3_4_0` (the
  same flag, both guards; brought in by f8d67f86a2, the 3.4 copy of
  1d49d30e97 through `pkp/pkp-lib#9258`); 3.3
  `classes/services/queryBuilders/PKPSubmissionQueryBuilder.inc.php`
  on `origin/stable-3_3_0` (the per-submission join).
- Introduced, trace: blame of the `whereNull('any_assignment.value')`
  line gives 4155f5be39 (`pkp/pkp-lib#13080`, a reformat when keyword
  search became AND), then 1d49d30e97; its PR from the GitHub API's
  `commits/<sha>/pulls`. Before it, 0be8e2eacc (`pkp/pkp-lib#7560`,
  2021-12-29) had moved 3.3's per-submission guard into the author
  subquery in a form that matched no author name for any user with
  `assignedTo` set; 3.4.0-0 and 3.4.0-1 shipped that form.
- Not walked: OPS (no review assignments), section editors and
  managers (the dataset has none with a review request; the same
  request and query as the assistants walked), the REST API and the
  author's list, 3.4 and 3.3 (by the team's choice).
- Unverified: the fix's remaining refusal (a double-anonymous reviewer
  of the very submission, with no stage assignment on it) is read in
  the code only: the editorial dashboard lists only submissions the
  user is assigned to in an editorial role, so no screen sends a search
  that reaches it; the neighbour shows the fix lists nothing new.
- Unverified: the dataset's review requests in question are all
  double-anonymous and not responded; a declined, cancelled or
  completed request, or one in another context, is read in the code
  only (the subquery filters none of them).
