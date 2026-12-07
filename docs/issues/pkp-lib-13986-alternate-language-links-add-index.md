# A bilingual journal's About, Login and other pages name a ".../index" address as their own language versions

- **Severity** low
- **Effort** small
- **Kind** defect
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: none (code; no alternate language links)
  - 3.3: none (code; no alternate language links)
- **Introduced** `pkp/pkp-lib#9628` for `pkp/pkp-lib#699` · [101a0978d3](https://github.com/pkp/pkp-lib/commit/101a0978d3ccef52855916017d95bbaf75eef018) · 2024-04-25 · jyhein (jyhein)
- **Upstream** `pkp/pkp-lib#13986` (open), this report's origin; fix in PRs `pkp/pkp-lib#13989` (main) and `pkp/pkp-lib#13988` (stable-3_5_0), both open, not yet merged
- **Tracked in** [`docs/tracking/pkp-lib-triage.md`](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `pkp/pkp-lib#13986`
- **Checked** 2026-12-07, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

On a journal, press or server with two or more interface languages,
every public page tells search engines where its other language
versions are, in "alternate" links in the page's source. On a page
whose address ends at the page's name, with no further segment ("About
the Journal", "Login", OMP's "Catalog", OPS's "Archives", and the home
page at `…/publicknowledge/en/index`, where the journal's name and
"Home" lead), those links name the page's address with "/index"
added: "About the Journal" at `…/en/about` lists `…/en/about/index`,
`…/fr_CA/about/index` and `…/about/index`.

The added addresses open the right page, so readers lose nothing. But
the set of language versions a page declares does not include the
address the page is served at, or the one the journal's sitemap uses.
The home page at `…/publicknowledge/en`, where the site's address
lands, and pages whose address goes on past the page's name (an
article, an issue, "Archives" in OJS) are not affected.

## Impact

