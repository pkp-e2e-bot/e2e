# A deleted galley's or publication format's DOI stays taken, so its replacement is refused that DOI

- **Severity** medium
- **Effort** medium
- **Kind** regression
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: OJS, OMP, OPS (code)
  - 3.3: none (code; a DOI was a setting of its object and was deleted with it)
- **Introduced** `pkp/pkp-lib#7014` · [75f5c71339](https://github.com/pkp/pkp-lib/commit/75f5c713391f663bef74c309242ff38d40e10c74) · 2021-06-08 (merged 2022-02-15) · Erik Hanson (ewhanson)
- **Upstream** pkp/pkp-lib#13592 (open), this report's origin; no pull request names it. pkp/pkp-lib#13546 (closed as a duplicate of pkp/pkp-lib#13592), the same fault for an OMP chapter
- **Tracked in** [`docs/tracking/pkp-lib-triage.md`](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), the row of `pkp/pkp-lib#13592`
- **Checked** 2026-12-09, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

An editor types a DOI for a galley on the DOIs page, deletes that
galley, adds a corrected one and types the same DOI for it. The DOI is
refused with "Some DOI(s) could not be updated" and the box empties,
although no item has that DOI any more. On a press the same happens
with a publication format.

The deleted galley's DOI stays behind, attached to nothing, and the
check for duplicate DOIs still counts it. No screen shows or removes it,
so that DOI can never again be given to any item on the install. The
only way round is to empty the galley's DOI box on the DOIs page before
deleting the galley; afterwards, only a different DOI is accepted.

Deleting a submission, an OMP chapter or book file, or an OJS issue
leaves its DOI behind the same way. The editor only meets the refusal
when typing a DOI by hand. That is the only way to give DOIs when "DOI
Format" is "None" (DOI settings), and any editor can also type over a
generated DOI on the DOIs page.

## Impact

- **Lost.** The chosen DOI, on that install. Nothing is deposited or
  published wrongly. The refusal does not say that the DOI's holder no
  longer exists, and leftover DOIs have been piling up unseen since 3.4.
  A DOI that was already deposited also stays taken, today and with the
  fix below. The registration agency holds that DOI anyway, so nothing
  new is lost.
- **Who.** An editor or manager who types DOIs by hand and deletes an
  item that already had one: a galley or format replaced by a corrected
  file, a chapter or book file added to the wrong book, a duplicate
  submission, an issue. How many journals set "DOI Format" to "None" is
  not known.
- **Way round.** Empty the DOI box before deleting. This is only open to
  someone who knows about the fault.

Medium: the editor is refused for good, but a different DOI saves. It
would be high where the lost DOI is already printed in a file. The DOI
a PDF normally prints is the article's or book's own, and deleting a
galley or format leaves that DOI alone, and galley and format DOIs are
off by default.

## Steps to reproduce

Preconditions: PKP's default test dataset, OJS `main` (OMP and OPS: the
same steps with the words in brackets). Nothing beyond it.

1. Sign in as `dbarnes`.
2. Settings › Distribution › "DOIs" › "Setup": type `10.1234` into "DOI
   Prefix", tick "Article galleys, such as a published PDF" under "Items
   with DOIs" (OMP "Publication Formats", OPS "Preprint galleys, such as
   a published PDF"), press "Save".
3. Open submission 5, "Genetic transformation of forest trees" (OMP book
   4, "How Canadians Communicate: Contexts of Canadian Popular Culture";
   OPS preprint 1, "The influence of lactation on the quantity and
   quality of cashmere production"), and go to Publication › "Galleys"
   (OMP "Publication Formats"; OPS Preprint › "Galleys").
4. Press "Add galley", type `PDF lr1209a` into "Galley Label", tick
   "This galley will be available at a separate website.", type
   `https://example.org/lr1209a.pdf` into "URL of remotely-hosted
   content" and press "Save". (OMP: "Add publication format", "Name"
   `PDF lr1209a`, "OK".)
