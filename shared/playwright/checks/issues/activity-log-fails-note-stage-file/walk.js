// Issue report docs/issues/pkp-lib-13731d-activity-log-fails-note-stage-file.md (pkp/pkp-lib#13731,
// part d): the report's Steps to reproduce, walked through the screens on PKP's default test dataset
// (a dataset fleet, harness.md "Dataset fleets"), as the dataset's manager `rvaca`, on `publicknowledge`.
//
//   1. sign in as rvaca
//   2. Tools › Import/Export › "Native XML Plugin"
//   3. export tab: tick OJS submission 4 (OMP 3, OPS 1), export, "Download Exported File"
//   4. the file's first <submission_file stage="…"> changed to stage="note" (the text editor's step)
//   5. "Import": upload the edited file, "Import"
//   6. the new submission's workflow (the address the Dashboard's "View" opens)
//   7. "Activity Log"; then, as the control, the same on the exported submission
// With the fix in (PROBE_RUN=fix) step 7 also presses the "note" file's upload line's download link,
// which must still be refused.
// Besides the screens it reads the imported files' stages in the database and the fleet's server log.
//
// `nb` as the argument runs the neighbour check alone: the Activity Log of the dataset's own
// submission (OJS 4, OMP 3, OPS 1) and its first upload line's download link, which must still
// hand over the file with the fix in.
//
// Reset first:  npm run fleet-prep -- --feature issues-lt1208i --dataset 2 --reset
// Run (main):   bin/app-lock.sh shared ojs,omp,ops -- env PROBE_FEATURE=issues-lt1208i PROBE_AGENT=lt1208i node bin/probe.js all shared/playwright/checks/issues/activity-log-fails-note-stage-file/walk.js
// Neighbour:    … node bin/probe.js all shared/playwright/checks/issues/activity-log-fails-note-stage-file/walk.js nb
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 npm run fleet-prep -- --feature issues-lt1208i-3_5 --dataset 2 --reset
//               PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lt1208i-3_5 PROBE_AGENT=lt1208i node bin/probe.js all shared/playwright/checks/issues/activity-log-fails-note-stage-file/walk.js
// Facts: .reports/<feature>/lt1208i/{facts,nb}[-<run>]-<app>.json
const fs = require('fs');
const {forEachApp, launch, signIn, record, sql, outFile, serverLog} = require('../../../probe');
const L = require('./lib');

const MODE = process.argv[2] === 'nb' ? 'nb' : 'walk';
const SUBMISSION = {
    ojs: {id: 4, title: 'Computer Skill Requirements for New and Existing Teachers'},
    omp: {id: 3, title: 'The Political Economy of Workplace Injury in Canada'},
    ops: {id: 1, title: 'The influence of lactation on the quantity and quality of cashmere production'},
};

const filesOf = (app, id) => sql(app, `SELECT sf.submission_file_id, sf.file_stage, coalesce(n.setting_value, '') FROM submission_files sf LEFT JOIN submission_file_settings n ON n.submission_file_id = sf.submission_file_id AND n.setting_name = 'name' AND n.locale = 'en' WHERE sf.submission_id = ${id} ORDER BY 1`)
    .split('\n').filter(Boolean).map((l) => { const [fid, stage, name] = l.split('|'); return {id: +fid, stage: +stage, name}; });

async function walk(app, page, w, errs, facts) {
    const S = SUBMISSION[app.name];
    const log = serverLog(app);
    // 1–2
    await signIn(page, 'rvaca');
    await L.openNative(app, page);
    facts.lastIdBefore = sql(app, 'SELECT max(submission_id) FROM submissions');
    // 3
    const ex = await L.exportOne(app, page, S.title);
    facts.export = {file: ex.file, stages: [...ex.xml.matchAll(/<submission_file\b[^>]*\bstage="([^"]*)"/g)].map((m) => m[1])};
    // 4: the first <submission_file …> element's stage becomes "note"
    const edited = ex.xml.replace(/(<submission_file\b[^>]*\bstage=")[^"]*(")/, '$1note$2');
    const f = outFile('edited.xml');
    fs.writeFileSync(f, edited);
    facts.editedStages = [...edited.matchAll(/<submission_file\b[^>]*\bstage="([^"]*)"/g)].map((m) => m[1]);
    // 5
    facts.import = await L.importFile(page, f);
    facts.importScreen = await L.snap(page, 'step5-import-results');
    const newId = sql(app, 'SELECT max(submission_id) FROM submissions');
    facts.newId = newId;
    if (newId === facts.lastIdBefore) { facts.stop = 'the import made no submission'; return; }
    facts.newFiles = filesOf(app, newId);
    const note = facts.newFiles.find((x) => x.stage === 3);
    facts.noteFile = note || null;
    // 6
    await L.openWorkflow(app, page, newId);
    facts.workflowScreen = await L.snap(page, 'step6-workflow');
    // 7
    const from = log.mark();
    const e0 = errs.length;
    const r = await L.openActivityLog(page, w);
    facts.activityLog = r.out || r;
    facts.activityLogScreen = await L.snap(page, 'step7-activity-log');
    facts.activityLogErrors = errs.slice(e0);
    if (process.env.PROBE_RUN === 'fix' && note && r.rows) {
        facts.noteDownload = await L.pressUploadDownload(page, r.rows, note.name, w);
        facts.noteDownloadScreen = await L.snap(page, 'step7-note-download');
    }
    facts.serverLog = log.since(from).map((l) => L.flat(l, 300)).slice(0, 10);
    // Control: the exported submission's own log
    const from2 = log.mark();
    await L.openWorkflow(app, page, S.id);
    const c = await L.openActivityLog(page, w);
    facts.control = {id: S.id, ...(c.out || c)};
    facts.controlScreen = await L.snap(page, 'control-activity-log');
    facts.controlServerLog = log.since(from2).map((l) => L.flat(l, 300)).slice(0, 10);
}

async function neighbour(app, page, w, errs, facts) {
    const S = SUBMISSION[app.name];
    const log = serverLog(app);
    await signIn(page, 'rvaca');
    facts.files = filesOf(app, S.id);
    const from = log.mark();
    await L.openWorkflow(app, page, S.id);
    const r = await L.openActivityLog(page, w);
    facts.activityLog = r.out || r;
    const name = (facts.files[0] || {}).name;
    facts.fileName = name;
    if (r.rows && name) facts.download = await L.pressUploadDownload(page, r.rows, name, w);
    facts.screen = await L.snap(page, 'nb-activity-log');
    facts.serverLog = log.since(from).map((l) => L.flat(l, 300)).slice(0, 10);
}

forEachApp(async (app) => {
    const facts = {app: app.name, line: app.line || 'main', mode: MODE, run: process.env.PROBE_RUN || null};
    const {page, close} = await launch(app);
    page.setDefaultTimeout(20_000);
    const errs = L.scriptErrors(page);
    const w = L.watch(page);
    try {
        await (MODE === 'nb' ? neighbour : walk)(app, page, w, errs, facts);
    } catch (e) {
        facts.error = L.flat(e.stack, 900);
        await L.snap(page, 'error').catch(() => {});
    } finally {
        w.stop();
        facts.scriptErrors = errs;
        facts.responses = w.seen;
        record(MODE === 'nb' ? 'nb' : 'facts', facts);
        console.log(`[${MODE}] ${app.name}`, JSON.stringify(facts, null, 1).slice(0, 6000));
        await close();
    }
});
