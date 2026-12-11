# On a journal upgraded from 3.3 with the acknowledgement email disabled, the Emails settings show no Submission Confirmation option selected

- **Severity** low
- **Effort** medium
- **Kind** defect
- **Affects**
  - main: OJS, OMP, OPS (installs upgraded from 3.3 with the acknowledgement email disabled)
  - 3.5: OJS, OMP, OPS (the same installs)
  - 3.4: OJS, OMP, OPS (code; the same installs)
  - 3.3: none (code; no "Submission Confirmation" choice)
- **Introduced** `pkp/pkp-lib#8407` for `pkp/pkp-lib#5716` · [1a7fbb216f](https://github.com/pkp/pkp-lib/commit/1a7fbb216faff64f262d5ac14f263ea70f7ae6f5) · 2022-11-03 · Nate Wright (NateWr)
- **Upstream** none found (2026-12-11)
- **Tracked in** spec U21 [A12](https://github.com/pkp/e2e/blob/main/docs/specs/U21-submission-wizard.md#a12)
- **Checked** 2026-12-11, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

On a journal upgraded from 3.3 whose "Submission Acknowledgement"
email was disabled, the workflow settings' Emails screen shows none of
the three "Submission Confirmation" options selected, and its "Manage
Emails" list still shows the acknowledgement email as enabled.

No acknowledgement goes out. But the screen does not say that
acknowledgements are off, and an empty group is not something the
screen shows otherwise: a new journal starts at "Send an email to all
authors.". Picking "Do not send an email." and saving once puts both
right.

This report first also covered a journal that was not upgraded, on
`main` only. That was a different cause, `pkp/pkp-lib#13238`
(87999c45b5), and `pkp/pkp-lib#14016` (8b5643375d) fixed it: on
`main` "Do not send an email." saved and reopened now shows selected.
The upgraded install's stored value is what is left.

## Impact

- **Lost**: nothing; the screen only stops showing which option is on.
- **Who**: every manager of a journal, press or server upgraded from
  3.3 with the acknowledgement email disabled, from 3.4 on.
- **Way round**: pick "Do not send an email." and save once; it shows
  selected from then on, and "Manage Emails" drops the email.

Low: no email goes out wrongly and no setting changes. It would be
medium if the empty group saved a different value when the screen is
saved, which it does not.

## Steps to reproduce

Preconditions:

- The default dataset (`main` or 3.5; OJS, OMP or OPS), with the
  journal's state after an upgrade from 3.3 in which its "Submission
  Acknowledgement" email was disabled. The upgrade stores the setting
  as an empty string. On an install that was not upgraded, this SQL
  writes exactly that row (press and server: `press_settings`/`press_id`,
  `server_settings`/`server_id`):

  ```sql
  DELETE FROM journal_settings WHERE journal_id = 1 AND setting_name = 'submissionAcknowledgement';
  INSERT INTO journal_settings (journal_id, setting_name, setting_value) VALUES (1, 'submissionAcknowledgement', '');
  ```

Steps:

1. Sign in as `rvaca`.
2. Open Settings › Workflow and press the "Emails" tab
   (`/index.php/publicknowledge/en/management/settings/workflow#emails`).
3. Press "Manage Emails".

**Expected**: "Do not send an email." is selected under "Submission
Confirmation", and "Manage Emails" does not list the acknowledgement
email, as on a journal that saved "Do not send an email." itself.

**Observed**: none of "Send an email to all authors.", "Send an email
to the submitting author only." and "Do not send an email." is
selected. "Notify Primary Contact" and "Notify Anyone" stay folded
away, as they do while acknowledgements are off. "Manage Emails" lists
"Submission Confirmation" ("Submission Acknowledgement (Pending
Moderation)" on a preprint server). After "Do not send an email." is
picked and saved, the option shows selected and the email leaves the
list.

## Cause

"Do not send an email." is `Context::SUBMISSION_ACKNOWLEDGEMENT_OFF`,
which is `null`, and saving it through the screen stores no
`submissionAcknowledgement` row.
`I5716_EmailTemplateAssignments::moveDisabledEmailTemplateSettings()`,
the 3.4 upgrade step that turned disabled email templates into
settings, writes `setting_value = ''` instead for a context whose
`SUBMISSION_ACK` template was disabled. `SchemaDAO` reads a string
setting back unchanged, so `getData('submissionAcknowledgement')` is
`''`.

- The radio group in `PKPEmailSetupForm::addSubmissionAcknowledgementField()`
  receives `''`. The ui-library's `FieldOptions.vue` checks a radio
  when its `:value` equals the `v-model` value, and `''` matches none
  of `'allAuthors'`, `'submittingAuthor'` and `null`.
- `Mail\Repository::isMailableEnabled()` compares the value with
  `null`, finds `''` is not "off", and "Manage Emails" lists the email
  as enabled.
- `SendSubmissionAcknowledgement::handle()` tests for an empty value,
  so nothing is sent.

Saving "Do not send an email." deletes the `''` row, which is why one
save puts it right.

Reach:

- The Emails tab and "Manage Emails" of all three apps (walked).
- Stored data: the `''` rows the 3.4 upgrade wrote stay on every
  upgraded install until a manager saves "Do not send an email." again.

## Proposed fix

The writer of the bad value is the 3.4 upgrade, so the data is fixed
there rather than in each reader, in pkp-lib with one line in each
app's upgrade
([fix-ojs.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/emails-confirmation-off-shows-unselected/fix-ojs.diff),
[fix-omp.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/emails-confirmation-off-shows-unselected/fix-omp.diff),
[fix-ops.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/emails-confirmation-off-shows-unselected/fix-ops.diff);
the same pkp-lib changes, each with its app's `upgrade.xml` line):

1. `moveDisabledEmailTemplateSettings()` stores "off" as no row, so an
   upgrade from 3.3 no longer writes `''`.
2. A new upgrade migration,
   `v3_6_0\RemoveEmptySubmissionAcknowledgementSetting`, deletes the
   `''` rows already stored, using `HasContextNameHelper` as the other
   3.6 migrations do, and each app's `dbscripts/xml/upgrade.xml` lists
   it:

   ```php
   DB::table($this->getContextSettingsTableName())
       ->where('setting_name', 'submissionAcknowledgement')
       ->where('setting_value', '')
       ->delete();
   ```

With both in, on all three apps' `main`, after the repair migration
ran on the upgraded state, "Do not send an email." showed selected and
"Manage Emails" no longer listed the email.

**Alternatives**

- Normalise `''` to `null` in `PKPEmailSetupForm`, as
  `PKPDoiRegistrationSettingsForm` does for its select: the Emails tab
  would be right, but "Manage Emails" would still list the email,
  because the repository reads the same `''`. Every reader would need
  the same guard.
- Give the option the value `''` and pass `getData() ?? ''`: the form's
  "off" would then differ from `Context::SUBMISSION_ACKNOWLEDGEMENT_OFF`,
  which the API, the repository and the listener use, and "Manage
  Emails" would stay wrong.

**What goes with it**

- Backport: 3.5 and 3.4 need the same two changes, with the repair
  migration in that line's upgrade.

Medium: a change to an upgrade step and a repair migration that each
app's `upgrade.xml` must list.

## Evidence

- The kept scripts:
  [upgraded.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/emails-confirmation-off-shows-unselected/upgraded.js)
  takes the Steps, writing the SQL row first; with the fix applied,
  `REPAIR=1` runs the repair migration through `inapp.php` beside it.
  [walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/emails-confirmation-off-shows-unselected/walk.js)
  is the control on an install that was not upgraded: "Do not send an
  email." saved and reopened, beside "Send an email to the submitting
  author only.". On an install freshly loaded from the default dataset:
  `node bin/probe.js all shared/playwright/checks/issues/emails-confirmation-off-shows-unselected/upgraded.js`
- Walked 2026-12-11 on OJS, OMP and OPS `main` (both scripts; the
  control shows the expected result) and `stable-3_5_0` (upgraded.js),
  on PostgreSQL. The fix was tried with upgraded.js on all three apps'
  `main`. The `upgrade.xml` line was not exercised, since no upgrade was
  run; the migration's `up()` was called directly.
- The SQL precondition copies `I5716_EmailTemplateAssignments::moveDisabledEmailTemplateSettings()`:
  the same table, setting name and empty value. The upgrade from a 3.3
  install was not run.
- Tips: OJS `main` b1ec034783, OMP `main` 49428969e4, OPS `main`
  54f4eb68d5 (lib/pkp 8b5643375d); `stable-3_5_0` OJS de74352074, OMP
  f9910f58ef, OPS d32fe2c0b1 (lib/pkp ce61febf00); `stable-3_4_0` and
  `stable-3_3_0` read in the code (2026-10-01: OJS 9571d8fde7, lib/pkp
  df13621c2d; OJS 9fdb9bcf9a, lib/pkp d446601ebe).
- Code reads:
  - `main`: `PKPEmailSetupForm`, `Context`'s constants,
    `SchemaDAO::_fromRow()` and `DAO::convertFromDB()`,
    `Mail\Repository::isMailableEnabled()`,
    `SendSubmissionAcknowledgement`, `I5716_EmailTemplateAssignments`,
    and the ui-library's `FieldOptions.vue`.
  - 3.5 and 3.4: the same upgrade step writes `''` (from 1a7fbb216f,
    on both branches).
  - 3.3: `PKPEmailSetupForm` has no submission acknowledgement choice.
- Upstream searches (2026-12-11): pkp/pkp-lib by "Do not send an
  email", `submissionAcknowledgement` and `I5716`. `pkp/pkp-lib#9797`
  (closed, 3.4) was the setting failing to stop the email.
  `pkp/pkp-lib#8419` (closed) was the "Manage Emails" list on fresh
  installs, not the upgraded value. `pkp/pkp-lib#13237` (closed) was
  the fresh-install case on `main`, fixed by `pkp/pkp-lib#14016`.
