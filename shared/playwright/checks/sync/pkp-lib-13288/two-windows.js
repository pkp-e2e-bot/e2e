// Issue report docs/issues/2026-09-27-pkp-lib-13288-two-windows-cancel-fails.md (U36 A24): one file
// revised in the upload wizard in two windows of the same browser, then both cancelled. Walked through
// the screens on PKP's default test dataset (a dataset fleet, harness.md "Dataset fleets"), context
// `publicknowledge`, as `dbarnes`, two tabs of one browser (one sign-in). The kit builds nothing.
// (cancel-picks.js beside it is the sync's older check on a scratch journal; walk.js is U36 A23's.)
//
// Paths, per app:
//   "Submission Files" (OJS submission 4, OMP submission 3): window A opens the workflow, "Upload",
//     chooses the file under "If you are uploading a revision…", "Upload File" u36ir1208e-a.pdf;
//     window B opens the same workflow, "Upload", chooses the file (now named u36ir1208e-a.pdf),
//     "Upload File" u36ir1208e-b.pdf.
//   A galley's "Change File" (OJS submission 1, latest version's galley "PDF Version 2"; OPS preprint 1,
//     "PDF"): the same through the galley's "More Actions" > "Change File" in each window.
// Then, by MODE:
//   MODE=walk (default), the report's Steps: "Cancel" in B, then "Cancel" in A.
//   MODE=rev  the other order: "Cancel" in A, then in B.
//   (A "Cancel" that leaves its window open is pressed once more and recorded.)
//   MODE=nb   the neighbour alone: A uploads u36ir1208e-a.pdf and "Complete"s while B's wizard is open
//     on the file; B then uploads u36ir1208e-b.pdf and "Cancel"s. The file must read u36ir1208e-a.pdf:
//     a cancel takes back only its own upload, never a completed revision.
// After the cancels: reload, the list, the file's "More Information" > "History", the "Activity Log",
// the stored row. `<path>-verdict` says whether the file is as expected (walk/rev: the original;
// nb: u36ir1208e-a.pdf).
//
// Reset first:  npm run fleet-prep -- --feature <feature> --dataset <n> --reset
// Run (main):   bin/app-lock.sh shared ojs,omp,ops -- env PROBE_FEATURE=<feature> PROBE_AGENT=<agent> [MODE=rev|nb] node bin/probe.js all shared/playwright/checks/sync/pkp-lib-13288/two-windows.js
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=<feature>-3_5 PROBE_AGENT=<agent> node bin/probe.js all shared/playwright/checks/sync/pkp-lib-13288/two-windows.js
// Facts: .reports/<feature>/<agent>/a24-facts[-<run>]-<app>.json
const {forEachApp, launch, signIn, screen, shot, record, idle, serverLog, sql} = require('../../../probe');
const L = require('./two-windows-lib');

const MODE = process.env.MODE || 'walk';
const TAG = 'u36ir1208e';

const CASES = {
    ojs: {files: {submissionId: 4}, galley: {submissionId: 1, label: 'PDF Version 2'}},
    omp: {files: {submissionId: 3, row: 'chapter1.pdf'}},
    ops: {galley: {submissionId: 1, label: 'PDF'}},
};

