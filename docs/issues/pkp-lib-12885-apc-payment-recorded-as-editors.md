# An author's article processing charge is held under the editor's account, and listed as the editor's once paid

- **Severity** medium
- **Effort** small
- **Kind** defect
- **Affects**
  - main: OJS
  - 3.5: OJS
  - 3.4: OJS (code)
  - 3.3: none (code; the list names whoever paid)
- **Introduced** `pkp/pkp-lib#2929` for `pkp/pkp-lib#1816` · [30b09ab911](https://github.com/pkp/pkp-lib/commit/30b09ab911b3869be2ef28f298ded4c3a23f06af) · 2017-10-23 · Alec Smecher (asmecher): the charge held under the editor. The list of payments shows it from [a615ba7216](https://github.com/pkp/ojs/commit/a615ba72169bf1dc2dc7667684596f78757de4c6) (`pkp/pkp-lib#10327`, 2024-08-23, in 3.4.0-10 and later); 3.3 lacks that change, so its list names the real payer
- **Upstream** pkp/pkp-lib#12885 (open), this report's origin
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), `pkp/pkp-lib#12885`
- **Checked** 2026-12-11, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

When an editor accepts a submission and requests the article processing
charge, OJS stores the charge under the editor's account, though only
the authors are asked to pay it. Once an author pays through PayPal, the
journal's list of payments names the editor as the user who paid. No
message or error points to it.

OJS ships two payment methods, "Manual Fee Payment" and "Paypal Fee
Payment"; neither checks who owns the charge, so with either the author
can still pay. A method that accepts payment only from the account the
charge is held under refuses the author: the reporter of
`pkp/pkp-lib#12885` got "Access denied" from such a third-party method,
which the issue does not name.

With "Manual Fee Payment" the list is right: the author's payment is
recorded when the editor marks the fee "Paid" in the workflow, and that
record names the author.

## Impact

- **Lost**: the right payer in the journal's list of payments, for every
  charge paid through PayPal. Nothing else reads it: no receipt, email,
  report or export names the payer.
- **Who**: journals that charge authors a fee at acceptance and take it
  through PayPal. With a third-party method that checks the owner, every
  author asked to pay is refused.
- **Way round**: none for PayPal's record. The editor can mark the fee
  "Paid" by hand instead, if the author pays outside OJS.

Medium: one field of the journal's payment records is wrong for every
fee paid online; it would be high if a method OJS ships
refused the author.

## Steps to reproduce

Preconditions:

- PKP's default test dataset, OJS `main` (journal `publicknowledge`).
- The journal charges a fee through PayPal. As `dbarnes`: Settings ›
  Distribution › "Payments": tick "Enable", "Currency" "US Dollar",
  "Payment Plugins" "Paypal Fee Payment", any text in "Account Name",
  "Client ID" and "Secret" (no PayPal account is needed up to step 4),
  "Test Mode" ticked, "Save". Then the side menu's "Payments" ›
  "Payment Types": "Article Processing Charge" 50, "Save".

Requesting the fee:

1. Sign in as `dbarnes`; open submission 4, "Computer Skill Requirements
   for New and Existing Teachers: Implications for Policy and Practice"
   (Submission stage).
2. Press "Accept and Skip Review". On "Request Payment" keep "Request
   publication fee (50 USD)"; "Continue" to the last page; "Record
   Decision".
3. Read the charge OJS stored (any database):
   `SELECT queued_payment_id, payment_data FROM queued_payments;`
4. Sign in as `cmontgomerie`, the submission's author. Open "Tasks": the
   row reads "The publication fee is due for payment." Press it: the
   payment page opens at `…/payment/pay/<n>`, `<n>` being the charge's
   number. With no PayPal account it reads "A transaction error
   occurred. Please contact the journal manager for details."; with a
   PayPal sandbox app it hands over to PayPal.

**Expected**: in step 3, the charge's `userId` is the author's,
`cmontgomerie`'s user id (20 in the dataset).

**Observed**: the charge is held under `dbarnes` (user id 3):

```
1|O:25:"PKP\payment\QueuedPayment":7:{s:9:"contextId";i:1;s:6:"amount";d:50;s:12:"currencyCode";s:3:"USD";s:6:"userId";i:3;s:7:"assocId";i:4;s:4:"type";i:7;s:10:"requestUrl";s:97:"…/dashboard/mySubmissions?workflowSubmissionId=4";}
```

The fee task went to `cmontgomerie` alone; `dbarnes` has none.

After the author pays:

