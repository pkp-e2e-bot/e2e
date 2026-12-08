# An email's "unsubscribe" link whose code has been altered shows a blank server error instead of "404 Not Found"

- **Severity** low
- **Effort** small
- **Kind** defect
- **Crash** server
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: OJS, OMP, OPS (code)
  - 3.3: none (code; no unsubscribe link)
- **Introduced** `pkp/pkp-lib#5091` for `pkp/pkp-lib#5048` · [81d6b7a071](https://github.com/pkp/pkp-lib/commit/81d6b7a071aed602115adf59f0a035c2363b6f96) · 2021-02-19 · Dimitris Efstathiou (defstat)
- **Upstream** pkp/pkp-lib#12955 (open), this report's origin; fix in PR pkp/pkp-lib#13079 (open, not merged)
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#12955`
- **Checked** 2026-12-08, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

When a reader opens the "unsubscribe" link of a notification email
after its code has been altered, the server fails and the browser shows
a blank page (HTTP 500). Other broken unsubscribe links, such as one
with an unknown notification number, open the "404 Not Found" page.

The code is altered when the reader cuts the link short or changes a
character, or when a program between the email and the reader rewrites
the link. The pkp issue's log holds such a rewritten code from a live
OJS 3.5 journal; which program rewrote it is not known.

The unsubscribe link exists only when the administrator has set
`api_key_secret` in the configuration file. The installer leaves it
empty, and how many sites set it is not known.

## Impact

- **Lost**: nothing; an altered link cannot unsubscribe anyone in any
  case. Each attempt writes a PHP fatal error to the server log.
- **Who**: readers of notification emails whose link was altered, on
  sites with `api_key_secret` set.
- **Way round**: the reader can sign in and turn the emails off on
  Profile › "Notifications". The blank page does not tell them so.

Low: only the kind of failure is wrong. It would be medium if a common
mail program rewrote every link this way, which nothing found shows.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for `main`, OJS. OMP and OPS differ only
  where a bracket says so.
- `api_key_secret` under `[security]` in `config.inc.php` set to any
  text. The dataset leaves it empty, and then every unsubscribe link
  opens "404 Not Found".
- Outgoing mail caught locally (a mail catcher such as Mailpit, set in
  `[email]`), since the dataset's addresses are at `mailinator.com`.
- `display_errors = Off` in `config.inc.php` (the dataset's value). With
  it on, the page shows the error text instead of a blank page.

Steps:

1. Sign in as `dbarnes` and open submission 3, "The Facets Of Job
   Satisfaction: A Nine-Nation Comparative Study Of Construct
   Equivalence", at "Copyediting". [OMP: submission 7, "Accessible
   Elements: Teaching Science Online and at a Distance", at
   "Copyediting". OPS: submission 1, "The influence of lactation on the
   quantity and quality of cashmere production", at "Production".]
2. In "Copyediting Tasks & Discussions" press "Add". Enter "u1208l
   unsubscribe walk" as "Name", tick "Catherine Kwantes (ckwantes)",
   type any message and press "Save". Sign out. [OMP: tick "Dietmar
   Kennepohl (dkennepohl)". OPS: "Production Tasks & Discussions", tick
   "Carlo Corino (ccorino)". 3.5: under "Discussions", "Add discussion",
   tick the author, enter the name as "Subject", any "Message", "OK".]
3. In `ckwantes@mailinator.com`'s mailbox, open the email "u1208l
   unsubscribe walk" and open the "unsubscribe" link in its footer
   ("… or unsubscribe ( … ) from emails sent by Journal of Public
   Knowledge …") in a browser where no one is signed in. The "Unsubscribe"
   page opens. Its address ends
   `…/notification/unsubscribe?validate=<code>&id=<number>`, and the
   code has three parts separated by dots. [OMP:
   `dkennepohl@mailinator.com`. OPS: `ccorino@mailinator.com`.]
4. In the address bar, replace `<code>` (everything between `validate=`
   and `&id=`) with the code from the pkp issue's log, keep
   `&id=<number>`, and press Enter:
   `flW3fKBvBvWXI4DvYDWucTdvBvWVHmV4AvW2.JlW4caA4LaAwdzyvMF3kYGF5ZF3kAmVkADWe.daEAD4vaC9UTJ8CLFATLi1bF9bMcGhAaFGc6fiH1GCf`
5. Put the email's code back, delete its second dot and everything
   after it up to `&id=`, and press Enter.
6. Put the email's code back, change the first character after its
   second dot to another letter, and press Enter.
7. Open the email's link with `999999999` in place of `<number>`.

**Expected**: steps 4, 5 and 6 open the bare "404 Not Found" page, as
step 7 does.

**Observed** (PHP 8.3): steps 4, 5 and 6 each answer HTTP 500 with an
empty body, and the browser shows a blank page. The server log, for
each:

```
step 4: PHP Fatal error:  Uncaught DomainException: Syntax error, malformed JSON in lib/pkp/lib/vendor/firebase/php-jwt/src/JWT.php:522
step 5: PHP Fatal error:  Uncaught UnexpectedValueException: Wrong number of segments in lib/pkp/classes/core/PKPJwt.php:61
step 6: PHP Fatal error:  Uncaught Firebase\JWT\SignatureInvalidException: Signature verification failed in lib/pkp/lib/vendor/firebase/php-jwt/src/JWT.php:150
```

Step 7 opens "404 Not Found", and so does the link with its
`validate=<code>` removed. The intact link (step 3) opens the
"Unsubscribe" page.

## Cause

`PKPNotificationOperationManager::validateUnsubscribeToken()`
(`lib/pkp/classes/notification/PKPNotificationOperationManager.php`,
line 334 on `main`) answers whether a code is valid for a notification,
as a `bool`. It passes the code from the address straight to
`PKPJwt::decode()`, with nothing around it. A code that cannot be
decoded or verified makes the decoder throw rather than return:
`UnexpectedValueException` for the wrong number of parts,
`DomainException` for a part that is not JSON, and
`SignatureInvalidException` for a signature that does not match.

`NotificationHandler::_validateUnsubscribeRequest()`
(`lib/pkp/pages/notification/NotificationHandler.php`) answers 404 only
when the method returns `false`, so the exception escapes the request
and PHP ends it with a fatal error. The method breaks its own
contract: an invalid code should give `false`.

Reach of the cause:

- The unsubscribe page, on opening (`GET`) and on pressing
  "Unsubscribe" (`POST`): `unsubscribe()` validates the code first on
  both. The page's form posts back the code that already passed on
  opening, so an altered code fails on opening (walked).
- `validateUnsubscribeToken()` has no other caller in pkp-lib or the
  three apps (searched).
- Every notification email with the footer link: all build it with
  `getUnsubscribeNotificationUrl()` (read in the code); discussion
  emails walked.

## Proposed fix

Apply PR pkp/pkp-lib#13079: in `validateUnsubscribeToken()`, catch what
the decoder throws and return `false`, so the handler answers "404 Not
Found" as it does for every other invalid link
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/unsubscribe-link-mangled-code-server-error/fix.diff),
the PR's change as it stands, the same for OJS, OMP and OPS):

```diff
--- a/lib/pkp/classes/notification/PKPNotificationOperationManager.php
+++ b/lib/pkp/classes/notification/PKPNotificationOperationManager.php
@@ -32,6 +32,7 @@
 use PKP\facades\Locale;
 use PKP\linkAction\LinkAction;
 use stdClass;
+use Throwable;
 
 abstract class PKPNotificationOperationManager implements INotificationInfoProvider
 {
@@ -331,7 +332,11 @@
         }
 
         $headers = new stdClass();
-        $jwt = ((array)JWT::decode($token, new Key($secret, 'HS256'), $headers))[0]; /** @var string $jwt */
+        try {
+            $jwt = ((array)JWT::decode($token, new Key($secret, 'HS256'), $headers))[0]; /** @var string $jwt */
+        } catch (Throwable $exception) {
+            return false;
+        }
         return $jwt === $this->createUnsubscribeUniqueKey($notification);
     }
 
```

The file is in `namespace PKP\notification`, so the `use Throwable;`
line is needed: without it the `catch` matches nothing. The fix sits in
the method that owns the rule, so every caller that passes a string gets
`false` for any code that does not decode. It follows how the API's
`DecodeApiTokenWithValidation` middleware already wraps the same
`PKPJwt::decode()` call (`catch (Throwable $exception)`), and how OJS's
`ArticleHandler::authorize()` wraps its decode (`catch (\Exception $e)`).
It applies as written to 3.5.

Tried on `main` (OJS, OMP and OPS): with the fix in, steps 4, 5 and 6
open "404 Not Found", with nothing in the server log. The paths beside
them were the same with the fix in and out: the intact link opened the
"Unsubscribe" page and its "Unsubscribe" button saved ("You have been
unsubscribed"), and the link without its code and the unknown number
opened "404 Not Found".

**Alternatives**

- Catch in `NotificationHandler::_validateUnsubscribeRequest()`
  instead: it works for this page, but leaves the method that promises
  a `bool` able to throw for its next caller.
- Catch only the decoder's own exceptions (`UnexpectedValueException`,
  `DomainException`, `InvalidArgumentException`) instead of
  `Throwable`: narrower, but the list must follow the library, and the
  middleware beside it already catches `Throwable`.

**What goes with it**

- Two hand-edited addresses on the same page still answer HTTP 500 with
  the fix in, because they fail before the decode (walked on `main`
  without the fix, OJS, OMP and OPS; the fix does not touch them).
  `validate[]=<code>` in place of `validate=<code>` hands an array to
  `validateUnsubscribeToken(string $token, …)`:
  `Uncaught TypeError: …validateUnsubscribeToken(): Argument #1 ($token) must be of type string, array given`.
  `id=abc` reaches `Notification::find()`, and PostgreSQL refuses it:
  `invalid input syntax for type bigint: "abc"`. A check in
  `_validateUnsubscribeRequest()` that `validate` is a string and `id`
  is a whole number, answering 404 otherwise, would close both; it is
  not part of the PR.
- Other uncaught decodes of a token, left out because they read an
  `Authorization: Bearer` header that a program sends, not a link a
  person opens: OJS's `OAIHandler::validate()` and the JATS template
  plugin's `JatsTemplateDownloadHandler::authorize()`, and OPS's
  `OAIHandler::validate()` and `PreprintHandler::authorize()`. The last
  still calls the php-jwt 5 signature,
  `JWT::decode($jwt, $secret, ['HS256'])`, on `main`. Each fails the
  request on a bad header, `PreprintHandler` probably on any (read in
  the code, not walked; a separate fault, not this fix's).
- A backport to 3.4, if the team makes one: the same `try`/`catch`
  around `JWT::decode()` in 3.4's `validateUnsubscribeToken()`, with
  `use Throwable;` added (that file is in `namespace PKP\notification`
  too). Its decode line differs:
  `json_decode(JWT::decode($token, $secret, ['HS256']))`, on php-jwt 5.
- A unit test of `validateUnsubscribeToken()` with a two-part code, a
  code whose middle part is not JSON, and a code with a changed
  signature, each expecting `false`: a new test under
  `tests/classes/notification/` in pkp-lib, which has none for
  notifications.

Small: a `try`/`catch` in one shared method, following the middleware
beside it, and a unit test.

## Evidence

- Kept script:
  [shared/playwright/checks/issues/unsubscribe-link-mangled-code-server-error/walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/unsubscribe-link-mangled-code-server-error/walk.js)
  (helpers in `lib.js` beside it). It takes steps 1 to 7 and records
  each answer and the server log lines since. `MODE=neighbour` takes the
  paths beside them (the intact link and its "Unsubscribe" button, the
  link without `validate`, id 999999999), and `MODE=edges` the two
  hand-edited addresses under "What goes with it". Each run starts from
  PKP's default dataset with `api_key_secret` set.
- Walked on `main` and `stable-3_5_0`, OJS, OMP and OPS, PostgreSQL,
  PHP 8.3.36, `display_errors = Off`, firebase/php-jwt v6.11.1 on both.
  3.5 took the bracketed discussion steps; the rest was the same, and
  each app showed the three fatal errors above.
- Fix trial on `main`: `fix.diff` (the PR's change, `use Throwable;`
  included) applied to OJS, OMP and OPS.
- Tips: `main` OJS c7f0f52e80, OMP adc1dc6a7, OPS 27c52bbb45 (each
  `lib/pkp` 35856bd380); `stable-3_5_0` OJS e7a46dfeba, OMP 9728fe15e,
  OPS d32fe2c0b1 (`lib/pkp` ce61febf00). 3.4 and 3.3 were read at
  `lib/pkp` `origin/stable-3_4_0` c0bff44f51 and `origin/stable-3_3_0`
  1b0700cb7f (apps `upstream/stable-3_4_0` OJS 792fe5d38b, OMP
  a8de4e90f, OPS 145015da42; `upstream/stable-3_3_0` OJS 51f4b53f37,
  OMP 3dac4736c, OPS d9d32f946c).
- 3.5 code read: `validateUnsubscribeToken()` and
  `_validateUnsubscribeRequest()` are the same as on `main`, and so is
  `PKPJwt.php`.
- 3.4 code read: `validateUnsubscribeToken()` decodes with no `try`,
  on firebase/php-jwt v5.5.1 (`composer.lock`), whose `decode()` throws
  the same three exceptions.
  `NotificationHandler::_validateUnsubscribeRequest()` calls
  `handle404()` only on `false`.
- 3.3 code read: no unsubscribe operation in `pages/notification/`,
  and no `unsubscribe` in `classes/notification/`. Commit 81d6b7a071 is
  not on `stable-3_3_0`, but is on `stable-3_4_0`.
- Introduced: `git blame` on `main` line 334 gives c92d00a12f
  (2024-07-18, Alec Smecher, "Clean up notifications", the current call
  shape), and `PKPJwt` came with `pkp/pkp-lib#9110` (2023); both kept
  the uncaught decode. `git log -S validateUnsubscribeToken` finds the
  method's start in 81d6b7a071 (2021-02-19, "pkp/pkp-lib#5048 Add
  support for unsubscribe email"), already calling `JWT::decode()`
  uncaught.
- The code in the pkp issue's log is not one the app made: with its
  letters rotated back 13 places, most of its first part decodes to a
  real code's header (`"JWT"`, `"HS256"` legible). So it looks like an
  altered copy of a real code; what altered it is not known, and the
  search found no other report naming a mail program that does this.
- Upstream search 2026-12-08 (pkp/pkp-lib, pkp/ojs, pkp/omp, pkp/ops,
  pkp/ui-library; the symptom's words, the exception names,
  `validateUnsubscribeToken`): nothing beyond the issue and the PR.
- `api_key_secret`: `config.TEMPLATE.inc.php` ships it empty, and
  nothing under `classes/install` sets it.
- Unverified: 3.4 on screen (code only); MySQL and MariaDB not checked
  (the `id=abc` refusal is PostgreSQL's; the decode path does not touch
  the database); the program-facing decodes under "What goes with it"
  (code only).
