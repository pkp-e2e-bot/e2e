# An address holding a byte that is not valid UTF-8 shows a blank server error instead of "404 Not Found"

- **Severity** low
- **Effort** small
- **Kind** defect
- **Crash** server
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: OJS, OMP, OPS (code; the journal part of the address)
  - 3.3: OJS, OMP, OPS (code; only with `zend.assertions = 1`: a stock production `php.ini` sets -1, and the address answers "404 Not Found")
- **Introduced** not traced; present since at least [a82d22d38c](https://github.com/pkp/pkp-lib/commit/a82d22d38c58f0098561c132a4d7e2329dc77402) (2008-06-25)
- **Upstream** `pkp/pkp-lib#13731` (open), this report's origin; PR `pkp/pkp-lib#13732` (open, `stable-3_3_0` only) changes only the 3.3 case with assertions on
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13731b`
- **Checked** 2026-12-08, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

When an address names the journal, press or server, the page, the
operation or an API endpoint with a byte that is not valid UTF-8 (such
as `%FF`), the server fails and the browser shows a blank page with
HTTP 500. The same address with any other character the app does not
allow, such as `*`, gets the "404 Not Found" page.

The address leads nowhere either way, so nothing is lost, but the
visitor sees a server failure rather than a page that is not there,
and each request writes a fatal error to the server log, where real
errors get lost among them.

On 3.3 only sites whose PHP runs assertions are hit (a development
setting); a stock production 3.3 site answers "404 Not Found".

## Impact

- **Lost**: nothing; a fatal error in the log per request.
- **Who**: anyone who opens such an address. No link the app builds
  holds such a byte; the pkp issue met them as crawler traffic.
- **Way round**: none needed.

Low: only the kind of failure and the log noise are wrong. It would be
medium if a link the app or a common indexer builds carried such a
byte, which nothing here shows.

## Steps to reproduce

Preconditions:

- The default dataset, OJS `main` (OMP and OPS alike): its one
  journal (press, server), `publicknowledge`. No sign-in is needed.
- `display_errors = Off` in `config.inc.php` (the template's
  default). With it on, the page shows the error text instead of a
  blank page.

Signed out, type each address in the browser's address bar:

1. `/index.php/x%FF/index` (the journal part)
2. `/index.php/%FF/index` (the journal part, the byte alone)
3. `/index.php/publicknowledge/x%FF` (the page part)
4. `/index.php/publicknowledge/index/x%FF` (the operation part)
5. `/index.php/publicknowledge/api/v1/x%FF` (an API endpoint)

**Expected**: what the same address with `*` (`%2A`) in place of
`%FF` answers: steps 1, 3 and 4 the "404 Not Found" page; step 2 the
journal's home page, because nothing is left of the journal part, so
the site's home answers, and a site with one journal redirects there
(with two journals it would show the site's home page); step 5 the
API's 404,
`{"error":"api.404.endpointNotFound","errorMessage":"The requested URL was not recognized."}`.

**Observed** (PHP 8.3): every step answers HTTP 500 with an empty
body, and the browser shows a blank page. The server log, for each:

```
PHP Fatal error:  Uncaught TypeError: PKP\core\Core::cleanFileVar(): Return value must be of type string, null returned in lib/pkp/classes/core/Core.php:51
```

Control: `/index.php/nosuchjournal/index` answers "404 Not Found".

## Cause

`cleanFileVar()` in `lib/pkp/includes/functions.php` (line 55 on
`main`), which `Core::cleanFileVar()` wraps, cleans each part of the
address with `preg_replace('/[^\w\-]/u', '', $var)`. With the `u`
modifier PCRE refuses a subject that is not valid UTF-8, and
`preg_replace()` returns `null` instead of a string
(`PREG_BAD_UTF8_ERROR`), against the function's rule, "removes any
characters except alphanumeric characters, underscores, and dashes".

On `main` and 3.5, `Core::cleanFileVar(string $var): string` declares
a string return since pkp-lib
[657efbae75](https://github.com/pkp/pkp-lib/commit/657efbae75dba6609aba3fd053171d7640745795)
(2024, typehinting clean-up, `pkp/pkp-lib#10072`), so the `null`
becomes a `TypeError` on the first part of the address PHP cleans. On
3.4 `Core::cleanFileVar()` has no return type, but
`Core::getContextPath(): string` (pkp-lib
[19fa59d556](https://github.com/pkp/pkp-lib/commit/19fa59d55693924181fa35ff64bc841530ccc040),
2023, `pkp/pkp-lib#8706`) fails the same way for the journal part.

On 3.3 `Core::getContextPaths()` stores the `null`, and
`PKPRouter::getRequestedContextPath()` runs
`assert(isset($this->_contextPaths[…]))` on it. With
`zend.assertions = 1` (PHP's compiled default when no `php.ini` is
loaded, and `php.ini-development`'s) that throws an `AssertionError`,
the error `pkp/pkp-lib#13731` reports. With -1 (`php.ini-production`)
the `null` goes on: `PKPHandler::getTargetContext()` sees a path that
is neither `'index'` nor `''`, `getContext()` finds no journal, and
`handle404()` answers "404 Not Found", the intended answer.

Reach of the cause (every caller of `cleanFileVar()`):

- `Core::getContextPath()`, `Core::getPage()`, `Core::getOp()`: the
  journal, page and operation parts of every page request (steps 1 to
  4, seen in the walk).
- `APIRouter::getVersion()` and `getEntity()`: the API's version and
  endpoint parts (step 5, seen in the walk).
- `ConvertLogFile::getContextPaths()`, `getPage()` and `getOp()`: the
  access-log conversion tools (`lib/pkp/tools/convertApacheAccessLogFile.php`,
  `lib/pkp/tools/convertUsageStatsLogFile.php`) and the 3.4 upgrade's
  `I8508_ConvertCurrentLogFile` (read in the code, not run).
- The other `/u` patterns in pkp-lib (`PKPString::html2text()`,
  `CitationListTokenizerFilter`) work on stored content, not on the
  address; left out.

## Proposed fix

Make `cleanFileVar()` keep its rule for any input: when the `u` pattern
refuses the value, remove the disallowed bytes without it
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/address-invalid-utf8-segment-server-error/fix.diff),
the same for OJS, OMP and OPS):

```diff
 // lib/pkp/includes/functions.php
 function cleanFileVar($var)
 {
-    return preg_replace('/[^\w\-]/u', '', $var);
+    // A value that is not valid UTF-8 makes the /u pattern fail with null (PREG_BAD_UTF8_ERROR):
+    // remove what is not allowed byte by byte instead, so the result is always a string
+    return preg_replace('/[^\w\-]/u', '', $var) ?? preg_replace('/[^\w\-]/', '', $var);
 }
```

Valid input goes through the first pattern as before, so every
address that works today is cleaned the same. An invalid one keeps
only its ASCII letters, digits, `_` and `-`, and then routes like any
address with a refused character: `x%FF` becomes `x`, an unknown
journal, and answers "404 Not Found". It applies as written to 3.5
and 3.4.

Tried on `main` (OJS, OMP and OPS): with the fix in, steps 1 to 5
show what Expected says; the `*` addresses, the journal's home and
About pages, an API list and an unknown journal answer the same with
the fix in and out, with no error in the server log.

**Alternatives**

- `?? ''` on the first `preg_replace()`: also ends the 500, but an
  address such as `/index.php/x%FF/index` then loses its whole journal
  part and leads to the site's home page instead of "404 Not Found".
- `mb_scrub()` before the pattern: depends on the server's
  `mbstring.substitute_character`, which can put letters in place of
  the bad byte.
- Removing the 3.3 `assert()`, as `pkp/pkp-lib#13732` does: `main`
  and 3.5 have no such assertion (the `null` fails the return types
  there), so the change cannot be applied or tried on them.

**What goes with it**

- A unit test of `Core::cleanFileVar()` with `"x\xFF"`, `"\xFF"`,
  `"a*b"` and a valid multibyte value: a new
  `tests/classes/core/CoreTest.php` in pkp-lib (none exists).
- A backport to 3.3, if the team makes one: in 3.3's
  `Core::cleanFileVar()` (`classes/core/Core.inc.php`), keep
  `PKPString::regexp_replace('/[^\w\-]/', '', $var)` and add
  `?? preg_replace('/[^\w\-]/', '', (string) $var)` after it, a plain
  `preg_replace()` without `u`. Not in `PKPString::regexp_replace()`
  itself, which many callers share.

Small: one line in one function on `main`, 3.5 and 3.4, and one line
in 3.3's `Core::cleanFileVar()` for a backport.

## Evidence

- Kept script:
  [shared/playwright/checks/issues/address-invalid-utf8-segment-server-error/walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/address-invalid-utf8-segment-server-error/walk.js),
  takes steps 1 to 5 signed out and records each answer and the
  server log lines; a second mode takes only the control requests
  (the five addresses with `%2A`, the home and About pages,
  `api/v1/_submissions`, `/index.php/nosuchjournal/index`). Walked on
  `main` and `stable-3_5_0`, OJS, OMP and OPS, each install freshly
  reset to PKP's default dataset (PostgreSQL, PHP 8.3,
  `display_errors = Off`).