5. Side menu "DOIs": expand the work's row (number 5; OMP 4, OPS 1),
   press "Edit", type
   `10.1234/lr1209a` into the "PDF lr1209a" row (OMP "Format / PDF
   lr1209a") and press "Save". The notice reads "DOI(s) successfully
   updated" and the row "Unregistered".
6. Back on the work's "Galleys" ("Publication Formats"), delete "PDF
   lr1209a" from its row's actions and confirm with "OK".
7. Add `PDF lr1209a` again, as in step 4.
8. "DOIs": expand the work's row again, press "Edit", type `10.1234/lr1209a` into
   the new "PDF lr1209a" row and press "Save".

**Expected:** the DOI is saved, as in step 5: the galley that had it is
gone, so no item holds it.

**Observed:** the notice "Some DOI(s) could not be updated", the box
empty again and the row "Needs DOI". The save's request answers:

```
POST /index.php/publicknowledge/api/v1/dois
400 {"doi":["The given DOI suffix is already in use for another published item. Please enter a unique DOI suffix for each item."]}
```

The database still holds `10.1234/lr1209a` in `dois`, status
unregistered, with no galley, format or other item pointing at it. A
DOI never used before, `10.1234/lr1209a-2`, saves into the same row.

## Cause

Since DOIs moved into their own `dois` table (`pkp/pkp-lib#7014`, 3.4),
an item holds its DOI through a `doi_id` column, and the foreign keys
(`publication_galleys.doi_id`, `publication_formats.doi_id`, …) only act
when the DOI row is deleted, setting the column to null. Deleting the
item deletes its own row and leaves the DOI row. No delete path removes
it: `PKP\galley\Repository::delete()` calls `$this->dao->delete($galley)`
and then removes the galley's files, never `Repo::doi()->delete()`; so
do the others below.

`PKP\doi\Repository::isDuplicate()` then checks the typed DOI against
every `dois` row of the install, leftovers included, so
`Repository::validate()` refuses it with
`doi.editor.doiSuffixCustomIdentifierNotUnique`. The DOIs page lists
items, not DOI rows, so nothing shows the leftover or lets an editor
delete it.

The rule the delete paths miss is one the code already follows
elsewhere: an unregistered DOI goes when its item no longer needs it,
while a deposited DOI is kept, since it cannot be withdrawn
(`ReviewAssignment\Repository::removeUnregisteredDoi()`, and
`AssignDOIs::handleDecline()`, which removes a declined submission's
unregistered DOIs but only when DOIs are assigned on submission with the
default format, so a hand-typed DOI survives the decline and then the
deletion).

The same omission, each checked in the code on `main`:

- `PKP\publication\Repository::delete()` (a version deleted, and every
  version of a deleted submission through `PKP\submission\DAO::deleteById()`):
  the publication's DOI stays. OJS's and OPS's `delete()` delete the
  version's galleys through `Galley\Repository::delete()` first; OMP's
  deletes its formats and chapters through the paths below.
- `PKP\submission\reviewAssignment\Repository::delete()`: an OJS peer
  review's DOI stays.
- OJS `APP\issue\Repository::delete()`: an issue's DOI stays.
- OMP `PublicationFormatService::deleteFormat()` (the Steps),
  `ChapterDAO::deleteById()` (the case of `pkp/pkp-lib#13546`) and
  `PKP\submissionFile\Repository::delete()` for a book file with a DOI.

Versions share their DOIs: a new version copies the `doi_id` of the
publication, galleys, formats, chapters and files it was made from
(`PKP\publication\Repository::version()` and the apps' overrides),
minor and major alike unless "DOI Versioning" is on, when a major
version starts without DOIs. So a fix must not delete a DOI another
version still holds: deleting the row would set that version's
`doi_id` to null and take the DOI from a published work.

## Proposed fix

A proposal; the team decides. One method in `PKP\doi\Repository`
deletes a deleted item's DOI when no other item of that kind holds it
and the DOI is still unregistered. Each delete path calls it right after
the item's row is gone. It follows `PKPDoiController::edit()` and
`delete()`, which already call `Repo::doi()->isAssigned()` and then
delete the DOI, and it adds the status check of
`removeUnregisteredDoi()`:

```php
public function deleteIfUnassigned(?int $doiId, string $pubObjectType): void
{
    if (!$doiId || $this->isAssigned($doiId, $pubObjectType)) {
        return;
    }
    $doi = $this->get($doiId);
    if ($doi?->getStatus() === Doi::STATUS_UNREGISTERED) {
        $this->delete($doi);
    }
}
```

The callers:

- `TYPE_REPRESENTATION`: `Galley\Repository::delete()` and OMP's
  `PublicationFormatService::deleteFormat()`.
- `TYPE_PUBLICATION`: `Publication\Repository::delete()`.
- `TYPE_PEER_REVIEW`: `ReviewAssignment\Repository::delete()`.
- `TYPE_ISSUE`: OJS's `Issue\Repository::delete()`. OJS's
  `isAssigned()` has no issue branch and answers false. That is
  harmless, because issues never share a DOI.
- `TYPE_CHAPTER`: OMP's `ChapterDAO::deleteById()`, which reads the
  `doi_id` before the row goes.
- `TYPE_SUBMISSION_FILE`: a `delete()` override in OMP's
  `APP\submissionFile\Repository`.

OMP's `isAssigned()` must change with it. For book files it adds a
`SubmissionFile::Collector::getQueryBuilder` hook that is never removed,
so every later call in the same request stacks another `doi_id`
condition. Its count then reads 0, and a DOI that another version's
file still holds would be deleted. The leftover hook also narrows every
later file query of the request. The fix replaces it with a direct
count on `submission_files.doi_id`. The diffs, one per app root:
[fix-ojs.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/deleted-galley-doi-stays-taken/fix-ojs.diff), [fix-omp.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/deleted-galley-doi-stays-taken/fix-omp.diff),
[fix-ops.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/deleted-galley-doi-stays-taken/fix-ops.diff).

Tried on `main` in the three apps. With the fix in, the deleted galley's
or format's DOI is deleted with it, and step 8 saves the DOI with
"DOI(s) successfully updated". Each app was also given a published work
with DOIs assigned and a new minor version sharing them. Deleting the
new version's "PDF" galley or format left the published version's
"PDF" with its DOI, with the fix in and out. On OMP the files' DOIs were
on too, and all six of the published format's files kept their DOIs.
Before the `isAssigned()` change, the same deletion removed the DOIs of
five of those six files.

**Alternatives**

- Let `isDuplicate()` skip DOI rows no item holds: the DOI could be
  typed again, but the leftovers stay and two rows would then carry the
  same DOI. It treats the symptom.
- Delete the DOI unconditionally in each delete path: it would take the
  shared DOI from the other versions, and remove deposited DOIs that
  must stay reserved.
- One check over every table with a `doi_id` column instead of
  `isAssigned()`: each app would have to list its tables, a new pattern,
  where `isAssigned()` already exists and DOIs are only ever shared
  within one kind.

**What goes with it**

- The fix only stops new leftovers. DOIs already stuck since 3.4 are
  freed only by an upgrade migration. It would delete the unregistered
  `dois` rows that no table references: `publications` and
  `review_assignments` in every app, `publication_galleys` in OJS and
  OPS, `issues` in OJS, and `publication_formats`,
  `submission_chapters` and `submission_files` in OMP. It is not
  written or tried here.
- Left out: OJS `Issue\Repository::deleteMany()` deletes through
  `$this->dao->deleteById()` and skips `delete()` altogether, its cover
  images and files included; it is a gap of its own.
- The status rule: "Registered", "Needs Sync" (a registered DOI whose
  metadata changed) and "Submitted" stay, as they must. Whether "Error"
  (a deposit that failed) should go too is the team's call. So is
  whether a deposited DOI left behind should be offered again to the
  item that replaces its holder; the fix leaves that as it is.
- Backport: 3.5 has the same methods, so the change carries over. 3.4
  has the same paths in older code (its `ChapterDAO::deleteById()`
  deletes with raw SQL) and would need the change rewritten there.
- The guard: a pkp-lib unit test of `deleteIfUnassigned()` (an
  unregistered DOI held by nothing goes; one another item holds, or one
  registered, stays), an OMP test calling `isAssigned()` twice in one
  request, and an e2e scenario on the DOIs page that deletes a galley
  and gives its DOI to the replacement.

Medium: two repos and several files, mostly one-line calls, plus the
upgrade migration for the leftovers already stored.

## Evidence

- The kept script, [walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/deleted-galley-doi-stays-taken/walk.js) with its
  [lib.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/deleted-galley-doi-stays-taken/lib.js), takes the Steps as `dbarnes` on an install
  freshly reset to PKP's default test dataset (pkp/datasets 4442b7e2,
  2026-12-08). It reads the `dois` rows and the items' `doi_id` from the
  database after each step. `WALK=nb` runs the shared-DOI check above
  (`main`, published works OJS 17, OMP 14, OPS 2). Run with
  `node bin/probe.js all shared/playwright/checks/issues/deleted-galley-doi-stays-taken/walk.js`
  from a pkp-e2e checkout.
- Walked on PostgreSQL, PHP 8.3. The tips: `main` OJS a57f39a5c9, OMP
  fd3bb1bfe, OPS 309f8eef78, pkp-lib ec9b4fe8c2; `stable-3_5_0` OJS
  de74352074, OMP 9728fe15e, OPS d32fe2c0b1, pkp-lib ce61febf00. On both
  versions and in all three apps, step 8 answered 400 with the message
  quoted, the `dois` row stayed with nothing pointing at it, and the
  control DOI saved. 3.5's DOIs page shows no status badge per DOI, so
  "Needs DOI" was read on `main` only.
- The fix trial exercised the galley, format and book-file paths on
  screen. The publication, issue, review and chapter calls were read in
  the code, not walked. The round-1 diff without the `isAssigned()`
  change is the one that removed five file DOIs from the published
  version.
- Code reads. 3.5 (the tips above): `Galley\Repository::delete()`, OMP
  `ChapterDAO::deleteById()` and `PublicationFormatService::deleteFormat()`
  are as on `main`. 3.4 (`stable-3_4_0`: OJS 792fe5d38b, OMP a8de4e90f,
  pkp-lib c0bff44f51): `Galley\Repository::delete()`,
  `Publication\Repository::delete()`, OMP `ChapterDAO::deleteById()` and
  `PublicationFormatService::deleteFormat()` delete no DOI, and
  `Doi\Repository::isDuplicate()` checks every row. 3.3
  (`stable-3_3_0`: OJS 8c435cf489, OMP d63a38982, pkp-lib 1b0700cb7f):
  the DOI is a `pub-id::doi` setting, and `SchemaDAO::deleteById()`
  (galleys), OMP `PublicationFormatDAO::deleteById()` and
  `ChapterDAO::deleteById()` delete the settings rows with the item.
  `AssignDOIs::handle()` calls `handleDecline()` only when
  `assignOnItemCreation()` holds (immediate assignment, "Default"
  format).
- Introduced: the `dois` table and the `doi_id` columns came with
  [75f5c71339](https://github.com/pkp/pkp-lib/commit/75f5c713391f663bef74c309242ff38d40e10c74)
  and its app twins [pkp/ojs 81664e1421](https://github.com/pkp/ojs/commit/81664e142122e18afc5333eb9602d3e1ea48b2a3),
  [pkp/omp 440b0394cb](https://github.com/pkp/omp/commit/440b0394cb051e53fb3c16d83d2f3a9e50a85190)
  and [pkp/ops baf9653198](https://github.com/pkp/ops/commit/baf9653198b503cb3c53346443e9ae4f90da8cff).
  They were merged into pkp-lib through a branch (merge 58497857a4), not
  a pull request. `git blame` on `Galley\Repository::delete()` names its
  later move into a repository (dcc66fc896, 2022-04-04), which kept the
  omission.
- `pkp/pkp-lib#13421` (`isDuplicate()` taking a DOI for its own
  duplicate) is a different fault in the same method.
- Unverified: a deposited DOI staying taken after its item's deletion
  and the way round (emptying the DOI box, which
  `PKPDoiController::delete()` answers by deleting the DOI row) were
  read in the code, not walked. MySQL was not checked.
