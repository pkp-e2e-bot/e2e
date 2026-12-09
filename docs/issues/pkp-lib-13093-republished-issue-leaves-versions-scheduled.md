# Publishing an issue again leaves out its articles that have an unpublished new version

- **Severity** medium
- **Effort** small
- **Kind** regression
- **Affects**
  - main: OJS
  - 3.5: none
  - 3.4: none (code)
  - 3.3: none (code)
- **Introduced** `pkp/ojs#5308` for `pkp/pkp-lib#12245` · [da7c68874e](https://github.com/pkp/ojs/commit/da7c68874ee68d46f4ed7a672ff390cc49aec35a) · 2026-02-17 · Alec Smecher (asmecher)
- **Upstream** pkp/pkp-lib#13093 (open), this report's origin; fix in PR pkp/ojs#5713 (open), not yet in main
- **Tracked in** [`docs/tracking/pkp-lib-triage.md`](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `pkp/pkp-lib#13093`
- **Checked** 2026-12-09, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

A journal editor unpublishes an issue and then publishes it again. Every
article in the issue that has a newer, unpublished version (a draft
started with "Create New Version") does not come back. The version that
was live goes back to "Scheduled" when the issue is unpublished, and it
stays there. So the article is missing from the issue's table of
contents, its page answers "404 Not Found", and the journal's OAI-PMH
feed keeps it as a deleted record.

Nothing says so: the issue is published again and the other articles
are back. Two places give it away. The issue's "Items" count on the
Issues page is one lower for each article left out, and the version's
own status in the workflow reads "Scheduled". An editor can bring each
article back by hand from its workflow.

An editor meets this when correcting an issue after it went out.

## Impact

- **Lost:** the article's public page, its place in the issue and its
  OAI-PMH record, which harvesters and indexes read as withdrawn.
- **Who:** editors and journal managers, and the readers of each article
  left out. Only `main` has the fault, so no released version carries
  it; it matters before the next release.
- **Way round:** by hand, one article at a time. In the article's
  workflow, the editor unschedules the version that was live and
  publishes it again into the same issue. The article, its page and its
  OAI-PMH record come back, and the draft stays a draft. Unpublishing
  and publishing the issue once more does not help.

Medium: the silent loss of a published article would make it high; the
rarity of the state keeps it medium; and it is not in a release yet.

## Steps to reproduce

Preconditions:

- PKP's default test dataset, OJS `main`. Nothing to create: submission
  1, "The Signalling Theory Dividends: A Review Of The Literature And
  Empirical Evidence", is published in "Vol. 1 No. 2 (2014)" as
  "Version of Record 1.0" and already has an unpublished "Version of
  Record 1.1". Submission 17, "Antimicrobial, heavy metal resistance and
  plasmid profile of coliforms isolated from nosocomial infections in a
  hospital in Isfahan, Iran", is in the same issue with one version.

Steps:

1. Sign in as `dbarnes`.
2. Open "Issues", tab "Back Issues". The row "Vol. 1 No. 2 (2014)" reads
   2 under "Items".
3. Press the row's arrow, then "Unpublish Issue", and answer "OK" to
   "Are you sure you want to unpublish this published issue?".
4. Open the tab "Future Issues" and read the row's "Items".
5. Press the row's arrow, then "Publish Issue". Untick "Send an email
   about this to all registered users." and press "OK".
6. Sign out. Open the issue's page
   (`/index.php/publicknowledge/issue/view/1`) and the article's page
   (`/index.php/publicknowledge/article/view/1`).
7. Open the journal's OAI-PMH list
   (`/index.php/publicknowledge/oai?verb=ListIdentifiers&metadataPrefix=oai_dc`)
   and find the header of `article/1`.
8. Sign in again as `dbarnes`, open submission 1's workflow and, in its
   Publication menu, "Version of Record 1.0" › "Title & Abstract" (3.5:
   the workflow's "Publication" tab).

**Expected:** in step 4 "Items" reads 2. After step 5 the issue's page
lists both articles and the article's page opens. In step 7 the header
of `article/1` has no `status="deleted"`. In step 8 "Version of Record
1.0" reads "Status: Published", and "Version of Record 1.1" stays
unpublished.

**Observed:** in step 4 "Items" reads 1. After step 5 "Back Issues"
also reads 1. The issue's page lists only "Antimicrobial, heavy metal
resistance and plasmid profile of coliforms isolated from nosocomial
infections in a hospital in Isfahan, Iran", and the article's page
answers "404 Not Found". In step 7 the article is still deleted:

```xml
<header status="deleted">
  <identifier>oai:ojs2.localhost:article/1</identifier>
  …
</header>
```

In step 8 the workflow reads "Status: Scheduled" with "Preview" and
"Unschedule", and the submission's own badge reads "Scheduled".

Submission 17, which has no draft, comes back: it is listed, its page
opens and its OAI-PMH header carries no `status="deleted"`.

The way round, walked after step 8: "Unschedule" (confirmed), then
"Schedule For Publication". The "Review Publishing Details" panel opens
with "Assign To Current/Back Issue" and "Vol. 1 No. 2 (2014)" already
chosen. "Confirm" asks "This will be published immediately in Vol. 1
No. 2 (2014). Are you sure you want to publish this?", and "Publish"
gives "Status: Published". The issue's page lists both articles again,
the article's page opens, its OAI-PMH header is no longer deleted,
"Items" reads 2, and "Version of Record 1.1" reads "Status:
Unpublished".

## Cause

`IssueGridHandler::publishIssue()`
(`classes/controllers/grid/issues/IssueGridHandler.php`, line 618 on
`main`) picks the submissions to publish by the status of their
**current** publication:

```php
$submissions = Repo::submission()->getCollector()
    ->filterByContextIds([$issue->getJournalId()])
    ->filterByIssueIds([$issue->getId()])
    ->filterByCurrentPublicationStatus([PKPPublication::STATUS_SCHEDULED, PKPPublication::STATUS_PUBLISHED])
    ->getMany();
```

The loop below it then publishes each of their publications that is in
this issue and `STATUS_SCHEDULED`. But the publication to restore is
not always the current one.

`unpublishIssue()` takes every submission in the issue, with no status
filter. For each published publication in the issue it calls
`Repo::publication()->unpublish()` and then `publish()`, which leaves
the publication `STATUS_SCHEDULED`. Each of those calls runs
`Repo::submission()->updateCurrentPublication()` when the status
changes. With no published publication left,
`getCurrentPublicationIdByPublications()`
(`lib/pkp/classes/submission/Repository.php`) makes the last
publication current, which is the draft. A draft is `STATUS_QUEUED`, so
the republish's filter drops the submission, and its scheduled version
is never reached. The walk's stored rows show it: after the unpublish,
submission 1's `current_publication_id` moved from 1 to 2 (the draft),
and publication 1 was still `STATUS_SCHEDULED` (5) after the republish.

The filter came with `da7c68874e` ("Review and fix use of
PKPSubmission::STATUS_…", `pkp/pkp-lib#12245`). Before it,
`publishIssue()` filtered on the submission's own status with
`filterByStatus([Submission::STATUS_SCHEDULED, Submission::STATUS_PUBLISHED])`.
On `main` too, `getStatusByPublications()` gives a submission whose
Version of Record is scheduled the status `STATUS_SCHEDULED`. So that
filter kept the submission in the republish, as it still does on 3.5
and older.

Reach:

- "Items" (`Issue::getNumArticles()`, `classes/issue/Issue.php`): the
  same change gave it the same filter on the current publication. It
  counts one article short from the unpublish on, as walked.
- OAI-PMH: the unpublish wrote a tombstone for `article/1`
  (`ArticleTombstoneManager::reconcileTombstonesOnUnpublish()`). It is
  removed only when a publication of the article becomes published and
  current again (`reconcileTombstonesOnPublish()`, called from OJS's
  `Publication\Repository::publish()`), which the republish never does
  here. The same change's edit to `classes/oai/ojs/OAIDAO.php`
  (`a.status` to `p.status`) plays no part: after the fault the
  submission's status is also `STATUS_SCHEDULED`, so the old check
  would leave the record out as well.
- Another unpublish and republish changes nothing: `unpublishIssue()`
  touches only published versions, so the scheduled one is left as it
  is and the draft stays current. Read in the code.
- The issue's preview while it is unpublished, and its section
  headings (`IssueHandler::setupIssueTemplate()`,
  `section/DAO::getByIssueId()`), filter on the current publication's
  status too. They leave the article out while the draft is current and
  show it again once a republish restores the version. Their wider rule
  is the subject of [pkp-e2e#410](https://github.com/pkp/e2e/issues/410);
  read in the code, not changed here.
- A first publication of an issue is not affected: there the scheduled
  version is the current one. Walked with the fix in and out (Proposed
  fix).
- The other callers of `filterByCurrentPublicationStatus()` (the DOI
  lists and exports, the sitemap, statistics, the submissions API) do
  not read issue membership: read in the code, not affected.

## Proposed fix

The fix is the change of the open PR pkp/ojs#5713 to three files,
without its import aliases, its docblock tidy-ups elsewhere and the
reformatting of `unpublishIssue()`'s condition:
[fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/republished-issue-leaves-versions-scheduled/fix.diff).
`publishIssue()` takes every submission with a publication in the issue,
as `unpublishIssue()` does, and leaves the choice to the loop, which
already publishes only a publication of this issue that is
`STATUS_SCHEDULED`:

```diff
             $submissions = Repo::submission()->getCollector()
                 ->filterByContextIds([$issue->getJournalId()])
                 ->filterByIssueIds([$issue->getId()])
-                ->filterByCurrentPublicationStatus([PKPPublication::STATUS_SCHEDULED, PKPPublication::STATUS_PUBLISHED])
                 ->getMany();
```

This widens the query to declined submissions in the issue too. That is
harmless, because the loop publishes nothing that is not a
`STATUS_SCHEDULED` publication of this issue.

For "Items", `APP\submission\Collector::filterByIssueIds()` gains an
optional second argument: the statuses that the publication **in the
issue** must have. `Issue::getNumArticles()` passes `STATUS_SCHEDULED`
and `STATUS_PUBLISHED` there, instead of filtering on the current
publication. Existing callers of `filterByIssueIds()` are unchanged.

The diff also rewrites the comment above the query, adds a docblock to
`getNumArticles()`, and writes the loop's constant as
`PKPPublication::STATUS_SCHEDULED`. None of these changes behaviour.

Tried on `main`: with the fix in, the Steps end as Expected. A neighbour
check came out the same with the fix in and out. On the dataset,
submission 6 ("Investigating the Shared Background Required for
Argument…", Production, never assigned to an issue) was scheduled on
screen: Publication Settings › "Assign To Future Issue and Schedule
Only" › "Vol. 2 No. 1 (2015)" › "Save", then "Schedule For Publication"
with the same choice, "Confirm" and "Schedule For Publication". That
issue's "Items" then reads 1, and its first "Publish Issue" publishes
the article.

**Alternatives**

- Go back to `filterByStatus()` on the submission, as 3.5 does. It
  finds this case, but on `main` the submission's status follows only
  the Version of Record (`getStatusByPublications()`), so it would miss
  a scheduled version of another stage. It would also undo the move
  that `pkp/pkp-lib#12245` made away from the submission's status.
- Stop `unpublishIssue()` from moving the current publication onto the
  draft. The current publication follows one rule everywhere
  (`getCurrentPublicationIdByPublications()`). Changing it for one
  caller would make the workflow open on a different version depending
  on how it got there.

**What goes with it**

- Data already stored wrong: no release carries the fault, so only
  installs running `main` can hold articles stuck this way. The fix
  does not bring them back by itself. Each one comes back through the
  per-article way round in Impact, as walked. A migration is not
  proposed.
- Guard: a test that unpublishes and republishes an issue holding an
  article with a draft version, then checks the article's page and the
  issue's table of contents.

Small: one filter line in one handler, plus an optional collector
argument for "Items", all in OJS, with a test.

## Evidence

- Kept script:
  [`walk.js`](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/republished-issue-leaves-versions-scheduled/walk.js),
  on an install loaded from the default dataset (OJS only):
  `PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js ojs shared/playwright/checks/issues/republished-issue-leaves-versions-scheduled/walk.js`.
  `wayround` as the argument adds the way round after the Steps, and
  `neighbour` runs the neighbour check; `PKP_E2E_LINE=stable-3_5_0` in
  front runs it on 3.5. It also records each publication's stored
  `status`, `issue_id` and the submission's `current_publication_id`
  beside the screens.
- Walked 2026-12-09 on PostgreSQL, PHP 8.3, the datasets of
  pkp/datasets `4442b7e2` (2026-12-08): `main` OJS `a57f39a5c9` with
  pkp-lib `ec9b4fe8c2`; `stable-3_5_0` OJS `de74352074` with pkp-lib
  `ce61febf00`.
- 3.5 walk: the same Steps end as Expected ("Items" 2 throughout, both
  articles listed, the article's page open, its OAI-PMH header not
  deleted). Step 8 was read from the stored rows instead of the screen:
  publication 1 was `STATUS_PUBLISHED` and current again after the
  republish. 3.5's `publishIssue()` filters on the submission's status,
  which reads `STATUS_SCHEDULED` after the unpublish.
- 3.4 and 3.3, read in the code. OJS `upstream/stable-3_4_0`
  `792fe5d38b` filters `publishIssue()` with the same `filterByStatus()`,
  and pkp-lib `origin/stable-3_4_0` `c0bff44f51`
  `getStatusByPublications()` gives a submission with a scheduled
  version `STATUS_SCHEDULED`. OJS `upstream/stable-3_3_0` `8c435cf489`
  (`classes/controllers/grid/issues/IssueGridHandler.inc.php`) asks
  `getMany()` for `'status' => STATUS_SCHEDULED`, which pkp-lib
  `origin/stable-3_3_0` `1b0700cb7f`
  `PKPSubmissionService::updateStatus()` sets in the same case. Neither
  branch carries `da7c68874e` nor a backport of `pkp/pkp-lib#12245`.
- `fix.diff` is taken from pkp/ojs#5713 at `65e4935b3f`.
- Upstream searched 2026-12-09 in pkp/pkp-lib, pkp/ojs and
  pkp/ui-library, by the symptom and by `publishIssue`,
  `filterByCurrentPublicationStatus` and `getNumArticles`: no other
  issue about this fault.
