# "View submission" on an unpublished article's, book's or preprint's preview refuses its author and unassigned staff

- **Severity** low
- **Effort** medium
- **Kind** defect
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: OJS, OMP, OPS (code)
  - 3.3: OJS (code; OMP and OPS have no preview)
- **Introduced** `pkp/ojs#2892` for `pkp/pkp-lib#5565` · [af7cb999ab](https://github.com/pkp/ojs/commit/af7cb999ab229cc6a1cbe82469897a6f0ca22e6e) · 2020-10-29 · Vitaliy Bezsheiko (Vitaliy-1); copied to OMP and OPS by `pkp/pkp-lib#5299` (ajnyga, 2022)
- **Upstream** `pkp/pkp-lib#13047` (open, no PR), covering the author on OJS only
- **Tracked in** spec U13 [A5](https://github.com/pkp/e2e/blob/main/docs/specs/U13-article-landing-page-and-reading.md#a5); spec U69 Rule 5a ([U69](https://github.com/pkp/e2e/blob/main/docs/specs/U69-monograph-landing-page.md), the book's Author)
- **Checked** 2026-12-07, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

Update 2026-12-07: unassigned section editors, assistants and a
journal's Subscription Manager are refused too, on `main` and 3.5. The
fix now hides the link from users who cannot open the workflow, and
covers OJS's Eidos theme.

## Summary

The page of an unpublished article, book or preprint opens, under
"This is a preview and has not been published. View submission", for
two kinds of user: the submission's author, and anyone holding a
manager, section editor, assistant or subscription manager role in the
journal, press or server, whether assigned to the submission or not.
On 3.5 and older it opens only once the submission is in copyediting
or production. Reviewers, readers and visitors get "404 Not Found".

Pressing "View submission" opens the submission's workflow only for
managers, the site administrator and the editors and assistants
assigned to the submission. Everyone else who can open the page is
refused:

- The author, and on a journal a Subscription Manager, get a page
  reading "The current role does not have access to this operation.".
- A section editor who is not assigned to the submission (on a press a
  series editor, on a preprint server a moderator), or a user in an
  assistant role such as Copyeditor or Editorial Board Member, lands on
  the dashboard under a window "Error" with the same sentence.

Nothing is lost. The author reaches the submission from "My
Submissions"; the other refused users may not open the workflow at
all, so the link should not be offered to them. No screen gives these
users a "Preview" button, and no default email links to an unpublished
item's page, so they reach it only by an address typed or shared with
them. The link is in each app's default theme and in OJS's Eidos theme.

## Impact

- **Lost.** Nothing; the author is not told where their submission is.
- **Who.** Users who type or are sent the preview's address; no screen
  or default email leads there.
- **Way round.** None needed: the author has "My Submissions", and the
  others have no workflow to reach.

Low: a dead link on a page these users seldom reach, with nothing lost.
An email template that an editor edits to carry the item's address
before publication would bring more users to the link, and would
raise the severity.

Effort medium: a new sentence for the notice and a link target chosen
per role, in the handler and template of each of three apps, plus the
Eidos template and the pkp-lib string.

## Steps to reproduce

Preconditions:
- PKP's default test dataset for `main`, freshly loaded.
- Journal (OJS): submission 5, "Genetic transformation of forest
  trees", is in Production and has never been published. Its author is
  `ddiouf`; `minoue` (Section editor) and `svogt` (Copyeditor) are not
  assigned to it.
- The dataset has no Subscription Manager. As `admin`: Administration ›
  "Hosted Journals" › the journal's arrow › "Settings wizard" › "Users",
  search `ckwantes`, "Edit User", tick "Subscription Manager", "OK".

Each of `ddiouf`, `minoue`, `svogt` and `ckwantes` in turn:

1. Sign in as the user.
2. Type the article's address,
   `/index.php/publicknowledge/en/article/view/5`. The article's page
   opens under "This is a preview and has not been published. View
   submission".
3. Press "View submission".

Press (OMP): the same at `/index.php/publicknowledge/en/catalog/book/4`
(submission 4, "How Canadians Communicate: Contexts of Canadian Popular
Culture", in Production) as `bbeaty` (its author), `sberardo` (Series
editor, not assigned) and `svogt` (Copyeditor, not assigned). Preprint
server (OPS): the same at `/index.php/publicknowledge/en/preprint/view/1`
(submission 1, "The influence of lactation on the quantity and quality
of cashmere production", in Production) as `ccorino` (its author),
`minoue` (Moderator, not assigned) and `ckwantes` once given the
"Editorial Board Member" role as above ("Hosted Servers"; the dataset
has no assistant on the server). The steps are the same on
`stable-3_5_0`.

**Expected:** the author's "View submission" opens their submission
as "My Submissions" does, at
`/index.php/publicknowledge/en/dashboard/mySubmissions?workflowSubmissionId=5`.
A user who may read the preview but may not open the submission's
workflow is not offered a link that refuses them.

**Observed:** every user's "View submission" links to
`…/en/dashboard/editorial?workflowSubmissionId=5` (on the press and the
server, 4 and 1).

- `ddiouf`, `bbeaty`, `ccorino` (the authors) and `ckwantes` as
  Subscription Manager land on
  `…/en/user/authorizationDenied?message=user.authorization.roleBasedAccessDenied`,
  which reads, under the site's header and "Home /":

  ```
  The current role does not have access to this operation.
  ```

- `minoue`, `sberardo`, `svogt` and `ckwantes` as Editorial Board
  Member land on
  `…/en/dashboard/editorial?workflowSubmissionId=5&currentViewId=assigned-to-me`
  (4 and 1 on the press and the server) under a window:

  ```
  Error
  The current role does not have access to this operation.
  OK
  ```

  Behind it, the page's
  `GET /index.php/publicknowledge/api/v1/submissions/5` (4, 1) answered
  401 Unauthorized.

Signed in as `dbarnes` (the editor, or on OPS a manager), as the
assigned `sberardo` (OJS, OPS) or as the assigned Copyeditor `mfritz`
(OJS, OMP), the same steps open the submission's workflow.

## Cause

The preview notice builds its link in each app's page template, always
to the editorial dashboard:

```smarty
{capture assign="submissionUrl"}{url page="dashboard" op="editorial" workflowSubmissionId=$article->getId()}{/capture}
{translate key="submission.viewingPreview" url=$submissionUrl}
```

OJS [`article_details.tpl`](https://github.com/pkp/ojs/blob/9e3ce0d0efbf2f7ca54a63c78143e8181ea13455/templates/frontend/objects/article_details.tpl#L78-L83),
OMP [`monograph_full.tpl`](https://github.com/pkp/omp/blob/885125980104815ed18041b27c7711da6339ed36/templates/frontend/objects/monograph_full.tpl#L78-L84)
and OPS [`preprint_details.tpl`](https://github.com/pkp/ops/blob/9de7e67e1341fc74856747254eeb1af116942610/templates/frontend/objects/preprint_details.tpl#L71-L79)
carry the same two lines, and OJS's Eidos theme the same link in
[`notice-preview.blade`](https://github.com/pkp/ojs/blob/9e3ce0d0efbf2f7ca54a63c78143e8181ea13455/plugins/themes/eidos/templates/components/article/notice-preview.blade).

The preview admits more users than that link does.
[`Repository::canPreview()`](https://github.com/pkp/pkp-lib/blob/0b62383932795a0718a81b969cd94312f0dc3e0e/classes/submission/Repository.php#L617-L640)
lets in anyone with an author stage assignment on the submission, and
through
[`_roleCanPreview()`](https://github.com/pkp/pkp-lib/blob/0b62383932795a0718a81b969cd94312f0dc3e0e/classes/submission/Repository.php#L1567-L1589)
anyone holding a manager, section editor, assistant or subscription
manager role in the context, assigned or not. The page handlers serve
the preview under that check: OJS `ArticleHandler::initialize()`, OMP
`CatalogBookHandler::book()`, OPS `PreprintHandler::initialize()`.

The editorial dashboard admits fewer:

- [`PKPDashboardHandler::__construct()`](https://github.com/pkp/pkp-lib/blob/0b62383932795a0718a81b969cd94312f0dc3e0e/pages/dashboard/PKPDashboardHandler.php#L83-L109)
  opens `dashboard/editorial` to the site administrator, managers,
  section editors and assistants only. Authors get `mySubmissions`, and
  a Subscription Manager neither: both meet the access-denied page.
- Inside it, the workflow loads the submission from
  `api/v1/submissions/{id}`, which `SubmissionAccessPolicy` opens to a
  section editor or assistant only with a stage assignment on that
  submission:
  [`getAccessibleWorkflowStages()`](https://github.com/pkp/pkp-lib/blob/0b62383932795a0718a81b969cd94312f0dc3e0e/classes/user/Repository.php#L214-L270)
  returns the stages of the user's assignments on the submission, and
  every stage for a manager or the administrator who has none. An
  unassigned section editor or assistant gets an empty list, the 401
  and the "Error" window.

The link has pointed at the editorial side since the notice was added.
OJS got it with its preview in 2020 (the commit in Introduced), as
`workflow/access/{id}`, a route that also needs a manager role or a
stage assignment. That change was for `pkp/pkp-lib#5565`, "Allow
editors and editorial assistants to preview an article before it is
published", so the editors' and assistants' preview by role is
deliberate; authors could already open their unpublished article then.
In 2025 the new dashboard (`pkp/pkp-lib#10670`; `pkp/ojs#4583`,
`pkp/omp#1804` and the OPS commit
[5f7424f9e7](https://github.com/pkp/ops/commit/5f7424f9e7bece64fe22c3301592064fb62fb022))
changed the address to `dashboard/editorial`. The Eidos theme
(`pkp/ojs#5784`, 2026) copied it.

pkp-lib already has both halves of the rule the link needs:
[`Repository::getWorkflowUrlByUserRoles()`](https://github.com/pkp/pkp-lib/blob/0b62383932795a0718a81b969cd94312f0dc3e0e/classes/submission/Repository.php#L167-L268)
sends a submission's author to `dashboard/mySubmissions`, a reviewer to
the review page and everyone else to `dashboard/editorial` ("If they
can't access it, they'll be blocked there"), and
`getAccessibleWorkflowStages()` says whether the user may open the
workflow at all. The notifications and the submission schema's
`urlWorkflow` use the first; the templates use neither.

The same link elsewhere, each read in the code:

- A book's chapter pages, opened before the book is published, carry no
  preview notice, so no such link.
- The other `dashboard/editorial` links (the editors' assignment
  notifications, OJS's table of contents grid and its articles report)
  sit on screens only editorial roles reach.

## Proposed fix

First a product question, which the team decides:
`pkp/pkp-lib#13047` asks whether authors should reach the preview at
all. If they should not, `canPreview()` changes for them, and the
link no longer matters to them. The staff's preview by role is the
purpose of `pkp/pkp-lib#5565` and stays either way.

Recommended: keep the preview as it is and fix the link. Each app's
page handler passes the notice the workflow URL for this user's role,
only when the user may open that workflow, and the notice drops the
link when there is none. That is one handler and one template per app,
the Eidos template in OJS, and one new locale string in pkp-lib
([fix-ojs.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/author-view-submission-access-denied/fix-ojs.diff),
[fix-omp.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/author-view-submission-access-denied/fix-omp.diff),
[fix-ops.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/author-view-submission-access-denied/fix-ops.diff);
each carries the pkp-lib string). In OJS, `ArticleHandler::view()` adds
to its template variables:

```php
// The preview notice's "View submission": the workflow this user may open, if any
'submissionWorkflowUrl' => $publication->getData('status') !== PKPPublication::STATUS_PUBLISHED
    && $request->getUser()
    && Repo::user()->getAccessibleWorkflowStages($request->getUser()->getId(), $article->getData('contextId'), $article)
    ? Repo::submission()->getWorkflowUrlByUserRoles($article)
    : null,
```

`article_details.tpl` replaces its two lines with:

```smarty
{if $submissionWorkflowUrl}
    {translate key="submission.viewingPreview" url=$submissionWorkflowUrl|escape}
{else}
    {translate key="submission.viewingPreviewWithoutLink"}
{/if}
```

and pkp-lib's `locale/en/submission.po` adds
`submission.viewingPreviewWithoutLink`, "This is a preview and has not
been published.". OMP does the same in `CatalogBookHandler::book()` and
`monograph_full.tpl`, OPS in `PreprintHandler::view()` (with
`PKPSubmission::STATUS_PUBLISHED`, which it already imports) and
`preprint_details.tpl`, and Eidos's `notice-preview.blade` takes the
same branch.

Tried on `main` on all three apps. The authors' "View submission" now
opens their submission on "My Submissions"
(`…/en/dashboard/mySubmissions?workflowSubmissionId=5`, and 4 and 1 on
the press and the server). The unassigned section editors, Copyeditors,
Editorial Board Member and Subscription Manager see the notice as
"This is a preview and has not been published.", with no link. A check
that users who already had a working link keep it, run with the fix
in and out:
`dbarnes`, the assigned `sberardo` and the assigned Copyeditor `mfritz`
still get the link and land on the editorial workflow. The Eidos part
was not walked.

The author keeps a link because their own author assignment on the
submission gives `getAccessibleWorkflowStages()` a non-empty list; a
Subscription Manager or an unassigned section editor has none. The
URL is worked out only on a preview, so published pages make no extra
queries. A user who is both a manager and the submission's author is
sent to "My Submissions", as their notifications already do.

**Alternatives:**

- Linking every user through `getWorkflowUrlByUserRoles()` alone fixes the author but still sends the
  unassigned staff and the Subscription Manager to a refusal: the
  helper gives everyone who is not an author or reviewer the editorial
  dashboard.
- Narrowing `canPreview()` to the users who may open the workflow would
  take the preview from the editors and assistants `pkp/pkp-lib#5565`
  gave it to; for authors it is the team's call, above.
- Hiding the notice from users without workflow access would leave them
  a page that does not say it is unpublished.
- Having `dashboard/editorial` forward an author to `mySubmissions`
  would cover any stale link but not the staff, and bends a role-scoped
  page to repair one wrong link.
- A role test inside the templates would repeat in Smarty and Blade the
  rule pkp-lib already owns.

**What goes with it:**

- Themes that override these templates keep their own copy of the old
  link until they adopt `$submissionWorkflowUrl`.
- No stored data changes; no API or hook changes.
- A backport to 3.5: OPS's diff and the pkp-lib string apply as they
  are. OJS and OMP need their own diffs
  ([fix-ojs-3_5.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/author-view-submission-access-denied/fix-ojs-3_5.diff),
  [fix-omp-3_5.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/author-view-submission-access-denied/fix-omp-3_5.diff)):
  their handlers assign other variables there, and 3.5 has no
  `PKPPublication::STATUS_PUBLISHED`, so the test uses
  `PKPSubmission::STATUS_PUBLISHED`, which both handlers import. 3.5 has
  no Eidos theme. 3.4 and 3.3 need the same change
  against their own link (`workflow/access/{id}`) and helpers (3.4
  `getWorkflowUrlByUserRoles()` sends authors to `authorDashboard`;
  3.3 has it in `PKPSubmissionService`).
- The guard: an e2e scenario where the author's "View submission" opens
  their submission, an unassigned section editor's preview has no link,
  and the editor's still opens the editorial workflow.

Medium: three app repositories and pkp-lib, each change a few lines
following existing helpers, with no data repair.

## Evidence

- Kept script:
  [walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/author-view-submission-access-denied/walk.js)
  (helpers in `lib.js` beside it) takes the Steps for each user on an
  install freshly loaded from the default dataset, the role given on
  screen by `admin` included:
  `PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/author-view-submission-access-denied/walk.js`.
  `MODE=nb` in front runs only the check that users who already had a
  working link keep it: `dbarnes`, the assigned `sberardo` (OJS, OPS) and the
  assigned Copyeditor `mfritz` (OJS, OMP) take the same steps. The fix
  was tried with `node bin/try-fix.js apply …/fix-<app>.diff <app>`,
  the steps and the `MODE=nb` walk, `revert`, then the `MODE=nb` walk
  again.
- Walked on `main` and `stable-3_5_0` (OJS, OMP, OPS), PostgreSQL;
  nothing here depends on the database. Datasets: pkp/datasets fetched
  at 30f2f199 (2026-12-06).
- Tips: `main` OJS 9e3ce0d0ef, OMP 885125980, OPS 9de7e67e13 (lib/pkp
  0b62383932 in all three); `stable-3_5_0` OJS ee8eb496d5, OMP
  e0274aa19, OPS 1ca63f642b (lib/pkp b02a51381d); `stable-3_4_0` OJS
  792fe5d38b, OMP a8de4e90f7, OPS 145015da42 (lib/pkp c0bff44f51);
  `stable-3_3_0` OJS 51f4b53f37 (lib/pkp 1b0700cb7f).
- Code reads: 3.5, the three templates (the same `dashboard/editorial`
  link), `_roleCanPreview()` (the same four roles), `canPreview()`
  (copyediting and production only) and `getAccessibleWorkflowStages()`
  (the user's assigned stages; every stage for an unassigned manager or
  administrator). The 3.5 diffs pass `git apply --check` against the
  3.5 tips (OPS's `fix-ops.diff` too); they were not walked. 3.4, the three templates link to
  `workflow/access/{id}`, which `PKPWorkflowHandler::authorize()`
  guards with `UserAccessibleWorkflowStageRequiredPolicy`, managers or a
  stage assignment, while `_roleCanPreview()` admits the same four roles
  and `canPreview()` the author, both in copyediting and production.
  3.3, OJS `article_details.tpl` links to `workflow/access`, guarded the
  same way (`PKPUserService::getAccessibleWorkflowStages()`), and
  `IssueAction::allowedPrePublicationAccess()` admits the author and,
  through `_roleAllowedPrePublicationAccess()`, the same four roles from
  copyediting on. OMP and OPS on 3.3: their book and preprint templates
  have no preview notice. `main`: `canPreview()` lost its stage limit in
  768b0a3991 (`pkp/pkp-lib#12245`); the Eidos theme's
  `notice-preview.blade` came with 7e31b4ebe5 (`pkp/ojs#5784`, Nate
  Wright, 2026-12-01).
- Emails: the one default email that links to the item's page,
  "Publication Published" (`AuthorPublicationPublished`, sent by
  `NotifyAuthorOnPublication`), goes out only once the publication's
  status is published; `{$submissionPublishedUrl}` is offered to every
  template an editor edits. OMP and OPS's notice copies (2022):
  [2004cab1d5](https://github.com/pkp/omp/commit/2004cab1d5b55cb524c9236359ef7e1646a4b3c5),
  [fa646e5cf7](https://github.com/pkp/ops/commit/fa646e5cf78a7c66dd4aa7252e70c3e332e915eb).
- Upstream search 2026-12-07, pkp/pkp-lib, pkp/ojs, pkp/omp, pkp/ops,
  by `viewingPreview`, preview "View submission", preview unassigned
  editor access denied, preview "subscription manager", `canPreview`,
  `_roleCanPreview`: `pkp/pkp-lib#13047` (open, the author on OJS). A
  comment on the closed `pkp/pkp-lib#12987` notes the same link for
  authors; `pkp/pkp-lib#9610` (open) asks for preview at any stage.
- Not driven: 3.4 and 3.3; the Eidos theme.
