# OAI-PMH set and record lists answer a server error when a section has no abbreviation

- **Severity** high
- **Effort** small
- **Kind** regression
- **Crash** server
- **Affects**
  - main: OJS, OPS
  - 3.5: OJS, OPS
  - 3.4: OJS, OPS (code)
  - 3.3: none (code; no return type on the getter)
- **Introduced** `pkp/ojs#3741` and `pkp/ops#455` for `pkp/pkp-lib#7128` · [93375a8a49](https://github.com/pkp/ojs/commit/93375a8a496e1c9c21dc40986497bac0ae3cb94c), [1e5a37f762](https://github.com/pkp/ops/commit/1e5a37f7627e497ebda33af119d0d8ad7f914bac) · 2023-02-07 · Bozana Bokan (bozana)
- **Upstream** pkp/pkp-lib#13144 (open), this report's origin; no pull request names it
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13144`
- **Checked** 2026-12-09, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

When a journal or preprint server has a section without an
abbreviation, its OAI-PMH set list answers a server error with a blank
page. Once one article or preprint in that section is published, the
record lists fail too: harvesting the whole journal or server stops,
and so does the site-wide OAI address.

The section form requires an abbreviation, but a section gets none when
it comes in through the Native XML Plugin's issue import, or from an
older install's data, or when its abbreviation is "0". Giving the
section an abbreviation brings the lists back.

## Impact

- **Lost**: the journal's or server's OAI-PMH output. Every list that
  would include a record in that section fails, so harvesters and the
  indexes behind them stop receiving new and updated records. Before
  any item in the section is published, only the set list fails: a
  harvester reads it to choose a set, and a harvest of the whole
  journal does not need it. Nobody in the journal is told; the error
  shows only in the server log.
- **Who**: every harvester of a journal or server with such a section,
  and of the whole site's OAI address when any context has one. OMP is
  not affected: a press's OAI sets are named after each series' URL
  path, not an abbreviation.
- **Way round**: a manager who knows the cause opens the section under
  Settings › Sections and types an abbreviation. Nothing on screen
  points to the section that has none.

High: once a published item sits in such a section, the journal's
whole harvest fails, silently for the journal. It would
be medium if only the set list failed, and such sections are
uncommon.

## Steps to reproduce

Preconditions: PKP's default test dataset for `main`, OJS or OPS,
context `publicknowledge`. The OAI addresses are public, and each step
that opens one gives the same answer signed in or signed out.

A section abbreviated "0" (OJS, OPS):

1. Sign in as `rvaca` (password `rvacarvaca`).
2. Settings › Journal (OPS: Settings › Server) › "Sections" › "Create
   Section".
3. "Section title": "Brief Notes lr15x"; "Abbreviation": "0" (OPS also
   "Section URL Path": "lr15x-brief"); "Save".
4. Open `/index.php/publicknowledge/oai?verb=ListSets`, then
   `/index.php/index/oai?verb=ListSets` (the site's address).

A published item in that section (continuing from step 3):

5. Open submission 17, "Antimicrobial, heavy metal resistance and
   plasmid profile of coliforms" (OPS: preprint 19), and press
   "Unpublish" ("Unpost"), then confirm.
6. "Publication Settings" (OPS: "Preprint entry"): "Section" "Brief
   Notes lr15x", "Save".
7. "Schedule For Publication" (OPS: "Post"), then confirm.
8. Open `/index.php/publicknowledge/oai?verb=ListRecords&metadataPrefix=oai_dc`,
   the same with `verb=ListIdentifiers`, `GetRecord` for the item
   (`identifier=oai:<repository id>:article/17`, OPS
   `…:preprint/19`), `ListRecords` with `set=publicknowledge`, and
   `/index.php/index/oai?verb=ListRecords&metadataPrefix=oai_dc`.

A section imported without an abbreviation (OJS, on a fresh dataset):

- Precondition: a file `field-notes-issue.xml` holding one issue with
  one section that has a title and no abbreviation
  ([the file](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/oai-listsets-500-section-without-abbreviation/field-notes-issue.xml)):

```xml
<?xml version="1.0" encoding="utf-8"?>
<issues xmlns="http://pkp.sfu.ca" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <issue published="0" current="0" access_status="1">
    <issue_identification>
      <volume>9</volume>
      <number>1</number>
      <year>2026</year>
    </issue_identification>
    <sections>
      <section seq="3" editor_restricted="0" meta_indexed="1" meta_reviewed="1" abstracts_not_required="0" hide_title="0" hide_author="0" abstract_word_count="0">
        <title locale="en">Field Notes lr15x</title>
      </section>
    </sections>
    <articles/>
  </issue>
</issues>
```

1. Signed in as `rvaca`, Tools › "Native XML Plugin" › "Import": upload
   `field-notes-issue.xml`, "Import". The results tab reads "The import
   completed successfully. The following items were imported: Issue "3"
   - "Vol. 9 No. 1 (2026)"".
2. Settings › Journal › "Sections": "Field Notes lr15x" is listed, and
   its "Edit" window shows an empty "Abbreviation" box.
3. Open `/index.php/publicknowledge/oai?verb=ListSets`.

An install upgraded from an older version whose `section_settings` holds
no `abbrev` row for a section (the state the origin issue reports) was
not walked.

**Expected:** each address answers its OAI-PMH list or record: the
sets with the new section among them, and the records with the moved
item among them.

**Observed:** each address answers HTTP 500 with a blank page. The PHP
error log (PHP 8.3) holds:

```
PHP Fatal error:  Uncaught TypeError: APP\section\Section::getLocalizedAbbrev(): Return value must be of type string, null returned in classes/section/Section.php:31
```

The import shows no warning on screen; the PHP error log holds:

```
PHP Warning:  foreach() argument must be of type array|object, null given in plugins/importexport/native/filter/NativeXmlIssueFilter.php on line 594
```

As controls, before step 5 `ListRecords` still answers 200, and after
step 8 `ListRecords` for another section's set (`publicknowledge:PRE` on
OPS) still answers 200. After the section's "Abbreviation" is changed
to "BN" and saved, `ListSets` answers 200 again, listing
`publicknowledge:BN`.

## Cause

`APP\section\Section::getLocalizedAbbrev()` (`classes/section/Section.php`,
line 29, the same in OJS and OPS) declares a `string` return and returns
`getLocalizedData('abbrev')`, which can return null in two ways:

- A section with no `abbrev` at all: `getData('abbrev')` is null, and
  `DataObject::getLocalizedData()` returns it from its non-array branch
  (`if (!is_array($value)) return $value;`).
- An abbreviation stored only as "0" or empty strings:
  `PKP\core\traits\LocalizedData::getBestLocalizedData()` skips every
  value that is `empty()` and returns null.

PHP then throws the `TypeError`. The method's comment assumes "Because
abbrev is required, there must be at least one abbrev", but only the
section form requires one. The app's own `schemas/section.json` (OJS
and OPS) gives `abbrev` the validation `nullable` and requires only
`contextId` and `title`.

The type came with the conversion of sections to the
Repository/DAO/Map pattern (`pkp/pkp-lib#7128`). Before it, the getter
had no return type and the OAI code built the set name with
`urlencode()`, so a null gave the set `publicknowledge:` and no error.

Ways a section ends up with no usable abbreviation:

- The Native XML Plugin's issue import: `native.xsd` makes `<abbrev>`
  optional (`minOccurs="0"`), and `NativeXmlIssueFilter::parseSection()`
  adds the section through `Repo::section()->add()` without validation
  (walked).
- An abbreviation of "0" typed in the section form:
  `FormValidatorLocale` accepts it, since `FormValidator::isValid()`
  only checks `!== ''` (walked, OJS and OPS).
- Data from an older install with no `abbrev` rows in
  `section_settings`, as the origin issue reports. Which upgrade leaves
  that state is not known.

Every caller of the getter fails the same way. Walked means reproduced
in the browser; code means read in the source only.

- `OAIDAO::setSpec()`, called by `OAIDAO::getJournalSets()` (OPS
  `getServerSets()`): `ListSets` at the context's and the site's
  address (walked).
- `OAIDAO::setOAIData()` through `setSpec()`, for every record on a
  page: `ListRecords` and `ListIdentifiers` with no set or the
  context's set, and `GetRecord` for the item (walked).
- `OAIDAO::getSetJournalSectionId()` (OPS `getSetServerSectionId()`):
  for `set=<context>:<x>` it loops over the context's sections until one
  matches, so it fails when it reaches such a section first (code).
- OJS `ArticleTombstoneManager::insertIdentifierTombstone()`, through
  `OAIDAO::setSpec()`, and OPS
  `PreprintTombstoneManager::insertPreprintTombstone()`, which calls the
  getter itself: unpublishing an item in such a section (code).
- `PublicationNativeXmlFilter::createEntityNode()`: exporting an item in
  such a section with the Native XML Plugin (code).

## Proposed fix

Let the getter return an empty string when the section has no
abbreviation, in OJS and OPS
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/oai-listsets-500-section-without-abbreviation/fix.diff),
one diff for both apps):

