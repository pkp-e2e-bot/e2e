# With "Items per page" stored as 0, the reader's Search page fails and back-office lists show "No Items"

- **Severity** medium
- **Effort** medium
- **Kind** defect
- **Crash** server
- **Affects**
  - main: OJS, OMP (code)
  - 3.5: OJS, OMP (code; lists empty, search works)
  - 3.4: OJS, OMP (code)
  - 3.3: OJS, OMP (code)
- **Walked** no: only OJS and OMP 3.1 and older could store the value; no later version's form or API accepts it, and no test install or PKP dataset holds it
- **Introduced** not traced; present since at least [14a4ba4c73](https://github.com/pkp/pkp-lib/commit/14a4ba4c73b748c7823641b8c09b9387ed10f1ff) (2009-04-17)
- **Upstream** `pkp/pkp-lib#13731` (open), this report's origin, which lists five other faults beside this one; PR `pkp/pkp-lib#13732` (open, for `stable-3_3_0` only) names it
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13731a`
- **Checked** 2026-12-08, each branch's tip (the commits in Evidence)

## Summary

This fault was not walked through the screens. It needs a stored
setting that only OJS and OMP 3.1 and older could save, so it was read
in the code and seen on test installs given that value in the database.
A journal or press whose "Items per page" setting holds 0 loses its
paged lists. On `main`, every search a reader makes on the Search page
and every category page end in a server error. In the back office, on
`main` and 3.5, the Roles list and the site administrator's list of a
journal's users show "No Items" although the journal has roles and
users.

Nothing tells the manager that the setting is the cause. Saving a
number of 1 or more in Settings › Website › Setup › "Lists" › "Items
per page" ends it. The box shows the stored 0.

OJS 3.1 and older stored 0 when a manager emptied that box or typed 0.
Versions since 3.2 refuse the value, but an upgrade keeps the old one.
OPS started at 3.2, so no server holds it.

## Impact

- **Lost**: no data. Readers cannot search the journal or open its
  category pages on `main`. Editors and managers see empty lists where
  roles and users should be, silently, and may believe them gone.
- **Who**: readers, managers and site administrators of an OJS journal
  or OMP press whose settings date from 3.1 or older with that box
  emptied. The pkp issue reports two such journals on one production
  site. The other journals of the same site are not affected.
- **Way round**: on screen, a manager who finds the "Lists" tab saves
  a number in "Items per page", and every list works again. Nothing
  points them there.

Medium: on the journals and presses that hold the value, a public
surface and several back-office lists fail on every visit, but only
installs used on 3.1 or older with the box emptied hold it, and one
save in the "Lists" form ends it. It would be high if many sites held
the value, which nothing here shows.

## Steps to reproduce

Preconditions:

- An OJS journal (or OMP press) first used on OJS 3.1 (OMP 3.1) or
  older, where a manager emptied "Items per page" in Settings › Website
  › "Appearance" › "Lists" (or typed 0) and saved it, upgraded since to
  `main`. Nobody has saved Settings › Website › Setup › "Lists" since
  the upgrade: that tab's "Items per page" box shows `0`.
- The rest is the journal as PKP's default test dataset for `main`
  holds it (`publicknowledge`, its users and articles). On a test
  install, the stored value of the first precondition is this row:
  `UPDATE journal_settings SET setting_value = '0' WHERE journal_id = 1 AND setting_name = 'itemsPerPage';`
  (`press_settings` and `press_id` for OMP). It is what OJS 3.1 wrote,
  not something a current version can write.

Reader (signed out):

1. Open the journal's "Search" page and search for "Signalling".
2. Open the category page `/index.php/publicknowledge/catalog/category/applied-science`.

Back office:

3. Sign in as `admin` and open Settings › Users & Roles › "Roles".
4. Open Administration › "Hosted Journals", the journal's "Settings
   Wizard", and its "Users" tab.
5. Open Settings › Website › Setup › "Lists", type `25` in "Items per
   page" and press "Save". Repeat steps 1 to 4.

**Expected**: step 1 lists the articles that match; step 2 shows the
category page; step 3 lists the journal's 18 roles; step 4 lists its 39
users.

**Observed** (on a test install with the row above, PHP 8.3): steps 1
and 2 answer "HTTP 500" with an empty page. The server log for step 1:

```
PHP Fatal error:  Uncaught Error: Call to undefined method APP\search\SubmissionSearchResult::getPerPage() in lib/pkp/lib/vendor/laravel/scout/src/Builder.php:471
```

and for step 2 the same line naming `PKP\search\SubmissionSearchResult`.
Step 3 shows the table headings, then "No Items", "0 - 0 of 18 items",
page links "1 2 3 4 5 6 7 8 9 10 > >>", and "NaN" among the choices of
"Items per page:". Step 4 shows the same with "0 - 0 of 39 items". On
OMP, step 3 reads "0 - 0 of 19 items" and step 4 "0 - 0 of 38 items".

The "Users" tab of Settings › Users & Roles is not affected: it asks
the server for 25 users at a time itself. On 3.5, steps 3 and 4 show
the same empty lists, while steps 1 and 2 answer without an error.

## Cause

`PKP\handler\PKPHandler::getRangeInfo()` (`main` lines 479–484) builds
the paging every list on a page or grid gets. It takes the context's
`itemsPerPage` and falls back to the `[interface] items_per_page` config
value only when that setting is unset (`isset($count)`). A stored 0 is
set, so it becomes the page size: `new DBResultRange(0, $pageNum)`. The
context schema's own rule for the setting is `min:1`
(`schemas/context.json`), and every reader that trusts the range breaks
on 0, each in its own way.

The 0 was written by OJS and OMP 3.1 and older. Their Lists section
(`PKPAppearanceForm`, setting type `int`, no check) stored an emptied
box as `(int) ''`, which is 0. pkp-lib 5f3be929e6
(`pkp/pkp-lib#3594`, 3.2) moved the setting to the schema with `min:1`,
and the REST API's `convertStringsToSchema()` and the validator have
refused 0 since. No upgrade migration repairs a stored value.

On `main` the search page fails since the reader search moved to
Laravel Scout (OJS 71a7bfccec, 2025-07-04, then pkp-lib 24553ea4aa for
`pkp/pkp-lib#8920`): `SearchHandler::search()` passes the 0 to
`Builder::paginate()`, which takes a falsy page size from
`$this->model->getPerPage()`, a method `SubmissionSearchResult` does not
have. pkp-lib ce23e18e83 (the same issue) moved
`PKPCatalogHandler::category()` from its own guarded read
(`getData('itemsPerPage') ?: Config::getVar(…)`, still on 3.5) to
`getRangeInfo()` and the same `paginate()` call.

Reach (seen on test installs with the value stored, or read in the
code as marked):

- Search page and category page, `main`: server error (seen, OJS, OMP
  and OPS). On 3.5 `SubmissionSearch::retrieveResults()` treats the
  range as invalid and pages by 20 results, and the category page has
  its guard (seen: no error).
- Legacy grids with paging, `main` and 3.5: the Roles grid
  (`UserGroupGridHandler::loadData()`) and the settings wizard's Users
  grid (`UserGridHandler::loadData()`) query with `limit(0)` and list
  nothing (seen). The other paging grids (Notifications, OJS
  Subscriptions and Payments, the export lists of the import/export
  plugins) take the same range (code). A grid whose data is an array
  goes through `ArrayItemIterator`, whose `getPageCount()` divides by
  the 0 (code; none seen).
- Readers that bypass `getRangeInfo()` and read the setting
  themselves, which a fix there would not reach: OJS
  `IndexHandler::index()` builds the home page's recently published
  list with `limit(0)` and a `LengthAwarePaginator` of page size 0,
  whose constructor divides by it (code; shown when the journal has no
  issue or its theme asks for that list), and the public comments of
  `main` (`userComment\Repository::getPaginatedData()`, the same
  paginator; code). OPS `SectionsHandler::section()` lists nothing with
  0 (seen), but no OPS server holds the value.
- Readers already guarded with `?:`: OJS `IssueHandler::archive()`,
  OMP `CatalogHandler`, OPS `PreprintsHandler` (code).
- 3.4: the Roles grid returns an array, so its `ArrayItemIterator`
  divides by 0 in `getPageCount()`: a server error on PHP 8 (code).
  3.3: the grids return a `DAOResultFactory`, whose `getPageCount()`
  divides by the 0 when the pager is drawn: a server error on PHP 8 on
  every paged list, as the pkp issue reports (code).
- `numPageLinks`, the other box of the same 3.1 section, was saved the
  same way; what its readers do with 0 was not checked.

## Proposed fix

Repair the stored value: an upgrade migration in pkp-lib that sets
every context's `itemsPerPage` below 1 to 25, the schema's default,
added to the upgrade descriptor of OJS and OMP (and OPS, where it
finds nothing). This is a proposal; the team decides.

```php
// lib/pkp/classes/migration/upgrade/v3_6_0/I13731_RepairItemsPerPage.php
public function up(): void
{
    $dao = Application::getContextDAO();
    DB::table($dao->settingsTableName)
        ->where('setting_name', 'itemsPerPage')
        ->get()
        ->filter(fn ($row) => (int) $row->setting_value < 1)
        ->each(fn ($row) => DB::table($dao->settingsTableName)
            ->where($dao->primaryKeyColumn, $row->{$dao->primaryKeyColumn})
            ->where('setting_name', 'itemsPerPage')
            ->update(['setting_value' => '25']));
}
```

The rule lives in the schema (`min:1`), and the writer that broke it
has been gone since 3.2. What is left is stored data that every reader
trusts. Repairing the data covers them all at once: `getRangeInfo()`
and the grids, and the home page list and public comments, which
bypass it. It also makes the "Lists" tab show a valid number. The
existing `v3_5_0` and `v3_6_0` repair migrations
(`I13778_RepairRenamedLocaleDefaults`,
`I12347_FixRevisionUploadLogData`) are the pattern.

Not tried: no test install can reach the value through the screens, so
the Steps could not be walked with the fix in. The open PR's change
(the fallback in `getRangeInfo()` taken when the value is `empty()`,
and guards in the two `getPageCount()` methods) was not tried either.
Read against `main`, it covers the readers that go through
`getRangeInfo()`. It leaves the home page list and the public comments
failing, and the "Lists" tab still shows 0.

**Alternatives**

- Only the `getRangeInfo()` fallback on a falsy value (`?:`, as the
  guarded readers above do). It is small and covers the search,
  category and grid lists, but misses the readers that read the setting
  themselves. It is still worth adding beside the migration as a
  guard.
- Reading through a context accessor that clamps the value. Every
  reader must change to use it, and new readers can forget it.

**What goes with it**

- The same migration in `v3_5_0` for the next 3.5.0 release, and in
  3.4 and 3.3 if the team backports there: the query is the same, the
  class follows that branch's migration layout (3.3 has no
  namespaces).
