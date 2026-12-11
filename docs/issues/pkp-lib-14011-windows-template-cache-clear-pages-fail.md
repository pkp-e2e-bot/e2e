# On Windows servers, pages requested together after a template cache clear answer a blank server error

- **Severity** medium
- **Effort** medium
- **Kind** defect
- **Crash** server
- **Affects**
  - main: OJS, OMP, OPS (code)
  - 3.5: OJS, OMP, OPS (code)
  - 3.4: OJS, OMP, OPS (code)
  - 3.3: OJS, OMP, OPS (code)
- **Walked** no: the fault is in code that runs only when PHP runs on Windows, and every test install runs Linux
- **Introduced** not traced (the code is the Smarty template library's, which pkp-lib installs through Composer); present since at least [db24acaff6](https://github.com/pkp/pkp-lib/commit/db24acaff6e294cd53a1f7b22e0a8ce1cb0ab945) (2018-01-04), which moved pkp-lib to Smarty 3.1
- **Upstream** pkp/pkp-lib#14011 (open), this report's origin; no pull request names it
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#14011`
- **Checked** 2026-12-11, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

This fault was read in the code and not seen on screen here. The
reporter of `pkp/pkp-lib#14011` saw it on a real install (Windows 11,
Apache 2.4.58, PHP 8.2.12). On any server where PHP runs on Windows
(IIS, XAMPP or another Apache setup), the first requests after the
compiled templates are cleared can answer a server error with an empty
page when they arrive together. The templates are cleared by
Administration › "Delete Template Cache" and by every save of the
theme form.

In the reporter's trials, 8 or 9 of 10 simultaneous requests for an
article page failed after each clear. In the back end, a single visit
to Settings › Website is enough: the page loads its lists all at
once, and some of them stay on "Loading". Each failed request leaves
"Smarty: unable to write file" or "Invalid compiled template" in the
server's error log.

The failures last only until each template has been compiled once,
which is the first second or so after a clear. How many requests a
busy site loses in that time is not known. The fix is a small change
to the bundled Smarty library, carried in pkp-lib as a Composer patch
and offered to Smarty. Servers on Linux are not affected.

## Impact

- **Lost**: nothing is stored wrong. Readers get a blank page and
  managers get lists that never load, with no message on screen.
- **Who**: readers and staff of journals, presses and servers hosted on
  Windows, right after a template cache clear, a theme or theme-option
  save, or an upgrade.
- **Way round**: reloading the page.

Medium: the reporter's install shows it, but only in the first moments
after a clear, and a reload gets past it.

## Steps to reproduce

Preconditions:
- OJS `main` installed on Windows with at least one published article
  (the default test dataset's article 1, "The Signalling Theory
  Dividends", is one). Apache with PHP as an Apache module (XAMPP, for
  example) is the setup the reporter used.
- curl 7.66 or later. Windows 10 and 11 include one as `curl.exe`.

Reader pages:

1. Sign in as an administrator and open Administration.
2. Press "Delete Template Cache" and confirm "Are you sure you want to
   clear the cache of compiled templates?".
3. In cmd or PowerShell, send ten requests at once for the article's
   landing page. Each answer is written to a file and its status is
   printed. The address assumes OJS under `http://localhost/ojs`
   and article 1:

   ```
   curl.exe -s -Z --parallel-max 10 -w "%{http_code}\n" -o "page#1.html" "http://localhost/ojs/index.php/publicknowledge/en/article/view/1?n=[1-10]"
   ```

   The reporter saw failures on every try. Repeat steps 2 and 3 up to
   five times before calling it not reproduced.

Settings › Website:

4. Repeat steps 1 and 2, then go to Settings › Website. All its lists
   load when the page opens: "Setup" › "Languages" (two lists), "Setup"
   › "Navigation" (two lists), and "Plugins" › "Installed Plugins" and
   "Plugin Gallery". The gallery tab is shown only when the plugin
   gallery is allowed, so the page can have five lists.

**Expected**: every one of the ten requests answers `200` with the
article page, and every list on Settings › Website loads.

**Observed** (the reporter's, on Windows 11, Apache 2.4.58 with
`mpm_winnt`, PHP 8.2.12): 8 or 9 of the ten requests answer `500` with
an empty body. On Settings › Website, a list whose request failed stays
on the "Loading" spinner, with no message. The error log has a line
like this one for each failed request:

```
PHP Fatal error:  Uncaught  --> Smarty: unable to write file C:\xampp\htdocs\ojs\cache\t_compile\4496456c311c1350a642547151d9da3bca478978_0.file.grid.tpl.php <--
  thrown in C:\xampp\htdocs\ojs\lib\pkp\lib\vendor\smarty\smarty\libs\sysplugins\smarty_internal_runtime_writefile.php on line 84
```

The code can also end the request a second way, which the reporter
did not quote. In that case the log has a PHP warning,
`include(<compiled file>): Failed to open stream`, from
`smarty_template_compiled.php`, followed by
`PHP Fatal error:  Uncaught  --> Smarty: Invalid compiled template for '<template>' <--`.

Control: the same ten requests sent one after another all answer `200`,
and so does step 3 run again once the pages have loaded once.

## Cause

Smarty compiles a template into a PHP file under `cache/t_compile` the
first time a request needs it, and then `include`s that file. When the
file is missing, every request that needs the template compiles it, so
after a cache clear concurrent requests compile the same template at
the same time. They all write it through
`Smarty_Internal_Runtime_WriteFile::writeFile()`
(`lib/pkp/lib/vendor/smarty/smarty/libs/sysplugins/smarty_internal_runtime_writefile.php`,
Smarty 4.5.5): the code is written to a temporary file, which is then
renamed over the compiled file.

On Windows (`Smarty::$_IS_WINDOWS`, set from `PHP_OS` in
`Smarty.class.php`, so for every web server; lines 63–69) the method
first `unlink()`s the existing compiled file and only then renames the
temporary file into its place. Between the two calls the compiled file
is gone. A request that has just written it and goes on to `include`
it (`Smarty_Template_Compiled::loadCompiledTemplate()`, a plain
`include` that logs its warning) can find it deleted by another
request. The include then fails, the template's function is never
defined, and `getRenderedTemplateCode()` throws "Invalid compiled
template". A request whose own rename is refused throws "unable to
write file" (line 84). Windows refuses the rename while the name is
still held by a deleted file that another request has open. Either
exception ends the request in a 500.

The branch rests on its comment, "Windows' rename() fails if the
destination exists". That is not true of PHP: on Windows, `rename()`
calls `MoveFileExW()` with `MOVEFILE_REPLACE_EXISTING`
(`win32/ioutil.c`, `php_win32_ioutil_rename_w()`, in PHP 8.2 and in
php-src `master`), so it replaces an existing file the way Linux's
does. On every other OS the method renames first and deletes only when
that rename fails, so the compiled file is replaced in one step and is
never missing.

Reach:
- Every compiled template of every page, front end and back end, in
  OJS, OMP and OPS: `PKPTemplateManager` compiles into
  `cache/t_compile` and turns no Smarty output caching on, so this
  method is the only writer of compiled templates.
- What empties `cache/t_compile`: `PKPTemplateManager::clearTemplateCache()`.
  It is called by Administration's "Delete Template Cache",
  by `clearThemeTemplateCache()` when a journal or the site changes its
  theme (the `Context::edit` and `Site::edit` hooks), and by every save
  of the theme form, even with the theme unchanged
  (`PKPContextController::editTheme()`, Settings › Website ›
  "Appearance" › "Theme"; `PKPSiteController::editTheme()`, the site's
  twin). Deleting the folder by hand empties it too.
- An upgrade empties nothing (`upgrade.xml` runs only `clearDataCache`,
  which flushes the Laravel cache store). After an upgrade, Smarty's
  default `compile_check` compiles again each template whose file is
  newer than its compiled copy. `compileTemplateSource()` first
  `touch`es the existing compiled file as a lock, so other requests go
  on including it, and the Windows branch then deletes that file under
  them. The result is the same "Invalid compiled template" failure, met
  by the requests that arrive while a template is being compiled again.
- Smarty 5 (`Smarty\Smarty::writeFile()`, `src/Smarty.php`) carries the
  same branch, so moving PKP to Smarty 5 would not remove it.
- pkp-lib's own code has no other delete-then-rename of this kind.

## Proposed fix

Send Windows through the same rename-first path as every other OS,
retrying a refused rename briefly and never deleting the compiled file
there. Carry the change in pkp-lib as a Composer patch on
`smarty/smarty` until a Smarty release has it. The patched method
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/windows-template-cache-race/fix.diff),
rooted at the app for trying it on an install):

