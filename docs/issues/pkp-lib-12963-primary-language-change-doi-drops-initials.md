# After a journal's primary language changes, new DOIs from a custom pattern lose the journal's initials

- **Severity** medium
- **Effort** medium
- **Kind** defect
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: OJS, OMP, OPS (code)
  - 3.3: OJS, OMP, OPS (code)
- **Introduced** not traced; present since at least [e692b2c862](https://github.com/pkp/pkp-lib/commit/e692b2c86202d4ab968925ec45af67b8f2868526) (2012-11-22)
- **Upstream** pkp/pkp-lib#12963 (open), this report's origin; no pull request names it
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#12963`
- **Checked** 2026-12-11, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

A journal manager makes another language the journal's primary
language, on Settings › Website › "Setup" › "Languages" or through the
REST API. If the journal's initials were never typed in that language,
every DOI assigned afterwards from a custom suffix pattern that uses
them is built without them. With the pattern `%j.%a` (the initials, a
dot, the article's ID) and the initials "JPKJPK", article 6 gets
`10.1234/.6` instead of `10.1234/jpkjpk.6`.

The language change answers "Locale settings saved.", and the DOIs
page lists the shortened DOI like any other. The one trace is on
Settings › Journal › "Masthead", where the initials box in the new
language is empty and marked "Required". Once the initials are typed
there, a DOI not yet registered can be emptied on the DOIs page and
assigned again; a registered one stays wrong.

It needs a journal, press or server in more than one language whose
DOI format is "Custom pattern - (not recommended)", the third of three
formats, with the initials in the pattern (`%j`; a press's `%p`). The
"Default" and "None" formats are unaffected. With the default
"Automatic DOI Assignment", DOIs are assigned without anyone pressing
a button as each submission reaches copyediting (on a server,
production).

## Impact

- **Lost**: correct DOIs, for good once they are registered with an
  agency.
- **Who**: managers of such a journal, press or server, a change made
  rarely, if ever, in its life; then its readers and the indexes that
  hold its DOIs.
- **Way round**: on screen, once noticed: the initials typed on
  Masthead, then each wrong DOI not yet registered emptied ("Edit",
  "Save") and assigned again.

Medium: a public identifier is built wrong without a word, but only
after a rare settings change in journals with a custom DOI pattern, and
a DOI not yet registered can be put right on screen.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for `main`, OJS (OMP and OPS the same
  unless a bracket says). The journal `publicknowledge` is in English
  (primary) and French. Its initials are "JPKJPK" in English (OMP
  "JPK", OPS "JPKPKP") and empty in French; its title is filled in
  both.

The settings screen:

1. Sign in as `dbarnes`.
2. Settings › Distribution › "DOIs" › "Setup": "DOI Prefix" `10.1234`,
   "DOI Format" "Custom pattern - (not recommended)", the "Submissions"
   box `%j.%a` (OMP `%p.%m`), "Save".
3. "DOIs": tick submission 5, "Genetic transformation of forest trees"
   (OMP 14, "From Bricks to Brains"; OPS 8, "Hansen & Pinto: Reason
   Reclaimed"), "Bulk Actions" › "Assign DOIs", confirm "Assign DOIs".
   Expand the row: `10.1234/jpkjpk.5` (OMP `10.1234/jpk.14`, OPS
   `10.1234/jpkpkp.8`).
4. Settings › Website › "Setup" › "Languages": press the "Primary
   locale" radio button on the French row. "Locale settings saved."
   The pages keep `/en/` in their addresses, so the screens below stay
   in English, as quoted.
5. Settings › Journal › "Masthead": read "Journal Initials" (OMP "Press
   Initials", OPS "Server Initials"); its French box now comes first.
6. "DOIs": tick submission 6, "Investigating the Shared Background
   Required for Argument" (OMP 7, "Accessible Elements"; OPS 9,
   "Signalling Theory Dividends"), "Assign DOIs", confirm, and expand
   the row.

Through the REST API, instead of step 4 (a program's request; set
`api_key_secret` in `config.inc.php` and take `dbarnes`'s key from
Profile › "API Key"):

```
curl -X PUT -H "Authorization: Bearer <dbarnes's API key>" \
  -H "Content-Type: application/json" \
  -d '{"primaryLocale": "fr_CA"}' \
  https://<host>/index.php/publicknowledge/api/v1/contexts/1
```

It answers 200 with `"primaryLocale":"fr_CA"`; steps 5 and 6 then
read as below.

**Expected**: step 6 gives `10.1234/jpkjpk.6` (OMP `10.1234/jpk.7`,
OPS `10.1234/jpkpkp.9`), as in step 3. In step 5 the French initials
read "JPKJPK".

**Observed**: step 6 answers "Items successfully assigned new DOIs"
and the row shows

```
10.1234/.6
```

(OMP `10.1234/.7`, OPS `10.1234/.9`). In step 5 the French initials
box is empty, marked "Required", with "1/2 languages completed" under
it.

Control, on a freshly loaded dataset: steps 1 and 2; on "Masthead"
press "French", type `LR1211B` in the French "Journal Initials",
"Save"; step 4; then "Assign DOIs" on submission 9 (OMP 13, OPS 11):
`10.1234/lr1211b.9`. A journal that already has initials in the new
language keeps them.

The way round, after step 6: on "Masthead" type `JPKJPK` in the French
"Journal Initials" and "Save"; on "DOIs" expand submission 6, "Edit",
empty its box, "Save"; tick it, "Assign DOIs": `10.1234/jpkjpk.6`.

## Cause

Neither way of changing a context's primary language fills the new
language with the context's title and initials.

- The settings screen's radio button calls
  `LanguageGridHandler::setContextPrimaryLocale()`
  (`lib/pkp/controllers/grid/languages/LanguageGridHandler.php`, lines
  173–215). It writes the context twice: first the language lists,
  through `PKPContextService::edit()`, then the primary language,
  through `setPrimaryLocale()` and `ContextDAO::updateObject()`.
  Neither write runs `PKPContextService::validate()`. Of the context's
  texts it copies only the reviewer recommendation titles.
- The REST API's `PKPContextController::edit()` (`PUT contexts/{id}`)
  validates, but against the context's current primary language, and
  `ValidatorFactory::required()` checks `name` on an edit only when
  `name` is sent. So `{"primaryLocale": "fr_CA"}` alone is accepted and
  stored through `PKPContextService::edit()`.

The one place both paths share is `PKPContextService::edit()`.

The DOI code reads the initials in the primary language only. Each
app's `PubIdPlugin::generateCustomPattern()` replaces `%j` (OMP `%p`)
with `$context->getAcronym($context->getPrimaryLocale())`, an exact
read with no fallback (`classes/plugins/PubIdPlugin.php`: OJS line
313, OMP 183, OPS 225). Each app's `APP\doi\Repository::generateSuffixPattern()`
(`classes/doi/Repository.php`: OJS line 161, OMP 193, OPS 80) calls it
for every DOI of the custom format. An empty acronym becomes an empty
segment.

The site-level twin was fixed by copying: changing the site's primary
language copies the users' names into it, in SQL
(`PKP\user\DAO::changeSitePrimaryLocale()`, `lib/pkp/classes/user/DAO.php`
line 280, called by `AdminLanguageGridHandler::setPrimaryLocale()`;
`pkp/pkp-lib#12513`).

Reach:

- DOIs of the custom format, OJS, OMP and OPS, after either path: on
  screen (the API path by its request).
- The same primary-language acronym is read at four more places:
  `PubIdPlugin::generateDefaultPattern()` (OJS line 275, OMP 148, OPS
  201), the URN plugin's default pattern on OJS and OMP (OPS ships no
  URN plugin), and OPS's `PubIdPlugin::versionPubId()` (line 290),
  which no code in OPS calls. In the code.
- The Crossref deposit's `doi_batch_id` (`CrossrefFilterBuilder`,
  `getData('acronym', <primary>)`) starts with the empty acronym: in the
  code.
- If the new language lacks the title too (the dataset's journal has a
  French title): the JATS journal title (`ArticleFront`) and the COUNTER
  reports' journal and platform names (`classes/sushi/TR.php`,
  `IR.php`, `CounterR5Report.php`) read `getName(<primary>)` with no
  fallback. In the code.
- Code that reads through `getLocalizedData()` (the pages, email
  variables) falls back to another language and is not affected.

## Proposed fix

In `PKPContextService::edit()`, when the parameters change
`primaryLocale`, copy the title and the initials from the old primary
language into the new one wherever the new one has none; and have
`setContextPrimaryLocale()` send the primary language through that
`edit()` instead of its second write. Both paths are then covered in
the one place that writes a context.
[fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/primary-language-change-doi-drops-initials/fix.diff):

```diff
--- a/lib/pkp/classes/services/PKPContextService.php
+++ b/lib/pkp/classes/services/PKPContextService.php
@@ -688,6 +688,21 @@
+        // A new primary language must hold the context's identity texts (title, initials),
+        // which forms, DOI and URN patterns and exports read in the primary language only:
+        // copy them from the old primary language where the new one has none
+        $oldPrimaryLocale = $context->getPrimaryLocale();
+        $newPrimaryLocale = $params['primaryLocale'] ?? $oldPrimaryLocale;
+        if ($newPrimaryLocale !== $oldPrimaryLocale) {
+            foreach (['name', 'acronym'] as $prop) {
+                $values = (array) ($params[$prop] ?? $context->getData($prop));
+                if ((string) ($values[$newPrimaryLocale] ?? '') === '' && (string) ($values[$oldPrimaryLocale] ?? '') !== '') {
+                    $values[$newPrimaryLocale] = $values[$oldPrimaryLocale];
+                    $params[$prop] = $values;
+                }
+            }
+        }
+
         $newContext = $contextDao->newDataObject();
         $newContext->_data = array_merge($context->_data, $params);
--- a/lib/pkp/controllers/grid/languages/LanguageGridHandler.php
+++ b/lib/pkp/controllers/grid/languages/LanguageGridHandler.php
@@ -186,16 +186,15 @@
             $context = $contextService->edit(
                 $context,
-                collect(['supportedLocales', 'supportedFormLocales'])
-                    ->mapWithKeys(fn ($name) => [$name => collect($context->getData($name))->push($locale)->unique()->sort()->values()])
-                    ->toArray(),
+                [
+                    ...collect(['supportedLocales', 'supportedFormLocales'])
+                        ->mapWithKeys(fn ($name) => [$name => collect($context->getData($name))->push($locale)->unique()->sort()->values()])
+                        ->toArray(),
+                    'primaryLocale' => $locale,
+                ],
                 $request
             );
-
-            $context->setPrimaryLocale($locale);
-            $contextDao = Application::getContextDAO();
-            $contextDao->updateObject($context);
```

The copy takes the text from the old primary language only, not from
any language that has it. The old primary language's initials are the
ones the journal's DOIs carried until the change, so copying them keeps
the next DOIs in the same pattern. If the old language had none
either, the DOIs already lacked them, and taking a third language
would change the suffix in a way nobody chose.

Tried on `main` in the three apps, both paths: with it in, steps 5
and 6 show Expected, and the Control keeps its own French initials.

**Alternatives**:

- The copy in `setContextPrimaryLocale()` alone: it mends the settings
  screen and leaves the API path.
- A fallback at the seven primary-language acronym reads to another
  language: it also covers journals that already changed, but it is
  seven places in three apps, leaves the JATS and COUNTER title reads
  and Masthead's empty box, and a suffix would change whenever the
  language the fallback picks changed.
- Refusing the change until the new language has the title and the
  initials: it tells the manager, but it is a product decision.

**What goes with it**:

- Journals that already changed their primary language keep empty
  initials in it until a manager types them. An upgrade step like
  `pkp/pkp-lib#12513`'s user-name migration would repair them; it must
  copy from any language that has the text, since the old primary
  language is not stored. DOIs already assigned stay as they are.
- What changes for others: after a change, Masthead's boxes in the new
  language hold the old language's title and initials, and an API
  `PUT` that changes `primaryLocale` also stores them. Other default
  texts (the privacy statement and the like) are not copied, as now.
- Backport: on 3.5 the service hunk applies as written; the handler
  there calls `app()->get('context')->edit(` (no `$contextService`), so
  that hunk needs its context lines adjusted. On 3.4 and 3.3 the handler
  saves the language lists with `updateSetting()` and then calls
  `setPrimaryLocale()` and `updateObject()`; the same change (the
  primary language through `PKPContextService::edit()`, which exists
  there) applies, rewritten for that code.
- Test: an e2e scenario that changes the primary language of a journal
  with English-only initials, by the settings screen and by the API,
  and reads Masthead's new-language box and the next custom-pattern
  DOI.

Medium: two short hunks in two pkp-lib files and a test, but the API's
behaviour changes and repairing the journals that already changed
needs an upgrade step.

## Evidence

- Kept script:
  [walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/primary-language-change-doi-drops-initials/walk.js)
  with its
  [lib.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/primary-language-change-doi-drops-initials/lib.js),
  on an install loaded from PKP's default test dataset (pkp/datasets
  3369007d, 2026-12-10), PostgreSQL 18, PHP 8.3, as `dbarnes`; run with
  `node bin/probe.js all shared/playwright/checks/issues/primary-language-change-doi-drops-initials/walk.js`
  after a fresh load. It takes steps 1 to 6 and reads the stored `name`
  and `acronym` settings and `dois` rows beside the screens.
  `WALK=neighbour` in front takes the Control. `WALK=api` takes steps
  1, 2, the API request instead of step 4, steps 5 and 6, then the way
  round; it sends the request from `dbarnes`'s open back-office page
  with the page's CSRF token, not with an API key as the curl does.
