<?php
// Read-only helper of walk.js (issue report docs/issues/pkp-lib-13660-datacite-remote-galley-export-deposit-fails.md).
// "Export DOIs" and "Deposit DOIs" build one DataCite record per item: the work (when "Articles" is a DOI kind)
// and each galley of its current version that has a DOI. The test installs cannot fetch DataCite's schema, so
// this builds the same records with the plugin's own exportXML() and filters, validation off, and prints one
// JSON line: per object, whether it has a file or a remote address, and its record's resourceType, formats,
// sizes and descriptions, or the exception the build threw (with its file and line). Writes nothing.
// OJS `main` and stable-3_5_0. Adapted from checks/issues/datacite-file-subject-export-fails/read.php.
// Usage: PKP_CONFIG_FILE=<the install's config> php read.php <app root> <contextPath> <submissionId>
$root = $argv[1];
define('INDEX_FILE_LOCATION', $root . '/index.php');
chdir($root);
require $root . '/lib/pkp/classes/cliTool/CommandLineTool.php';

use APP\core\Application;
use APP\facades\Repo;
use PKP\plugins\PluginRegistry;

class Lib13660DataciteRead extends \PKP\cliTool\CommandLineTool
{
    public function execute()
    {
        [$path, $id] = $this->argv;
        $context = Application::getContextDAO()->getByPath($path);
        PluginRegistry::loadCategory('generic', true, $context->getId());
        PluginRegistry::loadCategory('importexport', true, $context->getId());
        $plugin = PluginRegistry::getPlugin('importexport', 'DataciteExportPlugin');
        $submission = Repo::submission()->get((int) $id);
        $publication = $submission->getCurrentPublication();
        $objects = [['work', $submission->getId(), null, $submission, $plugin->getSubmissionFilter(), $publication->getDoi(), null]];
        foreach ($publication->getData('galleys') as $galley) {
            $objects[] = ['galley', $galley->getId(), $galley->getLabel(), $galley, $plugin->getRepresentationFilter(), $galley->getDoi(),
                ['submissionFileId' => $galley->getData('submissionFileId'), 'urlRemote' => $galley->getData('urlRemote')]];
        }
        $out = ['agency' => $context->getData('registrationAgency'), 'enabledDoiTypes' => $context->getData('enabledDoiTypes'), 'objects' => []];
        foreach ($objects as [$kind, $oid, $label, $object, $filter, $doi, $galleyFacts]) {
            $row = ['kind' => $kind, 'id' => $oid, 'label' => $label, 'doi' => $doi];
            if ($galleyFacts) {
                $row += $galleyFacts;
            }
            if (!$doi) {
                $row['skipped'] = 'no DOI';
            } else {
                set_error_handler(function ($no, $str, $file, $line) use (&$row) {
                    $row['warnings'][] = $str . ' at ' . basename($file) . ':' . $line;
                    return true;
                });
                try {
                    $errors = [];
                    $xml = $plugin->exportXML($object, $filter, $context, true, $errors);
                    preg_match('#<identifier\b[^>]*>(.*?)</identifier>#s', $xml, $m);
                    $row['identifier'] = $m[1] ?? null;
                    preg_match('#<resourceType\b[^>]*(/>|>.*?</resourceType>)#s', $xml, $m);
                    $row['resourceType'] = $m[0] ?? null;
                    preg_match_all('#<format\b[^>]*>(.*?)</format>#s', $xml, $m);
                    $row['formats'] = $m[1];
                    preg_match_all('#<size\b[^>]*>(.*?)</size>#s', $xml, $m);
                    $row['sizes'] = $m[1];
                    preg_match_all('#<description\b[^>]*descriptionType="([^"]+)"[^>]*>(.*?)</description>#s', $xml, $m, PREG_SET_ORDER);
                    $row['descriptions'] = array_map(fn ($d) => $d[1] . ': ' . mb_substr(trim(preg_replace('/\s+/', ' ', $d[2])), 0, 80), $m);
                    preg_match_all('#<title\b[^>]*>(.*?)</title>#s', $xml, $m);
                    $row['titles'] = array_map(fn ($t) => mb_substr($t, 0, 60), $m[1]);
                    $row['bytes'] = strlen($xml);
                } catch (\Throwable $e) {
                    $row['exception'] = get_class($e) . ': ' . substr($e->getMessage(), 0, 300) . ' at ' . basename($e->getFile()) . ':' . $e->getLine();
                }
                restore_error_handler();
            }
            $out['objects'][] = $row;
        }
        echo json_encode($out), "\n";
    }
}

$tool = new Lib13660DataciteRead(array_merge([$argv[0]], array_slice($argv, 2)));
$tool->execute();
