// Issue report docs/issues/pkp-lib-13286-revision-upload-cancel-keeps-new-file.md (pkp/pkp-lib#13286):
// "Cancel" in the upload wizard after a revision upload leaves the new upload as the file when the
// file's name was last set by someone other than its uploader (OJS, OMP), and on an OPS galley
// whose name carries an empty French name. Walked through the screens on PKP's default test dataset
// (a dataset fleet, harness.md "Dataset fleets"), context `publicknowledge`, as `dbarnes`. The kit
// builds nothing.
//
// MODE=walk (default), the report's Steps:
//   A file renamed by an editor (OJS submission 4, OMP submission 3 "chapter1.pdf"):
//     1 sign in as dbarnes; 2 open the workflow, "Submission Files"; 3 the file's "More Actions" >
//     "Update File Details" (main) / "Edit" (3.5), name "lr13x renamed.pdf", "Save"; 4 "Upload";
//     5 choose "lr13x renamed.pdf" as the file revised; 6 "Upload File" lr13x-revision.pdf;
//     7 "Cancel" (pressed once more when the window stays open); 8 reload: the list, "More Information".
//   A preprint's galley (OPS preprint 1, "PDF"), no rename: "Publication" > "Galleys", "Change File",
//     "Upload File" lr13x-revision.pdf, "Cancel", reload, the galley's "More Information".
// MODE=nb, the neighbour alone: the files path without step 3 (OJS, OMP), and OJS submission 1's
//   galley "PDF Version 2" through "Change File": "Cancel" must put the author's file back, with
//   the fix in and out.
// Each mode records per path the file as stored before and after, the wizard's requests, the
// server log's warnings and errors, and `verdict` (whether the file is back as expected and the
// cancelled upload's file removed).
//
// Reset first:  npm run fleet-prep -- --feature <feature> --dataset <n> --reset
// Run (main):   bin/app-lock.sh shared ojs,omp,ops -- env PROBE_FEATURE=<feature> PROBE_AGENT=<agent> node bin/probe.js all shared/playwright/checks/issues/revision-upload-cancel-keeps-new-file/walk.js
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=<feature>-3_5 PROBE_AGENT=<agent> node bin/probe.js all shared/playwright/checks/issues/revision-upload-cancel-keeps-new-file/walk.js
// MODE=nb in front for the neighbour, after its own reset. Facts: .reports/<feature>/<agent>/facts[-<run>]-<app>.json
const {forEachApp, launch, signIn, screen, shot, record, idle, serverLog, sql} = require('../../../probe');
const L = require('./lib');

const MODE = process.env.MODE || 'walk';
const TAG = 'lr13x';
const RENAMED = 'lr13x renamed.pdf';

const CASES = MODE === 'nb'
    ? {
        ojs: {files: {submissionId: 4}, galley: {submissionId: 1, label: 'PDF Version 2'}},
        omp: {files: {submissionId: 3, row: 'chapter1.pdf'}},
    }
    : {
        ojs: {files: {submissionId: 4, rename: true}},
        omp: {files: {submissionId: 3, row: 'chapter1.pdf', rename: true}},
        ops: {galley: {submissionId: 1, label: 'PDF'}},
    };