```diff
+        $success = @rename($_tmp_file, $_filepath);
         if (Smarty::$_IS_WINDOWS) {
-            // remove original file
-            ...unlink, then rename
+            for ($i = 0; !$success && $i < 3; $i++) {
+                usleep(100000);
+                clearstatcache();
+                $success = @rename($_tmp_file, $_filepath);
+            }
+        } elseif (!$success) {
+            // remove original file
+            ...the existing unlink-then-rename fallback, unchanged
         }
```

On Linux the code runs exactly as before. On Windows the compiled file
is never deleted before it is replaced, so no request finds it
missing, which removes the "Invalid compiled template" failure after
a clear and after an upgrade. A rename that is still refused after
three tries throws "unable to write file" as today, rather than
falling back to deleting a file other requests may be reading. The
retry follows the `mkdir()` loop at the top of the same method, which
Smarty added for the same kind of concurrent-request failure.

Not tried: no test install runs Windows. The diff applies to `main`
and 3.5 of all three apps and passes `php -l`. Unverified: Windows may
also refuse to replace a file that is only open in another request
(the classic rename semantics, without POSIX semantics), not only one
that was deleted while open. If it does, the retry is what carries
the fix, and whether three tries of 100 ms are enough on a busy host
needs step 3 on Windows.

**Alternatives**:
- Override the writer from `PKPTemplateManager` (a subclass of
  `Smarty_Internal_Runtime_WriteFile` set on `$this->ext->_writeFile`)
  instead of patching the library: no patch to carry, but it leans on
  Smarty 4's internal extension handler, which Smarty 5 drops.
