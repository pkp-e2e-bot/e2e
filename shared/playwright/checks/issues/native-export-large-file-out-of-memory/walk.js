// Issue report docs/issues/pkp-lib-9769-native-export-large-file-out-of-memory.md (pkp/pkp-lib#9769):
// the report's Steps to reproduce, walked through the screens on PKP's default test dataset (a
// dataset fleet, harness.md "Dataset fleets"), context `publicknowledge`, as `rvaca`. The kit
// builds nothing; the 60 MiB PDF is made on disk.
//
// Precondition: the fleet's server runs PHP with memory_limit 128M (PHP's own default, the value
// php.ini-production and php.ini-development ship) and upload_max_filesize / post_max_size 100M,
// through an extra ini directory (the fleet's server keeps the environment it is started with):
//   printf 'memory_limit = 128M\nupload_max_filesize = 100M\npost_max_size = 100M\n' > <dir>/zz.ini
//   npm run probe-servers -- --stop --dataset 5 && PHP_INI_SCAN_DIR=:<dir> npm run probe-servers -- --start --dataset 5
//
//   1. sign in as rvaca
//   C. control: the export of step 4–5 below before the large file is added (completes)
//   2–3. {OJS} Issues › "Back Issues" › "Vol. 1 No. 2 (2014)" › "Edit" › "Issue Galleys" ›
//        "Create Issue Galley": the 60 MiB PDF, "PDF", "Save"
//        {OMP} submission 4 › Production › "Production Ready Files" › "Upload": the PDF, "Continue",
//        "Continue", "Complete"
//        {OPS} submission 1 › "Preprint" › the version › "Galleys" › "Add galley": "PDF", "Save",
//        then the upload window: the PDF, "Continue", "Continue", "Complete"
//   4–5. Tools › Import/Export › "Native XML Plugin"; {OJS} "Export Issues", tick "Vol. 1 No. 2
//        (2014)", "Export Issues"; {OMP} "Export", tick submission 4, "Export Submissions";
//        {OPS} "Export Preprints", tick submission 1, "Export Preprints"
//   6. when the results tab offers it, "Download Exported File" (the fix run: the file's embed is
//      decoded and compared with the uploaded PDF)
// MODE=nb runs the neighbour alone (with the fix in and out): the step 4–5 export of the dataset's
// own item, downloaded; the two runs' files are compared byte for byte. On OMP it also exports
// "Bomb Canada and Other Unkind Remarks in the American Media" (submission 5) with the ONIX 3.0
// tool, the other screen whose file the fix's writer change reaches, after filling Settings ›
// Press › "Masthead"'s four "Publisher Identity" details the tool asks for.
// MODE=total (OJS) takes steps 2–5 with three issue galleys of 32 MiB each (96 MiB together, each
// one under the single-file limit), for the limit on the files' total.
//
// Reset first:  npm run fleet-prep -- --feature issues-lr1209c --dataset 5 --reset
// Run (main):   PROBE_FEATURE=issues-lr1209c PROBE_AGENT=lr1209c node bin/probe.js all shared/playwright/checks/issues/native-export-large-file-out-of-memory/walk.js
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 npm run fleet-prep -- --feature issues-lr1209c-3_5 --dataset 5 --reset
//               PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lr1209c-3_5 PROBE_AGENT=lr1209c node bin/probe.js all shared/playwright/checks/issues/native-export-large-file-out-of-memory/walk.js
// Facts: .reports/<feature>/lr1209c/n9769-facts[-<run>]-<app>.json
const {forEachApp, launch, signIn, record, shot, serverLog} = require('../../../probe');
const L = require('./lib');

const MODE = process.env.MODE || 'walk';
const ISSUE = 'Vol. 1 No. 2 (2014)';
const ITEM = {
    omp: {id: 4, title: 'How Canadians Communicate'},
    ops: {id: 1, title: 'The influence of lactation'},
};
const LOGRE = /Fatal|memory|exhausted|Exception|\[5\d\d\]/i;