- Whether to reset `numPageLinks` below 1 to its default 10 in the
  same pass is the team's call: its effect at 0 was not checked.
- A test: a unit test of the migration on a context holding 0, -1, an
  empty string and 25 (only the first three change). In e2e, a Planned
  item that opens the search page after the migration has run on such a
  context.

Medium: a new upgrade migration in pkp-lib and a line in each app's
upgrade descriptor, with a test, for `main` and 3.5.

## Evidence

- Severity rests on the code and on a staged check, not on a walk. On
  this slot's `main` and `stable-3_5_0` installs loaded from PKP's
  default dataset (PostgreSQL, PHP 8.3), the context's `itemsPerPage`
  row was set to `'0'` by SQL. The pages of the Steps were then opened
  as a person would: signed out for the search (query "the", not
  "Signalling": `main` fails before the query runs,
  `SearchHandler.php` line 48) and the category page, and as `admin`
  for the Roles tab and the settings wizard's Users tab. A control run
  on the same installs, reloaded with the dataset's 25, showed every
  list. The row written is the one an upgraded 3.1 install holds (the
  existing `itemsPerPage` row of `journal_settings` or
  `press_settings`, its value `'0'`). The script is ad hoc and not
  kept, since the Steps cannot be walked.
- Why it cannot be walked: the 3.2 to `main` schemas have `min:1`;
  `PKPBaseController::_convertStringsToSchema()` turns "0" into 0,
  which the validator refuses, and turns an empty box into null. Every
  pkp/datasets dump (`main`, 3.5, 3.4, 3.3, all three apps) stores 25.
  The harness has no 3.1 line.