5. Pay at PayPal from the page of step 4. Without a PayPal account,
   write instead what OJS writes when PayPal confirms the payment
   (PostgreSQL syntax), `<n>` from step 4:

   ```sql
   INSERT INTO completed_payments (timestamp, payment_type, context_id, user_id, assoc_id, amount, currency_code_alpha, payment_method_plugin_name)
   SELECT now(), substring(payment_data from 's:4:"type";i:(\d+);')::int,
     substring(payment_data from 's:9:"contextId";i:(\d+);')::bigint,
     substring(payment_data from 's:6:"userId";i:(\d+);')::bigint,
     substring(payment_data from 's:7:"assocId";i:(\d+);')::bigint,
     substring(payment_data from 's:6:"amount";d:([0-9.]+);')::float,
     substring(payment_data from 's:12:"currencyCode";s:3:"([A-Z]{3})";'),
     'PaypalPayment'
   FROM queued_payments WHERE queued_payment_id = <n>;
   DELETE FROM notifications WHERE assoc_type = 1048587 AND assoc_id = <n>;
   DELETE FROM queued_payments WHERE queued_payment_id = <n>;
   ```

6. Sign in as `dbarnes`; side menu "Payments" › tab "Payments".

**Expected**: one row, "User" Craig Montgomerie.

**Observed**:

```
User            Payment Type     Amount   Timestamp
Daniel Barnes   Publication Fee  50 USD   2026-12-11 13:40:06
```

## Cause

OJS `RequestPayment::requestPayment()`
(`classes/decision/types/traits/RequestPayment.php`, line 69), run by
the "Accept" and "Accept and Skip Review" decisions when the fee is
requested, creates the queued payment with `$editor->getId()` as its
user, then notifies and emails the submission's assigned authors.
`Payment::$userId` is documented as the "user id of customer making
payment". The other `createQueuedPayment()` callers pass the payer: the
reader for a purchase or subscription, and the author for a fee the
editor marks "Paid" (`BackendSubmissionsController::payment()`). The one
other caller that passes the editor is that method's "Waived" branch,
which records a zero-amount waiver nobody pays, under the editor who
granted it.

