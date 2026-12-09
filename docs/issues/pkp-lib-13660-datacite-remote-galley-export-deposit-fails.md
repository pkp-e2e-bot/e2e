# On a DataCite journal, a remote galley's DOI is never deposited and "Export DOIs" fails for its work

- **Severity** high
- **Effort** small
- **Kind** regression
- **Crash** server
- **Affects**
  - main: OJS
  - 3.5: OJS
  - 3.4: OJS (code; another cause): only a galley with neither a file
    nor an address, which fails "Export DOIs" and silently stops
    "Deposit DOIs"
  - 3.3: OJS (code; another cause): a remote galley, and one with
    neither a file nor an address, which fail "Export" and "Register" in
    the DataCite plugin's "Galleys" tab
- **Introduced** `pkp/ojs#4566` for `pkp/pkp-lib#10653` · [26edf866ef](https://github.com/pkp/ojs/commit/26edf866ef16386a614a7fde1dfb2f8bcaa98a8b) · 2024-12-19 · Bozana Bokan (bozana)
- **Upstream** pkp/pkp-lib#13660 (open), this report's origin; no pull request names it (2026-12-09)
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13660`
- **Checked** 2026-12-09, each branch's tip (the commits in Evidence)
- **Model** claude-mythos-5-2, parts on claude-opus-5-5

## Summary

A journal registers article and galley DOIs with DataCite, and a
published work has a remote galley: one saved with "This galley will be
available at a separate website." and an address instead of a file. A
Journal Manager or editor expects "Export DOIs" and "Deposit DOIs" to
handle that work like a work without one.

"Export DOIs" fails on the server and downloads nothing: an "Error"
window shows a PHP type error (on 3.5 no window opens, so nothing seems
to happen). "Deposit DOIs" reports success and sends the work's DOI and
the galleys listed before the remote one, but the remote galley's DOI is
never sent and reads "Submitted" for good; the failed job shows only
under Administration › "Failed Jobs".

A galley saved with neither a file nor an address ("Add galley", "Save",
then "Cancel" in the upload window) breaks the export and the deposit
the same way. The remote-galley failure is new in 3.5, since 3.4
deposits a remote galley; the file-less galley's failure is older and
separate, and 3.4 and 3.3 have it too.

## Impact

- **Lost**: the DataCite registration of the remote galley's DOI is
  never made, so that DOI does not resolve, and the manager is not told
  (walked). Galleys listed after it are not sent either, and an "Export
  DOIs" over several works downloads nothing for any of them (both read
  in the code).
- **Who**: a journal that registers galley DOIs with DataCite ("Article
  galleys, such as a published PDF" ticked under "Items with DOIs",
  which is off by default) and publishes a remote galley or a galley
  left without a file (both walked, export and deposit). A journal that
  registers with Crossref is not affected (read in the code). "Deposit
  All" and the scheduled "Automatic Deposit" run the same job, the
  second with nobody at the screen (read in the code). On 3.4 a remote
  galley's DOI was deposited (read in the code), so an upgraded journal
  meets the fault at the next deposit of such a work.
- **Way round**: on screen only by adding the galley again with a
  placeholder file uploaded, then ticking "This galley will be available
  at a separate website." in its "Edit" window (walked): it then
  deposits, readers still go to the address, and its DataCite record
  carries the placeholder's format and size. Removing the galley's DOI
  only lets the galleys after it through (read in the code); outside the
  app, the DOI can be registered by hand in DataCite's Fabrica. Even
  after a fix, a "Submitted" DOI waits for "Deposit DOIs" by hand, since
  "Deposit All" and "Automatic Deposit" skip that status (read in the
  code).

High: the deposit fails silently for every work with a remote galley:
the galley's DOI never registers and the manager is told the items were
submitted. The way round needs a manager who knows the deposit failed
and why, and it puts a placeholder's format and size in the public
record; shown as an error with that way round the fault would be medium,
and the silence raises it a level.

## Steps to reproduce

Preconditions:

- PKP's default test dataset, OJS `main` (or `stable-3_5_0`): journal
  `publicknowledge`; submission 17, "Antimicrobial, heavy metal resistance
  and plasmid profile of coliforms isolated from nosocomial infections in
  a hospital in Isfahan, Iran", published in Vol. 1 No. 2 (2014) with one
  galley, "PDF".
- The DataCite settings below use made-up credentials: the failure comes
  before any connection to DataCite. The walk ran on an install that
  cannot reach DataCite or its schema, which shapes the "Error" rows of
  step 10. On an install that reaches DataCite's test system, step 10's
  "Article" and "PDF" read "Error" too, their "View Error" holding
  DataCite's refusal of the made-up credentials, and "Remote lv9c" reads
  "Submitted" the same way.

Setup, as `dbarnes` (Journal editor):

1. Settings › Distribution › "DOIs" › "Setup": "DOI Prefix" `10.1234`;
   under "Items with DOIs" tick "Article galleys, such as a published PDF"
   ("Articles" stays ticked). "Save".
2. Settings › Website › "Plugins": tick "DataCite Manager Plugin".
3. Settings › Distribution › "DOIs" › "Registration": "Registration
   Agency" "DataCite"; "Username (symbol)" `lv9c.user`, "Password"
   `lv9c-pass`; tick "Use the DataCite test system for DOI
   registration…"; "Test Username" `lv9c.test`, "Test Password"
   `lv9c-testpass`, "Test DOI Prefix" `10.5072`. "Save".

A remote galley:

4. Open submission 17, Publication › "Version of Record 1.0" › "Title &
   Abstract" [3.5: Publication › "Title & Abstract"], "Unpublish", and
   confirm "Unpublish".
5. "Galleys" in the same menu: "Add galley". "Galley Label" `Remote lv9c`;
   tick "This galley will be available at a separate website."; "URL of
   remotely-hosted content" `https://example.com/lv9c.html`. "Save". The
   "Galleys" list reads "PDF", then "Remote lv9c".
6. "Schedule For Publication". On "Review Publishing Details" press
   "Confirm" [3.5: no such panel], then "Publish" in the "Schedule For
   Publication" window.

Export and deposit, with jobs run at the end of page loads (the
dataset's `job_runner = On`):

7. "DOIs" in the side menu, "Articles" tab: tick submission 17, "Bulk
   Actions" › "Assign DOIs", confirm "Assign DOIs".
8. Tick submission 17 again, "Bulk Actions" › "Export DOIs", confirm
   "Export DOIs".
9. Tick submission 17, "Bulk Actions" › "Deposit DOIs", confirm "Deposit
   DOIs". Then reload the page twice, at least 5 seconds apart: the
   deposit job is tried three times, once as it is queued and once at
   each reload.
10. Expand submission 17's row.
11. Sign in as `admin`: Administration › "Failed Jobs", and the new row's
    "Details".

A galley with neither a file nor a remote address, as `dbarnes`:

12. Unpublish submission 17 as in step 4.
13. "Galleys": the "Remote lv9c" row's "More Actions" › "Delete", "OK".
    Then "Add galley", "Galley Label" `Nofile lv9c`, "Save", and
    "Cancel" in the window "Upload a File Ready for Publication" that
    opens. The list reads "PDF", then "Nofile lv9c".
14. Publish as in step 6.
15. "DOIs": tick submission 17, "Bulk Actions" › "Assign DOIs", confirm;
    tick it again, "Bulk Actions" › "Export DOIs", confirm "Export DOIs".

**Expected**: step 8 downloads the DataCite export with three records,
the work's, the PDF's and the remote galley's (an install that cannot fetch
DataCite's schema shows the "Error" window naming the schema instead, as
for any work). Step 9 sends all three records; on an install that cannot
reach DataCite, all three DOIs read "Error", each with its "View Error",
and "Failed Jobs" lists nothing new. Step 15 exports the work without a
server error.

**Observed** (PHP 8.3): step 8 downloads nothing. On `main` an "Error"
window reads:

```
PKP\submissionFile\Repository::get(): Argument #1 ($id) must be of type int, null given, called in …/plugins/generic/datacite/filter/DataciteXmlFilter.php on line 129
```

with "OK" (3.5: no window opens; the line is 123). The request
`POST /index.php/publicknowledge/api/v1/dois/submissions/export`
answers 500 with that message, and the server log on `main` has it as a
`production.ERROR` thrown
`at …/lib/pkp/classes/submissionFile/Repository.php:80`.

Step 9 shows "Items successfully submitted for deposit". In step 10 the
row's badge reads "Error"; "Article" and "PDF" read "Error" with "View
Error" (the failed connection to `mds.test.datacite.org`), and "Remote
lv9c" reads "Submitted" and stays so [3.5: the rows show no status; the
badge reads "Error"]. In step 11 "Failed Jobs" reads "There's a total of
1 failed job(s)." with one `PKP\jobs\doi\DepositSubmission` row, and its
"Exception" begins with the same message and `DataciteXmlFilter.php`,
`"line": 129` (3.5: `123`): the job sent the work's and the PDF's
records, then ended while building the remote galley's.

