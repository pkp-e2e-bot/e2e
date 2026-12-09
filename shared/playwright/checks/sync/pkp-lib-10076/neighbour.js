// Neighbour check of fix.diff (docs/issues/2026-11-25-pkp-lib-10076.md): the fix lets an assistant
// assigned to the REVIEW stage see declined and cancelled reviewers; an assistant assigned only to
// another stage must still not see them. Runs alone, on a freshly reset dataset fleet, with the fix
// in and out; walk.js takes the report's Steps and is left as it is.
//
// OJS submission 3 (Copyediting; mfritz assigned as Copyeditor; amccrae and agallego round 1 not
// responded) / OMP submission 7 (Copyediting; mfritz Copyeditor; agallego round 1 not responded):
//   N1. agallego opens the review request, "Decline Review Request", then the window's button.
//   N2. dbarnes opens the submission's review round 1: the "Reviewers" table (control: the declined row).
//   N3. mfritz (Copyeditor, never given the review stage): her dashboard row, then the submission's
//       review round 1 ("Review Round 1" in the side menu) as far as it opens for her; and the review assignments the pages' own
//       requests returned for the submission (read from the browser's traffic, nothing sent by hand).
// Expected with the fix in and out alike: no "Request Declined" row and no declined assignment for mfritz.
//
// Reset first:  npm run fleet-prep -- --feature <feature> --dataset <n> --reset
// Run:          PROBE_FEATURE=<feature> PROBE_AGENT=<id> PROBE_RUN=<nb-in|nb-out> node bin/probe.js ojs,omp shared/playwright/checks/sync/pkp-lib-10076/neighbour.js
// Facts: .reports/<feature>/<id>/neighbour[-<run>]-<app>.json; holds when `assistant.declinedSeen` is
// false and `editor.rows` shows the declined row.
const {forEachApp, launch, signIn, signOut, screen, shot, record} = require('../../../probe');
const H = require('./lib.js');

const NB = {
    ojs: {id: 3, decline: {username: 'agallego', name: 'Adela Gallego'}},
    omp: {id: 7, decline: {username: 'agallego', name: 'Adela Gallego'}},
};

forEachApp(async (app) => {
    const c = NB[app.name];
    if (!c) {
        console.log(`[neighbour ${app.name}] no review stage: not walked`);
        return;
    }
    const o = {app: app.name, line: app.line || 'main', submissionId: c.id};
    const {page, close} = await launch(app);
    page.setDefaultNavigationTimeout(120_000); // a loaded workstation can hold "load" past 30 s
    page.setDefaultTimeout(60_000);
    const seen = H.watchReviewAssignments(page, c.id);
    let n = 0;
    const step = async (key, fn) => {
        try {
            o[key] = await fn();
        } catch (e) {
            o[key] = {threw: H.flat(e.message, 600)};
        }
        console.log(`[neighbour ${app.name}] ${key}`, JSON.stringify(o[key]).slice(0, 2000));
        const label = `nb-${String(++n).padStart(2, '0')}-${key}`;
        record(label, await screen(page).catch(() => ({url: page.url()})));
        await shot(page, label).catch(() => {});
        record('neighbour', o);
        return o[key];
    };
    const as = (username) => signIn(page, username, {contextPath: app.contextPath});
    try {
        await step('decline', async () => {                                            // N1
            await as(c.decline.username);
            return H.decline(page, app, c.id);
        });
        await step('editor', async () => {                                             // N2
            await as('dbarnes');
            seen.reset();
            const opened = await H.openReviewRound(page, app, c.id, 1);
            const rows = await H.readReviewers(page);
            return {opened, ...rows, data: seen.latest()};
        });
        await step('assistantDashboard', async () => {                                 // N3a
            await as(H.ASSISTANT.username);
            seen.reset();
            const out = await H.findInViews(page, app, c.id);
            out.data = seen.latest();
            return out;
        });
        await step('assistant', async () => {                                          // N3b
            seen.reset();
            const opened = await H.openReviewRound(page, app, c.id, 1);
            const rows = await H.readReviewers(page);
            const data = seen.latest();
            const declinedRow = (rows.rows || []).some((r) => /declined/i.test(r.text) || r.text.includes(c.decline.name));
            const declinedData = (data.assignments || []).some((a) => a.declined || (a.reviewerFullName || '').includes(c.decline.name));
            return {opened, ...rows, data, declinedSeen: declinedRow || declinedData || (o.assistantDashboard?.data?.assignments || []).some((a) => a.declined)};
        });
        await signOut(page).catch(() => {});
    } finally {
        o.responsesWithAssignments = seen.all().length;
        record('neighbour', o);
        console.log(JSON.stringify(o, null, 1));
        await close();
    }
});