- **Lost**: search engines are given a page's language versions under
  addresses its sitemap does not list (`…/en/login/index` beside the
  sitemap's `…/en/login`). Google's guidance asks that each language
  version list itself, and ignores annotations between two pages that
  do not point to each other
  ([localized versions](https://developers.google.com/search/docs/specialty/international/localized-versions)),
  so a search engine may not apply the set to the address the page is
  served at; this was not tested against any search engine.
- **Who**: the contexts and pages the Summary names, on every visit.
- **Way round**: none. No setting, theme option or plugin changes
  these links. Nothing is stored, so nothing needs repair once the code
  is fixed.

Low: it would be higher if a search engine were shown to drop the
language versions of these pages because of it.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for `main` (OJS, OMP or OPS):
  `publicknowledge` has two interface languages, English and French
  (Canada). Nothing to create.
- A visitor, signed out.

Steps (the journal; a press and a server alike, the menu's words in
brackets):

1. Open the site's address (`/index.php`). It lands on the journal's
   home page, `/index.php/publicknowledge/en`.
2. View the page's source and find the lines in its head that start
   with `<link rel='alternate'`.
3. Click the journal's name in the header, "Journal of Public
   Knowledge" (`/index.php/publicknowledge/en/index`; on `main` the
   menu's "Home" has the same address, 3.5's menu has no "Home"). View
   the source.
4. Open "About" › "About the Journal" ("About the Press", "About the
   Server"), `/index.php/publicknowledge/en/about`. View the source.
5. Click "Login" (`…/en/login`). View the source.
6. OMP: click "Catalog" (`…/en/catalog`); OPS: click "Archives"
   (`…/en/preprints`). View the source.
7. Type the French alternate address from step 4 into the browser.

**Expected**: each page's alternate links name that page's own
address in each language, the one its links and the sitemap use. On
"About the Journal":

```html
<link rel='alternate' hreflang='en' href='…/index.php/publicknowledge/en/about' />
<link rel='alternate' hreflang='fr-CA' href='…/index.php/publicknowledge/fr_CA/about' />
<link rel='alternate' hreflang='x-default' href='…/index.php/publicknowledge/about' />
```

After step 3 the page is served at `…/en/index`, the address the
journal's name and "Home" build, but it is the home page, so it counts
as fixed when it lists the home page's addresses, `…/publicknowledge/en`,
`…/publicknowledge/fr_CA` and `…/publicknowledge`: the ones the sitemap
lists and the bare home page lists for itself, so both addresses of
the home page declare one set. (Listing `…/en/index`, `…/fr_CA/index`
and `…/index` would also name the page itself, but leaves the home
page with two sets.)

**Observed**: on "About the Journal" (step 4), on OJS, OMP and OPS:

```html
<link rel='alternate' hreflang='en' href='…/index.php/publicknowledge/en/about/index' />
<link rel='alternate' hreflang='fr-CA' href='…/index.php/publicknowledge/fr_CA/about/index' />
<link rel='alternate' hreflang='x-default' href='…/index.php/publicknowledge/about/index' />
```

The other pages the same way: after step 3 `…/en/index/index`,
`…/fr_CA/index/index`, `…/index/index`; on "Login" `…/en/login/index`,
`…/fr_CA/login/index` and `…/login/index`; on OMP's "Catalog"
`…/catalog/index`, on OPS's "Archives" `…/preprints/index`. The home
page opened at step 1 lists `…/en`, `…/fr_CA` and `…/publicknowledge`,
its own addresses. Step 7's address
opens the French page, "À propos de cette revue" ("A propos de la
presse", "À propos du serveur").

Control: OJS's "Archives" (`…/en/issue/archive`) and an item's own
page (an article, a book, a preprint) list their own address in each
language.

## Cause

`PKPTemplateManager::initialize()` adds the alternate links
(`lib/pkp/classes/template/PKPTemplateManager.php`, the closure under
`count($supportedLocales …) > 1`, lines 346–356 on `main`). It reads the
requested page, operation and arguments and passes all three to
`PKPPageRouter::url()`:

```php
$op = $router->getRequestedOp($request);
$url = fn (string $locale = ''): string => $router->url($request, null, $page, $op, $path, urlLocaleForPage: $locale);
```

`getRequestedOp()` comes from `Core::getOp()`, which returns `'index'`
when the address names no operation (`return static::cleanFileVar($operation ?: 'index');`,
`lib/pkp/classes/core/Core.php` line 158). `PKPPageRouter::url()`
writes out any operation it is given (lines 289–291, 364–368). Given
no operation, it reuses the request's own when the page is empty too
(lines 295–299), and leaves the operation off when a page or a context
is passed with no arguments ("gives shorter (=nicer) URLs", lines
300–307), which is how the app's own links are built. So the `index`
that the router inferred for `…/en/about` comes back as an explicit
`/about/index`. On the bare home address the
page is empty and `url()` writes neither page nor operation, so the
home page reached that way is unaffected.

The `$op` line is unchanged since the closure came in; later changes
re-quoted the `url()` line (`363a145810`) and changed the `hreflang`
value.

Reach:

- Every public page whose address names no operation, on a context with
  two or more languages: on screen, the home page at `…/index` (the
  journal's name in the header, "Home"), "About the Journal", "Login",
  OMP's "Catalog" and OPS's "Archives"; in the code, the same for
  "Search" (`…/search`), "Announcements", a Static Pages custom page
  whose path is one segment (`…/<path>/index`, which still opens it,
  since the plugin leaves an `index` operation out of the path it looks
  up; a two-segment path `a/b` arrives as page `a`, operation `b`, and
  is not affected: `StaticPagesPlugin::callbackHandleContent()`, lines
  140–147), and the site's own pages (no journal in the address) when
  the site has two or more languages.
- Pages whose address names an operation or carries arguments keep
  their address (on screen: OJS "Archives", an issue, an article, a
  book, a preprint).
- No other caller makes the same mistake: the context switcher in the
  same class already turns `index` into `null` before building a URL
  (`$request->getRequestedOp() === 'index' ? null : …`, line 1208), and
  `UsageEvent::getCanonicalUrl()` passes page `index` with an empty
  operation for a context's home page (`UsageEvent.php` lines 130–133),
  which builds `…/index` with no operation added.

## Proposed fix

The open pull request's change, tried as it stands: in the same
closure, leave a trailing `/index` (the default operation, and on the
home page the default page too) off the built address when the page
has no arguments
([`fix.diff`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/alternate-language-links-add-index/fix.diff)):

```diff
-                        $url = fn (string $locale = ''): string => $router->url($request, null, $page, $op, $path, urlLocaleForPage: $locale);
+                        // Without arguments, the default operation (and page) is left out, as in the
+                        // address the page is served at: /<journal>/<locale>/about, not .../about/index
+                        $url = function (string $locale = '') use ($request, $router, $page, $op, $path): string {
+                            $url = $router->url($request, null, $page, $op, $path, urlLocaleForPage: $locale);
+                            return $path ? $url : preg_replace('#(/index){1,2}$#', '', $url);
+                        };
```

Tried on `main` in OJS, OMP and OPS: with it in, the Steps show the
Expected (About, Login, "Catalog" and "Archives" list their own
addresses, and the page reached at `…/en/index` lists the home page's
`…/en`, `…/fr_CA` and `…/publicknowledge`). The pages the fix must
leave alone, read with and without it, kept the same links: the home
page, OJS's "Archives", an issue, an article, a book, a preprint and
an OPS category page; a search results page (`…/search/index?query=the`) moved from
`…/search/index` to `…/search`, the same empty search page.

- **Alternatives**: follow the context switcher in the same class
  (`getRequestedOp() === 'index' ? null : …`, line 1208) and pass a
  null operation when it is `index` and there are no arguments, so that
  `url()` itself leaves it off (lines 300–307), with no regular
  expression over the router's output, which also runs after the
  `PKPPageRouter::url` hook. It gives the same links everywhere but on
  the home page reached at `…/en/index`, which would list `…/en/index`,
  `…/fr_CA/index` and `…/index` rather than the home page's addresses
  (and on the site's own home page, whose "x-default" link it leaves
  at `…/index.php/index`; code).
  The change above stays the recommendation because it gives that page
  the addresses the bare home page and the sitemap use. Not tried.
- **What goes with it**: the same change applies unchanged to `stable-3_5_0`'s
  `PKPTemplateManager.php`. On a site with several journals, the site's
  own home page's "x-default" link becomes the bare `…/index.php` (read
  in the code, not walked), which opens the same page. The guard is the
  "alternate links" check of
  [U20](https://github.com/pkp/e2e/blob/main/docs/specs/U20-search-engine-metadata-and-analytics.md)'s
  scenario, which already opens "About the Journal": comparing the
  exact address there would have caught this.

Small: a few lines in one closure, no API or plugin change, and one
check in an existing scenario.

## Evidence

- Kept script:
  [`shared/playwright/checks/issues/alternate-language-links-add-index/walk.js`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/alternate-language-links-add-index/walk.js)
  (helpers in `lib.js` beside it). It takes the Steps as a signed-out
  visitor on an install loaded from PKP's default test dataset and, on
  each page, compares the `<link rel="alternate" hreflang>` tags with
  the page's own address. From the repo root, after resetting the
  dataset fleet (`npm run fleet-prep -- --feature <f> --dataset <n> --reset`):
  `PROBE_FEATURE=<f> PROBE_AGENT=<run> node bin/probe.js all shared/playwright/checks/issues/alternate-language-links-add-index/walk.js`
  (`neighbour` as a last argument for the neighbour check;
  `PKP_E2E_LINE=stable-3_5_0` in front for 3.5).
- Walked 2026-12-07 on PostgreSQL, PHP 8.3, the datasets of pkp/datasets
  `8e6a3ee1`: `main` OJS `baf7bfcec1`, OMP `8ce492d9b`, OPS `8302ec2302`,
  each with pkp-lib `33a47e07db`; `stable-3_5_0` OJS `2a8ff45160`, OMP
  `a8787f4f6`, OPS `92278a87ad`, each with pkp-lib `c9944f479a`. Both
  versions showed the same links on the same pages, with no script error
  or server error. The 3.5 dataset's menu has no "Home" item, hence step
  3's header link on both. The step-7 comparison in the script's record
  reads "no match" on the French page because it compares with the
  English address; the links themselves are the French page's.
- The OPS 3.5 control (an item's page) came from the neighbour mode
  (`preprint/view/16`, own addresses), after the steps run looked for
  the wrong list markup there. OMP's neighbour run reached no category
  page (the dataset's press home page links none) and not its search,
  whose form sends `search/search`, an address with an operation, which
  the change leaves alone (code).
- Fix trial: `node bin/try-fix.js apply shared/playwright/checks/issues/alternate-language-links-add-index/fix.diff ojs omp ops`,
  the fleet reset, the steps walk and the neighbour walk with the fix
  in, the revert, then the neighbour walk on the reverted code.
  `fix.diff` is the open pull request's diff for `main`, with its paths
  moved under `lib/pkp/`; the `stable-3_5_0` pull request's diff applies
  cleanly to 3.5's file (`patch --dry-run`), not walked there.
- Code read: `PKPTemplateManager::initialize()` (lines 346–356),
  `PKPPageRouter::getRequestedOp()` and `url()` (lines 107–113,
  260–370), `Core::getOp()` (line 158) on `main`; the same lines on
  `stable-3_5_0` (the closure at 293–303, the same `url()`);
  `StaticPagesPlugin::callbackHandleContent()` for custom pages;
  `PKPNavigationMenuService` for "Home"'s address (`page` `index`, no
  operation) and `frontend/components/header.tpl` for the header link
  (`{url page="index"}`); the sitemap of the walked OJS install lists
  `…/en/login`, `…/en/search` and `…/en`.
- 3.4 and 3.3 (code): no alternate links at all; `git grep hreflang` in
  OJS `upstream/stable-3_4_0` `792fe5d38b` and `upstream/stable-3_3_0`
  `51f4b53f37`, and in pkp-lib `origin/stable-3_4_0` `c0bff44f51` and
  `origin/stable-3_3_0` `1b0700cb7f`, finds nothing, and `101a0978d3`
  is on neither branch.
- Introduced: `git blame` on the closure gives `101a0978d3` (authored
  2024-04-17) for the `$op` line; `363a145810` (2024-05-07) only
  re-quoted the `url()` line and `71356ea556` changed the `hreflang`
  value. The commit's PR is `pkp/pkp-lib#9628`, merged 2024-04-25, for
  `pkp/pkp-lib#699`.
- Upstream: searches on 2026-12-07 of pkp/pkp-lib ("hreflang",
  "alternate hreflang index", "x-default", "getRequestedOp hreflang"),
  pkp/ojs, pkp/omp, pkp/ops and pkp/ui-library ("hreflang") found only
  the origin issue and its two pull requests (`pkp/pkp-lib#699`, the
  feature request that led to the links, is closed and not this fault).
- Unverified: whether any search engine drops or ignores these pages'
  language versions because of the added `/index`; the severity does
  not rest on it.