Step 15 ends as step 8 did: no download, the same "Error" window on
`main` and the same 500 on both versions. A deposit of the "Nofile lv9c"
galley in place of step 15's export ends as step 9 did on `main`: the
success message, "Nofile lv9c" reading "Submitted", and one failed job
with the same message.

Control: a work whose galleys all have a file (after step 4, a galley
"Data lv9c" with the component "Data Set" added in place of the remote
one, then steps 6 to 8) goes on from "Export DOIs" to DataCite's schema
check. The test install, which cannot fetch the schema, shows an "Error"
window reading "An XML validation error occurred and the XML could not
be exported.", as for any work.

## Cause

`DataciteXmlFilter::process()`
(`plugins/generic/datacite/filter/DataciteXmlFilter.php`, line 129 on
`main`, 123 on `stable-3_5_0`) loads the galley's file before it builds
the galley's record:

```php
$galleyFile = Repo::submissionFile()->get($galley->getData('submissionFileId'));
```

A galley has no `submissionFileId` when it is remote, or when its upload
was cancelled. The parameter of
`PKP\submissionFile\Repository::get(int $id, …)` is typed `int`, so PHP
throws a `TypeError` on the null.

The rest of the filter is written for a galley without a file:
`process()` wraps the genre lookup, the subjects and the formats in
`isset($galleyFile)` or `!empty($galleyFile)`, and
`createCreatorsNode()`, `createTitlesNode()`, `createDatesNode()` and
`createSizesNode()` do the same. Those guards came with
`pkp/pkp-lib#9044`, which made the filter take a remote galley, and they
are in 3.4. Until `pkp/ojs#4566` the line read
`$galleyFile = $galley->getFile();`, and `Galley::getFile()` returns
null for a galley without a file id. That change, for
`pkp/pkp-lib#10653` ("Removed deprecated Submission functions are still
used"), replaced the deprecated `getFile()` with the repository call and
lost the null case. So the remote-galley failure is new in 3.5.

Once line 129 is fixed, a galley with neither a file nor an address
still fails at two later lines: `createResourceTypeNode()` (line 687)
and `createDescriptionsNode()` (line 1022) call
`$galleyFile->getData('genreId')` whenever the galley has no remote
address (`if (!$galley->getData('urlRemote'))`), whether or not it has a
file. They are older than `pkp/ojs#4566`, and they are where 3.4 fails
for such a galley (read in the code).

Reach:

- "Export DOIs" (`DataciteExportPlugin::exportAsDownload()`) and every
  deposit (`exportAndDeposit()`, run by the `DepositSubmission` job):
  "Deposit DOIs" (walked), "Deposit All" and "Automatic Deposit" (the
  same job, read in the code).
- Within the job, `DatacitePlugin::depositSubmissions()` lists the work
  (when the journal gives articles DOIs), then the current version's
  galleys that have a DOI, in their order, and `exportAndDeposit()`
  builds and sends them one at a time. So the items before the remote
  galley are sent (walked) and those after it are not (read in the
  code). The job is tried three times, 5 seconds apart
  (`BaseJob::$tries`, `$backoff`), and each try sends the earlier items
  again.
- The remote galley's DOI stays "Submitted" because
  `PKPDoiController::depositSubmissions()` and `Repository::depositAll()`
  mark the work's DOIs "Submitted" when they queue the job, and after
  that only `DataciteExportPlugin::updateDepositStatus()` changes a
  status, for an item the job reaches. `DepositSubmission` has no
  `failed()` handler.
- `exportAsDownload()` writes one XML file per item and packs them into
  one archive after the loop. An item whose record throws ends the
  request inside the loop, before the archive is made, so one such work
  leaves an "Export DOIs" over several works with no download (read in
  the code).
- OMP and OPS ship no DataCite plugin. The Crossref filter
  (`ArticleCrossrefXmlFilter`) reads a galley's file only behind
  `!$galley->getData('urlRemote')` and `if ($galleyFile)` (read in the
  code).
- No stored data is wrong: the galleys are saved as the form sends them.

## Proposed fix

Load the file only when the galley has one, and let the two later reads
ask for the file as well as for the address. One file, the same diff on
`main` and `stable-3_5_0`:
[fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/datacite-remote-galley-export-deposit-fails/fix.diff).

```diff
         } elseif ($pubObject instanceof Galley) {
             $galley = $pubObject;
-            $galleyFile = Repo::submissionFile()->get($galley->getData('submissionFileId'));
+            // A remote galley, and one saved without an upload, has no file
+            $galleyFileId = $galley->getData('submissionFileId');
+            $galleyFile = $galleyFileId ? Repo::submissionFile()->get($galleyFileId) : null;
```

and, in `createResourceTypeNode()` and `createDescriptionsNode()`:

```diff
             case isset($galley):
-                if (!$galley->getData('urlRemote')) {
+                if ($galleyFile && !$galley->getData('urlRemote')) {
                     $genre = $plugin->getCache()->get('genres', $galleyFile->getData('genreId'));
```

The filter owns this read, and the guard is the one the code base uses
where a galley may have no file: `classes/publication/Repository.php`
(lines 181–182,
`$galley->getData('submissionFileId') ? Repo::submissionFile()->get(…) : null`)
and lib/pkp's `classes/galley/maps/Schema.php`, which returns early at
line 113 when there is no file id, before its `get()` at line 117. A
galley with neither a file nor an address then gets the record a remote
galley gets, a `JournalArticle` without size or format.

Tried on `main`: with it, both exports (steps 8 and 15) go on to
DataCite's schema check (the test install's "Error" window naming the
schema). The deposit ends with "Article", "PDF" and "Remote lv9c" all
reading "Error" with "View Error" (the failed connection), and "Failed
Jobs" reads "There's a total of 0 failed job(s).". The remote galley's
record and the file-less galley's, built by
`DataciteExportPlugin::exportXML()` with validation off, are each a
`JournalArticle` without size or format. The records of galleys with a
file are the same with the fix in and out: the PDF's is a
`JournalArticle` with `application/pdf` and its size, and a "Data Set"
galley's is a `Dataset` with its description.

