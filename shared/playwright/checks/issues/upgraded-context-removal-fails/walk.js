// Issue report docs/issues/pkp-lib-9250-upgraded-context-removal-fails.md (pkp/pkp-lib#9250):
// the report's Steps to reproduce, walked through the screens on PKP's default test dataset for
// stable-3_3_0, loaded and upgraded to the line under test (a dataset fleet, harness.md
// "Dataset fleets", reset with PKP_E2E_DATASET_BRANCH=stable-3_3_0).
//   (default)  as `admin`: the DOIs "Setup" (box, the work kind, prefix 10.1234, "Save"); "DOIs",
//              the dataset work ticked, "Assign DOIs"; Hosted Journals › the dataset journal's
//              "Remove", "OK"; the list reloaded; then `dbarnes` signs in.
//   neighbour  (the fix's): the same DOI steps on the dataset journal, then a new journal
//              "pllr1209h" created on Hosted Journals and removed again; the dataset journal must
//              keep its DOI and its row. Nothing is built by the kit in either mode.
//   after      step 7 alone, on the state a walk left (or, on a fresh reset, as the control):
//              as a visitor, the dataset work's public page.
//
// Reset first:  PKP_E2E_DATASET_BRANCH=stable-3_3_0 npm run fleet-prep -- --feature issues-lr1209h --dataset 4 --reset
// Run (main):   PROBE_FEATURE=issues-lr1209h PROBE_AGENT=lr1209h node bin/probe.js all shared/playwright/checks/issues/upgraded-context-removal-fails/walk.js [neighbour]
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 PKP_E2E_DATASET_BRANCH=stable-3_3_0 npm run fleet-prep -- --feature issues-lr1209h-3_5 --dataset 4 --reset
//               PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lr1209h-3_5 PROBE_AGENT=lr1209h node bin/probe.js all shared/playwright/checks/issues/upgraded-context-removal-fails/walk.js
// Facts: .reports/<feature>/lr1209h/facts[-<run>]-<app>.json
const {forEachApp, launch, signIn, signOut, screen, shot, record, idle, serverLog} = require('../../../probe');
const L = require('./lib');

const MODE = process.argv[2] || 'steps';

forEachApp(async (app) => {
    const {HostedJournalsPage} = require('../../../pages/HostedJournalsPages.js');
    const W = L.WORDS[app.name];
    const fact = (k, v) => {
        record('facts', {[k]: v}, {merge: true});
        console.log('[9250]', app.name, k, JSON.stringify(v).slice(0, 1500));
    };
    const snap = async (page, name) => {
        const s = await screen(page).catch(() => null);
        if (s) record(name, s);
        await shot(page, name).catch(() => {});
        return s;
    };
    const log = serverLog(app);
    const from = log.mark();
    const {page} = await launch(app);
    const dialogs = [];
    page.on('dialog', async (d) => {
        dialogs.push(L.flat(d.message(), 600));
        await d.accept().catch(() => {});
    });
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(L.flat(e.message, 300)));
    const hosted = new HostedJournalsPage(page, W);
    fact('mode', MODE);
    if (MODE === 'after') {
        fact('step7-work', await L.openWork(page, app));
        await snap(page, 'step7-work');
        fact('serverLog-after', log.since(from).map((l) => L.flat(l, 700)));
        return;
    }
    fact('before', L.stored(app, app.contextPath));

    // 1–3: admin; the DOIs "Setup"; "Assign DOIs" on the dataset work.
    await signIn(page, 'admin');
    fact('step2-doi-setup', await L.setupDois(page, app));
    await snap(page, 'step2-doi-setup');
    fact('step3-assign', await L.assignDoi(page, app));
    await snap(page, 'step3-dois');
    fact('after-step3', L.stored(app, app.contextPath));

    let target = app.contextPath;
    if (MODE === 'neighbour') {
        // A second context created on screen, which is then removed.
        target = 'pllr1209h';
        const status = await L.createContext(page, app, {
            name: `pllr1209h ${W.noun}`, initials: 'PLL', path: target, email: 'pllr1209h@mailinator.com',
        }).catch((e) => `error: ${L.flat(e.message, 200)}`);
        fact('nb-create', {status, stored: L.stored(app, target)});
    }

    // 4: Hosted Journals › the row's "Remove", "OK".
    await hosted.goto();
    fact('step4-rows-before', await hosted.paths().catch((e) => `error: ${L.flat(e.message, 200)}`));
    const dialog = await hosted.openRemove(target);
    fact('step4-question', L.flat(await dialog.question.innerText().catch(() => null)));
    // "OK", recording the removal's answer and whether the window closes (it may stay open).
    const answered = page
        .waitForResponse((r) => r.request().method() === 'POST' && /delete-context/.test(r.url()), {timeout: 90_000})
        .catch((e) => ({error: L.flat(e.message, 200)}));
    await dialog.button('OK').click();
    const res = await answered;
    const answer = res.error ? res : {status: res.status(), body: L.flat(await res.text().catch(() => ''), 1500)};
    await idle(page).catch(() => {});
    await L.sleep(1500);
    answer.windowStillOpen = await dialog.root.isVisible().catch(() => null);
    const s4 = await snap(page, 'step4-after-remove');
    fact('step4-remove', {
        answer,
        rowsShown: await hosted.paths().catch((e) => `error: ${L.flat(e.message, 200)}`),
        alerts: dialogs.splice(0),
        notices: s4 ? s4.notices : null,
        dialogText: s4 ? L.flat(s4.text.dialog, 600) : null,
    });
    fact('after-step4', {target: L.stored(app, target), dataset: L.stored(app, app.contextPath)});

    // 5: the list reloaded (an empty list once the removal worked, which hosted.goto() refuses).
    await page.goto(hosted.url());
    await idle(page).catch(() => {});
    await snap(page, 'step5-reloaded');
    fact('step5-rows', await hosted.rows.count().then((n) => (n ? hosted.paths() : [])).catch((e) => `error: ${L.flat(e.message, 200)}`));

    if (MODE === 'neighbour') {
        // The dataset journal keeps its DOI on its "DOIs" page.
        const {DoisPage} = require('../../../pages/DoisPages.js');
        const dois = new DoisPage(page, app.contextPath);
        const row = await dois.goto().then(() => dois.row(W.sub)).catch(() => null);
        let doi = null;
        if (row) {
            await row.waitFor({timeout: L.T}).catch(() => {});
            await dois.expand(row, W.sub).catch(() => {});
            await idle(page).catch(() => {});
            doi = L.flat(await row.innerText().catch(() => null), 400);
        }
        await snap(page, 'nb-dataset-dois');
        fact('nb-dataset-doi-row', doi);
    } else {
        // 6: `dbarnes` signs in.
        await signOut(page).catch(() => {});
        await signIn(page, 'dbarnes').catch((e) => fact('step6-signin-error', L.flat(e.message, 300)));
        await idle(page).catch(() => {});
        const s6 = await snap(page, 'step6-dbarnes');
        fact('step6-dbarnes', {url: page.url().replace(app.baseURL, ''), title: s6 ? s6.title : null, main: s6 ? L.flat(s6.text.main, 500) : null});
    }

    if (MODE !== 'neighbour') {
        // 7: as a visitor, the work's public page.
        await signOut(page).catch(() => {});
        fact('step7-work', await L.openWork(page, app));
        await snap(page, 'step7-work');
    }

    fact('pageErrors', pageErrors);
    fact('serverLog', log.since(from).map((l) => L.flat(l, 700)));
});
