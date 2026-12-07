// Issue report docs/issues/U13-A5-author-view-submission-access-denied.md
// (U13 A5, U69 Rule 5a): a user who may open the preview of an unpublished article,
// book or preprint but not its workflow (the submission's Author; an unassigned
// Section/Series editor or Moderator; an unassigned assistant; a journal's
// Subscription Manager) types the preview's address and presses the notice's
// "View submission": they are refused. Takes the report's Steps on PKP's default
// test dataset:
//   OJS article/view/5: ddiouf, minoue, svogt, and ckwantes once given "Subscription Manager"
//   OMP catalog/book/4: bbeaty, sberardo, svogt
//   OPS preprint/view/1: ccorino, minoue, and ckwantes once given "Editorial Board Member"
// MODE=nb runs only the neighbour check a fix must leave as it is: the users who may open
// the workflow (dbarnes; the assigned sberardo on OJS and OPS; the assigned Copyeditor
// mfritz on OJS and OMP) still land on it. The neighbour creates nothing.
// Reset the dataset fleet before the steps (they give ckwantes a role).
// Run: PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/author-view-submission-access-denied/walk.js
//      MODE=nb PROBE_RUN=nb-in … (the neighbour alone)
const {forEachApp, launch, signIn, signOut, record} = require('../../../probe');
const {giveRoleAsAdmin, previewAndViewSubmission} = require('./lib.js');

const MODE = process.env.MODE || 'steps';

const CASE = {
    ojs: {
        path: 'article/view/5',
        give: {username: 'ckwantes', role: 'Subscription Manager'},
        steps: [['ddiouf', 'Author'], ['minoue', 'unassigned Section editor'], ['svogt', 'unassigned Copyeditor'], ['ckwantes', 'Subscription Manager']],
        nb: [['dbarnes', 'Journal editor'], ['sberardo', 'assigned Section editor'], ['mfritz', 'assigned Copyeditor']],
    },
    omp: {
        path: 'catalog/book/4',
        give: null,
        steps: [['bbeaty', 'Author'], ['sberardo', 'unassigned Series editor'], ['svogt', 'unassigned Copyeditor']],
        nb: [['dbarnes', 'Press editor'], ['mfritz', 'assigned Copyeditor']],
    },
    ops: {
        path: 'preprint/view/1',
        give: {username: 'ckwantes', role: 'Editorial Board Member'},
        steps: [['ccorino', 'Author'], ['minoue', 'unassigned Moderator'], ['ckwantes', 'Editorial Board Member']],
        nb: [['dbarnes', 'Preprint Server manager'], ['sberardo', 'assigned Moderator']],
    },
};

forEachApp(async (app) => {
    const c = CASE[app.name];
    const {page, close} = await launch(app);
    const out = {app: app.name, line: app.line, dataset: app.dataset, mode: MODE, rows: []};
    try {
        if (MODE === 'steps' && c.give) {
            // Precondition: the role the dataset has no member of, given on screen by admin.
            await signIn(page, 'admin');
            out.given = await giveRoleAsAdmin(page, app, c.give);
            await signOut(page);
        }
        for (const [who, role] of MODE === 'nb' ? c.nb : c.steps) {
            await signIn(page, who);
            const r = await previewAndViewSubmission(app, page, {who, path: c.path, label: `${MODE}-${who}`});
            out.rows.push({
                who,
                role,
                notice: r.preview.notice,
                href: r.preview.href,
                landed: r.after && r.after.url,
                deniedPage: r.after && r.after.deniedPage,
                errorDialog: r.after && r.after.errorDialog,
                dialog: r.after && r.after.dialog,
            });
            await signOut(page);
        }
    } finally {
        record(`summary-${MODE}`, out);
        console.log(JSON.stringify(out, null, 1));
        await close();
    }
});
