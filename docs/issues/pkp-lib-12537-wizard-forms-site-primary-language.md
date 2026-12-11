# Hosted Journals' Settings Wizard and "Edit" use the site's language as the journal's, hiding its name boxes

- **Severity** medium
- **Effort** small
- **Kind** defect
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: OJS, OMP, OPS (code)
  - 3.3: OJS, OMP, OPS (code)
- **Introduced** `pkp/pkp-lib#3931` for `pkp/pkp-lib#3594` · [5f3be929e6](https://github.com/pkp/pkp-lib/commit/5f3be929e69f428774dfd0237f666c356859e2b3) · committed 2018-10-23, merged 2019-01-09 · Nate Wright (NateWr)
- **Upstream** pkp/pkp-lib#12537 (open), this report's origin; no pull request names it. pkp/pkp-lib#10908 (open), covering the wizard's refused save on a journal created in another language, together with "Create Journal" not asking for the new journal's own language
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `pkp/pkp-lib#12537`
- **Checked** 2026-12-11, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

A Site Administrator opens Administration › "Hosted Journals" and a
journal's "Settings wizard" or "Edit". When the journal's primary
language differs from the site's, these forms treat the site's language
as the journal's. The language bar shows the site's language as the
fixed one, and "Save" checks the required boxes in that language only,
so it saves a journal that lacks its initials in its own language.

When the journal does not use the site's language for forms at all, the
"Journal" tab and the "Edit" window lose "Journal Title", "Journal
Initials", "Journal Abbreviation" and "Journal description", and the
"Search Indexing" tab loses all its fields. Nothing says why.

The journal's own Settings pages show the right language and every box,
so a manager can make the same changes there. It needs a site whose
journals do not all share the site's primary language.

## Impact

- **Lost**: the administrator cannot see or edit the journal's name,
  initials, abbreviation, description or search description from these
  screens, and a save can leave a required box empty in the journal's
  own language. Nobody is told.
- **Who**: Site Administrators of multilingual sites hosting a journal
  whose primary language is not the site's (a French journal on an
  English site), each time they use the wizard or "Edit" for it. The
  wizard also opens by itself after "Create Journal".
- **Way round**: the journal's Settings › Journal and Settings › Website
  pages, as the journal's manager (the administrator can enter the
  journal as one).

Medium: the administrator's forms mislead or come up empty, with a way
round on the journal's own Settings pages, and only on sites whose
journals differ from the site's language. A save that stored wrong data
the journal's pages then show would raise it.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for `main`, OJS (OMP and OPS the same, with
  "press" or "server" for "journal"), journal `publicknowledge`. The site
  has English (its primary language) and French; the journal has both as
  "UI" and "Forms" languages, English its primary. The journal's
  "Journal Initials" are stored in English only ("JPKJPK").

The journal takes French as its primary language:

1. Sign in as `admin`.
2. Open the journal's Settings › Website › "Setup" › "Languages"
   (`/index.php/publicknowledge/en/management/settings/website#setup/languages`).
3. Under "Website Languages", select "Primary locale" on the
   "French/français" row. The notice reads "Locale settings saved."
4. Open Settings › Journal. The language bar above the form shows a
   button "English" and "French" as the fixed language.

The Settings Wizard, both languages enabled for forms:

5. Open Administration › "Hosted Journals", press the arrow beside
   "Journal of Public Knowledge" and then "Settings wizard". The
   "Journal" tab opens.
6. Look at the language bar above the form.
7. Press "Save" without changing anything.

The site's language not among the journal's form languages:

8. Open Settings › Website › "Setup" › "Languages" again and untick
   "Forms" on the "English/English" row. The notice reads "Locale
   settings saved."
9. Open "Hosted Journals" › arrow › "Settings wizard" again. Look at the
   "Journal" tab, then press "Search Indexing".
10. Open "Hosted Journals" › arrow › "Edit".
11. Open Settings › Journal.

**Expected**: at step 6 the bar shows "French" as the fixed language,
as at step 4. At step 7 the form asks for the journal's French
initials: "Please correct one error. Go to Journal Initials: This field
is required." At steps 9 and 10 the forms show "Journal Title",
"Journal Initials", "Journal Abbreviation" and "Journal description" in
French, and "Search Indexing" its "Description" and "Custom Tags", as
step 11 does.

**Observed**: at step 6 the bar shows a button "French" and "English"
as the fixed language, and only the English boxes. At step 7 the form
shows "Saved", with French "Journal Initials" still empty. At step 9 the
"Journal" tab has no language bar and shows only "Principal Contact
Name", "Principal Contact Email address", "Country", "Path" and
"Enable". "Search Indexing" shows its heading, its help text and
"Save", and no field. At step 10 the "Edit" window shows the same five
fields as step 9. No error is shown, and the browser logs none.

Control: step 11's Settings › Journal shows "Journal Title", "Journal
Initials" and "Journal Abbreviation" with their French values.

## Cause