forEachApp(async (app) => {
    const fact = (k, v) => { record('n9769-facts', {[k]: v}, {merge: true}); console.log('[n9769]', app.name, k, JSON.stringify(v).slice(0, 900)); };
    const step = async (k, fn) => {
        try {
            const v = await fn();
            fact(k, v);
            return v;
        } catch (e) {
            fact(k, {error: L.flat(e.message, 500)});
            return null;
        }
    };
    const {page} = await launch(app);
    page.setDefaultTimeout(L.T);
    const dialogs = L.watchDialogs(page);
    const log = serverLog(app);

    /** Steps 4–5: the export of the dataset item, with the server log's lines since. */
    const exportItem = async (name) => {
        await L.openNative(app, page);
        const button = app.name === 'ojs' ? await L.tickIssue(page, ISSUE) : await L.tickSubmission(app, page, ITEM[app.name].title);
        const from = log.mark();
        const res = await L.pressExport(page, button);
        res.serverLog = log.since(from).filter((l) => LOGRE.test(l)).map((l) => L.flat(l, 400)).slice(0, 8);
        await L.snap(page, `n9769-${name}`);
        return res;
    };

    await signIn(page, 'rvaca', {contextPath: app.contextPath});                                   // 1
    fact('line', {line: app.line || 'main', mode: MODE, pageUploadLimit: null});

    if (MODE === 'nb') {
        await step('nb-export', async () => {
            const res = await exportItem('nb');
            if (res.download) res.file = await L.download(page, 'n9769-nb', null);
            if (res.file) res.file.sha256 = L.sha256(require('fs').readFileSync(res.file.path));
            return res;
        });
        if (app.name === 'omp') {
            await step('nb-onix', async () => {
                const saved = await L.fillPublisherIdentity(app, page, {publisher: 'Public Knowledge Press', location: 'Vancouver', codeType: 'Proprietary (01)', codeValue: 'lr1209c'});
                const button = await L.tickOnix(app, page, 'Bomb Canada');
                const res = await L.pressExport(page, button);
                res.mastheadSaved = saved;
                if (res.download) res.file = await L.download(page, 'n9769-onix', null);
                if (res.file) res.file.sha256 = L.sha256(require('fs').readFileSync(res.file.path));
                return res;
            });
        }
        fact('dialogs', dialogs);
        return;
    }

    if (MODE === 'total') {
        if (app.name !== 'ojs') return;
        await step('T-control-export', () => exportItem('total-control'));
        const files = [1, 2, 3].map((n) => L.makePdf(`lr1209c-32mb-${n}.pdf`, 32));
        await step('T-2-3-add-files', async () => {
            const out = [];
            for (const [i, f] of files.entries()) {
                const win = await L.openIssueGalleys(page, app, 'Back Issues', ISSUE);
                out.push(await L.createIssueGalley(page, win, {label: `PDF ${i + 1}`, file: f}));
            }
            return out;
        });
        const res = await step('T-4-5-export', () => exportItem('total-export'));
        if (res && res.download) await step('T-6-download', () => L.download(page, 'n9769-total', null));
        fact('dialogs', dialogs);
        return;
    }

    await step('C-control-export', () => exportItem('control'));                                   // C

    const pdf = L.makePdf('lr1209c-60mb.pdf', 60);
    fact('file', {name: pdf.name, bytes: pdf.bytes});

    await step('2-3-add-file', async () => {                                                        // 2–3
        if (app.name === 'ojs') {
            const win = await L.openIssueGalleys(page, app, 'Back Issues', ISSUE);
            const limit = await L.pageLimit(page);
            const r = await L.createIssueGalley(page, win, {label: 'PDF', file: pdf});
            await L.snap(page, 'n9769-3-galley-saved');
            return {pageUploadLimit: limit, ...r};
        }
        if (app.name === 'omp') {
            const r = await L.uploadProductionReady(page, app, ITEM.omp.id, pdf, 'n9769-3');
            return {pageUploadLimit: await L.pageLimit(page), ...r};
        }
        const g = await L.openPreprintGalleys(page, app, ITEM.ops.id);
        const limit = await L.pageLimit(page);
        const win = await g.openCreate();
        await win.type(win.labelBox(), 'PDF');
        await win.save();
        const w = await L.legacyWizardUpload(page, pdf, 'n9769-3');
        await L.sleep(1000);
        return {pageUploadLimit: limit, ...w, labels: await g.labels().catch(() => null)};
    });

    const res = await step('4-5-export', () => exportItem('5-export'));                            // 4–5
    if (res && res.download) {
        await step('6-download', () => L.download(page, `n9769-6-${process.env.PROBE_RUN || 'walk'}`, pdf)); // 6
    }
    await shot(page, 'n9769-end').catch(() => {});
    fact('dialogs', dialogs);
});
