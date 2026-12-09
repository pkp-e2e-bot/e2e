// Issue report pkp-lib-9085 (docs/issues/pkp-lib-9085-upgrade-runs-out-of-memory.md): upgrading a 3.3
// install whose event log holds a few hundred thousand "file edited" entries to 3.4 or later stops
// with PHP's "Allowed memory size of 134217728 bytes exhausted" under a 128M memory_limit, in
// the 3.4 migration I8933_EventLogLocalized, and leaves a database the upgrade cannot resume from.
// The Steps, per app:
//   precondition: the stable-3_3_0 default dataset install, its event log grown to IR_N (300000)
//     "file edited" entries by copying the dataset's own with their settings (lib.js growEventLog:
//     a size no screen makes in a walk);
//   1. the code replaced with the line's checkout, the install's config.inc.php kept (the dataset
//      fleet's config, the dataset's own config.inc.php);
//   2. php -d memory_limit=128M tools/upgrade.php upgrade (php.ini-production's limit; Debian's CLI has none);
//   3. when step 2 fails: the same command again with memory_limit -1 (what the issue's thread
//      advises), and the journal's home page opened.
// IR_MODE=nb is the neighbour check, which runs alone: the dataset as shipped (its few entries,
// some carrying both a "name" and an "originalFileName"), upgraded at 128M, and what the migrations
// leave in the event log: the entries kept, the file-name settings renamed to one "filename" per
// entry, the decisions given an "editorName". Fix in and fix out must read the same.
//
// Before each run reset the fleet (it writes the fleet's config; the script reloads the 3.3 dump
// itself), then run under the slot's lock on the app checkouts:
//   PKP_E2E_DATASET_BRANCH=stable-3_3_0 npm run fleet-prep -- --feature issues-lr1209i --dataset 5 --reset
//   bin/app-lock.sh shared ojs,omp,ops -- env PROBE_FEATURE=issues-lr1209i PROBE_AGENT=lr1209i \
//     node bin/probe.js all shared/playwright/checks/issues/upgrade-runs-out-of-memory/walk.js
// On 3.5: PKP_E2E_LINE=stable-3_5_0 in front of both, PROBE_FEATURE=issues-lr1209i-3_5 PROBE_RUN=r35.
// The fix trial: PROBE_RUN=fix (walk), nb-in and nb-out (IR_MODE=nb), harness.md "Trying a fix".
// Two fixes beside this script: pr-9096.diff (pkp/pkp-lib#9096 cut to renameSettings() and I7245,
// applied to the three apps; it deletes event log entries in the neighbour check) and the
// recommended fix-ojs.diff, fix-omp.diff, fix-ops.diff (each applied to its own app).
// Records: walk[-<run>]-<app> or nb[-<run>]-<app>, the upgrade logs beside them.
const {forEachApp, launch, idle, screen, record, outFile} = require('../../../probe');
const L = require('./lib');

const MODE = process.env.IR_MODE === 'nb' ? 'nb' : 'walk';
const RUN = process.env.PROBE_RUN || 'main';
const N = Number(process.env.IR_N || 300000);
const log = (...a) => console.log('[lr1209i]', new Date().toISOString().slice(11, 19), ...a);

/** What the event log holds of the entries the migrations rewrite (nb mode, before and after). */
function eventLogState(f) {
    const q = (sql) => require('../../../dataset').query(f, sql);
    const types = {fileUploaded: 0x50000001, fileRevised: 0x50000008, fileEdited: 0x50000010, decision: 0x30000003, recommendation: 0x30000004};
    const out = {entries: Number(q('SELECT count(*) FROM event_log')[0][0])};
    for (const [name, type] of Object.entries(types)) {
        const rows = q(`SELECT s.setting_name, count(*) FROM event_log_settings s JOIN event_log e ON e.log_id = s.log_id WHERE e.event_type = ${type} AND s.setting_name IN ('name', 'originalFileName', 'filename', 'editorName') GROUP BY 1 ORDER BY 1`);
        out[name] = {entries: Number(q(`SELECT count(*) FROM event_log WHERE event_type = ${type}`)[0][0]), ...Object.fromEntries(rows.map(([k, v]) => [k, Number(v)]))};
    }
    // a file entry left with two file names, or none (the rename keeps exactly one "filename")
    out.fileEntriesWithoutOneFilename = Number(
        q(`SELECT count(*) FROM event_log e WHERE e.event_type IN (${0x50000008}, ${0x50000010}) AND (SELECT count(*) FROM event_log_settings s WHERE s.log_id = e.log_id AND s.setting_name IN ('name', 'originalFileName', 'filename')) <> 1`)[0][0],
    );
    return out;
}

/** The context's home page, as a reader opens it after the upgrade. */
async function home(app, label) {
    const b = await launch(app);
    try {
        const resp = await b.page.goto(app.url(`/index.php/${app.contextPath}`)).catch((e) => ({error: e.message}));
        await idle(b.page).catch(() => {});
        const s = await screen(b.page).catch((e) => ({error: e.message}));
        record(`${label}-home`, s);
        return {status: resp && typeof resp.status === 'function' ? resp.status() : resp && resp.error, title: await b.page.title(), text: String(await b.page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300)};
    } finally {
        await b.close();
    }
}

forEachApp(async (app) => {
    const f = L.fleet33(app.name, app.dataset);
    const label = `${MODE}${RUN === 'main' ? '' : `-${RUN}`}-${app.name}`;
    const result = {app: app.name, mode: MODE, run: RUN, line: f.line, db: f.db};
    result.loaded = L.load33(f);
    log(app.name, 'loaded the 3.3 dataset', result.loaded);
    if (MODE === 'walk') {
        result.before = L.growEventLog(f, N);
        log(app.name, 'event log grown', result.before);
        result.upgrade = L.upgrade(f, {memoryLimit: '128M', logFile: outFile(`${label}-upgrade.log`)});
        log(app.name, 'upgrade at 128M', result.upgrade.exit, result.upgrade.lastMigration, result.upgrade.fatal || result.upgrade.success);
        if (result.upgrade.exit !== 0 || !result.upgrade.success) {
            result.rerun = L.upgrade(f, {memoryLimit: '-1', logFile: outFile(`${label}-rerun.log`)});
            const err = require('fs').readFileSync(outFile(`${label}-rerun.log`), 'utf8').split('\n').filter((l) => /ERROR|pre-flight|Fatal/.test(l));
            result.rerun.errors = err.slice(0, 4);
            log(app.name, 'rerun at -1', result.rerun.exit, result.rerun.errors);
        }
        result.after = L.counts(f);
    } else {
        result.before = eventLogState(f);
        result.upgrade = L.upgrade(f, {memoryLimit: '128M', logFile: outFile(`${label}-upgrade.log`)});
        log(app.name, 'upgrade at 128M', result.upgrade.exit, result.upgrade.success || result.upgrade.fatal);
        result.after = eventLogState(f);
    }
    result.home = await home(app, label);
    log(app.name, 'home', result.home.status, result.home.title);
    record(label, result);
});
