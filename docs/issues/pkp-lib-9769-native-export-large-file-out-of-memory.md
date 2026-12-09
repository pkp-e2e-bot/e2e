# Native XML export of an issue, book or preprint holding a large file fails with an empty results tab

- **Severity** medium
- **Effort** medium
- **Kind** defect
- **Crash** server
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: OJS, OMP, OPS (code)
  - 3.3: OJS, OMP, OPS (code)
- **Introduced** not traced; present since at least [17ffd3bfe6](https://github.com/pkp/pkp-lib/commit/17ffd3bfe6e1774587112bf6a9d8c81849e01900) (2013-10-31)
- **Upstream** pkp/pkp-lib#9769 (open), this report's origin; pull requests pkp/ojs#4799 and pkp/pkp-lib#11315 (open, for 3.3: an option to leave files out of the export, not a change to its memory use); pkp/pkp-lib#5372 (closed, covering the command line's choice not to embed submission files)
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#9769`
- **Checked** 2026-12-09, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

The server fails when a journal, press or server manager exports an
issue, book or preprint with the Native XML Plugin and the item's files
are large: it runs out of memory and answers the export with an error.
The manager expects "The export completed successfully" and a
"Download Exported File" button. Instead the results tab opens empty,
with no message and no button.

The export fails when one file of the item is larger than about two
fifths of the server's PHP memory limit, or when all its files together
pass about two thirds of it. With PHP's default limit of 128 MB, an
issue with one 60 MB file fails, and so does an issue with three files
of 32 MB each; a single 50 MB file still exports.

The export page offers no way to leave the files out, so the item
cannot be exported from the browser until the limit is raised.

## Impact

- **Lost:** the Native XML file of the item. The content itself is
  intact, and nothing tells the manager why the tab is empty.
- **Who:** managers exporting issues, books or preprints whose files
  add up to more than about two thirds of the server's memory
  limit, or that hold one file of more than about two fifths of it:
  a whole-issue PDF, large galleys, book files or media. Every file of
  the item counts, every revision of it, in every workflow stage but
  review and discussions.
- **Way round:** a server administrator can raise `memory_limit`. The
  command-line export's `--no-embed` leaves submission files out, but
  still embeds issue galleys and cover images.

Medium: a secondary task fails with no way round on screen, for the
items above that size rather than for everyone, which the scale's high
asks of a secondary task. It would be high if most journals' issues
passed two thirds of their servers' limit; the five journals
failing in pkp/pkp-lib#9769 show that some do, and how many is not
known.

## Steps to reproduce

Preconditions:

- PKP's default test dataset for `main`, context `publicknowledge`.
- PHP's `memory_limit` at 128M (the value `php.ini-production` and
  `php.ini-development` ship), and `upload_max_filesize` and
  `post_max_size` raised to 100M so that the large file can be uploaded.
- A PDF of 60 MiB (62,914,560 bytes), `big-60mb.pdf`. Any small PDF
  padded at its end with spaces will do:

  ```bash
  { cat small.pdf; printf '\n%%'; head -c $((62914560 - $(stat -c %s small.pdf) - 2)) /dev/zero | tr '\0' ' '; } > big-60mb.pdf
  ```

OJS, exporting an issue:

1. Sign in as `rvaca` (Journal manager).
2. Issues › "Back Issues", the row "Vol. 1 No. 2 (2014)" › "Edit" ›
   "Issue Galleys".
3. "Create Issue Galley": "Upload File" `big-60mb.pdf`, "Galley Label"
   PDF, "Save".
4. Tools › Import/Export › "Native XML Plugin" › "Export Issues".
5. Tick "Vol. 1 No. 2 (2014)" and press "Export Issues".

OMP, exporting a book:

1. Sign in as `rvaca` (Press manager).
2. Open submission 4, "How Canadians Communicate: Contexts of Canadian
   Popular Culture" › Production › "Production Ready Files" › "Upload".
3. "Upload a Production Ready File": "Appendix", the file
   `big-60mb.pdf`, "Continue", "Continue", "Complete".
4. Tools › Import/Export › "Native XML Plugin" › "Export".
5. Tick submission 4 and press "Export Submissions".

