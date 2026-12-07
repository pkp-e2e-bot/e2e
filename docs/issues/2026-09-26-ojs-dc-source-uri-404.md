# An article page tells indexers its journal lives at an address that answers "404 Not Found"

- **Severity** low
- **Effort** small
- **Kind** regression
- **Affects**
  - main: OJS
  - 3.5: OJS (in every release, 3.5.0-0 to 3.5.0-6)
  - 3.4: none (code; the tag names the home page)
  - 3.3: none (code; the same)
- **Introduced** `pkp/ojs#4146` for `pkp/pkp-lib#699` · [2c65b53000](https://github.com/pkp/ojs/commit/2c65b530009ed8876cbc18a6979a21d4930e0949) · 2024-04-16 · jyhein (jyhein)
- **Upstream** none found (2026-12-07)
- **Tracked in** spec U20 [OJS1](https://github.com/pkp/e2e/blob/main/docs/specs/U20-search-engine-metadata-and-analytics.md#ojs1)
- **Checked** 2026-12-07, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

Update 2026-12-07: re-verified end to end. The severity is lowered
from medium to low, because no index is known to read this tag.

## Summary

An index reading an article page's "DC.Source.URI" expects the
journal's home page address. It gets the journal's address with the
journal's path repeated after it, such as
`https://example.org/index.php/journal/journal`, which answers "404 Not
Found".

The tag sits in the page's header, for programs that read Dublin Core,
so no reader sees it and nobody is told. Every article of every
journal with the "Dublin Core Indexing Plugin" on carries it, and the
plugin is on for a new journal.

## Impact

- **Lost**: a working link from each article to its journal in the
  page's Dublin Core tags. The page, its other tags and the journal's
  OAI-PMH Dublin Core records, which carry no journal address, are
  right.
- **Who**: no known index. Google Scholar's inclusion guidelines name
  the `citation_*` tags and Dublin Core only "as a last resort",
  without this field, and harvesters such as BASE read OAI-PMH, not
  the page's tags. The address is dead in every address setup: with
  `index.php`, without it, and on a journal's own domain.
- **Way round**: turning the plugin off, which removes all of the
  article's Dublin Core tags, not only the wrong one.

Low: the one wrong value sits in a field no known index reads, and
nothing a reader sees is wrong.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for OJS `main`. Its journal
  `publicknowledge`, "Journal of Public Knowledge", has the "Dublin
  Core Indexing Plugin" on (Settings › Website › "Plugins"), and its
  current issue "Vol. 1 No. 2 (2014)" holds the published article
  "The Signalling Theory Dividends: A Review Of The Literature And
  Empirical Evidence" (submission 1).

1. Signed out, open the journal's home page
   (`/index.php/publicknowledge`) and press that article under
   "Current Issue".
2. Open the page's source (the browser's "View Page Source") and find
   `DC.Source.URI`.
3. Open the address it names.

**Expected**: in step 2 the tag names the journal's home page,
`http://{host}/index.php/publicknowledge`, and in step 3 that page
opens ("Journal of Public Knowledge").

**Observed**: in step 2, beside the correct article address:

```html
<meta name="DC.Identifier.URI" content="http://{host}/index.php/publicknowledge/article/view/mwandenga-signalling-theory"/>
<meta name="DC.Source" content="Journal of Public Knowledge"/>
<meta name="DC.Source.URI" content="http://{host}/index.php/publicknowledge/publicknowledge"/>
```

In step 3 the server answers 404 with a page that holds only the
heading "404 Not Found" and an empty tab title. The server logs the
request as `[404]: GET /index.php/publicknowledge/publicknowledge` and
nothing else.

Control: on OMP's dataset, the book page of "Bomb Canada and Other
Unkind Remarks in the American Media" (Catalog, submission 5) names the
press's home page, `http://{host}/index.php/publicknowledge`, which
opens.

## Cause

`APP\plugins\generic\dublinCoreMeta\DublinCoreMetaPlugin::articleView()`
(OJS `plugins/generic/dublinCoreMeta/DublinCoreMetaPlugin.php`, line
188) builds the tag with the journal's path in the wrong argument:

```php
$templateMgr->addHeader('dublinCoreSourceUri', '<meta name="DC.Source.URI" content="' . $request->getDispatcher()->url($request, PKPApplication::ROUTE_PAGE, null, $journal->getPath(), urlLocaleForPage: '') . '"/>');
```

`Dispatcher::url()` takes
`($request, $shortcut, $newContext, $handler, …)`. With `null` as
`$newContext` the router keeps the current journal, and the journal's
path lands in the handler slot after it: `{journal}/{journal}`, a page
handler that does not exist.

Commit `2c65b53000` rewrote the call from
`$request->url($journal->getPath())`, where the path was the context
argument and the address was the home page. The change was for showing
the language in the addresses of multilingual journals (`pkp/pkp-lib#699`,
"Ensure that all languages are indexable by crawlers"), and it gave the
metadata addresses `urlLocaleForPage: ''`, so they carry no language.

OJS's own test of these tags did not catch it. In
`cypress/tests/integration/Z_ArticleViewDCMetadata.cy.js` every
non-localized element is checked by one loop with a "contains" match
(line 514, `[content*="…"]`), and the expected `DC.Source.URI` is the
relative `/index.php/publicknowledge` (line 121), which the wrong
address also contains.

Reach:

- Every address setup gets a dead address.
  `PKPRouter::_urlGetBaseAndContext()` puts the current journal first,
  and the journal's path follows as the page:
  `{base}/index.php/{journal}/{journal}`, or `{base}/{journal}/{journal}`
  with `restful_urls` on. A journal on its own domain
  (`base_url[{journal}]`) gets `https://{its domain}/{journal}`, also a
  page that does not exist (read in the code, not run).
- The same commit rewrote the address calls of other OJS plugins
  (DataCite, DOAJ, PubMed, the OAI formats, the recommendation
  plugins). Each of them puts the journal's path, or `null` for the
  current journal, in the context slot, and a real page after it, so
  they are right (read in the code).
- No other call in OJS, OMP, OPS or `lib/pkp` puts a context's path
  after a `null` context (searched).
- OMP's copy of the plugin passes the press's path as `$newContext`
  (lines 150 and 314), and its tag opens the press's home page (seen
  on a running install).
