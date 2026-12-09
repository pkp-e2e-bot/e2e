# A Site Administrator holding only Reader in a journal gets an "Error" window on every editorial page

- **Severity** low
- **Effort** small
- **Kind** regression
- **Crash** script
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: none (code; the old "Submissions" page)
  - 3.3: none (code; the old "Submissions" page)
- **Introduced** `pkp/pkp-lib#9469` for `pkp/pkp-lib#8887` · [aafa2d5](https://github.com/pkp/pkp-lib/commit/aafa2d56e5e0402ddf100d04465e3aa77a0279c9) · 2023-09-26 · Vitalii Bezsheiko (Vitaliy-1)
- **Upstream** pkp/pkp-lib#13386 (open), the same fault met on pkp's side, asking for the menu to be hidden; its PRs pkp/pkp-lib#13575 (`main`) and pkp/pkp-lib#13574 (3.5), open, hide the "Editor Dashboard" group only
- **Tracked in** U08 [A22](https://github.com/pkp/e2e/blob/main/docs/specs/U08-navigation-menus-and-site-chrome.md#a22) · [pkp-lib triage](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), the row of `pkp/pkp-lib#13386`
- **Checked** 2026-12-09, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

Update 2026-12-09: this report now also covers `pkp/pkp-lib#13386`.
The steps gain the side menu's search (step 6), which fails the same
way, and Proposed fix says what that issue's open pull request does.

## Summary

A Site Administrator whose manager role in a journal has been removed keeps
the manager's side menu there. Every editorial page of that journal then
opens with a window "Error", "The current role does not have access to
this operation.". On 3.5 the dashboard's page script also fails in the
browser.

"Editor Dashboard" offers none of its usual lists ("Assigned to me",
"Active submissions" and the rest). On `main` it holds only the search
box, and a search there opens the same window and finds nothing, so the
dashboard leads to no submission. On 3.5 the page shows the journal's
submissions in one list headed "undefined (…)". The window closes with "OK" and the page behind
it works (Tools, Statistics, a journal's Settings).

The manager role can only be removed while the administrator holds
another role there, so in practice this is an administrator left with
Reader alone.

## Impact

- **Lost**: nothing stored. On `main` the administrator cannot reach a
  submission of that journal from the dashboard, so cannot open its
  workflow or record a decision from there; opening one by its address
  was not checked. On 3.5 opening one from the list was not checked.
- **Who**: a Site Administrator who holds Reader alone in a journal. An
  administrator with no role at all there would meet the same in the
  code, but the screens cannot leave one in that state: they make no
  second administrator, and the creator of a journal becomes its manager.
- **Way round**: another manager of the journal gives the administrator
  the manager role again on Settings › "Users & Roles"; with it, `admin`
  sees the full dashboard (as before step 2). Whether the administrator
  can give it to themselves from the screens was not checked.

Low: a rarely met setup, nothing lost, and a way round on screen. It
would be medium if the administrator could not reach the journal's
submissions any other way and no other manager could restore the role.

## Steps to reproduce

Preconditions:
- PKP's default test dataset, OJS `main` (OMP and OPS the same, with the
  names in brackets). `admin` holds "Site administrator" and "Journal
  manager" in `publicknowledge`.

Steps:
1. Sign in as `admin`.
2. User menu › "View Profile" › "Roles": under "Journal of Public
   Knowledge" ("Public Knowledge Press", "Public Knowledge Preprint
   Server"), tick "Reader" and press "Save".
3. Settings › "Users & Roles" › "Users": search "admin", then the row's
   "…" › "Edit".
4. On the "Journal manager" ("Press manager", "Preprint Server manager")
   row press "Remove Role", then "Remove Role" in the window.
5. Open the editorial dashboard by its address,
   `/index.php/publicknowledge/en/dashboard/editorial` (the side menu's
   "Editor Dashboard" item only opens or closes its group).
6. In the side menu, press "Editor Dashboard" to open its group, then
   type "Signalling" ("Survival", "lactation") in its "Search
   submissions" box and press Enter.
7. Open "Tools", "Statistics" › "Articles" ("Monographs", "Preprints") and
   "Settings" › "Website" from the side menu.

Step 2 is needed only to make step 4 possible: without it, "Remove Role"
answers "You cannot remove the role. At least one role must be assigned
to the user.".

**Expected**: as before step 2, when `admin` was the journal's manager:
"Editor Dashboard" lists "Assigned to me", "Active submissions" and the
other views with their counts, the search lists "Search Results (1)",
and no page opens with an error.

**Observed**: each page of steps 5 to 7 opens with this window:

```
Error
The current role does not have access to this operation.
OK
```

The side menu offers "Editor Dashboard", "Start A New Submission", "DOIs",
"Settings", "Content" (OJS, OMP), "Statistics", "Tools" and
"Administration". "Editor Dashboard" holds the "Search submissions" box and
no views; the dashboard opens on "Search Results (0)", "No Items". The
side menu's count request answers 401 on every page:

```
GET /index.php/publicknowledge/api/v1/_submissions/viewsCount?assignedWithRoles[]=1&assignedWithRoles[]=16&assignedWithRoles[]=17&assignedWithRoles[]=4097
401 {"error":"user.authorization.roleBasedAccessDenied","errorMessage":"The current role does not have access to this operation."}
```

and on the dashboard `GET …/api/v1/_submissions/assigned?…` answers the
same 401. Step 6's search sends that request with the phrase and gets
the same answer, so the window opens again over "Search Results (0)":

```
GET /index.php/publicknowledge/api/v1/_submissions/assigned?searchPhrase=Signalling&assignedWithRoles[]=1&assignedWithRoles[]=16&assignedWithRoles[]=17&assignedWithRoles[]=4097&offset=0&count=30&page=1&perPage=30
401 {"error":"user.authorization.roleBasedAccessDenied","errorMessage":"The current role does not have access to this operation."}
```

Tools, Statistics and the journal's Settings › Website open behind the
window. On a press and a server, Settings › Website gives the
access-denied page instead, a separate fault: there an administrator
without a manager role is refused every Settings page
([Journal identity & about pages, A1](https://github.com/pkp/e2e/blob/main/docs/specs/U07-journal-identity-and-about-pages.md#a1)).

[3.5: no step 6; "Editor Dashboard" has no search box and no views. The dashboard's
heading reads "undefined (20)" (OMP "undefined (18)", OPS
"undefined (19)") over a list of the journal's submissions, and on OJS and
OMP the browser console logs
`TypeError: ….currentUserAssignedRoles.forEach is not a function`
26 and 24 times while the list renders.]

## Cause

The side menu follows pkp/pkp-lib#7392, under which a Site Administrator
acts as a manager in every context. `PKPTemplateManager::setupBackendPage()`
builds the menu from the handler's `ASSOC_TYPE_USER_ROLES`.
`UserRolesRequiredPolicy` fills that from the context's groups and the
site's, so the administrator's site-wide `ROLE_ID_SITE_ADMIN` grants
"Editor Dashboard" and the manager's entries. `PKPDashboardHandler`
admits the same role to the editorial dashboard.

The editorial dashboard's own code, added by pkp/pkp-lib#8887, does not
count that role:

- `PKPBackendSubmissionsController::getGroupRoutes()` (lib/pkp
  `api/v1/_submissions/`) gives the `assigned` route a `has.roles` list
  of manager, sub-editor, assistant and author, and the `viewsCount`
  route the same with reviewer, both without `ROLE_ID_SITE_ADMIN`. `PolicyAuthorizer` builds its
  role map from those lists, and `RoleBasedHandlerOperationPolicy` refuses
  the request with `user.authorization.roleBasedAccessDenied`. The side
  menu (ui-library `SideNav.vue`) asks `viewsCount` for the site admin's
  views on every page that shows "Editor Dashboard", and `useFetch`'s
  default error handling turns the 401 into the window.
- `Repository::getDashboardViews()` and `getSearchView()` (lib/pkp
  `classes/submission/Repository.php`) read the user's roles with
  `RoleDAO::getByUserId($user->getId(), $context->getId())`, which matches
  the context's groups only. The site admin role never reaches `$roleIds`,
  so no editorial view (each lists `ROLE_ID_SITE_ADMIN` among its roles)
  passes `filterViewsByUserRoles()`. `$canAccessUnassignedSubmission`,
  which tests for `ROLE_ID_SITE_ADMIN`, stays false. `getDashboardViews()`
  feeds the side menu's "Editor Dashboard" group
  (`PKPTemplateManager::setupBackendPage()`), the dashboard page
  (`PKPDashboardHandler`) and the counts (`getViewsCount()`).

The 3.4 "Submissions" page this replaced read the roles from
`ASSOC_TYPE_USER_ROLES` and called `_submissions`, which admits the site
admin. So on 3.4 an administrator without a role listed every submission
there.

Reach:
- On 3.5 the dashboard, without views, falls back to `_submissions`, which
  admits the site admin and filters by the request's context
  (`getSubmissionCollector()`), hence the one unlabelled list (read in
  the code; 20 is the dataset journal's count).
- The DOIs page's list and the workflow window call the submissions API
  (`PKPSubmissionController`), whose seven route groups admit no
  `ROLE_ID_SITE_ADMIN` either. The DOIs list answers 401 (seen on
  screen), and so does opening a submission once the dashboard lists them
  (seen with the fix below in). This gap predates the dashboard: 3.4's
  `PKPSubmissionHandler` lists the same roles.
- The `reviews` route lacks the site admin too; the editorial dashboard
  does not call it, so the fix leaves it.

## Proposed fix

A proposal: make the editorial dashboard count the site admin role, the
way pkp/pkp-lib#7392 did for the other routes. Add `ROLE_ID_SITE_ADMIN`
to the `assigned` and `viewsCount` routes of
`PKPBackendSubmissionsController`. In `Repository::getDashboardViews()`
and `getSearchView()`, add it to `$roleIds` when the user holds it
site-wide, with the `hasRole([Role::ROLE_ID_SITE_ADMIN], Application::SITE_CONTEXT_ID)`
check the same class already makes (`classes/submission/Repository.php`
lines 214, 533, 593). The change is
[fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/admin-without-role-dashboard-error/fix.diff).

What it leaves: opening a submission the dashboard now lists, and the
DOIs page, still open the "Error" window, because the submissions API
(`PKPSubmissionController`) admits no site admin. Whether a Site
Administrator without a journal role should reach the workflow and the
DOIs list is a scope decision for the team (how far #7392 reaches). If
yes, the same role goes into `PKPSubmissionController`'s route groups;
that part was not tried and would make the effort medium.

Tried on `main` in all three apps. The steps then showed every view with
its count ("Active submissions" 17, 16 and 1), step 6's search listed
"Search Results (1)", and no window opened on the dashboard, Tools,
Statistics or Settings. The journal's manager, a section editor and an
author saw the same dashboard, counts and refusals with the fix in and
out.

The open pull request for `pkp/pkp-lib#13386` (`pkp/pkp-lib#13575`,
`pkp/pkp-lib#13574` for 3.5), tried on `main` in all three apps, hides
the side menu's "Editor Dashboard" group; the dashboard's own address
still opens with "Error" over "Search Results (0)".

**Alternatives**
- Hide "Editor Dashboard" from an administrator without an editorial role
  in the journal (the pull request above): goes against #7392 and leaves
  the dashboard's address failing.
- Treat the site admin as a manager centrally (`PolicyAuthorizer`'s role
  map, or `RoleBasedHandlerOperationPolicy`): would also open the
  submissions API, but changes every API's authorization at once.

**What goes with it**
- A site administrator who holds Section editor or Assistant in a
  journal, and no manager role, now sees every submission there in the
  views and the search, not only their assigned ones. That follows
  #7392's rule and is likely intended; not walked.
- Users who are not site administrators are unchanged: `hasRole()` is
  false for them. For a site administrator the added role reaches every
  view the request does not narrow: `getViewsCount()` passes the
  request's `assignedWithRoles`, and without it `getDashboardViews()`
  skips the `$selectedRoleIds` intersect, so a site admin holding only
  Author would get the editorial counts. The side menu always sends the
  list, so no screen shows it; adding the role only when
  `$selectedRoleIds` is empty or includes `ROLE_ID_SITE_ADMIN` keeps
  the narrowing explicit.
- Backport to 3.5: the route lines and the `getDashboardViews()` hunk
  apply; 3.5 has no `getSearchView()`. Not tried on 3.5, so whether it
  also ends 3.5's `TypeError` and "undefined (…)" heading is unverified.
- The guard: a unit test on `getDashboardViews()` for a site admin with no
  editorial role in the context, or an e2e case on U08's Planned list (the
  administrator with Reader alone opens the dashboard and sees the views
  with no window).

Small: a few lines in two pkp-lib files and a test, for the dashboard
alone; medium with the submissions API.

## Evidence

- Kept script: [walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/admin-without-role-dashboard-error/walk.js)
  with [lib.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/admin-without-role-dashboard-error/lib.js),
  run on an install reset to the default dataset (pkp/datasets `4442b7e2`
  on 2026-12-09, `e8dafbc` before):
  `PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/admin-without-role-dashboard-error/walk.js`
  (`noreader` as its argument walks the steps without step 2, `nb` the
  neighbour check; on 3.5 `PKP_E2E_LINE=stable-3_5_0` in front). Step 6
  is taken on `main` only (3.5 has no box). Before step 2 it reads the dashboard as the dataset's
  `admin` (the control: views, counts, no window). It also reads the DOIs
  page, and, only when the dashboard lists "Active submissions", that view
  and its first submission.
- The fix, tried with `node bin/try-fix.js apply shared/playwright/checks/issues/admin-without-role-dashboard-error/fix.diff ojs omp ops`,
  then the script, its `nb` mode, a revert and `nb` again. The pull
  request's change, cut to its `PKPTemplateManager.php` hunk (its unit
  test left out), is
  [fix-pr13575.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/admin-without-role-dashboard-error/fix-pr13575.diff),
  tried the same way; `pkp/pkp-lib#13574` holds the same lines for 3.5
  and was not tried there.
- Walked 2026-12-09: `main` and 3.5 on OJS, OMP and OPS, the steps,
  PostgreSQL. Tips: `main` ojs a57f39a5c9, omp 7f411086e3, ops
  309f8eef78 (lib/pkp ec9b4fe8c2, lib/ui-library 33d2f897);
  `stable-3_5_0` ojs de74352074, omp f9910f58ef, ops d32fe2c0b1 (lib/pkp
  ce61febf00, lib/ui-library da8eeb50). The code lines the Cause names
  read the same on both tips (`getSearchView()` came with
  `pkp/pkp-lib#12932`, e9b2da7294, and copies `getDashboardViews()`'s
  role read). 3.5 showed the same window, the "undefined (20)" heading
  and 26 and 24 `TypeError`s as before. On `main` the first walk of OJS
  and OMP took step 6 on a second walk.
- Walked 2026-10-03: the steps and `noreader`. Tips: `main` ojs b84f8e2e44 (lib/pkp ddd8ab243a,
  lib/ui-library 64d67363), omp 3b0ecf794c and ops c8af945bb7 (lib/pkp
  3dc90c81a6, lib/ui-library 280f98c5); `stable-3_5_0` ojs 091fb65453,
  omp 9c5e24246c, ops 38b61882d3 (lib/pkp cf3f984335, lib/ui-library
  d4e01883).
- Behind Who's no-role sentence: `rvaca`'s "Remove User" on `admin` is
  refused ("You do not have sufficient permissions to administer this
  user. …"); `UserGridHandler` and `PKPUserController` only test
  `ROLE_ID_SITE_ADMIN`, and `PKPContextService::add()` makes the
  creating user the new context's manager.
- Not checked: opening a submission by its workflow address on `main`
  or from 3.5's list as the Reader-only administrator; whether that
  administrator can give themselves the manager role again; what else
  3.5's `TypeError` stops.
- Code read: on `main` and 3.5, `PKPTemplateManager::setupBackendPage()`,
  `UserRolesRequiredPolicy`, `PolicyAuthorizer`,
  `RoleBasedHandlerOperationPolicy`, `PKPBackendSubmissionsController`,
  `PKPSubmissionController`, `Repository::getDashboardViews()` /
  `getSearchView()` / `mapDashboardViews()`, `RoleDAO::getByUserId()`,
  `PKPDashboardHandler`, ui-library `SideNav.vue`. 3.4 and 3.3 (pkp-lib
  `stable-3_4_0` 9e41f10273, `stable-3_3_0` ac3fa73402; read again
  2026-12-09 at c0bff44f51 and 1b0700cb7f, unchanged): no
  `DashboardView`; `PKPBackendSubmissionsHandler` admits
  `ROLE_ID_SITE_ADMIN`, and `DashboardHandler` (3.4) and the `_submissions`
  list read `ASSOC_TYPE_USER_ROLES`, where `UserRolesRequiredPolicy` adds
  the site admin role. All the code at fault is in lib/pkp; the apps'
  own repositories were not read.
- Introduced: `git blame` on the `viewsCount` route lines leads to
  fca196cf22 (pkp/pkp-lib#10766, which moved the routes), and `git log -S`
  to aafa2d5, which added the route without the site admin and
  `getDashboardViews()` with the context-only role read.
- Not driven: a site administrator holding Section editor or Assistant
  without a manager role (needs an accepted invitation); MySQL (nothing
  here depends on the database).
