# With "Recommend Similar Articles" on, each article page runs its search for similar articles four times

- **Severity** medium
- **Effort** small
- **Kind** regression
- **Affects**
  - main: OJS
  - 3.5: OJS (from 3.5.0-2)
  - 3.4: none (code)
  - 3.3: none (code)
- **Introduced** `pkp/pkp-lib#11715` and `pkp/ojs#5054` (main), `pkp/pkp-lib#11714` and `pkp/ojs#5053` (3.5), for `pkp/pkp-lib#11682` · [c5c583d415](https://github.com/pkp/pkp-lib/commit/c5c583d415163dbadf60926aa84f0dd2c9776fd6), [cdf6d04bc8](https://github.com/pkp/pkp-lib/commit/cdf6d04bc8dc5339386de4874918b6d1e957ee14) · 2025-08-20 · Alec Smecher (asmecher)
- **Upstream** `pkp/pkp-lib#13557` (open), this report's origin; fix in PR `pkp/ojs#5950` (open, against `stable-3_5_0` only; it does not apply to main as written), covering the search but not the issue lookup
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `pkp/pkp-lib#13557`
- **Checked** 2026-12-08, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

When a journal has the "Recommend Similar Articles" plugin on, every
view of an article page with keywords runs the same search for similar
articles four times, plus once more to count the matches, although a
single run would give both the list and the count.

Each run looks for the article's keywords inside the titles, author
names and other text of every submission on the site, so each run takes
longer as the site grows, and the page waits for all of them. The
origin issue measured about 7 s per run on a journal whose database is
28 MB, and article pages of about 30 s. Run once, the page would take
about a quarter of that. Turning the plugin off makes the pages fast
again, but it removes the list.

## Impact

- **Lost.** Reading time. In the origin issue (OJS 3.5.0.4, a 28 MB
  database that fits in memory), the page logged four runs of about
  7 s each and a count of about 2 s, so 28–30 s per article page,
  against 0.10–0.15 s with the plugin off. The issue's own estimate
  for running the search once is about 7 s: the repetition costs about
  three quarters of the wait, and the search itself the rest.
- **Who.** Every reader, and every search engine or other crawler, on
  each view of an article that has keywords, in a journal that turned
  the plugin on (it is off on a new journal). Since 3.5.0-2.
- **Way round.** Settings › Website › "Plugins": untick "Recommend
  Similar Articles", which removes the "Similar Articles" list.

Medium: the article page still opens with everything on it, only
slowly, and the journal can turn the plugin off. It would be high if
readers or crawlers gave up on these pages, or if the repeated runs
slowed the rest of the site; neither the origin issue nor this walk
shows that.

## Steps to reproduce

Preconditions:

- PKP's default test dataset, OJS `stable-3_5_0` (the Observed below
  comes from it; `main` differs as noted): journal `publicknowledge`,
  whose issue "Vol. 1 No. 2 (2014)" is published. Article 1 ("The
  Signalling Theory Dividends: A Review Of The Literature And Empirical
  Evidence") is published in it, and its published version carries the
  keywords "Professional Development" and "Social Transformation", in
  both the `stable-3_5_0` and the `main` dataset. No other published
  article has keywords, so steps 2 to 4 give a second article the same
  two, so the list has an item.
- In `config.inc.php`, `[database]`, `debug = On`. The app then writes
  every SQL statement it runs into the PHP error log, numbered, so the
  statements of one page view can be counted.

Steps:

1. Sign in as `rvaca` (Journal manager). Settings › Website ›
   "Plugins": tick "Recommend Similar Articles". Sign out.
2. Sign in as `dbarnes`. Open submission 5, "Genetic transformation of
   forest trees" (Production).
3. Publication › "Metadata": under "Keywords" type "Professional
   Development" and press Enter, then "Social Transformation" and Enter;
   "Save".
4. Publication › "Issue" › "Assign to Issue", pick "Vol. 1 No. 2
   (2014)", "Save"; then "Schedule For Publication" and "Publish". Sign
   out. [main: "Schedule For Publication", "Assign To Current/Back
   Issue", Issue "Vol. 1 No. 2 (2014)", then "Publish".]
5. Signed out, open article 1's page
   (`/index.php/publicknowledge/article/view/1`). In the lines the PHP
   error log gained for that request, count the statements that contain
   `LOWER(ps.setting_value)`.

**Expected.** One such statement: the search runs once.

**Observed.** The page shows "Similar Articles" with "Diaga Diouf,
Genetic transformation of forest trees , Journal of Public Knowledge:
Vol. 1 No. 2 (2014)". The log holds five statements with the search
in them, a count and four runs of the list, each bound to the words
"professional", "development", "social" and "transformation" (cut to
their start and the search's fragment, as PostgreSQL logs it):

```
111: Database query
select count(*) as aggregate from "submissions" as "s" … where "ps"."setting_name" = ? and LOWER(ps.setting_value)::text LIKE CONCAT('%', LOWER(?), '%')) …
112: Database query
select "s".* from "submissions" as "s" … where "ps"."setting_name" = ? and LOWER(ps.setting_value)::text LIKE CONCAT('%', LOWER(?), '%')) …
123: Database query
select "s".* from "submissions" as "s" … where "ps"."setting_name" = ? and LOWER(ps.setting_value)::text LIKE CONCAT('%', LOWER(?), '%')) …
125: Database query
select "s".* from "submissions" as "s" … where "ps"."setting_name" = ? and LOWER(ps.setting_value)::text LIKE CONCAT('%', LOWER(?), '%')) …
127: Database query
select "s".* from "submissions" as "s" … where "ps"."setting_name" = ? and LOWER(ps.setting_value)::text LIKE CONCAT('%', LOWER(?), '%')) …
```

On `main` the log holds the count and three runs of the list, bound to
the one word "Array". The list never shows on `main`, a separate fault
([pkp/e2e#215](https://github.com/pkp/e2e/issues/215)), and while a
list is empty the page does not loop over it, which saves one run.

Article 17, which has no keywords, runs no such statement on either
version.

## Cause

`RecommendBySimilarityPlugin::buildTemplate()`
(`plugins/generic/recommendBySimilarity/RecommendBySimilarityPlugin.php`,
lines 126–131 on `main`, 85–91 on 3.5) counts the matches with
`$collector->getCount()`, then keeps the collector's `getMany()`, a
`LazyCollection`, and hands it on. The list is then walked four times:
`$submissions->map(…)->toArray()` for the issue lookup (line 137; 97
on 3.5), `$submissions->count()` for the "end" number (line 155; 115 on
3.5), and `articleFooter.tpl`'s `isEmpty()` (line 10) and `{foreach}`
(line 16).

Since `pkp/pkp-lib#11682` ("Optimize the software"), `getMany()` runs
its query inside the `LazyCollection`'s generator, so every walk runs
the statement again. On 3.5 this is the submission `DAO::getMany()`
(`lib/pkp/classes/submission/DAO.php` line 115). On `main` it is
`EntityDAO::getMany()` (`lib/pkp/classes/core/EntityDAO.php` line
104), into which pkp-lib c6babb5dbe (`pkp/pkp-lib#13003`) moved the
submission DAO's `getMany()` unchanged. Before `pkp/pkp-lib#11682` the
DAO ran `->get()` once and the `LazyCollection` only turned the fetched
rows into objects, so the plugin's walks repeated no query. The change
kept the query from running for a collection nobody walks; the plugin,
which walks its collection four times, was not changed with it.

The same method keeps a second lazy collection. `$issues` comes from
`Repo::issue()->getCollector()->…->getMany()`, which the same change
made lazy in OJS's issue `DAO` (3.5: `classes/issue/DAO.php` line 118;
`main`: `EntityDAO`). `articleFooter.tpl` line 18 calls
`$articlesBySimilarity->issues->get(…)` once per listed article, and a
`LazyCollection`'s `get()` walks it, so the issue query runs once per
item, up to ten times a page. It is a lookup by id, not a text search.
On 3.5, with two articles listed (the wider check under Proposed fix),
the page read the issues table twice for the list.

Each search run costs this much because of what it is.
`Collector::getQueryBuilder()` (`lib/pkp/classes/submission/Collector.php`,
the "Search phrase" block, lines 671–753 on `main`, 622–712 on 3.5)
builds, for each word of the phrase (the plugin passes at most 20,
its `MAX_SEARCH_KEYWORDS`), `IN (…)` subqueries that match
`LOWER(…) LIKE CONCAT('%', LOWER(?), '%')`: on `main` against
publication titles and abstracts, keyword, subject and discipline
entries, and author names and ORCIDs; on 3.5 against titles and author
names, beside a lookup in the search index. The subqueries are not
limited to the journal, and no index serves a pattern that starts with
`%`, so each run reads every such row on the site. On 3.5 the list is
also ordered by search ranking, with two correlated subqueries per row.

Reach:

- `main` runs the list three times while its list never shows
  ([pkp/e2e#215](https://github.com/pkp/e2e/issues/215)); once that is
  fixed it will run it four times, as 3.5 does (read in the code).
- Other `getMany()` results walked more than once (code): for example
  `WebFeedGatewayPlugin` (`first()`, then the feed template's loop),
  `SitemapHandler` (published issues), `BrowseBlockPlugin` (child
  categories) and `Dc11SchemaArticleAdapter` (galleys). Each repeats a
  lookup filtered by context, issue or id, not a text search. They are
  left out of this report.
- "Recommend Articles by Author" walks its `getMany()` once (code).
- Stored data: none.

## Proposed fix

Run the search once in `buildTemplate()`, as the open PR `pkp/ojs#5950`
does, and make the issue lookup eager too. The PR takes the matching
ids with `getIds()`, counts them for the total, and loads only the
current page's submissions by id, as an eager collection, in the
search's order. It leaves `$issues` lazy, so this fix adds `->collect()`
to it, as callers that walk a result more than once already do
(`getMany()->collect()` in the review assignment `DAO` and the body
text `Repository`; `getMany()->remember()` in the submission schema
map). The PR is written for `stable-3_5_0`; on `main` its
`->orderBy(Collector::ORDERBY_SEARCH_RANKING)` line has to go, since
that order left `main` with pkp-lib 4155f5be39 (`pkp/pkp-lib#13106`).
The diffs: [`fix.diff`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/recommend-similar-search-repeated/fix.diff)
for `main`,
[`fix-stable-3_5_0.diff`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/recommend-similar-search-repeated/fix-stable-3_5_0.diff)
for 3.5 (the PR as it stands, plus the `->collect()`).

```diff
         $offset = ($rangeInfo->getPage() - 1) * $rangeInfo->getCount();
-        $submissionCount = $collector->getCount();
 
-        $submissions = $collector
-            ->limit($rangeInfo->getCount())
-            ->offset($offset)
-            ->getMany();
+        // Run the search only once: its ids provide both the total and the current page
+        $submissionIds = $collector->getIds();
+        $submissionCount = $submissionIds->count();
+
+        // Load the current page by id, keeping the search order, as a non-lazy collection
+        $pageIds = $submissionIds->slice($offset, $rangeInfo->getCount())->values()->all();
+        $pageSubmissions = $pageIds
+            ? Repo::submission()->getCollector()->filterByContextIds([$context->getId()])->filterBySubmissionIds($pageIds)->getMany()->collect()
+            : collect();
+        $submissions = collect($pageIds)
+            ->mapWithKeys(fn ($submissionId) => [$submissionId => $pageSubmissions->get($submissionId)])
+            ->filter();
 
         // Load the linked issues
         $issues = Repo::issue()->getCollector()
@@
                     ->toArray()
             )
-            ->getMany();
+            ->getMany()
+            ->collect();
```

`getIds()` returns every matching id, with no limit, where the code it
replaces asked for a count and a page of ten. The database does the
same work either way: the count already visits every match, and the
ranked page on 3.5 has to rank every match before it can take ten.
What the change adds is the transfer of one integer per match into
PHP, small even for thousands of matches, against a whole second run
of the search. So it remains the recommendation. A site where one
keyword matches tens of thousands of submissions would be better
served by a limit on the ids, at the cost of an exact total.

Tried on `main` and 3.5, with a wider check walked with the fix in and
out: besides the Steps, submission 15, "Yam diseases and its
management in Nigeria", was given the single keyword "Social
Transformation" and published in the same issue, and the pages of
articles 1, 5 and 15 were read. On 3.5, with the fix, each of those
pages ran the search once (as the id list, with no count) and read the
issues once, against five search statements and two issue reads
without it. Each page showed the same items in the same order either
way (under article 1: article 5, then article 15). On `main` each page
ran the search once against four times, with no list and no server
error either way; with the fix, the eager issue lookup runs one query
that matches nothing (an empty id list), where the lazy one ran none.
Article 17 ran no search either way.

**Alternatives**

- `->getMany()->collect()` on the existing list, keeping `getCount()`:
  one line, but the search still runs twice (the count and the list).
- `->remember()` inside `EntityDAO::getMany()`: covers every caller
  that walks twice, but every caller that streams a long list (exports,
  jobs) would then keep all its objects in memory, which is part of
  what `pkp/pkp-lib#11682` set out to avoid. A decision for the team,
  not this fix.
- Caching the list per article (`pkp/pkp-lib#9897`): saves the search
  across views, not the repetition within one, and needs invalidation
  when articles are published. It can come on top, and it is what
  would remove the remaining single run's cost.

**What goes with it**

- The fix for [pkp/e2e#215](https://github.com/pkp/e2e/issues/215)
  edits the same method (the keywords and the status filter); the two
  diffs apply one after the other.
- The template variables `articlesBySimilarity.submissions` and
  `.issues` become `Collection`s instead of `LazyCollection`s. A theme
  that overrides `articleFooter.tpl` uses the same `isEmpty()`,
  `{foreach}` and `get()`, which both offer.
- Test: a PHPUnit test in OJS that renders the plugin's footer for an
  article with keywords while `DB::listen()` counts the statements, and
  asserts one similarity search.

Small: one method in one plugin file, and a unit test.

## Evidence

- Kept script, which takes the Steps through the screens on an install
  freshly loaded from PKP's default test dataset (pkp/datasets e4e9f49d,
  the `main` and `stable-3_5_0` PostgreSQL dumps, no upgrade needed) and
  sets `[database] debug = On` in that install's config for the walk:
  [`shared/playwright/checks/issues/recommend-similar-search-repeated/walk.js`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/recommend-similar-search-repeated/walk.js),
  helpers in `lib.js` beside it, run with
  `PROBE_FEATURE=issues-lt1208b PROBE_AGENT=lt1208b node bin/probe.js ojs shared/playwright/checks/issues/recommend-similar-search-repeated/walk.js`
  (`PKP_E2E_LINE=stable-3_5_0` in front for 3.5). For each article page
  it records the list's items and the logged statements that contain
  `LOWER(ps.setting_value)` (count, list or id list, with their words)
  or read the issues table. With `neighbour` as its argument it also
  gives submission 15, "Yam diseases and its management in Nigeria",
  the one keyword "Social Transformation", publishes it in the same
  issue, and reads the pages of articles 5 and 15 too.
- The fix trial: `node bin/try-fix.js apply shared/playwright/checks/issues/recommend-similar-search-repeated/fix.diff ojs`,
  then `walk.js neighbour`, then `revert` and `walk.js neighbour`
  again; on 3.5 the same with `fix-stable-3_5_0.diff` and
  `PKP_E2E_LINE=stable-3_5_0`. An earlier trial of the PR alone on 3.5
  showed one search run and the same items.
- Tips: OJS `main` baf7bfcec1 (2026-12-07) with pkp-lib 33a47e07db;
  OJS `stable-3_5_0` 2a8ff45160 (2026-12-07) with pkp-lib c9944f479a;
  OJS `stable-3_4_0` 792fe5d38b (2026-12-04) with pkp-lib c0bff44f51;
  OJS `stable-3_3_0` 51f4b53f37 (2026-12-04) with pkp-lib 1b0700cb7f.
- Walks ran on PostgreSQL, PHP 8.3. The origin issue saw the four runs
  on MySQL/MariaDB; MySQL was not walked here, and the repetition does
  not depend on the database.
- 3.5 (walked, and read): the plugin differs from `main` only in the
  keywords (`ArticleSearch::getSimilarityTerms()`), `filterByStatus()`
  and the ranking order. Tags `3_5_0-2` and later carry cdf6d04bc8; in
  `3_5_0-1` the submission `DAO::getMany()` still ran `->get()` before
  it built the `LazyCollection`.
- 3.4 (code): on pkp/ojs `stable-3_4_0`,
  `plugins/generic/recommendBySimilarity/RecommendBySimilarityPlugin.php`
  has the same walks (from 6fe3a8ecf4, `pkp/pkp-lib#8710`), but on
  pkp/pkp-lib `stable-3_4_0` the submission `DAO::getMany()`, and on
  pkp/ojs `stable-3_4_0` the issue `DAO::getMany()`, run `->get()`
  before they build the `LazyCollection`. So the search runs once, plus
  the count, and the walks only rebuild objects from the fetched rows.
- 3.3 (code): on pkp/ojs `stable-3_3_0`,
  `plugins/generic/recommendBySimilarity/RecommendBySimilarityPlugin.inc.php`
  builds its own query over the search index and runs it once through
  `retrieveRange()`.
- Introduced: `git log -L` on the submission `DAO::getMany()` (3.5) and
  `EntityDAO::getMany()` (`main`) gives cdf6d04bc8 and c5c583d415, and
  on OJS's issue `DAO::getMany()` 0f1c5cb922 (3.5) and fdb7fd6f15
  (`main`), each a squashed sub-commit "Make lazy loading even lazier"
  of `pkp/pkp-lib#11682`. The plugin's walks date from 2023 (OJS
  af2dcf248a, `pkp/pkp-lib#8710`) and were harmless until then.
- Other instances: a search of OJS's `pages/`, `plugins/`, `classes/`
  and pkp-lib's `classes/`, `pages/`, `controllers/` and `api/` for a
  `getMany()` result used twice or more found the ones the Cause names
  and others in back-office code (review assignments, observers, the
  ORCID deposit); not driven.
- Upstream search (2026-12-08), issues and pull requests, open and
  closed, in pkp/pkp-lib, pkp/ojs and pkp/ui-library, by the symptom's
  words and by `recommendBySimilarity` and `LazyCollection`. Nearest,
  none this fault: `pkp/pkp-lib#9897` (open, caching the list),
  `pkp/pkp-lib#13270` (closed, the cost of the ranking subqueries in
  search), `pkp/pkp-lib#13099` (open PR, batch hydration on the article
  page).
- Unverified: the page times. On the dataset (20 submissions) an
  article page answered in about 0.3–0.6 s with the debug log on, with
  or without the fix; the 7 s, 28–30 s and 0.10–0.15 s are the origin
  issue's measurements on its own journal, and its "about 7 s" after a
  single run is its estimate.
