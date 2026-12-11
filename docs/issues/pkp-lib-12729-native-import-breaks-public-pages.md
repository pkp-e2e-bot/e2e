# A Native XML import without the publication's internal ID takes down the journal's home page and listings

- **Severity** high
- **Effort** medium
- **Kind** regression
- **Crash** both
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: OJS, OMP, OPS (code; the import tab reads "The import completed successfully.")
  - 3.3: none (code; saving the publication chose the current one)
- **Introduced** `pkp/pkp-lib#7064` for `pkp/pkp-lib#5328` · [1f48f6e414](https://github.com/pkp/pkp-lib/commit/1f48f6e4148b410d9e5b731e17e54a751f5ca3b4) · 2021-06-03 · Nate Wright (NateWr)
- **Upstream** pkp/pkp-lib#12729 (open), this report's origin; no pull request names it
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#12729`
- **Checked** 2026-12-11, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

A manager imports a Native XML file whose `<publication>` has no
`<id type="internal">` element, which the schema allows. The import
saves the submission and its publication but never makes that
publication the current one. The "Import Results" tab opens empty,
because its request fails on the server.

From then on, every public page that lists the imported item fails on
the server: in OJS the page of the issue it is in, and the journal's
home page when that is the current issue; in OMP the "Catalog"; in OPS
"Archives". Nothing on screen says why.

In the back office the issue's "Table of Contents" fails (OJS), the
submission's Dashboard row shows only its number and opens nothing,
and the Native XML Plugin's export list stays empty, so the manager
cannot remove the item on screen.

## Impact

- **Lost.** No content is lost, but those pages stay down for every
  reader until someone edits the database.
- **Who.** Managers importing files they did not export from OJS, OMP
  or OPS, such as a migration from another platform: exported files
  carry the element, and the origin issue's migration file did not.
- **Way round.** Before importing, give each `<publication>` an
  `<id type="internal" advice="ignore">` equal to the
  `current_publication_id` attribute of its `<article>` (`<monograph>`,
  `<preprint>`). After importing there is none on screen: the imported
  submission's "View" opens nothing, so its workflow offers neither
  "Unpublish" nor "Delete"; the Dashboard's bulk delete covers only
  incomplete submissions; and the issue's "Table of Contents" fails.

High: reading what is published is a core task, and after an ordinary
but not default kind of import, a migration, the journal's home and
issue pages fail for every reader with no way round on screen.

## Steps to reproduce

Preconditions:
- PKP's default test dataset for `main`, OJS, OMP or OPS, freshly
  loaded; context `publicknowledge`. `rvaca` is the Journal Manager
  (Press Manager, Preprint Server Manager).
- Step 4's edit stands in for a file made by another tool that leaves
  out the optional `<id type="internal">` of `<publication>`.

1. Sign in as `rvaca`.
2. Open Tools › "Import/Export" › "Native XML Plugin"
   (`/index.php/publicknowledge/en/management/importexport/plugin/NativeImportExportPlugin`).
3. Export one published item and press "Download Exported File":
   - OJS: "Export Articles", tick submission 17 "Antimicrobial, heavy
     metal resistance and plasmid profile of coliforms isolated from
     nosocomial infections in a hospital in Isfahan, Iran" (in "Vol. 1
     No. 2 (2014)", the current issue), press "Export Articles".
   - OMP: "Export", tick submission 5 "Bomb Canada and Other Unkind
     Remarks in the American Media", press "Export Submissions".
   - OPS: "Export Preprints", tick submission 2 "The Facets Of Job
     Satisfaction: A Nine-Nation Comparative Study Of Construct
     Equivalence", press "Export Preprints".
4. In a text editor, delete the line
   `<id type="internal" advice="ignore">18</id>` (OMP `5`, OPS `2`)
   that directly follows the `<publication …>` opening tag. Leave the
   submission's own `<id type="internal">` above it. Save.
5. Open the "Import" tab, upload the edited file and press "Import".
6. Open the public pages:
   - OJS: the journal's home page (`/index.php/publicknowledge/en`),
     then "Archives" › "Vol. 1 No. 2 (2014)". Then, signed in, Issues ›
     "Back Issues" › "Vol. 1 No. 2 (2014)" › "Table of Contents".
   - OMP: "Catalog" (`/index.php/publicknowledge/en/catalog`).
   - OPS: "Archives" (`/index.php/publicknowledge/en/preprints`).
7. Open the Native XML Plugin's export tab again ("Export Articles",
   "Export", "Export Preprints").

