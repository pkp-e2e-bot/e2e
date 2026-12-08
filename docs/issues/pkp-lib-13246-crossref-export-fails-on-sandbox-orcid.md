# One contributor's sandbox or malformed ORCID iD makes Crossref "Export DOIs" fail for every selected article

- **Severity** medium
- **Effort** medium
- **Kind** defect
- **Affects**
  - main: OJS, OPS
  - 3.5: OJS, OPS
  - ore: OJS (code; ORE's production branch)
  - 3.4: OJS, OPS (code)
  - 3.3: OJS, OPS (code)
- **Introduced** not traced; present since at least [40a3480fe4](https://github.com/pkp/ojs/commit/40a3480fe4edd1f71e6e87bbd5f796524b21c228) (2014-09-04)
- **Upstream** `pkp/pkp-lib#13246` (open), this report's origin; fix in PR `pkp/crossref-ojs#105` (open), not yet in main, covering OJS only
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13246`
- **Checked** 2026-12-08, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

An editor of a journal or preprint server that registers DOIs with
Crossref selects several articles on the DOIs page and chooses "Export
DOIs". When one contributor of one of them holds an ORCID iD other
than an `https://orcid.org/…` address, no file comes for any of the
selected articles. On `main` an error window says "An XML validation
error occurred and the XML could not be exported." and quotes the iD;
on 3.5 nothing appears at all.

Neither version names the article or the contributor, so the editor
finds the culprit by trying smaller selections. Sending the DOIs to
Crossref ("Deposit DOIs", automatic deposit) fails for that article
alone: on `main` its DOI shows "Error" on every attempt, and on 3.5
Crossref refuses it.

Such iDs come from an ORCID integration set to ORCID's sandbox, which
stores `https://sandbox.orcid.org/…`, and from imported or older
records holding a bare iD or a mistyped address.

## Impact

- **Lost:** the export file for the whole selection, and that
  article's DOI registration until the iD is removed; the editor's time
  finding which article and contributor hold it. Nothing stored
  changes.
- **Who:** editors and managers of journals and preprint servers that
  use Crossref, once a contributor's stored iD is a sandbox or malformed
  one; every export and deposit that includes that article.
- **Way round:** once the article is found by trial, export the others
  without it, or open its Publication › "Contributors", "Edit" the
  contributor and "Delete" the iD. The iD cannot be corrected there,
  only deleted, which removes it from the published version until the
  contributor verifies again through ORCID.

Medium: an export and one article's deposit fail, shown as an error on
`main`, with a way round, and only in a state a production journal
rarely has. The deposit failing does not raise it: it hits the
affected article alone and says so on the DOIs page. It would be high
if many installs held malformed iDs; how many do is not known.

## Steps to reproduce

Preconditions:

- PKP's default test dataset, OJS `main` (OPS `main` for the second
  group).
- The server can reach crossref.org: the Crossref plugin checks every
  export against Crossref's schema, which it downloads from there. On an
  install whose `[proxy]` settings in `config.inc.php` block that, the
  control below is refused too, so empty them or allow crossref.org.
- Vajiheh Karbasizaed, the contributor of submission 17 "Antimicrobial,
  heavy metal resistance and plasmid profile of coliforms isolated from
  nosocomial infections in a hospital in Isfahan, Iran" (published; on
  OPS preprint 17, the same title, posted), holds an ORCID iD verified
  through ORCID's sandbox. Only ORCID's own sign-in creates that state
  (the contributor follows the journal's "verify your ORCID iD" link and
  authorizes it at sandbox.orcid.org), so it is written here with SQL,
  exactly as the app stores it after that sign-in. The ORCID settings
  play no part in the export, so they need not be changed. The
  statement runs on PostgreSQL, MySQL and MariaDB:

  ```sql
  INSERT INTO author_settings (author_id, locale, setting_name, setting_value)
  SELECT a.author_id, '', v.setting_name, v.setting_value
  FROM authors a
  JOIN submissions s ON s.current_publication_id = a.publication_id
  CROSS JOIN (
    SELECT 'orcid' AS setting_name, 'https://sandbox.orcid.org/0000-0002-1825-0097' AS setting_value
    UNION ALL SELECT 'orcidIsVerified', '1'
    UNION ALL SELECT 'orcidAccessToken', '00000000-1111-2222-3333-444444444444'
    UNION ALL SELECT 'orcidAccessScope', '/activities/update'
    UNION ALL SELECT 'orcidRefreshToken', '55555555-6666-7777-8888-999999999999'
    UNION ALL SELECT 'orcidAccessExpiresOn', '2046-10-01 00:00:00'
  ) v
  WHERE s.submission_id = 17
    AND a.email = 'vkarbasizaed@mailinator.com';
  ```