The editor has owned the charge since APCs were added:
`PromoteForm::execute()` (`pkp/pkp-lib#1816`) passed
`$request->getUser()->getId()`, the signed-in editor, and the decisions
refactor (`pkp/pkp-lib#7265`, [db30d9df0a](https://github.com/pkp/ojs/commit/db30d9df0a5534f9ce5277283242f29265be792d))
carried that into this trait.

The wrong owner reached the completed record in 2024.
`OJSPaymentManager::fulfillQueuedPayment()` used to record the payment
under the signed-in user, the payer. `pkp/pkp-lib#10327` changed it to
the queued payment's user (line 359), so that a gateway's callback,
which has no session, no longer fails. That is right for every other
payment type, and it is what puts the editor on the APC record.

Reach:

- The journal's "Payments" list (`PaymentsGridCellProvider`, column
  "User") names the editor for a fee paid through PayPal (walked on main
  and 3.5); nothing else shows a completed payment's user (code).
- A method that compares the signed-in user with the charge's owner
  refuses the author (the reporter's case, not walked). The two methods
  OJS ships check nothing: `PaymentHandler::pay()`,
  `ManualPaymentPlugin::handle()` and `PaypalPaymentPlugin::handle()`
  read the charge by its number only (code).
- The author's task and email go to the assigned authors and link the
  charge by number (the task walked, the email read in the code).

## Proposed fix

Make the charge the authors', in `RequestPayment::requestPayment()`: its
user is the author assigned to the submission earliest (the lowest
`stage_assignment_id` among the Author-role assignments the decision
notifies, which is the submitter unless that assignment was removed).
The editor stays the user only when no author is assigned, where nobody
is asked to pay, as today. The order matters: `getAssignedAuthorIds()`
and the "Paid" branch's `StageAssignment` query are both unordered, so
"the first" of either is whatever the database returns. The diff,
[fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/apc-payment-recorded-as-editors/fix.diff)
(with `use PKP\security\Role;` and `use PKP\stageAssignment\StageAssignment;`
added):

```diff
     protected function requestPayment(Submission $submission, User $editor, Context $context)
     {
+        $authorIds = $this->getAssignedAuthorIds($submission);
+        $payerId = StageAssignment::withSubmissionIds([$submission->getId()])
+            ->withRoleIds([Role::ROLE_ID_AUTHOR])
+            ->whereIn('user_id', $authorIds)
+            ->orderBy('stage_assignment_id')
+            ->value('user_id') ?? $editor->getId();
+
         $paymentManager = Application::get()->getPaymentManager($context);
         $queuedPayment = $paymentManager->createQueuedPayment(
             Application::get()->getRequest(),
             OJSPaymentManager::PAYMENT_TYPE_PUBLICATION,
-            $editor->getId(),
+            $payerId,
@@
         $notificationMgr = new NotificationManager();
-        $authorIds = $this->getAssignedAuthorIds($submission);
         foreach ($authorIds as $authorId) {
```

Tried on `main`: the charge was stored under `cmontgomerie` and the
list after payment named Craig Montgomerie; a waiver still named the
editor who granted it, with the fix in and out.

**Alternatives**:

- Record the signed-in payer in `fulfillQueuedPayment()` when there is
  one: fixes the list for PayPal, not a check of the owner made before
  payment, and reopens what `pkp/pkp-lib#10327` settled.
- One charge per author: a fee could be paid twice.
- Refuse the decision when no author is assigned, as the reporter
  suggests: a product decision; the fallback keeps today's behaviour.

**What goes with it**:

- Who pays is the team's call. With several authors all are notified but
  the charge is the submitter's, so a method that checks the owner still
  refuses a co-author. The primary contact's account would be another
  rule. Whichever is chosen, the "Paid" branch of
  `BackendSubmissionsController::payment()` should pick the same author,
  ordered the same way.
- Stored data: charges already waiting keep the editor and are recorded
  under the editor when paid. No repair is proposed: a completed record
  does not say who actually paid.
- Backport: the diff applies to 3.5 as written. 3.4 needs it rewritten:
  its trait calls the static `Application::getPaymentManager($context)`,
  and 3.4 has no `StageAssignment` model, so the earliest author comes
  from `StageAssignmentDAO::getBySubmissionAndRoleIds()` (unordered,
  taking the lowest `getId()`).
- A regression test: request the fee at acceptance and check the
  charge's owner, as a unit test of `requestPayment()` or an end-to-end
  test.

Small: one method in one OJS file, about ten lines and two imports, no
data repair, no change to an API or hook.

## Evidence

- Kept script: [walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/apc-payment-recorded-as-editors/walk.js)
  with [lib.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/apc-payment-recorded-as-editors/lib.js),
  on an install loaded from the default dataset:
  `PROBE_FEATURE=<f> PROBE_AGENT=<id> node bin/probe.js ojs shared/playwright/checks/issues/apc-payment-recorded-as-editors/walk.js`
  (3.5: `PKP_E2E_LINE=stable-3_5_0` in front); `MODE=nb` walks only the
  waiver, the behaviour the fix must leave alone.
- Walked on PostgreSQL, PHP 8.3, PKP's default dataset (pkp/datasets
  3369007d, 2026-12-10). main: OJS 8e9a4c06ac, pkp-lib 6d030f98dd. 3.5:
  OJS de74352074, pkp-lib ce61febf00. Both stored the charge with
  `userId` 3 and listed "Daniel Barnes | Publication Fee | 50 USD" after
  step 5. MySQL not checked; step 3's read is plain SQL, step 5's is
  PostgreSQL's.
- Step 5 stands in for PayPal's return, which a test install cannot get.
  It copies `PaypalPaymentPlugin::handle()` →
  `OJSPaymentManager::fulfillQueuedPayment()`: `createCompletedPayment()`
  with the charge's type, context, user, assoc, amount and currency and
  the method name `PaypalPayment`, `OJSCompletedPaymentDAO::insertObject()`,
  then `QueuedPaymentDAO::deleteById()`, which deletes the charge's
  notifications (`ASSOC_TYPE_QUEUED_PAYMENT`, 0x010000b = 1048587) and
  the row.
- Fix trial on main, fix.diff applied: the charge was stored with
  `userId` 20 and the list read "Craig Montgomerie | Publication Fee |
  50 USD"; a "Waived" on submission 8 listed "Daniel Barnes |
  Publication Fee | 0" with the fix in and out. On 3.5 the diff applies
  (`patch --dry-run`); not tried there.
- Code reads. 3.4 (OJS `upstream/stable-3_4_0` 792fe5d38b, pkp-lib
  `origin/stable-3_4_0` c0bff44f51): `requestPayment()` passes
  `$editor->getId()`, `Accept` and `SkipExternalReview` call it,
  `fulfillQueuedPayment()` records `$queuedPayment->getUserId()` (the
  `pkp/pkp-lib#10327` backport a67f00c9a7, 3.4.0-10 and later), the
  PayPal return calls it, and the list shows the payment's user. 3.3
  (OJS `upstream/stable-3_3_0` 8c435cf489, pkp-lib
  `origin/stable-3_3_0` 1b0700cb7f): `PromoteForm::execute()` queues the
  fee under the signed-in editor, but `fulfillQueuedPayment()` records
  the signed-in payer, so the list is right; a method checking the owner
  would still refuse the author there. OMP and OPS have no article
  processing charge.
- Introduced: `git blame` of RequestPayment.php line 69 gives db30d9df0a
  (pkp/ojs PR 3279, Nate Wright, 2022-02-21), which made the trait from
  pkp-lib's `PromoteForm`, where the line came from 30b09ab911 (pkp/pkp-lib
  PR 2929, "Add APC support"). a615ba7216 (Alec Smecher, no PR) is the
  `pkp/pkp-lib#10327` change.
- Tracker search (2026-12-11), pkp/pkp-lib, pkp/ojs and pkp/ui-library,
  by the symptom's words and by `requestPayment` and "queued payment
  userId": only `pkp/pkp-lib#12885`. pkp/ojs PR 5740 (open, for
  `pkp/pkp-lib#13171`) changes the decisions' call of `requestPayment()`
  but not the charge's user.
- Unverified: the reporter's "Access denied" (a third-party method, not
  run here); a PayPal round trip (stood in by step 5).
