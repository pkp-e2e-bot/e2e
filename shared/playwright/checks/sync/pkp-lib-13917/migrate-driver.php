<?php
/**
 * Kept check for pkp/pkp-lib#13917 (issue pkp/pkp-lib#13436), the Funders upgrade
 * migration I12392_Funders. The fleets never upgrade, so the migration is driven
 * directly: inside one database transaction that is rolled back at the end, the
 * fresh install's empty `funders`/`funder_settings` tables are dropped, the
 * Funding plugin's legacy tables are created and seeded with the cases below on
 * the install's existing submissions, `up()` runs with a logging stub installer,
 * and the resulting `funders`/`funder_settings` rows are printed as JSON.
 * Nothing persists on PostgreSQL only: on MySQL and MariaDB every DDL statement commits
 * implicitly, so the rollback would leave the install's funder tables replaced; never run
 * it on those lines without a reset after. Run from the app root with the test config:
 *   PKP_CONFIG_FILE=$PWD/config.test.inc.php php <this file>
 * Run it with lib/pkp at the PR head and at the base to compare. On PostgreSQL the
 * migration fails at its first insert into `funders` (insertGetId without the
 * key column); PG_SHIM=1 loads it with that one argument added. FIX_ITEM2=1
 * (with the shim) also applies the review's item 2 fix; `fix.diff` holds both changes.
 */
define('INDEX_FILE_LOCATION', getcwd() . '/index.php');
require getcwd() . '/lib/pkp/classes/cliTool/CommandLineTool.php';

use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

