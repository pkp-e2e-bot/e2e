# A plugin asking a language for its country or script gets an error, or another language's answer

- **Severity** low
- **Effort** small
- **Kind** regression
- **Affects**
  - main: OJS, OMP, OPS (from a command-line call)
  - 3.5: OJS, OMP, OPS (from a command-line call)
  - 3.4: none (code)
  - 3.3: none (code; no locale metadata class)
- **Introduced** `pkp/pkp-lib#10569` for `pkp/pkp-lib#9707` · [60c828b0c2](https://github.com/pkp/pkp-lib/commit/60c828b0c23b44b0b4534ce658c09eb2b1490198) · 2024-09-05 · Bozana Bokan (bozana)
- **Upstream** `pkp/pkp-lib#13763` (open), this report's origin; fix in PR `pkp/pkp-lib#13764` (open); `pkp/defaultTranslation#18` (open), the Default Translation plugin's users reporting this fault on 3.5
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `pkp/pkp-lib#13763`
- **Checked** 2026-12-08, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

The applications can tell code which country and which writing system
a language variant belongs to: "Brazil" for Brazilian Portuguese,
"Cyrillic" for Serbian in Cyrillic. When code asks without naming a
language to answer in, the call stops with an error. When it names
one, the answer describes that language instead: Brazilian Portuguese
asked in Canadian French answers "Canada".

No screen of OJS, OMP or OPS asks either question. PKP's Default
Translation plugin (Plugin Gallery, version 1.3.0.0) asks both while it
picks a fallback for a text missing from a translation, and fails on
Serbian. There, a missing text keeps showing as its raw key between
`##` signs instead of the English text the plugin exists to supply. The server log gets an error for every missing text.
Every 3.5.0 release, 3.5.0-0 to 3.5.0-7, carries the fault.

## Impact

- **Lost**: on installs running Default Translation, the English
  stand-in for texts missing from the Serbian translation; those texts
  show as raw keys, as they would without the plugin. Each one adds an
  error with a stack trace to the server log.
- **Who**: journals, presses and servers that run the plugin and offer
  Serbian (Latin or Cyrillic). The same holds for another language
  once a third-party plugin brings a third variant of it, such as a
  3.4-style `pt_PT` or `es_ES` folder beside `pt` and `pt_BR` or `es`
  and `es_MX`.
- **Way round**: none for the texts. Disabling the plugin stops the
  log entries and changes nothing on those pages.

Low: the plugin's users see a raw translation key where English would
be, the page they would get without the plugin, and only in Serbian or
a language a third-party plugin gives a third variant.

## Steps to reproduce

Preconditions: an installed OJS, OMP or OPS of the version (`main` or
`stable-3_5_0`); no content is needed.

The calls are made from PHP inside the install. The script
[cli.php](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/locale-script-country-wrong-locale/cli.php)
makes them from a command-line tool and sets English as the interface
language first, with `Locale::setLocale('en')`:

```
PKP_CONFIG_FILE=<the install's config.inc.php> php cli.php <app root>
```

1. `Locale::getMetadata('pt_BR')->getCountry()`
2. `Locale::getMetadata('pt_BR')->getScript()`
3. `Locale::getMetadata('sr_Cyrl')->getScript()`
4. `Locale::getMetadata('pt_BR')->getCountry('fr_CA')`
5. `Locale::getMetadata('sr_Cyrl')->getScript('sr_Latn')`

**Expected**: each call describes the language the object holds, in
the language given (the interface language when none is given), as the
methods' comments "Retrieves the country name" and "Retrieves the
script name" say: 1 "Brazil", 2 `null` (no script), 3 "Cyrillic",
4 "Brésil", 5 "ćirilica".

**Observed** (PHP 8.3.36, ICU 78.2): calls 1 to 3 stop with a
`TypeError`; calls 4 and 5 describe the language given.

```
1 TypeError: Locale::getDisplayRegion(): Argument #1 ($locale) must be of type string, null given @ LocaleMetadata.php:164
2 TypeError: Locale::getDisplayScript(): Argument #1 ($locale) must be of type string, null given @ LocaleMetadata.php:172
3 TypeError: Locale::getDisplayScript(): Argument #1 ($locale) must be of type string, null given @ LocaleMetadata.php:172
4 "Canada"
5 "Latin"
```

On 3.5 the same, at `LocaleMetadata.php:160` and `:168`. The rest of
the class answers correctly: `getDisplayName('fr_CA', true)` on
Brazilian Portuguese reads "portugais (Brésil)".

## Cause

`PKP\i18n\LocaleMetadata::getCountry()` and `getScript()`
(`lib/pkp/classes/i18n/LocaleMetadata.php:162-173` on `main`) pass
their argument, the display language, as the first argument of ICU's
`\Locale::getDisplayRegion()` and `\Locale::getDisplayScript()`. That
first argument is the locale to describe; it should be
`$this->locale`, with the display language second. With no argument,
`null` reaches that `string` parameter, and the file's
`strict_types=1` turns it into a `TypeError`.

The change [60c828b0c2](https://github.com/pkp/pkp-lib/commit/60c828b0c23b44b0b4534ce658c09eb2b1490198)
("use weblate locales for UI", `pkp/pkp-lib#10569`) moved the class
from the iso-codes lists to ICU. On 3.4 both methods looked up the
object's own parsed country and script and used the argument only as
the display language. The same change wrote `getDisplayName()`'s
country as `\Locale::getDisplayRegion($this->locale, $displayLocale)`,
the right order. A later commit of the same PR,
[20eeef6411](https://github.com/pkp/pkp-lib/commit/20eeef64110cad99c4c1c514e8c5a2dd3bdbe73e),
only swapped `locale_get_display_region()` for the class method and
`??` for `?:`.

Reach:

- callers in OJS, OMP and OPS on `main` and 3.5, their bundled plugins
  and templates: none (code; the other `getScript()` and `getCountry()`
  calls are a theme's scripts and users' and authors' countries);
- `getDisplayName()`, `isRightToLeft()` and the private `_parse()` and
  `_getLanguageDisplayName()` describe `$this->locale` correctly (code,
  and from the command line for five languages);
- Default Translation 1.3.0.0, `getSuitableLocales()`
  (`DefaultTranslationPlugin.php` lines 107-132): for the language being
  translated it keeps the other registered locales with the same
  language name, leaving out English, and sorts them with a `uasort()`
  comparator that calls both methods without arguments. The comparator
  runs only when two or more locales are kept. On `main` and 3.5 the
  bundled plugins ship an `sr` folder beside `sr_Cyrl` and `sr_Latn`,
  so Serbian is the one language where it runs (from the command line,
  all three apps). `Hook::run()` catches the plugin's `TypeError`, logs
  it and goes on, and `Locale::translate()` then returns
  `'##' . $key . '##'` (code). The plugin's per-language cache is only
  written after the sort, so every missing text repeats the error;
- no stored data.

## Proposed fix

The open pull request `pkp/pkp-lib#13764`, cut to its code change
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/locale-script-country-wrong-locale/fix.diff)),
gives the Steps' Expected. The class's other methods answered the same
with it in and out.

```diff
     public function getCountry(?string $locale = null): ?string
     {
-        return \Locale::getDisplayRegion($locale) ?: null;
+        return \Locale::getDisplayRegion($this->locale, $locale) ?: null;
     }
@@
     public function getScript(?string $locale = null): ?string
     {
-        return \Locale::getDisplayScript($locale) ?: null;
+        return \Locale::getDisplayScript($this->locale, $locale) ?: null;
     }
```

With no display language, ICU answers in its default locale.
`Locale::getLocale()` calls `Locale::setLocale()` the first time it
runs in a request, on `main` and 3.5 alike, and that sets ICU's default
to ICU's closest match for the interface language, or English when ICU
has none (`Locale.php:192`). `Locale::translate()` calls `getLocale()`
whenever no language is given, so ICU's default is set once any text
has been translated. An explicit default,
`$locale ?? Locale::getLocale()` as `getDisplayName()` has it, gave the
same answers in every case tried: interface languages French (Canada),
Serbian (Latin), Montenegrin and Mongo. For the last two ICU has no
data, and both forms answer in English. So the implicit default is
good enough.

**Alternatives**:

- `$locale ?? Locale::getLocale()`
  ([fix-explicit.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/locale-script-country-wrong-locale/fix-explicit.diff)):
  the same answers, and independent of whether `setLocale()` has run.
  It is a matter of style, not a fix of something the pull request
  misses.
- Restoring 3.4's iso-codes lookups: it would bring back the lists the
  introducing change replaced with ICU, for no gain.

**What goes with it**:

- The pull request's unit test calls both methods with a display
  language, checking the values ("Brazil", "Cyrillic"), and without
  one, checking only that the answer is not `null`. That covers the
  call the plugin makes.
- A backport to `stable-3_5_0`: every 3.5 release carries the fault,
  and the diff applies there as written.
- The Default Translation plugin needs a change too once this merges.
  With the fix, its comparator's `strcmp($a->getCountry(), …)` gets
  `null` for a locale without a country (`es`, `pt`, `sr_Latn`), and
  PHP reports "strcmp(): Passing null to parameter #1 ($string1) of
  type string is deprecated" on every sort. The order comes out right.
  Comparing with `<=>`, or with `?? ''`, avoids it.

Small: two arguments in one class, with its test.

## Evidence

- **Kept script**: `cli.php` in
  https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/locale-script-country-wrong-locale/,
  a `CommandLineTool` that reads only:
  `PKP_CONFIG_FILE=<config> php cli.php <app root> [walk|uilocale|groups|plugin-sort|neighbour]`.
  `walk` makes the five calls of the Steps. `uilocale` makes the calls
  without a display language under four interface languages. `groups`
  runs the plugin's filter over the registered locales. `plugin-sort`
  runs the plugin's comparator, copied from 1.3.0.0, on three-variant
  sets. `neighbour` covers the class's other methods.
- **Runs** (2026-12-08), on installs loaded from PKP's default
  dataset: `walk` on OJS, OMP and OPS at `main` and `stable-3_5_0`;
  `groups` and `plugin-sort` on both (Serbian the only group;
  `TypeError` on every sort); `fix.diff` and `fix-explicit.diff` each
  applied in turn to the three `main` installs, with `walk`,
  `uilocale`, `plugin-sort` and `neighbour` run with each fix in, and
  `neighbour` run again after the revert. The two fixes' outputs are
  identical, and both match the run without the fix on all 135
  `neighbour` calls. Not tried on 3.5.
- **Tips**: OJS `main` `baf7bfcec1`, OMP `8ce492d9b`, OPS
  `8302ec2302`, with lib/pkp `33a47e07db` (`LocaleMetadata.php`
  identical at pkp-lib `main` `c1aef3350a`); OJS `stable-3_5_0`
  `2a8ff45160`, OMP `a8787f4f6`, OPS `92278a87ad`, with lib/pkp
  `c9944f479a`. PHP 8.3.36, ICU 78.2; nothing depends on the database.
- **3.4** (code): pkp-lib `stable-3_4_0` `c0bff44f51` (OJS
  `stable-3_4_0` `792fe5d38b`), `classes/i18n/LocaleMetadata.php`:
  both methods read `$this->_parse()` and use the argument only as the
  iso-codes display language; `60c828b0c2` is not on the branch.
- **3.3** (code): pkp-lib `stable-3_3_0` `1b0700cb7f` has no
  `LocaleMetadata`, and `PKPLocale.inc.php` no per-locale country or
  script method.
- **Introduced**: `git blame` on lines 164 and 172 gives `20eeef6411`,
  a rename; before it the lines come from `60c828b0c2`. Both are in
  `pkp/pkp-lib#10569`, merged 2024-12-11 as `0055c0e2d3`.
- **Plugin** (code): Default Translation `DefaultTranslationPlugin.php`
  on its `stable-3_5_0` and `main` branches, both 1.3.0.0 (tag
  `v1_3_0-0`, 2025-09-09); `Hook::run()` and `PluginFailureHandler` on
  `main`, `Hook::run()` on 3.5; `Locale::translate()` on both.
- **Unverified**: the plugin itself was not installed or run, so the
  raw keys on a Serbian page and the log entries are read in the code,
  not seen; how many texts the Serbian translations miss was not
  counted.
