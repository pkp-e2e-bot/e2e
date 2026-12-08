# Data availability, funding and license boxes lack the inner element themes pad, so their text sits unpadded in themes such as Manuscript

- **Severity** low
- **Effort** medium
- **Kind** defect
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: OJS, OMP, OPS (code)
  - 3.3: OJS, OMP, OPS (code; the license and copyright boxes only)
- **Introduced** not traced; present since at least [b58489aaf](https://github.com/pkp/omp/commit/b58489aafda519c16dd816aadee681b99b2d749a) (2015-11-10), the OMP commit that set out the markup pattern
- **Upstream** `pkp/pkp-lib#13904` (open), this report's origin; no pull request names it
- **Tracked in** [`docs/tracking/pkp-lib-triage.md`](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `pkp/pkp-lib#13904`
- **Checked** 2026-12-08, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

On an article, book or preprint page, the side column's "Data
Availability Statement", "Funding Statement" and "License" boxes put
their text directly under the box's heading. The page template's
header comment tells theme authors that every box holds its content in
an inner `value` element, and the side column's other labelled boxes
do. These three do not, and neither does a book page's copyright line.

The bundled default theme is styled to the present markup, so its
pages look right. The fault shows under a theme that pads the inner
element. PKP's Manuscript theme for OJS does this, so on 3.4 and 3.3,
and on 3.5 with Manuscript before version 1.0.5.2, the text of these
boxes sits flush against the box's edges, out of line with its heading
and with the other boxes. Manuscript 1.0.5.2 pads these boxes itself.
Manuscript is OJS only, and no theme PKP ships for books or preprints
pads the inner element. There, the book page's copyright line
included, the fault is in the markup only.

## Impact

- **Lost**: nothing is lost or hidden; only the spacing differs.
- **Who**: readers of an OJS journal on the Manuscript theme (3.4,
  3.3, or 3.5 before Manuscript 1.0.5.2), on every article with a data
  availability statement, a funding statement or a license; and the
  readers of any other theme that pads the inner element.
- **Way round**: the journal can add the padding in its own style
  sheet (Settings › Website › Appearance › "Advanced", "Journal style
  sheet"), which the app loads under every theme. A theme's author
  can add a rule per box, as Manuscript 1.0.5.2 does.

Low: spacing only, and the journal can correct it from its own
settings.

## Steps to reproduce

The default theme hides the symptom, so these steps show the markup
it rests on. To see the symptom itself, take the 3.5 steps on OJS with
Manuscript 1.0.5.1 or earlier as the theme (Settings › Website ›
Appearance, "Theme").

Preconditions:

- PKP's default test dataset for `main` (OJS, OMP or OPS), context
  `publicknowledge`, the default theme.
- Nothing else. The steps edit an item in Production, which is not yet
  published, and open its preview: OJS submission 5 "Genetic
  transformation of forest trees", OMP submission 4 "How Canadians
  Communicate: Contexts of Canadian Popular Culture" (series
  "History"), OPS submission 1 "The influence of lactation on the
  quantity and quality of cashmere production".

Steps:

1. Sign in as `dbarnes`.
2. Settings › Workflow › "Submission" › "Metadata": tick "Enable data
   availability statement metadata" and "Enable funding statement
   metadata" (3.5 has no funding statement). Press "Save".
3. Open the submission from the dashboard.
4. Publication › "Data" (3.5: Publication › "Metadata"): in "Data
   Availability Statement" type "The data are deposited in the
   institutional repository." Press "Save".
5. Publication › "Funding" (not on 3.5): in "Funding Statement" type
   "This work was funded by the Research Council." Press "Save".
6. Publication › "Permissions & Disclosure": press "Override" beside
   "Copyright Holder" and type "Test Holder"; press "Override" beside
   "Copyright Year" and type "2026"; type
   `https://creativecommons.org/licenses/by/4.0/` in "License URL",
   which is open because the dataset's context sets no license of its
   own. Press "Save".
7. Press "Preview". The article (book, preprint) page opens.
8. In the side column, right-click the "Data Availability Statement"
   box and choose "Inspect". Look at it, then at the "Funding
   Statement" and "License" boxes. For comparison, look at the "Issue"
   box (OJS) or the "Series" box (OMP). The OPS preview has no
   labelled box with the inner element.

**Expected**: each box's content in `<div class="value">` under its
`.label`, as the header comment of `article_details.tpl` (and its OMP
and OPS twins) prescribes and as the "Issue" and "Series" boxes do for
each of their parts:

```html
<section class="item dataAvailability" id="data-availability-statement">
  <h2 class="label">Data Availability Statement</h2>
  <div class="value">
    <p>The data are deposited in the institutional repository.</p>
  </div>
</section>
```

**Observed** (OJS `main`; OPS the same without the `id`): the content
follows the heading directly.

```html
<section class="item dataAvailability" id="data-availability-statement">
  <h2 class="label">Data Availability Statement</h2>
  <p>The data are deposited in the institutional repository.</p>
</section>
<section class="item fundingStatement" id="funding-statement">
  <h2 class="label">Funding Statement</h2>
  <p>This work was funded by the Research Council.</p>
</section>
<div class="item copyright">
  <h2 class="label"> License </h2>
  <p>Copyright (c) 2026 Test Holder</p>
  <a rel="license" href="https://creativecommons.org/licenses/by/4.0/"><img alt="Creative Commons License" …></a><p>This work is licensed under …</p>
</div>
```

OMP shows the same for its "Data Availability Statement", "Funding
Statement" and "License" boxes, and for the copyright line:

```html
<div class="item fundingStatement" "="">
  <h2 class="label">Funding Statement</h2>
  <p>This work was funded by the Research Council.</p>
</div>
<div class="item copyright"> Copyright (c) 2026 Test Holder </div>
```

The `"=""` comes from a stray `"` in OMP's template
(`<div class="item fundingStatement"">`), which the browser reads as an
attribute named `"`.

## Cause

Each app's details template opens with a comment that fixes the markup
for the page's components, so that "all styling should be applied by
class name": an `.item`, its `.label`, and its content in a `.value`
(`<div class="value">Whatever you'd like</div>` for a component with no
title). These boxes print the stored text, or the license badge and
links, directly inside the `.item` instead:

- OJS `templates/frontend/objects/article_details.tpl`:
  `item dataAvailability`, `item fundingStatement`, `item copyright`.
- OPS `templates/frontend/objects/preprint_details.tpl`: the same three.
- OMP `templates/frontend/objects/monograph_full.tpl`:
  `item dataAvailability`, `item fundingStatement` (with the stray `"`),
  `item copyright` and `item license`.
- OMP `templates/frontend/objects/chapter.tpl`: `item copyright` and
  `item license`, read in the template; the steps do not reach a
  chapter page.

No single change brought this. OMP's copyright and license boxes were
left out of the pattern by the commit that set it out (b58489aaf,
`pkp/pkp-lib#836`, 2015). OJS's license box was added without it three
weeks after OJS's comment ([4bf340b84a](https://github.com/pkp/ojs/commit/4bf340b84af7f5fac9505a199aaf934a4b1c5d54),
`pkp/pkp-lib#1390`, 2016). Each newer box copied the shape of the one
above it: the data availability statement (`pkp/pkp-lib#8290`, 2022)
and the funding statement (`pkp/pkp-lib#12071`, 2026).

The default theme was then fitted to the boxes as they are, not to the
pattern. When the data availability statement became rich text
(`pkp/pkp-lib#8290`, 2023), the theme gained
`.obj_article_details .item > h2 + p { margin-top: 0; }` (OPS:
`.obj_preprint_details .item > h2 + p`) and OMP's
`.obj_monograph_full .entry_details .label + p { margin-top: 0; }`.
These rules remove the gap above a paragraph that follows the heading
directly. The OJS and OPS rule also serves the main column's abstract,
which follows its heading the same way.

Other boxes break the same pattern, and this report leaves them alone:

- the abstract and plain language summary in OJS and OPS (OMP already
  wraps its synopsis in `.value`);
- the boxes with no heading that hold a list or an image: authors,
  cover image, galleys, and OPS's categories.

The bundled Eidos theme (OJS `main`) draws the article page from its
own templates and is not affected.

## Proposed fix

Wrap each of these boxes' content in `<div class="value">`, as the
"Issue", "Series" and "References" boxes already do, and drop OMP's
stray `"`. Give the default theme a matching rule for the wrapped
paragraph, so the bundled theme looks the same. Wrapping without that
rule adds a gap of about 20 px under each of these boxes' headings. One
diff per app root:
[`fix-ojs.diff`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/details-boxes-missing-value-wrapper/fix-ojs.diff),
[`fix-omp.diff`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/details-boxes-missing-value-wrapper/fix-omp.diff),
[`fix-ops.diff`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/details-boxes-missing-value-wrapper/fix-ops.diff).
For each box:

```diff
 <section class="item dataAvailability" id="data-availability-statement">
 	<h2 class="label">{translate key="submission.dataAvailability"}</h2>
-	{$publication->getLocalizedData('dataAvailability')|strip_unsafe_html}
+	<div class="value">
+		{$publication->getLocalizedData('dataAvailability')|strip_unsafe_html}
+	</div>
 </section>
```

The license box takes the whole block under its heading into one
`.value`: the copyright line, the badge or link, and the context's
license terms. OMP's copyright line becomes
`<div class="item copyright"><div class="value">…</div></div>`, the
comment's "component with no title".

The theme's rule follows the one the same files already have for the
author biographies (`.author_bios .sub_item .value > p:first-child`,
`article_details.less:138`, `preprint_details.less:130`). It goes in
the `.entry_details .item` block of OJS's `article_details.less` and
OPS's `preprint_details.less`:

```diff
 			.label {
 				…
 			}
+
+			> .label + .value > p:first-child {
+				margin-top: 0;
+			}
```

In OMP's `monograph_full.less`, `.label + .value > p:first-child` goes
beside `.label + p`. The old `> h2 + p` and `.label + p` rules stay,
because the abstract still needs them.

Tried on `main` in the three apps. With the fix in, each of these boxes
holds its content in a `.value`. The default theme draws the preview
page (the Steps) exactly as before, and so does the published item of
the dataset (OJS article 17, OMP book 14, OPS preprint 2, with "License
Terms" set): every box of both pages keeps its place and size, and
every other box keeps its markup.

**Alternatives**:

- Also wrap the abstract and plain language summary of OJS and OPS,
  which break the same pattern in the main column. That matches OMP's
  synopsis but changes the main column's markup, which the issue does
  not ask for; the team may take them in the same change.
- Leave the markup and let each theme style the boxes one by one, as
  the default theme (2023) and Manuscript 1.0.5.2 do. The comment then
  promises what the templates do not keep.

**What goes with it**:

- No stored data changes.
- A theme that styles these boxes through a direct child
  (`.dataAvailability > p`) needs its selector loosened.
- Manuscript's workaround (`pkp/defaultManuscript#74` on its
  `stable-3_5_0` branch, tagged as version 1.0.5.2, and `#75` on its `main`)
  pads the `.item` itself, pulls the heading out to the edges, and sets
  `.item.dataAvailability > .value`, `.item.fundingStatement > .value`
  and `.item.copyright > .value` to `padding: 0`. Once this ships,
  Manuscript therefore keeps its spacing and does not double-pad. The
  workaround can come out in a later Manuscript release, with no need
  to time the two releases together.
- On 3.5 the templates and the theme's rules are the same apart from
  the funding statement box, so the change carries over by hand (the
  diffs' line numbers differ).
- A core backport to 3.4 and 3.3 is not proposed. For journals there
  on Manuscript, the cheaper fix is to port Manuscript's workaround to
  its `stable-3_4_0` and `stable-3_3_0` branches, which pad
  `.item > .value` and have no workaround.

Medium: each app needs its templates and its default theme's style
sheet changed together, in three repositories.

## Evidence

- Kept script:
  [`shared/playwright/checks/issues/details-boxes-missing-value-wrapper/walk.js`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/details-boxes-missing-value-wrapper/walk.js)
  (helpers in `lib.js` beside it). It takes the Steps on an install
  loaded from PKP's default test dataset. It then reads every outermost
  `.item` of the previewed page: its classes, its `.label`, whether its
  content is in a `.value`, the text outside it, its markup and where
  it is drawn. Run, on a freshly reset install:
  `PROBE_FEATURE=<f> PROBE_AGENT=<run> node bin/probe.js all shared/playwright/checks/issues/details-boxes-missing-value-wrapper/walk.js`
  (`neighbour` as the last argument for the neighbour check,
  `clearcache` for Administration › "Delete Template Cache", and
  `PKP_E2E_LINE=stable-3_5_0` in front for 3.5).
- Walked 2026-12-08 on PostgreSQL, PHP 8.3, the datasets of
  pkp/datasets `e4e9f49d`:
  - `main`: OJS `baf7bfcec1`, OMP `8ce492d9bc`, OPS `8302ec2302`, each
    with pkp-lib `33a47e07db`;
  - `stable-3_5_0`: OJS `2a8ff45160`, OMP `a8787f4f6c`, OPS
    `92278a87ad`, each with pkp-lib `c9944f479a`.

  Both versions showed the Observed markup in the three apps. On 3.5
  there is no funding statement box, and the data availability box is
  on Publication › "Metadata". The steps raised no script error and no
  failed request.
- Fix trial on `main`, three apps:
  `node bin/try-fix.js apply shared/playwright/checks/issues/details-boxes-missing-value-wrapper/fix-<app>.diff <app>`.
  It was walked with the fix in and again after the revert, with the
  template cache cleared each time so that the compiled style sheet
  followed the change. Each `.item`'s position, size and text compared
  identical fix in and fix out, on both pages. A first trial with the
  template change alone made each target box 20 px taller (OJS data
  availability box 121 to 141 px).
- Code reads:
  - The templates named in the Cause, on each line's tip.
  - 3.4 (`upstream/stable-3_4_0`: OJS `792fe5d38b`, OMP `a8de4e90f7`,
    OPS `145015da42`): the comment, the data availability box and the
    license and copyright boxes as on 3.5 (OMP's chapter page too), no
    funding statement.
  - 3.3 (`upstream/stable-3_3_0`: OJS `51f4b53f37`, OMP `3dac4736c4`,
    OPS `d9d32f946c`): the comment and the license box (in OMP, the
    copyright and license boxes); no data availability box, no chapter
    page.
  - History, by `git log -S` on each box's opening line: OMP's
    copyright and license boxes from 891fda6ce (2015-10-28); OJS's
    comment from e28bec2a1b (2016-04-20).
  - The data availability boxes came with ojs ba4d86fb64, omp
    2e2d393a4 and ops 6920562abb (`pkp/pkp-lib#8290`).
  - The funding statement boxes came with ojs 75f42cbcdf, omp f123b7644
    and ops 038f502184 (`pkp/pkp-lib#12071`).
  - The theme rules `> h2 + p` came with ojs 8fa084cf0e and ops
    d77acc8495, and OMP's `.label + p` with 671a4b226 (all
    `pkp/pkp-lib#8290`, 2023-01-25). OJS's rule is on 3.5 and 3.4,
    not on 3.3.
  - The context style sheet: `PKPTemplateManager::initialize()` adds
    the context's `styleSheet` under every theme.
  - The dataset's contexts hold no `licenseUrl` (database read), so
    "License URL" has no "Override".
- Manuscript theme, read and not installed (pkp/defaultManuscript,
  2026-12-08):
  - `styles/objects/article_details.less` pads `.item > .value`
    (`padding: @double`) and leaves the `.item` itself unpadded.
  - `#74` (`stable-3_5_0`, in tag `v1_0_5-2`, release 1.0.5.2) and
    `#75` (`main`) were both merged on 2026-11-27, and add the
    workaround described in the Proposed fix.
  - `v1_0_5-1` and the `stable-3_4_0` and `stable-3_3_0` branches have
    no workaround.

  The flush text under Manuscript is read from these styles and from
  the issue's own account. It was not seen on screen.
- Tracker search (2026-12-08): pkp/pkp-lib, pkp/ojs, pkp/omp, pkp/ops
  and pkp/ui-library, by "value wrapper data availability",
  "dataAvailability class value", "funding statement article page
  value", "item copyright", `article_details.tpl`,
  `monograph_full fundingStatement` and
  `preprint_details dataAvailability`. No second issue about this
  fault.
- Not walked: OMP's chapter page; the published pages of items with
  these statements (the walk uses the preview, which renders the same
  template).