class FundersMigrationDriver extends \PKP\cliTool\CommandLineTool
{
    public function execute(): void
    {
        $subs = DB::table('submissions')->orderBy('submission_id')->pluck('submission_id')->all();
        if (count($subs) < 6) {
            throw new Exception('needs six submissions; reset the fleet first');
        }
        $url = fn (string $id) => 'http://dx.doi.org/10.13039/' . $id;

        // [submission, fundref id, legacy funderName or null, award numbers, label]
        $cases = [
            // 1. One ROR (04ttjf776) under two Fundref IDs on one submission: expect one funder, grants unioned.
            [$subs[0], '501100001780', 'Funder A (first id)', ['A-1', 'SHARED'], 'dup-1'],
            [$subs[0], '100008690', 'Funder A (second id)', ['A-2', 'SHARED'], 'dup-2'],
            // 2. A Fundref ID with two RORs in the CSV: expect ror null, name and fundrefId kept.
            [$subs[1], '100005956', 'Ambiguous funder', ['B-1'], 'ambiguous'],
            // 3. The same ambiguous ID with no legacy name.
            [$subs[2], '501100018965', null, ['C-1'], 'ambiguous-no-name'],
            // 4. A Fundref ID absent from the CSV, with a name.
            [$subs[3], '999999999999', 'Unmapped funder', [], 'unmapped'],
            // 5. One unambiguous funder alone: ror set, fundrefId kept.
            [$subs[4], '100010552', 'Funder A (third id)', ['E-1'], 'single'],
        ];

        $installer = new class () extends \PKP\install\Installer {
            public array $sink = [];
            public function __construct()
            {
            }
            public function log($message)
            {
                $this->sink[] = $message;
            }
        };

        DB::beginTransaction();
        try {
            Schema::dropIfExists('funder_settings');
            Schema::dropIfExists('funders');
            Schema::create('funders', function (Blueprint $t) {
                $t->bigInteger('funder_id')->autoIncrement();
                $t->string('funder_identification', 255);
                $t->bigInteger('submission_id');
                $t->bigInteger('context_id');
            });
            Schema::create('funder_settings', function (Blueprint $t) {
                $t->bigInteger('funder_id');
                $t->string('locale', 14)->default('');
                $t->string('setting_name', 255);
                $t->text('setting_value')->nullable();
                $t->string('setting_type', 6);
            });
            Schema::create('funder_awards', function (Blueprint $t) {
                $t->bigInteger('funder_award_id')->autoIncrement();
                $t->bigInteger('funder_id');
                $t->string('funder_award_number', 255);
            });
            Schema::create('funder_award_settings', function (Blueprint $t) {
                $t->bigInteger('funder_award_id');
                $t->string('locale', 14)->default('');
                $t->string('setting_name', 255);
                $t->text('setting_value')->nullable();
                $t->string('setting_type', 6);
            });

            $insertFunder = function (int $sub, string $fundref, ?string $name, array $awards) use ($url) {
                $id = DB::table('funders')->insertGetId(['funder_identification' => $url($fundref), 'submission_id' => $sub, 'context_id' => 1], 'funder_id');
                if ($name !== null) {
                    DB::table('funder_settings')->insert(['funder_id' => $id, 'locale' => 'en', 'setting_name' => 'funderName', 'setting_value' => $name, 'setting_type' => 'string']);
                }
                foreach ($awards as $a) {
                    DB::table('funder_awards')->insert(['funder_id' => $id, 'funder_award_number' => $a]);
                }
                return $id;
            };

            $legacy = [];
            foreach ($cases as [$sub, $fundref, $name, $awards, $label]) {
                $legacy[$label] = $insertFunder($sub, $fundref, $name, $awards);
            }
            // 6. Chunk straddle: duplicates of one ROR on one submission, 600 legacy rows apart (chunkById(500)).
            $legacy['straddle-1'] = $insertFunder($subs[5], '501100001780', 'Straddle first', ['S-1']);
            for ($i = 0; $i < 600; $i++) {
                $insertFunder($subs[5], '999999999999', "Filler $i", []);
            }
            $legacy['straddle-2'] = $insertFunder($subs[5], '100008690', 'Straddle second', ['S-2']);

            if (getenv('PG_SHIM') || getenv('FIX_ITEM2')) {
                // PostgreSQL: Laravel's insertGetId() returns "id" unless told the key column, and the
                // migration's insert into `funders` does not name it. The shim loads the migration
                // with 'funder_id' added there, so the rest of up() can be compared on PostgreSQL.
                $src = file_get_contents(getcwd() . '/lib/pkp/classes/migration/upgrade/v3_6_0/I12392_Funders.php');
                $patched = preg_replace("/('seq' => 0,\\s*\\])\\);/", "$1, 'funder_id');", $src, 1, $n);
                if ($n !== 1) {
                    throw new Exception('PG_SHIM: insert not found');
                }
                if (getenv('FIX_ITEM2')) {
                    // Review item 2's fix (item 1 was ruled intended: such a funder is not migrated, only
                    // reported): the skip warning names the Fundref ID, the candidate RORs and the grant
                    // numbers, so the admin can enter the funder again by hand.
                    $patched = str_replace(
                        [
                            'use ($fundrefToRor, $hasAwardsTable)',
                            "') has no ROR and no name — skipping migration of this funder.'",
                        ],
                        [
                            'use ($fundrefToRor, $hasAwardsTable, $rorCandidates)',
                            "') has no ROR and no name — skipping migration of this funder. Fundref ID: ' .
                                        (\$fundrefId ?: 'none') . '; candidate RORs: ' .
                                        (implode(', ', array_keys(\$rorCandidates[\$fundrefId] ?? [])) ?: 'none') .
                                        '; grant numbers: ' .
                                        ((\$legacyAwards[\$legacyFunder->funder_id] ?? collect())->pluck('funder_award_number')->unique()->implode(', ') ?: 'none') .
                                        '.'",
                        ],
                        $patched,
                        $m
                    );
                    if ($m !== 3) {
                        throw new Exception("FIX_ITEM2: lines not found ($m)");
                    }
                }
                eval('?>' . $patched);
            }
            $migration = new \PKP\migration\upgrade\v3_6_0\I12392_Funders($installer, []);
            $migration->up();

            $rows = DB::table('funders')->whereIn('submission_id', array_slice($subs, 0, 6))->orderBy('funder_id')->get();
            $out = [];
            foreach ($rows as $r) {
                $settings = DB::table('funder_settings')->where('funder_id', $r->funder_id)->orderBy('setting_name')->get()
                    ->mapWithKeys(fn ($s) => [$s->setting_name . ($s->locale ? "[{$s->locale}]" : '') => $s->setting_value])->all();
                if (($settings['name[en]'] ?? '') && str_starts_with($settings['name[en]'], 'Filler')) {
                    continue;
                }
                $out[] = ['submission' => $r->submission_id, 'funder_id' => $r->funder_id, 'ror' => $r->ror, 'seq' => $r->seq, 'settings' => $settings];
            }
            $fillers = DB::table('funders')->where('submission_id', $subs[5])->count();
            echo json_encode([
                'submissions' => array_slice($subs, 0, 6),
                'funders' => $out,
                'straddleSubmissionFunderCount' => $fillers,
                'log' => array_values(array_filter($installer->sink, fn ($l) => !str_contains($l, 'Filler'))),
            ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES), "\n";
        } finally {
            DB::rollBack();
        }
    }
}

(new FundersMigrationDriver($argv ?? []))->execute();