OJS:

1. Run the SQL above.
2. Sign in as `dbarnes`.
3. Settings › Website › "Plugins": tick "Crossref Manager Plugin".
4. Settings › Distribution › "DOIs" › "Setup": "DOI Prefix" `10.1234`;
   "Save".
5. "Registration": "Crossref"; "Depositor name"
   `Public Knowledge Project`, "Depositor email"
   `dbarnes@mailinator.com`; "Save".
6. Open DOIs › "Articles", tick submissions 1 ("The Signalling Theory
   Dividends: A Review Of The Literature And Empirical Evidence") and
   17, and choose Bulk Actions › "Assign DOIs", then "Assign DOIs".
   Submission 1's DOI goes to its published version 1.0, which the
   export carries; its unpublished 1.1 gets none.
7. Tick both again and choose Bulk Actions › "Export DOIs", then
   "Export DOIs".

OPS:

1. Steps 1–5 as above.
2. Steps 6–7 on DOIs › "Preprints", with preprints 2 ("The Facets Of
   Job Satisfaction: A Nine-Nation Comparative Study Of Construct
   Equivalence") and 17.

**Expected**: a file downloads
(`crossrefplugin-<date>-<time>-articles-1.xml`, `…-preprints-1.xml` on
OPS) holding both works, with Vajiheh Karbasizaed's `<person_name>`
written without the sandbox iD, which Crossref's records cannot take.

**Observed**: a window "Error" opens, in OJS and OPS alike:

```
An XML validation error occurred and the XML could not be exported.
Element '{http://www.crossref.org/schema/5.4.0}ORCID': [facet 'pattern'] The value 'https://sandbox.orcid.org/0000-0002-1825-0097' is not accepted by the pattern 'https?://orcid.org/[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{3}[X0-9]{1}'.
```

No file downloads for either work. The export request
`/index.php/publicknowledge/api/v1/dois/submissions/export` answers
400, and the server log reads:

```
Exception: XML validation failed with: … LibXMLError Object …
Exception: Filter output validation failed, expected "schema(https://www.crossref.org/schemas/crossref5.4.0.xsd)", but found "object" in …/lib/pkp/classes/filter/Filter.php:471
```

[3.5: no window and no notice appear; the request answers 400 with the
message's first line only.]

Control: the same export with only submission 1 (OPS: preprint 2)
ticked downloads its file.

## Cause

crossref-ojs `ArticleCrossrefXmlFilter::createContributorsNode()`
(`filter/ArticleCrossrefXmlFilter.php`, lines 426–431 on `main`) writes
the contributor's stored `orcid` into Crossref's `<ORCID>` element as
it is stored:

```php
if ($author->getData('orcid')) {
    $orcidNode = $doc->createElementNS($deployment->getNamespace(), 'ORCID', $author->getData('orcid'));
```

Crossref's `orcid_t` type takes only
`https?://orcid.org/NNNN-NNNN-NNNN-NNNX`. The field holds more than
that: lib/pkp's `orcid` validation rule (`ValidationServiceProvider`,
line 169) accepts `https://sandbox.orcid.org/…`, and
`VerifyIdentityWithOrcid::setIdentityData()` stores
`OrcidManager::getOrcidUrl() . <iD>`, the sandbox address whenever
"ORCID API" is a sandbox one.

How one value stops the whole file: "Export DOIs" builds one document
for every selected work (`CrossrefPlugin::exportSubmissions()`,
`CrossrefExportPlugin::exportAsDownload()`). The app's
`PubObjectsExportPlugin::exportXML()` runs the filter with
`execute($objects, true)`; with errors returned, `Filter::execute()`
keeps the output and only logs "Filter output validation failed"
(`Filter.php` line 471). `exportXML()` then collects the libxml errors
of the schema check (the filter group's output type is
`xml::schema(https://www.crossref.org/schemas/crossref5.4.0.xsd)`) and
hands them back as `xmlErrors`, and `PKPDoiController::exportSubmissions()`
answers 400 on any of them.

Reach:

- crossref-ops `PreprintCrossrefXmlFilter::createContributorsNode()`,
  lines 298–303, the same write (walked, OPS).
- crossref-ojs `PeerReviewCrossrefXmlFilter`, lines 185–190, the
  reviewer's iD in a peer review deposit. With "Peer Review" DOIs on,
  "Export DOIs" exports the reviews in a second document and answers
  400 the same way (code).
- Deposits (code). On `main`, `CrossrefExportPlugin::exportAndDeposit()`
  builds and checks one document per work. A work that fails the check
  gets the DOI status "Error" with the libxml message and is not sent
  (crossref-ojs a49e612, `pkp/pkp-lib#13507`); the others go through.
  On 3.5 the same method sends every document unchecked, and Crossref
  refuses the affected one.
- Where such values come from. Today's contributor form takes no typed
  iD (it offers only ORCID's verification and "Delete"), and the REST
  API takes only `https://orcid.org/…` or `https://sandbox.orcid.org/…`.
  The Native XML import's `NativeXmlPKPAuthorFilter` (line 189) stores
  `<orcid>` as given, a bare iD included (code; `pkp/pkp-lib#13454`,
  open). Values from older versions were not checked.
- Other exports (code, left out of this fix): DOAJ's XML export
  validates `orcid_id` against `https://orcid\.org/…`
  (`doajArticles.xsd`) and refuses a sandbox iD the same way when its
  validation is on; DataCite writes the iD with
  `schemeURI="https://orcid.org/"` and no pattern, so a sandbox iD goes
  to DataCite; PubMed keeps only the iD's last path segment.

## Proposed fix

Merge the open PR `pkp/crossref-ojs#105` for OJS and make the same
change in crossref-ops for OPS, which has no PR yet. Both were tried on
`main`: with them in, the Steps show the Expected on OJS and OPS, and
the file passes the plugin's schema check. With a production iD
(`https://orcid.org/0000-0002-1825-0097`) stored by the same SQL
instead, the file carries
`<ORCID authenticated="true">https://orcid.org/0000-0002-1825-0097</ORCID>`
with the change in and out.

The PR adds `createOrcidNode()` to the `CrossrefFilterBuilder` trait,
which builds the element only for a value `orcid_t` accepts, and calls
it from both crossref-ojs filters:

```diff
-            if ($author->getData('orcid')) {
-                $orcidNode = $doc->createElementNS($deployment->getNamespace(), 'ORCID', $author->getData('orcid'));
-                $orcidAuthenticated = $author->getData('orcidIsVerified') ? 'true' : 'false';
-                $orcidNode->setAttribute('authenticated', $orcidAuthenticated);
+            $orcidNode = $this->createOrcidNode($doc, $author->getData('orcid'), (bool) $author->getData('orcidIsVerified'));
+            if ($orcidNode) {
                 $personNameNode->appendChild($orcidNode);
             }
```

```php
public function createOrcidNode(DOMDocument $doc, ?string $orcid, bool $authenticated): ?DOMElement
{
    $orcid = trim((string) $orcid);
    if (!preg_match('#^https?://orcid\.org/\d{4}-\d{4}-\d{4}-\d{3}[\dX]$#', $orcid)) {
        return null;
    }
    …
}
```

crossref-ops has no such trait, so there the method sits in
`PreprintCrossrefXmlFilter` itself. The tried change is
[fix-ojs.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/crossref-export-fails-on-sandbox-orcid/fix-ojs.diff)
(the PR as fetched on 2026-12-08) and
[fix-ops.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/crossref-export-fails-on-sandbox-orcid/fix-ops.diff).
The check belongs in the Crossref plugins, which own the schema; the
core field rightly keeps a sandbox iD for an install testing against
the sandbox. It follows the trait's own `appendFaceMarkup()`, which
already shapes titles to what Crossref takes.

Branches:

- `main`: crossref-ojs and crossref-ops `main`, with the submodule
  updates in ojs and ops.
- `stable-3_5_0`: crossref-ojs there has no trait and no peer review
  filter, so the method goes in `ArticleCrossrefXmlFilter` as in
  crossref-ops; crossref-ops `stable-3_5_0` takes `fix-ops.diff`'s
  change.
- `ore`: `fix-ojs.diff` applies as it stands.
- 3.4 and 3.3 hold the same write in older files; a backport there
  would be written per file and is not expected past the 3.5 LTS.

**Alternatives**:

- Check each work on its own in "Export DOIs" and leave out the failing
  one with a message naming it: a change to every agency's export in
  pkp-lib, and the work's whole record is still lost from the file.
- Refuse sandbox iDs in lib/pkp's `orcid` rule: breaks installs testing
  ORCID against the sandbox, and leaves malformed values already
  stored.
- Repair stored values (a bare iD into `https://orcid.org/<iD>`): can
  go with the fix for the values it can mend, but cannot mend a sandbox
  iD and needs a decision on what counts as mendable.

**What goes with it**:

- A product decision: the fix drops a stored, verified iD from the
  deposit without telling anyone. Telling the editor which
  contributor's iD was left out has no channel in the Crossref export
  today (`CrossrefExportDeployment` has no `addWarning()`), so where it
  shows must be decided.
- A unit test of `createOrcidNode()` in each plugin with a production,
  a sandbox, a bare and a mistyped iD, and an empty address.

Medium: a few lines in each of two plugin repositories (crossref-ojs
and crossref-ops), each with a unit test.

## Evidence

- Kept script:
  [shared/playwright/checks/issues/crossref-export-fails-on-sandbox-orcid/walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/crossref-export-fails-on-sandbox-orcid/walk.js)
  with its `lib.js`; its header gives the commands (main, 3.5, the
  `neighbour` mode with a production iD). It runs on an install loaded
  from PKP's default dataset (pkp/datasets
  [e4e9f49d](https://github.com/pkp/datasets/commit/e4e9f49d5c45389c7beeb7a72551a99ef4ce76d2),
  2026-12-07), PHP 8.3, PostgreSQL, with the install's `[proxy]` keys
  emptied. The walk also turned ORCID on ("Member Sandbox", placeholder
  client), which the Steps leave out because the Crossref filters read
  no ORCID setting, and ran the SQL after the Crossref setup. The SQL copies
  `VerifyIdentityWithOrcid::setIdentityData()` and `saveIdentityData()`.
- main (ojs baf7bfcec1, crossref-ojs f5bf67b; ops 8302ec2302,
  crossref-ops 1b8340e; lib/pkp 33a47e07db): steps walked on OJS and
  OPS. The contributor's "Edit" on the published version was seen, not
  taken; the ORCID field's "Delete" and its lack of a text box are read
  in ui-library `FieldOrcid.vue`.
- 3.5 (ojs 2a8ff45160, crossref-ojs ca66178; ops 92278a87ad,
  crossref-ops e45d4a5; lib/pkp c9944f479a): steps walked on OJS and
  OPS. The page shows nothing because 3.5 lacks `pkp/pkp-lib#13507`,
  which brought the window and the libxml lines to `main`.
  `filter/ArticleCrossrefXmlFilter.php` line 190 and OPS
  `filter/PreprintCrossrefXmlFilter.php` line 224 hold the same write.
- ore (code; ojs 785159b026 with crossref-ojs 4557b97):
  `ArticleCrossrefXmlFilter.php` line 426 and
  `PeerReviewCrossrefXmlFilter.php` line 186 hold the same write;
  `fix-ojs.diff` applies there (`patch --dry-run`).
- 3.4 (code; ojs `upstream/stable-3_4_0` 792fe5d38b with crossref-ojs
  599be04, ops `upstream/stable-3_4_0` 145015da42 with crossref-ops
  97e2fab972, lib/pkp `origin/stable-3_4_0` c0bff44f51): OJS
  `filter/ArticleCrossrefXmlFilter.php` lines 162 and 188 and OPS
  `filter/PreprintCrossrefXmlFilter.php` lines 194 and 220 write the
  iD unchecked, against `crossref5.3.1.xsd`.
- 3.3 (code; ojs `upstream/stable-3_3_0` 51f4b53f37, ops
  `upstream/stable-3_3_0` d9d32f946c, lib/pkp `origin/stable-3_3_0`
  1b0700cb7f): OJS
  `plugins/importexport/crossref/filter/ArticleCrossrefXmlFilter.inc.php`
  line 146 (`crossref4.3.6.xsd`) and OPS
  `plugins/importexport/crossref/filter/PreprintCrossrefXmlFilter.inc.php`
  line 195 (`crossref4.4.0.xsd`) write it unchecked. 3.3's author form
  checked a typed iD against `https://orcid.org/…`
  (`ValidatorFactory.inc.php` line 100), so where older malformed values
  come from is not known.
- Introduced: `git log -S "'ORCID'"` in ojs's
  `plugins/importexport/crossref` goes back to 40a3480fe4 (OJS 2.x,
  "*8648* CrossRef automatic deposit and XML updates", jmacgreg,
  2014-09-04), which wrote the stored iD as is; later rewrites carried
  the line over without a check. In OPS it arrives with 383acb2e76
  ("Crossref plugin for OPS", ajnyga, 2020-02-06).
- Fix trial on `main`: `node bin/try-fix.js apply …/fix-ojs.diff ojs`
  and `… apply …/fix-ops.diff ops`, the steps walked with
  `PROBE_RUN=fix` and the `neighbour` mode with `PROBE_RUN=nb-in`, then
  reverted and the `neighbour` mode walked with `PROBE_RUN=nb-out`.
- Upstream searched 2026-12-08 on pkp/pkp-lib, pkp/ojs, pkp/ops,
  pkp/ui-library, pkp/crossref-ojs and pkp/crossref-ops: no other issue
  about this fault.
- Not driven: deposits, which would send to Crossref from the test
  install.
- Unverified: how many installs hold malformed iDs (the origin issue
  reports twelve malformed stored iDs across five installs its author
  hosts, none from a sandbox); how Crossref answers the deposit 3.5
  sends.