```diff
-    /* Because abbrev is required, there must be at least one abbrev. */
+    /**
+     * Get the abbreviation in the best available locale.
+     *
+     * The section form requires one, but the schema does not: a section
+     * imported with the Native XML plugin or carried over from an older
+     * version may have none, and an abbreviation of "0" counts as empty.
+     */
     public function getLocalizedAbbrev(): string
     {
-        return $this->getLocalizedData('abbrev');
+        return $this->getLocalizedData('abbrev') ?? '';
     }
```

This covers every caller in the Cause and keeps the `string` type.
Such a section's set becomes `publicknowledge:`, as on 3.3. The code
base passes a missing localized value on the same way elsewhere
(`SubEditorsDAO` uses `getLocalizedData('subject') ?? ''`).

Tried on `main`, OJS and OPS. With the fix, every address in the Steps
answers 200: `ListSets` lists the new section as `publicknowledge:`, and
the record lists include the moved item. To check that the fix changes
nothing else, a fresh dataset with no new section was read with the fix
in and out: `ListSets`, and `ListRecords` for `set=publicknowledge:ART`
(OPS `publicknowledge:PRE`), gave the same answers.

**Alternatives:**

- Make the return type `?string` and handle null at each caller: three
  callers in OJS and four in OPS to change for the same result, and a
  plugin calling the getter would still meet a null.
