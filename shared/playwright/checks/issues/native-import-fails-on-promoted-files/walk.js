// Issue report docs/issues/pkp-lib-12276-native-import-fails-on-promoted-files.md (pkp/pkp-lib#12276):
// the report's Steps to reproduce, walked through the screens on PKP's default test dataset (a
// dataset fleet, harness.md "Dataset fleets"), as the dataset's `dbarnes`, on `publicknowledge`.
// OJS and OMP (OPS has no screen that copies a file into a list the export carries).
//
//   1–3. submission 4 (OMP 3) › "Accept and Skip Review", files ticked as offered, "Record Decision"
//   4.   Native XML Plugin: export it, "Download Exported File"
//   5–6. "Import" the file: the copy, its "Draft Files"
//   7.   the original's "Submission" › "Submission Files": "Delete" the file (OMP chapter1.pdf)
//   8.   the copy's "Draft Files" again
//   9.   "Import" the same file again
// Besides the screens it reads the file's <submission_file> ids and source ids, and each submission's
// stored files (submission_files), to name what the screens show.
//
// The control (argument `nb`), for the fix trial: export and import a submission no file was ever
// copied in (OJS 8, OMP 10, both at the Submission stage); the copy must list the same files.
// OMP submission 3 has no editor assigned: dbarnes (Press editor) is offered its decisions unassigned.
// On stable-3_5_0 the same steps, labels and ids apply (walked 2026-12-08).
//
// Reset first:  npm run fleet-prep -- --feature issues-lt1208n --dataset 3 --reset
// Run (main):   PROBE_FEATURE=issues-lt1208n PROBE_AGENT=lt1208n node bin/probe.js ojs,omp shared/playwright/checks/issues/native-import-fails-on-promoted-files/walk.js [nb]
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 npm run fleet-prep -- --feature issues-lt1208n-3_5 --dataset 3 --reset
//               PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lt1208n-3_5 PROBE_AGENT=lt1208n node bin/probe.js ojs,omp shared/playwright/checks/issues/native-import-fails-on-promoted-files/walk.js
// Facts: .reports/<feature>/lt1208n/walk[-<run>]-<app>.json (nb-[<run>-]<app>.json for the control)
const {forEachApp, launch, signIn, record, sql} = require('../../../probe');
const L = require('./lib');

const MODE = process.argv[2] === 'nb' ? 'nb' : 'walk';
const S = {
    ojs: {id: 4, title: 'Computer Skill Requirements for New and Existing Teachers', file: 'Computer Skill Requirements', nb: {id: 8, title: 'Traditions and Trends in the Study of the Commons'}},
    omp: {id: 3, title: 'The Political Economy of Workplace Injury in Canada', file: 'chapter1.pdf', nb: {id: 10, title: 'Lost Tracks: Buffalo National Park'}},
};
const DRAFT = 'Draft Files';
const SUBMISSION_FILES = 'Submission Files';

const stored = (app, id) => sql(app, `SELECT submission_file_id || ' stage ' || file_stage || ' source ' || COALESCE(source_submission_file_id::text, '-') || COALESCE(' (of submission ' || (SELECT s.submission_id FROM submission_files s WHERE s.submission_file_id = f.source_submission_file_id) || ')', '') FROM submission_files f WHERE submission_id = ${Number(id)} ORDER BY 1`).split('\n').filter(Boolean);