`FormComponent::getConfig()` (`lib/pkp/classes/components/forms/FormComponent.php`,
lines 303–317 on `main`) sets every Vue form's `primaryLocale`, and the
first of its `visibleLocales`, from `Locale::getPrimaryLocale()`. That
method returns the request's context's primary locale, or the site's
when the request has none (`Locale::getPrimaryLocale()`,
`classes/i18n/Locale.php` line 204). A form's primary language should
be the primary language of the data it edits.

`AdminHandler::wizard()` and `ContextGridHandler::editContext()` run
at the site level (`index/admin/wizard/{id}`, the admin context grid),
so the request has no context. They build `ContextForm`, and the wizard
also `PKPThemeForm` and `PKPSearchIndexingForm`, for one journal, and
pass that journal's form languages
(`$context->getSupportedFormLocaleNames()`). The forms therefore get the
journal's languages but the site's primary language. The API that saves
them validates against the journal's primary
(`PKPContextController::edit()`, `$context->getPrimaryLocale()`).

In ui-library, `Form.vue` requires and first shows the boxes of
`primaryLocale`, and shows only the boxes of `visibleLocales`. When the
site's language is not among the journal's form languages, each
multilingual field is drawn only in the journal's languages, none of
which is visible, and the language bar that would open them is drawn
only for two or more form languages. So the boxes are hidden with no
way to show them.

The line came with the Vue context forms and the wizard in
`5f3be929e6` (`pkp/pkp-lib#3594`), as
`AppLocale::getPrimaryLocale()`. `d4c4f718a4` (`pkp/pkp-lib#6328`)
only renamed the call.

Reach:

- Settings Wizard › "Journal" (`ContextForm`) and "Search Indexing"
  (`PKPSearchIndexingForm`): walked.
- Settings Wizard › "Appearance" (`PKPThemeForm`): the same config, its
  multilingual theme options affected (code).
- Hosted Journals › "Edit" (`ContextGridHandler::editContext()`):
  walked.
- With two or more journal form languages and the site's language not
  among them, `FormLocales.vue` reads `primaryLocale.label` from a
  locale it cannot find, so the bar's script fails (code, not walked:
  it needs a third language installed on the site).
- "Restrict Bulk Emails" has no multilingual field: not affected.
- The journal's own Settings pages run in the journal's context and are
  right (walked: step 4 and step 11). "Create Journal" has no journal
  yet, and the site's primary is right there.

## Proposed fix

Let a form carry the primary locale of the data it edits, and have the
three context forms set it from their context. `getConfig()` keeps
`Locale::getPrimaryLocale()` as the fallback, so every other form is
unchanged.
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/wizard-forms-site-primary-language/fix.diff))

```diff
 // FormComponent.php
+    /** @var ?string The primary locale of the data this form edits. Null for the request's primary locale (the context's, or the site's when there is no context). */
+    public ?string $primaryLocale = null;
 …
+        $primaryLocale = $this->primaryLocale ?? Locale::getPrimaryLocale();
         $visibleLocales = [Locale::getLocale()];
-        if (Locale::getLocale() !== Locale::getPrimaryLocale()) {
-            array_unshift($visibleLocales, Locale::getPrimaryLocale());
+        if (Locale::getLocale() !== $primaryLocale) {
+            array_unshift($visibleLocales, $primaryLocale);
         }
 …
-            'primaryLocale' => Locale::getPrimaryLocale(),
+            'primaryLocale' => $primaryLocale,

 // PKPContextForm::__construct(), PKPThemeForm::__construct()
+        $this->primaryLocale = $context?->getPrimaryLocale();
 // PKPSearchIndexingForm::__construct()
+        $this->primaryLocale = $context->getPrimaryLocale();
```