- OPS has no Dublin Core plugin.

## Proposed fix

The proposal, tried on `main`: move the path to the context slot, as
OMP's copy does
([`fix.diff`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/sync/ojs-4146/fix.diff)).
With it, the tag names the journal's home page, which opens, and on
the same article in French every other Dublin Core tag reads as
before.

```diff
-        $templateMgr->addHeader('dublinCoreSourceUri', '<meta name="DC.Source.URI" content="' . $request->getDispatcher()->url($request, PKPApplication::ROUTE_PAGE, null, $journal->getPath(), urlLocaleForPage: '') . '"/>');
+        $templateMgr->addHeader('dublinCoreSourceUri', '<meta name="DC.Source.URI" content="' . $request->getDispatcher()->url($request, PKPApplication::ROUTE_PAGE, $journal->getPath(), urlLocaleForPage: '') . '"/>');
```

It keeps `urlLocaleForPage: ''`, the language-free address the
introducing change chose for metadata. No data is stored wrong: the
tag is written at each page view.

- **Alternatives**: going back to `$request->url($journal->getPath())`
  also gives the home page, but `PKPRequest::url()` takes no
  `urlLocaleForPage`, so a multilingual journal's tag would carry the
  language again.
- **What goes with it**: the same line on `stable-3_5_0` (line 184),
  where the diff applies as it stands. In
  `Z_ArticleViewDCMetadata.cy.js`, take the `DC.Source.URI` entry out
  of `nonLocalized` (line 301) and check it on its own by the end of
  the address, since the expected value is relative:

  ```js
  cy.get('meta[name="DC.Source.URI"]')
  	.should('have.attr', 'content')
  	.and('satisfy', (content) => content.endsWith(submission.source.uri));
  ```

  The shared loop keeps its "contains" match, so the other elements
  are checked as today. Today's address, ending
  `/publicknowledge/publicknowledge`, fails this check, and the fixed
  one passes it (the values the walks saw; the Cypress test was not
  run).

Small: one line in one OJS plugin, and one check in its Cypress test.

## Evidence

- Kept walk:
  [`shared/playwright/checks/sync/ojs-4146/walk.js`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/sync/ojs-4146/walk.js)
  with `lib.js` beside it, on an install loaded from PKP's default test
  dataset; its header gives the commands (`MODE=nb` is the side-effect
  check on the article in French).
- Walks, 2026-12-07, PostgreSQL, PHP 8.3, PKP's datasets at `30f2f199`
  (2026-12-06), each on a freshly loaded dataset:
  - `main` (OJS `9e3ce0d0ef`, OMP `885125980`, `lib/pkp` `0b62383932`
    in both): the tags and the 404 quoted in the Steps, one console
    line "Failed to load resource: the server responded with a status
    of 404 (Not Found)"; the home page 200. OMP book 5: the press's
    home page, 200.
  - `stable-3_5_0` (OJS `ee8eb496d5`, OMP `e0274aa19`, `lib/pkp`
    `b02a51381d` in both): the same on both apps.
- Fix trial, 2026-12-07, the `main` tips above, `fix.diff` applied to
  OJS: the tag read `http://{host}/index.php/publicknowledge`, which
  answered 200 with the journal's home page. Side-effect check,
  `/index.php/publicknowledge/fr_CA/article/view/1` with the fix and
  without: the same 24 `DC.*` tags in the same order, `DC.Source.URI`
  the only one that differs (with the fix, the home page with no
  language in it).
- Code reads on `main`: line 188 and its blame; `Dispatcher::url()`
  (`lib/pkp/classes/core/Dispatcher.php` line 207),
  `PKPPageRouter::url()` (lines 260–375) and
  `PKPRouter::_urlGetBaseAndContext()` (line 372) and `getIndexUrl()`
  (line 218) for the address setups; `PKPRequest::url()` (line 771);
  the whole diff of `2c65b53000`; `Dc11SchemaArticleAdapter` (the
  OAI-PMH record's `dc:source`, title, issue and pages); the Cypress
  test's lines 114–124, 246–325 and 512–517; a search of OJS, OMP, OPS
  and `lib/pkp` for a context path passed after a `null` context.
  The tags containing `2c65b53000` are `3_5_0-0` to `3_5_0-6` (and
  `3_5_0rc2`). OJS's `ore` development branch (`785159b026`) carries
  the same line as `main`; it was read in the code, not run.
- `stable-3_5_0` by code too: OJS `ee8eb496d5` contains `2c65b53000`
  and carries the same line (184); OMP lines 150 and 314 on both
  branches.
- 3.4 and 3.3 by code: `stable-3_4_0` (`792fe5d38b`, line 169) and
  `stable-3_3_0` (`51f4b53f37`, `DublinCoreMetaPlugin.inc.php` line
  128) build the tag with `$request->url($journal->getPath())`, the
  home page; neither contains `2c65b53000`.
- Google Scholar's inclusion guidelines
  (<https://scholar.google.com/intl/en/scholar/inclusion.html>, read
  2026-12-07) name Highwire Press tags and Dublin Core "as a last
  resort", and do not mention `DC.Source` or a journal address.
  Unverified: whether any other index reads `DC.Source.URI`.