OPS, exporting a preprint:

1. Sign in as `rvaca` (Server manager).
2. Open submission 1, "The influence of lactation on the quantity and
   quality of cashmere production". In the side menu, under "Preprint",
   open the preprint's one version ("Unassigned version"), then
   "Galleys", and press "Add galley".
3. "Galley Label" PDF, "Save"; then "Upload a File Ready for
   Publication": "Preprint Text", the file `big-60mb.pdf`, "Continue",
   "Continue", "Complete".
4. Tools › Import/Export › "Native XML Plugin" › "Export Preprints".
5. Tick submission 1 and press "Export Preprints".

**Expected:** a results tab reading "The export completed successfully.
Download the exported file from the button below.", with "Download
Exported File"; the downloaded XML holds the 60 MiB file.

**Observed:** a results tab, "Export Issues Results" ("Export
Submissions Results" on OMP and OPS), opens empty: no text, no button.
The export request answers 500 with an empty body, and the server log
reads (PHP 8.3; OMP and OPS name
`lib/pkp/plugins/importexport/native/filter/SubmissionFileNativeXmlFilter.php`
on line 175):

```
PHP Fatal error:  Allowed memory size of 134217728 bytes exhausted (tried to allocate 83890176 bytes) in plugins/importexport/native/filter/IssueGalleyNativeXmlFilter.php on line 125
```

Control: the same export before step 3 completes. With a 50 MiB issue
galley instead, the OJS export completes and gives a 70 MB XML file.

Several files (OJS): steps 1 to 5 with three galleys of 32 MiB each
("PDF 1", "PDF 2", "PDF 3") instead of the one, each small enough on
its own, end the same way; the log line names
`lib/pkp/classes/plugins/ImportExportPlugin.php` on line 329 and
"tried to allocate 134369280 bytes".

## Cause

Every Native XML export builds the whole document in a `DOMDocument`
and embeds each file as base64 text, read and encoded in a single
call: `base64_encode(file_get_contents($path))`. PHP holds the file and
its base64 copy (4/3 of the file) at once, about 2.3 times the file,
on top of what the request already uses. Four places do this:

- `SubmissionFileNativeXmlFilter::createSubmissionFileNode()` (pkp-lib,
  line 175): every revision of every submission file the item holds,
  but those of review and discussions; OJS, OMP and OPS, seen on
  screen.
- `PKPNativeFilterHelper::createPublicationCoversNode()` (pkp-lib,
  line 55): the publication's cover images; all three apps, in the
  code.
- `IssueGalleyNativeXmlFilter::addFile()` (OJS, line 125): issue
  galleys, seen on screen.
- `NativeFilterHelper::createIssueCoversNode()` (OJS, line 90): issue
  cover images, in the code.

Then `ImportExportPlugin::getExportTemplateResult()` (line 329) turns
the finished document into one PHP string with `saveXml()` before
writing it to the export file. That string holds 4/3 of all the
embedded files together, plus the rest of the XML, so the files' total
has its own limit at about two thirds of `memory_limit`; the
three-galley walk failed on that line. The command-line tool does the
same in `PKPNativeImportExportCLIToolKit::getCLIExportResult()`. The
document itself is held by libxml, outside PHP's `memory_limit`.

Both limits are a fixed share of `memory_limit`, so a server with a
larger limit fails at proportionally larger files. This follows from
the arithmetic; only 128M was walked.

The web export passes no options to the filters, so the
`no-embed` option, which only the command line sets and only
`SubmissionFileNativeXmlFilter` reads, never applies there.

Reach:

- `exportIssues()` and `exportSubmissions()`, which other plugins can
  call, return the export as a string through `exportResultXML()`
  (`saveXml()`), with the same limits (code).
- Native XML import reads the whole file into a string and a
  `DOMDocument` (`NativeImportFilter`), so a large export is costly to
  import as well (code; not walked).
- 3.5 (walked), 3.4 and 3.3 (code) embed and write the export in the
  same places.

## Proposed fix

The open pull requests pkp/ojs#4799 and pkp/pkp-lib#11315 were not
tried: they change stable-3_3_0's files (`*.inc.php`), which `main` no
longer has, and they add an option not to embed files while leaving
the default export, which embeds them, as it is, so the Steps would
still end in the same failure with them.

Recommended: keep the PHP memory an export needs independent of the
files' size, without changing the file it writes.

1. A helper on the base export filter, `NativeExportFilter`, that reads
   a file 3 MiB at a time and appends each chunk's base64 to the
   `<embed>` element as a text node. 3 MiB is a multiple of 3 bytes,
   so the chunks join into the same text `base64_encode()` gives for
   the whole file:

   ```php
   public function createEmbedNode(\DOMDocument $doc, string $filePath): \DOMElement
   {
       $embedNode = $doc->createElementNS($this->getDeployment()->getNamespace(), 'embed');
       $embedNode->setAttribute('encoding', 'base64');
       $handle = fopen($filePath, 'rb');
       while (($chunk = fread($handle, 3 * 1024 * 1024)) !== false && $chunk !== '') {
           $embedNode->appendChild($doc->createTextNode(base64_encode($chunk)));
       }
       fclose($handle);
       return $embedNode;
   }
   ```

2. The four embedding places call it: `$this->createEmbedNode()` in the
   two filters, `$filter->createEmbedNode()` in the two helpers, which
   already receive the export filter.
3. `getExportTemplateResult()` writes the document with
   `$result->save($exportPath)`, which libxml writes straight to the
   file, instead of building the string with `saveXml()` and handing it
   to `writeExportedFile()`. It keeps what `writeExportedFile()` and
   `FileManager::writeFile()` did around the write: the path from
   `getExportFileName()`, the directory created with `mkdirtree()` when
   missing, and the mode set with `setMode(FileManager::FILE_MODE_MASK)`.
   `writeExportedFile()` then has no caller in the three apps; it stays,
   as a public method a plugin may call. `getCLIExportResult()` likewise
   calls `save($xmlFile)`.

Step 3 also changes how OMP's ONIX 3.0 export (`Onix30ExportPlugin`,
the other caller of `getExportTemplateResult()`) writes its file.