forEachApp(async (app) => {
    const fact = (k, v) => { record('a24-facts', {[k]: v}, {merge: true}); console.log('[a24]', app.name, MODE, k, JSON.stringify(v === undefined ? null : v).slice(0, 1500)); };
    const step = async (k, fn) => {
        try { return await fn(); } catch (e) {
            fact(`${k}-FAILED`, String(e.stack || e).split('\n').slice(0, 5).join(' | '));
            return null;
        }
    };
    const cases = CASES[app.name];
    const files = L.twoFiles(TAG, 'a', 'b');
    const {context, page: pageA} = await launch(app);
    // A loaded machine serves a page in 20 s or more: wait longer than the kit's defaults.
    const patient = (p) => { p.setDefaultTimeout(90_000); p.setDefaultNavigationTimeout(180_000); };
    patient(pageA);
    const reqA = L.watchWizard(pageA);
    const slog = serverLog(app);
    const logMark = slog.mark();
    await signIn(pageA, 'dbarnes');
    const pageB = await context.newPage();
    patient(pageB);
    const reqB = L.watchWizard(pageB);

    // Cancel in one window; a window left open gets one more press, recorded.
    const cancelIn = async (k, page) => {
        const first = await step(`${k}-cancel`, () => L.cancel(page));
        fact(`${k}-cancel`, first);
        if (first && !first.closed) {
            record(`a24-${MODE}-${k}-open-after-cancel`, await screen(page));
            await shot(page, `a24-${MODE}-${k}-open-after-cancel`);
            fact(`${k}-cancel-again`, await step(`${k}-cancel-again`, () => L.cancel(page, {timeout: 5000})));
        }
    };

    const run = async (k, open, choose, originalName) => {
        // Window A
        await step(`${k}-A-open`, () => open(pageA));
        if (choose) await step(`${k}-A-choose`, () => choose(pageA, originalName));
        fact(`${k}-A-upload`, await step(`${k}-A-upload`, () => L.pick(pageA, files.one)));
        if (MODE === 'nb') {
            // B's wizard opens before A completes; B uploads after.
            await step(`${k}-B-open`, () => open(pageB));
            fact(`${k}-A-complete`, await step(`${k}-A-complete`, () => L.finish(pageA)));
            if (choose) await step(`${k}-B-choose`, () => choose(pageB, files.one.name));
            fact(`${k}-B-step1`, await step(`${k}-B-step1`, () => L.stepOne(pageB)));
            fact(`${k}-B-upload`, await step(`${k}-B-upload`, () => L.pick(pageB, files.two)));
            await cancelIn(`${k}-B`, pageB);
            return;
        }
        // Window B
        await step(`${k}-B-open`, () => open(pageB));
        if (choose) await step(`${k}-B-choose`, () => choose(pageB, files.one.name));
        fact(`${k}-B-step1`, await step(`${k}-B-step1`, () => L.stepOne(pageB)));
        fact(`${k}-B-upload`, await step(`${k}-B-upload`, () => L.pick(pageB, files.two)));
        record(`a24-${MODE}-${k}-two-windows`, await screen(pageB));
        if (MODE === 'rev') {
            await cancelIn(`${k}-A`, pageA);
            await cancelIn(`${k}-B`, pageB);
        } else {
            await cancelIn(`${k}-B`, pageB);
            await cancelIn(`${k}-A`, pageA);
        }
    };

    const verdict = (k, before, after) => {
        const expectedName = MODE === 'nb' ? files.one.name : before && before.name;
        fact(`${k}-verdict`, {expectedName, afterName: after && after.name, afterUploader: after && after.uploader,
            back: !!(before && after && after.name === expectedName && (MODE === 'nb' || (after.fileId === before.fileId && after.uploader === before.uploader)))});
    };

    if (cases.files) {
        const c = cases.files;
        const sfId = Number(sql(app, `select min(submission_file_id) from submission_files where submission_id = ${c.submissionId} and file_stage = 2`));
        const before = L.storedFile(app, sfId);
        fact('files-stored-before', before);
        const logFrom = L.lastLogId(app);
        const rowText = c.row || before.name;
        const open = async (page) => {
            await L.openWorkflow(page, app, c.submissionId);
            fact(`files-list-at-open-${page === pageA ? 'A' : 'B'}`, await L.listRows(page));
            await L.uploadButton(page).click();
            await L.uploadBox(page).waitFor({state: 'attached', timeout: L.T});
            await idle(page);
        };
        const choose = async (page, name) => {
            const s = L.wizard(page).locator('select[id^="revisedFileId"]');
            const options = await s.locator('option').allInnerTexts();
            const idx = options.findIndex((t) => t.includes(name));
            if (idx < 0) throw new Error(`no revision option for ${name}: ${options.join(' / ')}`);
            await s.selectOption({index: idx});
        };
        await run('files', open, choose, rowText);
        await L.sleep(800);
        await pageA.reload({waitUntil: 'domcontentloaded'}).catch((e) => fact('reload-slow', String(e).slice(0, 200))); await idle(pageA);
        const after = L.storedFile(app, sfId);
        fact('files-list-after', await step('files-list-after', () => L.listRows(pageA)));
        record(`a24-${MODE}-files-list-after`, await screen(pageA));
        await shot(pageA, `a24-${MODE}-files-list-after`);
        fact('files-history', await step('files-history', async () => {
            await L.fileMoreInformation(pageA, 'Submission Files', after.name);
            return L.readInformationCenter(pageA);
        }));
        fact('files-activity-log', await step('files-activity-log', () => L.readActivityLog(pageA)));
        fact('files-stored-after', after);
        fact('files-log-lines', L.logLines(app, sfId, logFrom));
        verdict('files', before, after);
    }

    if (cases.galley) {
        const c = cases.galley;
        const g = sql(app, `select g.submission_file_id, g.publication_id from publication_galleys g join publications p on p.publication_id = g.publication_id
            where p.submission_id = ${c.submissionId} and g.label = '${c.label}' order by g.publication_id desc limit 1`).split('|');
        const sfId = Number(g[0]);
        const menuKey = app.line === 'stable-3_5_0' ? 'publication_galleys' : `publication_${g[1]}_galleys`;
        const before = L.storedFile(app, sfId);
        fact('galley-stored-before', {publicationId: Number(g[1]), ...before});
        const logFrom = L.lastLogId(app);
        const open = async (page) => {
            await L.openWorkflow(page, app, c.submissionId, menuKey);
            fact(`galley-rows-at-open-${page === pageA ? 'A' : 'B'}`, await L.galleyRows(page));
            await L.galleyAction(page, c.label, 'Change File');
            await L.uploadBox(page).waitFor({state: 'attached', timeout: L.T});
            await idle(page);
        };
        await run('galley', open, null, null);
        await L.sleep(800);
        await pageA.reload({waitUntil: 'domcontentloaded'}).catch((e) => fact('reload-slow', String(e).slice(0, 200))); await idle(pageA);
        const after = L.storedFile(app, sfId);
        fact('galley-rows-after', await step('galley-rows-after', () => L.galleyRows(pageA)));
        fact('galley-history', await step('galley-history', async () => {
            await L.galleyAction(pageA, c.label, 'More Information');
            return L.readInformationCenter(pageA);
        }));
        record(`a24-${MODE}-galley-after`, await screen(pageA));
        await shot(pageA, `a24-${MODE}-galley-after`);
        fact('galley-stored-after', after);
        fact('galley-log-lines', L.logLines(app, sfId, logFrom));
        verdict('galley', before, after);
    }

    fact('requests-A', reqA);
    fact('requests-B', reqB);
    fact('server-log', slog.since(logMark));
});
