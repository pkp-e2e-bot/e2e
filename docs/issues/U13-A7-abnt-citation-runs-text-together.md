# "ABNT" citation runs a preprint's title into the server's name and prints the date as "6 Dec.2026"

- **Severity** low
- **Effort** small
- **Kind** regression
- **Affects**
  - main: OJS (the date), OPS
  - 3.5: OJS (the date), OPS
  - 3.4: none (code; the earlier "ABNT" file)
  - 3.3: none (code; the earlier "ABNT" file)
- **Introduced** `pkp/citationStyleLanguage#165` (3.5: `pkp/citationStyleLanguage#164`) for `pkp/pkp-lib#5629` · [24cd009](https://github.com/pkp/citationStyleLanguage/commit/24cd009e556cd8cee99c5c6938930cb794ec697b) (3.5: [c3a1bb8](https://github.com/pkp/citationStyleLanguage/commit/c3a1bb8fc448e6109133cb4d31734f5dcc3115e5)) · 2026-05-29 · Kaitlin Newson (kaitlinnewson)
- **Upstream** none found (2026-12-07)
- **Tracked in** spec U13 [A7](https://github.com/pkp/e2e/blob/main/docs/specs/U13-article-landing-page-and-reading.md#a7)
- **Checked** 2026-12-07, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

Update 2026-12-07: since `pkp/pkp-lib#7527` (October 2026), `main`
copies "Publisher Location" onto a preprint when it is first posted, and
the citation prints that copy, so a preprint posted before the setting
was filled in, such as the dataset's preprint 2, shows no place. Steps 5
to 7 therefore fill in the setting and then post a new preprint.

## Summary

In the "ABNT" format under "How to Cite", a preprint's title and the
preprint server's name are printed with no space or full stop between
them, and on a journal and a preprint server alike the date runs the
month into the year ("6 Dec.2026"). A reader who copies the citation
has to repair it by hand. The citation was punctuated correctly until
the plugin's "ABNT" style file was replaced in May 2026.

Once a manager fills in "Publisher Location" in the plugin's settings,
the citation also runs the server's name into the place ("Public
Knowledge Preprint ServerLondon, U.K."). On 3.5, where the fault has
shipped since release 3.5.0-5, this shows on every preprint; on `main`,
only on preprints posted after the setting was filled in. A journal's citation does not
print the place.

It shows only where a manager has turned on the "Citation Style
Language" plugin, which is off on a new journal or server. A reader
meets it by choosing "ABNT" under "More Citation Formats", or on every
page when a manager has made "ABNT" the primary format. The other ten
formats, the two citation downloads and a press's "ABNT" citation of a
book are not affected.

## Impact

- **Lost.** The citation's punctuation: a space in the date and, on a
  preprint, a full stop after the title and another before the place
  are missing. Nothing is stored wrong, and no message is shown.
- **Who.** Every reader who uses "ABNT" on a preprint or a journal
  article; on a journal only the date is wrong. "ABNT" is the Brazilian
  standard, so journals and servers there may have it as their primary
  format, which shows it on every article's page.
- **Way round.** The reader picks another format. A manager cannot
  correct it in the settings.

Low: the citation is complete and readable, and only its punctuation is
wrong. It would be medium if the downloads or every format were
affected.

## Steps to reproduce

Preconditions:

- PKP's default test dataset, `main`: the OPS server and the OJS journal
  `publicknowledge`.
- The "Citation Style Language" plugin is off in the dataset. On each
  app, sign in as `rvaca`, open Settings › Website › "Plugins", tick
  "Citation Style Language" and sign out.

On the preprint server, signed out:

1. Open preprint 2, "The Facets Of Job Satisfaction: A Nine-Nation
   Comparative Study Of Construct Equivalence":
   `/index.php/publicknowledge/preprint/view/2`.
2. Under "How to Cite", press "More Citation Formats", then "ABNT".

On the journal, signed out:

3. Open article 17, "Antimicrobial, heavy metal resistance and plasmid
   profile of coliforms isolated from nosocomial infections in a
   hospital in Isfahan, Iran":
   `/index.php/publicknowledge/article/view/17`.
4. Press "More Citation Formats", then "ABNT".

The dataset is rebuilt from time to time, so its publication dates move:
"6 Dec." below is the date preprint 2 and article 17 were published in
the build these steps were taken on, "7 Dec." the day preprint 1 was
posted at step 6, and "7 dec. 2026" the day of the visit.

With a publisher location:

5. On each app, sign in as `rvaca`, open Settings › Website ›
   "Plugins", press the arrow beside "Citation Style Language", then
   "Settings". Type "London, U.K." into "Publisher Location" and press
   "OK". Sign out of the journal and the press.
6. On the preprint server, still as `rvaca`, open submission 1, "The influence of lactation on
   the quantity and quality of cashmere production", which is in
   Production and not yet posted. Open "Preprint" › "Galleys", press
   "Post", then "Post" in the "Post the preprint" window. Sign out.
7. Open preprint 1: `/index.php/publicknowledge/preprint/view/1`. Press
   "More Citation Formats", then "ABNT".

**Expected.** The title, the server's name, the place and the date are
set apart, as the journal's citation sets the title apart, and the date
reads "6 Dec. 2026" on the preprint and the article. After step 2:

```
KWANTES, C.; KEKKONEN, U. The Facets Of Job Satisfaction: A Nine-Nation Comparative Study Of Construct Equivalence. Public Knowledge Preprint Server, 6 Dec. 2026. Disponível em: {address}. Acesso em: 7 dec. 2026
```

After step 7 the place stands apart too: "… cashmere production. Public
Knowledge Preprint Server. London, U.K., 7 Dec. 2026. …".

**Observed.** Below, {address} stands for the page's address on the
install. After step 2, with the title and the server's name each in
bold and no space or full stop between them:

```
KWANTES, C.; KEKKONEN, U. The Facets Of Job Satisfaction: A Nine-Nation Comparative Study Of Construct EquivalencePublic Knowledge Preprint Server, 6 Dec.2026. Disponível em: {address}. Acesso em: 7 dec. 2026
```

After step 4:

```
KARBASIZAED, V. Antimicrobial, heavy metal resistance and plasmid profile of coliforms isolated from nosocomial infections in a hospital in Isfahan, Iran. Journal of Public Knowledge, v. 1, n. 2, 6 Dec.2026.
```

After step 7:

```
CORINO, C. The influence of lactation on the quantity and quality of cashmere productionPublic Knowledge Preprint ServerLondon, U.K., 7 Dec.2026. Disponível em: {address}. Acesso em: 7 dec. 2026
```

Controls: on a press (the default dataset, OMP), book 5's "ABNT",
`/index.php/publicknowledge/catalog/book/5`, reads "ALLAN, C. Bomb
Canada and Other Unkind Remarks in the American Media. [s.l.] Public
Knowledge Press, 2026." After step 5, book 5's, article 17's and
preprint 2's "ABNT" citations read as before, with no place: preprint 2
was posted before the setting was filled in, and a journal's citation
prints none. [3.5: preprint 2's citation then reads "… Preprint
ServerLondon, U.K., 6 Dec.2026. …", and book 5's "London, U.K.: Public
Knowledge Press, 2026.", set apart.] The other ten formats on the same
pages print their parts apart ("MLA": "… Public Knowledge Preprint
Server, 6 Dec. 2026, {address}.").

## Cause

All three faults sit in one file of the `citationStyleLanguage` plugin,
`citation-styles/associacao-brasileira-de-normas-tecnicas.csl`, as the
library the plugin renders it with (`seboettg/citeproc-php`, from
`pkp/citeproc-php`) reads it.

**The title and the server's name.** `getCitation()`
(`CitationStyleLanguagePlugin.php`) gives a preprint the CSL type
`article` and the server's name as its `container-title`. The style has
no layout for `article`, so the bibliography's last `<else>` branch
prints it, and that branch prints the title and the container title one
after the other with no affix:

```xml
<text macro="author" suffix=". "/>
<text macro="title"/>
…
<text macro="container-title"/>
```

A journal article is `article-journal`, whose branch reads
`<text macro="title" suffix=". "/>`, so the journal's citation is not
affected.

**The place.** The same `<else>` branch prints
`<text variable="publisher-place"/>` right after the container title,
again with no affix. On `main`, `getCitation()` (lines 537 to 539)
fills `publisher-place` from the publication's own `publisherLocation`
when the publication carries the server's identity, which
`Repository::publish()` copies onto it at its first posting (OPS
`Publication::stampContextIdentity()` takes the place from the plugin's
"Publisher Location" setting while the plugin is on;
`pkp/pkp-lib#7527`). A publication without that copy reads the context's
own `location` first (a press's "Geographical Location"; journals and
servers have no such setting) and then the plugin's setting. On 3.5
`getCitation()` reads the plugin's setting on every visit.

**The date.** The style's `issued` macro prints the day and month in one
`<date>` and the year in a second one, with no delimiter on the group,
and relies on the month's `suffix=" "` to set them apart.
`Seboettg\CiteProc\Rendering\Date\Date::iterateAndRenderDateParts()`
ends with `return trim($return);`, which removes that trailing space, so
the two dates join. Books and chapters skip the first `<date>`, which is
why a press's citation is not affected.

**How it came in.** Until May 2026 the plugin shipped another file under
this name: the "Universidade de São Paulo - Escola de Comunicações e
Artes - ABNT" style (NBR 6023:2018), chosen in
`pkp/citationStyleLanguage#73`, with a full stop after the title added
to the `<else>` branch in `pkp/citationStyleLanguage#94` for this very
fault on a preprint. It printed the year alone.
`pkp/citationStyleLanguage#165` refreshed every style from the CSL
styles repository's `v1.0.1` branch, and for this file took the
repository's file of the same name, a different style (NBR 6023:2002).
That replaced the 2018 style, dropped the full stop of #94 and brought
in the two-part date.

Reach:

- "ABNT" on a preprint and on a journal article, on the page and as the
  primary format (walked through "More Citation Formats"; the primary
  format uses the same call, by the code).
- The place needs "Publisher Location" filled in: on 3.5 at any time;
  on `main` before the preprint is first posted. A later version keeps
  the first posting's place, except a major version on a server with DOI
  versioning on, which `Repository::version()` (pkp-lib, lines 446 to
  449) clears so that its own posting copies the place again (walked on
  the preprint server on both branches; the versions by the code).
- The library's `trim()` touches no other shipped style: each of the
  twelve style files was rendered from the command line for a preprint,
  an article, a book and a chapter with and without it, and only
  "ABNT"'s date differed.
- A publisher on a preprint or an article, which only another plugin
  can set through the `CitationStyleLanguage::citation` hook (the plugin
  itself sets `publisher` for books and chapters only): the same
  `<else>` branch prints `<text variable="publisher" suffix=", "/>`
  right after the place and before `issued`'s `prefix=", "`, so it reads
  "London, U.K.{publisher}, , 30 Sept.2026", {publisher} being the name
  the hook sets (rendered from the command line on a made-up item dated
  30 September; no screen reaches it). The fix leaves it out, see below.
- The same change also took the journal's "ABNT" citation from the 2018
  standard back to the 2002 one: given names are now initials, and the
  article's address and "Acesso em" date are no longer printed. Whether
  that was meant is a question for the team; this fix does not touch it.

## Proposed fix

Correct the three places in the plugin's own copy of the style, in the
`pkp/citationStyleLanguage` repository (the apps' submodule
`plugins/generic/citationStyleLanguage`), as
`pkp/citationStyleLanguage#94` did for the first of them. A proposal,
tried; the team decides.
[`fix.diff`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/abnt-citation-runs-text-together/fix.diff)
is written against an app's root, the same for the three apps; in the
plugin's repository it applies with `git apply -p4`:

```diff
   <macro name="issued">
     <choose>
       <if variable="issued" match="any">
-        <group>
+        <group delimiter=" ">
           <choose>
             <if type="book chapter" match="none">
               <date variable="issued">
                 <date-part name="day" suffix=" "/>
-                <date-part name="month" form="short" suffix=" "/>
+                <date-part name="month" form="short"/>
               </date>
```

```diff
         <else>
           <text macro="author" suffix=". "/>
-          <text macro="title"/>
+          <text macro="title" suffix=". "/>
 …
-          <text variable="publisher-place"/>
+          <text variable="publisher-place" prefix=". "/>
```

Tried on OJS, OMP and OPS `main` (2026-12-07). After step 2 the
preprint's citation read "… Construct Equivalence. Public Knowledge
Preprint Server, 6 Dec. 2026. …", after step 4 the article's "… v. 1,
n. 2, 6 Dec. 2026.", and after step 7 "… cashmere production. Public
Knowledge Preprint Server. London, U.K., 7 Dec. 2026. …". With the
place filled in and preprint 1 posted, the other ten formats on
preprints 2 and 1 and article 17, and all eleven on book 5, read the
same with the fix as without it.

The rule lives in the style file, which owns the citation's layout, and
the plugin already carried a correction of its own in this file (#94).
The full stop after the title is also what the CSL repository's current
file has in this branch; its date macro is unchanged there. The search
for the same mistake covered the other eleven shipped styles (see
Reach). The change keeps the intent of #165: the file stays the `v1.0.1`
one, which the library supports, with three affixes changed.

Left out: a publisher set through the hook (Reach) still prints as
"London, U.K.{publisher}, , 30 Sept. 2026" with the fix. Correcting it means
rebuilding the end of the `<else>` branch as a delimited group (place,
publisher, date) with a colon between place and publisher as the book
layout has, a larger departure from the repository's file for a case
the plugin's own data never produces.

**Alternatives**

- Remove the `trim()` in `pkp/citeproc-php`
  (`Date::iterateAndRenderDateParts()`). It corrects the date for any
  style written this way and left the other shipped styles unchanged
  when rendered from the command line, but it needs a library release
  and a lock file bump in the plugin, and does not correct the title or
  the place.
- Restore the earlier file (the 2018 style with #94's full stop). It
  corrects the preprint and the journal, and brings back NBR 6023:2018.
  Rendered with today's library it prints a book's publisher and year
  with no space ("Public Knowledge Press,2026"), the same `trim()` on
  that file's year prefix, so it would need the library change or an
  edit too. Which standard "ABNT" should follow is the team's call.

**What goes with it**

- `pkp/pkp-lib#13430` (open) proposes moving "Publisher Location" from
  the plugin to the journal's and server's own settings. That changes
  where the place comes from, not how this style prints it, so the fix
  holds either way.
- The diff applies to `stable-3_5_0` as written: the file there is
  byte for byte the same.
- A later refresh of the style files would drop the correction again,
  as #165 dropped #94: a note beside the "CSL Files" section of the
  plugin's README naming the locally changed file would guard it.
- Guard: an e2e scenario in this repository's spec, U13 Rule 15 (the
  "ABNT" citation of a preprint and of an article sets its parts apart),
  and a plugin test that renders each shipped style for a preprint and
  an article and fails on two words joined without a space.

Small: three attributes in one style file, following a correction the
plugin made before, tried on the three apps.

## Evidence

- Kept script that takes the Steps on OPS and OJS, and the control on
  OMP, on installs freshly loaded from PKP's default test dataset
  (pkp/datasets 30f2f199, the `main` and `stable-3_5_0` PostgreSQL
  dumps, no upgrade needed):
  [`shared/playwright/checks/issues/abnt-citation-runs-text-together/walk.js`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/abnt-citation-runs-text-together/walk.js)
  with its `lib.js`, run with `PROBE_FEATURE=<feature> PROBE_AGENT=<agent> node bin/probe.js all shared/playwright/checks/issues/abnt-citation-runs-text-together/walk.js`
  (`PKP_E2E_LINE=stable-3_5_0` in front for 3.5). It records the text
  and markup of "ABNT" at steps 2, 4 and 7 and of the controls after
  step 5. With `nb` as its argument it takes the preconditions and steps
  5 and 6, then records every format but "ABNT" on preprints 2 and 1 and
  article 17, and every format of book 5.
- Walked 2026-12-07 on `main` (OJS 9e3ce0d0ef, OMP 8851259801, OPS
  9de7e67e13; the plugin at f849f00) and on `stable-3_5_0` (OJS
  ee8eb496d5, OMP e0274aa190, OPS 1ca63f642b; the plugin at 0150021).
  Steps 2, 4 and 7 read the same on both; after step 5, preprint 2's
  citation took the place on 3.5 only, and book 5's (OMP) took it as
  "London, U.K.: Public Knowledge Press" on 3.5 only, set apart as a
  book's layout sets it. No request answered an error and no page
  script failed, apart from the Plugin Gallery list on Settings ›
  Website › "Plugins", which answers 500 on these installs because they
  have no outside network. The walks ran on PostgreSQL; the fault does
  not depend on the database.
- The place's source on `main` came with `pkp/pkp-lib#7527`, in the
  plugin as `pkp/citationStyleLanguage#166` (merged as d830140); read in
  `getCitation()`, pkp-lib `Repository::publish()` and `version()`, and
  OPS `Publication::stampContextIdentity()`.
- The fix: `node bin/try-fix.js apply shared/playwright/checks/issues/abnt-citation-runs-text-together/fix.diff ojs omp ops`,
  then on a fresh reset the script as above, on another fresh reset the
  script with `nb`, then reverted, and the script with `nb` once more on
  a fresh reset without the fix; the two `nb` runs compared format by
  format (all equal).
- Code reads on `main`: the style file; `getCitation()` and
  `loadStyle()` in `CitationStyleLanguagePlugin.php`; `Date.php` and
  `AffixesTrait.php` in the installed `seboettg/citeproc-php` 2.7.1
  (`pkp/citeproc-php` a7200e4). Re-read 2026-12-07: the file is
  unchanged on both branches since 24cd009 and c3a1bb8, and the library
  is still 2.7.1.
- 3.4 and 3.3 (code): the plugin's `stable-3_4_0` (8f54149) and
  `stable-3_3_0` (648ae36) branches ship the earlier file, whose
  `<else>` branch has the title's `suffix=". "` and whose `issued` macro
  prints the year alone; neither has #164 or #165. OJS 3.3 gives every
  item the type `article-journal`, and OPS 3.3 does not ship the plugin.
  Not walked there.
- The trace: `git log` on the style file gives 24cd009 as the last
  change, a whole-file replacement; its parent holds the 2018 style with
  e57e6f6 (#94). The shipped file equals the CSL styles repository's
  `v1.0.1` file but for trailing spaces in two comments. Released in
  3.5.0-5: the plugin's tag `3_5_0-5` contains c3a1bb8, and the OJS and
  OPS tags `3_5_0-5` (2026-06-30) and `3_5_0-6` (2026-10-31) point the
  submodule at commits that contain it; `3_5_0-4` does not.
- Command-line renders (the installed library and a copy of it without
  the `trim()`, on made-up items of each type): the reach of the
  `trim()`, the earlier file's output with today's library, and the CSL
  repository's current file (updated 2023-08-20), which prints the
  title's full stop and the same "30 Sept.2026" (the made-up items'
  date).
- Tracker search (2026-10-01): pkp/pkp-lib, pkp/ojs, pkp/ops,
  pkp/citationStyleLanguage and pkp/citeproc-php for "ABNT", the date's
  spacing, the title and the server's name, and the date `trim()`;
  again 2026-12-07, pkp/citationStyleLanguage and pkp/pkp-lib for
  "ABNT" and pkp/pkp-lib for "publisher location" (which finds
  `pkp/pkp-lib#13430` and `pkp/pkp-lib#13425`, about where the place is
  kept, not how it is printed). No issue or open pull request covers the
  fault as it stands today;
  `pkp/citationStyleLanguage#94` (merged 2022) is the earlier fix of the
  title that #165 undid.
- The downloads ("Endnote/Zotero/Mendeley (RIS)", "BibTeX") are built
  from `templates/citation-styles/ris.blade` and `bibtex.csl`, not from
  the "ABNT" file (code; not walked for this report).
- The wider effect on the journal's citation (2018 to 2002 standard) was
  read from the earlier file rendered from the command line with today's
  library, beside today's journal citation on screen.
- Unverified: the primary-format path and a later version's page were
  not walked; the release was read from the git tags, not from the
  release packages.
