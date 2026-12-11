# An editor pressing "Thank Reviewer" for a reviewer whose account is disabled gets an error, and cannot thank them

- **Severity** medium
- **Effort** small
- **Kind** regression
- **Crash** server
- **Affects**
  - main: OJS, OMP
  - 3.5: OJS, OMP
  - 3.4: OJS, OMP (code)
  - 3.3: none (code; a disabled reviewer is still loaded)
- **Introduced** [0976d10eba](https://github.com/pkp/pkp-lib/commit/0976d10eba898f69fb5ab4043bdd5a707bcef132) for `pkp/pkp-lib#7127`, committed directly (no pull request) · 2021-08-27 · Alec Smecher (asmecher)
- **Upstream** pkp/pkp-lib#12781 (open), this report's origin; no pull request names it
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#12781`
- **Checked** 2026-12-11, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

The app fails on the server when an editor presses "Thank Reviewer"
for a reviewer whose account was disabled after they submitted their
review. Instead of the thank-you window, an "Error" dialog says
"An unexpected error has occurred. Please reload the page and try
again.", and the review is never marked as thanked.

No review data is lost: the review and its recommendation stay, and
the editor can record a decision. The only way to thank the reviewer is to
enable the account, thank them, and disable it again.

It happens in journals and presses to every completed review whose
reviewer's account was disabled after the review came in. With the
proposed fix, the review is marked thanked and the disabled account
gets no email.

## Impact

- **Lost**: the review cannot be marked "Reviewer Thanked", and the
  reviewer gets no thank-you. The editor sees a generic error that
  does not say why, and the row's "Thank Reviewer" stays on offer and
  fails at every press.
- **Who**: editors, on the review stage of a submission, whenever a
  reviewer's account has been disabled (an account closed at the
  reviewer's request, for example) after the review came in.
- **Way round**: a manager enables the account in Users & Roles, the
  editor thanks the reviewer, and the manager disables it again, which
  briefly reopens a closed account (the person could sign in
  meanwhile).

Medium: a secondary editorial step fails with a server error, only for
reviewers whose account was disabled, and a way round exists on
screen.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for `main` (OJS; OMP the same with the
  press's names).
- OJS submission 7, "Developing efficacy beliefs in the classroom", is
  in Review, round 1; OMP submission 12, "Connecting ICTs to
  Development", is in Internal review, round 1. In both, Paul Hudson
  (`phudson`) has submitted his review and no editor has confirmed it
  yet.

Steps:

1. Sign in as `admin`.
2. Open Settings › Users & Roles › "Users", search for "Paul Hudson",
   and on his row press the "…" button ("Options") › "Disable User".
3. In the window "Disable Paul Hudson", press "OK". His name now
   carries the disabled icon.
4. Sign out, and sign in as `dbarnes`.
5. Open submission 7 (OMP: 12) from "Active submissions"
   (`/index.php/publicknowledge/en/dashboard/editorial?workflowSubmissionId=7`);
   the workflow opens at the review round.
6. On Paul Hudson's row ("Review Submitted"), press "Read Review", then
   "Mark as Complete", and "Mark as Complete" again in the question
   "Mark this review as complete?". The notice "The review has been
   marked as complete." shows. [3.5: the button is "Confirm", no
   question follows, and the window closes by itself]
7. Close the "Review Details" window with its back arrow ("Close"). The
   row now reads "Complete" and offers "Thank Reviewer".
8. Press "Thank Reviewer".

**Expected**: the "Thank Reviewer" window opens, as it does for an
active reviewer and as it did in 3.3: the "Reviewer" box reads "Paul
Hudson <phudson@mailinator.com>", the message is filled in, and its
"Thank Reviewer" button marks the review "Reviewer Thanked".

**Observed**: an "Error" dialog opens instead, with one "OK" button:

```
Error
An unexpected error has occurred. Please reload the page and try again.
```

The window's request answers 500, and the server log reads (PHP
8.3.36):

```
GET /index.php/publicknowledge/$$$call$$$/grid/users/reviewer/reviewer-grid/edit-thank-reviewer?submissionId=7&reviewAssignmentId=10&stageId=3 → 500
PHP Fatal error:  Uncaught Error: Call to a member function getFullName() on null in lib/pkp/controllers/grid/users/reviewer/form/ThankReviewerForm.php:90
```

The row still reads "Complete" and offers "Thank Reviewer", which
fails the same way at every press.

Control: signed in as `dbarnes` with nobody disabled, steps 5 to 8
for an active reviewer (OJS submission 10, Aisla McCrae; OMP
submission 16, Adela Gallego) open the "Thank Reviewer" window, and
its button marks the review "Reviewer Thanked" and emails the
reviewer.

## Cause

