# In any language but English, readers and editors see a raw translation key in place of every version's name and number

- **Severity** low
- **Effort** small
- **Kind** regression
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: none
  - 3.4: none (code)
  - 3.3: none (code)
- **Introduced** `pkp/pkp-lib#10810` for `pkp/pkp-lib#10669` · [958592a159](https://github.com/pkp/pkp-lib/commit/958592a15966ca41ce8b02cfe655b74d7f554241) · 2025-05-30 · Dimitris Efstathiou (defstat)
- **Upstream** none found (2026-12-09)
- **Tracked in** spec U13 [A1](https://github.com/pkp/e2e/blob/main/docs/specs/U13-article-landing-page-and-reading.md#a1), spec U69 [A15](https://github.com/pkp/e2e/blob/main/docs/specs/U69-monograph-landing-page.md#a15) (the version names), spec U19 [A13](https://github.com/pkp/e2e/blob/main/docs/specs/U19-oai-pmh.md#a13) (a journal's MARC records), spec U49 [A10](https://github.com/pkp/e2e/blob/main/docs/specs/U49-publish-schedule-and-versions.md#a10) (the "Create New Version" window's list of versions to copy from)
- **Checked** 2026-12-09, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

Update 2026-12-09: walked again in Arabic and Japanese beside French,
so the title and Summary now say every language but English, not only
French. A harvester of a journal whose primary language is not English
was walked too: it gets the key in each record's MARC field 251, which
the Summary and Impact now weigh.

## Summary

On an article, book or preprint page shown in a language other than
English, such as French or Arabic, the "Versions" list names each
version with a raw translation key: "2026-12-08
(##publication.versionStage.display##)" where the English page reads
"2026-12-08 (Version of Record 1.0)". It shows with a single version
too, and on a preprint's version label above its title. The editor's
workflow shows the same key in its "Publication" menu and in the
"Create New Version" window's list of versions to copy from. A journal's
MARC records in OAI-PMH carry it in field 251 (version), and a journal
whose primary language is not English sends it to a harvester at its
plain OAI address.

Nothing is lost, every link still opens its version, and the Dublin
Core records do not carry the name. But neither a reader nor an
editor can tell versions apart by name or number, and the only way round
is to switch to English. The release before listed them by number in
French and Arabic ("2026-12-08 (2)").

Waiting for translations would not end it. The text behind the key
exists only in English and is a pattern of placeholders ("stage
major.minor"), so each of the other 70 languages would have to copy it
in, and every language that has not shows the key in place of the whole
name. The proposed fix builds the name in code, so the number shows in
every language at once. Two raw keys remain after it until translators
reach them: the stage name ("##publication.versionStage.authorOriginal##
2.0"), and on the public list of 25 languages an older, unrelated key
that has shown there since 3.2.

## Impact

- **Lost.** Nothing stored. The version's stage and number do not show,
  and harvested MARC records carry the key as the version.
- **Who.** Readers and editors using any language but English, on every
  article, book and preprint page with a published version; harvesters
  of MARC records from a journal whose primary language is not English.
- **Way round.** None but switching the page to English. On the public
  list the date tells versions apart when they were published on
  different days; an editor has no such clue.

Low: a raw key in place of a label, and in one field of a secondary
export that is new in this release (MARC 251), which no harvester relies
on yet. It would be medium if harvesters of MARC records took the
version from that field.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for `main`: the context `publicknowledge`,
  which offers English and French (Canada).
- Arabic added, as the dataset lacks it: `admin`, under Administration ›
  "Site Settings" › "Languages", presses "Install Locale", ticks
  "Arabic/العربية (ar)" and presses "Save"; then, under Settings ›
  "Website" › "Setup" › "Languages", ticks "UI" on the Arabic row.
- The reader's steps are taken signed out. (The dataset's pages show no
  language menu, so each language is reached by its address.)
- Each group below is taken in French (`fr_CA`), then again with `ar`
  in its place in the addresses.

Reader, preprint server (OPS):

1. Open the home page in French, `/index.php/publicknowledge/fr_CA`.
2. Open "Computer Skill Requirements for New and Existing Teachers:
   Implications for Policy and Practice" (preprint 3, two posted
   versions).
3. Read the line above the title and the "Versions" list in the side
   column.

Reader, journal (OJS):

1. Open `/index.php/publicknowledge/fr_CA`.
2. Open "Signalling Theory Dividends" (submission 1).
3. Read the "Versions" list.

Reader, press (OMP):

1. Open `/index.php/publicknowledge/fr_CA/catalog`.
2. Open "Bomb Canada and Other Unkind Remarks in the American Media"
   (book 5).
3. Read the "Versions" list.

Editor, journal (OJS):

1. Sign in as `dbarnes`.
2. Open "Signalling Theory Dividends" in French, at
   `/index.php/publicknowledge/fr_CA/dashboard/editorial?workflowSubmissionId=1`.
3. Read the entries under "Publication" in the workflow's menu, one per
   version (the submission has versions 1.0 and 1.1). The same shows on
   OMP's book 5 and OPS's preprint 3.

Harvester, journal (OJS) whose primary language is not English (taken
once, in French):

1. Sign in as `dbarnes`. Under Settings › "Website" › "Setup" ›
   "Languages", choose "Primary locale" on the French (Canada) row. Sign
   out.
2. Ask for the journal's MARC records as a harvester does, with no
   cookie: `curl -L 'http://<host>/index.php/publicknowledge/oai?verb=ListRecords&metadataPrefix=marcxml'`
   (the answer comes from `…/publicknowledge/fr_CA/oai`). The same in
   `oai_marc`.
3. Read field 251 of each record.

**Expected.** Each entry and field 251 name the version with its stage
and number, as the English page does: "2026-12-08 (Author's Original
2.0)" and "2026-12-08 (Author's Original 1.0)" on the preprint,
"2026-12-08 (Version of Record 1.0)" on the article and the book,
"Version of Record 1.0" and "Version of Record 1.1" in the editor's
menu, "Version of Record 1.0" in field 251, with the stage name in the
page's language once it is translated.

**Observed.** In French and in Arabic:

```
OPS, above the title: Prépublication / 2026-12-08 (##publication.versionStage.display##)
OPS, "Versions":      2026-12-08 (##publication.versionStage.display##)
                      2026-12-08 (##publication.versionStage.display##)
OJS, "Versions":      2026-12-08 (##publication.versionStage.display##)
OMP, "Versions":      2026-12-08 (##publication.versionStage.display##)
Editor's menu:        ##publication.versionStage.display##   (each version, all three apps)
MARC field 251:       <subfield code="a">##publication.versionStage.display##</subfield>   (both records, marcxml; the same in oai_marc)
```

(In Arabic the preprint's line reads "##common.publication## / 2026-12-08
(##publication.versionStage.display##)": the word "Preprint" has no
Arabic text yet.)

The same pages at `/index.php/publicknowledge/en/…` read as Expected,
and so do the records at `…/en/oai`, or at the plain address while
English is the primary language ("Version of Record 1.0").
On 3.5 the French and Arabic preprint pages read "2026-12-08 (2)" and
"2026-12-08 (1)".

## Cause

`PublicationVersionInfo::__toString()`
([`lib/pkp/classes/publication/helpers/PublicationVersionInfo.php`](https://github.com/pkp/pkp-lib/blob/ec9b4fe8c2/classes/publication/helpers/PublicationVersionInfo.php#L36-L45))
builds a version's name by translating `publication.versionStage.display`,
whose English text is `{$stage} {$majorNumbering}.{$minorNumbering}`:
a pattern with no word in it. The stage name it takes is a second
translation, `VersionStage::label()`.

Only `locale/en/submission.po` holds the pattern: none of the 65 other
`submission.po` files has it, and five more languages have no
`submission.po`. `Locale::translate()` does not fall back to another
language (PKP's design, `pkp/pkp-lib#784`), so in those 70 languages the
call returns `##publication.versionStage.display##`, and the stage name
and both numbers, which were passed in as parameters, are dropped with
it.

The change that brought the name in (958592a159, the NISO JAV stages of
`pkp/pkp-lib#10669`) replaced the plain version number that 3.5 prints.
`main`'s new texts are not translated yet: translations arrive through
the `stable-3_5_0` branch, and of the 426 keys `main` adds to
`locale/en/submission.po` over 3.5, `locale/fr_CA` has one. So the stage
names are missing in French as well, as is usual before a release.
Unlike a stage name, the pattern has nothing to translate. Even so, a
language whose `submission.po` lacks it loses the whole name, stage and
numbers, until its translators copy the pattern in.

Reach. Most callers take the name from
`Repo::publication()->getVersionString()`, which casts the object to a
string; two cast it themselves. The fix covers all of them. "On screen"
marks what was seen in the browser, "code" what was read in the code
only:

- The "Versions" list on the article, book, chapter and preprint pages,
  and the preprint's line above the title (on screen: OJS, OMP, OPS,
  and a press's chapter page).
- The publication's `versionString` in the REST API, which the workflow
  prints in its "Publication" menu and, through
  `useWorkflowVersionForm`'s `buildPublicationOptions()`, in the "Create
  New Version" window's "versions to copy from" select and the "Send
  File to Text Editor" picker (on screen, all three apps, the picker by
  code).
- The author's dashboard list of publications, the DOIs page's version
  rows, the public comments and open review panels (code).
- Cast directly: each app's `PublishForm` ("The publication version is
  …" in the "Publish" window), and `PublicationVersionInfoResource`,
  whose `versionDisplay` field the REST API returns for the next
  available version (code).
- The "Version" block and "Version history" menu of the article page
  in OJS's new Eidos theme, which print the name bare from pkp-lib's
  `templates/components/metadata-blocks/version.blade` (added in
  7c9ea6c85a for `pkp/pkp-lib#13242`; code).
- The titles of the JATS plugin's peer-review sub-articles:
  `PeerReview::createTitle()` puts the round's `versionString` into "…
  (Round {$roundNumber}, {$versionString})" (code).
- Machine output, in the language of the request's address (on OJS
  only: the MARC formats are OJS's own):
  - Field 251 of a journal's `marcxml` and `oai_marc` OAI-PMH records
    (on screen). A harvester asking at the plain `…/oai` address, with
    no cookie, is redirected to the journal's primary language
    (`Locale::getLocale()` falls back to `getPreferredLocale()`, the
    primary locale unless the request's `Accept-Language` names another
    one the journal offers).
  - Field 780 `$i` of the same records, which names the version before
    on an article with a second major version, and the
    `related-article` text of the JATS plugin (code).
- Not touched: a version without a stage reads
  `publication.versionStage.unassignedVersion`, a text with words, which
  waits for its translation like the stage names. The JATS
  `article-version` element writes the JAV terms in English itself
  (`ArticleFront.php` maps each stage to "Author's Original", "Version of
  Record", … since jatsTemplate c4de3af for `pkp/pkp-lib#13464`).

A second pattern of the same shape is left as it is:
`submission.versionIdentity`, "{$datePublished} ({$version})", since
3.2. It wraps each entry of the public "Versions" list, and on `main`
the preprint's version label above the title as well. French (Canada)
and Arabic have a text for it. 25 of the 70 other languages do not (12
files lack the entry, 8 hold it empty, 5 languages have no
`submission.po`). In those, the public list reads
`##submission.versionIdentity##` on every version, before and after this
fix, and only the editor's screens show
`##publication.versionStage.display##`. Seen on screen in Japanese (an
empty entry) on `main` and 3.5; the other 24 by the code. In Japanese
the preprint's label, "バージョン 2" on 3.5 through another text, now
reads that key too: a text Japanese lacks, left to its translators.

## Proposed fix

Build the name in `__toString()` instead of translating a pattern, and
drop the key
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/french-version-name-raw-key/fix.diff)):

```diff
-        $versionStageLabel = $this->stage->label();
-
-        return __('publication.versionStage.display', [
-            'stage' => $versionStageLabel,
-            'majorNumbering' => $this->majorNumbering,
-            'minorNumbering' => $this->minorNumbering,
-        ]);
+        return "{$this->stage->label()} {$this->majorNumbering}.{$this->minorNumbering}";
```

This removes something `pkp/pkp-lib#10810` put in on purpose: a pattern
each language can change, to put the number before the stage name or to
use another separator. No language uses that today only because no
language has the key yet. The question for the team is whether a fixed
"stage major.minor" in every language is acceptable. If it is not, the
first alternative below keeps the pattern.

How this was settled:

- **Where the rule lives.** `__toString()` is the one place the name is
  built; every reader listed under Cause ends there.
- **How the code base does it.** Both routes have a precedent. The same
  feature joins a stage name in code: `PKPDashboardHandler` builds the
  stage filter's entries as
  `$versionStage->label() . ' (' . $versionStage->value . ')'`. And
  `ValidationServiceProvider` detects a missing text by comparing the
  result with `'##' . $key . '##'`, which is what the alternative needs.
- **Every instance.** `publication.versionStage.display` has one reader.
  No other key added with the feature is a pattern without words.
  `submission.versionIdentity`, the older pattern described under Cause,
  is the same mistake and is left out: it is on every released version,
  has its own history, and removing it would change a text 45 languages
  have translated.
- **What the change was for.** Naming versions by JAV stage and
  major.minor number, which the fix keeps (see above for the pattern).
- **What it touches.** Nothing is stored, and the API's `versionString`
  and `versionDisplay` keep their shape.
- **The guard.** A unit test of `__toString()` under a locale without
  the key, and an end-to-end check of a French page's "Versions" list.

The recommendation is the shorter of the two because the number is
language-neutral, the stage name is already translated on its own, and
a fallback would have to be remembered for every pattern of this kind.

Tried on `main`, on the three apps, in French (2026-10-01; the diff
applies unchanged to today's tips). With the diff applied the French
pages read "2026-09-30 (##publication.versionStage.authorOriginal##
2.0)" and "… 1.0)" on the preprint and
"(##publication.versionStage.versionOfRecord## 1.0)" on the article and
the book, and the editor's menu "… 1.0" and "… 1.1": the numbers are
back, and the stage name shows its own raw key until it is translated.
The English pages read the same with the fix in and out. On OJS, field
251 of the French MARC records then reads
"##publication.versionStage.versionOfRecord## 1.0", and the English
records and every other field are unchanged.

**Alternatives**

- Keep the key and fall back to the built string when the language has
  no text for it: `__toString()` compares the result with
  `'##publication.versionStage.display##'` and returns
  `"{$label} {$major}.{$minor}"` on a match. It keeps what
  `pkp/pkp-lib#10810` intended and gives the same pages as the
  recommendation today. It costs a comparison that breaks when a plugin
  replaces the missing-key text (`Locale::setMissingKeyHandler()`), and
  a "Missing locale key" log line per name in strict mode. Not tried.
- Leave it to the translators: the pattern is offered for translation
  with the rest of 3.6, and the maintained languages will copy it.
  Every language whose translators do not keeps the raw key in place of
  the whole name.
- Copy the pattern into each language's `submission.po` by hand: 65
  files, and the five languages without the file and every new language
  start without it.
- Fall back to English for this key or for the stage names: against
  PKP's rule for missing texts (`pkp/pkp-lib#784`).

**What goes with it**

- Each language's texts for the stage names,
  `publication.versionStage.authorOriginal`,
  `…publishedManuscriptUnderReview`, `…versionOfRecord` and
  `…unassignedVersion`, through Weblate once 3.6's texts open there.

Small: one pkp-lib method and one English locale entry, tried.

## Evidence

- Kept script:
  [`shared/playwright/checks/issues/french-version-name-raw-key/walk.js`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/french-version-name-raw-key/walk.js)
  (helpers in `lib.js` beside it): the Steps on the three apps in French
  and Arabic (and Japanese, for the Cause's last paragraph), English as
  the control, then the editor's steps; `MODE=oai` takes the harvester's
  steps on OJS alone. Run on an install loaded from the default
  dataset: `node bin/probe.js all shared/playwright/checks/issues/french-version-name-raw-key/walk.js`.
- Walked on 2026-12-09 on `main` and `stable-3_5_0`, PostgreSQL, from
  pkp/datasets 4442b7e2 (2026-12-08); the harvester's steps on `main`.
  On 3.5 the preprint read "2026-12-08 (2)", "2026-12-08 (1)" in French
  and Arabic, with "Version 2" ("إصدار 2") above the title; the article
  and the book, each with one published version there, show no
  "Versions" list. The OMP workflow page in Japanese was not read on
  3.5 (it did not load in time); 3.5's publications carry no
  `versionString`.
- Tips: `main` OJS a57f39a5c9, OMP fd3bb1bfe3, OPS 309f8eef78 (`lib/pkp`
  ec9b4fe8c2, `lib/ui-library` 33d2f897c2, OJS's jatsTemplate d6ff313).
  `stable-3_5_0` OJS de74352074, OMP 9728fe15e9, OPS d32fe2c0b1
  (`lib/pkp` ce61febf00). OJS `stable-3_4_0` 792fe5d38b and
  `stable-3_3_0` 8c435cf489, pkp-lib `stable-3_4_0` c0bff44f51 and
  `stable-3_3_0` 1b0700cb7f.
- Code reads: on `main`, `PublicationVersionInfo::__toString()`,
  `VersionStage::label()`, `Repository::getVersionString()`,
  `publication\DAO::fromRow()` and `maps\Schema` (`versionString`),
  `Locale::translate()`, `Locale::getLocale()` and
  `getPreferredLocale()`, `PKPPageRouter::_setLocale()`, the three apps'
  item templates, every `locale/*/submission.po` of pkp-lib for the key
  (English only), for the stage names (English only) and for
  `submission.versionIdentity` (an empty `msgstr` counts as missing), the
  callers listed under Cause, OJS's MARC formats, Dublin Core adapter
  and DOI plugins (only the MARC formats read the name), and
  jatsTemplate's `ArticleFront.php` and `PeerReview.php`. The 426 new
  keys are counted against 3.5's English `submission.po`. On 3.5 the
  templates print `getData('version')`, and neither `versionStage` nor
  `PublicationVersionInfo` exists in pkp-lib's classes or English
  locale; the same on `stable-3_4_0` and `stable-3_3_0`.
- Introduced: `git blame` on `__toString()` and `git log -S` of the key
  both give 958592a159, on `main` only; its PR is `pkp/pkp-lib#10810`
  by defstat.
- Upstream: pkp/pkp-lib, pkp/ojs, pkp/omp, pkp/ops and pkp/ui-library
  searched on 2026-12-09 by the key, `versionStage`,
  `PublicationVersionInfo`, `versionString`, "version stage
  translation", "versions list locale key" and "Version of Record"
  translation. Read: `pkp/pkp-lib#10669` and `pkp/pkp-lib#10810` (no
  mention of the pattern's translation).
- The "Create New Version" window and a press's chapter page: read on
  `main` in French on 2026-10-02 and 2026-10-01 with
  [`ops-french-date-posted-raw-key/walk.js`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/ops-french-date-posted-raw-key/walk.js)
  and
  [`omp-french-purchase-link-and-availability-title-wrong/walk.js`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/omp-french-purchase-link-and-availability-title-wrong/walk.js);
  each version read `##publication.versionStage.display##`.
- Fix trial: on `main`, the three apps, French and English, 2026-10-01,
  with the diff as it stands; MARC field 251 read at the French and
  English addresses with
  [`oai-french-records-raw-keys/walk.js`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/oai-french-records-raw-keys/walk.js).
  Not repeated: the method and the diff are unchanged.
- Not driven: 3.4 and 3.3 (code only); languages other than French
  (Canada), Arabic and Japanese; the author's dashboard, the "Publish"
  window, the next-version API field, the DOIs page, the comments and
  open review panels, the Eidos theme, MARC field 780 and the JATS
  output (code only). Field 780 needs an article with two published
  major versions, which the dataset lacks.
- Unverified: whether the Default Translation or Custom Locale plugins
  would replace the code; neither was installed.
