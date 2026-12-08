<?php
// Neighbour check of walk.js (WALK_MODE=nb): what the fix must leave alone. Run from walk.js as
//   PKP_CONFIG_FILE=<fleet config> php neighbour.php <app root> <runtime|validation>
// It boots the app the way its command-line tools do, takes the exception handler the API routes
// use, prints which exceptions it says it reports, and reports one exception of the kind named, so
// stderr shows what the handler writes to the log (the fleet's log_channel is errorlog).
chdir($argv[1]);
define('INDEX_FILE_LOCATION', $argv[1] . '/index.php');
require_once './lib/pkp/includes/bootstrap.php';

$handler = app(\Illuminate\Contracts\Debug\ExceptionHandler::class);
$runtime = new \RuntimeException('lt8d neighbour: a server fault');
$validation = \Illuminate\Validation\ValidationException::withMessages(['title' => ['lt8d neighbour: a refused field']]);
echo json_encode([
    'handler' => get_class($handler),
    'shouldReport' => [
        'RuntimeException' => $handler->shouldReport($runtime),
        'ValidationException' => $handler->shouldReport($validation),
    ],
]), "\n";
$handler->report(($argv[2] ?? 'runtime') === 'validation' ? $validation : $runtime);