- Keep the compiled file another request has just written when the
  rename fails: simpler, but when a template is compiled again after
  its source changed, the file there can be the old one, already
  touched as fresh, and it would be served until the next change.
- Rebuild the templates right after "Delete Template Cache": it covers
  neither theme saves and upgrades nor readers arriving at once.

**What goes with it**:
- The patch in `lib/pkp`: the same hunk rooted at the package
  (`libs/sysplugins/smarty_internal_runtime_writefile.php`, as 3.3's
  `lib/smarty-php8.1.diff` is) saved as, say,
  `lib/smarty-writefile-windows.diff`. On `main` and 3.5
  `composer.json` has no `extra` block since 3e5d39b57c, so the fix
  adds `extra.patches` with a `smarty/smarty` entry, and the lock
  file's hash changes. `cweagans/composer-patches` is still required.
- The same change offered to `smarty-php/smarty` for 4.x and 5.x, so
  the patch can go when a release carries it.
- Backport: 3.5 has the same library version and takes the patch as
  it is; 3.4 and 3.3 (Smarty 4.3.1) have the identical method. 3.4
  already has `extra.patches` (ADODB, Slim) and needs only the Smarty
  entry; 3.3 adds it beside its existing Smarty patch.
- Guard: none of PKP's suites runs on Windows.

Medium: a few lines, delivered as a vendor patch through Composer in
pkp-lib and offered upstream, and checkable only on a Windows install.

## Evidence

- Severity rests on the code and the origin issue's own observation.
  No test install runs PHP on Windows, and the `mysql`, `mariadb` and
  PHP 8.2 lines of the harness are Linux too. Setting
  `Smarty::$_IS_WINDOWS` on Linux would not reproduce Windows' refusal
  to rename, so nothing was walked and there is no kept script. The
  Observed log lines, the hit rate (10 of 10 trials, 8 or 9 of 10
  requests failing) and the one-second burst of four failures are the
  origin issue's. Line 84 of the method throws "unable to write file"
  in Smarty 4.5.5 as read here.