The whole change, for OJS (pkp-lib and OJS's two filters):
[fix-ojs.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/native-export-large-file-out-of-memory/fix-ojs.diff);
for OMP and OPS (pkp-lib only):
[fix-omp.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/native-export-large-file-out-of-memory/fix-omp.diff).
Tried on `main`: with it, the Steps end in "The export completed
successfully" on OJS, OMP and OPS, and the downloaded file holds the
60 MiB file byte for byte; the three-galley export completes too. The export of the dataset's own
item (OJS issue 1, OMP submission 4, OPS submission 1) and OMP's
ONIX 3.0 export of submission 5 are byte-identical with the fix in and
out.

**Alternatives:**

- An option on the export page not to embed files (the open pull
  requests' approach): useful, but it leaves the default export failing.
- Stream the whole export with `XMLWriter`: bounds libxml's memory too,
  but rewrites every export filter, which build and validate DOM nodes.
- Raise `memory_limit` in the export handler: overrides the limit the
  administrator set and still fails at a larger size.

**What goes with it:**

- libxml still holds the document, so the process's memory still grows
  with the files' size; where the host limits the PHP process itself, a
  large enough issue can still fail. The string API
  `exportResultXML()` keeps `saveXml()`; moving its callers to a file
  is a separate change.
- No stored data changes.
- Backport: 3.3's four places and writer are in `.inc.php` files,
  without namespaces; 3.5 and 3.4 take the diff as it is written.
- Guard: a unit test that `createEmbedNode()` on a file of a few MiB
  gives the text `base64_encode(file_get_contents())` gives, and an e2e
  scenario that exports an item with a file larger than half the
  memory limit.

Medium: a new helper called from four places in two repos (pkp-lib and
OJS), two writers changed, and a unit test.

## Evidence

- Kept script:
  [shared/playwright/checks/issues/native-export-large-file-out-of-memory/walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/native-export-large-file-out-of-memory/walk.js)
  (helpers in `lib.js` beside it; its header gives the commands, the
  PHP settings and the modes: `MODE=total` the three-galley walk,
  `MODE=nb` the exports compared with the fix in and out).
- Walked on PKP's default test dataset (pkp/datasets 4442b7e2,
  2026-12-08), PostgreSQL, PHP 8.3.36 with libxml 2.15.2, as `rvaca`,
  on OJS, OMP and OPS of `main` and `stable-3_5_0`: all six ended as
  Observed, and the control export completed on all six. The
  three-galley walk ran on OJS `main` only. Between one file of 50 and
  of 60 MiB, and below 96 MiB in total, the limits were not narrowed
  further.
- Fix trial on `main`, each app on its own: OJS, OMP, OPS, the Steps
  with the fix (export files of 84,034,867, 83,971,598 and 83,910,028
  bytes, the largest `<embed>` decoding to the uploaded file); the
  dataset items' exports with the fix in and out, the same SHA-256 each
  (58589239…, ee47e80e…, dcc86fcd…); OMP's ONIX 3.0 export of submission
  5, after the four "Publisher Identity" details on Settings › Press ›
  "Masthead" the tool asks for, 4,640 bytes with the same SHA-256
  (0862838e…) with the fix in and out; the three-galley walk with the fix
  in (OJS): export completed, a 134,367,611-byte file with 12 embeds.
  `try-fix status` clean on the three apps afterwards.
- Code reads: `main` OJS a57f39a5c9, OMP fd3bb1bfe, OPS 309f8eef78,
  pkp-lib ec9b4fe8c2, ui-library 33d2f897; `stable-3_5_0` OJS
  de74352074, OMP 9728fe15e, OPS d32fe2c0b1, pkp-lib ce61febf00,
  ui-library da8eeb50 (the same four embedding lines and writer);
  `stable-3_4_0` pkp-lib c0bff44f51 and OJS 792fe5d38b, the
  `upstream/stable-3_4_0` tip (`SubmissionFileNativeXmlFilter` line
  175, `IssueGalleyNativeXmlFilter` line 125, `NativeFilterHelper`
  line 90, `getExportTemplateResult()` with `saveXml()`);
  `stable-3_3_0` pkp-lib 1b0700cb7f and OJS 8c435cf489, the
  `upstream/stable-3_3_0` tip (`SubmissionFileNativeXmlFilter.inc.php`
  line 189 embedding unless `no-embed`, which the web export never
  sets; `NativeImportExportPlugin::display()` building the string with
  `exportIssues()` / `exportSubmissions()` and `saveXml()`, then
  `writeFile()`; `IssueGalleyNativeXmlFilter.inc.php` line 127 and
  `NativeFilterHelper.inc.php` lines 84 and 119). The OJS tips are
  three commits past the 3.4 and 3.3 line checkouts (789ed3de72,
  83283c012a: a README removal, release notes, a version bump), which
  touch none of these files. OMP and OPS on 3.4 and 3.3 use the same
  pkp-lib filter for their files.
- Introduced: `git log -S'base64_encode(file_get_contents'` on pkp-lib's
  native filters ends at 17ffd3bfe6 (Alec Smecher, 2013-10-31, "*8445*
  Add actual base64 encoded data"), the first embedding of file
  contents; the writer and the other embedding places came separately,
  so no one change is named.
- PHP's memory, outside the app on PHP 8.3:
  `base64_encode(file_get_contents())` of a 50 MB file peaked at 117 MB
  of PHP memory and `saveXml()` held 67 MB, the `DOMDocument`'s own copy
  not counted; the chunked helper on a 60 MiB file peaked at 7.8 MB and
  wrote the same text.
- Upstream search (2026-12-09), pkp/pkp-lib, pkp/ojs, pkp/ui-library,
  by the symptom and by the class names: only the origin issue, its two
  pull requests and pkp/pkp-lib#5372 (closed 2020, which added the
  command line's `no-embed` and `use-file-urls`) concern this fault.
- Not driven: cover images (read in the code), the command-line tool,
  MySQL (the fault does not depend on the database), PHP-FPM behind a
  web server (the 502 answers in the origin issue come from such a
  setup; PHP's built-in server answers 500).
