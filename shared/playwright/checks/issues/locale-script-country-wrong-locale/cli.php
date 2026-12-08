<?php
// pkp/pkp-lib#13763: LocaleMetadata::getCountry() and ::getScript() describe the wrong locale, and with no
// argument stop with a TypeError. No screen calls them (a latent defect in core), so this command-line tool
// takes the report's steps as a developer's PHP console would, on an install loaded from PKP's default dataset.
//   walk (default): sets the interface language to English (Locale::setLocale('en')), then
//                   S1 pt_BR getCountry(), S2 pt_BR getScript(), S3 sr_Cyrl getScript(),
//                   S4 pt_BR getCountry('fr_CA'), S5 sr_Cyrl getScript('sr_Latn')
//   uilocale:       the calls without a display language under other interface languages (fr_CA, sr_Latn, cnr,
//                   lol), with ICU's default and getDisplayName()'s answer beside them
//   groups:         which registered locales the Default Translation plugin (1.3.0.0) would sort: those with two
//                   or more other locales of the same language name (its getSuitableLocales() filter, copied)
//   plugin-sort:    the plugin's uasort() comparator (copied from DefaultTranslationPlugin.php 1.3.0.0, lines
//                   120-126) on three-variant sets, with PHP's warnings and deprecations captured
//   neighbour:      the rest of LocaleMetadata the fix must leave alone, for pt_BR, sr_Cyrl, zh_Hans, fr_CA, ar:
//                   getDisplayName() (unqualified, and qualified in the three LANGUAGE_LOCALE_* modes, in en
//                   and fr_CA), isRightToLeft(), getIsoAlpha2/3(); compare the output with the fix in and out.
// Reads only; writes nothing. Prints one [fact] line per call, with PHP's version and the UI/ICU locales.
// Usage: PKP_CONFIG_FILE=<the install's config.inc.php> php cli.php <app root> [walk|uilocale|groups|plugin-sort|neighbour]
$root = $argv[1];
$mode = $argv[2] ?? 'walk';
define('INDEX_FILE_LOCATION', $root . '/index.php');
chdir($root);
require $root . '/lib/pkp/classes/cliTool/CommandLineTool.php';

use PKP\facades\Locale;
use PKP\i18n\LocaleMetadata;

class Pkp13763Cli extends \PKP\cliTool\CommandLineTool
{
    public string $mode = 'walk';

    protected function call(string $label, callable $fn): void
    {
        $out = ['call' => $label];
        try {
            $out['result'] = $fn();
        } catch (\Throwable $e) {
            $out['exception'] = get_class($e) . ': ' . $e->getMessage() . ' @ ' . basename($e->getFile()) . ':' . $e->getLine();
        }
        echo '[fact] ' . json_encode($out, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n";
    }

    public function execute()
    {
        echo '[fact] ' . json_encode(['php' => PHP_VERSION, 'icu' => INTL_ICU_VERSION, 'uiLocale' => Locale::getLocale(), 'icuDefault' => \Locale::getDefault(), 'mode' => $this->mode]) . "\n";
        if ($this->mode === 'uilocale') {
            foreach (['fr_CA', 'sr_Latn', 'cnr', 'lol'] as $ui) {
                Locale::setLocale($ui);
                $this->call("U {$ui} icuDefault=" . \Locale::getDefault() . ' pt_BR getCountry()', fn () => Locale::getMetadata('pt_BR')->getCountry());
                $this->call("U {$ui} sr_Cyrl getScript()", fn () => Locale::getMetadata('sr_Cyrl')->getScript());
                $this->call("U {$ui} pt_BR getDisplayName(null, true)", fn () => Locale::getMetadata('pt_BR')->getDisplayName(null, true));
            }
            return;
        }
        if ($this->mode === 'groups') {
            $all = Locale::getLocales();
            $out = [];
            foreach ($all as $code => $metadata) {
                $others = array_keys(array_filter($all, fn (LocaleMetadata $l) => $l->getDisplayName() === $metadata->getDisplayName() && $l->locale !== $metadata->locale && $l->locale !== 'en'));
                if (count($others) >= 2) {
                    $out[$code] = $others;
                }
            }
            echo '[fact] ' . json_encode(['registered' => count($all), 'sortedByPlugin' => $out ?: 'none'], JSON_UNESCAPED_SLASHES) . "\n";
            return;
        }
        if ($this->mode === 'plugin-sort') {
            foreach (['es_MX' => ['es', 'es_ES'], 'pt_BR' => ['pt', 'pt_PT'], 'sr_Cyrl' => ['sr_Latn', 'sr_RS']] as $target => $candidates) {
                $this->call("P {$target} among " . implode(',', $candidates), function () use ($target, $candidates) {
                    $notices = [];
                    set_error_handler(function ($no, $msg) use (&$notices) { $notices[] = $msg; return true; });
                    try {
                        $metadata = new LocaleMetadata($target);
                        $locales = array_combine($candidates, array_map(fn ($c) => new LocaleMetadata($c), $candidates));
                        uasort(
                            $locales,
                            fn (LocaleMetadata $a, LocaleMetadata $b) =>
                                ($b->getScript() === $metadata->getScript()) - ($a->getScript() === $metadata->getScript())
                                ?: strcmp($a->getCountry(), $b->getCountry())
                                ?: strcmp($a->getScript(), $b->getScript())
                        );
                        return ['order' => array_keys($locales), 'notices' => array_values(array_unique($notices))];
                    } finally {
                        restore_error_handler();
                    }
                });
            }
            return;
        }
        if ($this->mode === 'neighbour') {
            foreach (['pt_BR', 'sr_Cyrl', 'zh_Hans', 'fr_CA', 'ar'] as $code) {
                $m = Locale::getMetadata($code);
                $this->call("N {$code} getDisplayName()", fn () => $m->getDisplayName());
                foreach (['en', 'fr_CA'] as $in) {
                    foreach ([LocaleMetadata::LANGUAGE_LOCALE_WITHOUT, LocaleMetadata::LANGUAGE_LOCALE_WITH, LocaleMetadata::LANGUAGE_LOCALE_ONLY] as $status) {
                        $this->call("N {$code} getDisplayName('{$in}', true, {$status})", fn () => $m->getDisplayName($in, true, $status));
                    }
                }
                $this->call("N {$code} isRightToLeft()", fn () => $m->isRightToLeft());
                $this->call("N {$code} getIsoAlpha2/3()", fn () => [$m->getIsoAlpha2(), $m->getIsoAlpha3()]);
            }
            return;
        }
        Locale::setLocale('en');
        $this->call("S1 getMetadata('pt_BR')->getCountry()", fn () => Locale::getMetadata('pt_BR')->getCountry());
        $this->call("S2 getMetadata('pt_BR')->getScript()", fn () => Locale::getMetadata('pt_BR')->getScript());
        $this->call("S3 getMetadata('sr_Cyrl')->getScript()", fn () => Locale::getMetadata('sr_Cyrl')->getScript());
        $this->call("S4 getMetadata('pt_BR')->getCountry('fr_CA')", fn () => Locale::getMetadata('pt_BR')->getCountry('fr_CA'));
        $this->call("S5 getMetadata('sr_Cyrl')->getScript('sr_Latn')", fn () => Locale::getMetadata('sr_Cyrl')->getScript('sr_Latn'));
    }
}

$tool = new Pkp13763Cli([]);
$tool->mode = $mode;
$tool->execute();
