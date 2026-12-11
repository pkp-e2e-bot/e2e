// Issue report docs/issues/pkp-lib-12781-disabled-reviewer-thank-server-error.md
// (pkp/pkp-lib#12781): "Thank Reviewer" for a reviewer whose account is
// disabled, walked through the screens on PKP's default test dataset. OJS
// submission 7 "Developing efficacy beliefs in the classroom" (Review, round 1)
// and OMP submission 12 "Connecting ICTs to Development" (Internal review,
// round 1), each with Paul Hudson's review submitted; OPS has no review. The
// kit builds nothing. Fact keys follow the steps:
//   1–3. `admin`: Settings › Users & Roles › "Users", Paul Hudson › "…" › "Disable User", "OK"
//   4–5. `dbarnes` opens the submission's workflow at its review round
//   6.   Paul Hudson › "Read Review" › "Mark as Complete" (and the question) [3.5: "Confirm"]
//   7.   the "Review Details" window closed by its own "Close"; the row's state
//   8.   "Thank Reviewer" on the row: its form, or the "Error" dialog instead
//   9.   when the window holds its form: "Thank Reviewer" in it; the row's state after, and the email
// `neighbour` as the script's argument walks alone, on a fresh reset, the same
// 5–9 for an active reviewer: OJS submission 10, Aisla McCrae; OMP submission 16,
// Adela Gallego (nobody disabled), and reads the thank-you email.
//
// Reset:     npm run fleet-prep -- --feature issues-lr1211f --dataset 6 --reset
// Run:       PROBE_FEATURE=issues-lr1211f PROBE_AGENT=lr1211f node bin/probe.js ojs,omp shared/playwright/checks/issues/disabled-reviewer-thank-server-error/walk.js [neighbour]
//            (or ONLY=ojs,omp … all)
// 3.5:       PKP_E2E_LINE=stable-3_5_0 npm run fleet-prep -- --feature issues-lr1211f-3_5 --dataset 6 --reset
//            PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lr1211f-3_5 PROBE_AGENT=lr1211f node bin/probe.js all <this script>
// Facts:     .reports/<feature>/lr1211f/walk-facts[-<run>]-<app>.json (neighbour-facts for the neighbour)
const {forEachApp, launch, signIn, signOut, screen, shot, record, idle, serverLog} = require('../../../probe');
const L = require('./lib');

const NEIGHBOUR = process.argv[2] === 'neighbour';
const SUB = NEIGHBOUR ? {ojs: 10, omp: 16} : {ojs: 7, omp: 12};
const NAME = NEIGHBOUR ? {ojs: 'Aisla McCrae', omp: 'Adela Gallego'} : {ojs: 'Paul Hudson', omp: 'Paul Hudson'};
const MAIL = NEIGHBOUR ? {ojs: 'amccrae@mailinator.com', omp: 'agallego@mailinator.com'} : {ojs: 'phudson@mailinator.com', omp: 'phudson@mailinator.com'};
const FACTS = NEIGHBOUR ? 'neighbour-facts' : 'walk-facts';

forEachApp(async (app) => {
    if (!SUB[app.name]) { console.log(`[walk] ${app.name}: no review stage, nothing to walk`); return; }
    const {WorkflowPage} = require('../../../pages/WorkflowPage.js');
    const name = NAME[app.name];
    const fact = (k, v) => { record(FACTS, {[k]: v}, {merge: true}); console.log('[walk]', app.name, k, JSON.stringify(v).slice(0, 700)); };
    const {page} = await launch(app);
    const snap = async (n) => { record(`${FACTS}-${n}`, await screen(page)); await shot(page, `${FACTS}-${n}`).catch(() => {}); };
    const log = serverLog(app);

    // Every answer of the thank-you window's requests, with an error answer's first line.
    const answers = [];
    page.on('response', async (r) => {
        if (!/thank-reviewer/.test(r.url())) return;
        let body = '';
        try { body = await r.text(); } catch (e) { /* body gone */ }
        answers.push({url: r.url().replace(/^https?:\/\/[^/]+/, ''), method: r.request().method(), status: r.status(), body: r.status() >= 400 ? L.flat(body, 300) : undefined});
    });

    try {
        if (!NEIGHBOUR) {
            await signIn(page, 'admin', {contextPath: app.contextPath});                         // 1
            fact('2-3-disable', await L.disableUser(page, app.contextPath, name));               // 2–3
            await snap('3-disabled');
            await signOut(page);                                                                 // 4
        }
        await signIn(page, 'dbarnes', {contextPath: app.contextPath});
        const wf = new WorkflowPage(page, app.contextPath);
        const open = async () => {                                                               // 5
            await wf.gotoEditorial(SUB[app.name]);
            await page.locator('[data-cy="reviewer-manager"]').first().waitFor({timeout: L.T});
            await idle(page).catch(() => {});
        };
        await open();
        fact('5-row', await L.rowText(page, name));
        const mark0 = log.mark();
        fact('6-mark-complete', await L.markComplete(page, name));                               // 6
        await idle(page).catch(() => {});
        await snap('6-marked');
        fact('7-close-review-details', await L.closeReviewDetails(page));                           // 7
        fact('7-row', await L.rowText(page, name));
        const mark8 = log.mark();
        fact('8-pressed', await L.pressRowAction(page, name, 'Thank Reviewer').catch((e) => `not offered: ${L.flat(e.message, 120)}`));   // 8
        const w = await L.thankWindow(page);
        fact('8-window', {form: !!w.form, reviewerField: w.reviewerField, error: w.error});
        await snap('8-thank-window');
        fact('8-server-log', log.since(mark8).map((l) => L.flat(l, 300)).slice(0, 6));
        if (w.form) {                                                                            // 9
            const since = new Date();
            await w.form.getByRole('button', {name: 'Thank Reviewer', exact: true}).click();
            await w.form.waitFor({state: 'hidden', timeout: L.T}).catch(() => {});
            await idle(page).catch(() => {});
            await L.sleep(1500);
            await open();
            fact('9-row-after', await L.rowText(page, name));
            const mail = await app.mail.find({to: MAIL[app.name], since, timeoutMs: 15000}).then((m) => ({subject: m.Subject, to: (m.To || []).map((t) => t.Address)})).catch(() => null);
            fact('9-mail', mail);
            await snap('9-after');
        }
        fact('answers', answers);
        fact('server-log', log.since(mark0).map((l) => L.flat(l, 400)).slice(0, 12));
    } catch (e) {
        fact('threw', L.flat(e.stack, 800));
        fact('answers', answers);
        await snap('threw').catch(() => {});
    }
});