- Guard only `OAIDAO::setSpec()`: the tombstone and export callers
  would still fail.
- Make `abbrev` required in `section.json`: existing sections without
  one would still fail until repaired, and the migration would have to
  invent abbreviations.

**What goes with it:**

- The set name is a trade-off for the team. Sections without a usable
  abbreviation all share the set `publicknowledge:`. A harvester asking
  for that set gets only the first such section's records, because
  `getSetJournalSectionId()` stops at the first match. An abbreviation
  made only of characters a set name cannot hold, such as "§", already
  gives `publicknowledge:` today. A set name of its own for each such
  section (its ID, say) would avoid this, but it changes the sets
  harvesters see.
- `NativeXmlIssueFilter::parseSection()` could warn when a section has
  no abbreviation, and `_sectionExist()` should not `foreach` over a
  null `getAbbrev(null)` (the warning above).
- The same assumption sits in the `string`-typed `getLocalizedTitle()`
  of `PKPSection`, `Category` and `NavigationMenuItemAssignment`.
  Titles are required in their schemas, so only a title of "0" would
  reach it. That is left out here and was not walked.
- No data repair is needed.
- A unit test in each app: a `Section` with no `abbrev`, and one with
  `abbrev` `['en' => '0']`, returns `''` from `getLocalizedAbbrev()`.

Small: one line in each app's `Section` class, on a pattern the code
base already uses, with a unit test. A set name of its own for such
sections would be a product decision and more work.

## Evidence

- Kept script:
  [walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/oai-listsets-500-section-without-abbreviation/walk.js)
  with its
  [lib.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/oai-listsets-500-section-without-abbreviation/lib.js)
  and
  [field-notes-issue.xml](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/oai-listsets-500-section-without-abbreviation/field-notes-issue.xml),
  on an install loaded from PKP's default test dataset (pkp/datasets
  4442b7e2, 2026-12-08), PostgreSQL, PHP 8.3, as `rvaca`; run with
  `node bin/probe.js all shared/playwright/checks/issues/oai-listsets-500-section-without-abbreviation/walk.js`.
  `MODE=records` in front takes steps 1 to 8, and `MODE=nb` the reads
  of the fresh dataset. The default mode takes steps 1 to 4 and, on
  OJS, the way round ("BN") and then the import on the same install.
  Each OAI address is opened in the browser and read again without a
  session.
- Tips walked: OJS `main` a57f39a5c9, OPS `main` 309f8eef78, pkp-lib
  `main` ec9b4fe8c2; OJS `stable-3_5_0` de74352074, OPS `stable-3_5_0`
  d32fe2c0b1, pkp-lib `stable-3_5_0` ce61febf00. 3.5 showed the same
  500s for steps 1 to 4 and the import. Steps 5 to 8 were walked on
  `main` only. 3.5's `OAIDAO::setOAIData()` calls `setSpec()` the same
  way (OJS line 221, OPS line 196).
- 3.4 (code): OJS `stable-3_4_0` 792fe5d38b and OPS 145015da42 carry the
  same typed getter (`classes/section/Section.php` line 29) and the same
  `OAIDAO::setSpec()`. pkp-lib c0bff44f51 has the same `FormValidator`
  check (`!== ''`) and the same `empty()` checks in `DataObject`'s
  localized lookup. The OJS import's `native.xsd` keeps
  `<abbrev>` optional.
- 3.3 (code): OJS `stable-3_3_0` 8c435cf489 and OPS 38428a2f62
  (`classes/journal/Section.inc.php`) define `getLocalizedAbbrev()`
  without a return type, and `OAIDAO.inc.php` builds the set with
  `urlencode()`.
- `pkp/pkp-lib#8253` (3.3, deleting a journal after a Native XML
  import, a null section in `ArticleTombstoneManager`) is a different
  fault.
- Not walked: unpublishing an item in such a section and the Native XML
  export of one (code reads only), an upgraded install with sections
  lacking `abbrev` rows, and MySQL (the origin issue reports the same
  error on MySQL 8.0 and PHP 8.2).
- Unverified: whether common harvesters call `ListSets` before a
  harvest. The record-list failure does not depend on it.
