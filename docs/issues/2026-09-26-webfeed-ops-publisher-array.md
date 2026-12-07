# A preprint server's RSS 1.0 feed names its publisher "Array"

- **Severity** low
- **Effort** small
- **Kind** regression
- **Affects**
  - main: OPS
  - 3.5: OPS (since the 3.5.0-2 release)
  - 3.4: OPS (since the 3.4.0-10 release; read in the code)
  - 3.3: none (read in the code; a server's feed has no publisher there)
- **Introduced** `pkp/webFeed#14` for `pkp/pkp-lib#11795` · [85a7d803e9](https://github.com/pkp/webFeed/commit/85a7d803e9efa5daad7c8d39ab998e88413ae748) · 2025-09-15 · Kaitlin Newson (kaitlinnewson); on 3.5 `pkp/webFeed#13`, on 3.4 `pkp/webFeed#12`
- **Upstream** none found (2026-12-07)
- **Tracked in** spec U18 [OPS1](https://github.com/pkp/e2e/blob/main/docs/specs/U18-web-feeds.md#ops1)
- **Checked** 2026-12-07, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

Update 2026-12-07: re-verified end to end.

## Summary

A reader of a preprint server's RSS 1.0 feed, which the Web Feed plugin
serves, expects the server's name as the feed's publisher, the way a
journal's feed carries its "Publisher" setting and a press's its "Press
Publisher Name" setting. Instead the feed's publisher field reads
"Array", on every preprint server and in every language.

The Web Feed plugin is on by default for every new server, and the
server's home page links its feeds. The Atom and RSS 2.0 feeds carry no
publisher and are not affected, and the server's own pages are right.

Before the change that brought this in, a server's feed left the
publisher out; now it prints a wrong one. The fix outputs the server's
name in the feed's language.

## Impact

- **Lost**: the publisher field of the RSS 1.0 feed, which a feed
  reader or an aggregator that indexes the feed may show as the source.
  Nothing stored is lost, and nobody is told.
- **Who**: every reader of a preprint server's RSS 1.0 feed, on every
  server that keeps the plugin on.
- **Way round**: none: no setting, on screen or in the configuration
  file, changes the value.

Low: one field of one of the three feed formats, a value nothing in the
apps relies on, while the feed's title and `prism:publicationName`
still name the server. It would be medium if an aggregator were known
to show or index the feed's publisher.

## Steps to reproduce

Preconditions: the default dataset, OPS `main`. The dataset enables the
Web Feed Plugin and the Language Toggle Block but places no block in the
server's sidebar, so: sign in as `dbarnes`, open Settings › Website ›
"Appearance" › "Setup", tick "Web Feed Plugin" and "Language Toggle
Block" under "Sidebar", press "Save", and sign out.

1. Open the server's home page, `/index.php/publicknowledge`.
2. In the sidebar box "Latest publications", press "RSS1 logo". The
   browser saves `rss.rdf`
   (`…/publicknowledge/en/gateway/plugin/WebFeedGatewayPlugin/rss`).
3. Open the file in a text editor.

In French:

4. In the sidebar box "Language", press "français".
5. In the box "Dernières publications", press "Logo RSS1" and open the
   saved `rss.rdf`.

**Expected**: the channel's publisher is the server's name in the
feed's language, as its `<title>` is: "Public Knowledge Preprint
Server" (step 3), "Serveur de prépublication de la connaissance du
public" (step 5).

**Observed**: both files read

```xml
<dc:publisher>Array</dc:publisher>
```

while their `<title>` and `<prism:publicationName>` carry the server's
name in the feed's language ("en" and "fr-CA" in `<dc:language>`). The
feed answers 200 `application/rdf+xml`, and the server's log holds no
warning for the request.

Control: the journal's RSS 1.0 feed in the same dataset carries its
"Publisher" setting from Settings › Journal › "Masthead",
`<dc:publisher>Public Knowledge Project</dc:publisher>`; the press's
carries no `<dc:publisher>`, since its "Press Publisher Name" is empty.

## Cause

`WebFeedGatewayPlugin::fetch()` of the Web Feed plugin (lines 122–126)
chooses the channel's publisher per app:

```php
'publisher' => match ($applicationIdentifier) {
    'ojs' => $context->getData('publisherInstitution'),
    'omp' => $context->getData('publisher'),
    'ops' => $context->getData('name'),
},
```

`publisherInstitution` (OJS) and `publisher` (OMP) are plain strings in
the context schema, but a context's `name` is multilingual:
`getData('name')` returns the per-language array
(`['en' => '…', 'fr_CA' => '…']`).

`rss.tpl` prints it as `{$publisher|strip|escape:"html"}`. `strip`
compiles to a `preg_replace()`, which passes the array through, and
Smarty's `escape` casts its argument with `(string)`, which turns the
array into "Array". The cast's "Array to string conversion" warning is
never logged: `PKPTemplateManager` renders templates with warnings off
(`$this->error_reporting = E_ALL & ~E_NOTICE & ~E_WARNING`).

The lines came with
[85a7d803e9](https://github.com/pkp/webFeed/commit/85a7d803e9efa5daad7c8d39ab998e88413ae748),
made for `pkp/pkp-lib#11795` (a press's "Press Publisher Name" as its
publisher in exported metadata). Before it, `rss.tpl` read
`publisherInstitution` for every app, which a server does not have, so
the element was left out. The change gave a server its name as
publisher, without choosing a language.

OPS's own Dublin Core metadata names the server as publisher too: on
`main`, `Dc11SchemaPreprintAdapter` takes the server name stored on the
publication when it was published (`contextName`, from
`pkp/pkp-lib#7527`), else the server's current name, and writes it in
every language.

Reach: none of the plugin's other `getData()` reads, in `fetch()` and
the three templates, passes a multilingual value.

## Proposed fix

Proposed, and tried on `main`
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/sync/webFeed-14/fix.diff)).

Read the server's current name in the feed's language:

```diff
-                        'ops' => $context->getData('name'),
+                        'ops' => $context->getLocalizedName(),
```

The feed is rendered in the request's language, and the same
template's `<title>` and `<prism:publicationName>` use
`getLocalizedName()`. The Dublin Core order (the name stored on a
publication first) does not fit here: the channel stands for the server
as it is now, not for one publication, and an RSS 1.0 channel carries
one language.

`fix.diff` is written in the app's paths
(`plugins/generic/webFeed/…`). In a pkp/webFeed clone, where the file
sits at the root, apply it with `git apply -p4 fix.diff`; on
`stable-3_4_0` the hunk lands at line 119.

With the fix in, the feed read "Public Knowledge Preprint Server" in
English and "Serveur de prépublication de la connaissance du public" in
French in `<dc:publisher>`. The journal's and the press's RSS 1.0 feeds
and the server's Atom feed read the same with the fix and without it.

- **Alternatives**: leave the publisher out for a server
  (`'ops' => null`), as before the change: the feed then names no
  publisher, against what the introducing change set out to do and
  what OPS's Dublin Core metadata does. Localizing in `rss.tpl` would
  put an app check in the template for a value the other two apps pass
  as plain text.
- **What goes with it**: the same line on `stable-3_5_0` and
  `stable-3_4_0`, which carry the same code. No stored data is wrong.
  The guard: the plugin's Cypress test
  `cypress/tests/functional/WebFeed.cy.js` reads only the RSS 1.0 items
  in `validateRss()`; a check of the channel's `dc:publisher` against
  the context's name there would have caught it.

Small: one line in the plugin, and one assertion in its test.

## Evidence

- Kept script:
  [shared/playwright/checks/sync/webFeed-14/walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/sync/webFeed-14/walk.js)
  (helpers in `lib.js` beside it), on an install freshly loaded from the
  default dataset:
  `PROBE_FEATURE=<feature> PROBE_AGENT=<agent> node bin/probe.js all shared/playwright/checks/sync/webFeed-14/walk.js`.
  On OPS it takes the Steps through the screens and reads each
  download; on OJS and OMP it reads the RSS 1.0 feed by its address
  (the control). `MODE=nb` reads the control feeds alone, as the fix
  trial did with the fix in and out.
- Reproduced 2026-12-07 through the screens on PostgreSQL and PHP
  8.3.36, the default dataset from pkp/datasets `30f2f199`
  (2026-12-06):
  - `main`: OPS `9de7e67e13`, OJS `9e3ce0d0ef`, OMP `885125980`,
    lib/pkp `0b62383932`, the Web Feed plugin `69054b9`.
  - 3.5: OPS `1ca63f642b`, OJS `ee8eb496d5`, OMP `e0274aa19`, lib/pkp
    `b02a51381d`, the Web Feed plugin `5e128c7`: the same Observed and
    the same control.
- The log: the PHP built-in server's output for the OPS install, which
  holds PHP warnings (`error_reporting` E_ALL except E_DEPRECATED and
  E_STRICT; other requests' "PHP Warning" lines are in it). For the four
  feed requests (`/en/…/rss` and `/fr_CA/…/rss`, on `main` and 3.5) it
  holds only the request lines, with no "Array to string conversion".
  The cast runs inside rendering (the compiled `rss.tpl` calls the
  `escape` modifier on the `preg_replace()` result), where Smarty
  switches to the `error_reporting` that `PKPTemplateManager`'s
  constructor sets (lib/pkp `classes/template/PKPTemplateManager.php`
  line 188), which leaves warnings out.
- The introducing change: `git blame` on `WebFeedGatewayPlugin.php`
  gives lines 122–126 to `85a7d803e9` (Kaitlin Newson, 2025-09-09),
  "pkp/pkp-lib#11795 fix publisher metadata for omp and ops", merged by
  `pkp/webFeed#14` (merge `0f99530`, 2025-09-15).
- Releases: OPS tags carry a Web Feed plugin with the change from
  `3_5_0-2` (2025-11-28, the plugin at `bce4f16`) through `3_5_0-6`,
  and from `3_4_0-10` (2025-11-21, `d786885`) through `3_4_0-13`;
  `3_5_0-1` and `3_4_0-9` and earlier do not.
- 3.5 code: the plugin on `stable-3_5_0` carries the change as
  `2d71f68ee8` (`pkp/webFeed#13`).
- 3.4, code only: OJS, OMP and OPS `stable-3_4_0` (OPS `145015da42`)
  point the plugin at `026cccf`, which carries `7bedfc3901`
  (`pkp/webFeed#12`): the same match at lines 119–123, and `rss.tpl`
  prints `$publisher`. Not driven.
- 3.3, code only: OPS `stable-3_3_0` (`d9d32f946c`) ships the plugin in
  its tree; its `rss.tpl` prints `dc:publisher` only from the server's
  `publisherInstitution`, which neither OPS's nor pkp-lib's context
  schema defines there, so the element is left out. Not driven.
- `fix.diff` checked with `git apply -p4 --check` against
  `WebFeedGatewayPlugin.php` at the plugin's `69054b9` (`main`, 3.5's
  file is identical) and `026cccf` (3.4, offset -3 lines).
- Tracker search, 2026-12-07: pkp/pkp-lib, pkp/ops, pkp/webFeed and
  pkp/ui-library by "feed publisher Array", "rss publisher",
  "dc:publisher", "webfeed Array": no report of this fault.
  `pkp/pkp-lib#13644` (keywords, subjects and disciplines read "Array"
  in the feeds) is a different value, and its fix leaves the publisher
  line as it is.
- Seen alongside, not this fault: `pkp/pkp-lib#11795` asked that OMP's
  OAI metadata name the "Press Publisher Name" when it is filled and
  fall back to the press's name when it is empty. The feed's OMP arm
  reads "Press Publisher Name" only, with no fallback, so with it empty
  (as in the dataset) the feed has no `dc:publisher`.