The rule belongs to the forms, which are given the journal, not to the
two site-level handlers: both handlers are fixed without being touched,
and any other code that builds these forms for a journal gets the
journal's language too. Where the code base already fixes a form's primary
language, it does so with the data's own value
(`PKPWorkflowHandler` and `PKPSubmissionHandler` set
`$config['primaryLocale']` to the submission's locale). A search for
other context forms built outside their context found only these two
handlers; `AdminHandler::settings()` builds `PKPThemeForm` for the site
with no context, which the fallback keeps on the site's language.

Tried on `main`, all three apps: with the fix the walk shows the
Expected at steps 6, 7, 9 and 10. The neighbour check, with the fix in
and out, showed the same: "Create Journal" keeps the site's English as
the fixed language, and the journal's Settings › Journal keeps French.

**Alternatives**:

- Set `$config['primaryLocale']` and `visibleLocales` after
  `getConfig()` in `AdminHandler::wizard()` and
  `ContextGridHandler::editContext()`, the handlers' pattern for
  submissions: it works, but leaves the forms wrong for any other caller
  and repeats the visible-locale logic in two places.
- Remove the wizard's duplicated forms, as the issue's comments
  suggest: a product decision, and "Edit" and the redirect after
  "Create Journal" still need the fix.
- Guard `FormLocales.vue` against a primary locale it cannot find: it
  stops the script failure but leaves the wrong language and the hidden
  boxes.

**What goes with it**:

- No data repair: the fix changes what the forms show and check, not
  what is stored. A box a wizard save left empty is asked for by the
  journal's own forms.
- A forms language changed in the wizard's own "Languages" tab still
  reaches the open forms without a new primary language until a reload,
  as on the journal's Settings pages; left out.
- Backport: applies to 3.5 as written (fuzz only). 3.4 needs the same
  lines at its own offsets. 3.3 supports PHP 7.3, so it needs
  `$context ? $context->getPrimaryLocale() : null` and an untyped
  property.
- Guard: a unit test that `getConfig()` of a `PKPContextForm` built for
  a context returns the context's primary locale in a request without
  one; and an e2e step in Hosted Journals' spec opening the wizard for
  a journal whose primary language is not the site's.

Small: six lines in four pkp-lib form classes, no API or data change,
and a unit test.

## Evidence

- **Kept script**:
  https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/wizard-forms-site-primary-language/walk.js
  (helpers in `lib.js` beside it), the Steps through the screens; its
  `neighbour` mode makes French the journal's primary (steps 1–4), then
  reads "Create Journal", Administration › "Site Settings" and the
  journal's Settings › Journal. Run, after resetting a dataset install:
  `PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/wizard-forms-site-primary-language/walk.js [neighbour]`
  (`PKP_E2E_LINE=stable-3_5_0` in front for 3.5).
- **Runs** (2026-12-11), on installs loaded from PKP's default dataset
  (pkp/datasets `3369007d`, 2026-12-10), PostgreSQL, PHP 8.3: the Steps
  on OJS, OMP and OPS at `main` and `stable-3_5_0`, the same result on
  all six. `fix.diff` applied to the three `main` installs: the Steps
  with the fix in, then `neighbour` with the fix in and after the
  revert. The `neighbour` read of Site Settings landed on its "Security"
  tab, a form without multilingual fields, so it shows nothing either
  way; the "Create Journal" and Settings › Journal reads are the check.
- The 500 the browser logs on Settings › Website and the wizard is the
  "Plugin Gallery" list fetching the gallery with no network access on
  the test installs (`PluginGalleryDAO.php` line 129), unrelated.
- **Tips**: OJS `main` `8e9a4c06ac`, OMP `6a5931fa9`, OPS `6971e67294`,
  with lib/pkp `6d030f98dd` and ui-library `964319d1`; OJS
  `stable-3_5_0` `de74352074`, OMP `f9910f58e`, OPS `d32fe2c0b1`, with
  lib/pkp `ce61febf00` and ui-library `da8eeb50`. The 3.5 code is the
  same as `main`'s in `FormComponent::getConfig()`,
  `AdminHandler::wizard()`, `ContextGridHandler::editContext()`,
  `Form.vue` and `FormLocales.vue`.
- **3.4** (code): pkp-lib `stable-3_4_0` `c0bff44f51`, ui-library
  `ab1cff85`, OJS `792fe5d38b`. `FormComponent.php` lines 296–308 use
  `Locale::getPrimaryLocale()`, which falls back to the site (line
  160); `AdminHandler::wizard()` (line 280) and
  `ContextGridHandler::editContext()` pass the journal's form locales;
  `Form.vue` draws the bar for two or more locales and `FormLocales.vue`
  reads `this.primaryLocale.label`.
- **3.3** (code): pkp-lib `stable-3_3_0` `1b0700cb7f`, ui-library
  `b24e5beb`, OJS `8c435cf489`. `FormComponent.inc.php` lines 259–270
  use `\AppLocale::getPrimaryLocale()` (context, else site;
  `PKPLocale.inc.php` line 202); `AdminHandler::wizard()` (line 251)
  and `ContextGridHandler::editContext()` pass the journal's form
  locales; the wizard template has the same tabs; the journal's
  Languages list has "Primary locale" and "Forms".
- **Introduced**: `git blame` on `main` gives `d4c4f718a4` (2021, the
  rename to `Locale::`) and `e3f570bc37` (PSR-12 formatting);
  `git log -S` finds the line added in `5f3be929e6`, which the GitHub API maps to
  PR `pkp/pkp-lib#3931`.
- **Upstream**: searched pkp/pkp-lib, pkp/ojs, pkp/omp, pkp/ops and
  pkp/ui-library (2026-12-11) for the settings wizard with locale and
  primary locale, hosted journals wizard language, a journal primary
  locale different from the site's, `FormComponent` `getPrimaryLocale`,
  `FormLocales` `primaryLocale`, and the script error's text.
  `pkp/pkp-lib#10908` is the only other match.
- **Unverified**: the script failure with two or more journal form
  languages, none of them the site's (read in the code only); MySQL not
  checked (nothing here depends on the database).