- 3.1 read at `lib/pkp` `origin/stable-3_1_2`:
  `PKPAppearanceForm` (`'itemsPerPage' => 'int'`, no `addCheck`),
  `ContextSettingsForm::execute()` and `DAO::convertToDB()`
  (`(int) $value`), `templates/controllers/tab/settings/appearance/form/lists.tpl`.
  The OPS app repository has no upgrade step from a version before
  3.2.
- Tips: `main` OJS baf7bfcec1, OMP 8ce492d9bc, OPS 8302ec2302 (each
  `lib/pkp` 33a47e07db); `stable-3_5_0` OJS 2a8ff45160, OMP a8787f4f6c,
  OPS 92278a87ad (`lib/pkp` c9944f479a); 3.4 and 3.3 read at `lib/pkp`
  `origin/stable-3_4_0` c0bff44f51 and `origin/stable-3_3_0`
  1b0700cb7f.
- Code reads: `main` and 3.5 `PKPHandler::getRangeInfo()`,
  `DBResultRange`, `ArrayItemIterator`, `VirtualArrayIterator`,
  `DAOResultFactory::getPageCount()`, `GeneralPagingFeature`,
  `UserGroupGridHandler::loadData()`, `UserGridHandler::loadData()`,
  `SearchHandler::search()` (3.5 in the app,
  `SubmissionSearch::retrieveResults()`), `PKPCatalogHandler::category()`,
  OJS `IndexHandler::index()`, `IssueHandler`, OMP `CatalogHandler`,
  OPS `PreprintsHandler` and `SectionsHandler`,
  `userComment\Repository`, Scout `Builder::paginate()` (vendor, line
  471), Laravel `LengthAwarePaginator` (line 61). 3.4:
  `getRangeInfo()`, `UserGroupGridHandler::loadData()` (returns an
  array), `ArrayItemIterator::getPageCount()`,
  `PKPTemplateManager::smartyPageInfo()`. 3.3: `getRangeInfo()`,
  `UserGroupGridHandler::loadData()` (a `DAOResultFactory`),
  `DAOResultFactory::getPageCount()`, `smartyPageInfo()`.
