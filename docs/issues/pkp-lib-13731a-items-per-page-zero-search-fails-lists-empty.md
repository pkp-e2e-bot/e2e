# With "Items per page" stored as 0, the reader's Search page fails and back-office lists show "No Items"

- **Severity** medium
- **Effort** medium
- **Kind** defect
- **Crash** server (`main`: the Search and category pages, seen in a staged check; 3.4 and 3.3: back-office grids, read in the code)
- **Affects**
  - main: OJS, OMP (code and a staged check)
  - 3.5: OJS, OMP (code and a staged check; lists empty, no server error)
  - 3.4: OJS, OMP (code)
  - 3.3: OJS, OMP (code)
- **Walked** no: no version since 3.2 lets a manager store the value, so the Steps cannot be taken through the screens; the failures were seen in a staged check, on test installs given the value by SQL
- **Introduced** not traced; present since at least [14a4ba4c73](https://github.com/pkp/pkp-lib/commit/14a4ba4c73b748c7823641b8c09b9387ed10f1ff) (2009-04-17)
- **Upstream** `pkp/pkp-lib#13731` (open), this report's origin, which lists five other faults beside this one; PR `pkp/pkp-lib#13732` (open, `stable-3_3_0` only) fixes this fault on 3.3 (read in the code, not tried), and ported to `main` it would fix it only in part (Proposed fix)
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13731a`
- **Checked** 2026-12-08, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

This fault was read in the code and seen only in a staged check (the
value set by SQL on test installs), not walked. An OJS journal or OMP
press whose "Items per page" setting holds 0 loses these pages and
lists:

- `main`: opening the Search page or a category page ends in a server
  error, whatever is searched. The Roles list (Settings › Users &
  Roles) and the site administrator's list of the journal's users
  (Administration, the journal's "Settings Wizard") show "No Items".
- 3.5: the same two lists show "No Items"; the Search and category
  pages work.
- 3.4: the Roles list and the Tasks panel end in a server error, and
  the Users list of Settings › Users & Roles shows "No Items".
- 3.3: the Users and Roles lists and the Tasks panel end in a server
  error. The pkp issue reports such failures on a production site
  running OJS 3.3.0-24.

A manager ends it by saving a number of 1 or more in Settings ›
Website › Setup › "Lists" › "Items per page", where the stored 0 shows
without a warning. No error message points there.

OJS and OMP 3.1 and older stored 0 when a manager emptied that box or
typed 0. 3.2 and later refuse the value, but an upgrade keeps it. OPS
never held it: its first release was 3.2.

## Impact

- **Lost**: no data. On `main`, readers cannot open the Search page or
  category pages. Managers and the site administrator see the Roles and
  Users lists empty (`main`, 3.5, the Users list on 3.4) or failing
  (3.4, 3.3), and may believe the roles or users gone. On 3.4 and 3.3
  the Tasks panel fails for everyone signed in to the journal.
- **Who**: readers of the journal or press (`main`); its managers and
  the site administrator (every version); on 3.4 and 3.3 every
  editor, author and reviewer who opens the Tasks panel.
- **Way round**: the one save in the "Lists" tab above, for a manager
  who thinks to open it.

Medium: on the journals and presses that hold the value, the reader's
search and the lists above fail on every visit, but only sites that
kept the value from 3.1 hold it, and one save in the "Lists" tab ends
it. It would be high if many sites held the value, which
nothing here shows.

## Steps to reproduce

Preconditions:

- An OJS journal (or OMP press) whose manager, on OJS 3.1 (OMP 3.1)
  or older, emptied "Items per page" in Settings › Website ›
  "Appearance" › "Lists" and saved, and which was upgraded since to
  `main` without anyone saving Settings › Website › Setup › "Lists":
  that tab's "Items per page" box shows `0`.
- Otherwise the journal as PKP's default test dataset for `main` holds
  it (`publicknowledge`, its users and articles). On a test install,
  this row gives the first precondition:
  `UPDATE journal_settings SET setting_value = '0' WHERE journal_id = 1 AND setting_name = 'itemsPerPage';`
  (`press_settings` and `press_id` for OMP).

Reader (signed out):

1. Open the journal's "Search" page from the menu.
2. Open the category page `/index.php/publicknowledge/catalog/category/applied-science`.

Back office:

3. Sign in as `admin` and open Settings › Users & Roles › "Roles".
4. Open Administration › "Hosted Journals" ("Hosted Presses" on OMP),
   the journal's "Settings Wizard", and its "Users" tab.
5. Open Settings › Website › Setup › "Lists", type `25` in "Items per
   page" and press "Save". Repeat steps 1 to 4.

**Expected**: step 1 shows the Search page with its search form; step
2 shows the category page; step 3 lists the journal's 18 roles (19 on
OMP); step 4 lists its 39 users (38 on OMP). After step 5 the "Lists"
tab keeps 25, and steps 1 to 4 show the same as expected here.

**Observed** (staged check, PHP 8.3): steps 1 and 2 answer "HTTP 500"
with an empty page. The server log for step 1:

```
PHP Fatal error:  Uncaught Error: Call to undefined method APP\search\SubmissionSearchResult::getPerPage() in lib/pkp/lib/vendor/laravel/scout/src/Builder.php:471
```

and for step 2 the same line naming `PKP\search\SubmissionSearchResult`.
Step 3 shows the table headings, then "No Items", "0 - 0 of 18 items",
page links "1 2 3 4 5 6 7 8 9 10 > >>", and "NaN" among the choices of
"Items per page:". Step 4 shows the same with "0 - 0 of 39 items". On
OMP, step 3 reads "0 - 0 of 19 items" and step 4 "0 - 0 of 38 items".
Step 5 was not taken: the control below stored 25 by reloading the
dataset, not through the form.

Control: on the same installs reloaded with the dataset's own 25,
steps 1 to 4 show what Expected says. The "Users" tab of Settings ›
Users & Roles is not affected either way: it asks the server for 25
users at a time itself. On 3.5 with 0, steps 3 and 4 show the same
empty lists, and steps 1 and 2 answer without an error.

## Cause

`PKP\handler\PKPHandler::getRangeInfo()` (`main` lines 479–484) builds
the paging that the grids and pages listed below get. It takes the
context's `itemsPerPage` and falls back to the config value
`[interface] items_per_page` only when that setting is unset
(`isset($count)`). A stored 0 is set, so it becomes the page size:
`new DBResultRange(0, $pageNum)`. The context schema's rule for the
setting is `min:1` (`schemas/context.json`), and each caller that
trusts the range breaks on 0 in its own way.

The 0 comes from the 3.1 Lists section (`PKPAppearanceForm`, setting
type `int`, no check), which stored an emptied box as `(int) ''`.
pkp-lib 5f3be929e6 (`pkp/pkp-lib#3594`, 3.2) moved the setting to the
schema with `min:1`. No upgrade migration repairs a stored value.

On `main` the Search page fails since the public search moved to
Laravel Scout (OJS 71a7bfccec, 2025-07-04, then pkp-lib 24553ea4aa for
`pkp/pkp-lib#8920`): `PKP\pages\search\SearchHandler::search()`
(`lib/pkp/pages/search/SearchHandler.php` line 48), which `index()`
calls on every visit, passes the 0 to `Builder::paginate()`. That takes
a falsy page size from `$this->model->getPerPage()`, a method
`SubmissionSearchResult` does not have. pkp-lib ce23e18e83 (the same
issue) moved `PKPCatalogHandler::category()` from its own guarded read
(`getData('itemsPerPage') ?: Config::getVar(…)`, still on 3.5) to
`getRangeInfo()` and the same `paginate()` call.

Code that takes the 0, each marked as seen in the staged check or read
in the code:

- Search and category pages, `main`: server error (seen, OJS, OMP and
  OPS). On 3.5 and older `SubmissionSearch::retrieveResults()` treats
  the range as invalid and pages by 20, and the category page has its
  guard (seen on 3.5).
- Grids with paging, `main` and 3.5: the Roles grid
  (`UserGroupGridHandler::loadData()`) and the settings wizard's Users
  grid (`UserGridHandler::loadData()`) query with `limit(0)` and list
  nothing (seen). The import/export plugins' lists and OJS's
  Subscriptions and Payments grids take the same page size (code, not
  opened). A grid whose data is an array goes through
  `ArrayItemIterator`, whose `getPageCount()` divides by the 0 (code).
- 3.4: the Roles grid and the header's Tasks panel
  (`TaskNotificationsGridHandler`) return arrays, so
  `ArrayItemIterator::getPageCount()` divides by 0: a
  `DivisionByZeroError` on PHP 8. The Users grid of Users & Roles
  queries with `limit(0)` and lists nothing (code).
- 3.3: the Users and Roles grids return a `DAOResultFactory`, whose
  `getPageCount()` divides by the 0 when the pager is drawn, and the
  Tasks panel an array, as on 3.4: a `DivisionByZeroError` on PHP 8
  (code; the pkp issue's log). The other grids with paging take the
  same page size (code, not followed further).
- Code that reads the setting itself, which a fix in `getRangeInfo()`
  would not reach, `main` only: OJS `IndexHandler::index()` builds the
  home page's recently published list with `limit(0)` and a
  `LengthAwarePaginator` of page size 0, whose constructor divides by
  it (code; that list shows when the journal has no issue or its theme
  asks for it). `userComment\Repository` reads it in its constructor:
  `getPaginatedData()` builds the same paginator for the public
  comments (`UserCommentController::getManyPublic()`) and the back
  office's comment moderation (`getMany()`, `getReports()`), and
  `getPerPage()` hands the 0 to the moderation page
  (`ManagementHandler::userComments()`) and `UserCommentComponent`
  (code).
- Already guarded with `?:`: OJS `IssueHandler::archive()`, OMP
  `CatalogHandler`, OPS `PreprintsHandler`, and 3.5's and older
  `PKPCatalogHandler::category()` (code). OPS `SectionsHandler`
  reads the setting unguarded (empty with 0, seen), but no OPS server
  holds the value.

## Proposed fix

Repair the stored value: an upgrade migration in pkp-lib that sets
every context's `itemsPerPage` below 1 to 25, the schema's default.

```php
// lib/pkp/classes/migration/upgrade/v3_6_0/I13731_RepairItemsPerPage.php
namespace PKP\migration\upgrade\v3_6_0;

use APP\core\Application;
use Illuminate\Support\Facades\DB;
use PKP\install\DowngradeNotSupportedException;
use PKP\migration\Migration;

class I13731_RepairItemsPerPage extends Migration
{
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

    public function down(): void
    {
        throw new DowngradeNotSupportedException();
    }
}
```

A row whose value is NULL or empty also becomes 25 (`(int) null` is
0), which is what the schema's default gives a new context anyway. The
migration changes nothing on a second run, so registering it twice is
safe.

Registration: on `main`, in the block of `dbscripts/xml/upgrade.xml`
that runs from 3.3.0.0 to 3.5.9.9, in OJS, OMP and OPS, which every install from 3.3 on passes through (`main`
refuses older ones). On `stable-3_5_0`, a `v3_5_0` copy in both the
`3.1.0.0`–`3.4.9.9` block and the `3.5.0.0`–`3.5.0.99` block, as
`I13778_RepairRenamedLocaleDefaults` is registered.

The migration is the whole proposal; the `getRangeInfo()` guard is
not part of it. Once the stored values are repaired, the schema keeps
new ones at 1 or more, and every place that reads the setting is
covered, including the two on `main` that bypass `getRangeInfo()`.
This is a proposal; the team decides.

Not tried, since the Steps cannot be walked.

**Alternatives**

- The PR `pkp/pkp-lib#13732`'s change: the fallback in `getRangeInfo()`
  taken when the value is `empty()`, and guards in the two
  `getPageCount()` methods. Read in the code, it fixes the fault on 3.3,
  and would on 3.4 and 3.5 too, where `getRangeInfo()` is the only
  unguarded code that reads the setting. Ported to `main`, it misses
  the home page's recently published list and the comments, and the
  "Lists" tab still shows 0.
- That fallback plus the same `?:` at the two direct reads on `main`.
  It covers today's code, but each new caller must remember the guard.
- A context accessor that clamps the value. Every caller must change
  to use it.

**What goes with it**

- A backport to 3.4 and 3.3, if the team makes one: the same query, in
  that branch's migration layout (3.3 has no namespaces).
- `numPageLinks`, the other box of the 3.1 section, was stored the same
  way. At 0, `PKPTemplateManager::smartyPageLinks()` draws no numbered
  page links and fails nothing, so it can stay out.
- A test: a unit test of the migration on contexts holding 0, -1, an
  empty string, NULL and 25 (only 25 is left as it was). In e2e, a test
  that opens the Search page after the migration has run on such a
  context.

Medium: one migration in pkp-lib registered in the upgrade descriptors
of the three apps on two branches, with its test; an upgrade migration
is medium on its own.

## Evidence

- The staged check: on this slot's `main` and `stable-3_5_0` installs
  loaded from PKP's default dataset (PostgreSQL, PHP 8.3), the
  context's `itemsPerPage` row was set to `'0'` by SQL, and steps 1 to
  4 were taken as `admin` and signed out, on OJS, OMP and OPS. Step 1
  opened `search/search?query=the` rather than the menu's Search page;
  `main` fails before the query is read. The control reloaded the
  dataset (25) and took the same steps.
- Why the Steps cannot be walked: the 3.2 to `main` schemas have
  `min:1`, and `PKPBaseController::_convertStringsToSchema()` turns
  "0" into 0, which the validator refuses, and an empty box into null.
  Every pkp/datasets dump (`main`, 3.5, 3.4, 3.3, all three apps)
  stores 25.
- 3.1 read at `lib/pkp` `origin/stable-3_1_2`: `PKPAppearanceForm`,
  `ContextSettingsForm::execute()`, `DAO::convertToDB()`, `lists.tpl`;
  OMP's `AppearanceForm` extends the same form. OPS 3.2's
  `upgrade.xml` has no step from an earlier version.
- Tips: `main` OJS baf7bfcec1, OMP 8ce492d9bc, OPS 8302ec2302 (each
  `lib/pkp` 33a47e07db); `stable-3_5_0` OJS 2a8ff45160, OMP a8787f4f6c,
  OPS 92278a87ad (`lib/pkp` c9944f479a); 3.4 and 3.3 read at `lib/pkp`
  `origin/stable-3_4_0` c0bff44f51 and `origin/stable-3_3_0`
  1b0700cb7f, and the apps' `upstream/stable-3_4_0` and
  `upstream/stable-3_3_0`.
- 3.4 and 3.3 code reads: `getRangeInfo()`, `UserGroupGridHandler`,
  `UserGridHandler` and `TaskNotificationsGridHandler` (`loadData()`, `initFeatures()`),
  `GeneralPagingFeature::setGridDataElements()`, `ArrayItemIterator`,
  `DAOResultFactory::getPageCount()`, `smartyPageInfo()`,
  `management/access.tpl` and `accessUsers.tpl`, the layouts' Tasks
  button, `SubmissionSearch::retrieveResults()`, and every
  `getData('itemsPerPage')` in pkp-lib and the apps.
- Introduced: `git log -S` on the `isset($count)` fallback finds it in
  pkp-lib 14a4ba4c73 (2009, "Overhaul of Handler Validation"),
  reformatted by e3f570bc37 (2021). The failures come from later code
  that takes the range (the Scout search, the catalog change, the
  grids' collectors), so no one change made the line wrong.
- Upstream search 2026-12-08 (pkp/pkp-lib, pkp/ojs, pkp/omp, pkp/ops,
  pkp/ui-library): only `pkp/pkp-lib#13731` and `pkp/pkp-lib#13732`
  cover this fault. `pkp/pkp-lib#10632` (closed, 2024) fixed
  `VirtualArrayIterator`'s handling of a page size of 0, one symptom;
  `pkp/pkp-lib#13982` and its PRs `pkp/pkp-lib#13983` and
  `pkp/pkp-lib#13984` change the page number in `getRangeInfo()`, not
  the page size.
- Unverified: the 3.4 and 3.3 symptoms (code only); whether `main` and
  3.5 still open the Tasks panel's grid from the header; the
  import/export, Subscriptions and Payments grids, the OJS home page
  list and the comments pages on screen; MySQL and MariaDB (the code
  does not depend on the database); PHP 7 on 3.3, where the division is
  a warning.