- Tips walked: OJS `main` 8e9a4c06ac, OMP 6a5931fa9, OPS 6971e67294,
  pkp-lib `main` 6d030f98dd; OJS `stable-3_5_0` de74352074, OMP
  f9910f58e, OPS d32fe2c0b1, pkp-lib `stable-3_5_0` ce61febf00. 3.5
  was walked both ways and showed the same DOIs and the same empty
  French initials, and its way round gave the same DOIs as `main`'s.
  Its `setContextPrimaryLocale()` is the `main` one without the
  reviewer-recommendation copy; its three `PubIdPlugin` classes read
  the primary-language acronym the same way.
- 3.4 (code): OJS `stable-3_4_0` 792fe5d38b, OMP a8de4e90f, OPS
  145015da42, pkp-lib c0bff44f51: `setContextPrimaryLocale()` adds the
  locale to the language lists with `updateSetting()` and calls
  `setPrimaryLocale()` and `updateObject()` with no copy;
  `classes/plugins/PubIdPlugin.php` reads the primary-language acronym
  in all three apps; OJS's `classes/doi/Repository.php` calls
  `generateCustomPattern()` for a custom pattern;
  `PKPContextService::edit()` is at line 601.
- 3.3 (code): OJS `stable-3_3_0` 8c435cf489, OMP d63a38982, OPS
  38428a2f62, pkp-lib 1b0700cb7f: the same handler
  (`LanguageGridHandler.inc.php`) and the same reads in
  `classes/plugins/PubIdPlugin.inc.php`, which the DOI plugin's
  pattern goes through; `PKPContextService::edit()` at line 467.