`ThankReviewerForm::initData()`
(`lib/pkp/controllers/grid/users/reviewer/form/ThankReviewerForm.php`,
line 77) loads the reviewer with `Repo::user()->get($reviewerId)`.
Since `pkp/pkp-lib#7127`, `PKP\user\DAO::get()` returns null for a
disabled account unless its second argument, `$allowDisabled`, is
true. The form then reads the null reviewer at line 90
(`$reviewer->getFullName()`), and the request dies with a fatal error.
`ThankReviewerForm::execute()` loads the reviewer the same way at line
114, so a form submitted for a disabled reviewer would fail too.

The rule this breaks: a disabled account still owns its review
assignments, so code acting on an existing assignment must load its
reviewer whatever the account's state. Commit 0976d10eba made
`allowDisabled` default to false, so that sign-in, registration and
look-ups by email no longer find disabled accounts, and passed `true`
where a caller needed the user of an existing record (the reviewer's
own review form, "Unassign Reviewer", the reviewer's history).
`ThankReviewerForm` already used `Repo::user()->get()` then and was
left on the new default.

Before `pkp/pkp-lib#12217` (June 2026) the failure came at line 83
(`$mailable->sender($user)->recipients([$reviewer])`), as the
`InvalidArgumentException` from `Recipient::recipients()` quoted in
`pkp/pkp-lib#12781`; that change made `recipients()` drop empty
entries, so the null now reaches line 90 instead. The user sees the same error either way.

Reach:

- OJS and OMP: the same form in `lib/pkp`, walked. OPS has no review
  stage.
- "Thank Reviewer" stores nothing wrong: it fails before anything is
  saved.
- Other actions on a disabled reviewer's row load the reviewer the
  same way (code, not walked), with other outcomes:
  - "Email Reviewer" (`EmailReviewerForm::execute()`, line 96) and
    "Send Reminder" (`ReviewReminderForm`, lines 84, 149 and 211, and
    `PKPReviewerGridHandler::fetchReviewerActionTemplateBody()`, line
    1022) read the null reviewer and fail with a server error before
    anything is saved.
  - "Cancel Reviewer" and "Unassign Reviewer": `ClearReviewForm`
    loads the reviewer with `allowDisabled` and saves the change (the
    assignment cancelled or deleted, logged, a success notice), then
    `PKPReviewerGridHandler::updateClearReview()` loads the reviewer
    again without it (line 710) and passes the null to `createMail()`,
    typed `User $reviewer`. The change is stored, the email to the
    reviewer is lost, and the editor sees a server error. With "Do not
    send email" ticked, no error.
  - "Reinstate Reviewer" and "Resend Request": the forms' `execute()`
    load the reviewer without `allowDisabled`
    (`ReinstateReviewerForm`, line 74; `ResendRequestReviewerForm`,
    line 123) and return false before saving, so the handler (lines
    587 and 646) skips the email and answers as if done. Nothing is
    stored, no email goes, and no error or notice shows.

## Proposed fix

Load the reviewer with `allowDisabled` in both places, and send no
email to a disabled account, as recorded decisions already do since
`pkp/pkp-lib#12217`
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/disabled-reviewer-thank-server-error/fix.diff)):

```diff
-        $reviewer = Repo::user()->get($reviewerId);
+        // A disabled account still owns its review assignments
+        $reviewer = Repo::user()->get($reviewerId, true);
 …
-        if (!$this->getData('skipEmail')) {
+        // Disabled accounts receive no email (pkp/pkp-lib#12217)
+        if (!$this->getData('skipEmail') && !$reviewer->getDisabled()) {
```

The first change is the one 0976d10eba made for the other callers that
act on an existing assignment (`ClearReviewForm`,
`PKPReviewerReviewStep3Form`, `PKPReviewerGridHandler::gossip()`). The
second follows the rule `pkp/pkp-lib#12217` set for the decision
emails, where `steps\Email` drops disabled recipients: the review is
marked thanked, and the disabled account gets no email.

Tried on `main`, OJS and OMP: with the fix in, the steps open the
"Thank Reviewer" window ("Paul Hudson <phudson@mailinator.com>"), its
button marks the review "Reviewer Thanked", and no email reaches the
disabled account. Thanking an active reviewer, with the fix in and
out, marks the review "Reviewer Thanked" and emails "Thank you for
your review" to the reviewer, both times.

**Alternatives**:

- The first change alone: the window opens and the thank-you is
  emailed to the disabled account, as 3.3 did. Not recommended: it
  contradicts the rule the team set for decision emails.
- Hiding "Thank Reviewer" for a disabled reviewer: the review could
  then never be marked thanked.

**What goes with it**:

- The sibling actions listed in the Cause take the same
  `allowDisabled` argument; whether each of their emails should go to
  a disabled account is the same product question as here. They are
  left out of this fix because none was walked; a PR could cover them
  at once.
- A line in the window saying that a disabled account gets no email
  would spare the editor typing a message nobody receives; it needs a
  template and a locale key, and is left to the team.
- The diff applies as written to 3.5. On 3.4 its first two hunks
  apply, and the third does not: 3.4's `execute()` has no blank line
  between the hook call and the email, so the backport takes its own
  hunk there:

  ```diff
           Hook::call('ThankReviewerForm::thankReviewer', [$submission, $reviewAssignment, $mailable]);
  -        if (!$this->getData('skipEmail')) {
  +        // Disabled accounts receive no email (pkp/pkp-lib#12217)
  +        if (!$this->getData('skipEmail') && !$reviewer->getDisabled()) {
  ```
