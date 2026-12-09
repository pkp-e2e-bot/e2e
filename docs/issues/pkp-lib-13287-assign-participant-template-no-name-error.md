# In a journal run only in Italian or 36 other languages, "Assign" and "Add discussion" show "An unexpected error"

- **Severity** medium
- **Effort** medium
- **Kind** regression
- **Crash** server
- **Affects**
  - main: none (the lists name discussion task templates since [b3b882bec9](https://github.com/pkp/pkp-lib/commit/b3b882bec95e2d328799f0a3d36724042ff246c4), 2026-08-21; OJS, OMP and OPS walked)
  - 3.5: OJS, OMP, OPS
  - 3.4: OJS, OMP, OPS (code)
  - 3.3: none (code; the lists showed each template's subject)
- **Introduced** `pkp/pkp-lib#8407` for `pkp/pkp-lib#5716` · [1a7fbb216f](https://github.com/pkp/pkp-lib/commit/1a7fbb216faff64f262d5ac14f263ea70f7ae6f5) · 2022-11-30 (merged) · Nate Wright (NateWr)
- **Upstream** pkp/pkp-lib#13287 (open), this report's origin; no pull request names it
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13287`
- **Checked** 2026-12-09, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

In a journal, press or preprint server whose website languages are all
among 37 that PKP's translations leave incomplete (listed below), Italian
among them, an editor who presses "Assign" in
a submission's "Participants", or "Add discussion" in a stage's
discussions, gets the window "Error" with "An unexpected error has
occurred. Please reload the page and try again." (in the journal's
language) instead of the form.

Nobody can be added to a submission from its workflow and no discussion
can be started there, at any stage of any submission. Each press of
"Add discussion" also leaves two empty discussions in the stage's list.
The way round is to offer a second website language that names these
messages, such as English, which then shows in the readers' language
menu.

The 37 are the languages whose 3.5 translation gives no name to the
predefined messages that assign an editor or ask for copyediting, among
them Italian, Catalan, Hungarian, Korean, Swedish, Romanian, Slovak,
Hebrew, Persian and both Chinese; the other 34 name them all.

## Impact

- **Lost**: the editor's time, with nothing on screen saying why. The
  empty discussions are listed for the journal's managers and editors
  and for the person who pressed, and stay until one of them deletes
  them.
- **Who**: every manager, editor, section editor and assistant of a
  journal, press or server whose website languages are all among the
  37, at every stage of every submission (on a preprint server, its
  production stage).
- **Way round**: under Settings › Website › "Setup" › "Languages", tick
  "UI" for a second language that names the messages (English, French,
  Spanish, German and the other 30); the journal keeps its own language
  as primary, but readers and users now see that language offered in
  the language menu.

Medium: assigning participants and opening discussions fail at every
stage for every journal run only in one of the 37 languages, but a
second website language gets round it; if offering a second public
language is not an acceptable way round for such a journal, it is high.

## Steps to reproduce

Preconditions:

- PKP's default test dataset, OJS `stable-3_5_0` (OMP and OPS the same,
  with the submissions named below).
- Italian installed on the site and made the journal's only website
  language (steps 1–7).

Steps:

1. Sign in as `admin`.
2. Administration › "Site Settings" › "Site Setup" › "Languages": press
   "Install Locale", tick "Italian/italiano", press "Save". Italian is
   now listed under the journal's "Website Languages".
3. Go to the journal's Settings › Website › "Setup" › "Languages".
4. Under "Website Languages", tick "UI" in the "Italian/italiano" row.
5. Choose "Primary locale" in the "Italian/italiano" row.
6. Untick "UI" in the English row.
7. Untick "UI" in the French row. The journal's interface is now in
   Italian.
8. Sign out, and sign in as `dbarnes`.
9. Open submission 4, "Computer Skill Requirements for New and Existing
   Teachers: Implications for Policy and Practice" (OMP: submission 3,
   "The Political Economy of Workplace Injury in Canada"; OPS:
   submission 1, "The influence of lactation on the quantity and quality
   of cashmere production"). It opens at its current stage.
10. In "Partecipanti" (Participants), press "Assegnazione" (Assign).
11. Reload the page, and in the stage's discussions press "Aggiungi una
    discussione" (Add discussion).

**Expected.** Step 10 opens "Assegna partecipante" (Assign Participant)
with the roles, the people and the predefined messages. Step 11 opens
the window for a new discussion.

**Observed.** Steps 10 and 11 each open the window "Errore" reading "È
avvenuto un errore inatteso. Per favore ricarica la pagina e prova di
nuovo." with "OK". The window's request answers 500, and is sent twice
for each press:

```
GET /index.php/publicknowledge/$$$call$$$/grid/users/stage-participant/stage-participant-grid/add-participant?submissionId=4&stageId=1 → 500
GET /index.php/publicknowledge/$$$call$$$/grid/queries/queries-grid/add-query?submissionId=4&stageId=1 → 500
```

The server log has, for each request (PHP 8.3):

```
PHP Fatal error:  Uncaught TypeError: PKP\mail\Mailer::compileParams(): Argument #1 ($view) must be of type string, null given, called in lib/pkp/lib/vendor/laravel/framework/src/Illuminate/Mail/MailManager.php on line 623 and defined in lib/pkp/classes/mail/Mailer.php:95
```

After step 11 the discussions list shows two new rows with no subject,
"— dbarnes 2026-12-09 05:29 PM - 0".

On the same dataset with English and French left on, both windows open.

## Cause

`PKPStageParticipantNotifyForm::fetch()` (lines 106–115 on pkp-lib
`stable-3_5_0`) and `QueryForm::fetch()` (lines 300–309) build the
"predefined messages" list from the stage mailable's email template and
its alternates (`EDITOR_ASSIGN_SUBMISSION` and the like), and pass each
alternate's name to `Mail::compileParams()`:

```php
$templates[$alternateTemplate->getData('key')] = Mail::compileParams(
    $alternateTemplate->getLocalizedData('name'),
    $data
);
```

`PKP\mail\Mailer::compileParams(string $view, array $data)` refuses
`null`. The email template schema allows a null name (`"nullable"`), and
a template has none whenever none of the context's website languages
carries text for it:

- `emailTemplate\DAO::installEmailTemplateLocaleData()` stores each
  language's default name with a missing-key handler that returns an
  empty string, so a language whose translation leaves
  `mailable.editorAssignedManual.name` empty (Italian's `manager.po` has
  `msgstr ""`) gets an empty name;
- `emailTemplate\DAO::fromRow()` reads default texts only for the
  context's `supportedLocales`, so the English row is not there to fall
  back on, and `getLocalizedData()` returns `null` when every value is
  empty.

Before `pkp/pkp-lib#8407` (for `pkp/pkp-lib#5716`) the lists showed
each template's subject, which more translations carry and which needs
`compileParams()` for its variables. That change listed the names
instead and kept the call.

Every stage's mailable has such an alternate: `EDITOR_ASSIGN_SUBMISSION`,
`_REVIEW` and `_PRODUCTION` share the name `mailable.editorAssignedManual.name`
(OPS's `EDITOR_ASSIGN_PRODUCTION` takes `mailable.editorAssign.name`),
and copyediting's `COPYEDIT_REQUEST` takes `mailable.copyeditRequest.name`.
In the 3.5 translations each of these is empty in the same 37 languages
and present in the other 34, so in those 37 every stage fails.

`QueryForm`'s constructor has already created the discussion, its
participant and an empty head note when `fetch()` fails. The window is
loaded by ui-library's `AjaxModalWrapper` through `useFetch()`, whose
`ofetch` (1.4) retries a failed `GET` once on a 500 by default, so each
press runs the constructor twice and leaves two empty discussions.

The reach:

- `PKPStageParticipantNotifyForm` serves "Assign" (`AddParticipantForm`)
  and a participant's "Notify" alike (code).
- `PKPStageParticipantNotifyForm::sendMessage()` (line 219) passes the
  chosen template's subject to `compileParams()` for the discussion's
  title (line 208's `->subject(null)` is harmless: `Mailable` turns it
  into `''`). A language that names the template but not its subject
  (Azerbaijani leaves `emails.discussion.subject` empty) fails when the
  window's "OK" is pressed with the "Discussion (Submission)" message,
  after the participant and the discussion have been saved (code).
- `StageParticipantGridHandler::fetchTemplateBody()` (line 601) and
  `QueriesGridHandler::fetchTemplateBody()` (lines 781–782) pass the
  body and subject of the predefined message chosen; they fail for a
  language with no body translation, such as `zh_Hant` for
  `emails.editorAssign.body` (code).
- The stage mailable's own template ("Discussion (Submission)") is
  listed without `compileParams()`, so its empty name shows as an empty
  entry rather than failing (code).
- The pkp issue's own install had no default rows at all in its one
  language; the same lines fail there (code; how an install loses them
  is not known).
- `main` no longer lists email templates in these windows: since
  `pkp/pkp-lib#12593` they offer discussion task templates, and the
  walk on `main` opens "Assign" in Italian. `main`'s
  `ReviewReminderForm::getEmailTemplates()` (line 254) compiles alternate
  names the same way, but the review reminder has no default
  alternates and a template added under Settings › Emails must have a
  name, so no screen reaches it (code).

## Proposed fix

Label a template that has no name in the context's languages by its
subject, compiled as before, and by its key only when it has no subject
either; and give `compileParams()` a string where the subject and body
of the chosen message are compiled. The subject is the message's own
subject line in the journal's language, it is what these lists showed
before `pkp/pkp-lib#8407`, and the translations carry it more often: of
the 37 languages, 24 translate the OJS "Assign Editor" subject, Italian's
reading "Assegnazione di una proposta editoriale {$contextName}". A raw
key such as `EDITOR_ASSIGN_SUBMISSION` is left for the 13 that have
neither; it is still a choice the editor can make, where leaving the
message out would hide it with no explanation.

The two lists are the same code, so the fix moves it into the
`StageMailable` trait both forms already use; it also sets `$templates`
before the role check, which the pkp issue notes was left unset for
users who fail it. In outline:

```php
// controllers/grid/queries/traits/StageMailable.php
protected function getStageTemplateNames(Context $context, Submission $submission): array
{
    $mailable = $this->getStageMailable($context, $submission);
    $data = $mailable->getData();
    $defaultKey = $mailable::getEmailTemplateKey();
    $label = function (?EmailTemplate $template, string $key) use ($data): string {
        $text = $template?->getLocalizedData('name') ?: $template?->getLocalizedData('subject');
        return is_string($text) && $text !== '' ? Mail::compileParams($text, $data) : $key;
    };
    $templates = [$defaultKey => $label(Repo::emailTemplate()->getByKey($context->getId(), $defaultKey), $defaultKey)];
    foreach (Repo::emailTemplate()->getCollector($context->getId())->alternateTo([$defaultKey])->getMany() as $alternateTemplate) {
        $templates[$alternateTemplate->getData('key')] = $label($alternateTemplate, $alternateTemplate->getData('key'));
    }
    return $templates;
}
```

`PKPStageParticipantNotifyForm::fetch()` and `QueryForm::fetch()` call
it. `sendMessage()` (line 219) and the two `fetchTemplateBody()`
methods read `getLocalizedData('subject') ?? ''` and
`getLocalizedData('body') ?? ''`. Compiling the stage mailable's own
name too changes nothing for it: `compileParams()` returns text
without variables as it is.
The whole change is
[fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/assign-participant-template-no-name-error/fix.diff),
against pkp-lib `stable-3_5_0`.

Tried on 3.5 in all three apps: with it, steps 10 and 11 open their
windows with nothing in the server log, and "Add discussion" leaves only
the draft its open window holds. The predefined messages read "Un
messaggio relativo a Journal of Public Knowledge" and "Assegnazione di
una proposta editoriale Journal of Public Knowledge" (OMP: "Incarico
redazionale"); OPS, which has no Italian subjects, lists the second as
`EDITOR_ASSIGN_PRODUCTION`. On the unchanged English and French dataset
both windows list the same messages with the fix in and out
("Discussion (Submission)", "Assign Editor"; OPS "Discussion
(Production)", "Editor Assigned").

**Alternatives**

- Fall back in `emailTemplate\DAO::fromRow()` to the site's primary
  language when no context language has text: it would mend every
  reader at once, but every template read through the API and the
  Emails settings would carry text in a language the journal does not
  offer, which is a product decision.
- Store the English text when a translation is missing
  (`installEmailTemplateLocaleData()`): it needs an upgrade step to
  repair the rows already stored empty, and still fails on an install
  with no rows, like the pkp issue's.
- List the template under its key alone, as the pkp issue proposes: it
  shows `EDITOR_ASSIGN_SUBMISSION` to an Italian editor where the
  subject would say what the message is.
- Drop `compileParams()` from the names, which the pkp issue suggests
  since names carry no `{$variable}` placeholders: the default names
  have none, but a name a manager gives a custom template may, and the
  subject fallback needs it.

**What goes with it**

- A backport to `stable-3_4_0`, where the same lines exist; `main`
  needs nothing.
- A unit test of `getStageTemplateNames()` with a template whose name
  is empty in the context's languages.

Medium: changes in five pkp-lib files, and a unit test.

## Evidence

- Kept script:
  [walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/assign-participant-template-no-name-error/walk.js)
  with its
  [lib.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/assign-participant-template-no-name-error/lib.js),
  on an install loaded from PKP's default test dataset (pkp/datasets
  4442b7e2, 2026-12-08), PostgreSQL, PHP 8.3: as `admin` steps 1–7, as
  `dbarnes` steps 8–11; run with
  `node bin/probe.js all shared/playwright/checks/issues/assign-participant-template-no-name-error/walk.js`
  (`PKP_E2E_LINE=stable-3_5_0` in front for 3.5; `WALK_MODE=neighbour`
  walks the untouched English and French dataset, steps 9–11, and
  records the predefined-message lists). It also reads the
  submission's stored discussions (`queries`) before and after.
- The two empty discussions: after step 11 on OJS 3.5, `queries` 2 and
  3 for submission 4 at stage 1, each with dbarnes as participant and
  one head note with no text; on OMP the list then showed the two rows
  quoted under Observed.
- Fix trial, on the `stable-3_5_0` checkouts (`main` no longer has the
  fault): `PKP_E2E_LINE=stable-3_5_0 node bin/try-fix.js apply shared/playwright/checks/issues/assign-participant-template-no-name-error/fix.diff ojs omp ops`,
  a fresh dataset, the kept script; then `WALK_MODE=neighbour` with
  the fix in, and again after `revert` on a fresh dataset.
- Tips walked: OJS `main` a57f39a5c9, OMP `main` 7f411086e, OPS `main`
  309f8eef78, pkp-lib `main` ec9b4fe8c2; OJS `stable-3_5_0` de74352074,
  OMP `stable-3_5_0` f9910f58e, OPS `stable-3_5_0` d32fe2c0b1, pkp-lib
  `stable-3_5_0` ce61febf00.
- On `main` step 11 has no legacy window ("Tasks & Discussions"
  replaces it) and was not walked.
- 3.4 (code): pkp-lib `stable-3_4_0` c0bff44f51 has the same lines
  (`PKPStageParticipantNotifyForm.php` 106–112, `QueryForm.php`
  274–280), the same empty-string handler (`emailTemplate/DAO.php` 324)
  and the same filter on the context's languages (172); its
  `locale/it/manager.po` leaves `mailable.editorAssignedManual.name`
  empty. OJS 792fe5d38b, OMP a8de4e90f, OPS 145015da42 register the
  `EDITOR_ASSIGN_*` alternates.
- 3.3 (code): pkp-lib `stable-3_3_0` 1b0700cb7f lists
  `$thisTemplate->getSubject()` (`PKPStageParticipantNotifyForm.inc.php`
  line 98) with no `compileParams()` call.
- Language count: the `.po` files of the 3.5 language folders of OJS
  and OMP (`lib/pkp/locale`, `locale`), read for
  `mailable.editorAssignedManual.name`, `mailable.copyeditRequest.name`
  and `mailable.layoutRequest.name`; OPS's `mailable.editorAssign.name`
  is also missing in Greek.
- Read in the code, not walked: the way round (a second "UI" language
  that names the messages puts its default rows back into `fromRow()`;
  walked only as the dataset's own English and French journal); who
  sees and may delete the empty discussions
  (`QueriesAccessHelper::getCanListAll()`, `getCanDelete()`); the review
  and copyediting stages; "Notify"; the `sendMessage()` and
  `fetchTemplateBody()` failures for other languages; 3.4; the retry
  (`ofetch` 1.4.1's default `retry` of 1 for a `GET`, status 500 among
  its `retryStatusCodes`). Unverified: whether giving each template a
  name under Settings › Workflow › Emails (the form has a "Name" box)
  also gets round it. MySQL not checked; the pkp issue saw the same
  fatal on MySQL.
