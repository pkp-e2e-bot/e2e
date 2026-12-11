# A contributor corrected on a published item keeps its old "last modified" date, OAI datestamp and DC.Date.modified

- **Severity** medium
- **Effort** medium
- **Kind** regression
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: none (code; a published version's contributors cannot be edited)
  - 3.3: none (code; a published version's contributors cannot be edited)
- **Introduced** `pkp/pkp-lib#11225` (3.5, [315d04e935](https://github.com/pkp/pkp-lib/commit/315d04e93508960079f7057b4f90fdc183f3cc85), 2025-04-30) and `pkp/pkp-lib#11431` (`main`, [9b866bac4d](https://github.com/pkp/pkp-lib/commit/9b866bac4d9b0607a3a80ba240977e7990cf6f7a), 2025-11-09) for `pkp/pkp-lib#10263` · Hafsa-Naeem
- **Upstream** pkp/pkp-lib#13074 (open), this report's origin; pull requests pkp/pkp-lib#13104 (open, draft; it updates the submission's date but not the publication's, a partial fix) and pkp/omp#2420 (open, OMP chapters); pkp/pkp-lib#12958 (open), covering the OAI-PMH datestamp of this and other edits
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), rows `#13074` and `#12958` (its contributor case; its DOI case is [pkp-lib-12958-doi-edit-keeps-oai-datestamp](https://github.com/pkp/e2e/blob/main/docs/issues/pkp-lib-12958-doi-edit-keeps-oai-datestamp.md))
- **Checked** 2026-12-09, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

Update 2026-12-11: the contributor case of `pkp/pkp-lib#12958` joins this
report. The Steps, walked again on OJS `main` (8e9a4c06ac, pkp-lib
6d030f98dd), show the same: the save at 13:45:44 UTC left
`"lastModified"` at "2026-12-10 23:06:26" and the datestamp at
2026-12-10T23:06:36Z, and the control moved both to 13:45:53.

## Summary

An editor corrects a contributor's name on a published article, book
or preprint ("Contributors", "Edit", "Save"). The item page shows the
new name, but the dates that tell other services the item changed keep
their values from before the save:

- OJS: the publication's `lastModified` in the REST API, the OAI-PMH
  datestamp, and the article page's `DC.Date.modified` tag.
- OMP: `lastModified` and the book page's `DC.Date.modified`.
- OPS: `lastModified` (a preprint page has no Dublin Core tags).

A harvester or index that asks only for what changed since its last
visit misses the correction, and nothing tells the editor. A later save
of the same version's "Title & Abstract" moves the dates. On `main`,
saving references, data citations and funders leaves the dates the
same way (read in the code).

## Impact

- **Lost:** a correct public record downstream. A service that
  harvests a journal's OAI-PMH by date keeps the old contributor list,
  and article and book pages tell crawlers they have not changed since
  publication.
- **Who:** every journal, press and preprint server that corrects a
  contributor of a published version, which 3.5 allows without
  unpublishing.
- **Way round:** "Save" on the same version's "Title & Abstract", even
  with nothing changed, moves all three dates to the time of that save.
  It also brings an item corrected earlier up to date; until someone
  does it, that item's dates stay old.

Medium: a public record goes silently stale for date-based harvesters,
only for items corrected after publication, and a save on screen
brings it up to date. A press's and a preprint server's OAI-PMH
datestamp never moves on any edit; that is a
[separate report](https://github.com/pkp/e2e/blob/main/docs/issues/U19-A18-oai-datestamp-stays-after-edit-republish.md)
and is not counted here.

## Steps to reproduce

Preconditions: PKP's default test dataset for `main`, context
`publicknowledge`. Nothing is created. The steps use OJS; the other
apps take the same steps with these items, changing "Family Name" too:

| App | Item (publication) | Contributor | Item page | Publication's API address |
|---|---|---|---|---|
| OJS | submission 17 (18) | Vajiheh Karbasizaed | `/index.php/publicknowledge/article/view/17` | `/index.php/publicknowledge/api/v1/submissions/17/publications/18` |
| OMP | book 5, "Bomb Canada and Other Unkind Remarks in the American Media" (5) | Chantal Allan | `/index.php/publicknowledge/catalog/book/5` | `/index.php/publicknowledge/api/v1/submissions/5/publications/5` |
| OPS | preprint 6, "Developing efficacy beliefs in the classroom" (7) | Domatilia Sokoloff | `/index.php/publicknowledge/preprint/view/6` | `/index.php/publicknowledge/api/v1/submissions/6/publications/7` |

OMP and OPS skip step 1 (their datestamp is the separate report), and
OPS skips step 2.

1. Signed out, open
   `/index.php/publicknowledge/oai?verb=GetRecord&metadataPrefix=oai_dc&identifier=oai:ojs2.localhost:article/17`
   (`ojs2.localhost` is `[oai] repository_id` in the dataset's
   `config.inc.php`) and note `<datestamp>` and `<dc:creator>`.
2. Open the item page and in its source note
   `<meta name="DC.Date.modified" …>`.
3. Sign in as `dbarnes`, open the publication's API address in the same
   browser and note `"lastModified"`.
4. Open the workflow by its address,
   `/index.php/publicknowledge/dashboard/editorial?workflowSubmissionId=17`
   (submission 17, "Antimicrobial, heavy metal resistance and plasmid
   profile of coliforms isolated from nosocomial infections in a
   hospital in Isfahan, Iran"), then "Contributors" under the
   publication. The page says "Warning: This version has been
   published. Editing it may impact the published content."
5. "Edit" on "Vajiheh Karbasizaed", change "Family Name" to
   "Karbasizadeh", "Save".
6. Repeat steps 3, 2 and 1.

**Expected:** `"lastModified"` and `<datestamp>` give the time of the
save in step 5, and `DC.Date.modified` its day.

**Observed:** the new name shows in `<dc:creator>`, on the article page
and in the API's `authors`, and every date stays as it was before the
save, made at 2026-12-09 19:31:59 UTC:

```
"lastModified": "2026-12-08 17:47:32"          (step 3 and step 6)
<datestamp>2026-12-08T17:47:39Z</datestamp>     (step 1 and step 6)
<meta name="DC.Date.modified" scheme="ISO8601" content="2026-12-08"/>
```

OMP's and OPS's `"lastModified"` stay at "2026-12-08 18:21:23" and
"2026-12-08 18:22:13", and OMP's `DC.Date.modified` at "2026-12-08".
`DC.Date.modified` gives the day only, so on a dataset built the same
day only the other two dates show the fault.

Control: "Title & Abstract", "Save" on the same version, with nothing
changed, moves `"lastModified"` to "2026-12-09 19:32:07" and OJS's
`<datestamp>` to "2026-12-09T19:32:07Z" at once.

## Cause

A contributor's save writes only the `authors` row.
`PKP\author\Repository::add()`, `edit()`, `delete()` and
`setAuthorsOrder()` (`lib/pkp/classes/author/Repository.php`) write
through the author DAO and never set the publication's
`last_modified`, and the contributor handlers of
`PKPSubmissionController` save nothing else. A publication's own save,
`PKP\publication\Repository::edit()`, does set it, by calling
`stampModified()` on the publication before the update.

The contributor save has worked this way since commit e12acef014
("pkp/pkp-lib#6850 Add contributors API and replace grid with
ListPanel", pull request `pkp/pkp-lib#7376`, 2021). The API then
refused a published version (`api.publication.403.cantEditPublished`),
so a correction meant unpublishing and publishing again, and publishing
set the date. The Introduced commits removed that refusal from the
contributor handlers and the author validator, so an editor now
corrects a published version's contributors in place, and the
publication's date is never updated.

What reads the date: OJS's OAI-PMH datestamp,
`GREATEST(a.last_modified, i.last_modified, p.last_modified)`
(`classes/oai/ojs/OAIDAO.php`); the Dublin Core Meta plugin's
`DC.Date.modified` (OJS `DublinCoreMetaPlugin.php` line 121, OMP lines
115 and 259); the DataCite export's "Updated" date
(`DataciteXmlFilter`, code); and the REST API.

Reach:

- Citations on `main`: `PKP\citation\Repository::add()`, `edit()`,
  `delete()`, `deleteByPublicationId()`, `importCitations()` and
  `importAdditionalCitations()` set no date (code). On 3.5 the
  references are a publication field saved through
  `Repo::publication()->edit()`, which sets it.
- Data citations and funders on `main`: Eloquent models (`DataCitation`,
  `Funder`) created, updated and deleted in `PKPDataCitationController`
  and `PKPFunderController`, and reordered there with one query per
  row; nothing updates the publication or, for a funder, the submission
  (code).
- Galleys (`PKP\galley\Repository`), OMP's publication formats and OMP
  chapters (`ChapterDAO`, the subject of `pkp/omp#2420`) save without
  updating it either (code); they are outside `pkp/pkp-lib#13074`.

## Proposed fix

Recommended, tried on `main` for contributors: after each write of a
child record, update the parent's `last_modified` column alone, with a
one-column `UPDATE` rather than a full save of the parent
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/contributor-edit-keeps-last-modified/fix.diff)):

```diff
 // PKP\publication\DAO (PKP\submission\DAO gets the same, for funders)
+    public function stampModified(int $publicationId): void
+    {
+        DB::table($this->table)
+            ->where($this->primaryKeyColumn, $publicationId)
+            ->update(['last_modified' => Core::getCurrentDate()]);
+    }
 // PKP\publication\Repository (PKP\submission\Repository the same)
+    public function stampModified(int $publicationId): void
+    {
+        $this->dao->stampModified($publicationId);
+    }
 // PKP\author\Repository::edit(); add(), delete() and once after setAuthorsOrder()'s loop alike
         $this->dao->update($newAuthor);
         Repo::author()->get($newAuthor->getId());
+        Repo::publication()->stampModified($newAuthor->getData('publicationId'));
```

The repository and DAO methods are new. `PKPPublication::stampModified()`
and `PKPSubmission::stampModified()` are methods of the data objects,
which set the date on an object before a full save; no repository or
DAO in pkp-lib or the three apps has a method of that name, so nothing
clashes, though the team may prefer a name that keeps the two apart.
The same call follows:

- `Citation\Repository::add()`, `edit()`, `delete()` and
  `deleteByPublicationId()`; `importAdditionalCitations()` once when it
  added any. `importCitations()` today deletes through
  `$this->deleteByPublicationId()`; fix.diff makes it delete through the
  DAO and update the date once, after the import. Its main callers,
  `publication\DAO::insert()` and `update()`, run inside
  `Repo::publication()->add()` and `edit()`, which already set the date,
  so the import's own update matters for `tools/parseCitations.php` and
  the Native XML import.
- `DataCitation`'s `saved` and `deleted` model events and
  `PKPDataCitationController::saveOrder()`.
- For funders, `Repo::submission()->stampModified()` in `Funder`'s
  existing `saved` and `deleted` listeners and
  `PKPFunderController::saveOrder()`.

Tried on OJS, OMP and OPS: with the fix, step 6 shows `"lastModified"`
at the second of the save, OJS's `<datestamp>` the same, and
`DC.Date.modified` "2026-12-09" (OJS, OMP). A second walk showed the
update reaches only the edited publication: a contributor saved on OJS
submission 1's unpublished version 1.1 moved that version's date and
left the published version 1's date, its `DC.Date.modified` and the
`article/1` datestamp unchanged; on OMP, saving book 14's contributor
left book 5's date, and on OPS, saving preprint 3's second version left
its first version's date. The citation, data citation, funder and
ORCID lines were not walked.

`pkp/pkp-lib#13104`, cut to its contributor part and rebased on `main`
([pr-13104.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/contributor-edit-keeps-last-modified/pr-13104.diff)),
was tried first and does not show the Expected. It updates only the
submission's date, so `"lastModified"` and `DC.Date.modified` stay old
(OJS's datestamp does move, through the submission's date). It also
moved the `article/1` datestamp when the contributor was saved on the
unpublished version 1.1, which changes nothing public.

**Other writes the update reaches or misses.** The date should move
when what the item publishes can change. A write that changes nothing
public does not need it, but moving the date then costs only one
re-fetch of an unchanged record, which a "Save" with nothing changed
already causes today (the control). So:

- ORCID verification, `VerifyIdentityWithOrcid::saveIdentityData()`,
  writes through `Repo::author()->dao->update()` and so skips the
  repository. A verified iD changes the contributor's ORCID mark on the
  item page, so fix.diff adds the update there (not tried). The ORCID
  jobs that also write through the DAO (`SendAuthorMail`,
  `DepositOrcidSubmission`, `SendUpdateScopeMail`) store only e-mail
  tokens and the ORCID work's put-code, which no page shows, and are
  left alone.
- Writes of internal author fields through `Repo::author()->edit()` now
  move the date: the `orcidVerificationRequested` flag
  (`OrcidController` line 104, `PKPSubmissionController` line 1820).
  The ORCID iD removal in `OrcidController::deleteForAuthor()` changes
  the page and should move it.
- The citation lookup jobs (`ExtractPidsJob`, `CrossrefJob`,
  `OpenAlexJob`, `OrcidJob`, `OrcidAuthorJob`, `CitationJob`,
  `IsProcessedJob`) and `reprocessCitation()`, which sets "queued", save
  through `Repo::citation()->edit()`, so each moves the publication's
  date from the queue, several times after one save of the references.
  The item page prints the raw reference (`Citation::getRawCitationWithLinks()`),
  so these writes do not change it; whether an export reads the
  structured data they store was not checked. If the team rules that
  they must not move the date, these eight call sites write through the
  citation DAO instead.
- `Publication\Repository::version()` copies each author with
  `Repo::author()->add()`, so the new version's date is updated once
  per author, moments after its creation; `publication\DAO::deleteAuthors()`,
  when a publication is deleted, updates a row about to go. Both are
  harmless extra queries.

**Alternatives**

- `Repo::publication()->edit($publication, [])` after each save, as the
  old contributor grid did: it sets the date, but saves the whole
  publication, fires the `Publication::edit` hook and logs "metadata
  updated" for every contributor save.
- A trait with one listener on the models' events, as the issue
  suggests: authors and citations are not Eloquent models, so it covers
  only data citations and funders.

**What goes with it**

- OMP's and OPS's datestamps move only once their OAI query reads the
  publication's date, which
  [U19-A18](https://github.com/pkp/e2e/blob/main/docs/issues/U19-A18-oai-datestamp-stays-after-edit-republish.md)
  proposes; the two fixes are independent.
- No data repair: the time of a past correction is not stored.
- Backport: the author and publication parts apply as written to
  `stable-3_5_0` (checked with `git apply --check`); 3.5 has no data
  citations or funders, and saves its references through the
  publication.
- Guard: a unit test on `Author\Repository::edit()` that the parent
  publication's `lastModified` moves, and an e2e check that a
  contributor saved on a published article moves its OAI datestamp.

Medium: the update goes in about a dozen places across pkp-lib (a new
method pair on two repositories and DAOs, the author and citation
repositories, two models, two controllers, the ORCID action), with a
unit test, and the team's ruling on the internal writes above.

## Evidence

- Kept script:
  [walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/contributor-edit-keeps-last-modified/walk.js)
  with its
  [lib.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/contributor-edit-keeps-last-modified/lib.js),
  run with
  `node bin/probe.js all shared/playwright/checks/issues/contributor-edit-keeps-last-modified/walk.js`
  (`MODE=nb` in front for the second walk alone), on installs loaded
  from PKP's default test dataset (pkp/datasets 0ffd2c0c, dumps built
  2026-12-08), PostgreSQL, PHP 8.3, as `dbarnes`. No request answered
  500 and no page script failed.
- Tips walked: OJS `main` a3b42f6959 (pkp-lib 2aa65595d9), OMP `main`
  7f411086e and OPS `main` 309f8eef78 (pkp-lib ec9b4fe8c2), ui-library
  33d2f897; OJS `stable-3_5_0` de74352074, OMP f9910f58e, OPS
  d32fe2c0b1, pkp-lib `stable-3_5_0` ce61febf00. 3.5 showed the same on
  the three apps (OJS: save at 19:35:54 UTC, `"lastModified"`
  "2026-12-08 18:54:10" and datestamp "2026-12-08T18:54:13Z" before and
  after; the control moved both).
- Fix trial on `main` (OJS, OMP, OPS): the walk and the second walk with
  fix.diff in, and the second walk again without it (no date moved). The
  ORCID hunk was added to fix.diff after the trial. pr-13104.diff is the
  pull request's head cd118edc9a with its tests and its citation part
  left out (the file it patches, `CitationDAO.php`, is gone on `main`).
- Introduced: `git blame` on `Author\Repository::edit()` gives
  a45bfe5489 (2021-08-30, the repository's creation), which never set
  the date. The pull request numbers come from github.com's
  branch_commits pages for 315d04e935 and 9b866bac4d.
- 3.4 (code): pkp-lib `stable-3_4_0` c0bff44f51,
  `api/v1/submissions/PKPSubmissionHandler.php` `editContributor()`
  refuses a published publication (`api.publication.403.cantEditPublished`,
  line 1546); `classes/author/Repository.php` sets no date, so an
  unpublished version's `lastModified` lags there until it is
  published. OJS `stable-3_4_0` 792fe5d38b `OAIDAO` has the same
  `GREATEST`.
- 3.3 (code): pkp-lib `stable-3_3_0` 1b0700cb7f,
  `controllers/grid/users/author/AuthorGridHandler.inc.php`
  `canAdminister()` returns false for a published publication (line
  247), so its contributors cannot be changed in place.
- Not walked: adding, deleting and reordering contributors, citations,
  data citations, funders and ORCID verification (code reads above),
  the DataCite export's "Updated" date, and MySQL.