forEachApp(async (app) => {
    const fact = (k, v) => { record('facts', {[k]: v}, {merge: true}); console.log('[lr13]', app.name, MODE, k, JSON.stringify(v).slice(0, 1500)); };
    const step = async (k, fn) => {
        try { return await fn(); } catch (e) {
            fact(`${k}-FAILED`, String(e.stack || e).split('\n').slice(0, 5).join(' | '));
            return null;
        }
    };
    const cases = CASES[app.name];
    if (!cases) return;
    const file = L.onePdf(TAG, 'lr13x-revision.pdf');
    const {page} = await launch(app);
    const dialogs = [];
    page.on('dialog', (d) => { dialogs.push(`${d.type()}: ${d.message()}`); d.accept().catch(() => {}); });
    const requests = L.watchWizard(page);
    const slog = serverLog(app);
    const logMark = slog.mark();
    await signIn(page, 'dbarnes');                                                                   // 1

    // Upload in the open wizard, then "Cancel" (once more when the window stays open).
    const uploadAndCancel = async (k) => {
        fact(`${k}-step1-open`, await step(`${k}-step1-open`, () => L.stepOne(page)));
        const uploaded = await step(`${k}-upload`, () => L.pick(page, file));
        fact(`${k}-upload`, uploaded);
        record(`${k}-${MODE}-step1-uploaded`, await screen(page));
        const first = await step(`${k}-cancel`, () => L.cancelOnce(page));
        fact(`${k}-cancel`, first);
        if (first && !first.closed) {
            record(`${k}-${MODE}-after-cancel`, await screen(page));
            await shot(page, `${k}-${MODE}-after-cancel`);
            fact(`${k}-cancel-again`, await step(`${k}-cancel-again`, () => L.cancelOnce(page)));
        }
        return uploaded;
    };

    const verdict = (k, before, after, expectedName, uploaded) => {
        const newFileId = uploaded && uploaded.fileId ? Number(uploaded.fileId) : null;
        const leftOnDisk = newFileId ? Number(sql(app, `select count(*) from files where file_id = ${newFileId}`)) : null;
        fact(`${k}-verdict`, {expectedName, expectedFileId: before && before.fileId, expectedUploader: before && before.uploader,
            after, cancelledFileId: newFileId, cancelledFileRowLeft: leftOnDisk,
            back: !!(before && after && after.name === expectedName && after.fileId === before.fileId && after.uploader === before.uploader && !leftOnDisk)});
    };

    if (cases.files) {
        const c = cases.files;
        const sfId = Number(sql(app, `select min(submission_file_id) from submission_files where submission_id = ${c.submissionId} and file_stage = 2`));
        const initial = L.storedFile(app, sfId);
        fact('files-stored-initial', initial);
        const logFrom = L.lastLogId(app);
        await L.openWorkflow(page, app, c.submissionId);                                             // 2
        fact('files-list-initial', await step('files-list-initial', () => L.listRows(page)));
        let rowText = c.row || initial.name;
        if (c.rename) {                                                                              // 3
            fact('files-rename', await step('files-rename', () => L.renameFile(page, 'Submission Files', rowText, RENAMED)));
            rowText = RENAMED;
            fact('files-list-renamed', await step('files-list-renamed', () => L.listRows(page)));
        }
        const before = L.storedFile(app, sfId);
        fact('files-stored-before-upload', before);
        fact('files-log-before-upload', L.logLines(app, sfId, 0));
        await step('files-open-wizard', async () => {                                                // 4
            await L.uploadButton(page).click();
            await L.uploadBox(page).waitFor({state: 'attached', timeout: L.T});
            await idle(page);
        });
        await step('files-choose', async () => {                                                     // 5
            const s = L.wizard(page).locator('select[id^="revisedFileId"]');
            const options = await s.locator('option').allInnerTexts();
            const idx = options.findIndex((t) => t.includes(rowText));
            if (idx < 0) throw new Error(`no revision option for ${rowText}: ${options.join(' / ')}`);
            await s.selectOption({index: idx});
        });
        const uploaded = await uploadAndCancel('files');                                             // 6, 7
        await L.sleep(800);
        await page.reload(); await idle(page);                                                       // 8
        const after = L.storedFile(app, sfId);
        fact('files-list-after', await step('files-list-after', () => L.listRows(page)));
        record(`files-${MODE}-list-after`, await screen(page));
        await shot(page, `files-${MODE}-list-after`);
        fact('files-history', await step('files-history', async () => {
            await L.fileMoreInformation(page, 'Submission Files', after && after.name);
            return L.readInformationCenter(page);
        }));
        fact('files-stored-after', after);
        fact('files-log-lines', L.logLines(app, sfId, logFrom));
        verdict('files', before, after, before && before.name, uploaded);
    }

    if (cases.galley) {
        const c = cases.galley;
        const g = sql(app, `select g.submission_file_id, g.publication_id from publication_galleys g join publications p on p.publication_id = g.publication_id
            where p.submission_id = ${c.submissionId} and g.label = '${c.label}' order by g.publication_id desc limit 1`).split('|');
        const sfId = Number(g[0]);
        const menuKey = app.line === 'stable-3_5_0' ? 'publication_galleys' : `publication_${g[1]}_galleys`;
        const before = L.storedFile(app, sfId);
        fact('galley-stored-before', {publicationId: Number(g[1]), ...before});
        fact('galley-name-locales-before', sql(app, `select locale || '=' || setting_value from submission_file_settings where submission_file_id = ${sfId} and setting_name = 'name' order by locale`).split('\n'));
        fact('galley-log-before', L.logLines(app, sfId, 0));
        const logFrom = L.lastLogId(app);
        await L.openWorkflow(page, app, c.submissionId, menuKey);                                    // 2
        fact('galley-rows-before', await step('galley-rows-before', () => L.galleyRows(page)));
        await step('galley-open-wizard', async () => {                                               // 3
            await L.galleyAction(page, c.label, 'Change File');
            await L.uploadBox(page).waitFor({state: 'attached', timeout: L.T});
            await idle(page);
        });
        const uploaded = await uploadAndCancel('galley');                                            // 4, 5
        await L.sleep(800);
        await page.reload(); await idle(page);                                                       // 6
        const after = L.storedFile(app, sfId);
        fact('galley-rows-after', await step('galley-rows-after', () => L.galleyRows(page)));
        fact('galley-history', await step('galley-history', async () => {
            await L.galleyAction(page, c.label, 'More Information');
            return L.readInformationCenter(page);
        }));
        record(`galley-${MODE}-after`, await screen(page));
        await shot(page, `galley-${MODE}-after`);
        fact('galley-stored-after', after);
        fact('galley-log-lines', L.logLines(app, sfId, logFrom));
        verdict('galley', before, after, before && before.name, uploaded);
    }

    fact('requests', requests);
    fact('dialogs', dialogs);
    fact('server-log', slog.since(logMark));
});