- The `curl` command of step 3 was checked for its syntax against a
  local web server on Linux (curl 8.18.0): ten parallel requests, ten
  files, ten status lines. It was not run on Windows. The admin strings
  come from `lib/pkp/locale/en/admin.po` (`admin.clearTemplateCache`,
  `admin.confirmClearTemplateCache`). The lists of Settings › Website
  come from the `load_url_in_div` calls in
  `lib/pkp/templates/management/website.tpl`, the gallery condition
  from `canSeePluginGallery` (`PluginHelper::isGalleryAllowed()`,
  `ManagementHandler`), and the tab labels from `lib/pkp/locale/en`.
  The "Loading" spinner is the placeholder `common/loadingContainer.tpl`
  that `UrlInDivHandler` replaces only on a successful answer: its
  `$.get` has no error handler.
- fix.diff: `patch -p1 --dry-run` applies it to the `main` and
  `stable-3_5_0` checkouts of OJS, OMP and OPS, and `php -l` passes on
  the patched file. It was not run.
- Tips: `main` OJS 8e9a4c06ac, OMP 6a5931fa9f, OPS 6971e67294 (each
  `lib/pkp` 6d030f98dd, Smarty v4.5.5 in `composer.lock`);
  `stable-3_5_0` OJS de74352074, OMP f9910f58ef, OPS d32fe2c0b1 (each
  `lib/pkp` ce61febf00, Smarty v4.5.5, the method byte-identical to
  `main`'s); `stable-3_4_0` `lib/pkp` c0bff44f51 and app 792fe5d38b,
  `stable-3_3_0` `lib/pkp` 1b0700cb7f and app 8c435cf489, both locking
  Smarty v4.3.1.
- 3.4 and 3.3: the library is not in pkp-lib's history, so the method
  for v4.3.1 was read from `smarty-php/smarty` at tag `v4.3.1`
  (identical to v4.5.5's, and to v4.5.6's). 3.3's only Smarty patch
  (`lib/smarty-php8.1.diff`) touches `modifier.date_format.php`; 3.4
  patches no Smarty file.
- Introduced: the Windows branch is in Smarty's
  `smarty_internal_write_file.php` at `v3.1.21` (2014) and in every
  later version read (4.3.1, 4.5.5, 4.5.6, 5.x `master`). pkp-lib
  required Smarty 2.6 from 6baf5a928f (2014-11-14) and `~3.1` from
  db24acaff6 (`pkp/pkp-lib#3242`); whether Smarty 2.6's writer had the
  same order was not checked.
- PHP's Windows rename: `main/streams/plain_wrapper.c`
  (`php_plain_files_rename()` → `VCWD_RENAME`), `Zend/zend_virtual_cwd.c`
  (`virtual_rename()`) and `win32/ioutil.c` (`MoveFileExW` with
  `MOVEFILE_REPLACE_EXISTING`), PHP-8.2 and `master`; PHP opens files on
  Windows with `FILE_SHARE_DELETE` (`win32/ioutil.h`).
- Code reads on `main`: `smarty_internal_runtime_writefile.php`,
  `Smarty.class.php` (`$_IS_WINDOWS` from `PHP_OS`),
  `smarty_template_compiled.php` (`process()`, `compileTemplateSource()`,
  `write()`, `loadCompiledTemplate()`), `smarty_template_resource_base.php`
  (`getRenderedTemplateCode()`), `smarty_internal_templatebase.php`
  (`compile_check` on by default; PKP does not change it),
  `PKPTemplateManager` (`compile_dir`, `clearTemplateCache()`,
  `clearThemeTemplateCache()` and its hooks), `PKPContextController`
  and `PKPSiteController` (`editTheme()`), `dbscripts/xml/upgrade.xml`
  and `Installer::clearDataCache()`, and a search of `lib/pkp/classes`
  for `rename(` and Windows checks.
- Upstream search 2026-12-11, pkp/pkp-lib, pkp/ojs, pkp/omp, pkp/ops:
  "unable to write file", "Invalid compiled template", smarty windows,
  t_compile, writeFile smarty, "clear template cache" 500. Only the
  origin matches. pkp/pkp-lib#8902 (closed, a 3.4 release candidate on
  WAMP) logs "Smarty: Invalid compiled template for 'form/select.tpl'"
  beside an unrelated editor fault; it may be an earlier sighting of
  this one, unverified. ui-library was not searched: the fault has no
  ui-library part.
- Unverified: which Windows rename refusal produces "unable to write
  file" (a deleted file still held open, or a file open in another
  request), that the retry clears it, and how many requests a busy
  site loses after a clear or an upgrade. A check of the fix on
  Windows settles the first two.