- **Alternatives**: `$galleyFile = $galley->getFile();`, as
  `pkp/pkp-lib#13660` suggests, also works for line 129, but it brings
  back the call `pkp/ojs#4566` removed as deprecated. Testing only
  `$galleyFile` in the two later reads, as the issue also suggests,
  would change the record of a galley that has both a file and a remote
  address (the galley form keeps the file when an address is added;
  walked) from `JournalArticle` to what its file's component says.
  Whether a galley with nothing to open should get a DOI at all is a
  product question this fix leaves alone.
- **What goes with it**: DOIs that an earlier deposit left "Submitted"
  need "Deposit DOIs" again by hand. A `failed()` handler on the deposit
  jobs, the follow-up `pkp/pkp-lib#13591` names, would make the next
  fault of this kind read "Error"; it is a separate change. The same
  unguarded call is in `ArticleHandler::downloadSuppFile()`
  (`pages/article/ArticleHandler.php`, line 505), the redirect for
  OJS 2 supplementary-file addresses: it is not part of this diff, and
  the same guard fits there. The test:
  `plugins/generic/datacite/tests/DataciteXmlFilterTest.php` (on `main`
  only) builds the filter with
  `getMockBuilder()->disableOriginalConstructor()` and calls one
  `create…Node()` method, with a bare
  `Mockery::mock(DataciteExportDeployment::class)` as the deployment.
  Two cases fit that pattern once the mock stubs `getPlugin()` (both
  methods call it) and `getNamespace()` (the resource-type node):
  `createResourceTypeNode()` with a galley that has no `urlRemote` and a
  null file gives `resourceTypeGeneral="JournalArticle"`, and
  `createDescriptionsNode()` with the same gives null. Line 129 sits
  inside `process()`, which reads the repositories, so its case needs a
  DB-backed test or the galley's file load moved into a method of its
  own. The 3.5 backport adds the test file, since `stable-3_5_0` has
  only `DataciteExportPluginTest.php` there.