**Expected:** after step 5, "The import completed successfully. The
following items were imported:" with the imported submission and its
title. Its publication is its current one, as for a file that keeps the
element. In step 6 the pages list it beside the original, and in step 7
the export tab lists every submission.

**Observed:** after step 5 the "Import Results" tab opens with no text.
The request behind it answered 500:

```
GET /index.php/publicknowledge/en/management/importexport/plugin/NativeImportExportPlugin/import?temporaryFileId=… → 500
```

```
PHP Fatal error:  Uncaught Error: Call to a member function getLocalizedTitle() on null in …/lib/pkp/classes/submission/PKPSubmission.php:289
```

The imported submission is saved (OJS submission 21, OMP 19, OPS 20),
with one publication and an empty `current_publication_id`. In step 6
every page answers 500 with an empty page. The server log on PHP 8.3:

```
GET /index.php/publicknowledge/en - Uncaught Error: Call to a member function getData() on null in …/pages/issue/IssueHandler.php:397
GET /index.php/publicknowledge/en/issue/view/1 - Uncaught Error: Call to a member function getData() on null in …/pages/issue/IssueHandler.php:397
GET /index.php/publicknowledge/$$$call$$$/grid/toc/toc-grid/fetch-grid?issueId=1 - Uncaught Error: Call to a member function getData() on null in …/classes/submission/Repository.php:41
```

OMP's catalog and OPS's archive fail in the summary template
(`monograph_summary.tpl`, `preprint_summary.tpl`):
`Call to a member function getLocalizedData() on null`. OPS's home page
fails the same way on PostgreSQL: it lists the ten latest preprints by
the current publication's date, and PostgreSQL sorts the imported
submission's empty date first; MySQL and MariaDB sort it last, so there
the home page can still load. In step 7 the
export tab shows only "Select All" and the export button, with no
list, and the browser console shows:

```
TypeError: Cannot read properties of undefined (reading 'fullTitle')
```

Control: the same file imported with the line kept reads "The import
completed successfully." and the imported submission's current
publication is set.

## Cause

`PKP\plugins\importexport\native\filter\NativeXmlSubmissionFilter::handleElement()`
(lib/pkp `plugins/importexport/native/filter/NativeXmlSubmissionFilter.php`)
inserts the submission with the DAO (line 93) and keeps the file's
`current_publication_id` attribute on the object only, unsaved (line
96). That value is the exporting install's publication ID; the
publication filter is meant to find the publication that carried it and
save the new publication's ID in its place.

`NativeXmlPKPPublicationFilter::handleElement()` (same folder) inserts
each publication with `Repo::publication()->dao->insert()` (line 104).
Only `parseIdentifier()`, on an `<id type="internal">` whose value
equals that attribute, sets and saves the submission's
`currentPublicationId` (lines 258–265). Both the attribute and the
element are optional in `pkp-native.xsd` (`current_publication_id`
`use="optional"`, `<id>` `minOccurs="0"`). Without both, or when
their values do not match, nothing sets the current publication, and
line 106 re-reads the submission from the database with an empty
`current_publication_id`.

The repository's own `PKP\publication\Repository::add()` ends with
`Repo::submission()->updateCurrentPublication()`, which picks the last
published publication, or else the last one. The import's DAO insert
skips it.

It came with 1f48f6e414 (`pkp/pkp-lib#7064`, the move to
repositories), which replaced `Services::get('publication')->add()` with
the DAO insert. The service's `add()` called
`PKPSubmissionService::updateStatus()`, which chose the current
publication from the submission's own publications, as 3.3 still does.
The same change added the save in `parseIdentifier()`, so a file
whose `<publication>` carries an `<id type="internal">` equal to the
attribute kept working, and any other file lost its current
publication.

Reach:

- Every app's article, monograph and preprint import goes through these
  two shared filters, including OJS's issue import and the command-line
  import (`tools/importExport.php`) (read in the code).
- The import's own result: `process()` records "The submission's current
  publication is missing" with `addError()`, which does not set the
  deployment's `processFailed`. `isProcessFailed()` stays false, so
  lib/pkp `templates/plugins/importexport/resultsImport.tpl` takes the
  success branch and lists each submission through
  `PKPSubmission::getUIDisplayString()`, which fails before the error
  lines are reached (walked). Without that failure the tab would read
  "The import completed successfully.", as on 3.4.
