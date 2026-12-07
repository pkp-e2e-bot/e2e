# Users lists filtered by a role ("Merge user", the Settings wizard) still list people whose role has ended

- **Severity** low
- **Effort** small
- **Kind** defect
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: none (read in the code; roles carry no end dates)
  - 3.3: none (read in the code; roles carry no end dates)
- **Introduced** `pkp/pkp-lib#10557`, a pull request with no issue behind it · [730cc7f4aa](https://github.com/pkp/pkp-lib/commit/730cc7f4aaf5a38ae55e79934d1586eb5e136ff6) · 2024-10-25 · Dulip Withanage (withanage)
- **Upstream** `pkp/pkp-lib#13873` (open), this report's origin; fix in PRs `pkp/pkp-lib#13875` (main) and `pkp/pkp-lib#13874` (stable-3_5_0), open, not yet merged; this report recommends a narrower change (Proposed fix)
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13873`
- **Checked** 2026-12-07, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

A manager ends one of a user's roles, for example a Layout Editor's,
with "Remove Role". The "Merge user" window and the Settings wizard's
"Users" tab both let a manager filter their users list by role. Filtered
by "Layout Editor", both lists still show the former Layout Editor
beside the current ones, although the row's own "Roles" cell no longer
names the role.

The lists mislead: a manager looking for the people who hold a role is
shown people who no longer hold it. The row's "Roles" cell shows the
truth, so a careful reader can tell them apart.

From 3.5 on, "Remove Role" and "Remove User" end a role rather than
delete it, so every journal, press or server that has taken a role away
from someone shows this.

## Impact

- **Lost**: nothing. Picking the former Layout Editor in "Merge user"
  merges into that account like any other. The "Confirm" dialog names
  both usernames, and the ended role stays ended after the merge.
- **Who**: managers using "Merge user", and the Site Administrator on
  the Settings wizard's "Users" tab, once anyone has had a role ended.
- **Way round**: the row's "Roles" cell, or the user's roles page,
  shows the roles the user holds now.

Low: no screen acts on the filtered list as a whole. One that did, such
as an email to everyone holding a role, would raise it.

## Steps to reproduce

Preconditions: PKP's default test dataset for `main` (pkp/datasets
e4e9f49d, 2026-12-07). The steps name each app's values:

| | OJS | OMP | OPS |
|---|---|---|---|
| user | "Stephen Hellier" | "Stephen Hellier" | "Carlo Corino" |
| search for | "Hellier" | "Hellier" | "Corino" |
| role to end | "Layout Editor" | "Layout Editor" | "Author" |
| role kept | "Reviewer" | "External Reviewer" | "Reader" |

Ending one role:

1. Sign in as `rvaca`.
2. Open Settings › Users & Roles. Type "Hellier" ("Corino" on OPS) in
   the search box and press Enter.
3. On the "Stephen Hellier" row ("Carlo Corino" on OPS) press "Options"
   ("…"), then "Edit".
4. On the "Layout Editor" row ("Author" on OPS) press "Remove Role". The
   dialog asks "Are you sure you want to remove this role? The user will
   lose access and permissions associated with it."; press "Remove
   Role". The row now reads "User Removed From Role", with today's date
   as its end date.
5. Back on Settings › Users & Roles, search for "Hellier" ("Corino")
   again. The row's "Roles" reads "Reviewer" ("External Reviewer" on
   OMP, "Reader" on OPS).

The "Merge user" window:

6. Search for "Inoue". On the "Minoti Inoue" row press "Options", then
   "Merge user".
7. In the "Merge user" window press "Search". In the list that reads
   "All Roles" choose "Layout Editor" ("Author" on OPS), then press
   "Search".

The Settings wizard:

8. Sign in as `admin`. Open Administration › "Hosted Journals"
   ("Hosted Presses", "Hosted Servers"). Press the arrow on the
   `publicknowledge` row, then "Settings wizard", then the "Users" tab.
9. Press "Search", choose "Layout Editor" ("Author" on OPS), press
   "Search".

**Expected**: in steps 7 and 9 the list holds the current Layout
Editors only, "Graham Cox". On OPS it holds every author but Carlo
Corino.

**Observed**: in steps 7 and 9 the list holds "Graham Cox" and
"Stephen Hellier", "1 - 2 of 2 items". Stephen Hellier's "Roles" cell
reads "Reviewer" ("External Reviewer" on OMP). On OPS, filtered by
"Author", "Carlo Corino" heads the list, his "Roles" cell reading
"Reader".

## Cause

`PKP\user\Collector::buildUserGroupFilter()`
(`lib/pkp/classes/user/Collector.php`, line 512 on `main`, 501 on 3.5)
reads the account status as a role status:

```php
if ($this->status === self::STATUS_ALL) {
    $this->userUserGroupStatus = UserUserGroupStatus::STATUS_ALL;
}
```

`filterByStatus(STATUS_ALL)` means "enabled and disabled accounts".
The line also sets the role status to `STATUS_ALL`, so the subquery on
`user_user_groups` drops both date conditions: a user group, role,
stage or context filter then matches an assignment whose `date_end`
has passed. It also overwrites a role status the caller set with
`filterByUserUserGroupStatus()`.

The legacy users grid behind both screens,
`UserGridHandler::loadData()`, calls `filterByStatus(STATUS_ALL)` to
include disabled accounts, then `filterByUserGroupIds()` for the role
chosen. So the role filter lists everyone who ever held the role.

The line came in with 730cc7f4aa, whose subject reads " User search
API, return all current and future us / ers, when search status = all"
(`pkp/pkp-lib#10557`). The pull request asked for users whose role
starts on a later date. Dropping the start-date condition gave that,
and dropping the end-date condition let ended roles in too. Roles have
had end dates since 459aac972d (`pkp/pkp-lib#9462`, committed
2024-01-05).

Reach:

- the "Merge user" window and the Settings wizard's "Users" tab, through
  `UserGridHandler` (walked, three apps);
- the "Editorial Masthead" and "Editorial History" pages:
  `UserGroup\Repository::getMastheadUserIdsByRoleIds()` asks for
  `STATUS_ACTIVE` or `STATUS_ENDED` and gets every holder of the role.
  The query returns too many users, but `AboutContextHandler` checks
  each user's role dates again (`withActive()`, `withEnded()`), so the
  pages show the right people (walked before and after a "Remove User",
  three apps);
- `PKPStatsUserController::get()` (`api/v1/stats/users`) with
  `status=all`: each role's count includes people whose role has ended
  (code). No screen sends `status=all`; the statistics page uses the
  default, `STATUS_ACTIVE`;
- the users API, `PKPUserController::getMany()`, defaults to
  `STATUS_ALL`. Three screens read it, and there the broad list is
  wanted:
  - Settings › Users & Roles keeps listing a user whose roles here have
    all ended, with an empty "Roles" cell;
  - the invitation's user search finds such a user;
  - the dashboard's "Assigned To" filter (`PKPSubmissionFilters`, roles
    manager and sub-editor) offers a section editor after "Remove User".
    Picking him lists the submissions still assigned to him: 15 active
    ones on OJS, 3 on OMP, 1 on OPS (walked). This is the one filter
    that finds them;
