// Issue report docs/issues/pkp-lib-13825-galley-upload-cancel-server-error.md (pkp/pkp-lib#13825):
// "Cancel" in the upload wizard, pressed once a new galley's first file is up, answers a server
// error on a journal and leaves the galley naming a file whose stored copy is gone. Walked through
// the screens on PKP's default test dataset (a dataset fleet, harness.md "Dataset fleets"), context
// `publicknowledge`. The kit builds nothing.
//
// MODE=walk (default), as dbarnes:
//   OJS submission 5 "Genetic transformation of forest trees" / OPS preprint 1 "The influence of
//   lactation…": "Publication" ("Preprint") › "Galleys"; "Add galley", label "lr8ir PDF", "Save";
//   the upload window opens; component "Article Text" ("Preprint Text"); upload lr8ir.pdf;
//   "Continue" ("2. Review Details"); "Cancel". If the window stays, "Cancel" again. Then the
//   "Galleys" page reloaded: the row, its label pressed, and "More Actions" › "Delete" confirmed.
//   OMP book 4 "How Canadians Communicate…" (a press has no galleys): "Publication Formats",
//   "Add publication format" "lr8ir PDF", "OK", its "Change File", "Book Manuscript", upload,
//   "Continue", "Cancel"; the format's file rows after a reload.
// MODE=publish (OJS only), what the steps leave for readers: steps 1 to 6 and the second "Cancel",
//   then "Schedule For Publication" › "Assign To Current/Back Issue" "Vol. 1 No. 2 (2014)",
//   "Confirm", "Publish" (no check refuses it); then, signed out, the article's page and its galley
//   link "lr8ir PDF", and that page's "Download".
// MODE=nb, the neighbour alone (fix trial, with the fix in and out): cancelling a revision must
//   still put the earlier file back. OJS submission 4 / OMP book 3 "Submission Files" › "Upload",
//   the existing file chosen under "If you are uploading a revision of an existing file…",
//   lr8ir.pdf, "Continue", "Cancel"; OPS preprint 1's galley "PDF" › "Change File", "Preprint
//   Text", lr8ir.pdf, "Continue", "Cancel". The list (galley) must read as before, the file's
//   stored copy kept.
// Every mode records the fleet's server log lines (warnings, errors) written during the walk.
//
// Reset first:  npm run fleet-prep -- --feature <feature> --dataset <n> --reset
// Run (main):   PROBE_FEATURE=issues-lr8 PROBE_AGENT=lr8 node bin/probe.js all shared/playwright/checks/issues/galley-upload-cancel-server-error/walk.js
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 npm run fleet-prep -- --feature <feature>-3_5 --dataset <n> --reset
//               PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lr8-3_5 PROBE_AGENT=lr8 node bin/probe.js all …/walk.js
// Neighbour:    MODE=nb PROBE_RUN=nb-in|nb-out … node bin/probe.js all …/walk.js
// Publish:      MODE=publish PROBE_RUN=publish … node bin/probe.js ojs …/walk.js (after its own reset)
// Facts: .reports/<feature>/lr8/lr8-facts[-<run>]-<app>.json
const {forEachApp, launch, signIn, screen, shot, record, idle, serverLog, sql} = require('../../../probe');
const L = require('./lib');

const MODE = process.env.MODE || 'walk';
const LABEL = 'lr8ir PDF';
const WALK = {ojs: {id: 5, component: 'Article Text'}, ops: {id: 1, component: 'Preprint Text'}, omp: {id: 4, component: 'Book Manuscript'}};
const NB = {ojs: {id: 4}, omp: {id: 3}, ops: {id: 1, galley: 'PDF', component: 'Preprint Text'}};