- Public pages that read each listed item's current publication: OJS
  `IssueHandler::setupIssueTemplate()` (home page with the current
  issue, issue page), OMP's catalog and OPS's home page and archive
  (walked). The OJS issue's "Table of Contents" grid, OJS's
  `APP\submission\Repository::getInSections()` (walked). The export lists of the Native
  XML Plugin (walked); OJS's PubMed export reads `getInSections()` too
  (read in the code).
- A neighbouring fault leaves the same kind of submission from another
  input: an article whose `section_ref` names no section creates no
  publication at all (`pkp/e2e#269`). Its proposed fix, an exception when
  the submission has no current publication, would turn this file into a
  refused import rather than a working one.

## Proposed fix

A proposal, tried on `main` as
[fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/native-import-publication-not-current/fix.diff)
on all three apps: the Steps then show Expected. Files that keep
their `<id type="internal">` import the same with the fix in and out,
including two-version items (OJS submission 1, OPS submission 3), whose
imported submissions keep the original's current version.

Recommended: in `NativeXmlSubmissionFilter::handleElement()`, after the
children are parsed, let the repository choose the current publication
when the file did not name one:

```php
$submission = Repo::submission()->get($submission->getId());

// The file names its current publication only through the optional
// current_publication_id attribute and <id type="internal"> element.
// Without a match, choose it from the imported publications as the
// workflow does.
if (!$submission->getCurrentPublication() && $submission->getData('publications')->count()) {
    Repo::submission()->updateCurrentPublication($submission);
    $submission = Repo::submission()->get($submission->getId());
}
```

Why here: the submission filter owns the submission, and every app's
import passes through it.

**Alternatives:**

- Saving each publication with `Repo::publication()->add()`: this
  restores the 3.3 behaviour, but `add()` also moves cover images and
  calls the `Publication::add` hook during an import that handles both
  itself.
- Matching on the publication's `id` attribute as well as the internal
  ID: `id` is required on `main` but absent from 3.5's schema, and the
  match still compares against the optional `current_publication_id`.
- Refusing the file when no publication matches (the neighbouring
  report's fix alone): the file is valid and its publication is
  complete, so the manager loses an import that can succeed.

**What goes with it:**

- Stored data: an upgrade step selects the submissions whose
  `current_publication_id` is null but which have at least one row in
  `publications`, and calls `updateCurrentPublication()` for each; that
  brings their public pages back. It was not tried. No final release
  stored a foreign ID there: from 1f48f6e414 the raw attribute value
  was saved on insert until c4ce5cc1b3 (`pkp/pkp-lib#8951`), and the
  first tags holding them are `3_4_0rc1` and `3_4_0-0`, so only
  installs that ran a 3.4.0 release candidate could hold one.
- Backport: 3.5 has no `updateCurrentPublication()`; there
  `Repo::submission()->updateStatus()` chooses the current publication.
  Called without a status it also recalculates the submission's status
  from its publications and overwrites the file's `status` unless it is
  declined, so the backport should pass the file's status through:
  `updateStatus($submission, $submission->getData('status'))`. 3.4 needs
  the same. Not tried on either.
- Guard: a pkp-lib test importing a submission whose `<publication>`
  has no `<id type="internal">`, which must leave its current
  publication set, and the e2e import scenario.

Medium: the fix is a few lines in one shared filter, but installs that
already met it need an upgrade step to repair the submissions left
without a current publication.

## Evidence

- Kept script:
  [walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/native-import-publication-not-current/walk.js)
  with
  [lib.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/native-import-publication-not-current/lib.js),
  on installs loaded from PKP's default test dataset (pkp/datasets
  3369007d, 2026-12-10), PostgreSQL, PHP 8.3, as `rvaca`; run with
  `PROBE_FEATURE=<feature> PROBE_AGENT=<agent> node bin/probe.js all shared/playwright/checks/issues/native-import-publication-not-current/walk.js`.
  It also reads the imported submission's rows in `submissions` and
  `publications` after step 5, and OPS's home page beside "Archives".
