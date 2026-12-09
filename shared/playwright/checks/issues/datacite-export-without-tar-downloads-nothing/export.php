<?php
// Helper of issue report docs/issues/pkp-lib-13170-datacite-export-without-tar-downloads-nothing.md.
// "Export DOIs" on a DataCite journal runs DataciteExportPlugin::exportAsDownload(); the test installs cannot
// fetch DataCite's schema, so on screen every export stops at the schema check. This runs the same method for
// the given articles with validation off, as `dbarnes`, and prints one JSON line: the `[cli] tar` value the
// install reads, the temporary file id the method returns (null when it gave up), and that file's
// members (`tar -tzv` for a .tar.gz, the first bytes of an .xml), or the exception it threw. It writes the
// temporary file a real export writes and deletes it again.
// OJS `main` and stable-3_5_0 (run on both).
// Usage: PKP_CONFIG_FILE=<the install's config> php export.php <app root> <contextPath> <submissionId,...>
$root = $argv[1];
define('INDEX_FILE_LOCATION', $root . '/index.php');
chdir($root);
require $root . '/lib/pkp/classes/cliTool/CommandLineTool.php';

use APP\core\Application;
use APP\facades\Repo;
use PKP\config\Config;
use PKP\core\Registry;
use PKP\file\TemporaryFileManager;
use PKP\plugins\PluginRegistry;

class Lib13170DataciteExport extends \PKP\cliTool\CommandLineTool
{
    public function execute()
    {
        [$path, $ids] = $this->argv;
        $context = Application::getContextDAO()->getByPath($path);
        PluginRegistry::loadCategory('generic', true, $context->getId());
        PluginRegistry::loadCategory('importexport', true, $context->getId());
        $plugin = PluginRegistry::getPlugin('importexport', 'DataciteExportPlugin');
        $user = Repo::user()->getByUsername('dbarnes', true);
        Registry::set('user', $user);
        $submissions = array_map(fn ($id) => Repo::submission()->get((int) $id), explode(',', $ids));
        $out = ['tar' => Config::getVar('cli', 'tar'), 'ids' => $ids];
        try {
            $errors = [];
            $fileId = $plugin->exportAsDownload($context, $submissions, true, $errors);
            $out['fileId'] = $fileId;
            $out['errors'] = array_map(fn ($e) => is_object($e) ? trim($e->message ?? '') : (string) $e, $errors ?? []);
            if ($fileId) {
                $manager = new TemporaryFileManager();
                $file = $manager->getFile($fileId, $user->getId());
                $filePath = $file->getFilePath();
                if (str_starts_with(file_get_contents($filePath, false, null, 0, 2), "\x1f\x8b")) {
                    exec('tar -tzvf ' . escapeshellarg($filePath), $lines);
                    $out['members'] = $lines;
                } else {
                    $out['members'] = [substr(preg_replace('/\s+/', ' ', file_get_contents($filePath)), 0, 160)];
                }
                $manager->deleteById($fileId, $user->getId());
            }
        } catch (\Throwable $e) {
            $out['exception'] = get_class($e) . ': ' . substr($e->getMessage(), 0, 300) . ' at ' . basename($e->getFile()) . ':' . $e->getLine();
        }
        echo json_encode($out, JSON_INVALID_UTF8_SUBSTITUTE), "\n";
    }
}

$tool = new Lib13170DataciteExport(array_merge([$argv[0]], array_slice($argv, 2)));
$tool->execute();
