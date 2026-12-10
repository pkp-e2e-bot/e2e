<?php
/**
 * PR review of pkp/pkp-lib#13814, round 3: PKP\user\Repository::delete() on one account, as a
 * plugin or a future screen would call it outside a merge (in core only mergeUsers() calls it, after
 * its transfer() has moved the comments away). The PR's round-3 head clears there the tasks about
 * the account's own comments and the reports on them; the walk's `delUser` phase reads what stays.
 *
 * Usage: PKP_CONFIG_FILE=… php delete-user.php <appRoot> <username>
 */
define('APP_ROOT', $argv[1]);
require_once APP_ROOT . '/tools/bootstrap.php';

use APP\facades\Repo;

class PkpLib13814DeleteUser extends \PKP\cliTool\CommandLineTool
{
    public function execute(): void
    {
        $user = Repo::user()->getByUsername($this->argv[1], true);
        if (!$user) {
            echo json_encode(['error' => "no user {$this->argv[1]}"]), "\n";
            return;
        }
        Repo::user()->delete($user);
        echo json_encode(['deleted' => $user->getId()]), "\n";
    }
}

(new PkpLib13814DeleteUser($argv))->execute();
