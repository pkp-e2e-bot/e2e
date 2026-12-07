# A journal, press or preprint server with nothing published yet cannot be followed through its RSS 2.0 feed: the link shows a blank page

- **Severity** medium
- **Effort** small
- **Kind** regression
- **Crash** server
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: none (code: read, not run)
  - 3.3: none (code: read, not run)
- **Introduced** `pkp/webFeed#19` for `pkp/pkp-lib#12984` · [8d18563d0f](https://github.com/pkp/webFeed/commit/8d18563d0fce94fd6b2031fd6ddc0f34a291a621) · 2026-07-02 · Antti-Jussi Nygård (ajnyga); on 3.5 the same change as [2780559e3a](https://github.com/pkp/webFeed/commit/2780559e3a1404785b713e767495a2388be8a11c), released in 3.5.0-6
- **Upstream** `pkp/pkp-lib#13689` (open; fix in PR `pkp/webFeed#26` for `main` and `pkp/webFeed#25` for `stable-3_5_0`, not yet merged)
- **Tracked in** spec U18 [A1](https://github.com/pkp/e2e/blob/main/docs/specs/U18-web-feeds.md#a1)
- **Checked** 2026-12-07, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

Update 2026-12-07: re-verified end to end.

## Summary

The RSS 2.0 feed of a journal, press or preprint server with nothing
published yet fails on the server. A visitor who opens it, from the RSS
2.0 icon of the "Latest publications" box or from a feed reader, gets a
blank page with no tab title. The Atom and RSS 1.0 feeds of the same
context work and list no items.

The Web Feed plugin is on in every new context, and its home page
announces the three feeds to browsers and feed readers even without the
box, so every new journal, press or server shows this failure until its
first item is published.

A journal manager can set the feeds to list the current issue only. A
journal in that mode fails the same way until its first issue is
published.

## Impact

- **Lost**: nothing stored, and no item: the feed has nothing to list
  yet. A visitor sees an empty page with no message, and a feed reader
  that subscribes through RSS 2.0 gets a server error instead of an
  empty feed. The journal's staff get no warning.
- **Who**: every visitor or feed reader that opens the RSS 2.0 feed of
  a new journal, press or preprint server, on every load, until the
  first item is published. On a journal set to list its current issue,
  until its first issue is published.
- **Way round**: the Atom and RSS 1.0 feeds of the same context.

Medium: the failure ends with the first publication. In current-issue
mode it outlasts articles published outside an issue, but that mode must
be chosen in the plugin's settings, and until the first issue the Atom
and RSS 1.0 feeds list nothing either, so no reader misses an item. It
would be high if a feed with items failed.

## Steps to reproduce

Preconditions:

- The default dataset, OJS, OMP or OPS `main`. Its `publicknowledge`
  has published items, so the steps need a second context with none.
- As `admin`, a new journal (press, preprint server) named "Sea
  Letters": Administration › "Hosted Journals" ("Hosted Presses",
  "Hosted Servers") › "Create Journal" ("Create Press", "Create
  Server"), with initials "SL", a contact name and email, a country,
  the path `sealetters`, English as its language and "Enable this
  journal to appear publicly on the site" ticked, then "Save". Nothing
  is published in it.
- Still as `admin`, the journal's "Latest publications" box placed:
  `/index.php/sealetters/management/settings/website` › "Appearance" ›
  "Setup", under "Sidebar" tick "Web Feed Plugin", then "Save"
  ("Saved").

1. Sign out and open `/index.php/sealetters`. The sidebar shows "Latest
   publications" with three icons, whose alt texts read "Atom logo",
   "RSS2 logo" and "RSS1 logo".
2. Press the RSS 2.0 icon ("RSS2 logo"). The address is
   `/index.php/sealetters/gateway/plugin/WebFeedGatewayPlugin/rss2`.
3. Go back and press the Atom icon ("Atom logo").

**Expected**: step 2 shows an RSS 2.0 document for "Sea Letters" with no
items, as step 3 does in Atom.

**Observed**: step 2 shows a blank page with an empty tab title. The
server answers 500 with an empty body (sent as `application/rss+xml`)
and logs (PHP 8.3):

```
PHP Fatal error:  Uncaught TypeError: date(): Argument #2 ($timestamp) must be of type ?int, string given in …/cache/t_compile/…rss2.tpl.php:69
```

Step 3 shows the Atom document of "Sea Letters" with no entry, its
`<updated>` the time of the request. The RSS 1.0 icon downloads
`rss.rdf`, a channel with no items.

These steps take the feeds' default mode, the most recent items. The
current-issue mode (OJS) is set under Settings › Website › "Plugins",
"Web Feed Plugin" › "Settings", "Display items in current published
issue.", "OK"; it is read in the code below, not walked.

## Cause

`templates/rss2.tpl` of the Web Feed plugin, the channel's `<pubDate>`
([lines 42–43](https://github.com/pkp/webFeed/blob/69054b9bce22cff553b7686c8ec47e8a8b0ead97/templates/rss2.tpl#L42-L43)):

```smarty
{capture assign="latestDate"}{$latestDate|strtotime}{/capture}
<pubDate>{$smarty.const.DATE_RSS|date:$latestDate}</pubDate>
```

`WebFeedGatewayPlugin::fetch()` (lines 61–146) sets `$latestDate` to
the current issue's publication date (OJS in current-issue mode, line
93) or else to the first listed item's `lastModified` (line 97). With
nothing to list both are missing, and `$latestDate` is `null`.
`strtotime(null)` gives `false`, `{capture}` turns that into the empty
string, and `date(DATE_RSS, '')` throws the `TypeError`. The content
type was already set (`setHeaders()`, line 141), so the response is a
500 with an empty RSS body.

The change came from `pkp/pkp-lib#12984`: with `date_format`, the RSS
dates were printed in the interface language ("lun., 07 déc. …"), which
is not a valid RFC 822 date. It copied the `strtotime` and `date`
pattern of the Announcement Feed plugin's `rss2.tpl`. Before it, the
line was `{$latestDate|date_format:$smarty.const.DATE_RSS}`, and
`PKPTemplateManager::smartyDateFormat()` (Carbon) reads `null` as now.

Where else the same code runs, and whether it fails:

- Current-issue mode fails too (checked in the code). Without a
  published issue, `fetch()` filters by `$issue?->getId() ?? 0` (line
  90), so articles published outside an issue are not listed, and takes
  `$issue?->getData('datePublished')`, which is `null`. A new context
  is not in this mode: `settings.xml` declares `displayItems` as `bool`
  with the value `issue`, so it is stored as `true`, and
  `$displayItems === 'issue'` holds only after the plugin's settings
  form is saved with "Display items in current published issue.".
- Atom does not fail: its template still uses `date_format` for
  `<updated>`, which prints the time of the request (checked in the
  code and on screen). RSS 1.0 prints no channel date.
- The item `<pubDate>` uses the same pattern but does not fail: a listed
  item is published, and each app's `Repository::setStatusOnPublish()`
  sets `datePublished` when it publishes (checked in the code).
- The Announcement Feed plugin (OJS) uses the same pattern but does not
  fail: its gateway always passes a date. With no announcement it
  stores the first `Carbon::now()` in the plugin setting `dateUpdated`
  and reuses it, and an announcement's `date_posted` is never empty
  (checked in the code).

## Proposed fix

Print the channel `<pubDate>` only when there is a date, which is what
the open `pkp/webFeed#26` (`main`) and `pkp/webFeed#25`
(`stable-3_5_0`) do. `<pubDate>` is optional in RSS 2.0, and OJS 3.3's
template guarded its channel date the same way
(`{if $issue->getDatePublished()}`). The PR guards the item `<pubDate>`
too, which changes nothing today, as the Cause says:

```diff
-		{capture assign="latestDate"}{$latestDate|strtotime}{/capture}
-		<pubDate>{$smarty.const.DATE_RSS|date:$latestDate}</pubDate>
+		{if $latestDate}
+			{capture assign="latestDate"}{$latestDate|strtotime}{/capture}
+			<pubDate>{$smarty.const.DATE_RSS|date:$latestDate}</pubDate>
+		{/if}
```

Tried on `main` in all three apps with the PR's diff
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/sync/webFeed-19/fix.diff)):
the RSS 2.0 icon then gives an RSS 2.0 document for "Sea Letters" with
no item and no `<pubDate>`. The RSS 2.0 feed of `publicknowledge`,
which has items, keeps the same channel date and items with the fix and
without.

- **Alternatives**:
  - Store a date for an empty feed, as the Announcement Feed's gateway
    does: save the first `Carbon::now()` in a plugin setting and reuse
    it. The channel stays dated with a stable date, but a feed request
    then writes to the database, and the gateway grows a dozen lines for
    an element RSS 2.0 leaves optional.
  - Date an empty feed with the time of each request:
    `$latestDate ??= Core::getCurrentDate();` after line 97
    ([fix-dated-now.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/sync/webFeed-19/fix-dated-now.diff),
    tried on OJS, where it works). This is what the feed printed before
    the change. Its drawback is that the date changes on every request
    although the feed did not.
  - Revert to `date_format`. This brings back the invalid dates of
    `pkp/pkp-lib#12984`.
- **What goes with it**: the same change on `stable-3_5_0` (the PR
  pair covers both), and a test that opens the RSS 2.0 feed of a
  context with nothing published.

Small: one template, and a test.

## Evidence

- Kept walk:
  [`shared/playwright/checks/sync/webFeed-19/walk.js`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/sync/webFeed-19/walk.js)
  with `lib.js` beside it, on an install loaded from PKP's default test
  dataset; its header gives the commands (`MODE=nb` reads
  `publicknowledge`'s RSS 2.0 feed alone, the check that a feed with
  items is unchanged by the fix).
- Walks, 2026-12-07, PostgreSQL, PHP 8.3, PKP's datasets at `30f2f199`
  (2026-12-06), each on a freshly loaded dataset.
  - `main` (OJS `9e3ce0d0ef`, OMP `885125980`, OPS `9de7e67e13`,
    `lib/pkp` `0b62383932`, the Web Feed plugin `69054b9bce` in all
    three): the sidebar had no "Latest publications" box until it was
    placed, and the feeds answered with no step to turn the plugin on;
    the box listed the three icons; "RSS2 logo" answered 500,
    `application/rss+xml`, body length 0, empty tab title, with the log
    line of the Steps; "Atom logo" 200, `<updated>` the request time,
    no entry; "RSS1 logo" 200 `application/rdf+xml`, downloaded.
  - `stable-3_5_0` (OJS `ee8eb496d5`, OMP `e0274aa19`, OPS `1ca63f642b`,
    `lib/pkp` `b02a51381d`, the Web Feed plugin `5e128c7e2c` in all
    three): the same, and `rss.rdf` a channel with no item.
- Fix trial, 2026-12-07, the `main` tips above, `fix.diff` (the PR's
  `templates/rss2.tpl` at its head `47c3dd468b`) applied to each app in
  turn: the RSS 2.0 feed answered 200 with no item and no `<pubDate>`,
  nothing in the server log. `publicknowledge`'s RSS 2.0 feed answered
  200 with the same channel `<pubDate>` and the same items (2 in OJS and
  OMP, 17 in OPS) with the fix and without; the bodies differ only in
  the whitespace the `{if}` lines leave. `fix-dated-now.diff` was tried
  the same way on OJS only: the feed answered 200 with
  `<pubDate>Mon, 07 Dec 2026 14:15:39 +0000</pubDate>`, the time of the
  request, and `publicknowledge`'s feed was unchanged.
- Code reads: `main` and 3.5, `templates/rss2.tpl` lines 42–43 and 92–93
  and `WebFeedGatewayPlugin::fetch()` (lines 61–146), the same files in
  the three apps and on both branches (`2780559` on 3.5 carries the same
  lines); `WebFeedPlugin::setupTemplateLinks()` (lines 53–87: the
  `<link rel="alternate">` lines on the home page; seen in the head of
  `publicknowledge`'s home page) and `settings.xml` (`enabled` true,
  `displayItems` a `bool`); lib/pkp `PKPTemplateManager::smartyDateFormat()`
  (line 2456) and `PluginSettingsDAO::installSettings()` (line 197);
  `Repository::setStatusOnPublish()` in OJS
  `classes/publication/Repository.php` lines 320–326, OMP lines 359–361
  and OPS lines 196–198; and the Announcement Feed plugin's gateway
  (lines 140–153). 3.4: the apps'
  `stable-3_4_0` (OJS `792fe5d38b`, OMP `a8de4e90f`, OPS `145015da42`)
  point at the plugin's `026cccf` (2026-11-09), which lacks `8d18563`
  and prints `{$latestDate|date_format:$smarty.const.DATE_RSS}`; lib/pkp
  `stable-3_4_0` `c0bff44f51` formats `null` through Carbon. 3.3: OJS
  `51f4b53f37` answers "not found" without a current issue and prints
  the channel date only `{if $issue->getDatePublished()}`; OMP
  `3dac4736c` has no channel `<pubDate>`; OPS `d9d32f946c` uses
  `date_format`.
- Introduced: `git blame` on lines 42–43 gives `8d18563d0f` on `main`
  and `2780559e3a` on `stable-3_5_0` (Antti-Jussi Nygård, 2026-06-27);
  `2780559e3a` has no PR, and `pkp/pkp-lib#12984` says it was
  cherry-picked into `stable-3_5_0` for 3.5.0-6.
- Upstream: searched on 2026-12-07 (pkp/pkp-lib, pkp/webFeed, pkp/ojs,
  pkp/omp, pkp/ops, pkp/ui-library). `pkp/pkp-lib#13689` was reported on
  the released OJS 3.5.0-6; its PRs were opened 2026-12-04 and are not
  reviewed.
- Not walked: current-issue mode, since the default dataset has no
  journal with articles published outside an issue and no published
  issue; it rests on the code read above. MySQL not checked (nothing
  here depends on the database).
- Unverified: what a feed reader does with a subscription whose first
  answer is a 500.
