// Issue report docs/issues/2026-09-27-pkp-lib-13288.md (U36 A23): revising a file in the upload
// wizard, a second pick on step 1 ("Change File") and then "Cancel" leave the first pick as the
// file. Walked through the screens on PKP's default test dataset (a dataset fleet, harness.md
// "Dataset fleets"), context `publicknowledge`, as `dbarnes`. The kit builds nothing.
// (cancel-picks.js beside it is the sync's older check on a scratch journal; it stays as it is.)
//
// MODE=walk (default), the report's Steps:
//   "Submission Files" (OJS submission 4, OMP submission 3):
//     1 sign in as dbarnes; 2 open the workflow, read "Submission Files"; 3 "Upload";
//     4 choose the submission's file under "If you are uploading a revision…";
//     5 "Upload File" u36ir1208d-one.pdf; 6 "Change File" u36ir1208d-two.pdf; 7 "Cancel";
//     8 reload: "Submission Files", the file's "More Information" > "History", "Activity Log".
//   A galley's "Change File" (OJS submission 1, version 2's galley "PDF Version 2"; OPS preprint 1, "PDF"):
//     the workflow's "Galleys", the row's "More Actions" > "Change File", steps 5 to 7, reload,
//     the galley's "More Information" > "History".
// MODE=published (OJS): the galley path on the published version 1's "PDF" of submission 1, then the
//   article's galley download as a reader who is not signed in (which file readers get after the cancel).
// MODE=nb, the neighbour alone (the same files and galleys): one wizard revises the file with
//   u36ir1208d-one.pdf and "Complete"s; a second wizard revises it with u36ir1208d-two.pdf and
//   "Cancel"s. The file must read u36ir1208d-one.pdf afterwards: a cancel goes back only to the
//   state its own wizard replaced, never past a completed revision. (It also covers a single pick
//   then "Cancel", the report's control.)
// Each mode records, per path, the file as stored before and after, the wizard's requests and the
// server log's warnings and errors; `verdict` says whether the file is back as expected.
//
// Reset first:  npm run fleet-prep -- --feature <feature> --dataset <n> --reset
// Run (main):   bin/app-lock.sh shared ojs,omp,ops -- env PROBE_FEATURE=<feature> PROBE_AGENT=<agent> node bin/probe.js all shared/playwright/checks/sync/pkp-lib-13288/walk.js
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=<feature>-3_5 PROBE_AGENT=<agent> node bin/probe.js all shared/playwright/checks/sync/pkp-lib-13288/walk.js
// MODE=nb in front for the neighbour, after its own reset. Facts: .reports/<feature>/<agent>/a23-facts[-<run>]-<app>.json
const {forEachApp, launch, signIn, screen, shot, record, idle, serverLog, sql} = require('../../../probe');
const L = require('./lib');

const MODE = process.env.MODE || 'walk';
const TAG = 'u36ir1208d';

// Per app, the paths it has: the "Submission Files" list and/or a galley.
const CASES = MODE === 'published'
    // The published version's galley (OJS submission 1, version 1, "PDF"): the galley path's steps, then what a
    // reader who is not signed in downloads from the article's galley link.
    ? {ojs: {galley: {submissionId: 1, label: 'PDF', published: true}}}
    : {
        ojs: {files: {submissionId: 4}, galley: {submissionId: 1, label: 'PDF Version 2'}},
        omp: {files: {submissionId: 3, row: 'chapter1.pdf'}},
        ops: {galley: {submissionId: 1, label: 'PDF'}},
    };

