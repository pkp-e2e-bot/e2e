// Helpers of walk.js (issue report pkp-lib-9085): the stable-3_3_0 default dataset loaded into the
// walk's own dataset fleet as a 3.3 install, its event log grown, and the app's own upgrade tool run
// under a 128M memory_limit. Requiring this file runs nothing.
const fs = require('fs');
const path = require('path');
const {spawnSync} = require('child_process');
const D = require('../../../dataset');

/** submission.event.fileEdited (SubmissionFileEventLogEntry::SUBMISSION_LOG_FILE_EDIT, 0x50000010). */
const FILE_EDITED = 0x50000010;

/** Dataset fleet n of the app on the line in play, loading the stable-3_3_0 dump. */
function fleet33(appName, n) {
    process.env.PKP_E2E_DATASET_BRANCH = 'stable-3_3_0';
    const f = D.datasetFleet(appName, n);
    if (!fs.existsSync(path.join(f.source, 'database.sql'))) throw new Error(`no 3.3 dataset at ${f.source}: npm run fetch-datasets -- --line stable-3_3_0`);
    if (!fs.existsSync(f.configFile)) throw new Error(`no ${f.configFile}: reset the fleet first (walk.js header)`);
    return f;
}

/**
 * The 3.3 install as the dataset holds it: database.sql loaded into the fleet's database, its files
 * copied into the fleet's files dir (without the usage event log of the day pkp's CI built it, which
 * the 3.4 pre-flight check refuses under another base_url), the fleet's caches emptied. The fleet's
 * config (written by the reset, the dataset's own config.inc.php) is kept.
 */
function load33(f) {
    D.loadDump(f, D.campaignCredentials(f));
    fs.rmSync(f.filesDir, {recursive: true, force: true});
    fs.cpSync(path.join(f.source, 'files'), f.filesDir, {recursive: true});
    D.dropStaleUsageLogs(f);
    fs.rmSync(f.cacheDir, {recursive: true, force: true});
    fs.mkdirSync(f.cacheDir, {recursive: true});
    return version(f);
}

function q(f, sql) {
    return D.query(f, sql);
}

function version(f) {
    const product = {ojs: 'ojs2', omp: 'omp', ops: 'ops'}[f.name];
    const row = q(f, `SELECT major||'.'||minor||'.'||revision||'.'||build FROM versions WHERE current = 1 AND product_type = 'core' AND product = '${product}'`)[0];
    return row ? row[0] : null;
}

/** How many "file edited" entries the event log holds, and how many settings rows they carry. */
function counts(f) {
    const [[entries]] = q(f, `SELECT count(*) FROM event_log WHERE event_type = ${FILE_EDITED}`);
    const [[settings]] = q(f, `SELECT count(*) FROM event_log_settings s JOIN event_log e ON e.log_id = s.log_id WHERE e.event_type = ${FILE_EDITED}`);
    return {entries: Number(entries), settings: Number(settings)};
}

/**
 * Grow the event log to at least `target` "file edited" entries: copies of the dataset's own
 * entries (same submission file, user, date and message) with copies of their settings, as the
 * workflow writes one each time a file's details are edited (SubmissionFileEventLogEntry,
 * PKPSubmissionFileService / Repository::edit() through SubmissionFileLog::logEvent()). A 3.3
 * event_log row and its event_log_settings rows, nothing else. Returns the counts after.
 */
function growEventLog(f, target) {
    const {entries} = counts(f);
    if (!entries) throw new Error('the dataset holds no "file edited" entry to copy');
    const copies = Math.max(0, Math.ceil(target / entries) - 1);
    if (copies) {
        q(
            f,
            `BEGIN;
            CREATE TEMP TABLE grow_src AS SELECT log_id FROM event_log WHERE event_type = ${FILE_EDITED};
            CREATE TEMP TABLE grow_base AS SELECT max(log_id) AS m FROM event_log;
            INSERT INTO event_log (log_id, assoc_type, assoc_id, user_id, date_logged, event_type, message, is_translated)
                SELECT e.log_id + b.m * g, e.assoc_type, e.assoc_id, e.user_id, e.date_logged, e.event_type, e.message, e.is_translated
                FROM event_log e JOIN grow_src s ON s.log_id = e.log_id CROSS JOIN grow_base b CROSS JOIN generate_series(1, ${copies}) g;
            INSERT INTO event_log_settings (log_id, setting_name, setting_value, setting_type)
                SELECT es.log_id + b.m * g, es.setting_name, es.setting_value, es.setting_type
                FROM event_log_settings es JOIN grow_src s ON s.log_id = es.log_id CROSS JOIN grow_base b CROSS JOIN generate_series(1, ${copies}) g;
            SELECT setval('event_log_log_id_seq', (SELECT max(log_id) FROM event_log));
            COMMIT;`,
        );
        q(f, 'ANALYZE event_log; ANALYZE event_log_settings;');
    }
    return counts(f);
}

/**
 * Step 2: `php tools/upgrade.php upgrade` with the install's config, under the given memory_limit
 * (128M, php.ini-production's value, unless asked otherwise). Returns the exit code, the time, the last
 * migration it started, the PHP fatal line and the version the database holds after.
 */
function upgrade(f, {memoryLimit = '128M', logFile} = {}) {
    const started = Date.now();
    const r = spawnSync('php', ['-d', `memory_limit=${memoryLimit}`, 'tools/upgrade.php', 'upgrade'], {
        cwd: f.root,
        env: {...process.env, PKP_CONFIG_FILE: f.configFile},
        encoding: 'utf8',
        maxBuffer: 256 * 1024 * 1024,
    });
    const out = `${r.stdout || ''}${r.stderr || ''}`;
    if (logFile) fs.writeFileSync(logFile, out);
    const lines = out.split('\n');
    const migrations = lines.filter((l) => /\[migration: /.test(l));
    return {
        memoryLimit,
        exit: r.status,
        seconds: Math.round((Date.now() - started) / 1000),
        lastMigration: (migrations[migrations.length - 1] || '').replace(/^.*\[migration: /, '').replace(/\]$/, ''),
        fatal: lines.find((l) => /Fatal error|Allowed memory size/.test(l)) || null,
        success: lines.find((l) => /Successfully upgraded/.test(l)) || null,
        tail: lines.filter((l) => l.trim()).slice(-4),
        versionAfter: version(f),
    };
}

module.exports = {FILE_EDITED, fleet33, load33, counts, growEventLog, upgrade, version};