- the other `filterByStatus(STATUS_ALL)` callers (task participants,
  file uploaders, review assignments, Crossref) filter by user IDs
  only, which skips `buildUserGroupFilter()`.

## Proposed fix

Recommended: the grid asks for the role's current holders, and the
collector keeps a role status the caller set
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/role-filter-lists-ended-roles/fix.diff)).

`UserGridHandler::loadData()`:

```php
if ($filter['userGroup'] ?? false) {
    $collector->filterByUserGroupIds((array) $filter['userGroup'])
        ->filterByUserUserGroupStatus(UserUserGroupStatus::STATUS_ACTIVE);
}
```

`Collector::buildUserGroupFilter()` works out the role status in a local
variable instead of overwriting the property. It uses `STATUS_ALL` only
when the account status is `STATUS_ALL` and the caller set no role
status with `filterByUserUserGroupStatus()`:

```php
$userUserGroupStatus = $this->status === self::STATUS_ALL && !$this->userUserGroupStatusIsSet
    ? UserUserGroupStatus::STATUS_ALL
    : $this->userUserGroupStatus;
```

`filterByUserUserGroupStatus()` sets `$userUserGroupStatusIsSet`, and
the two `when()` clauses read the local variable.

The fix was tried on `main`, on all three apps. With it, steps 7 and 9
list "Graham Cox" alone (on OPS, every author but Carlo Corino). After
"Remove User" on David Buskins, three screens read the same with the
fix as without it:

- Settings › Users & Roles still lists him, with an empty "Roles" cell;
- the "Editorial Masthead" drops him;
- the "Editorial History" lists him.