forEachApp(async (app) => {
    const fact = (k, v) => { record('a23-facts', {[k]: v}, {merge: true}); console.log('[a23]', app.name, MODE, k, JSON.stringify(v).slice(0, 1500)); };
    const step = async (k, fn) => {
        try { return await fn(); } catch (e) {
            fact(`${k}-FAILED`, String(e.stack || e).split('\n').slice(0, 5).join(' | '));
            return null;
        }
    };
    const cases = CASES[app.name];
    if (!cases) return;
    const files = L.twoFiles(TAG);
    const {page} = await launch(app);
    const dialogs = [];
    page.on('dialog', (d) => { dialogs.push(`${d.type()}: ${d.message()}`); d.accept().catch(() => {}); });
    const requests = L.watchWizard(page);
    const slog = serverLog(app);
    const logMark = slog.mark();
    await signIn(page, 'dbarnes');                                                                   // 1

    // Steps 5 to 7 in the open wizard (walk), or the neighbour's two wizards (nb); `open` opens a wizard on the file.
    const throughWizard = async (k, open, choose) => {
        if (MODE === 'walk' || MODE === 'published') {
            fact(`${k}-step1-open`, await step(`${k}-step1-open`, () => L.stepOne(page)));
            if (choose) await step(`${k}-choose`, () => choose());                                     // 4
            fact(`${k}-upload-one`, await step(`${k}-upload-one`, () => L.pick(page, files.one)));     // 5
            fact(`${k}-upload-two`, await step(`${k}-upload-two`, () => L.pick(page, files.two)));     // 6
            fact(`${k}-step1-two-picks`, await step(`${k}-step1-two-picks`, () => L.stepOne(page)));
            record(`a23-${k}-step1-two-picks`, await screen(page));
            await shot(page, `a23-${k}-step1-two-picks`);
            fact(`${k}-cancel`, await step(`${k}-cancel`, () => L.cancel(page)));                      // 7
            return;
        }
        if (choose) await step(`${k}-choose`, () => choose());
        fact(`${k}-nb-upload-one`, await step(`${k}-nb-upload-one`, () => L.pick(page, files.one)));
        fact(`${k}-nb-finish`, await step(`${k}-nb-finish`, () => L.finish(page)));
        await step(`${k}-nb-reopen`, open);
        if (choose) await step(`${k}-nb-choose-again`, () => choose(files.one.name)); // the file now goes by the completed upload's name
        fact(`${k}-nb-step1-reopened`, await step(`${k}-nb-step1-reopened`, () => L.stepOne(page)));
        fact(`${k}-nb-upload-two`, await step(`${k}-nb-upload-two`, () => L.pick(page, files.two)));
        fact(`${k}-nb-cancel`, await step(`${k}-nb-cancel`, () => L.cancel(page)));
    };

    const verdict = (k, before, after) => {
        const expectedName = MODE !== 'nb' ? before && before.name : files.one.name;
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
        await L.openWorkflow(page, app, c.submissionId);                                             // 2
        fact('files-list-before', await step('files-list-before', () => L.listRows(page)));
        const open = async () => {                                                                   // 3
            await L.uploadButton(page).click();
            await L.uploadBox(page).waitFor({state: 'attached', timeout: L.T});
            await idle(page);
        };
        await step('files-open-wizard', open);
        const choose = async (name = rowText) => {                                                   // 4
            const s = L.wizard(page).locator('select[id^="revisedFileId"]');
            const options = await s.locator('option').allInnerTexts();
            const idx = options.findIndex((t) => t.includes(name));
            if (idx < 0) throw new Error(`no revision option for ${name}: ${options.join(' / ')}`);
            await s.selectOption({index: idx});
        };
        await throughWizard('files', open, choose);
        await L.sleep(800);
        await page.reload(); await idle(page);                                                       // 8
        const after = L.storedFile(app, sfId);
        const listAfter = await step('files-list-after', () => L.listRows(page));
        fact('files-list-after', listAfter);
        record(`a23-${MODE}-files-list-after`, await screen(page));
        await shot(page, `a23-${MODE}-files-list-after`);
        const shownName = after && after.name;
        fact('files-history', await step('files-history', async () => {
            await L.fileMoreInformation(page, 'Submission Files', shownName);
            return L.readInformationCenter(page);
        }));
        fact('files-activity-log', await step('files-activity-log', () => L.readActivityLog(page)));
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
        await L.openWorkflow(page, app, c.submissionId, menuKey);                                    // 2
        fact('galley-rows-before', await step('galley-rows-before', () => L.galleyRows(page)));
        const open = async () => {                                                                   // 3
            await L.galleyAction(page, c.label, 'Change File');
            await L.uploadBox(page).waitFor({state: 'attached', timeout: L.T});
            await idle(page);
        };
        await step('galley-open-wizard', open);
        await throughWizard('galley', open, null);
        await L.sleep(800);
        await page.reload(); await idle(page);                                                       // 5
        const after = L.storedFile(app, sfId);
        fact('galley-rows-after', await step('galley-rows-after', () => L.galleyRows(page)));
        fact('galley-history', await step('galley-history', async () => {
            await L.galleyAction(page, c.label, 'More Information');
            return L.readInformationCenter(page);
        }));
        record(`a23-${MODE}-galley-after`, await screen(page));
        await shot(page, `a23-${MODE}-galley-after`);
        fact('galley-stored-after', after);
        fact('galley-log-lines', L.logLines(app, sfId, logFrom));
        verdict('galley', before, after);
        if (c.published) {
            const galleyId = Number(sql(app, `select galley_id from publication_galleys where submission_file_id = ${sfId}`));
            const r = await fetch(app.url(`/index.php/${app.contextPath}/article/download/${c.submissionId}/${galleyId}`), {redirect: 'follow'});
            fact('reader-download', {galleyId, status: r.status, disposition: r.headers.get('content-disposition')});
        }
    }

    fact('requests', requests);
    fact('dialogs', dialogs);
    fact('server-log', slog.since(logMark));
});
