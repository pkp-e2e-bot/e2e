// pkp/pkp-lib#13045 issue walk: a reviewer who reviewed one round anonymously and is asked again with
// an "Open" review cannot share a discussion with an editor; neither can the editor with them. On
// PKP's default test dataset (a dataset fleet, harness.md "Dataset fleets"), journal or press
// `publicknowledge`. The kit builds nothing. A preprint server has no review: not walked. Helpers: ./lib.js.
//
// MODE=walk (default), the report's Steps:
//   OJS submission 7 (round 1: phudson completed an "Anonymous Reviewer/Anonymous Author" review);
//   OMP submission 16 (round 1: agallego, the same).
//   1-3 dbarnes opens the submission, "Create New Review Round" through "Record Decision", "Add
//       Reviewer" on round 2, "Select Reviewer" on the same reviewer, "Review Type" "Open", "Add Reviewer";
//   4   dbarnes: "Add" on "Review Tasks & Discussions", name, the reviewer ticked, message, "Save";
//   5-6 (OJS) phudson: opens the review, accepts, step 3, "Add", dbarnes ticked, "Save".
//   3.5: the stage's "Discussions" list, "Add discussion", "OK".
// MODE=nb, the neighbour alone (with a fix in and out), every step recorded, none throwing: a
//   reviewer with an anonymous review still cannot share an item with a second reviewer or with
//   the author. OJS 10: amccrae asked again "Open" on round 2; amccrae + agallego, amccrae + jnovak.
//   OMP 16: agallego asked again "Open" on round 2; agallego + mpower.
//
// Reset first:  npm run fleet-prep -- --feature <feature> --dataset <n> --reset
// Run (main):   PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js ojs,omp shared/playwright/checks/issues/reviewer-two-review-types-discussion-refused/walk.js
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 in front, with the 3.5 fleet's feature.
// Facts: .reports/<feature>/<id>/t13045-facts-<mode>[-<run>]-<app>.json
const {forEachApp, launch, signIn, screen, shot, record, idle, serverLog} = require('../../../probe');
const L = require('./lib.js');

const MODE = process.env.MODE || 'walk';
const CASES = {
    ojs: {
        walk: {id: 7, reviewer: 'phudson', name: 'Paul Hudson', search: 'Hudson', reviewerPath: true},
        nb: {id: 10, reviewer: 'amccrae', name: 'Aisla McCrae', search: 'McCrae',
            pairs: [{with: 'agallego', withName: 'Adela Gallego'}, {with: 'jnovak', withName: 'John Novak'}]},
    },
    omp: {
        walk: {id: 16, reviewer: 'agallego', name: 'Adela Gallego', search: 'Gallego', reviewerPath: false},
        nb: {id: 16, reviewer: 'agallego', name: 'Adela Gallego', search: 'Gallego',
            pairs: [{with: 'mpower', withName: 'Michael Power'}]},
    },
};

forEachApp(async (app) => {
    const c = CASES[app.name];
    if (!c) { console.log(`[t13045 ${app.name}] no review: not walked`); return; }
    const is35 = /3_5/.test(app.line || '');
    const o = {app: app.name, line: app.line || 'main', mode: MODE};
    const log = serverLog(app);
    const {page, close} = await launch(app);
    const step = async (key, fn) => {
        const from = log.mark();
        try { o[key] = await fn(); } catch (e) {
            o[key] = {threw: L.flat(e.message, 400)};
            record(`t13045-${MODE}-${key}-threw`, await screen(page).catch(() => ({url: page.url()})));
            await shot(page, `t13045-${MODE}-${key}-threw`).catch(() => {});
        }
        const lines = log.since(from, {only: `/${app.contextPath}/`});
        if (lines && lines.length) o[`${key}_serverLog`] = lines.slice(0, 20);
        console.log(`[t13045 ${app.name} ${MODE}] ${key}`, JSON.stringify(o[key]).slice(0, 2500));
        return o[key];
    };
    // dbarnes's workflow at the latest round (pressing "Round 2" in the side menu when it opens elsewhere)
    const editorRound2 = async (id) => {
        const modal = await L.openWorkflow(page, app, id);
        let heading = await L.workflowHeading(modal);
        if (!/Round 2/.test(heading || '')) {
            await modal.getByRole('navigation').getByText(/Round 2/).first().click().catch(() => {});
            await idle(page);
            heading = await L.workflowHeading(modal);
        }
        return {modal, heading};
    };
    const setup = async (s) => {
        await signIn(page, 'dbarnes');
        const modal = await L.openWorkflow(page, app, s.id);
        const before = await L.workflowHeading(modal);
        const d = await L.recordDecision(page, modal, 'Create New Review Round');
        const r2 = await editorRound2(s.id);
        const added = await L.addReviewer(page, r2.modal, {search: s.search, name: s.name, method: 'Open'});
        return {before, ...d, heading: r2.heading, added};
    };
    const editorTry = async (s, tick, tickNames, name, label) => {
        await signIn(page, 'dbarnes');
        const r2 = await editorRound2(s.id);
        if (is35) return {heading: r2.heading, ...(await L.tryDiscussion35(page, app, {subject: name, tickNames, message: 'Please look at figure 2 again.', label}))};
        return {heading: r2.heading, ...(await L.tryDiscussion(page, app, {name, tick, message: 'Please look at figure 2 again.', label}))};
    };
    try {
        if (MODE === 'nb') {
            const s = c.nb;
            await step('nbSetup', () => setup(s));
            for (const [i, p] of s.pairs.entries()) {
                await step(`nb_${p.with}`, () => editorTry(s, ['dbarnes', s.reviewer, p.with], ['Daniel Barnes', s.name, p.withName],
                    `pllr1209j neighbour ${i + 1}`, `t13045-nb-${p.with}`));
            }
        } else {
            const s = c.walk;
            await step('setup', () => setup(s));                                                                    // 1-3
            await step('editor', () => editorTry(s, ['dbarnes', s.reviewer], ['Daniel Barnes', s.name],             // 4
                'pllr1209j editor question', 't13045-4-editor'));
            if (s.reviewerPath) {
                await step('reviewer', async () => {                                                                // 5-6
                    await signIn(page, s.reviewer);
                    await L.openReview(page, app, s.id);
                    const accepted = await L.acceptAndGoToStep3(page);
                    if (is35) return {accepted, ...(await L.tryDiscussion35(page, app, {subject: 'pllr1209j reviewer question', tickNames: ['Daniel Barnes'], message: 'A question about the round 2 files.', label: 't13045-6-reviewer'}))};
                    return {accepted, ...(await L.tryDiscussion(page, app, {name: 'pllr1209j reviewer question', tick: [s.reviewer, 'dbarnes'], message: 'A question about the round 2 files.', label: 't13045-6-reviewer'}))};
                });
            }
        }
    } finally {
        record(`t13045-facts-${MODE}`, o);
        await idle(page).catch(() => {});
        await close();
    }
});
