# The ORCID return address answers a server error when opened without the "targetOp" it expects

- **Severity** low
- **Effort** small
- **Kind** defect
- **Crash** server
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: OJS, OPS (code; another cause)
  - 3.3: OJS, OPS (code; another cause)
- **Introduced** `pkp/pkp-lib#9818` for `pkp/pkp-lib#9771` · [c79f538c51](https://github.com/pkp/pkp-lib/commit/c79f538c51e8300366732f993edcd84fa18a18ff) · 2023-10-06 · Erik Hanson (ewhanson)
- **Upstream** `pkp/pkp-lib#13976` (open), this report's origin; fix in PRs `pkp/pkp-lib#13978` (main) and `pkp/pkp-lib#13977` (stable-3_5_0), both open, not yet merged
- **Tracked in** [`docs/tracking/pkp-lib-triage.md`](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `pkp/pkp-lib#13976`
- **Checked** 2026-12-07, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

On a journal, press or server with ORCID switched on, the page that
ORCID's sign-in window returns to fails on the server when it is
opened without the "targetOp" value the app puts in its address, or
with a value the app does not know. The visitor gets a blank page with
a "500" server error instead of a "not found".

Every such visit writes a fatal error to the server's log, which sets
off the error alerts a host watches. It also sends a token request
with the journal's ORCID credentials to ORCID before it fails.

Search engine crawlers open the address without any query. With
`[general] sandbox = On` in `config.inc.php` (the install-wide switch
that stops all outside calls), or with ORCID off, the page answers
empty and nothing fails.

## Impact

- **Lost:** nothing.
- **Who:** hosts of journals, presses and servers with ORCID switched
  on, as often as a crawler or a person opens the address without a
  known "targetOp". A user who presses "Deny" on ORCID's page during
  registration returns, according to the issue's commenter, to step 2's
  address, which answers this `500`: the ORCID window shows a blank
  error page instead of a message. ORCID's live service was not
  checked. Connecting an iD from the profile, the registration page or
  an invitation works as before.
- **Way round:** none on screen; a host can only ignore the log lines.

Low: a crawler's visit costs only log noise. The "Deny" user chose not
to connect an iD, so nothing they wanted fails; what they meet is a
blank error page in the ORCID window where a message belongs: the
outcome is right, the screen is not.

## Steps to reproduce

Preconditions:

- PKP's default test dataset, OJS `main` (OMP and OPS the same; 3.5
  the same apart from the logs, below).
- `config.inc.php`: `[general] sandbox = Off` (the dataset's own
  value). With it On, the address answers an empty `200` on purpose.
  This is not ORCID's "Public Sandbox" API chosen below.
- `config.inc.php`, `main` only: `[logs] log_channel = errorlog` (the
  dataset's value), so that every line below lands in PHP's error log.
  With the template's `log_channel = daily`, the app's own lines go to
  `<files_dir>/logs/app-<date>.log` and only PHP's fatal error goes to
  PHP's error log. 3.5 has no `[logs]` setting.
- The server reaches ORCID's API, as an ordinary install does. A server
  that cannot reach it fails earlier, with an uncaught `ConnectException`
  from the token request instead of the error below (a separate fault,
  [pkp-e2e#1007](https://github.com/pkp/e2e/issues/1007)).
- ORCID on for the journal: sign in as `dbarnes`, Settings › Users &
  Roles › "ORCID", tick "Enable ORCID functionality", "ORCID API"
  "Public Sandbox", "Client ID" `APP-TEST`, "Client Secret"
  `test-secret`, "Save". Sign out. ORCID's sandbox refuses the token
  request of this unregistered client (`401` `invalid_client`), which
  the app catches. A registered client's refusal of a request without
  a code is caught the same way.

Signed out, in the browser's address bar:

1. Open `<base>/index.php/publicknowledge/orcid/authorizeOrcid`.
2. Open
   `<base>/index.php/publicknowledge/orcid/authorizeOrcid?targetOp=register?error=access_denied&error_description=User%20denied%20access`.

**Expected:** both answer `404 Not Found` (or `400`), with no fatal
error in the log and no request to ORCID.

**Observed:** both answer `500 Internal Server Error` with an empty
page, after a `302` to the same address with `/en/` in it. The log
first records ORCID's refusal of the token request, then the fatal
error (PHP 8.3). On `main` with `log_channel = errorlog`, both are in
PHP's error log:

```
production.ERROR: AuthorizeUserData::execute failed:
 Client error: `POST https://pub.sandbox.orcid.org/oauth/token` resulted in a `401 Unauthorized` response:
{"error":"invalid_client","error_description":"Client not found: APP-TEST"}
PHP Fatal error:  Uncaught Exception: Invalid targetOp in …/lib/pkp/classes/orcid/actions/AuthorizeUserData.php:223
Stack trace:
#0 …/lib/pkp/pages/orcid/OrcidHandler.php(122): PKP\orcid\actions\AuthorizeUserData->execute()
#1 [internal function]: PKP\pages\orcid\OrcidHandler->authorizeOrcid()
```

On 3.5 the refusal line goes to `<files_dir>/orcid.log`
(`… ERROR AuthorizeUserData::execute failed: …`) and the fatal error
to PHP's error log.

Control: `…/orcid/authorizeOrcid?targetOp=register` answers `200`
with the page whose script closes the ORCID window.

## Cause

`PKP\orcid\actions\AuthorizeUserData::execute()` (lib/pkp
`classes/orcid/actions/AuthorizeUserData.php`), called by
`OrcidHandler::authorizeOrcid()`, serves the return from ORCID's
sign-in window. It reads `targetOp` only at the end, in the `switch`
that writes the answer for each of its three callers (`register`,
`profile`, `invitation`). Its `default` branch (line 223) throws a
plain `\Exception('Invalid targetOp')`. Nothing catches it, so a
missing or unknown `targetOp`, which is a bad request, ends as a fatal
error and a `500`.

Before that `switch`, the method posts `code` to ORCID's
`oauth/token` whatever `targetOp` holds. With no `code` (a crawler's
visit) ORCID refuses, the `catch (ClientException …)` around the
request records the refusal, and the method goes on to the `switch`.
So every such visit also sends the journal's client ID and secret to
ORCID for nothing. Whether ORCID throttles or flags a client for
repeated refused token requests is not known.

The throw came into pkp-lib with the ORCID Profile plugin's code in
[c79f538c51](https://github.com/pkp/pkp-lib/commit/c79f538c51e8300366732f993edcd84fa18a18ff),
which wrapped the token request in that `try`/`catch`. In the plugin
the request had no `catch`, so a refused token failed before the
`switch` and its `default` was never reached this way. On 3.4 and
3.3 the same address still answers `500`, from another cause: an
uncaught `ClientException` from the token request, which has no
`try`/`catch` in the orcidProfile plugin. The fix below does not carry
over to those branches.

Reach:

- `targetOp` missing or unknown, signed out: seen on screen (steps 1
  and 2).
- `targetOp=submit` is listed in `OrcidHandler::authorize()` as a
  target that needs a signed-in user, but `execute()` has no `submit`
  case, so a signed-in user opening it gets the same `500` (read in the
  code). No screen builds that address.
- The return after "Deny" at ORCID: the issue's commenter saw ORCID
  send the registration page's window to
  `…/authorizeOrcid?targetOp=register?error=access_denied…`, because
  the `redirect_uri` already carries `?targetOp=register`. That address
  is step 2 (seen on screen); that ORCID's live service builds it was
  not checked.
- The same pattern, a plain `\Exception` for a bad request value, is
  in `PKPCatalogHandler::fullSize()` and `thumbnail()` (no or unknown
  `type`), `PKPUserHandler::authorizationDenied()` (a `message` that is
  not a locale key) and `PKPReviewerHandler` (`step` out of range)
  (read in the code). They are other surfaces with fixes of their own
  and are left out.

## Proposed fix

The open pull request `pkp/pkp-lib#13978` (and `pkp/pkp-lib#13977`
for `stable-3_5_0`, the same change) checks `targetOp` at the top of
`execute()`, after the "ORCID enabled" check and before the token
request, and answers an unknown one with Symfony's
`NotFoundHttpException`; the `default` branch goes. The diff
([`fix.diff`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/orcid-authorize-invalid-targetop-500/fix.diff)):

```diff
+use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
…
+        if (!in_array($this->request->getUserVar('targetOp'), ['register', 'profile', 'invitation'], true)) {
+            throw new NotFoundHttpException();
+        }
+
         $httpClient = Application::get()->getHttpClient();
…
-            default:
-                throw new \Exception('Invalid targetOp');
```

This is the pattern pkp-lib's page handlers already use for a missing
or wrong request value (`NotificationHandler::_validateUnsubscribeRequest()`,
`ReviewResponseHandler`): `PKPApplication::execute()` turns the
exception into a `404`.

The change was tried on `main` (OJS, OMP, OPS) and shows the Expected:
both addresses answer `404 Not Found`, no fatal error is logged, and no
token request goes to ORCID. These valid returns answered the same with
and without it:

- `targetOp=register`, signed out;
- `targetOp=invitation` with no invitation, signed out;
- `targetOp=profile`, signed out (sent to "Login");
- `targetOp=profile` as `dbarnes` (ORCID's refusal notice).

On `main` with `log_channel = daily` (the template's value) the `404`
is still written to `<files_dir>/logs/` as an error entry, as every
not-found page is on that channel: `PKPApplication::execute()` passes
each exception to `report()`, and `PKPExceptionHandler::shouldReport()`
returns true for all of them. That is an app-wide matter outside this
fix. 3.5's `execute()` has no `report()` call, so there the `404`
leaves no log entry.

**Alternatives:**

- `400 Bad Request` (Symfony's `BadRequestHttpException`):
  `PKPApplication::execute()` answers only `NotFoundHttpException` and
  `GoneHttpException` itself, so a `400` would still end as a `500`
  unless that method learns it too.
- Catch the exception in `OrcidHandler::authorizeOrcid()`: it leaves the
  token request to ORCID in place for every bad visit.

**What goes with it:**

- No stored data, API or hook changes.
- 3.4 and 3.3: the same visits answer `500` from another cause (Cause),
  so this change does not carry over. A fix there catches ORCID's
  refusal of the token request in the plugin's
  `OrcidProfileHandler::orcidAuthorize()` (3.4) or
  `OrcidHandler::orcidAuthorize()` (3.3).
- A unit test of `execute()` with no `targetOp` and an unknown one,
  expecting `NotFoundHttpException` and no HTTP call. To get past
  `OrcidManager::isEnabled()`, which reads the site through
  `Application::get()->getRequest()`, the test registers one Mockery
  mock of `APP\core\Request` as the registry's `request` (as
  `PKPTestCase::mockRequest()` does) and passes the same mock to
  `AuthorizeUserData`. The mock answers `getSite()` with a `Site` whose
  `orcidEnabled` is unset, `getContext()` with a context whose
  `orcidEnabled` is true, and `getUserVar('targetOp')` with the value
  under test. `PKPTestCase::mockGuzzleClient()` with
  `shouldNotReceive('request')` shows no call reaches ORCID. No ORCID
  test exists under `lib/pkp/tests` yet.
- The "Deny" return would then answer `404` in the ORCID window instead
  of telling the user that access was denied. Reading ORCID's `error`
  there is a separate change, as the issue's commenter notes.

Small: a few lines in one pkp-lib method and a unit test.

## Evidence

- Kept script:
  [`walk.js`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/orcid-authorize-invalid-targetop-500/walk.js)
  with [`lib.js`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/orcid-authorize-invalid-targetop-500/lib.js),
  on an install loaded from the default dataset:
  `STUB_DIR=<dir> PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/orcid-authorize-invalid-targetop-500/walk.js`
  (`PKP_E2E_LINE=stable-3_5_0` in front for 3.5; `MODE=nb` for the
  neighbour check). The test installs reach no outside service, so the
  server's token request goes through a local stand-in for ORCID's
  token endpoint (in `lib.js`, a copy of
  `shared/playwright/checks/sync/pkp-lib-13493/orcid-token-stub.js`):
  an HTTPS proxy the fleet's `[proxy]` points at, which answers
  `401` `{"error":"invalid_client","error_description":"Client not found: APP-TEST"}`,
  and which PHP trusts through `curl.cainfo` in an ini file on
  `PHP_INI_SCAN_DIR` when the fleet's server starts (the script's
  header gives the commands). With the test config's dead-port
  `[proxy]` instead, the token request cannot connect and the visit
  ends in an uncaught `ConnectException` before the `switch`, which is
  `docs/issues/U04-A18-orcid-popup-blank-when-orcid-unreachable.md`'s
  fault, not this one.
- Walked 2026-12-07 on PostgreSQL, PHP 8.3, the datasets of
  pkp/datasets `8e6a3ee1`: `main` OJS `baf7bfcec1`, OMP `8ce492d9b`,
  OPS `8302ec2302`, each with pkp-lib `33a47e07db`; `stable-3_5_0` OJS
  `2a8ff45160`, OMP `a8787f4f6`, OPS `92278a87ad`, each with pkp-lib
  `c9944f479a`. The six walks gave the same answers and the same
  fatal error; on 3.5 the refusal line was in the fleet's
  `<files_dir>/orcid.log` (`OrcidManager::writeLog()` on 3.5), on
  `main` in PHP's error log (the dataset's `log_channel = errorlog`).
  `log_channel = daily` was not walked: what it logs on `main` is read
  in the code (`PKPApplication::execute()`,
  `PKPExceptionHandler::shouldReport()` and `usesErrorLogChannel()`,
  `PKPContainer`'s `daily` channel, `<files_dir>/logs/app-<date>.log`). The stand-in
  logged the token request on every visit:
  `form{grant_type,client_id,client_secret}`, no `code`. The control's
  page script fails when opened in a tab (`opener` is null), as it
  would for any direct visit; it is not part of the finding.
- Fix trial: `node bin/try-fix.js apply shared/playwright/checks/issues/orcid-authorize-invalid-targetop-500/fix.diff ojs omp ops`,
  then, each on a freshly loaded dataset, the steps walk and the
  `MODE=nb` walk with the fix in, the revert, and the `MODE=nb` walk on
  the reverted code. `fix.diff` is `pkp/pkp-lib#13978`'s diff with its
  paths moved under `lib/pkp/`; `pkp/pkp-lib#13977`'s diff applies
  cleanly to the 3.5 file (`patch --dry-run`, the same file in the three
  apps), not walked there. In a pkp-lib clone apply `fix.diff` with
  `-p3`.
- Code read: `AuthorizeUserData::execute()` and
  `OrcidHandler::authorize()`/`authorizeOrcid()` on `main` and
  `stable-3_5_0` (the same `switch` and `default`, line 223 on both);
  `PKPApplication::execute()` (the `404` for `NotFoundHttpException`)
  and `getHttpClient()` (Guzzle's default `http_errors`, so a refusal
  is a `ClientException`) on both. Blame of line 223 on `main` leads to
  c79f538c51, the move from the plugin (`pkp/pkp-lib#9818`, merged
  2024-06-21). The unit test's route was read in `PKPTestCase`
  (`mockRequest()`, `mockGuzzleClient()`) and `OrcidManager::isEnabled()`;
  it was not written or run.
- 3.4, read at OJS and OPS `upstream/stable-3_4_0`, ORCID Profile
  plugin `f0c6c3d42c` (`OrcidProfileHandler::orcidAuthorize()`): the
  token request has no `try`, and `PKPApplication::getHttpClient()`
  (pkp-lib `origin/stable-3_4_0`) leaves `http_errors` on, so ORCID's
  refusal of a request without a code ends in an uncaught
  `ClientException` (a `500`) before the `switch`. Its
  `default: throw new Exception('Invalid target')` (plugin `83ebce7`)
  is reached only after ORCID grants a token, which these visits
  cannot get. 3.3, read at OJS and OPS `upstream/stable-3_3_0`, plugin
  `8b2a4b04be` (`pages/OrcidHandler.inc.php`): the same unguarded
  token request (a `500` from `ClientException`) and a
  `default: assert(false)`. On both branches the same visit still answers `500`
  (another cause); OMP bundles no ORCID plugin there.
- Upstream search (2026-12-07), pkp/pkp-lib, pkp/ojs, pkp/ops and
  pkp/orcidProfile, by "Invalid targetOp", `authorizeOrcid`,
  `AuthorizeUserData` and ORCID "access_denied": only the origin issue
  and its two pull requests.
- Unverified: whether ORCID throttles or flags a client for refused
  token requests (not documented in any source at hand); that ORCID's live service sends a
  "Deny" back as
  `?targetOp=register?error=…` (the issue's comment of 2026-12-06),
  and that crawlers are the source of the bare visits (the issue's
  log).
