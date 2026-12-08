# Every upgrade takes a journal's or press's static pages out of Static Pages and turns them into Custom Pages

- **Severity** medium
- **Effort** medium
- **Kind** defect
- **Affects**
  - main: OJS, OMP
  - 3.5: OJS, OMP
  - 3.4: OJS, OMP (code)
  - 3.3: OJS, OMP (code)
- **Introduced** `pkp/ojs#1790` and `pkp/omp#495` with `pkp/pkp-lib#3270`, for `pkp/pkp-lib#3056` · [86fc4de703](https://github.com/pkp/ojs/commit/86fc4de7036e732279811489b4d84df076c78ecc) (OJS), [5089759497](https://github.com/pkp/omp/commit/5089759497aad607d54aebe9805cd385097c3a79) (OMP), [f1fdf62f7d](https://github.com/pkp/pkp-lib/commit/f1fdf62f7d21d9a19aa55585c7026e206d5afa8c) (pkp-lib) · 2018-01 · Dimitris Efstathiou (defstat)
- **Upstream** `pkp/pkp-lib#13708` (open), this report's origin; fix in PRs `pkp/ojs#6019`, `pkp/omp#2548` and `pkp/pkp-lib#13710` (main) and `pkp/ojs#6018`, `pkp/omp#2547` (3.5), not yet merged. `pkp/pkp-lib#5946` (closed without a fix) reported the same symptom after an upgrade from 3.1.2 to 3.2
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `pkp/pkp-lib#13708`
- **Checked** 2026-12-08, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

A manager who makes a page in Settings › Website › "Static Pages"
finds the list empty after the next upgrade of the installation, patch
releases included: "No static pages have been created." The upgrade
has turned the page into a "Custom Page" item under "Navigation", in no
menu, and deleted it from Static Pages. Its address keeps working, so
nothing tells the manager.

The manager can go on editing the page as a Custom Page, but no theme or
plugin that reads Static Pages finds it any more. A page made again in
Static Pages with the same path is never shown: its address keeps
serving the Custom Page. The proposed fix stops the move; pages already
moved stay where they are.

It reaches every journal and press that ever made a page with the
bundled "Static Pages Plugin", even one that has turned the plugin off
since. OPS has no Static Pages plugin.

## Impact

- **Lost**: the pages' entries in Static Pages, with the IDs a theme or
  plugin would use to find them, at every upgrade. The upgrade's output
  names the step but not the pages.
- **Who**: journal and press managers who use Static Pages, at each
  upgrade; and readers of a site whose theme or plugin builds menus or
  links from Static Pages.
- **Way round**: edit the moved pages under "Navigation" as Custom
  Pages from then on. Making a page again in Static Pages does not
  help: readers keep seeing the Custom Page's text.

Medium: readers still reach every page at its address, and the manager
can edit it as a Custom Page. A site whose theme or plugin builds its
menus from Static Pages loses those menu entries, which would make it
high; no such theme was tested.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for OJS or OMP `main` (or `stable-3_5_0`).
  "Static Pages Plugin" is not turned on there; step 2 turns it on.

1. Sign in as `rvaca` (the manager) at `/index.php/publicknowledge/login`.
2. Settings › Website › "Plugins": tick "Static Pages Plugin".
3. Settings › Website › "Static Pages" › "Add Static Page": "Path"
   `lt8a-about`, "Title" "About lt8a", "Content" "Our story, kept in
   Static Pages.", then "Save". The list shows "About lt8a" with the path
   `lt8a-about`.
4. Open `/index.php/publicknowledge/lt8a-about`: the page "About lt8a"
   shows.
5. On the server's command line, in the installation's root, run the
   upgrade: `php tools/upgrade.php upgrade`. A release upgrade runs the
   same step; on a test install with no new release, running the
   command on the same code is enough, since the step does not depend
   on the versions.
6. As `rvaca`, open Settings › Website › "Static Pages".
7. Open Settings › Website › "Setup" › "Navigation".
8. Open `/index.php/publicknowledge/lt8a-about` again.

Making the page again (on an install that shows the fault):

9. Settings › Website › "Static Pages" › "Add Static Page" with the same
   "Path" `lt8a-about`, "Title" "About lt8a" and the "Content" "Made again
   in Static Pages.", then "Save".
10. Open `/index.php/publicknowledge/lt8a-about`.
11. Run the upgrade again (step 5), then open "Static Pages" and
    "Navigation".

**Expected**: after step 5 "About lt8a" is still listed in "Static
Pages" and "Navigation Menu Items" lists nothing new: an upgrade does
not move a plugin's pages. On such an install step 9 is refused with
"This path already exists for another static page.", since the first
page is still there. Where the first page was moved, the page made in
step 9 is the one its address shows, and it stays in "Static Pages"
after step 11.

**Observed**: the upgrade runs the step and ends normally:

```
[code: Installer Installer::migrateStaticPagesToNavigationMenuItems]
...
Successfully upgraded to version 3.6.0.0
```

In step 6 the "Static Pages" list reads "No static pages have been
created." In step 7 "Navigation Menu Items" ends with a new item, "About
lt8a", and neither "Primary Navigation Menu" nor "User Navigation Menu"
holds it. In step 8 the address still shows "About lt8a", now with the
breadcrumb "Home / About lt8a" of a Custom Page.

Step 9 is accepted. In step 10 the address shows the first text, "Our
story, kept in Static Pages.", not the one just saved. In step 11 the
page made again stays in "Static Pages", the Custom Page stays in
"Navigation", and the upgrade prints:

```
WARNING: The StaticPage "About lt8a" uses a path (lt8a-about) that conflicts with an existing Custom Navigation Menu Item path. Skipping this StaticPage.
```

## Cause

OJS's and OMP's `dbscripts/xml/upgrade.xml` call
`migrateStaticPagesToNavigationMenuItems` at the top level of the file,
outside any `<upgrade minversion=… maxversion=…>` block:

```xml
<!-- Install default NavigationMenus -->
<code function="installDefaultNavigationMenus" />
<code function="migrateStaticPagesToNavigationMenuItems" />
```

`Installer::parseInstallNodes()` (pkp-lib
`classes/install/Installer.php`) adds every top-level `<code>` action to
every run and checks the version only for `<upgrade>` blocks, so the
step runs at each upgrade whatever the versions are. A top-level action
has to be safe to repeat. `installDefaultNavigationMenus` is: it skips
a menu whose area already holds one. This one is not.

`Upgrade::migrateStaticPagesToNavigationMenuItems()` (OJS and OMP
`classes/install/Upgrade.php`) runs whenever the `static_pages` table
exists, whether or not a context has the plugin turned on. For each
static page of each context it calls
`NavigationMenuItemDAO::portStaticPage()` (pkp-lib), which creates a
Custom Page item with the page's path, title and content unless an item
already holds that path. When the item was created, the upgrade method
deletes the static page with `StaticPagesDAO::deleteById()`; when the
path was taken, it logs the warning above and keeps the static page.

The step came in with OJS and OMP 3.1.1 (`pkp/pkp-lib#3056`, "Port
StaticPages as NMIs") to move the static pages of installs older than
3.1.1 into the navigation menus once; its pull request says it "runs on
update, if the static_pages table exists". But the Static Pages plugin
is still bundled with OJS and OMP and still developed, so pages made
with it later are moved again at each upgrade.

Why the address then serves the Custom Page: both pkp-lib's
`PKPNavigationMenuService::_callbackHandleCustomNavigationMenuItems()`
and the plugin's `StaticPagesPlugin::callbackHandleContent()` answer the
`LoadHandler` hook by path, and the first to find a page stops the hook.
Step 10 shows the Custom Page's handler answering first.

Reach:

- A context that turned the plugin off after making pages: its pages
  are moved too, and the list is empty when the plugin is turned on
  again (walked on `main`, OJS and OMP).
- Menus: the Static Pages plugin adds no menu item type, so a menu
  reaches a static page only through a "Remote URL" item with its
  address, which keeps working (step 8). Nothing in pkp-lib, the apps
  or the bundled themes refers to a static page by its ID (code); a
  third-party theme or plugin that does loses the page.
- `stable-3_4_0` and `stable-3_3_0`: the same top-level call, the same
  method (3.4 `classes/install/Upgrade.php`, 3.3
  `classes/install/Upgrade.inc.php`) and the same `portStaticPage()`
  (code).
- OPS: no Static Pages plugin and no such call (code; its Plugins tab
  lists no "Static Pages Plugin").
- Installs upgraded since 3.1.1 with Static Pages in use already hold
  moved pages as Custom Pages (code; nothing records which).

## Proposed fix

On `main` and 3.5, remove the step, as the open pull requests do:
[fix-ojs.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/upgrade-moves-static-pages-to-custom-pages/fix-ojs.diff)
and [fix-omp.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/upgrade-moves-static-pages-to-custom-pages/fix-omp.diff)
hold `pkp/ojs#6019` and `pkp/omp#2548` with `pkp/pkp-lib#13710`. They
remove the `<code function="migrateStaticPagesToNavigationMenuItems" />`
line from `upgrade.xml`, `Upgrade::migrateStaticPagesToNavigationMenuItems()`
from both apps and `NavigationMenuItemDAO::portStaticPage()` from
pkp-lib, which has no other caller. On these branches the same file
refuses upgrades from before 3.3 (OJS from 2.0.0.0 to 3.2.9.9, OMP from
0.9.9.0 to 3.2.9.9), so no install that can run it still needs the
move.

Tried on `main`, OJS and OMP: with the change in, the Steps show the
Expected (after both upgrades "About lt8a" is still in "Static Pages",
with its first ID, and "Navigation" gains no item). An upgrade of the
3.3 default dataset to `main` ends with "Successfully upgraded to
version 3.6.0.0" and the same two navigation menus with and without the
change.

**Alternatives**

- Keep the method on `main` and gate the call with
  `<upgrade maxversion="3.1.0.9">`: correct, but no install `main`
  accepts reaches that block, so it only keeps dead code.
- Make the method skip pages it already moved: nothing records which
  pages were moved, and the move itself is what is unwanted now.

**What goes with it**

- Merge order: `pkp/pkp-lib#13710` removes `portStaticPage()`, which the
  apps' method calls. The app pull requests must land with or before
  it, so that no app takes the pkp-lib change while its `upgrade.xml`
  still calls the method; that app's upgrades would then fail on an
  undefined method. The 3.5 pull requests remove only the `upgrade.xml`
  line and leave both methods in place, which avoids the question there.
- 3.4 and 3.3, if backported: those files still accept installs older
  than 3.1.1 (3.4 refuses only below 3.1.0; OJS 3.3 only below 3.0.0;
  OMP 3.3 refuses none), which need the one-time move. There the call
  belongs in an `<upgrade maxversion="3.1.0.9">` block, with the
  methods kept, rather than removed.
- No data repair: pages already moved stay as Custom Pages. Moving them
  back would need a product decision, since some managers have edited
  them there or made them again in Static Pages. The release notes can
  tell managers to look under "Navigation".
- A guard: an upgrade test on pkp's CI that turns Static Pages on, makes
  a page, runs `tools/upgrade.php upgrade` and checks the page is still
  listed in Static Pages.

Medium: the change itself is deletions, but it spans three repositories
that must merge in order, and the guard needs an upgrade run in pkp's
CI.

## Evidence

- Kept script: `shared/playwright/checks/issues/upgrade-moves-static-pages-to-custom-pages/walk.js`
  (helpers in `lib.js` beside it). On an install loaded with the default
  dataset:
  `PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/upgrade-moves-static-pages-to-custom-pages/walk.js`,
  with `PKP_E2E_LINE=stable-3_5_0` in front for 3.5. The `reach`
  argument walks the plugin-turned-off case and the address with two
  copies of different text; the `nb` argument reads the navigation
  menus after a reset with `PKP_E2E_DATASET_BRANCH=stable-3_3_0`, which
  loads the 3.3 dataset and upgrades it.
- The Steps were walked as written on OJS and OMP, `main` and 3.5 (step
  10 showed "Our story, kept in Static Pages." on all four). The
  `reach` walk (path `lt8a-off`, OJS and OMP `main`): the manager made a
  page, turned the plugin off, and the upgrade still moved the page;
  after the page was made again with other text, its address showed the
  moved text.
- Fix trial (`main`, OJS and OMP): `node bin/try-fix.js apply <diff> <app>`
  with `fix-ojs.diff` on OJS and `fix-omp.diff` on OMP, a reset, the
  walk, then the `nb` walk after a reset with
  `PKP_E2E_DATASET_BRANCH=stable-3_3_0` (3.3.0.25 upgraded to 3.6.0.0);
  `revert`, and the `nb` walk again without the change. The diffs are
  the pull requests' files as GitHub served them on 2026-12-08 (heads
  `pkp/ojs#6019` 3d2ceac19a, `pkp/omp#2548` 7859be12c6,
  `pkp/pkp-lib#13710` dda1892d0f). With the change in, the script
  skipped step 9 because the page was still listed; the refusal text in
  Expected is the plugin's `StaticPageForm` check
  (`plugins.generic.staticPages.duplicatePath`), not walked. The 3.5
  pull requests were read, not tried.
- Walked on PHP 8.3 and PostgreSQL, on the default datasets (pkp/datasets
  e4e9f49d) of `main` (OJS, OMP, OPS) and `stable-3_5_0` (OJS, OMP,
  OPS). The step goes through the DAOs; MySQL not checked.
- Database read beside the screens (OJS `main`): before step 5
  `static_pages` held the page (id 1); after it the row was gone and
  `navigation_menu_items` held a `NMI_TYPE_CUSTOM` item with the path
  `lt8a-about` and no menu assignment; after step 11 `static_pages` held
  the page made again (id 2) beside that item.
- Branch tips: `main` OJS baf7bfcec1, OMP 8ce492d9b, OPS 8302ec2302,
  pkp-lib 33a47e07db; `stable-3_5_0` OJS 2a8ff45160, OMP a8787f4f6, OPS
  92278a87ad, pkp-lib c9944f479a; `stable-3_4_0` OJS 792fe5d38b, OMP
  a8de4e90f, pkp-lib c0bff44f51; `stable-3_3_0` OJS 51f4b53f37, OMP
  3dac4736c, pkp-lib 1b0700cb7f. Static Pages plugin on `main` 8651cb9,
  on 3.5 5dc6c61 (both 2026-12-03).
- Code reads: `dbscripts/xml/upgrade.xml` in OJS and OMP on each branch,
  for the call's place outside every `<upgrade>` block and the version
  ranges its abort block refuses; `classes/install/Upgrade.php` (3.3:
  `Upgrade.inc.php`) for the method; pkp-lib
  `classes/install/Installer.php` `parseInstallNodes()`,
  `classes/navigationMenu/NavigationMenuItemDAO.php` `portStaticPage()`
  (3.3: `.inc.php`), `classes/services/PKPNavigationMenuService.php`
  `_callbackHandleCustomNavigationMenuItems()` and
  `classes/plugins/Hook.php` `run()`; the plugin's
  `StaticPagesPlugin.php` and `controllers/grid/form/StaticPageForm.php`;
  OPS's `upgrade.xml` and `plugins/generic` on `main` and 3.5; each
  branch's `.gitmodules`. The releases that first carry the step: the
  OJS and OMP tags `ojs-3_1_1-0` and `omp-3_1_1-0` contain the
  introducing commits, `ojs-3_1_0-0` and `omp-3_1_0-0` do not.
- Introduced: `git blame` on the `upgrade.xml` line gives OJS 86fc4de703
  and OMP 5089759497; `portStaticPage()` came with pkp-lib f1fdf62f7d;
  the GitHub API's `commits/<sha>/pulls` names their pull requests. The
  line has not moved since.
- Upstream search 2026-12-08: pkp/pkp-lib, pkp/ojs, pkp/omp,
  pkp/ui-library and pkp/staticPages, by "static pages upgrade",
  "static pages disappeared", "static pages custom page navigation
  menu", `migrateStaticPagesToNavigationMenuItems` and
  `portStaticPage`. `pkp/pkp-lib#4314` (navigation menus after a 2.4 to
  3.1 upgrade) is another fault.
- Not walked: a theme or plugin that builds menus from Static Pages
  (the origin issue's case), and a release-to-release upgrade. Which
  `LoadHandler` callback is registered first is read from the walk, not
  traced to the registration order in the code.
