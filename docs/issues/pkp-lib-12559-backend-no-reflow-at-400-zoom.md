# At 400% browser zoom, every back-office page shows only the side menu and pushes its content off-screen

- **Severity** medium
- **Effort** medium
- **Kind** defect
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: OJS, OMP, OPS (code; another cause)
  - 3.3: OJS, OMP, OPS (code; another cause)
- **Introduced** not traced; present since at least [d0ffc05a](https://github.com/pkp/ui-library/commit/d0ffc05ab4ae7f06e8d2ab82f30ffb8a5ea9a7a3) (2020-05-13)
- **Upstream** pkp/pkp-lib#12559 (open), this report's origin; no pull request names it. pkp/pkp-lib#7497 (open) asks for a collapsing menu on tablets and phones. PR pkp/pkp-lib#13399 (open, against `stable-3_5_0`, not in main) fixes this layout at 400%, with one gap: Tab still reaches the hidden menu
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#12559`
- **Checked** 2026-12-11, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

At 400% zoom a 1280-pixel window lays the page out about 320 pixels
wide. The back office's side menu keeps its full 336 pixels there, so
every back-office page shows the menu and nothing else; the content
starts past the window's right edge.

On the dashboard, the heading, the search box and the list of
submissions can be reached only by scrolling sideways. On a settings
page such as Settings › Journal, the content column is 0 pixels wide:
labels and help texts stand one word to a line, off-screen, and the
form's boxes cannot be used.

The only way round is a lower zoom. The settings column is 272 pixels
wide at 200%, but only 59 at 300%.

An open pull request already fixes the layout at 400%, with one gap:
Tab still moves into the menu while it is hidden. What remains is to
port it with that gap closed, move focus into and out of the menu, and
make ui-library's "skip to navigation" link open it. That spans two
repositories, so the effort is medium.

## Impact

- **Lost**: no data, but no back-office work can be done at 400% zoom.
  Nothing on screen says why.
- **Who**: users who need a high browser zoom, in every role that has
  the side menu (anyone with a role in the journal, press or server).
  WCAG 2.1 success criterion 1.4.10 "Reflow" (AA) asks for content
  that fits 320 CSS pixels and scrolls in one direction only.
- **Way round**: a zoom of 200% or less, which someone who needs 400%
  cannot use.

Medium: users who need 400% cannot work in the back office at all, but
they are few, and users who can work at 200% get by. PKP's own
accessibility conformance report for the Editorial View (OJS
`docs/vpat.yaml`, WCAG 2.1, last changed 2026-07-03) already rates 1.4.10
"partially supports" and lists `pkp/pkp-lib#12559` as its open issue.
The gap is therefore known and published, not a new conformance failure.

## Steps to reproduce

Preconditions:

- PKP's default test dataset, OJS, OMP or OPS `main` (or `stable-3_5_0`).
- A desktop browser window 1280 pixels wide (1280 x 1024). The pixel
  figures below come from a viewport of exactly 320 x 256 CSS pixels
  (the browser's device toolbar at that size). A real 1280-pixel window
  at 400% gives a little under 320, because of the window frame and the
  scrollbar, so its figures differ by a few pixels.

Steps:

1. Sign in as `dbarnes` on `/index.php/publicknowledge/en/login`. The
   dashboard opens on "Assigned to me".
2. Zoom the browser to 400% (Ctrl or Cmd and "+" until the zoom reads
   400%), or set the device toolbar to 320 x 256.
3. Look for the dashboard's heading "Assigned to me", its search box
   and its list of submissions.
4. Scroll sideways to the right, as far as the page goes.
5. Open Settings › Journal (OMP: Settings › Press, OPS: Settings ›
   Server) by its address,
   `/index.php/publicknowledge/en/management/settings/context`.
6. Look for the page's heading and its form.

**Expected**: at 400% the page reflows into one column 320 pixels wide.
The side menu is folded away behind a button, or sits above the content.
The dashboard's heading, search box and list, and the settings page's
heading and form, start at the window's left edge and need scrolling
down only. The list's table may still scroll sideways, since WCAG
exempts data tables.

**Observed**: the window shows the side menu and nothing else. The menu
is 336 pixels wide in a 320-pixel window, and the content begins at its
right edge:

- Dashboard (step 3): the heading "Assigned to me (17)" starts 356
  pixels from the left, outside the window. The page is 1256 pixels
  wide on OJS (OMP 1171, OPS 844).
- Dashboard after scrolling sideways (step 4): the heading, the search
  box and the list come into view, with the menu scrolled out.
- Settings (step 6): the page's main area is 32 pixels wide (its own
  padding), and its content column is 0 pixels. "Journal Settings",
  every label and every help text stand one word to a line in a strip
  starting at 352 pixels, and the editors' boxes have no width.

[3.5: the same on all three apps, to the pixel on the dashboard; the
settings page is 795 pixels wide there, with the same 0-pixel column.]

Control: at 200% (640 pixels) the menu still takes 336 pixels, and the
dashboard's list starts at 356 pixels. Part of it shows, and the page
scrolls sideways to the rest.

## Cause

The back-office page puts the side menu and the main area side by side
at every width. pkp-lib `templates/layouts/backend.tpl` draws
`<div class="app__body">` with `<pkp-side-nav>` and then
`<main class="app__main">`. In ui-library `src/components/Container/Page.vue`,
`.app__body` is a flex row (`display: flex; align-items: stretch`) with
no other direction at any width. `.app__main` is
`width: 100%; min-width: 1px`.

The menu never gives way. `src/components/SideNav/SideNav.vue` renders
`<nav id="app-nav" class="sticky top-12 flex h-[calc(100vh-3rem)] flex-none">`,
so it does not shrink. It holds a `SideMenu` whose width is fixed in
`src/components/SideMenu/SideMenu.vue`'s `menuWidth`
(`{default: 'w-[21rem]', compact: 'w-[16rem]'}`), 336 pixels. No media
query, class or toggle anywhere changes this on a narrow window.

How it shows depends on the page:

- On most pages `.app__main` shrinks to its 1-pixel minimum plus
  padding. That is the 32-pixel strip on the settings pages.
- Two pages set `min-w-fit` on the body, which then grows to the page's
  content, so the whole page sits beyond the menu and outside the window.
  These are the dashboard (`.pkp_page_dashboard` in
  `src/pages/dashboard/DashboardPage.vue`, 1256 pixels wide on OJS) and
  "Invite user to take a role" (`.pkp_page_invitation` in
  `src/pages/userInvitation/UserInvitationPage.vue`). The invitation
  page was checked on screen on OJS `main` at 400%: 906 pixels wide, its
  heading starting at 352.

Reach:

- Every page drawn by `backend.tpl` with the side menu. A user with no
  role in the context gets no menu (`backend.tpl`'s `menu` block).
- The submission's workflow window is a separate fault, not covered
  here. At 400% it opens over the whole page, 298 pixels wide, so the
  menu does not hide it. Its own layout, though, runs past its right
  edge (623 pixels wide on OJS submission 1). That layout is
  `src/components/Modal/SideModalLayoutMenu2Columns.vue`: a 16rem menu,
  the content and a `w-96` column side by side under `min-w-fit`, plus
  the header's row of "View", "Activity Log", "Library" and "Return to
  Workflow". Checked on screen on the three apps, `main` and 3.5.
- With the menu folded away (the fix below), two narrower faults remain,
  each in its own component. The dashboard's table (888 pixels on OJS)
  still runs past the right edge; data tables are exempt from 1.4.10.
  On the settings page, the text boxes keep fixed widths that reach 426
  pixels. Both were checked on screen with the fix applied.
- 3.4 and 3.3 (code; another cause): the menu is the template's own
  `<nav class="app__nav">`, and `Page.vue` gives it
  `.app__nav { flex: 0 0 15rem; }` in the same flex row, with no media
  query. At 320 pixels it leaves the main area 80 pixels, 48 pixels
  after its padding.
- At phone width the same menu leaves "Make a Submission" a 39-pixel
  column. That report,
  [U21 A22](https://github.com/pkp/e2e/blob/main/docs/issues/U21-A22-phone-start-screen-title-box-no-width.md),
  has its own cause (form groups with no minimum width) and its own fix.

## Proposed fix

Below 640 pixels, take the side menu out of the page's flow and put it
behind a "Site Navigation" button in the header. The button opens the
menu over the content, and Escape or a click outside it closes the
menu. While closed, the menu is hidden from keyboard and screen-reader
users too. At that width, the dashboard's and the invitation page's
`min-width` is dropped (`min-width: 0`).

That is PR `pkp/pkp-lib#13399`'s change to `backend.tpl`, which applies
to `main` as it stands, with one addition
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/backend-no-reflow-at-400-zoom/fix.diff)).
The PR hides the closed menu with `transform` alone. Its links then stay
in the tab order: tried as it stands, the eighth Tab from the top of the
dashboard put the focus on "Editor Dashboard", out of sight. The
addition is `visibility: hidden` on the closed menu, with the
visibility transition so the slide still shows:

```diff
 				transform: translateX(-100%);
-				transition: transform .2s ease-in-out;
+				/* Out of the tab order and the accessibility tree while it is closed. */
+				visibility: hidden;
+				transition: transform .2s ease-in-out, visibility .2s;
 ...
 			body.appNav--isOpen #app-nav {
 				transform: translateX(0);
+				visibility: visible;
 			}
```

Tried on `main` on all three apps:

- At 400% the dashboard's heading and "Filters" start at the window's
  left edge, and its search box starts inside the window. Only the
  list's table, and the search box's last 92 pixels, run past the right
  edge.
- Settings › Journal has a 288-pixel column, its heading on one line.
- The open drawer is 256 pixels wide (`min(16rem, 85vw)`). The menu
  inside keeps `w-[21rem]`, but it is a flex item of the `flex` nav,
  so it shrinks to the drawer: its links measured 254 pixels wide, with
  nothing cut off. "Active submissions" opens that view, and Escape
  closes the drawer.
- Tab from the top goes from the user menu to "Filters", skipping the
  closed menu.
- At 100% and 150% the dashboard and the settings page lay out exactly
  as without the fix. 200% is unchanged too, because the change starts
  below 640 pixels.
- The invitation page was not walked with the fix. Its `min-width: 0`
  rule is the dashboard's, read in the diff.

Still to do in the port:

- **Focus.** Expected: when the button opens the menu, focus moves to
  the menu's first link. Escape, or a click outside the menu, closes it
  and returns focus to the button when focus was inside the menu. Escape
  acts only while the menu is open. The PR's script moves no focus, and
  its Escape handler runs at every width; neither was checked in the
  trial.
- **The skip link.** "Skip to main navigation menu" comes from ui-library
  `src/components/SkipLink/SkipLink.vue` (`{id: 'app-nav', …}`), which
  calls `focus()` on `#app-nav`. With the menu hidden, that call does
  nothing. Below 640 pixels the link should open the menu, then focus
  it.
- **Where it lives.** The header's other controls are Vue components
  (`top-nav-actions`, `dropdown`), and `SideNav.vue` already owns the
  menu. The CSS and the open state could move there instead of the
  layout's inline jQuery. The team decides.

**Alternatives**:

- Stack the menu above the content below 768 pixels: `.app__body`
  becomes a column, `SideNav` loses `sticky` and its height, and
  `SideMenu` becomes `w-full`. It needs no script, but at 320 pixels
  the menu is about 970 pixels tall above every page. Previewed with
  injected CSS, not tried as a diff.
- A narrower menu: 16rem still leaves the content 64 pixels at 320.

**What goes with it**:

- Backport to 3.4 and 3.3: the same change, written against their
  `.app__nav` in their own `Page.vue` and `backend.tpl`, since that nav
  has no `id="app-nav"`.
- A guard: an e2e check that opens the dashboard and a settings page in
  a 320-pixel window. It should find the main heading inside the window,
  the menu behind its button, and focus never on a hidden control.

Medium: the layout change is tried and is one pkp-lib template, but the
port also needs the focus handling and a change to ui-library's
`SkipLink.vue`. That is two repositories.

## Evidence

- Kept script:
  [walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/backend-no-reflow-at-400-zoom/walk.js)
  (helpers in `lib.js` beside it) takes the Steps on the three apps.
  400% is emulated as a 320 x 256 CSS viewport, which is what Chromium's
  400% zoom of a 1280 x 1024 window lays out. The control is 640 x 512.
  At each step it records the boxes of the menu, the main area, the
  heading, the table and any open window.
  `MODE=nb` is the neighbour check: 100% and 150% (853 x 683) on the
  dashboard and the settings page; then at 400%, Tab eight times from
  the top, the "Site Navigation" button, "Active submissions" and
  Escape. `MODE=reach` reads submission 1's workflow window at 400%.
  Run as
  `node bin/probe.js all shared/playwright/checks/issues/backend-no-reflow-at-400-zoom/walk.js`
  (`PKP_E2E_LINE=stable-3_5_0` for 3.5).
- Walked in headless Chromium on PostgreSQL, PKP's default test dataset
  (pkp/datasets 3369007d, 2026-12-10), freshly loaded before each walk.
  main: OJS 8e9a4c06ac, OMP 6a5931fa9, OPS 6971e67294; pkp-lib
  6d030f98dd; ui-library 964319d1. 3.5: OJS de74352074, OMP f9910f58e,
  OPS d32fe2c0b1; pkp-lib ce61febf00; ui-library da8eeb50. No server
  error, script error or dialog in any walk or trial run.
- Fix trial on `main`, all three apps: `bin/try-fix.js apply`, the walk
  and `MODE=nb`, then `revert` and `MODE=nb` again. Every walk started
  from a freshly loaded dataset. PR `pkp/pkp-lib#13399`'s diff as it
  stands (its one file, applied at an offset of one line) was tried the
  same way first. It gave the same layout, but Tab reached
  "Editor Dashboard" in the closed menu on all three apps.
- Further reads on OJS `main` without the fix, at 200%, 250% and 300%
  (640, 512 and 427 pixels). The settings column was 272, 144 and 59
  pixels. The dashboard page stayed 1256 pixels wide, its heading at
  356. The invitation page
  (`/index.php/publicknowledge/en/invitation/create/userRoleAssignment`)
  was read at 400%. OMP and OPS were not read at these zooms.
- The stacked alternative was previewed on OJS only, by injecting its
  CSS into the page: the menu was 970 pixels tall at 320.
- PKP's conformance report: OJS `docs/vpat.yaml` (c3404d5e76, the
  Editorial View, version 3.5, WCAG 2.1 edition) rates 1.4.10
  "partially-supports". Its note says the interface is "completely
  unusable at 200% and 400% magnification", and it lists 12559 as the
  open issue. The walk found a 272-pixel settings column at 200%, and
  the dashboard partly in view.
