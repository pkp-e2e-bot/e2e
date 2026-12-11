<?php
// pkp-lib#13979 (Laravel 13): an install whose config.inc.php sets `[cache] default = opcache`.
// Boots the app as its CLI tools do, on a copy of the fleet's config with the opcache driver,
// then puts, reads and touches a key. Run from the app root (checkouts/<app>):
//   php -d opcache.enable_cli=1 ../../shared/playwright/checks/sync/pkp-lib-13979/opcache.php
// At the PR head it stops at boot: "Class ElcoBvg\Opcache\Store contains 1 abstract method …
// (Illuminate\Contracts\Cache\Store::touch)"; on Laravel 12, and with fix-opcache-store.diff, it prints ok.
$base = getenv('PKP_CONFIG_FILE') ?: getcwd() . '/config.test.inc.php';
$tmp = sys_get_temp_dir() . '/pkp-13979-opcache-' . getmypid();
@mkdir($tmp);
$config = preg_replace('/^\[cache\]\s*$/m', "[cache]\ndefault = opcache\npath = {$tmp}/opcache", file_get_contents($base), 1);
file_put_contents("{$tmp}/config.inc.php", $config);
putenv("PKP_CONFIG_FILE={$tmp}/config.inc.php");
register_shutdown_function(fn () => exec('rm -rf ' . escapeshellarg($tmp)));
require 'tools/bootstrap.php';
use Illuminate\Support\Facades\Cache;
echo 'cache default: ', config('cache.default'), ', store: ', get_class(Cache::store()->getStore()), "\n";
Cache::put('pkp13979-key', 'value', 60);
echo 'get: ', var_export(Cache::get('pkp13979-key'), true), "\n";
echo 'touch: ', var_export(Cache::touch('pkp13979-key', 120), true), ', after touch: ', var_export(Cache::get('pkp13979-key'), true), "\n";
echo 'touch missing: ', var_export(Cache::touch('pkp13979-missing', 120), true), "\n";
Cache::forget('pkp13979-key');
echo "ok\n";
