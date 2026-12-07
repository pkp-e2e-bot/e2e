# A press's series pages show no series name, description or ISSN, and ignore the series' book order

- **Severity** high
- **Effort** small
- **Kind** regression
- **Affects**
  - main: OMP
  - 3.5: none
  - 3.4: none (code; `getByPath()` without the change)
  - 3.3: none (code; an older series DAO without the change)
- **Introduced** `pkp/omp#2443` for `pkp/pkp-lib#13003` (the PR was closed unmerged; the same change reached `main` as this separate commit) · [4c2b5d77b0](https://github.com/pkp/omp/commit/4c2b5d77b07d032331b866c0bf4e3c2371f0b853) · 2026-08-26 · Alec Smecher (asmecher)
- **Upstream** none found (2026-12-07)
- **Tracked in** spec U17 [OMP9](https://github.com/pkp/e2e/blob/main/docs/specs/U17-sections.md#omp9)
- **Checked** 2026-12-07, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

Update 2026-12-07: re-verified end to end.

## Summary

A visitor who opens any series' page on a press sees an empty heading,
an empty last step in the trail, and a browser tab reading only "|
{press name}". The series' description and ISSNs are missing. The
cover image and the list of the series' books still show, but the
books come newest first whatever the series' "Order of monographs"
says.

The series itself is intact: the series window still saves and shows
every field, and each book's page still names the series with its
ISSNs. But no setting a press manager can change puts the page right,
and nothing tells them it is broken.

## Impact

- **Lost**: from the public page, the series' name, the introduction
  the press wrote for it and its ISSNs; and the book order the press
  chose. The cover's text alternative is a single space, so a screen
  reader user learns nothing from it either.
- **Who**: every reader of every press, on every series page, once a
  release carries the fault; today only `main` does, which no release
  includes yet. Readers open a series page from the series name under
  "Series" on a book's or a chapter's page, or by its address. A press
  can also link its series from the Catalog page (a theme option, off
  by default), the sidebar's "Browse" block or a "Series" menu item.
- **Way round**: none on screen.

High: the next release would give every press series pages without
their content, and being unreleased makes it cheap to fix, not less
severe.

## Steps to reproduce

Preconditions:

- The default dataset, OMP `main`. Its series "Psychology" (path `psy`,
  "Order of monographs" "Title (A-Z)") holds the published book "From
  Bricks to Brains: The Embodied Cognitive Science of LEGO Robots",
  published on the day the dataset was built. The published book "Bomb
  Canada and Other Unkind Remarks in the American Media" (ID 5) is in
  no series.
- A small PNG image for the cover.

Steps 3 to 5 put a second, older book in the series, so that the title
order and the newest-first order differ.

1. Sign in as `dbarnes`. Open Settings › Press › "Series", and on the
   "Psychology" row press "Edit". A window headed "Edit" opens.
2. Fill it in, leaving "Order of monographs" on "Title (A-Z)":
   - "Cover Image": upload the PNG.
   - "Online ISSN": "0378-5955". "Print ISSN": "2049-3630".
   - "Description": "Studies of mind and behaviour."

   Press "Save". "Your changes have been saved." shows. Reopened, the
   window shows every value and the cover.
3. Open "Bomb Canada and Other Unkind Remarks in the American Media"
   (`dashboard/editorial?workflowSubmissionId=5`). Press "Unpublish"
   and confirm with "Unpublish".
4. Open Publication › "Catalog Entry". Choose "Psychology" under
   "Series", type "2020-01-10" in "Date Published" and press "Save".
5. Press "Publish" and confirm with "Publish".
6. Sign out, then open the series' page,
   `http://{host}/index.php/publicknowledge/en/catalog/series/psy`.

**Expected** (the page as `catalogSeries.tpl` builds it): the heading
"Psychology", the trail "Home / Psychology" and the tab title
"Psychology | Public Knowledge Press". Then "2 Titles", the cover with
the text alternative "Psychology", the description "Studies of mind
and behaviour.", "Online ISSN 0378-5955" and "Print ISSN 2049-3630".
Under "All Books" come the books in title order: "Bomb Canada…", then
"From Bricks to Brains…".

**Observed**: the page answers 200 with an empty `h1` (a single space),
the trail "Home /" with an empty last step and the tab title "| Public
Knowledge Press". The main area reads, in order (each book's author
line left out):

```
Home /
2 Titles
[cover image]
All Books
From Bricks to Brains: The Embodied Cognitive Science of LEGO Robots
December 6, 2026
Bomb Canada and Other Unkind Remarks in the American Media
January 10, 2020
```

The cover shows, with the text alternative `" "`. The description block
is empty, and there is no "Online ISSN" or "Print ISSN" line. The books
come newest first. The server logs, on PHP 8.3, once on the step 2 save
and once on each load of the page:

```
PHP Warning:  Undefined property: stdClass::$section_id in …/classes/section/DAO.php on line 71
```

Control: the page of "Bomb Canada…" shows, under "Series",
"Psychology" linked to the series' page, "Online ISSN 0378-5955" and
"Print ISSN 2049-3630".

## Cause

OMP `classes/section/DAO.php`, `getByPath()`, line 71:

```php
return $row ? $this->fromRow($row, [$row->section_id], (object) []) : null;
```

A press's series live in the `series` table, whose key is `series_id`
(the DAO's `$primaryKeyColumn`). `section_id` is the OJS and OPS column
name: OJS's own section DAO reads `$row->section_id` from its `sections`
table. The `series` table has no such column, so `$row->section_id` is
undefined (the warning) and gives `null`.

`EntityDAO::fromRow()` then loads the settings with
`whereIn('series_id', [null])`. That finds no row, so every setting
stays empty: title, prefix, subtitle, description, both ISSNs and
"Order of monographs" (`sortOption`). The columns of the `series` table
itself (id, path, press, image and others) are still set. That is why
the page finds its books by id and shows the cover, while showing none
of the series' text.

`Section::getLocalizedTitle()` joins the empty prefix and title with a
space, which gives the `h1`, the trail step and the cover's `alt` their
single space. With no `sortOption`, `CatalogHandler::series()` falls
back to `ORDERBY_DATE_PUBLISHED`, descending.

Before commit `4c2b5d77b0` the line was `$this->fromRow($row)`, which
loaded the settings by the row's own key. The commit changed
`fromRow()`'s signature to take the ids of a batch, for the batch
loading of `pkp/pkp-lib#13003`, and passed this single row's id under
the wrong column name.

Reach, every caller of `getByPath()` through `Repo::section()` in OMP
and its pkp-lib:

- `CatalogHandler::series()`, the series page (seen on screen);
- `SeriesForm`'s unique-path check. It runs on every save of the series
  window, and finds a series whenever the path typed belongs to one,
  which includes saving an existing series with its path unchanged; so
  nearly every save of an existing series logs the warning. The check
  only tests whether a series came back, so its answer stays right
  ("The series path already exists. Please enter a unique path." for a
  taken path) (seen on screen);
- the OAI set lookup (`OAIDAO`), the CSV import and the native XML
  import, which use only the series' id (read in the code);
- the usage-log conversion code, in two copies: `lib/pkp/classes/cliTool/traits/ConvertLogFile.php`
  line 1012 and `lib/pkp/tools/convertApacheAccessLogFile.php` line 997,
  which test whether a series came back and then use its id (read in
  the code).

For every caller but the series page, the warning is the only symptom.

## Proposed fix

A proposal; the team decides. Tried: [`fix.diff`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/sync/omp-4c2b5d77b0/fix.diff).

Read the key under the DAO's own key column, as `EntityDAO::getMany()`
does (`$row->{$this->primaryKeyColumn}`), so that it cannot drift from
the table again:

```diff
-        return $row ? $this->fromRow($row, [$row->section_id], (object) []) : null;
+        return $row ? $this->fromRow($row, [$row->{$this->primaryKeyColumn}], (object) []) : null;
```

It keeps the batch-loading signature the change brought in. With it
applied, the Steps showed the Expected page in full (heading, trail,
tab title, cover text, description, both ISSNs, title order) and the
server logged nothing. The other uses of the lookup behaved the same
with the fix in and out: "Add Series" with the taken path "psy" was
still refused with the message above, the same window then saved with
a new path, and `catalog/series/` followed by a path no series has
still redirected to the Catalog page.

**Alternatives**:

- `[$row->series_id]`: the same result for OMP, but written against the
  table's name, the way the mistake came in.

**What goes with it**: a small unit test in OMP that loads a series by
path and checks its title and sort option; `getByPath()` has no test
today. No stored data is wrong, so no repair. No backport: 3.5 does not
carry the change. A search of the three apps and pkp-lib for
`fromRow()` calls that name a key column found no other column that
differs from its DAO's key.

## Evidence

- Kept script:
  [`shared/playwright/checks/sync/omp-4c2b5d77b0/walk.js`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/sync/omp-4c2b5d77b0/walk.js)
  (helpers in `lib.js` beside it), on an install freshly reset to the
  default dataset:
  `PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js omp shared/playwright/checks/sync/omp-4c2b5d77b0/walk.js`.
- Walked 2026-12-07 on PostgreSQL and PHP 8.3, with the dumps of
  pkp/datasets commit `30f2f199`: OMP `main`
  [`885125980`](https://github.com/pkp/omp/commit/885125980104815ed18041b27c7711da6339ed36)
  (lib/pkp `0b62383932`); OMP `stable-3_5_0`
  [`e0274aa19`](https://github.com/pkp/omp/commit/e0274aa190bcf017b0658b52e80d9c2509f9dff1)
  (lib/pkp `b02a51381d`), where the same steps gave the Expected page
  in full and no warning. The saved values after step 2 on `main` were
  also read in the `series_settings` table (description, both ISSNs,
  `sortOption` `title-ASC`), and on screen in the reopened window
  during the fix trial; the window loads the series by id, which the
  fix does not touch.
- Code reads: lib/pkp `EntityDAO::fromRow()` on `main` loads settings
  by `$ids`. 3.5: `getByPath()` reads `fromRow($row)`, the branch does
  not carry `4c2b5d77b0`, and its `EntityDAO::fromRow()` loads settings
  by the row's own key. 3.4: `upstream/stable-3_4_0` `a8de4e90f`,
  `classes/section/DAO.php` line 71 reads `fromRow($row)`. 3.3:
  `upstream/stable-3_3_0` `3dac4736c`, `SeriesDAO::getByPath()` in
  `classes/press/SeriesDAO.inc.php` builds the series with
  `_fromRow()`, which reads its settings by the row's `series_id`.
  The ways into a series page besides a book's page (the chapter
  page's "Series" link, the Catalog page's series list behind the
  default theme's `showCatalogSeriesListing` option, the "Browse"
  block, a "Series" menu item) were read in the templates and plugins;
  the default dataset places no Browse block in the sidebar and leaves
  the theme option off.
- Not walked: the "Order of monographs" choices other than "Title
  (A-Z)" (the 2026-09-25 walk saved all six and saw the newest-first
  list after each); the warning on the OAI set lookup, the CSV import,
  the native XML import and the two copies of the usage-log conversion code, read
  in the code only. MySQL not checked (the wrong column name is in PHP,
  not in the query).