- Introduced: the handler has changed the primary language without
  copying since it was moved to pkp-lib in
  [e692b2c862](https://github.com/pkp/pkp-lib/commit/e692b2c86202d4ab968925ec45af67b8f2868526)
  (`*8030*`, Alec Smecher), where it already wrote the language lists
  and `setPrimaryLocale()` only; the history before that commit is in
  the apps' older code and was not traced.
- DOI setup facts read on screen on `main`: the "DOI Format" choices
  "Default - Automatically generates a unique eight-character suffix",
  "None - Suffixes must be entered manually …" and "Custom pattern -
  (not recommended)"; the symbols listed for a custom pattern (OJS `%j`
  "Journal Initials", OMP `%p` "Press Initials", OPS `%j`); the
  schema's `doiCreationTime` default `copyEditCreationTime` (OJS
  `schemas/context.json`), shown as "Upon reaching the copyediting
  stage" (OPS: "Upon reaching the production stage").
- Upstream search (2026-12-11), pkp/pkp-lib, pkp/ojs, pkp/omp, pkp/ops
  and pkp/ui-library, by the symptom's words and by
  `setContextPrimaryLocale` and `generateCustomPattern`:
  `pkp/pkp-lib#12537` (the Hosted Journals settings wizard requiring
  the site's primary language) and `pkp/pkp-lib#10908` (a new context
  created in another language) are different faults;
  `pkp/pkp-lib#12513` is the site-level twin, fixed.
- Fix trial: `node bin/try-fix.js apply shared/playwright/checks/issues/primary-language-change-doi-drops-initials/fix.diff ojs omp ops`
  on `main`, then the walk, `WALK=api` and `WALK=neighbour`, each on a
  fresh load, then `revert`. The Control without the fix ran on the
  same tips. A first version of the fix, the copy in
  `setContextPrimaryLocale()` alone, showed Expected on the settings
  screen before the API path was found.
- Not walked: URN suffixes, the Crossref deposit's batch id, JATS and
  the COUNTER reports (code reads only); a journal whose French title
  is empty; a registered DOI's "Edit"; MySQL.
- Unverified: how a registration agency answers a deposit whose DOI
  suffix starts with "." (no deposit was made; the dataset has no
  agency configured).
