# A Search results address whose page number is not a number opens a completely blank page

- **Severity** low
- **Effort** small
- **Kind** defect
- **Crash** server
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: OJS, OMP, OPS (code)
  - 3.3: OJS, OMP, OPS (code; on PHP 8)
- **Introduced** not traced; present since at least [99344aa68b](https://github.com/pkp/pkp-lib/commit/99344aa68bdc107ccb463f0397f70b0b04687d36) (2008-10-16)
- **Upstream** `pkp/pkp-lib#13982` (fix in PR `pkp/pkp-lib#13984`, not yet in main; PR `pkp/pkp-lib#13983` for 3.5)
- **Tracked in** spec U15 [A13](https://github.com/pkp/e2e/blob/main/docs/specs/U15-search.md#a13)
- **Checked** 2026-12-07, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

Update 2026-12-07: `pkp/pkp-lib#13982` and its two pull requests were
found, and the pull request's change was tried and is now the Proposed
fix.

## Summary

A reader who opens a bookmarked or hand-edited Search results address
whose page number is not a number (`searchPage=abc`) gets a completely
blank page: no heading, no search form, no message of any kind. The
server fails on the request because it uses the page number without
checking that it is a number. OJS's site-wide Search page fails the
same way as a journal's. On `main` it takes a search that finds
something; on 3.5 every search fails.

Nothing is lost, and the reader gets back with the browser's back button
or the journal's address. No link on any page gives such an address, so
only a typed, mangled or shared one reaches it.

## Impact

- **Lost**: only the search, which the reader runs again. Each such
  request writes a fatal PHP error to the site's server log.
- **Who**: any visitor, signed in or not, who opens such an address on a
  journal's, press's or server's Search page, or on OJS's site-wide one.
  Crawlers send such addresses too: `pkp/pkp-lib#13982` reports
  `searchPage=javascript:test` arriving often enough to fill the error
  logs of the journals its reporter hosts.
- **Way round**: the browser's back button, or the journal's address
  typed again, then "Search" in the header.

Low: the reader gets back in one step and searches again; a link on a
page that produced such an address would raise it to medium.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for `main` or `stable-3_5_0` (OJS, OMP or
  OPS), context
  `publicknowledge`, with its own `config.inc.php` (`display_errors =
  Off`, as shipped). With `display_errors = On` the page prints the
  error text instead of staying blank. Not signed in.

Steps:

1. Open the journal's (press's, server's) home page and choose "Search"
   in the header.
2. Type `Antimicrobial` (OJS), `Bricks` (OMP) or `efficacy` (OPS) in the
   box and press "Search". The results list the matching item (on OPS
   two preprints, 6 and 7). On `main` the search must find something;
   on 3.5 any search will do.
3. In the browser's address bar, add `&searchPage=abc` to the end of the
   results address
   (`/index.php/publicknowledge/en/search/index?query=Antimicrobial&…&searchPage=abc`)
   and open it.

**Expected**: the Search page with the first page of results and the word
still in the box, as `searchPage=0` or `searchPage=-1` gives.

**Observed**: a blank page with no text at all. The response is
`500` with an empty body, and the server log has (OJS `main`, lib/pkp
33a47e07db, PHP 8.3):

```
PHP Fatal error:  Uncaught TypeError: Unsupported operand types: string - int in …/lib/pkp/lib/vendor/laravel/framework/src/Illuminate/Database/Query/Builder.php:3146
Stack trace:
#0 …/lib/pkp/lib/vendor/laravel/framework/src/Illuminate/Database/Query/Builder.php(3554): Illuminate\Database\Query\Builder->forPage()
#1 …/lib/pkp/classes/search/engines/DatabaseEngine.php(238): Illuminate\Database\Query\Builder->paginate()
#2 …/lib/pkp/lib/vendor/laravel/scout/src/Builder.php(475): PKP\search\engines\DatabaseEngine->paginate()
#3 …/lib/pkp/pages/search/SearchHandler.php(48): Laravel\Scout\Builder->paginate()
#4 …/lib/pkp/pages/search/SearchHandler.php(33): PKP\pages\search\SearchHandler->search()
```

The same address with `&searchPage=9` shows "No Results" (OMP: "No titles
were found which matched your search for "Bricks".") with the word kept
in the box. On OJS the site-wide Search page
(`/index.php/index/search/search?query=Antimicrobial&searchPage=abc`)
gives the same blank page.

## Cause

`PKPHandler::getRangeInfo()` (`lib/pkp/classes/handler/PKPHandler.php`,
lines 452–453) reads the page number from the request and only replaces
it when it is `empty()`:

```php
$pageNum = $request->getUserVar(self::getPageParamName($rangeName));
if (empty($pageNum)) {
```

Any other value, `"abc"` included, goes into `new DBResultRange($count,
$pageNum)` as it was typed, and every reader of that range does
arithmetic with it. Since PHP 8, arithmetic on a non-numeric string
throws a `TypeError` (PHP 7 only warned). Nothing catches it, so the
request ends in a 500 with no page.

On `main` `SearchHandler::search()` hands the value to the search
engine's `paginate()`, and Laravel's `Builder::paginate()` calls
`forPage()`, which computes `($page - 1) * $perPage`, only when the
total is not zero
(`$results = $total ? $this->forPage($page, $perPage)->get($columns) : new Collection;`);
`LengthAwarePaginator` itself falls back to page 1 for a value that is
not a whole number. So a search that finds nothing renders "No Results"
normally. On 3.5 and 3.4 the value reaches
`SubmissionSearch::retrieveResults()`, which counts the results
(`$totalResults = count($results);`, line 300 on 3.5) and then computes
`$itemsPerPage * ($page - 1)` whatever the count: it has no
short-circuit for zero results like Laravel's, so every search fails
(3.5's trace ends in `lib/pkp/classes/search/SubmissionSearch.php:303`).
A search plugin on the `SubmissionSearch::retrieveResults` hook receives
the same raw `$page`.

Reach of the same unchecked value:

- The Search page on OJS, OMP and OPS (walked on `main` and 3.5), and
  OJS's site-wide Search page (opened by address on `main` and 3.5).
  A search with no results fails on 3.5 on all three apps (opened by
  address) and not on `main`.
- A category's page (`/catalog/category/<path>?categoryPage=abc`), which
  calls `getRangeInfo($request, 'category')` and the same `paginate()` on
  `main`, so a category with items fails (code; the default dataset has
  no categories).
- OJS's journal home page when it lists recent articles instead of the
  current issue (a journal with no issues, or a theme set that way):
  `IndexHandler::index()` computes `max(0, $rangeInfo->page - 1)` with
  `publishedPublicationsPage` (code).
- The legacy grids' paging (`GridHandler::getGridRangeInfo()`,
  `GeneralPagingFeature`), whose page number reaches `DAO::retrieveRange()`'s
  `max(0, $dbResultRange->getPage() - 1)` (code; the grids' own links
  always send a number).
- The OpenSearch engine's `paginate()` computes `($page - 1) * $perPage`
  from the same value (code).
- OJS's "Recommend Articles by Author" plugin (off in the default
  dataset) on an article page:
  `RecommendByAuthorPlugin` calls `getRangeInfo($request,
  'articlesBySameAuthor')` and computes `$itemsPerPage * ($page - 1)`.
  Its `isValid()` check does not stop `"abc"`, since `"abc" >= 0` is
  true on PHP 8 (code).
- OJS's "Recommend Similar Articles" plugin (off in the default dataset):
  `RecommendBySimilarityPlugin` calls `getRangeInfo($request,
  'articlesBySimilarity')` and computes `($rangeInfo->getPage() - 1) *
  $rangeInfo->getCount()` (code).
- The grid of submission file components: `GenreGridHandler::loadData()`
  passes `getRangeInfo($request, $this->getId())` to `GenreDAO`'s
  `retrieveRange()` (code).

## Proposed fix

The change in `pkp/pkp-lib#13984` (main) and `pkp/pkp-lib#13983`
(stable-3_5_0) keeps the page number only when it is a number above
zero, and treats anything else as "no page given"
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/search-text-page-number-blank-page/fix.diff),
the pull request's pkp-lib change, with its paths under `lib/pkp/`):

```diff
         $pageNum = $request->getUserVar(self::getPageParamName($rangeName));
+        $pageNum = is_numeric($pageNum) && (int) $pageNum > 0 ? (int) $pageNum : null;
         if (empty($pageNum)) {
```

`getRangeInfo()` is the one place that turns a request into a page range,
so the change covers every caller together: the Search page, the
category pages, OJS's home-page list, the two OJS recommendation
plugins, `GenreGridHandler` and the grids' paging. It follows how the method already treats a
page remembered in the session, which it accepts only when
`is_numeric()`, and how the apps read a page number from a path
argument: `IssueHandler::archive()` (OJS), `CatalogHandler::page()`
(OMP) and `PreprintsHandler::index()` (OPS) cast it with `(int)`. A
word, 0 or a negative number is now treated as no page given, as an
empty value always was: the page the session remembers for that list
when the caller passes `$contextData`, and page 1 otherwise. A number
that is not whole (`1.5`, `1e2`) passes `is_numeric()` and is truncated
by the cast (to 1 and 100), not refused, which is harmless.

Tried on `main` on OJS, OMP and OPS: the Steps' address shows the Search
page with the result listed and the word in the box. `searchPage=1`, 0,
-1 and 9 on the word's results, and paging an empty search at one item
per page (OJS, OPS), gave the same pages with and without the change.

**Alternatives**:

- Cast with `(int)` and test `< 1` in place of `empty()`: the same
  result for every input tried, one line longer.
- Cast in each caller (`SearchHandler`, `PKPCatalogHandler`,
  `IndexHandler`, the two recommendation plugins, `GenreGridHandler`,
  the grids' paging): seven places to keep in step, and every new
  caller to remember it.
- Validate in `DBResultRange`'s constructor: the range is built in many
  places that already pass numbers, and the request is where the bad
  value comes from.
- Answer 404 for a page number that is not a number: stricter, but a
  page number past the last page already shows the list's own empty
  state rather than a 404, so page 1 is the consistent answer.

**What goes with it**:

- A grid or list that is given a word as its page number now opens on
  its first or remembered page instead of failing.
- Backport: the lines around it are the same on `stable-3_4_0`, and on
  `stable-3_3_0` in its tab-indented `PKPHandler.inc.php`, so the line
  applies there as written (on 3.3 with tabs).
- Guard: the pull requests change only `PKPHandler.php` and add no
  test. Add a unit test in pkp-lib for `PKPHandler::getRangeInfo()` with
  page numbers `abc`, `0`, `-1` and `3`. The method is static, so the
  test passes a request stub whose `getUserVar()`, `getContext()` and
  `getSession()` answer.

Small: one line in one shared method and a unit test.

## Evidence

- Kept script:
  [walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/search-text-page-number-blank-page/walk.js)
  takes the Steps as a visitor on OJS, OMP and OPS, and records each
  page's status, heading, text, results and the server log lines the
  request wrote. Run from the pkp-e2e repo on an install loaded from the
  default dataset:
  `PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/search-text-page-number-blank-page/walk.js`
  (`PKP_E2E_LINE=stable-3_5_0` in front for 3.5). With `NB=1` it runs
  only the check of what the fix must leave alone: page numbers 1, 0, -1
  and 9 on the word's results, and (OJS, OPS) "Items per page" set to 1
  by `rvaca` under Settings › Website › Setup › Lists, then the page
  links "2" and ">>" of a search with an empty box, which lists every
  published item (OJS has two, so its page "2" is already the last).
- Walked on `main` and `stable-3_5_0`, OJS, OMP and OPS, on PostgreSQL,
  each install freshly loaded from pkp/datasets e8dafbc (2026-10-02),
  with the dataset's `config.inc.php` (`display_errors = Off`), and
  walked again on 2026-12-07 on installs loaded from pkp/datasets
  8e6a3ee1 (2026-12-07): the same 500 on both branches, the control
  unchanged; the trace in Observed is from that walk. The fix trial
  used the diff of `pkp/pkp-lib#13984` (identical to that of
  `pkp/pkp-lib#13983`) on `main`; the `NB=1` check ran with it and
  again without it (OJS's ">>" link is absent both times, its page "2"
  being the last). A search with no
  results (`query=zzqqxx&searchPage=abc`) and OJS's site-wide Search page
  were opened by address on the same installs, not by the kept script:
  no results gave "No Results" on `main` and a blank 500 on 3.5 (OJS,
  OMP, OPS); the site-wide page gave a blank 500 on both. On 2026-12-07
  the issue's own address shape (`searchPage=javascript:test`) was
  opened on the same installs: on `main` a 500 for `query=signalling`
  (OJS, OPS) and `query=bomb` (OMP), "No Results" for a word that finds
  nothing; on 3.5 a 500 for every word tried. The failure is
  PHP arithmetic, not SQL, so MySQL is expected to behave the same (not
  checked).
- Tips walked 2026-12-07: `main` OJS baf7bfcec1, OMP 8ce492d9b, OPS
  8302ec2302 (lib/pkp 33a47e07db in all three); `stable-3_5_0` OJS
  2a8ff45160, OMP a8787f4f6, OPS 92278a87ad (lib/pkp c9944f479a).
  Read 2026-12-07: `stable-3_4_0` OJS 792fe5d38b, OMP a8de4e90f, OPS
  145015da42, lib/pkp c0bff44f51; `stable-3_3_0` OJS 51f4b53f37, OMP
  3dac4736c, OPS d9d32f946c, lib/pkp 1b0700cb7f: the same
  `getRangeInfo()` lines and each app's `SearchHandler` passing
  `getRangeInfo($request, 'search')` to `retrieveResults()`.
- Code reads beyond those the Cause names: on `main`, Laravel's
  `Query\Builder::paginate()` and `forPage()`, `DBResultRange`, and the
  page readers of the three apps named in the Proposed fix. On 3.5, the
  apps' `pages/search/SearchHandler.php`. On 3.4, the same two lines of
  `getRangeInfo()`, the three apps' `SearchHandler` calling it, and
  `SubmissionSearch::retrieveResults()` (pkp-lib requires PHP 8.0.2
  there). On 3.3, the same lines in `PKPHandler.inc.php`, the three apps'
  `SearchHandler` and `SubmissionSearch.inc.php`'s
  `$itemsPerPage * ($page-1)`: a `TypeError` on PHP 8, a warning and a
  negative offset on PHP 7.
- Introduced: `git blame` on the two lines lands on the PSR-12 reformat
  e3f570bc37 (2021), then a 2012 file move; the `if (empty($pageNum))`
  line is in 99344aa68b (2008-10-16, "#3818# template abstraction"), the
  oldest commit read.
- Upstream: searched 2026-12-07 (pkp/pkp-lib, pkp/ojs, pkp/omp, pkp/ops, pkp/ui-library:
  `searchPage`, `getRangeInfo`, `DBResultRange page`, "Unsupported
  operand types" search, "search page number 500"): `pkp/pkp-lib#13982`
  and its PRs `pkp/pkp-lib#13984` and `pkp/pkp-lib#13983`;
  `pkp/pkp-lib#13731` (PHP 8 errors in `getRangeInfo()` and elsewhere)
  covers an items-per-page of 0, not a page number that is not a
  number.
- Not walked: the category page, OJS's recent-articles home page, the
  two OJS recommendation plugins and the components grid (code only, as
  the Cause marks them; the plugins are read in OJS `main`'s
  `plugins/generic/recommendByAuthor` and `recommendBySimilarity`). The e2e guard is a **Planned**
  item for U15 Rule 8 (a word as the page number opens the first page).