The dashboard's "Assigned To" still offers him. The diff carries
`main`'s line numbers. It applies to `stable-3_5_0` as it stands, the
hunks about ten lines higher, and the steps show the same result there
with it.

This beats the two broader changes because it keeps both purposes the
code serves. The grid's role filter means "who holds this role", while
the users API's `STATUS_ALL` keeps every assignment in the journal for
the lists above, which use it.

**Alternatives**:

- `pkp/pkp-lib#13875` (tried on `main`, three apps). It makes every
  `STATUS_ALL` query without a role status return current and future
  holders. Steps 7 and 9 then list the current holders only, and the
  masthead pages stay right. But Settings › Users & Roles then drops a
  user whose roles have all ended: after "Remove User" on David Buskins,
  a search for "Buskins" reads "Current Users (0)", against one row
  without the change. "Assigned To" also stops offering an editor whose
  role has ended (read in the code), so the submissions still assigned
  to him can no longer be found with that filter.
- The same narrowing kept inside the collector (current and future
  holders whenever a user group, role or stage filter is set). It was
  tried on `main` and fixes steps 7 and 9, but "Assigned To" filters
  by role, so it would stop offering the former editor too (read in the
  code).

**What goes with it**:

- Behaviour that changes:
  - the grid's role filter no longer lists a holder whose role starts
    on a later date. `STATUS_ACTIVE` leaves future starts out, as
    every collector query does by default;
  - `api/v1/stats/users?status=all` keeps counting ended holders,
    since it sets no role status. Today its total (every assignment in
    the journal) and its per-role counts use the same rule, and the fix
    leaves them that way.
- No stored data needs repair.
- Guard: no unit test covers `PKP\user\Collector` yet. Add one that
  ends a role and checks that an explicit
  `filterByUserUserGroupStatus()` survives `filterByStatus(STATUS_ALL)`.
  Add an e2e scenario for the "Merge user" filter after "Remove Role".

Small: a few lines in two pkp-lib files and a unit test, tried on three
apps on `main` and 3.5.

## Evidence

- Kept script:
  [walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/role-filter-lists-ended-roles/walk.js)
  (helpers in `lib.js` beside it) takes Steps 1–9 on all three apps.
  `NB=1` reads Settings › Users & Roles, "Editorial Masthead" and
  "Editorial History" around a "Remove User" on David Buskins. `DASH=1`
  takes the "Assigned To" case: "Remove User" on David Buskins as
  `rvaca`, then Dashboard › "Active submissions" › "Filters" ›
  "Assigned To", "Buskins" typed. Run on a dataset install:
  `PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/role-filter-lists-ended-roles/walk.js`,
  with `PKP_E2E_LINE=stable-3_5_0` in front for 3.5.
- The fix trials: `node bin/try-fix.js apply shared/playwright/checks/issues/role-filter-lists-ended-roles/fix.diff ojs omp ops`,
  then the walks. `pr-13875.diff` beside it is the PR's change
  rewritten against the app root, tried the same way.
- Tips walked (PostgreSQL, PHP 8.3, the dataset reloaded before each
  walk): `main` OJS baf7bfcec1, OMP 8ce492d9b, OPS 8302ec2302, pkp-lib
  33a47e07db, ui-library 45fea10b; `stable-3_5_0` OJS 2a8ff45160, OMP
  a8787f4f6, OPS 92278a87ad, pkp-lib c9944f479a, ui-library da8eeb50.
  3.5 shows the same rows as `main` on all three apps.
- 3.4 and 3.3 (lib/pkp `origin/stable-3_4_0` c0bff44f51 and
  `origin/stable-3_3_0` 1b0700cb7f; apps `upstream/` 792fe5d38b and
  51f4b53f37): `user_user_groups` has no `date_start` or `date_end`
  (`RolesAndUserGroupsMigration` on both; 3.3's
  `PKPUserQueryBuilder.inc.php` reads no dates), and removing a role
  deletes its row.
- `PKPSubmissionsListPanel` also builds an "Assigned To" field, but
  only when `includeAssignedEditorsFilter` is true, which nothing in the
  three apps sets.
- Not walked: a role that starts on a later date (no screen makes one on
  the dataset; read in the code); `api/v1/stats/users?status=all` (no
  screen sends it); `pkp/pkp-lib#13874`. MySQL not checked; the query
  has no database-specific part.
- Related, a different method: `pkp/pkp-lib#13498` (open), the
  role-name search in `Collector::buildSearchFilter()` also matching
  ended roles.