- 3.4 (code): ui-library `origin/stable-3_4_0` ab1cff85, pkp-lib
  c0bff44f51 (`templates/layouts/backend.tpl`'s `app__body` and
  `app__nav`); OJS 792fe5d38b, OMP a8de4e90f, OPS 145015da42 on
  `upstream/stable-3_4_0`. 3.3 (code): ui-library b24e5beb, pkp-lib
  1b0700cb7f; OJS 8c435cf489, OMP d63a38982, OPS 38428a2f62. Each
  `Page.vue` has `.app__nav { flex: 0 0 15rem; }` in the flex
  `.app__body`, with no media query for either.
- Introduced: the flex row in `Page.vue` is unchanged since d0ffc05a
  ("pkp/pkp-lib#5865 Major refactor to backend UI", Nate Wright), which
  is on `stable-3_3_0`. Today's `SideNav.vue` classes come from 83820abe
  (`pkp/pkp-lib#9890`, 2024-08-19), and the `SideMenu` widths from
  7465ee63 (2025-03-20).
- Upstream: `pkp/pkp-lib#13399` was opened 2026-09-26. On 2026-10-13 a
  PKP developer commented on it that the team plans wider small-screen
  work, including the workflow window's menu, for a future release.
- Not driven: a real browser zoom (emulated by the viewport), a phone,
  pages other than the dashboard, the context settings page and the
  invitation page, roles other than `dbarnes`, and a right-to-left
  language (the PR's RTL rules are read only). The skip link with the
  menu closed was read in `SkipLink.vue`, not driven.
