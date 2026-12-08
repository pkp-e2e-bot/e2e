// U43 Funding, incidentals row I08G: the 3.6 upgrade migration
// lib/pkp/classes/migration/upgrade/v3_6_0/I12392_Funders.php on PostgreSQL.
// The fleets never upgrade, so no screen reaches it: this entry script runs the
// kept driver shared/playwright/checks/sync/pkp-lib-13917/migrate-driver.php
// (one transaction, rolled back; it seeds the Funding plugin's legacy tables on
// the install's first six submissions and runs up()) on every app given,
// twice per app: once as shipped and once with PG_SHIM=1 (the driver loads the
// migration with insertGetId's second argument 'funder_id' added). Each mode's
// exit code, the first error line, the migration frame (file:line) and the
// driver's JSON go into outFile('u43i08g-<mode>.json'); record('u43i08g-summary')
// holds both. Afterwards the script reads the install's own `funders` table to
// confirm the rollback left it as it was (column set and row count).
//
// No other script or env part is needed. Run each phase twice, r1 and r2:
//   PROBE_RUN=r1 PROBE_FEATURE=U43 PROBE_AGENT=ccI08G node bin/probe.js all shared/playwright/checks/U43/I08G/i08g.js
//   PROBE_RUN=r2 PROBE_FEATURE=U43 PROBE_AGENT=ccI08G node bin/probe.js all shared/playwright/checks/U43/I08G/i08g.js
// Only an app whose lib/pkp carries the migration is driven; one that lacks it is
// recorded as `absent`. PostgreSQL lines only: on MySQL/MariaDB the driver's DDL
// commits implicitly, so its rollback would not restore the install's tables.
const fs = require('fs');
const path = require('path');
const {spawnSync} = require('child_process');
const {forEachApp, record, outFile, sql} = require('../../../probe');

const REPO = path.resolve(__dirname, '../../../../..');
const DRIVER = path.join(REPO, 'shared/playwright/checks/sync/pkp-lib-13917/migrate-driver.php');
const MIGRATION = 'lib/pkp/classes/migration/upgrade/v3_6_0/I12392_Funders.php';
const log = (...a) => console.log('[u43i08g]', new Date().toISOString().slice(11, 19), ...a);

function git(cwd, args) {
    const r = spawnSync('git', ['-C', cwd, ...args], {encoding: 'utf8'});
    return (r.stdout || '').trim();
}

function tableShape(app) {
    return {
        columns: sql(app, "select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_name = 'funders'"),
        rows: sql(app, 'select count(*) from funders'),
        legacyTables: sql(app, "select coalesce(string_agg(table_name, ','), '') from information_schema.tables where table_name like 'funder%legacy'"),
    };
}

forEachApp(async (app) => {
    const root = path.resolve(REPO, app.root);
    const configFile = path.isAbsolute(app.configFile) ? app.configFile : path.resolve(REPO, app.configFile);
    const summary = {
        app: app.name,
        appHead: git(root, ['rev-parse', '--short=10', 'HEAD']),
        libHead: git(path.join(root, 'lib/pkp'), ['rev-parse', '--short=10', 'HEAD']),
        migrationPresent: fs.existsSync(path.join(root, MIGRATION)),
        before: tableShape(app),
        modes: {},
    };
    if (summary.migrationPresent) {
        const src = fs.readFileSync(path.join(root, MIGRATION), 'utf8').split('\n');
        summary.insertGetIdLines = src.map((l, i) => (l.includes('insertGetId') ? `${i + 1}: ${l.trim()}` : null)).filter(Boolean);
    }
    for (const mode of ['plain', 'shim']) {
        if (!summary.migrationPresent) {
            summary.modes[mode] = 'absent';
            continue;
        }
        const env = {...process.env, PKP_CONFIG_FILE: configFile};
        delete env.PG_SHIM;
        delete env.FIX_ITEM2;
        if (mode === 'shim') env.PG_SHIM = '1';
        const r = spawnSync('php', [DRIVER], {cwd: root, env, encoding: 'utf8', timeout: 300_000, maxBuffer: 32 * 1024 * 1024});
        const out = `${r.stdout || ''}\n${r.stderr || ''}`;
        const sqlstate = (out.match(/SQLSTATE\[[^\]]+\][^\n]*/) || [null])[0];
        const frame = (out.match(/I12392_Funders\.php(?:\((\d+)\)|:(\d+))/) || []);
        let json = null;
        const start = (r.stdout || '').indexOf('{');
        if (start >= 0) {
            try {
                json = JSON.parse(r.stdout.slice(start));
            } catch {
                json = null;
            }
        }
        const res = {
            exit: r.status,
            sqlstate: sqlstate && sqlstate.slice(0, 400),
            migrationLine: frame[1] || frame[2] || null,
            firstErrorLine: (out.split('\n').find((l) => /error|exception|fatal/i.test(l)) || '').slice(0, 600),
            funders: json ? json.funders.length : null,
            straddleSubmissionFunderCount: json ? json.straddleSubmissionFunderCount : null,
            log: json ? json.log : null,
        };
        fs.writeFileSync(outFile(`u43i08g-${mode}.json`), JSON.stringify({...res, stdout: (r.stdout || '').slice(0, 200_000), stderr: (r.stderr || '').slice(0, 20_000)}, null, 2));
        summary.modes[mode] = res;
        log(app.name, mode, 'exit', r.status, res.sqlstate || '', 'line', res.migrationLine, 'funders', res.funders);
    }
    summary.after = tableShape(app);
    summary.rolledBack = JSON.stringify(summary.before) === JSON.stringify(summary.after);
    record('u43i08g-summary', summary);
    log(app.name, 'rolledBack', summary.rolledBack);
});
