# Screen-reader users get none of the figures in the downloads chart on article, book and preprint pages

- **Severity** medium
- **Effort** medium
- **Kind** defect
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: OJS, OMP, OPS (code)
  - 3.3: OJS, OMP, OPS (code; another cause)
- **Introduced** not traced; present since at least [0cf983f5d0](https://github.com/pkp/pkp-lib/commit/0cf983f5d0958808982799e80f607d1c4765b4c3) (2016-07-04)
- **Upstream** pkp/pkp-lib#13329 (open), this report's origin (Eidos); pkp/pkp-lib#9694 (open; the Default Theme)
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13329`
- **Checked** 2026-12-09, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

A reader who uses a screen reader and opens a published article, book
or preprint page that shows a downloads chart hears the section's
heading ("Downloads", or "Metrics" on the Eidos theme) and then
nothing. The chart is drawn as a picture with no text alternative: no
name, no description and no list of the months and their figures.

With the Default Theme the chart shows once a manager chooses a bar or
line chart under "Usage statistics display options"; a new install
leaves it off. With Eidos, the theme OJS ships beside the Default Theme
from 3.6 on, it is on every article, with no setting to remove it.

One change in the two shared chart renderers (pkp-lib's chart script
and ui-library's chart component) closes the Default Theme's chart and
Eidos's alike, so both `pkp/pkp-lib#9694` and `pkp/pkp-lib#13329`. The
CSV download `pkp/pkp-lib#9694` asks for would come on top.

## Impact

- **Lost**: an item's monthly download figures, for every reader who
  uses a screen reader.
- **Who**: every item page of a context that shows the chart, on every
  visit.
- **Way round**: none for the months. Eidos's "Metrics" block gives at
  most the totals as text ("{views} views and {downloads} downloads
  since {date}"); the back office's Statistics pages, which give the
  months as text, are closed to readers.

Medium: a WCAG 1.1.1 (Level A) failure that hides the item's download
figures, not its own content, from every screen-reader user wherever
the chart shows; the rest of the page still reads, which keeps it
below high.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for `main` (OJS, OMP or OPS), context
  `publicknowledge`.
- A screen reader, or the browser's accessibility tree (Chrome
  DevTools › Elements › "Accessibility").

The Default Theme's "Downloads" chart (OJS, OMP, OPS):

1. Sign in as `dbarnes`.
2. Open Settings › Website › Appearance › "Theme". Under "Usage
   statistics display options" choose "Use bar type of the chart for
   usage statistics display.", then press "Save".
3. Sign out. Open a published item's page: OJS article 1, "The
   Signalling Theory Dividends: A Review Of The Literature And
   Empirical Evidence" (`/index.php/publicknowledge/article/view/1`);
   OMP book 14, "From Bricks to Brains: The Embodied Cognitive Science
   of LEGO Robots" (`/index.php/publicknowledge/catalog/book/14`); OPS
   preprint 2, "The Facets Of Job Satisfaction: A Nine-Nation
   Comparative Study Of Construct Equivalence"
   (`/index.php/publicknowledge/preprint/view/2`).
4. Move to the "Downloads" section with the screen reader, or inspect
   its chart in the accessibility tree.

The Eidos theme's "Metrics" tab (OJS `main`; 3.5 has no Eidos):

5. Sign in as `dbarnes`. Open Settings › Website › "Plugins" and tick
   "Eidos" under "Theme Plugins".
6. Open Settings › Website › Appearance › "Theme", choose "Eidos" in
   "Theme" and press "Save".
7. Sign out. Open article 1's page and press the "Metrics" tab.
8. Read the tab's chart with the screen reader, or in the
   accessibility tree.

**Expected**: the chart has a text alternative a screen reader reads:
what it counts, and each month with its figure, as a table or a list.

**Observed**: in all three apps, on `main` and 3.5, the screen reader
gets the heading "Downloads" and then an unnamed graphic. The
accessibility tree under the section holds only these nodes:

```
heading: Downloads
StaticText: Downloads
Canvas:            (no name, no children)
```

The element is `<canvas class="usageStatsGraph" data-object-type="Submission" data-object-id="1" width="498" height="249">`
with no role, no `aria-label`, no fallback content, and no table or
description beside it. The months ("Jan 2026" to "Dec 2026" on
`main`, "Jan" to "Dec" on 3.5) and their figures are drawn on the
canvas only.

On Eidos the tab reads the same: `heading: Metrics`, then an unnamed
`Canvas`, and no text at all under the heading. The chart's label
"All Downloads" reaches the page but is drawn nowhere, because the
chart's legend is turned off.

## Cause

Both themes draw the figures with Chart.js onto a bare `<canvas>`, and
neither gives the canvas a name or puts the figures anywhere else.
That breaks WCAG 1.1.1 Non-text Content (Level A).

The Default Theme: OJS `templates/frontend/objects/article_details.tpl`,
OMP `monograph_full.tpl` and OPS `preprint_details.tpl` print an empty
`<canvas class="usageStatsGraph">` under the "Downloads" heading.
`ThemePlugin::displayUsageStatsGraph()` loads pkp-lib's
`js/usage-stats-chart.js`, which hands each such canvas to Chart.js
with `plugins.legend.display: false` and writes the figures nowhere
else.

Eidos: `plugins/themes/eidos/templates/components/article/tab-metrics.blade`
mounts ui-library's `src/frontend/components/PkpUsageChart/PkpUsageChart.vue`
with the data of `ThemePlugin::getUsageStatsChartData()`. The component
is the Vue port of the same script
([b402c4d0](https://github.com/pkp/ui-library/commit/b402c4d091232a55e8932ce4d8d27a12311365ca),
`pkp/ui-library#805`, 2026-02-18) and carries over the bare
`<canvas ref="canvasRef">` and the legend turned off.

The back office already does it right.
`lib/pkp/templates/stats/publications.tpl` (Statistics › Articles)
gives its timeline in a screen-reader-only table with a caption and a
row header per date. ui-library's `LineChart.vue` and
`DoughnutChart.vue` mark the chart `aria-hidden="true"`
(`pkp/pkp-lib#11558`). The public chart got neither.

The reach:

- The Default Theme's chart on the OJS article, OMP book and OPS
  preprint page (on screen, `main` and 3.5).
- Eidos's "Metrics" tab (on screen, OJS `main`).
- Any other theme that prints a `.usageStatsGraph` canvas and calls
  `displayUsageStatsGraph()` gets the same chart (code).

## Proposed fix

Give each chart the back office's alternative: hide the canvas from
screen readers and write its months and figures to a screen-reader-only
table beside it, captioned with the label the chart already carries
("All Downloads"). This is done in the two renderers, not the
templates, so every app and theme that uses them is covered: the
script sets the hiding style on the table itself, so a theme without
the Default Theme's `.pkp_screen_reader` class hides it too. The full
diff is
[`fix.diff`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/downloads-chart-no-text-alternative/fix.diff).

In pkp-lib `js/usage-stats-chart.js`, after `new Chart(...)`:

```js
graph.setAttribute('aria-hidden', 'true');
table = document.createElement('table');
table.className = 'pkp_screen_reader usageStatsTable';
table.style.cssText =
	'position:absolute;width:1px;height:1px;margin:-1px;padding:0;' +
	'overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;';
graph.parentNode.insertBefore(table, graph.nextSibling);
fillTable(table, graphData.label, labelsArray, dataArray);
```

`fillTable()` writes a `<caption>` and one row per month (a
`<th scope="row">` with the month, a `<td>` with the figure). The "All
time" / "Last 12 months" button, which the script inserts right after
the canvas and so before the table, calls it again after
`chart.update()`, so the table follows the chart.

In ui-library `PkpUsageChart.vue`, the canvas gets `aria-hidden="true"`
and a `<table class="sr-only">` beside it (the class ui-library's other
public components use for screen-reader text), its rows taken from a
`computed` over `store.buildChartArrays()`, which labels the months
"Jan" … "Dec" without the year, as the chart does. `onMounted()` reads the
same `computed`, so the table and the chart cannot differ.

The fix was tried on `main` in the three apps. With it in, the screen
reader gets "Downloads", then the table "All Downloads" with a row per
month ("Jan 2026", "0" …; on Eidos "Metrics", then "Jan", "0" …), the
canvas is left out, and the page looks as before. With the chart turned off, the item page is
the same with the fix in and out.

**Alternatives**:

- `role="img"` with an `aria-label` on the canvas names the chart but
  still gives no figures, which is the loss here.
- A CSV download link (what `pkp/pkp-lib#9694` asks for) helps every
  reader, but it needs a new route and leaves the page itself without
  an alternative. It can come on top of the table.
- A visible table, title or axis label (what the origin issue also
  asks for) changes the page for sighted readers. That is a design
  decision, and the hidden table does not stand in its way.

**What goes with it**:

- The backport. 3.5 and 3.4 run an older `usage-stats-chart.js` with
  no "All time" button, so only the table part applies. Their months
  with no record come as `undefined`, which should be written as `0`.
  The ui-library change is `main` only. 3.3 draws
  the chart from the usageStats plugin (pkp/usageStats,
  `js/UsageStatsFrontendHandler.js`), which would need the same change.
- The guard: an e2e check in the article page spec that reads the
  chart section's accessibility tree, and a ui-library test that
  `PkpUsageChart` renders one table row per month.

Effort: medium. About 30 lines in two repositories (pkp-lib's script
and ui-library's component), following the Statistics page's
pattern, with no new strings and no API change.

## Evidence

- Kept script, which takes the Steps through the screens on an install
  freshly loaded from PKP's default test dataset (pkp/datasets
  4442b7e2, the `main` and `stable-3_5_0` PostgreSQL dumps, no upgrade
  needed):
  [`shared/playwright/checks/issues/downloads-chart-no-text-alternative/walk.js`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/downloads-chart-no-text-alternative/walk.js),
  helpers in `lib.js` beside it, run with
  `PROBE_FEATURE=<dataset fleet feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/downloads-chart-no-text-alternative/walk.js`
  (`PKP_E2E_LINE=stable-3_5_0` in front for 3.5). For each chart it
  records the markup (the canvas's attributes, any fallback, table or
  description), the nodes of Chromium's accessibility tree under the
  section or tab panel (read through the DevTools protocol), and what
  Chart.js drew (Default Theme) or the configuration the page hands the
  Eidos component. `MODE=nb` is the neighbour check: no setting
  changed, the same item page read.
- The fix trial: `node bin/try-fix.js apply shared/playwright/checks/issues/downloads-chart-no-text-alternative/fix.diff ojs omp ops`
  (which rebuilds the JavaScript), the walk and `MODE=nb` with the fix
  in, then `revert` and `MODE=nb` again, each on a freshly loaded
  dataset. With the fix the walk recorded the canvas with
  `aria-hidden="true"` and the table (`pkp_screen_reader usageStatsTable`
  with the script's inline hiding style on the Default Theme, `sr-only`
  on Eidos) as the accessibility tree's only content under the heading,
  and the screenshots show the chart as before, with no table in sight.
  The neighbour's records (no chart section, no canvas, no table, the
  same accessibility tree) are identical with the fix in and out, in
  the three apps. No request failed and no page script failed in any
  walk. Not tried: a theme without the `.pkp_screen_reader` class (none
  ships); the inline style is what hides the table there.
- Tips walked: OJS `main` a57f39a5c9, OMP `main` 7f411086e, OPS `main`
  309f8eef78, each with pkp-lib ec9b4fe8c2 and ui-library 33d2f897
  (2026-12-08); OJS `stable-3_5_0` de74352074, OMP f9910f58e, OPS
  d32fe2c0b1, each with pkp-lib ce61febf00 and ui-library da8eeb50.
- 3.5 (walked, and read): `js/usage-stats-chart.js` builds the twelve
  months without the "All time" button and with the same bare canvas
  and legend turned off; the three apps' templates print the same
  `<canvas class="usageStatsGraph">`. `plugins/themes/` holds only
  `default`, and ui-library has no `src/frontend`.
- 3.4 (code): pkp/pkp-lib `stable-3_4_0` c0bff44f51
  `js/usage-stats-chart.js` (Chart.js 2 options,
  `legend.display: false`, no ARIA, no table); pkp/ojs `stable-3_4_0` 792fe5d38b
  `article_details.tpl`, pkp/omp a8de4e90f `monograph_full.tpl` and
  pkp/ops 145015da42 `preprint_details.tpl` print the bare canvas.
- 3.3 (code; another cause): pkp/ojs 8c435cf489, pkp/omp d63a38982
  and pkp/ops 38428a2f62 on `stable-3_3_0` take the chart from the
  usageStats plugin submodule (pkp/usageStats efdd448eee), whose
  `templates/outputFrontend.tpl` prints the same bare
  `<canvas class="usageStatsGraph">` under a "Downloads" heading on
  the article, book and preprint page (hooks `Templates::Article::Main`,
  `Templates::Catalog::Book::Main`, `Templates::Preprint::Main`) and
  whose `js/UsageStatsFrontendHandler.js` draws it with Chart.js.
- Introduced: the bare canvas and its script go back to
  [0cf983f5d0](https://github.com/pkp/pkp-lib/commit/0cf983f5d0958808982799e80f607d1c4765b4c3)
  (`pkp/pkp-lib#1468`, 2016, Nate Wright), which created
  `outputFrontend.tpl` and `UsageStatsFrontendHandler.js`; the chart
  moved into the Default Theme with
  [86acb07066](https://github.com/pkp/pkp-lib/commit/86acb0706615cf3217756418176987e8a599c4ac)
  (`pkp/pkp-lib#6782`, 2021) and pkp/ojs 8a756b6b33e (2022), and into
  ui-library's component with b402c4d0 (`pkp/ui-library#805`) and pkp-lib
  [9f6bf98290](https://github.com/pkp/pkp-lib/commit/9f6bf9829059b08df2c9cb38a4d67c19192a0f90)
  (`pkp/pkp-lib#12365`, 2026), each keeping the canvas as it was.
- Upstream search (2026-12-09), pkp/pkp-lib, pkp/ojs, pkp/omp, pkp/ops
  and pkp/ui-library, by "chart screen reader", "downloads chart alt
  text", "usage chart accessibility", "metrics chart a11y",
  `usageStatsGraph`, `usage-stats-chart`, `PkpUsageChart`. Read:
  pkp/pkp-lib#9694 (OJS 3.4, open, the same fault on the Default
  Theme's chart), pkp/pkp-lib#12669 (OJS 3.5.0-3, closed 2026-10-07 as
  its duplicate). Not the same fault: pkp/pkp-lib#12681 and pkp/pkp-lib#12649
  (the OPS back office's statistics chart, which has a table).
- The month figures on the test installs are all 0, since the usage
  statistics task never processes a finished day there; the fault is
  the same for any figures. Not checked: a real screen reader (the
  accessibility tree stands for it), and the "All time" button's table
  refresh, which needs more than twelve months of history.