Small: three lines in one filter, following a guard the code base
already uses, and two unit-test cases in the file's existing pattern.

## Evidence

- Kept script:
  [walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/datacite-remote-galley-export-deposit-fails/walk.js)
  (its step ids 1–15 are the Steps), with
  [lib.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/datacite-remote-galley-export-deposit-fails/lib.js)
  and
  [read.php](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/datacite-remote-galley-export-deposit-fails/read.php),
  which builds the same DataCite records with the plugin's `exportXML()`
  (validation off) after each export and prints each record's resource
  type, formats, sizes and descriptions, or the exception. Its other
  modes: `WALK=nb`, the control and the fix's neighbour check (the case
  the fix must leave alone: galleys with a file keep their records),
  which after steps 1–4 adds a galley "Data lv9c" with the component
  "Data Set" and a "Description", publishes, and runs "Assign DOIs" and
  "Export DOIs"; `WALK=nofile`, the deposit of the "Nofile lv9c" galley
  (steps 1–4, step 13's galley, 6, 7, 9–11); `WALK=wayround`, the way
  round (steps 1–4, "Remote lv9c" added with a file of the component
  "Article Text" and then made remote in its "Edit" window, publish, the
  reader's link, 7–11). On an install loaded from the default dataset:
  `PROBE_FEATURE=<feature> node bin/probe.js ojs shared/playwright/checks/issues/datacite-remote-galley-export-deposit-fails/walk.js`
  (`<feature>` names the campaign's test install;
  `PKP_E2E_LINE=stable-3_5_0` in front for 3.5). The test installs
  reach no outside host, so no export downloads there.
- Tips: OJS `main` `67511606bb` (lib/pkp `fdc4d352a9`); OJS
  `stable-3_5_0` `de74352074` (lib/pkp `ce61febf00`); OJS
  `upstream/stable-3_4_0` `792fe5d38b` (lib/pkp `c0bff44f51`),
  `upstream/stable-3_3_0` `51f4b53f37` (lib/pkp `1b0700cb7f`).
  pkp/datasets `4442b7e2` (2026-12-08), the `pgsql` dumps of `main` and
  `stable-3_5_0`, on PostgreSQL.
- Walked 2026-12-09: `main` (the Steps; `WALK=nofile` and
  `WALK=wayround`; then the fix trial: the Steps and the neighbour check
  with the fix in, the neighbour check again with it out) and 3.5 (the
  Steps), each on a freshly loaded dataset. The fix was not walked on
  3.5. `patch --dry-run` applies it to the 3.5 tip's file unchanged
  (offsets −6, −175 and −324 lines), and the code it changes is the
  same.
- `WALK=nofile` on `main`: "Items successfully submitted for deposit";
  the job's first try had run by the time the message showed, the
  second at the first reload 5 seconds later, and the third at the
  second reload, after which "Failed Jobs" listed it (one
  `DepositSubmission`, the line-129 `TypeError`); "Article" and "PDF"
  read "Error" (the connection), "Nofile lv9c" "Submitted".
- `WALK=wayround` on `main`: the galley kept its file id when made
  remote; the reader's link `…/article/view/17/4` answered 302 to
  `https://example.com/lv9c.html`; "Export DOIs" reached the schema
  check like the control; the deposit left "Article", "PDF" and "Remote
  lv9c" all "Error" with "View Error" (the connection) and no failed
  job; the remote galley's record was a `JournalArticle` with the
  placeholder's `text/markdown` and `81B`. Not walked: the removal of
  the galley's DOI (`DoiListItem.vue` deletes a DOI whose box is
  emptied under "Edit", which is offered only while the work's first
  DOI is neither "Submitted" nor "Registered"), and Fabrica.
- The neighbour check's records differ with the fix in and out only in
  the line numbers of two PHP warnings, "Undefined variable
  $resourceType", which `createResourceTypeNode()` logs for every
  supplementary galley today; they are not part of this report.
- Introduced: no later commit to the filter changes line 129.
  `26edf866ef` is first tagged in `3_5_0rc2` (2025-03-20) and is in
  every 3.5 release from `3_5_0-0` (`git tag --contains` lists the
  tags alphabetically, so `3_5_0-0` comes first there).
- 3.4 (code): `upstream/stable-3_4_0`
  `plugins/generic/datacite/filter/DataciteXmlFilter.php` line 121 reads
  `$galley->getFile()`, and lib/pkp's `Galley::getFile()` there returns
  null without a file id, so a remote galley's record builds
  (`DatacitePlugin::depositSubmissions()` lists every galley with a
  DOI). A galley with neither a file nor an address reads
  `$galleyFile->getData('genreId')` on null at line 532 in
  `createResourceTypeNode()` (line 530 is `case isset($galley):`, 531
  the address check), and `createDescriptionsNode()` has the same read
  at line 752. lib/pkp's `PKPDoiHandler::depositSubmissions()` marks the
  DOIs "Submitted" after it queues `DepositSubmission`, which has no
  `failed()` there either, so the deposit fails as silently as on
  `main`.
- 3.3 (code): `upstream/stable-3_3_0`
  `plugins/importexport/datacite/filter/DataciteXmlFilter.inc.php` reads
  `$galleyFile->getData('genreId')` at lines 112–115 with no guard,
  right after `$galley->getFile()` (line 104), so a remote galley and a
  galley without a file both fail there (`pkp/pkp-lib#9044` was not
  backported). `DataciteExportPlugin::executeExportAction()` builds the
  XML in the request for both "Export" and "Register", and
  `ArticleGalleyDAO::getExportable()` joins the file table with a
  `LEFT JOIN`, so a galley without a file is offered in the "Galleys"
  tab.
- Read in the code on `main`, not walked: galleys listed after the
  remote one; an export over several works; "Deposit All" and
  "Automatic Deposit" (`Repository::depositAll()`,
  `DAO::getAllDepositableSubmissionIds()` and its three statuses,
  `DepositDois`, `DepositContext`); Crossref. The fix with line 129
  alone was not tried.
- Not seen: an install that reaches DataCite. The refusal of the
  made-up credentials in the preconditions is read from
  `DataciteExportPlugin::depositXML()`, which stores DataCite's answer
  and its HTTP status as the DOI's error.
- `ArticleHandler::downloadSuppFile()`: on the 3.5 install, while
  submission 17 had the "Nofile lv9c" galley, the address
  `…/index.php/publicknowledge/en/article/downloadSuppFile/17` (no
  supplementary-file id) answered 500 with the same `TypeError` in the
  server log, and with an id that matches no file it answered 404. The
  line is the same on `main` (505), not opened there. It is a separate
  fault with no report.
- Upstream search 2026-12-09 (pkp/pkp-lib, pkp/ojs, pkp/ui-library, by
  the symptom's words, the class and method, and the error text): only
  `pkp/pkp-lib#13660` (kaitlinnewson, 2026-10-30, open, no comments,
  nothing links to it). `pkp/pkp-lib#13680` (closed) is the same
  filter's "Subject" fault, and `pkp/pkp-lib#13519` (closed) its
  issue-record fault.
