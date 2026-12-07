# Editors' "Author Response" table still reads "Ready To Invite Author" after the request was sent

- **Severity** low
- **Effort** small
- **Kind** defect
- **Affects**
  - main: OJS
  - 3.5: none (no author response to reviews)
  - 3.4: none (read in the code: no author response to reviews)
  - 3.3: none (read in the code: the same)
- **Introduced** `pkp/ui-library#767` for `pkp/pkp-lib#12048` · [8d29739f](https://github.com/pkp/ui-library/commit/8d29739f60c4f2fd21417a8c68f74e42efed8cbf) · 2026-01-23 · Taslan A. Graham (taslangraham)
- **Upstream** `pkp/pkp-lib#13525` (open; fix in PR `pkp/ui-library#1023` with its strings in `pkp/pkp-lib#13588`, both open, not yet in main). That issue is wider: it also asks for status lines for the author and on the editorial dashboard (2026-12-07)
- **Tracked in** spec U30 [A1](https://github.com/pkp/e2e/blob/main/docs/specs/U30-author-response-to-reviews.md#a1)
- **Checked** 2026-12-07, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

Update 2026-12-07: since `pkp/pkp-lib#13905` (merged 2026-12-04) the
server refuses a second request, so the author is no longer emailed
twice; the editors' table is unchanged.

## Summary

After an editor sends the author a request for a response to the
reviews ("Request Response", then "Submit Request"), the round's
"Author Response" table still reads "Ready To Invite Author" / "Editor
can now request the author's response.", and "Request Response" stays
enabled.

So another editor of the submission, or the same one later, reads the
round as never asked and sends the request again. That second send ends
in a dialog "Error" / "Unable to complete the intended action on
resource.", which does not say the author was already asked. Nothing
changes for the author, and the second editor's request page stays open
behind the dialog.

It holds on every review round from the first request until the author
responds, on any journal whose editors use "Request Response"; no
setting turns the feature on or off.

The open pull request named under Upstream fixes the table and the
button in full: its status cell and button match the fix below, which
was tried on today's `main`. Merging it is the fix. What it leaves is the
"Error" dialog, which an editor still meets when their request page was
opened before another editor's request went out.

## Impact

- **Lost** Nothing. The author gets one request, one notification and
  one email. The second editor's request page stays open behind the
  dialog and clears nothing they typed; it just cannot be sent.
- **Who** Editors and section editors who open "Request Response" on a
  round whose author was already asked.
- **Way round** The submission's "Activity Log" lists the sent request
  as "An email has been sent: Request For Author Response To Reviewer
  Feedback".

Low: only the editors' status is wrong; the author is asked once and
the refusal loses nothing.

## Steps to reproduce

Preconditions:

- The default dataset, OJS `main`. Submission 10, "Condensing Water
  Availability Models to Focus on Specific Water Management Systems", is
  in Review, round 1, with both reviews in (Aisla McCrae and Adela
  Gallego). Its author is `jnovak` (John Novak); `dbarnes` (Journal
  editor), `dbuskins` and `sberardo` (Section editors) are assigned to
  it.
- The install's mail goes to a local mail catcher (or the mail log), not
  out: the dataset's addresses are real `mailinator.com` ones.

Steps:

1. Sign in as `dbarnes` and open submission 10. The workflow opens on
   Review, round 1.
2. Read the "Author Response" table: the row "John Novak" reads "Ready
   To Invite Author" / "Editor can now request the author's response.",
   and "Request Response" is enabled. (The page's text is "Ready to
   invite author"; the cell's style capitalises each word.)
3. Press "Request Response". On the page "Request Author Response", once
   "Message" has loaded, press "Submit Request".
4. The dialog "Request for review response sent" opens. Press "View
   Submission Summary".
5. Back on Review, round 1, read the "Author Response" table.
6. Sign out, sign in as `dbuskins` and open submission 10. Read the
   "Author Response" table.
7. Press "Request Response", then, once "Message" has loaded, "Submit
   Request".
8. Sign in as `jnovak` and open submission 10 from "My Submissions".
   On the submission's workflow page, read its "Notifications" list (the
   emails sent to the author about this submission, not the bell in the
   page header) and the "Author Response" card.
9. In the mail catcher, open the mail to `jnovak@mailinator.com`.

**Expected** At step 5 the row says that the author was asked to
respond, and `dbuskins` sees the same at step 6, with "Request
Response" greyed, since the server refuses a second request.

**Observed** At steps 5 and 6 the row reads, as before the request:

```
John Novak    Ready To Invite Author
              Editor can now request the author's response.
```

and "Request Response" is enabled. At step 7 the page "Request Author
Response" opens with "John Novak" in "To" and the subject "Request For
Author Response To Reviewer Feedback"; "Submit Request" is answered
`409 {"error":"Unable to complete the intended action on resource."}`
and opens the dialog:

```
Error
Unable to complete the intended action on resource.
[OK]
```

The request page stays open behind it, at the same address.

At step 8 the "Notifications" list holds one row "Request For Author
Response To Reviewer Feedback", and the card reads "Author Response" /
"Respond to Reviews" with "Submit Response". At step 9 the mailbox
holds one email "Request For Author Response To Reviewer Feedback".

## Cause

The round does record the request. `PKPReviewController::requestAuthorResponse()`
(lib/pkp `api/v1/reviews/PKPReviewController.php`) sends the email and
then sets the review round settings `isAuthorResponseRequested` and,
since `pkp/pkp-lib#13905`, `dateAuthorResponseRequested`;
`PKP\submission\maps\Schema::getPropertyReviewRounds()` returns both
with each round of the submission. The author's view reads the flag:
`workflowConfigAuthorOJS.js` shows the "Author Response" card once
`selectedReviewRound?.isAuthorResponseRequested` is set or the round is
accepted or has revisions requested.

The server now acts on the flag too. `RequestAuthorResponse::passedValidation()`
(lib/pkp `api/v1/reviews/formRequests/RequestAuthorResponse.php`)
answers 409 with `api.409.resourceActionConflict` whenever the flag is
set or a response exists, before it checks that the reviews are in. The
flag stays set after the author responds; only `deleteAuthorResponse()`
clears it (and the date), so that a new request can go out.

The editors' table never reads it. In lib/ui-library,
`AuthorResponseRequestManagerCellStatus.vue` picks the "Response Status"
cell from two store values only: `canRequestReviewRoundAuthorResponse`
("Ready To Invite Author") and `reviewHasResponse` ("A response was
submitted by …"), with "Awaiting reviews" otherwise.
`canRequestReviewRoundAuthorResponse` in
`AuthorResponseRequestManagerStore.js` looks at the reviews (all in, or
the minimum confirmed) and at whether a response exists, so it stays
true after a request. `AuthorResponseRequestManagerActionButton.vue`
enables "Request Response" on the same value, so the table offers a
request the server will refuse.

The request page sends the 409 to `useFetch`, which keeps only 400 and
422 as field errors and hands anything else to
`openDialogNetworkError()`: the generic dialog "Error" with the
server's text, which names no reason.

Reach:

- Every author row of the round reads the same cell, since the cell
  reads the store, not the row. The walk saw one author; the code gives
  several the same status.
- No other editorial screen shows the request: the flag is read only by
  the author's card, the author's add-response check
  (`AddResponse::passedValidation()`) and the refusal above.
- The "Request Author Response" page itself
  (`ReviewResponseHandler::requestAuthorResponse()`) renders whatever
  the round's state, so a page opened before another editor's request
  went out, or reached by its address, still ends in the same dialog.

## Proposed fix

Merge the open pull request named under Upstream, with its strings. Its
store and status cell make exactly this change, and it is the whole fix
for the table and the button: the store exposes the flag,
`canRequestReviewRoundAuthorResponse` turns false once a request has
been sent, and the cell shows "Response Requested" / "Request sent on
{date}. Waiting for the author to respond."
[fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/author-response-request-leaves-no-trace/fix.diff)
is those lines alone, with the same string keys and texts, against
today's `main`, for a team that wants this before the rest of that
pull request. An excerpt:

```diff
+		const isResponseRequested = computed(
+			() => !!reviewRound.value.isAuthorResponseRequested,
+		);
 …
 			return (
 				!reviewHasResponse.value &&
+				!isResponseRequested.value &&
 				(passesMinimumReviewsCheck || areAllReviewAssignmentsCompleted)
 			);
 …
 			reviewHasResponse,
+			isResponseRequested,
 			canRequestReviewRoundAuthorResponse,
```

```diff
 		</span>
+		<div v-else-if="store.isResponseRequested">
+			<p class="text-base-bold">
+				{{ t('editor.submission.reviewRound.authorResponse.responseRequested') }}
+			</p>
+			<p>
+				<span v-if="reviewRound.dateAuthorResponseRequested">
+					{{ t('editor.submission.reviewRound.authorResponse.requestSentOn', {
+						date: formatShortDate(reviewRound.dateAuthorResponseRequested),
+					}) }}
+				</span>
+				{{ t('editor.submission.reviewRound.authorResponse.awaitingResponse') }}
+			</p>
+		</div>
 		<span v-else>{{ t('submission.dashboard.view.awaitingReviews') }}</span>
```

The new branch sits after the response branch, because the flag stays
set once the author responds.

Tried on `main`: with the fix, the row reads "Response Requested" /
"Request sent on 2026-12-07. Waiting for the author to respond." with
"Request Response" greyed at steps 5 and 6, for `dbarnes` and
`dbuskins` alike, so step 7 cannot be taken. With and without the fix,
submission 13 (reviews in, never asked) reads "Ready To Invite Author"
with the button enabled, submission 7 (reviews outstanding) "Awaiting
reviews" with it greyed, and submission 10, once asked and answered by
`jnovak`, "A response was submitted by John Novak" with it greyed, and
after `dbarnes` deletes that response "Ready To Invite Author" with it
enabled again.

What is left after that pull request: the refusal's text. Give
`RequestAuthorResponse::passedValidation()` its own message for a
request already sent (for example "A response has already been
requested from the author."), so that an editor whose page was opened
before another editor's request learns why. Not tried: the wording is
the team's to choose.

**Alternatives**

- Keep the button enabled as a reminder: the server now refuses a
  second request, so this would need `pkp/pkp-lib#13905` undone, a
  product decision.

**What goes with it**

- No API, stored data or plugin hook changes. Rounds whose author was
  sent a request before the fix carry the flag, so they show the new
  state at once; those sent one before `pkp/pkp-lib#13905` have no
  request date and show only "Waiting for the author to respond."
- Test: a pkp-e2e check that after "Submit Request" the row reads
  "Response Requested" and "Request Response" is greyed.

Small: the table and button fix is already written in the open pull
request; what is left is one message in lib/pkp's `RequestAuthorResponse`
and `locale/en/api.po`, and the e2e check.

## Evidence

- Kept script:
  [walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/author-response-request-leaves-no-trace/walk.js)
  (helpers in
  [lib.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/author-response-request-leaves-no-trace/lib.js)):
  `PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js ojs shared/playwright/checks/issues/author-response-request-leaves-no-trace/walk.js`.
  The default mode takes the Steps and reads the "Activity Log" (one
  row "An email has been sent: Request For Author Response To Reviewer
  Feedback", by Daniel Barnes); `WALK_MODE=neighbour` reads the other
  table states the fix trial compares.
- Fix trial: `fix.diff` beside the script, applied to OJS `main` with
  the JavaScript rebuilt, the walk in both modes, then reverted and the
  neighbour mode walked again.
- Tips walked: `main` OJS 9e3ce0d0ef (lib/pkp 0b62383932, lib/ui-library
  e5c1010d); `stable-3_5_0` OJS ee8eb496d5 (lib/pkp b02a51381d,
  lib/ui-library 4c772110). Dataset: pkp/datasets 30f2f199
  (2026-12-06), PostgreSQL.
- 3.5 code: lib/ui-library has no `ReviewRoundResponseManager` and
  lib/pkp no `isAuthorResponseRequested`. 3.4 and 3.3 code (lib/pkp
  `stable-3_4_0` c0bff44f51, `stable-3_3_0` 1b0700cb7f; lib/ui-library
  ab1cff85 and b5df2e8c; OJS 792fe5d38b and 51f4b53f37): no
  `api/v1/reviews` controller, no `isAuthorResponseRequested`, no
  author response component.
- OMP and OPS, `main` (code): `workflowConfigEditorialOMP.js` and
  `workflowConfigEditorialOPS.js` never add
  `AuthorResponseRequestManager`; not walked.
- Introduced: `git blame` on `canRequestReviewRoundAuthorResponse` and
  on the status cell leads to 8d29739f, the commit that added both
  (`pkp/ui-library#767`); the server half is lib/pkp 3dff6a7b
  (`pkp/pkp-lib#12207`), which already stored the flag. Later changes to
  the condition (`pkp/ui-library#778`, `#807`) changed when a round is
  ready, not the request state; `pkp/pkp-lib#13905` (04cdcf19ae)
  changed the server only.
- The open pull request, read at head 096437ac: its store adds
  `isResponseRequested` and `!isResponseRequested.value` in
  `canRequestReviewRoundAuthorResponse`, its status cell adds the
  "Response Requested" branch with the request date, and
  `pkp/pkp-lib#13588` adds the same three keys and English texts as
  `fix.diff`. It does not touch `RequestReviewRoundAuthorResponse.vue`
  or the 409's message.
- The page after the 409: the walk saw the "Request Author Response"
  page under the "Error" dialog, at the same address. In
  `RequestReviewRoundAuthorResponse.vue`, `submit()` leaves the
  composer's data as it was when the request fails. Unverified on
  screen: a message the editor typed themselves, since the walk sent
  the template's text.
- Not driven: a round with more than one assigned author; a request
  under "Minimum Confirmed Reviews Required"; two editors with the
  request page open at once.
