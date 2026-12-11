<?php
// Runs one step inside an app checkout's code, under the install's own config
// (PKP_CONFIG_FILE). Used by upgraded.js (REPAIR=1); run from the app root:
//   php <this file> repair        the proposed RemoveEmptySubmissionAcknowledgementSetting::up()
define('INDEX_FILE_LOCATION', getcwd() . '/index.php');
require getcwd() . '/lib/pkp/classes/cliTool/CommandLineTool.php';

$step = $argv[1] ?? '';
if ($step === 'repair') {
    $class = 'PKP\migration\upgrade\v3_6_0\RemoveEmptySubmissionAcknowledgementSetting';
    $migration = (new ReflectionClass($class))->newInstanceWithoutConstructor();
    $migration->up();
    echo "repair: ran {$class}::up()\n";
} else {
    fwrite(STDERR, "usage: php inapp.php repair\n");
    exit(2);
}