- A test: an e2e scenario that disables a reviewer with a submitted
  review and thanks them, or a unit test of `ThankReviewerForm` with a
  disabled reviewer.

Small: two lines and a condition in one form, following the pattern
the introducing commit used for the other callers, and a test.

## Evidence

- Kept script:
  [walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/disabled-reviewer-thank-server-error/walk.js)
  (helpers in `lib.js` beside it), steps 1 to 8 on OJS and OMP, then,
  when the window holds its form (with the fix in), the press of its
  "Thank Reviewer" that Expected describes; with `neighbour` as its
  argument, steps 5 to 8 and that press for an active reviewer.
  Run on a fleet freshly loaded from the default dataset:
  `PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js ojs,omp shared/playwright/checks/issues/disabled-reviewer-thank-server-error/walk.js [neighbour]`,
  with `PKP_E2E_LINE=stable-3_5_0` in front for 3.5.
- Walked on PostgreSQL, PHP 8.3.36, pkp/datasets 3369007d (2026-12-10),
  `main` and `stable-3_5_0`. On `main` the first walk pressed "Thank
  Reviewer" after reopening the workflow instead of after closing the
  "Review Details" window (step 7); the 500 and the log line were the
  same. The fix run then took step 7 as written: on `main` the window
  stays open after "Mark as Complete" until its back arrow is pressed.
- Each press of "Thank Reviewer" sent the window's request twice; both
  answered 500.
- Fix trial: `bin/try-fix.js apply` of
  [fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/disabled-reviewer-thank-server-error/fix.diff)
  to OJS and OMP `main`, the steps (Expected, as in Proposed fix), the
  neighbour run with the fix in, revert, the neighbour run with the fix
  out; no server error in any of the three runs. "No email reaches the
  disabled account" rests on Mailpit holding no message to
  `phudson@mailinator.com` 15 s after the send.
- Tips: `main` OJS 8e9a4c06ac, OMP 6a5931fa9 (each `lib/pkp`
  6d030f98dd); `stable-3_5_0` OJS de74352074, OMP f9910f58e (each
  `lib/pkp` ce61febf00); 3.4 read at `lib/pkp` `origin/stable-3_4_0`
  c0bff44f51 (OJS `upstream/stable-3_4_0` 792fe5d38b); 3.3 at `lib/pkp`
  `origin/stable-3_3_0` 1b0700cb7f (OJS `upstream/stable-3_3_0`
  8c435cf489).
- Code reads. `main` and 3.5: `ThankReviewerForm` (lines 77, 90, 114),
  `PKP\user\DAO::get()`, `Recipient::recipients()`, ui-library
  `useReviewerManagerConfig.js` ("Thank Reviewer" offered at
  `REVIEW_ASSIGNMENT_STATUS_COMPLETE`), and the sibling look-ups the
  Cause lists. 3.4: the same `ThankReviewerForm` lines (79, 92, 114),
  `DAO::get()` defaulting `allowDisabled` to false, and
  `recipients()` already dropping empty entries (`pkp/pkp-lib#12217`'s
  3.4 backport), so the null reaches line 92. 3.3:
  `ThankReviewerForm.inc.php` loads the reviewer with
  `UserDAO::getById()`, whose `$allowDisabled` defaults to true.
- Backport: `patch --dry-run` of fix.diff on `ThankReviewerForm.php`
  from `lib/pkp` `origin/stable-3_4_0` c0bff44f51 applies hunks 1 and 2
  and fails hunk 3; with the 3.4 hunk above the file passes `php -l`.
  On `stable-3_5_0` (ce61febf00) all three hunks apply.
- Introduced: `git blame` puts lines 77 and 114 on 20ada04630
  (2021-07-14, the move to `Repo::user()->get()`, when the default
  still allowed disabled accounts); 0976d10eba ("pkp/pkp-lib#7127
  Clarify allowDisabled states for various user fetches") flipped the
  default to false six weeks later and is on `stable-3_4_0`, not on
  `stable-3_3_0`. GitHub lists no pull request for it.
- Upstream search (2026-12-11), pkp/pkp-lib, pkp/ojs, pkp/omp and
  pkp/ui-library, by "disabled reviewer thank", "Thank Reviewer"
  error, `ThankReviewerForm`, "disabled user getFullName null":
  no other issue reports this fault. `pkp/pkp-lib#12217` (closed) fixed
  the same null for recorded decisions and set the no-email rule;
  `pkp/pkp-lib#12099` (closed) fixed it in the submissions list;
  `pkp/pkp-lib#10547`, `#10388`, `#8111` and `#7895` were other
  failures of the same window.
- Not walked: the sibling actions in the Cause (code only); OPS has no
  review stage. MySQL not checked; nothing here depends on the
  database.