- Tips: `main` OJS baf7bfcec1, OMP 8ce492d9b, OPS 8302ec2302 (each
  `lib/pkp` 33a47e07db); `stable-3_5_0` OJS 2a8ff45160, OMP a8787f4f6,
  OPS 92278a87ad (`lib/pkp` c9944f479a); 3.4 and 3.3 read at `lib/pkp`
  `origin/stable-3_4_0` c0bff44f51 and `origin/stable-3_3_0`
  1b0700cb7f (apps `upstream/stable-3_4_0` 792fe5d38b,
  `upstream/stable-3_3_0` 51f4b53f37).
- 3.4 code read: `includes/functions.php::cleanFileVar()` (same
  pattern), `Core::cleanFileVar()` (untyped),
  `Core::getContextPath(): string`,
  `PKPRouter::getRequestedContextPath(): string`. There
  `Core::getPage()` and `getOp()` return the `null` untyped, and
  `PKPPageRouter::route()` treats an empty page as the default page,
  so steps 3 and 4 likely open the home page rather than fail;
  step 5 on 3.4 (`APIRouter::getEntity()` untyped) is not settled.
- 3.3 code read: `Core::cleanFileVar()` is
  `PKPString::regexp_replace('/[^\w\-]/', …)`, which adds the `u`
  modifier (`PCRE_UTF8`) when `client_charset` is `utf-8`;
  `Core::getContextPaths()` stores the `null`;
  `PKPRouter::getRequestedContextPath()` asserts `isset()` on it;
  with assertions off, `PKPHandler::getTargetContext()` (reached from
  `IndexHandler::index()` for step 1), `ContextDAO::getByPath()` (casts
  the `null` to `''`, no row) and `handle404()`. 3.3's
  `Core::getPage()` and `getOp()` are untyped like 3.4's.
- Introduced: `git log -S` on the pattern finds it in pkp-lib
  a82d22d38c (2008, "Initial add", as `String::regexp_replace()` with
  `PCRE_UTF8`), moved to `includes/functions.inc.php` by 9bd23206ed
  (2021, `pkp/pkp-lib#6091`). The 500 whatever the assertion setting
  comes from the later return types (Cause), so no one change made the
  line wrong.
- `pkp/pkp-lib#13732`'s diff (read from github.com): its router hunk
  replaces 3.3's `assert()` in
  `PKPRouter.inc.php::getRequestedContextPath()` with `return null`.
- Upstream search 2026-12-08 (pkp/pkp-lib, pkp/ojs, pkp/omp, pkp/ops,
  pkp/ui-library; `cleanFileVar`, the `TypeError` text, "invalid
  UTF-8", "malformed UTF-8", `getContextPath TypeError`,
  `PREG_BAD_UTF8`): only `pkp/pkp-lib#13731` and `pkp/pkp-lib#13732`.
- Unverified: 3.4 and 3.3 on screen (code only); the log conversion
  tools on an access log holding such an address (whether the logged
  address reaches `cleanFileVar()` still encoded was not read); MySQL
  and MariaDB (the code path does not touch the database).