- Introduced: `git log -S` on the `isset($count)` fallback finds it in
  pkp-lib 14a4ba4c73 (2009, "Overhaul of Handler Validation"),
  reformatted by e3f570bc37 (2021, PSR-12). The visible failures come
  from later readers (Scout search 71a7bfccec and 24553ea4aa, the
  catalog change ce23e18e83, the grids' collectors), so no one change
  made the line wrong.
- Upstream search 2026-12-08 (pkp/pkp-lib, pkp/ojs, pkp/omp, pkp/ops,
  pkp/ui-library; "items per page", `itemsPerPage`, "Division by zero",
  `DivisionByZeroError`, `getRangeInfo`, `getPerPage`
  `SubmissionSearchResult`): only `pkp/pkp-lib#13731` and its PR
  `pkp/pkp-lib#13732` cover this fault. `pkp/pkp-lib#10632` (closed,
  2024) fixed `VirtualArrayIterator`'s handling of a page size of 0,
  one symptom; `pkp/pkp-lib#13982` and its PRs `pkp/pkp-lib#13983` and
  `pkp/pkp-lib#13984` change the page number in `getRangeInfo()`, not
  the page size.
- Not checked: MySQL and MariaDB (the readers do not depend on the
  database); PHP 7 on 3.3, where the division is a warning; the other
  paging grids and the OJS home page list on screen.