forEachApp(async (app) => {
    const fact = (k, v) => { record('lr8-facts', {[`${MODE}:${k}`]: v}, {merge: true}); console.log('[lr8]', app.name, MODE, k, JSON.stringify(v).slice(0, 1500)); };
    const step = async (k, fn) => {
        try { return await fn(); } catch (e) {
            fact(`${k}-FAILED`, String(e.stack || e).split('\n').slice(0, 5).join(' | '));
            return null;
        }
    };
    const file = L.pdf();
    const {page} = await launch(app);
    const dialogs = [];
    page.on('dialog', (d) => { dialogs.push(`${d.type()}: ${d.message()}`); d.accept().catch(() => {}); });
    const requests = L.watchWizard(page);
    const slog = serverLog(app);
    const mark = slog.mark();
    await signIn(page, 'dbarnes');                                                                     // 1

    if (MODE === 'nb') {
        const c = NB[app.name];
        fact('stored-before', L.storedFiles(app, c.id));
        if (app.name === 'ops') {
            const galleys = await step('open', () => L.openGalleys(page, app, c.id));
            if (!galleys) return;
            fact('galleys-before', await L.galleyRows(galleys));
            fact('galley-before', L.galleyState(app, c.id, c.galley));
            await step('change-file', () => L.openChangeFile(page, galleys, c.galley));
            fact('upload', await step('upload', () => L.uploadToReviewDetails(page, file, {component: c.component})));
            fact('cancel', await step('cancel', () => L.pressCancel(page)));
            record(`lr8-nb-after-cancel`, await screen(page));
            await step('reload', () => galleys.reload());
            fact('galleys-after', await L.galleyRows(galleys));
            fact('galley-after', L.galleyState(app, c.id, c.galley));
        } else {
            await L.openWorkflow(page, app, c.id);
            fact('list-before', await step('list-before', () => L.listRows(page)));
            await step('open-upload', () => L.openListUpload(page));
            fact('upload', await step('upload', () => L.uploadToReviewDetails(page, file, {revise: 1})));
            fact('cancel', await step('cancel', () => L.pressCancel(page)));
            record(`lr8-nb-after-cancel`, await screen(page));
            await L.openWorkflow(page, app, c.id);
            fact('list-after', await step('list-after', () => L.listRows(page)));
        }
        const stored = L.storedFiles(app, c.id);
        fact('stored-after', stored);
        fact('files-on-disk', stored.map((l) => { const fid = l.split('|')[5]; return L.fileState(app, fid); }));
        fact('requests', requests);
        fact('dialogs', dialogs);
        fact('server-log', slog.since(mark));
        return;
    }

    const c = WALK[app.name];
    const logFrom = L.lastLogId(app);
    if (MODE === 'publish') {
        if (app.name !== 'ojs') { fact('surface', 'not walked: the fault shows on a journal only'); return; }
        const galleys = await step('open', () => L.openGalleys(page, app, c.id));
        if (!galleys) return;
        await step('add', () => L.addGalley(page, galleys, LABEL));
        fact('upload', await step('upload', () => L.uploadToReviewDetails(page, file, {component: c.component})));
        const cancel = await step('cancel', () => L.pressCancel(page));
        fact('cancel', cancel);
        if (cancel && !cancel.closed) fact('cancel-again', await step('cancel-again', () => L.pressCancel(page)));
        fact('galley-after-cancel', L.galleyState(app, c.id, LABEL));
        fact('published', await step('publish', () => L.publishToIssue(page, app, c.id, /Vol\. 1 No\. 2 \(2014\)/)));
        record('lr8-publish-workflow', await screen(page));
        fact('publication-status', sql(app, `select p.publication_id, p.status, coalesce(p.issue_id::text,'') from publications p join submissions s on s.current_publication_id = p.publication_id where s.submission_id = ${c.id}`));
        await page.context().clearCookies();
        const reader = await step('reader', () => L.readerOpensGalley(page, app, c.id, LABEL));
        fact('reader', reader);
        record('lr8-publish-reader', await screen(page));
        await shot(page, 'lr8-publish-reader');
        fact('dialogs', dialogs);
        fact('server-log', slog.since(mark));
        return;
    }
    if (app.name === 'omp') {
        const formats = await step('open', () => L.openFormats(page, app, c.id));                     // 2
        if (!formats) return;
        await step('add-format', () => L.addFormatAndOpenUpload(page, formats, LABEL));               // 3
        fact('representation-files-before', L.representationFiles(app, c.id));
        fact('upload', await step('upload', () => L.uploadToReviewDetails(page, file, {component: c.component}))); // 4, 5
        fact('representation-files-at-step2', L.representationFiles(app, c.id));
        const cancel = await step('cancel', () => L.pressCancel(page));                             // 6
        fact('cancel', cancel);
        record('lr8-walk-after-cancel', await screen(page));
        await shot(page, 'lr8-walk-after-cancel');
        if (cancel && !cancel.closed) fact('cancel-again', await step('cancel-again', () => L.pressCancel(page)));
        await page.reload(); await idle(page);
        const again = await step('reopen', () => L.openFormats(page, app, c.id));
        fact('format-files-after', again ? await L.formatFileRows(again, LABEL) : null);
        const rows = L.representationFiles(app, c.id);
        fact('representation-files-after', rows);
        fact('requests', requests);
        fact('dialogs', dialogs);
        fact('log-lines', L.logSince(app, logFrom));
        fact('server-log', slog.since(mark));
        return;
    }

    const galleys = await step('open', () => L.openGalleys(page, app, c.id));                           // 2
    if (!galleys) return;
    fact('galleys-before', await L.galleyRows(galleys));
    fact('add', await step('add', () => L.addGalley(page, galleys, LABEL)));                            // 3
    fact('galley-after-save', L.galleyState(app, c.id, LABEL));
    fact('upload', await step('upload', () => L.uploadToReviewDetails(page, file, {component: c.component}))); // 4, 5
    fact('galley-at-step2', L.galleyState(app, c.id, LABEL));
    record('lr8-walk-step2', await screen(page));
    const cancelMark = slog.mark();
    const cancel = await step('cancel', () => L.pressCancel(page));                                     // 6
    fact('cancel', cancel);
    fact('server-log-cancel', slog.since(cancelMark));
    const after = await screen(page);
    record('lr8-walk-after-cancel', after);
    fact('notices-after-cancel', after.notices);
    await shot(page, 'lr8-walk-after-cancel');
    fact('galley-after-cancel', L.galleyState(app, c.id, LABEL));
    if (cancel && !cancel.closed) {
        // a person presses "Cancel" again when the window stays
        fact('cancel-again', await step('cancel-again', () => L.pressCancel(page)));
        record('lr8-walk-after-cancel-again', await screen(page));
    }
    fact('galleys-same-page', await L.galleyRows(galleys));
    await step('reload', () => galleys.reload());                                                       // 7
    fact('galleys-after-reload', await L.galleyRows(galleys));
    record('lr8-walk-galleys-reloaded', await screen(page));
    await shot(page, 'lr8-walk-galleys-reloaded');
    fact('label-pressed', await step('label', () => L.pressGalleyLabel(page, galleys, LABEL)));        // 8
    const delMark = slog.mark();
    fact('delete', await step('delete', () => L.deleteGalley(page, galleys, LABEL)));                   // 9
    fact('server-log-delete', slog.since(delMark));
    await step('reload-2', () => galleys.reload());
    fact('galleys-after-delete', await L.galleyRows(galleys));
    fact('galley-after-delete', L.galleyState(app, c.id, LABEL));
    fact('representation-files-after', L.representationFiles(app, c.id));
    fact('requests', requests);
    fact('dialogs', dialogs);
    fact('log-lines', L.logSince(app, logFrom));
    fact('server-log', slog.since(mark));
});
