// pkp/pkp-lib#13974 issue walk: a reviewer who uploads an HTML file under "Reviewer Files" on
// step 3 of their review gets an error on the upload window's "2. Review Details" step, and the
// file is saved anyway. Issue report: docs/issues/pkp-lib-13974-reviewer-upload-html-error.md.
// On PKP's default test dataset (a dataset fleet, harness.md "Dataset fleets"), journal or press
// `publicknowledge`. The kit builds nothing. A preprint server has no review: not walked.
// Helpers: ./lib.js.
//
// MODE=walk (default), as `jjanssen` on OJS submission 12 / OMP submission 17:
//   1-2 open the review by its address; 3 "Accept Review, Continue to Step #2"; 4 "Continue to
//   Step #3"; 5 "Reviewer Files" › "Upload File"; 6 lr4ir-review-notes.html, "Continue" (read
//   "2. Review Details", every browser dialog and the "Dependent Files" request); 7 "Continue",
//   "Complete" (is the file listed?); then the file row's "Edit" (the same form, read the same way);
//   control: the same upload with lr4ir-review-notes.txt.
// MODE=nb, the neighbour alone (with a fix in and out), every step recorded, none throwing:
//   `dbarnes` on OJS submission 5 / OMP submission 4: workflow, "Production", "Production Ready
//   Files" › "Upload", the first component, lr4ir-production.html, "Continue": "2. Review Details"
//   must still show the "Dependent Files" list; then "Cancel".
//
// Reset first:  npm run fleet-prep -- --feature <feature> --dataset <n> --reset
// Run (main):   PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js ojs,omp shared/playwright/checks/issues/reviewer-upload-html-error/walk.js
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 in front, with the 3.5 fleet's feature.
// Facts: .reports/<feature>/<id>/l13974-facts-<mode>[-<run>]-<app>.json
const {forEachApp, launch, signIn, screen, shot, record, idle} = require('../../../probe');
const L = require('./lib.js');

const MODE = process.env.MODE || 'walk';
const CASES = {
    ojs: {id: 12, reviewer: 'jjanssen', nbId: 5},
    omp: {id: 17, reviewer: 'jjanssen', nbId: 4},
};
const HTML = 'lr4ir-review-notes.html';
const TXT = 'lr4ir-review-notes.txt';
const NB_HTML = 'lr4ir-production.html';

forEachApp(async (app) => {
    const c = CASES[app.name];
    if (!c) { console.log(`[13974 ${app.name}] no review: not walked`); return; }
    const o = {app: app.name, line: app.line || 'main', mode: MODE, submission: MODE === 'nb' ? c.nbId : c.id};
    const {page, close} = await launch(app);
    const seen = L.watch(page);
    const step = async (key, fn) => {
        try { o[key] = await fn(); } catch (e) {
            o[key] = {threw: L.flat(e.message, 400)};
            record(`l13974-${MODE}-${key}-threw`, await screen(page).catch(() => ({url: page.url()})));
            await shot(page, `l13974-${MODE}-${key}-threw`).catch(() => {});
        }
        const shown = {...o[key]};
        delete shown.detailsWin;
        o[key] = shown;
        console.log(`[13974 ${app.name} ${MODE}] ${key}`, JSON.stringify(shown).slice(0, 2500));
        return o[key];
    };
    const snap = async (label) => { record(label, await screen(page)); await shot(page, label).catch(() => {}); };
    try {
        if (MODE === 'nb') {
            await signIn(page, 'dbarnes');
            let win = null;
            await step('editorHtml', async () => {
                const r = await L.editorProductionUpload(page, app, seen, c.nbId, L.htmlFile(NB_HTML));
                win = r.detailsWin;
                await snap('l13974-nb-editor-details');
                return r;
            });
            await step('cancel', async () => {
                if (!win) return {skipped: true};
                await win.getByRole('link', {name: 'Cancel', exact: true}).click();
                await win.waitFor({state: 'hidden', timeout: L.T});
                return {closed: true};
            });
        } else {
            await signIn(page, c.reviewer);
            await step('open', async () => L.openStep3(page, app, c.id));                                    // 1-4
            let win = null;
            await step('uploadHtml', async () => {                                                             // 5-6
                const r = await L.reviewerUpload(page, app, seen, L.htmlFile(HTML));
                win = r.detailsWin;
                await snap('l13974-6-details-html');
                return r;
            });
            await step('finishHtml', async () => {                                                             // 7
                const r = win ? await L.finishUpload(page, app, win, HTML) : {skipped: true};
                await snap('l13974-7-reviewer-files');
                return r;
            });
            await step('editHtml', async () => L.reviewerEdit(page, app, seen, HTML));
            let cwin = null;
            await step('uploadText', async () => {                                                             // control
                const r = await L.reviewerUpload(page, app, seen, L.textFile(TXT));
                cwin = r.detailsWin;
                await snap('l13974-c-details-text');
                return r;
            });
            await step('finishText', async () => (cwin ? L.finishUpload(page, app, cwin, TXT) : {skipped: true}));
        }
    } finally {
        o.dialogs = seen.dialogs;
        o.dependentRequests = seen.dependent;
        record(`l13974-facts-${MODE}`, o);
        await idle(page).catch(() => {});
        await close();
    }
});
