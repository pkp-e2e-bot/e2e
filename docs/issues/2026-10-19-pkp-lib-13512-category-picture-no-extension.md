# A manager's category picture is stored as a file with no extension

- **Severity** low
- **Effort** small
- **Kind** regression
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: none (categories are saved by the older category form, which names the file itself)
  - 3.4: none (code; the same form)
  - 3.3: none (code; the same form)
- **Introduced** `pkp/pkp-lib#13512` (direct commits, no PR) · [07bc43fe67](https://github.com/pkp/pkp-lib/commit/07bc43fe6732e0da9d486cea432ac9898d0603ab) and [042726ebf6](https://github.com/pkp/pkp-lib/commit/042726ebf6da656b4d3485644d644a0a6fc3b48f) · 2026-10-16 · Alec Smecher (asmecher)
- **Upstream** none found (2026-12-07); `pkp/pkp-lib#13512` (closed) is the change's own issue
- **Tracked in** spec U16 [A25](https://github.com/pkp/e2e/blob/main/docs/specs/U16-categories.md#a25) · [ci-triage](https://github.com/pkp/e2e/blob/main/docs/tracking/ci-triage.md) "Open regressions" row
- **Checked** 2026-12-07, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

Update 2026-12-07: re-verified end to end; the fault shows as before.

## Summary

A manager gives a category a "Cover Image" and saves it. The picture
is stored as a file whose name has no extension: `5-category` instead
of `5-category.png`, as it was stored until 2026-10-16. This happens
to every picture given or replaced since then, JPEG, PNG or GIF.

The full-size picture's address sends the file under that name, so a
visitor who saves it gets a file without `.png`, which their computer
may not open as a picture. No page links to that address, and nothing
on screen breaks: "Edit Category" previews the picture, and the
category page shows its small copy, which keeps its extension.

## Impact

- **Lost**: nothing. The file holds the picture and is sent as
  `image/png`; only its name lacks the extension.
- **Who**: a visitor who opens the full-size picture and saves it.
  They reach it only by typing its address or following a link copied
  from elsewhere: the category page puts the address on a
  `<div class="cover" href=…>`, which a browser does not follow (a
  fault of its own, U16
  [A6](https://github.com/pkp/e2e/blob/main/docs/specs/U16-categories.md#a6)).
- **Way round**: the visitor can add `.png` to the saved file's name.
  The manager has none: every picture saved is stored the same way.

Low: a wrong file name on a picture no page links to.

## Steps to reproduce

Preconditions: the default dataset, OJS `main` (also OMP and OPS);
`photo.png`, any PNG picture.

1. Sign in as `rvaca` on the journal's login page
   (`/index.php/publicknowledge/login`).
2. Open Settings › Journal › "Categories" (OMP: Settings › Press; OPS:
   Settings › Server).
3. On "Social Sciences", open "More Actions" › "Edit".
4. Under "Cover Image" press "Upload File", choose `photo.png`, and
   press "Save".
5. Open "Social Sciences" › "Edit" again and read the address of the
   "Cover Image" preview. Then type the category's full-size picture
   address,
   `/index.php/publicknowledge/catalog/fullSize?type=category&id=5`
   (OMP the same; OPS `preprints/fullSize?type=category&id=1`), and
   look at the journal's public folder, `public/journals/1/` (OMP
   `presses/1/`, OPS `contexts/1/`).

[3.5: the category's name opens the older form; "Upload" under the
cover image, then "OK". The category is id 4 there (OPS 3.5's dataset
calls it "Social sciences", id 3), and the files are stored in the
files directory, under `journals/1/categories/` (OMP `presses/1/…`,
OPS `contexts/1/…`), not in the public folder.]

**Expected**: the picture stored as `5-category.png`, beside
`5-category-thumbnail.png`, and the full-size address naming
`filename="5-category.png"`, as until 2026-10-16.

**Observed**: "Category saved". The preview's address is
`…/public/journals/1/5-category?…`, and the public folder holds
`5-category` and `5-category-thumbnail.png` (OPS `1-category` and
`1-category-thumbnail.png`). The `image` column of the category's row
in the `categories` table reads `"uploadName":"5-category"`. The
full-size address answers 200 with:

```
Content-Type: image/png
Content-Disposition: inline; filename="5-category"
```

The preview and the category page's small copy
(`catalog/thumbnail?type=category&id=5`) show the picture.

Control: on 3.5 the same steps store `4-category.png` in
`journals/1/categories/` under the files directory, and the full-size
address names `filename="4-category.png"`.

## Cause

`CategoryCategoryController::saveCategory()` (lib/pkp
`api/v1/categories/CategoryCategoryController.php`, line 200) stores
the picture with
`moveTemporaryFile($context, $temporaryFile, $filenameBase, $user)`,
passing neither `$isImage` nor `$extension`.

`07bc43fe67` split `PKPContextService::moveTemporaryFile()`
(`classes/services/PKPContextService.php`, lines 828-836) into two
branches. The non-image branch now takes its extension from
`getDocumentExtension()` alone, which knows PDF, Word, CSS, HTML and
EPUB but no picture type, so it returns `false` for `image/png` and
the name gets no extension:

```php
} else {
    $extension ??= $publicFileManager->getDocumentExtension($temporaryFile->getFileType());
}
$fileName .= $extension;
```

Before, a type `getDocumentExtension()` did not know fell back to
`getImageExtension()` (`if (!$extension || $isImage)`), so a PNG got
`.png`. Between `07bc43fe67` and `042726ebf6` the same save answered
500, because the controller still passed a user id where the method
now takes a `User`; `042726ebf6` fixed the argument and exposed this.

Reach:

- Other calls: of every call to `PKPContextService::moveTemporaryFile()`
  and `PKPSiteService::moveTemporaryFile()` in the three apps and
  their plugins, the category controller's is the only one that passes
  neither `$isImage` nor `$extension` (read in the code). The
  context's own pictures pass `$isImage`, the style sheet
  `extension: '.css'`, and a publication's cover `$isImage`.
- The small copy is named by the controller's own
  `generateThumbnail()` from `getImageExtension()` and keeps `.png`
  (seen on screen).
- Code that uses the stored name: `PKPCatalogHandler::fullSize()`
  (which OMP's `CatalogHandler::fullSize()` hands categories to) sends
  the file under it, the "Edit Category" window builds its preview
  address from it (both seen on screen), and
  `Category\Repository::delete()` and the controller delete the file
  by that name (read in the code). All of them work with the
  extensionless name.

## Proposed fix

Pass the picture's extension, as the thumbnail beside it and the style
sheet (`extension: '.css'`) already do:

```diff
-            $fileName = app()->get('context')->moveTemporaryFile($context, $temporaryFile, $filenameBase, $user);
+            $fileName = app()->get('context')->moveTemporaryFile(
+                $context,
+                $temporaryFile,
+                $filenameBase,
+                $user,
+                extension: $temporaryFileManager->getImageExtension($temporaryFile->getFileType())
+            );
```

`Category\Repository::validate()` has already checked that the file
is a JPEG, PNG or GIF picture, so this stores exactly what was stored
before the change and adds no new refusal. The fix is
[fix-category.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/sync/pkp-lib-13512/fix-category.diff),
against the app root.

Tried on OJS, OMP and OPS `main`: the picture is stored as
`5-category.png` (OPS `1-category.png`), the "Edit Category" preview
and the category page's small copy show it, and the full-size address
names `filename="5-category.png"`.

Three nearby actions were also tried with the fix in and out. They
behave the same either way, apart from the extension:

- a PNG named `photo.jpg` is still accepted, and stored under the
  `.png` name with the fix;
- changing only "Alternate text" keeps the stored file name;
- "Remove" deletes the picture and its small copy.

**Alternatives**:

- `isImage: true`. This also applies `FileManager::isValidImage()`'s
  check that the file's name matches its type. A PNG named `.jpg`
  would then throw `StoreTemporaryFileException` from the store, after
  the controller has already deleted the old picture, and the
  controller does not catch it, so the save would answer 500. If the
  team wants that name check on categories, it belongs in
  `Category\Repository::validate()`, and the `extension:` argument
  above stays.
- Restore the image fallback in `moveTemporaryFile()`'s non-image
  branch. That brings back the old behaviour for every caller, but it
  undoes the split `07bc43fe67` made on purpose, and hides the missing
  flag at the one call that has it wrong.

**What goes with it**:

- Pictures already stored: the fix does not rename them. A picture
  stays `5-category` until the manager uploads a new one for that
  category; saving the category or its "Alternate text" alone keeps
  the old name. No repair is needed: no release carries the change,
  only sites running `main` since 2026-10-16 hold such files, and
  every page that uses them works with the name.
- Test: an e2e guard in spec U16 (the stored name ends in the
  picture's extension).

Small: one argument at one call, and no stored data to repair.

## Evidence

- Kept script:
  [`shared/playwright/checks/sync/pkp-lib-13512/category.js`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/sync/pkp-lib-13512/category.js),
  helpers in `category-lib.js` beside it. It takes the Steps through
  the screens and records what each shows, asserting nothing; its
  header says when it reads fixed and how to run it on an install
  freshly loaded from the default dataset:
  `PROBE_FEATURE=<f> PROBE_AGENT=<id> [CAT_MODE=nb] node bin/probe.js <ojs|omp|ops|all> shared/playwright/checks/sync/pkp-lib-13512/category.js`
  (`CAT_MODE=nb`: the three nearby actions).
- Walks, 2026-12-07, PHP 8.3, PostgreSQL, PKP's default dataset
  (pkp/datasets `30f2f199`):
  - `main`: OJS `9e3ce0d0ef`, OMP `8851259801`, OPS `9de7e67e13`,
    lib/pkp `0b62383932`, lib/ui-library `e5c1010d22`.
  - 3.5: OJS `ee8eb496d5`, OMP `e0274aa190`, OPS `1ca63f642b`, lib/pkp
    `b02a51381d`. The script first read the public folder there; the
    `categories/` folder was listed by hand after the walk on OJS and
    OMP.
- Code reads:
  - `main`: the call at line 200 (`042726ebf6` by `git blame`), the
    non-image branch at lines 833-834 (`07bc43fe67`), every
    `moveTemporaryFile(` call in the three apps' trees, and
    `catalogCategory.tpl` in the three apps (the `<div href>`).
  - 3.5 (lib/pkp `b02a51381d`): no category API;
    `controllers/grid/settings/category/form/CategoryForm.php` names
    the file `<id>-category` plus `getImageExtension()` itself (line
    426) and writes it under the files directory's `categories/`
    (line 387). The 3.5 port of `pkp/pkp-lib#13512` (`092ec34b0f`)
    does not touch it.
  - 3.4 (pkp-lib `origin/stable-3_4_0` `c0bff44f51`): the same form
    names the file the same way (line 395). 3.3 (`origin/stable-3_3_0`
    `1b0700cb7f`): `CategoryForm.inc.php`, the same (line 310).
- Upstream searched in pkp/pkp-lib, pkp/ojs, pkp/omp, pkp/ops and
  pkp/ui-library, by the symptom and by `moveTemporaryFile`,
  `CategoryCategoryController` and `getDocumentExtension`.
- Unverified: JPEG and GIF pictures were not walked; that they lose
  their extension too is read in the code (`getDocumentExtension()`
  knows neither). Not checked: MySQL (the fault does not depend on the
  database); how Apache or nginx send the extensionless file (the test
  server sent it as `image/png`).