forEachApp(async (app) => {
    const s = S[app.name];
    if (!s) return;
    const f = {app: app.name, line: app.line || 'main', mode: MODE};
    const {page, close} = await launch(app);
    page.setDefaultTimeout(L.T);
    const errs = L.scriptErrors(page);
    const w = L.watch(page);
    try {
        await signIn(page, 'dbarnes', {contextPath: app.contextPath});
        if (MODE === 'nb') {
            f.submission = s.nb.id;
            f.originalStored = stored(app, s.nb.id);
            await L.openWorkflow(page, app, s.nb.id, 'workflow_1');
            f.originalFiles = await L.tableRows(page, SUBMISSION_FILES);
            f.export = await L.exportOne(app, page, s.nb.title, 'nb-export');
            f.xmlFiles = L.xmlFiles(f.export.xml);
            delete f.export.xml;
            f.import = await L.importFile(app, page, f.export.file);
            await L.snap(page, 'nb-import-results');
            const copy = f.import.imported[0];
            if (copy) {
                await L.openWorkflow(page, app, copy.id, 'workflow_1');
                f.copyFiles = await L.tableRows(page, SUBMISSION_FILES);
                f.copyStored = stored(app, copy.id);
                await L.snap(page, 'nb-copy-submission-files');
            }
            return;
        }
        f.submission = s.id;
        // 2–3
        await L.openWorkflow(page, app, s.id);
        f.step2Buttons = await L.actionButtons(page);
        f.step3 = await L.pressDecision(page, 'Accept and Skip Review');
        if (f.step3.onWizard) {
            f.step3.wizard = await L.throughWizard(page, async (n) => { await L.snap(page, `step3-decision-page${n}`); });
        }
        await L.openWorkflow(page, app, s.id, 'workflow_4');
        f.step3Draft = await L.tableRows(page, DRAFT);
        await L.snap(page, 'step3-original-copyediting');
        f.step3Stored = stored(app, s.id);
        // 4
        f.step4 = await L.exportOne(app, page, s.title, 'export');
        f.xmlFiles = L.xmlFiles(f.step4.xml);
        delete f.step4.xml;
        // 5–6
        f.step5 = await L.importFile(app, page, f.step4.file);
        await L.snap(page, 'step5-import-results');
        const copy = f.step5.imported[0];
        f.copyId = copy ? copy.id : null;
        if (copy) {
            await L.openWorkflow(page, app, copy.id, 'workflow_4');
            f.step6Draft = await L.tableRows(page, DRAFT);
            await L.snap(page, 'step6-copy-copyediting');
            f.step6Stored = stored(app, copy.id);
        }
        // 7
        await L.openWorkflow(page, app, s.id, 'workflow_1');
        f.step7Before = await L.tableRows(page, SUBMISSION_FILES);
        f.step7 = await L.deleteFileRow(page, SUBMISSION_FILES, s.file).catch((e) => ({error: L.flat(e.message, 300)}));
        await L.snap(page, 'step7-original-submission-files');
        // 8
        if (copy) {
            await L.openWorkflow(page, app, copy.id, 'workflow_4');
            f.step8Draft = await L.tableRows(page, DRAFT);
            await L.snap(page, 'step8-copy-copyediting');
            f.step8Stored = stored(app, copy.id);
        }
        // 9
        f.step9 = await L.importFile(app, page, f.step4.file);
        await L.snap(page, 'step9-import-results');
        f.step9Constraint = /submission_files_source_submission_file_id_foreign/.test(f.step9.panel || '');
        f.submissionsAfter = sql(app, 'SELECT count(*) FROM submissions');
    } catch (e) {
        f.error = L.redact(String(e.message).slice(0, 400));
        await L.snap(page, `${MODE}-error`).catch(() => {});
    } finally {
        f.responses = w.seen;
        f.scriptErrors = errs;
        record(MODE, f);
        const sum = MODE === 'nb'
            ? `original ${JSON.stringify(f.originalFiles)} copy ${JSON.stringify(f.copyFiles)} stored ${JSON.stringify(f.copyStored)}`
            : `draft ${JSON.stringify(f.step3Draft)}; import1 ${JSON.stringify(f.step5 && f.step5.imported)}; copy draft before ${JSON.stringify(f.step6Draft)} after ${JSON.stringify(f.step8Draft)}; import2 ${JSON.stringify(f.step9 && f.step9.imported)} fk=${f.step9Constraint}`;
        console.log(`[${MODE}] ${app.name} ${f.line}: ${sum}${f.error ? ` ERROR ${f.error}` : ''}`);
        await close();
    }
});