- Way round, OJS on `main`:
  [recover.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/native-import-publication-not-current/recover.js)
  takes Steps 1 to 5, finds the imported submission through the
  Dashboard's "Search submissions" (row "21 Published 0 View", no title
  or author), presses "View", and reads the window for "Unpublish" or
  "Delete". No window opened; the console shows
  `TypeError: Cannot read properties of undefined (reading 'authorsStringShort')`.
  The home and issue pages still answered 500 afterwards. The
  workflow's "Delete" (`workflowConfigEditorialOJS.js`) is offered only
  for a declined submission to an assigned manager, and the Dashboard's
  bulk delete only for incomplete ones (`useDashboardBulkDelete.js`
  `canBeDeleted()`), so neither reaches a published one. The imported
  submission is not in the "Published" view either: that view lists
  the "done" stage, and the import set stage 5 (production).
- The fix, tried 2026-12-11 on the `main` tips below:
  `node bin/try-fix.js apply shared/playwright/checks/issues/native-import-publication-not-current/fix.diff ojs omp ops`,
  walk.js, then
  [neighbour.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/native-import-publication-not-current/neighbour.js)
  with the fix in, the revert, and neighbour.js again with the fix out.
  neighbour.js exports and re-imports an unedited file (OJS submission
  1, OMP 5, OPS 3) and compares which version is current in the imported
  submission and in the original.
- Walked 2026-12-11:
  - main: OJS 8e9a4c06ac, OMP 6a5931fa9, OPS 6971e67294 (lib/pkp
    6d030f98dd, ui-library 964319d1).
  - stable-3_5_0: OJS de74352074, OMP f9910f58e, OPS d32fe2c0b1 (lib/pkp
    ce61febf00, ui-library da8eeb50). The walk showed the same as on
    `main`, page for page. 3.5's `<publication>` has no `id` attribute;
    the edit is the same.
  - The PHP log lines are from the `main` walks. MySQL and MariaDB
    not checked. One step depends on the database: OPS's home page
    sorts by the current publication's date (`Collector` joins
    `publications` on `current_publication_id`), and only PostgreSQL
    puts the empty date first. OPS's "Archives" (18 published preprints
    in the dataset, 25 a page) and OMP's catalog list the imported item
    on their first page whatever the order.
- 3.4, by code: pkp-lib `stable-3_4_0` at c0bff44f51, OJS 792fe5d38b,
  OMP a8de4e90f, OPS 145015da42. The DAO inserts and the
  `parseIdentifier()` match are the same as on `main`.
  `getUIDisplayString()` calls the deprecated `getLocalizedTitle()`,
  which returns '' without a current publication, so the import tab
  does not fail. OJS's `getInSections()` (line 48) and
  `IssueHandler` (line 379), OMP's `monograph_summary.tpl` and OPS's
  `preprint_summary.tpl` call the current publication's methods.
- 3.3, by code: pkp-lib `stable-3_3_0` at 1b0700cb7f, OJS 8c435cf489.
  `NativeXmlPKPPublicationFilter::handleElement()` saves through
  `Services::get('publication')->add()`, whose `updateStatus()` sets the
  current publication from the submission's publications (the status is
  set before the save). The raw attribute value is stored on the
  submission first; that is the separate fault of
  `pkp/pkp-lib#13746` (closed as not planned), which needs an import
  that stops before its publication.
- Introduced: `git blame` on the save in `parseIdentifier()` and on the
  DAO insert stops at 1f48f6e414 (PR `pkp/pkp-lib#7064`, merged
  2021-06-10). The match itself is older (8a40243cf2, 2020-02-26), but
  until 1f48f6e414 the service's `updateStatus()` set the current
  publication anyway.
- Upstream search 2026-12-11 in pkp/pkp-lib, pkp/ojs, pkp/omp, pkp/ops
  (native import current publication, `currentPublicationId`,
  `currentPublicationNullOrMissing`, `NativeXmlPKPPublicationFilter`,
  `getInSections`, internal id publication). Read: `pkp/pkp-lib#13746`,
  `#13750`, `#13726` (3.3's foreign `current_publication_id`, other
  causes) and `#8951` (an import failing on foreign keys, fixed in
  2023). None is this fault.
- Unverified: the repair step; the 3.5 and 3.4 backport; the way round
  on OMP and OPS (read in the code only: the same workflow and
  Dashboard code); the import of an issue (OJS) holding such an
  article, which goes through the same filter.
