# With the Publication Facts Label plugin on, article pages can lose every author's CRediT roles

- **Severity** medium
- **Effort** small
- **Kind** defect
- **Affects**
  - main: none
  - 3.5: OJS
  - 3.4: OJS (code; both plugins installed from the Plugin Gallery)
  - 3.3: OJS (code; both plugins installed from the Plugin Gallery)
- **Introduced** pushed without a pull request · [790b9232d5](https://github.com/pkp/pflPlugin/commit/790b9232d5a7d9db871259b9eb307311c628361e) (pkp/pflPlugin, "Fix CI statement presentation") · 2024-07-16 · Alec Smecher (asmecher)
- **Upstream** pkp/pkp-lib#13098 (open), this report's origin; no pull request names it
- **Tracked in** [`docs/tracking/pkp-lib-triage.md`](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row [#13098](https://github.com/pkp/pkp-lib/issues/13098)
- **Checked** 2026-12-09, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

A journal running both the "CRediT Plugin" (set to show roles on
article pages) and the "Publication Facts Label plugin" can show no
CRediT roles on its article pages. Each author's name, affiliation and
"Author" still appear, without the roles the editors recorded, and no
error appears anywhere.

It happens only on installs where the Publication Facts Label plugin
loads before the CRediT plugin. That order comes from the order the two
plugins were installed or upgraded in, so two installs with the same
plugins and settings can behave differently. Nothing on screen shows
the order. A manager can tell the install is affected when the roles
come back as soon as the Publication Facts Label plugin is switched
off.

The fix belongs in the CRediT plugin (pkp/credit), not in pkp-lib: its
3.5 release bundled with OJS 3.5, and its 3.4 and 3.3 releases in the
Plugin Gallery. On `main` CRediT is part of OJS itself, and the article
page prints the roles from its own template, so the clash cannot
happen there.

## Impact

- **Lost.** The contributors' CRediT roles disappear from every article
  page of the journal, a public record the editors filled in. They stay
  saved and come back once the clash is gone.
- **Who.** Every reader of an affected journal.
- **Way round.** Switch the Publication Facts Label plugin off, which
  takes its label off every article page. Upgrading the CRediT plugin
  does not help (it then loads last, the failing order); a later
  upgrade of the Publication Facts Label plugin would bring the roles
  back, until CRediT is upgraded again (code read, not walked).

Medium: a secondary part of the article page goes missing silently, but
only where both optional plugins are on and the label plugin happens to
load first; it would be high if every install with both plugins met it.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for OJS `stable-3_5_0`, on PostgreSQL
  (MySQL not checked). As loaded, the CRediT plugin loads first and the
  roles show.
- A development-install precondition standing in for an install where
  the Publication Facts Label plugin was installed or upgraded after
  CRediT: delete and insert again CRediT's current `versions` row, so
  it comes after the PFL plugin's row.

  ```sql
  WITH d AS (DELETE FROM versions WHERE product_type = 'plugins.generic' AND product = 'credit' AND current = 1 RETURNING *) INSERT INTO versions SELECT * FROM d;
  ```

- To confirm the order after step 4: the query
  `VersionDAO::getCurrentProducts()` sends, narrowed to the two
  plugins, answers `pflPlugin` before `credit`.

  ```sql
  SELECT v.product FROM versions v LEFT JOIN plugin_settings ps ON ps.plugin_name = LOWER(v.product_class_name) AND ps.setting_name = 'enabled' AND (COALESCE(ps.context_id, 0) = 1 OR v.sitewide = 1) WHERE v.current = 1 AND (ps.setting_value = '1' OR v.lazy_load <> 1) AND v.product IN ('credit', 'pflPlugin');
  ```

Steps:

1. Sign in as `dbarnes`.
2. Settings › Website › "Plugins": tick "Enabled" on "CRediT Plugin".
3. On its row, the arrow › "Settings": tick "Show CRediT roles by
   author names on article landing pages.", then "Save".
4. Tick "Enabled" on "Publication Facts Label plugin".
5. Open submission 17, "Antimicrobial, heavy metal resistance and
   plasmid profile of coliforms isolated from nosocomial infections in
   a hospital in Isfahan, Iran", in the workflow, and its
   "Contributors". Edit the published version itself (not "Create New
   Version"): the page shows "Warning: This version has been published.
   Editing it may impact the published content." Press "Edit" on
   "Vajiheh Karbasizaed".
6. Under "CRediT Roles", tick "Conceptualization", then "Save".
7. Open the article page, `/index.php/publicknowledge/article/view/17`.

**Expected.** Under "Vajiheh Karbasizaed" in the author list,
"Conceptualization".

**Observed.** The author entry reads "Vajiheh Karbasizaed", "University
of Tehran", "Author", with no role under it. The page's author list
opens with `<ul id="author-list" class="authors">`, and the CRediT
plugin's `<!-- CREDIT PROCESSED -->` marker is not in the page.

With "Publication Facts Label plugin" unticked again, the same page
shows "Conceptualization" under the name.

## Cause

Both plugins change the article page's HTML after Smarty has rendered
it, through output filters that look for the author list by its literal
opening tag. `PflPlugin::authorCiFilter()` (pkp/pflPlugin
`PflPlugin.php`) first gives the list an id, so the label's
"Competing interests" link can jump to it:

```php
$startMarkup = '<ul id="author-list" class="authors">';
$output = str_replace('<ul class="authors">', $startMarkup, $output);
```

`CreditPlugin::submissionDisplayFilter()` (pkp/credit
`CreditPlugin.php`) then looks for exactly `<ul class="authors">` with
`strpos()`. When the PFL filter has run first, that string is no longer
in the page, `strpos()` returns false and the filter returns the page
unchanged, so no role is added. In the other order both filters work:
CRediT leaves the tag as it is, and PFL still finds it.

Nothing decides which filter runs first. Both plugins register their
filter from a `TemplateManager::display` hook, in the order the plugins
register, and Smarty runs output filters in that order.
`PluginRegistry::loadCategory()` sorts the generic plugins only by
sequence number, and within one sequence keeps the order of
`VersionDAO::getCurrentProducts()`, a query with no `ORDER BY`. On the
PostgreSQL installs walked it returned the rows in the order they were
written, so the plugin whose `versions` row was written first loaded
first.

Those rows are written by the installer, in the order the file system
lists `plugins/generic` (`addPluginVersions()` iterates the folder
unsorted), and again by an upgrade for each plugin that is new or
newer, in the same order. `VersionDAO::insertVersion()` updates the row
of an unchanged plugin in place, and inserts a new one when the
version is newer, as a Plugin Gallery upgrade does.

The rewrite came before the PFL plugin's first release (1.0.0.0,
2024-08-15), so no release of the two plugins has worked together on
every install.

Reach:

- OJS 3.5: both plugins are bundled (pkp/credit and pkp/pflPlugin
  `stable-3_5_0`); seen on screen.
- OJS 3.4 and 3.3: neither plugin is bundled, but both are offered in
  the Plugin Gallery, and their `stable-3_4_0` and `stable-3_3_0`
  branches hold the same two lines (in 3.3 the CRediT filter is
  `articleDisplayFilter()`); the plugins load through the same unordered
  query (code).
- OJS `main`: CRediT moved into core (`pkp/pkp-lib#857`), and
  `article_details.tpl` prints the roles itself, so the PFL rewrite
  cannot hide them; seen on screen. The PFL filter does not run on
  `main` today at all, because the plugin fails earlier in the same hook
  on the undefined `STYLE_SEQUENCE_LAST`
  ([pkp-e2e#211](https://github.com/pkp/e2e/issues/211)).
- OPS 3.5 bundles the CRediT plugin, matching
  `<ul class="versions authors">`, but has no Publication Facts Label
  plugin, and no other output filter in the three apps or their bundled
  plugins touches the author list (code).
- The JATS XML: CRediT adds roles there through its own
  `JatsTemplatePlugin::jats` hook, which the order does not touch
  (code).

## Proposed fix

In `CreditPlugin::submissionDisplayFilter()`, find the author list by
its class instead of by its exact tag, so that an attribute another
filter adds does not hide it
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/credit-roles-hidden-with-pfl/fix.diff),
pkp/credit `stable-3_5_0`):

```diff
-        $startMarkup = match (Application::getName()) {
-            'ojs2' => '<ul class="authors">',
-            'ops' => '<ul class="versions authors">',
+        $listClass = match (Application::getName()) {
+            'ojs2' => 'authors',
+            'ops' => 'versions authors',
         };
-        $startOffset = strpos($output, $startMarkup);
-        if ($startOffset === false) {
+        if (!preg_match('/<ul\b[^>]*\sclass="' . preg_quote($listClass, '/') . '"[^>]*>/', $output, $matches, PREG_OFFSET_CAPTURE)) {
             return $output;
         }
-        $startOffset += strlen($startMarkup);
+        $startOffset = $matches[0][1] + strlen($matches[0][0]);
```

The filter already walks the rest of the list with a regular
expression over its tags. It now finds the list whichever filter runs
first: the first `ul` whose class is exactly the one the filter already
names per app (`authors` in OJS, `versions authors` in OPS), with or
without other attributes. PFL's `#author-list` anchor stays.

Tried on 3.5 with the PFL plugin loading first: the Steps then show
"Conceptualization" under the name, in the list tagged
`<ul id="author-list" class="authors">`. A check of what the fix must
leave alone: with the CRediT plugin alone and the contributor given a
biography, the page holds a second `ul.authors` list under "Author
Biography"; the role showed once, in the author list only, with the
fix in and out alike.

**Alternatives:**

- Make PFL leave the tag alone (put the anchor on an element of its
  own). That fixes this pair, but CRediT would still lose its roles to
  any other filter or theme that adds an attribute.
- Give `VersionDAO::getCurrentProducts()` an `ORDER BY`. Load order
  would be the same on every install, and by name CRediT would happen
  to load first, but the brittle match would stay, and every plugin's
  hook order on every install would change.

**What goes with it:**

- The same change on pkp/credit `stable-3_4_0` (the same `match`, PHP
  8). On `stable-3_3_0` (`articleDisplayFilter()`, PHP 7.3 and 7.4,
  no `match`) the diff does not apply; the 3.3 form keeps the string:

  ```php
  if (!preg_match('/<ul\b[^>]*\sclass="authors"[^>]*>/', $output, $matches, PREG_OFFSET_CAPTURE)) return $output;
  $startOffset = $matches[0][1] + strlen($matches[0][0]);
  ```

- PFL's own `str_replace()` makes the same assumption about the tag,
  and it also rewrites the "Author Biography" list's
  `<ul class="authors">`, so a page with biographies carries
  `id="author-list"` twice (code). No filter breaks PFL's lookup
  today; the same `preg_match()`, limited to the first list, would fix
  both in pkp/pflPlugin.
- No stored data changes. The plugins have no tests; the guard is an
  e2e walk with both plugins on and PFL loading first.

Small: one method in one plugin, following the regular expression the
method already uses, no data repair.

## Evidence

- Kept script:
  [`walk.js`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/credit-roles-hidden-with-pfl/walk.js)
  (OJS), with `reorder` as its last argument for the Steps'
  precondition, `nb` for the check of what the fix leaves alone:
  `PKP_E2E_LINE=stable-3_5_0 PROBE_FEATURE=<f> PROBE_AGENT=<a> node bin/probe.js ojs shared/playwright/checks/issues/credit-roles-hidden-with-pfl/walk.js reorder`.
- Walked on PostgreSQL, pkp/datasets 4442b7e2 (2026-12-08): OJS
  `stable-3_5_0` with the precondition (rows before: `credit` then
  `pflPlugin`; after: `pflPlugin` then `credit`; the check query
  answered the same), roles hidden, shown with PFL off. Without the
  precondition the same steps showed the roles. The OJS `stable-3_4_0`
  dataset upgraded to 3.5 on a machine whose file system lists
  `pflPlugin` before `credit` also wrote PFL's row first and hid the
  roles, with no SQL; the fix was tried on that install. OJS `main`
  showed "Conceptualization" with PFL on.
- Not shown: getting the failing order on 3.4 by adding PFL from the
  Plugin Gallery before CRediT and then upgrading. The test installs
  cannot reach the gallery, and an upgrade to 3.5 writes new rows for
  both plugins (the bundled versions are newer), in file-system order,
  which would undo the order set on 3.4.
- Code reads: OJS `stable-3_5_0` de74352074, its `lib/pkp` ce61febf00,
  pkp/credit 308e179 and pkp/pflPlugin 92ce403 (both `stable-3_5_0`);
  OJS `main` a57f39a5c9, `lib/pkp` ec9b4fe8c2, pkp/pflPlugin 3773d3c
  (`main`; CRediT removed in ojs 129aa8b991); pkp/credit `stable-3_4_0`
  0678f3c and `stable-3_3_0` 9512c68, pkp/pflPlugin `stable-3_4_0`
  355505f and `stable-3_3_0` 7a91388; `PluginRegistry` and
  `VersionDAO::getCurrentProducts()` on pkp-lib `stable-3_4_0`
  c0bff44f51 and `stable-3_3_0` 1b0700cb7f. OJS 3.4 (792fe5d38b) and
  3.3 (8c435cf489) bundle neither plugin (`.gitmodules`).
- Unverified: the way round by upgrading the PFL plugin (no newer
  release to install); the order on MySQL and MariaDB.
