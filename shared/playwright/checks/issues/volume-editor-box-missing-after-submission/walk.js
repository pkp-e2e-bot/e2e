// Kept walk of issue report docs/issues/pkp-lib-13316-volume-editor-box-missing-after-submission.md
// (pkp/pkp-lib#13316, #13548): an editor edits a contributor of an Edited Volume from the workflow,
// looks for "Identify this contributor as the editor of this volume.", ticks it when offered, saves,
// and reads the book page's preview. On PKP's default test dataset, OMP only. Helpers in lib.js here.
//
// Modes (argv[2]):
//   steps      (default) the report's Steps 1-8 on submission 2 (an Edited Volume).
//   wizard     control: "New Submission" as an Edited Volume, the "Contributors" step, "Add
//              Contributor": does the wizard's form offer the box? (Creates one draft.)
//   worktype   the fix check for a work type changed in the workflow: submission 1 (a Monograph)
//              switched to "Edited Volume" from the header, then "Edit" on its first contributor
//              (the box expected with the fix; the steps' Expected for a switched book).
//   neighbour  the fix check: submission 1 (a Monograph), "Edit" on its first contributor: the box
//              must stay absent; then its book page.
//
// Run: PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js omp shared/playwright/checks/issues/volume-editor-box-missing-after-submission/walk.js [steps|wizard|neighbour]
// (PKP_E2E_LINE=stable-3_5_0 in front for 3.5, the one line that shows the fault and where fix.diff
// applies; PROBE_RUN=<run> keeps one run's records apart.)
// Facts: .reports/<feature>/<id>/ve-<mode>[-<run>]-omp.json
const {forEachApp, launch, signIn, screen, shot, record, idle, tag} = require('../../../probe');
const L = require('./lib');

const mode = process.argv[2] === 'nb' ? 'neighbour' : process.argv[2] || 'steps';

forEachApp(async (app) => {
    if (app.name !== 'omp') return; // Edited Volumes are OMP's alone
    if (!app.dataset) throw new Error('walk.js runs on a dataset fleet (fleet-prep --dataset)');
    const {WorkflowPage} = require('../../../pages/WorkflowPage.js');
    const run = `ve-${mode}${process.env.PROBE_RUN ? `-${process.env.PROBE_RUN}` : ''}`;
    const facts = {app: app.name, line: app.line || 'main', mode, run: process.env.PROBE_RUN || null};
    const fact = (k, v) => {
        facts[k] = v;
        console.log(`[fact] ${app.name} ${k}: ${L.flat(JSON.stringify(v), 1600)}`);
    };
    const {page, close} = await launch(app);
    const wf = new WorkflowPage(page, app.contextPath, {labels: {publicationGroup: 'Publication'}});
    try {
        // step 1
        await signIn(page, 'dbarnes', {contextPath: app.contextPath});
        if (mode === 'wizard') {
            const W = require('../../../../../apps/omp/playwright/pages/SubmissionWizardPages.js');
            await page.goto(app.url(W.startUrl(app.contextPath)));
            await idle(page);
            await W.fillStartForm(page, {title: `Edited volume ${tag('lr1209b')}`, workType: /^Edited Volume/, language: 'English'}).catch(async (e) => {
                fact('start form (language)', L.flat(e.message, 300));
                await W.fillStartForm(page, {title: `Edited volume ${tag('lr1209b')}`, workType: /^Edited Volume/});
            });
            await page.getByRole('button', {name: 'Begin Submission'}).click();
            await page.waitForURL(/[?&]id=\d+/, {waitUntil: 'commit', timeout: 30_000});
            await idle(page);
            await W.continueTo(page, W.STEPS.contributors);
            await idle(page);
            fact('wizard step', L.flat(await W.currentRailStep(page).innerText().catch(() => null), 80));
            await page.getByRole('button', {name: 'Add Contributor'}).click();
            const modal = page.locator('[data-cy="active-modal"]').last();
            await modal.locator('form').first().waitFor({timeout: L.T});
            await idle(page);
            await L.sleep(500);
            fact('wizard Add Contributor form', await L.readForm(modal));
            record(`${run}-add`, await screen(page));
            await shot(page, `${run}-add`);
            return;
        }
        const c = mode === 'steps' ? L.BOOK : L.NEIGHBOUR;
        if (mode === 'worktype') fact('header work type', await L.switchToEditedVolume(page, wf, c.id));
        // steps 2-3 (the steps' book only: into Copyediting, where an editor may preview its page)
        if (mode === 'steps') fact('3 Accept Submission', await L.acceptSubmission(page, wf, c.id));
        // step 4
        fact('4 Contributors page', await L.openContributors(page, wf, c.id));
        // steps 5-7
        fact('5-7 Edit window', await L.editContributor(page, wf, c.contributor || null, {
            tick: mode === 'steps',
            onOpen: async () => {
                record(`${run}-6`, await screen(page));
                await shot(page, `${run}-6`);
            },
        }));
        record(`${run}-7`, await screen(page));
        // step 8
        fact('8 book page', await L.readBookPage(page, app, c.page));
        record(`${run}-8`, await screen(page));
        await shot(page, `${run}-8`);
    } finally {
        record(run, facts);
        await close();
    }
});
