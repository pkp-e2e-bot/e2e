<?php
/**
 * U01 claim check I07A: one request through an app's own front controller (index.php) in the PHP
 * CLI, with every PHP message reported. The fleets' `php -S` servers run with the CLI php.ini's
 * `error_reporting = E_ALL & ~E_DEPRECATED & ~E_STRICT`, so a "Passing null" deprecation raised in
 * a page handler never reaches their log (only Smarty renders, which set E_ALL, do); this replays
 * the request a screen sends, with the screen's own session cookie, and prints each PHP message
 * on stderr the way a server's log has them (`PHP Deprecated:  … on line N`).
 *
 * Usage (PKP_CONFIG_FILE in the environment, as the fleet's server has it):
 *   php cli-request.php '<json>'   json: {root, method, path, query?, post?, cookies?, host?}
 *   (post: an object, or a urlencoded body string)
 * Called by i07a.js (cliRequest()); never run against a checkout another session is changing.
 */
$spec = json_decode($argv[1] ?? '{}', true);
$root = $spec['root'];
$query = $spec['query'] ?? '';
$host = $spec['host'] ?? '127.0.0.1';
error_reporting(E_ALL);
$_SERVER['REQUEST_METHOD'] = $spec['method'] ?? 'GET';
$_SERVER['HTTP_HOST'] = $host;
$_SERVER['SERVER_NAME'] = preg_replace('/:\d+$/', '', $host);
$_SERVER['SERVER_PORT'] = preg_match('/:(\d+)$/', $host, $m) ? $m[1] : '80';
$_SERVER['SCRIPT_NAME'] = '/index.php';
$_SERVER['SCRIPT_FILENAME'] = $root . '/index.php';
$_SERVER['PHP_SELF'] = '/index.php' . $spec['path'];
$_SERVER['PATH_INFO'] = $spec['path'];
$_SERVER['REQUEST_URI'] = '/index.php' . $spec['path'] . ($query !== '' ? "?{$query}" : '');
$_SERVER['QUERY_STRING'] = $query;
$_SERVER['REMOTE_ADDR'] = '127.0.0.1';
$_SERVER['HTTP_USER_AGENT'] = 'i07a-cli';
parse_str($query, $_GET);
// post: an object, or the urlencoded body the form sends (parsed as PHP parses one: `a[n]=…`)
$_POST = $spec['post'] ?? [];
if (is_string($_POST)) {
    parse_str($_POST, $_POST);
}
$_COOKIE = $spec['cookies'] ?? [];
$_REQUEST = array_merge($_GET, $_POST);
if ($_COOKIE) {
    $_SERVER['HTTP_COOKIE'] = implode('; ', array_map(fn ($k, $v) => "{$k}={$v}", array_keys($_COOKIE), $_COOKIE));
}
// PHP's own handler writes each reported message to stderr as a server's log line reads
// ("PHP Deprecated:  … on line N"); Smarty narrows the level while it renders, as on a server.
ini_set('log_errors', '1');
ini_set('error_log', '');
register_shutdown_function(function () {
    fwrite(STDERR, "[i07a-cli] end\n");
});
chdir($root);
fwrite(STDERR, "[i07a-cli] start {$_SERVER['REQUEST_METHOD']} {$_SERVER['REQUEST_URI']}\n");
ob_start();
require $root . '/index.php';
