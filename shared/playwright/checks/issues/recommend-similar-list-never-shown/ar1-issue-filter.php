<?php
/**
 * Kept check for pkp/pkp-lib#13793, the COUNTER AR1 half (issue report
 * docs/issues/U13-OJS10-similar-articles-list-never-shown.md, Cause "Reach").
 *
 * No screen passes an issue filter to CounterReportAR1::getReportItems(), so
 * this reads what its issue branch would get: for every issue of the install,
 * the submission IDs the collector returns
 *   - as written on main (line 102): filterByLatestPublished(true)
 *   - as before OJS da7c68874e:      filterByStatus([Submission::STATUS_PUBLISHED])
 *   - as the report proposes:        filterByCurrentPublicationStatus([PKPPublication::STATUS_PUBLISHED])
 * each with filterByContextIds() and filterByIssueIds(), as the report class
 * chains them, beside the publications the issue holds. It only reads.
 *
 * Run from the app root with a dataset fleet's config (main only: 3.5 and
 * older have no filterByLatestPublished()):
 *   PKP_CONFIG_FILE=$PWD/config.test.ds<n>.inc.php php <this file>
 */
define('INDEX_FILE_LOCATION', getcwd() . '/index.php');
require getcwd() . '/lib/pkp/classes/cliTool/CommandLineTool.php';

use APP\facades\Repo;
use APP\submission\Submission;
use Illuminate\Support\Facades\DB;
use PKP\publication\PKPPublication;

class Ar1IssueFilterCheck extends \PKP\cliTool\CommandLineTool
{
    public function execute(): void
    {
        $out = [];
        foreach (DB::table('issues')->orderBy('issue_id')->get(['issue_id', 'journal_id', 'published']) as $issue) {
            $collector = fn () => Repo::submission()
                ->getCollector()
                ->filterByContextIds([$issue->journal_id]);
            $ids = fn ($c) => $c->filterByIssueIds([$issue->issue_id])->getIds()->sort()->values()->all();
            $out[] = [
                'issueId' => $issue->issue_id,
                'issuePublished' => (bool) $issue->published,
                'publicationsInIssue' => DB::table('publications')
                    ->where('issue_id', $issue->issue_id)
                    ->orderBy('publication_id')
                    ->get(['submission_id', 'publication_id', 'status'])
                    ->map(fn ($p) => "submission {$p->submission_id} publication {$p->publication_id} status {$p->status}")
                    ->all(),
                'asWritten_filterByLatestPublished' => $ids($collector()->filterByLatestPublished(true)),
                'before_filterByStatus' => $ids($collector()->filterByStatus([Submission::STATUS_PUBLISHED])),
                'proposed_filterByCurrentPublicationStatus' => $ids($collector()->filterByCurrentPublicationStatus([PKPPublication::STATUS_PUBLISHED])),
            ];
        }
        echo json_encode($out, JSON_PRETTY_PRINT), "\n";
    }
}

$tool = new Ar1IssueFilterCheck($argv ?? []);
$tool->execute();
