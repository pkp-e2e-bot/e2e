# The role invitation email writes role dates as `Y-m-d` instead of the journal's "Date (Short)" format

- **Severity** low
- **Effort** small
- **Kind** defect
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: none (code; no "Invite to a role")
  - 3.3: none (code; no "Invite to a role")
- **Introduced** `pkp/pkp-lib#10472` for `pkp/pkp-lib#10459` · [7e3a26ea83](https://github.com/pkp/pkp-lib/commit/7e3a26ea83db5428a8747b7dba574259e749cf98) · 2024-09-26 · Dimitris Efstathiou (defstat)
- **Upstream** `pkp/pkp-lib#13906` (open), this report's origin; no pull request names it
- **Tracked in** [`docs/tracking/pkp-lib-triage.md`](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `pkp/pkp-lib#13906`
- **Checked** 2026-12-08, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

When a manager invites someone to a role, the email always writes the
role dates as `Y-m-d`, whatever the journal's "Date (Short)" format is
(Settings › Website › "Setup" › "Date & Time"). That covers the start
date of the offered role and of each role the person already holds,
and the end date of a current role that has one. With `d.m.Y` chosen,
the email reads "Starting from 2026-12-07" where the invitation wizard
and the Users list show that start date as "07.12.2026".

The days are right and the invitation works, but a reader used to
another order of day, month and year has to read the dates twice.

## Impact

- **Lost**: nothing; the dates come in a form the journal did not
  choose and its readers may not use.
- **Who**: every person invited to a role, existing account or new,
  on a journal, press or server whose "Date (Short)" format is not
  the default `Y-m-d`.
- **Way round**: none: the journal's date setting does not reach this
  email, and the wizard has no date setting of its own.

Low: only the dates' form is wrong, and the task completes.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for `main` (OJS, OMP or OPS), context
  `publicknowledge`, English as its primary language.
- Nothing else: Carlo Corino (`ccorino`, OJS and OPS) and Arthur Clark
  (`aclark`, OMP) already hold "Author" and "Reader", started the day
  the dataset was built (2026-12-07 in today's dumps).

Steps:

1. Sign in as `rvaca`.
2. Settings › Website › "Setup" › "Date & Time". Under "Date (Short)"
   choose the `d.m.Y` choice (shown as today's date, "08.12.2026").
   Press "Save".
3. Settings › Users & Roles, press "Invite to a role".
4. In "Search for a user by email address" type
   `ccorino@mailinator.com` (OMP: `aclark@mailinator.com`) and press
   "Search User". The roles table lists "Reader" and "Author" with the
   start date "07.12.2026".
5. In the new role row choose "Section editor" (OMP "Series editor",
   OPS "Moderator"), today as the start date, and "Appear on the
   masthead". Press "Save And Continue".
6. Press "Invite user to the role".
7. Open the email "You are invited to new roles" sent to Carlo Corino
   (Arthur Clark).

**Expected**: the role dates follow the journal's "Date (Short)"
format, as the wizard's table did in step 4:

```
Author
Starting from 07.12.2026
Reader
Starting from 07.12.2026
Section editor
Starting from 08.12.2026
```

**Observed**: the email writes them as year-month-day:

```
Author
Starting from 2026-12-07
Reader
Starting from 2026-12-07
Section editor
Starting from 2026-12-08
```

The Users list (Settings › Users & Roles) shows the same start dates
as "07.12.2026" and, once the invitation is accepted, "08.12.2026".

## Cause

`UserRoleAssignmentInvitationNotify::getUserUserGroupSection()`
(`lib/pkp/classes/mail/mailables/UserRoleAssignmentInvitationNotify.php`)
puts each role's dates into the
`emails.userRoleAssignmentInvitationNotify.userGroupSection` string
("Starting from {$dateStart}") and the
`…userGroupSectionEndingDate` string ("Ending at {$dateEnd}") exactly
as `UserGroupHelper` holds them, without formatting them for the
context. It has done so since the email came in with role invitations
(7e3a26ea83). The rule it breaks is the one the rest of the
application follows: dates shown to people use the context's
localized date format, read through `Context::getLocalizedDateFormatShort()`
or `…Long()`.

`UserGroupHelper::fromArray()` and `fromUserUserGroup()` pass both
dates through its private `formatDate()`, which writes `Y-m-d`. That
normalisation came with 0c717f4e17 (`pkp/pkp-lib#11679` for
`pkp/pkp-lib#11417`, whose list recorded the email showing the
database's raw timestamp); it fixed the timestamp, not the format. The
helper's value is also what accepting the invitation reads back
(`UserRoleAssignmentReceiveController`, `Carbon::parse()` on
`$userGroupHelper->dateStart`), so `Y-m-d` is right there and wrong
only once it reaches the email.

Reach:

- the "newly assigned roles" section ({$rolesAdded}) and the
  "already assigned roles" section ({$existingRoles}): both, seen on
  screen in the three apps on `main` and 3.5;
- "Ending at …" for a current role with an end date: the same code
  path (code; the dataset holds no role with an end date and the wizard
  offers none for a new role);
- invitations to an address with no account: the same
  {$rolesAdded} section (code);
- the email is built in the context's primary language
  (`UserRoleAssignmentInvite::getMailable()`), so the format to use is
  that language's (code);
- the sister email about the same role dates,
  `UserRoleMastheadUpdateNotify::setData()`, formats them with the
  context's long date format; the review emails
  (`ReviewAssignmentEmailVariable::formatDate()`) and the editorial
  task email (`EditorialTaskEmailVariable`) with the short one (code).
  No other mailable or email variable prints a date unformatted
  (search of `lib/pkp/classes/mail`).

## Proposed fix

Format the dates where the email is written, in
`UserRoleAssignmentInvitationNotify`, with the context's short date
format in the email's language, like
`ReviewAssignmentEmailVariable::formatDate()` (which reads the date
with `strtotime()`; the diff reads it with `Carbon::parse()` and, when
that fails, leaves the value as it was), and leave
`UserGroupHelper`'s `Y-m-d` alone for the accept path
([`fix.diff`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/invitation-email-role-dates-ignore-date-format/fix.diff)):

```diff
+use Carbon\Carbon;
+use Carbon\Exceptions\InvalidFormatException;
 use Illuminate\Support\Collection;
 use PKP\context\Context;
+use PKP\core\PKPString;
…
-                    'dateEnd' => $userUserGroup->dateEnd
+                    'dateEnd' => $this->formatDate($userUserGroup->dateEnd, $context, $locale)
…
-                'dateStart' => $userUserGroup->dateStart,
+                'dateStart' => isset($userUserGroup->dateStart) ? $this->formatDate($userUserGroup->dateStart, $context, $locale) : null,
…
+    private function formatDate(string $date, Context $context, string $locale): string
+    {
+        try {
+            return Carbon::parse($date)
+                ->locale($locale)
+                ->translatedFormat(PKPString::convertStrftimeFormat($context->getLocalizedDateFormatShort($locale)));
+        } catch (InvalidFormatException $e) {
+            return $date;
+        }
+    }
```

The short format is the one the same dates already use on screen: the
invitation wizard's roles table and the Users list's "Start Date"
column both go through ui-library's `formatShortDate()`, which reads
the context's `dateFormatShort`. Tried on `main` in the three apps:
the email's dates then follow "Date (Short)", and accepting the
invitation stores the same start date with the fix in and out.

**Alternatives**:

- The long format ("December 8, 2026"), as `UserRoleMastheadUpdateNotify`
  writes the same role dates: equally reasonable in prose, but then the
  email and the wizard's table show one date two ways; the team may
  prefer it for consistency between the two emails.
- Change `UserGroupHelper::formatDate()` to the context format: no,
  the accept controller parses that value back, and a format such as
  `m/d/Y` or `d.m.Y` would be read wrongly or not at all.

**What goes with it**: no stored data changes, since the email is
built at sending. The file is identical on `stable-3_5_0`, so the diff
applies there as written. Guard: a Planned item in the e2e spec U06
(the invitation email's role dates follow "Date (Short)"); pkp-lib has
no mailable unit tests to extend.

Small: a few lines in one pkp-lib class, following the review emails'
pattern, no data repair.

## Evidence

- Kept script:
  [`shared/playwright/checks/issues/invitation-email-role-dates-ignore-date-format/walk.js`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/invitation-email-role-dates-ignore-date-format/walk.js)
  (helpers in `lib.js` beside it; `invite()`, `invitationEmail()` and
  `accept()` copied from the U06 A11 walk). It takes the Steps on an
  install loaded from PKP's default test dataset and reads the email
  from the mail catcher. From the repo root, after resetting the
  dataset fleet (`npm run fleet-prep -- --feature <f> --dataset <n> --reset`):
  `PROBE_FEATURE=<f> PROBE_AGENT=<run> node bin/probe.js all shared/playwright/checks/issues/invitation-email-role-dates-ignore-date-format/walk.js`
  (`neighbour` as a last argument for the neighbour check, which
  accepts the invitation and reads the Users list;
  `PKP_E2E_LINE=stable-3_5_0` in front for 3.5).
- Walked 2026-12-08 on PostgreSQL, PHP 8.3, the datasets of
  pkp/datasets `e4e9f49d`: `main` OJS `baf7bfcec1`, OMP `8ce492d9bc`,
  OPS `8302ec2302`, each with pkp-lib `33a47e07db` and ui-library
  `45fea10b`; `stable-3_5_0` OJS `2a8ff45160`, OMP `a8787f4f6c`, OPS
  `92278a87ad`, each with pkp-lib `c9944f479a`. Both versions showed
  the Observed lines in the three apps, with no script error or server
  error from the steps. On 3.5 the "Date & Time" form's markup puts the
  French choices in the same group as the English ones; the script
  picks the English `d.m.Y` radio by name, the step is the same.
- Fix trial on `main`, three apps:
  `node bin/try-fix.js apply shared/playwright/checks/issues/invitation-email-role-dates-ignore-date-format/fix.diff ojs omp ops`,
  the fleet reset, the steps walk and the neighbour walk with the fix
  in, the revert, the fleet reset and the neighbour walk on the
  reverted code. Fix in: the three role lines read "Starting from
  07.12.2026" / "08.12.2026". Neighbour, in and out: the invitation
  accepted ("You've been assigned a new role in …"), and the Users list
  shows the new role with "08.12.2026", the existing roles with
  "07.12.2026".
- Code reads: the mailable and `UserGroupHelper` are byte-identical on
  `main` and `stable-3_5_0`; `git blame` on the `'dateStart' =>` line
  of `getUserUserGroupSection()` gives 7e3a26ea83 (the file's first
  commit, `pkp/pkp-lib#10472`), the `'dateEnd' =>` line was rewritten
  by e050112af0 (`pkp/pkp-lib#11424`, existing roles added to the
  email) with the same unformatted value, and the helper's `Y-m-d` by
  0c717f4e17 (before it the helper passed the stored value through).
  3.4 and 3.3: `lib/pkp` `origin/stable-3_4_0` (`c0bff44f51`) and
  `origin/stable-3_3_0` (`1b0700cb7f`) hold no invitation classes and
  no role start dates; app tips read: OJS `792fe5d38b` / `51f4b53f37`,
  OMP `a8de4e90f7` / `3dac4736c4`, OPS `145015da42` / `d9d32f946c`.
- Tracker search (2026-12-08): pkp/pkp-lib, pkp/ojs and pkp/ui-library
  by "invitation email date format", "invitation role start date
  format", `UserRoleAssignmentInvitationNotify`,
  `UserGroupHelper formatDate`; no second issue about this fault. `pkp/pkp-lib#11417`
  (closed) is the earlier raw-timestamp item named in the Cause.
- Not walked: an invitation to an address with no account, a role with
  an end date, a context whose primary language is not English (code
  only, same path). MySQL not checked (nothing here depends on the
  database).
