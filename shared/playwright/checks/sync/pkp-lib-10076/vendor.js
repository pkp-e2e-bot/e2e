// pkp/dev-team#374's case of docs/issues/2026-11-25-pkp-lib-10076.md: a section (series) editor of
// the context who also holds a journal's own assistant-level role with every stage, assigned to the
// submission only in that assistant role, does not see the declined and cancelled reviewers in the
// "Reviewers" table; assigned as Section (Series) editor too, she does (the control).
// Runs right after walk.js on the same install (walk.js left OJS submission 12 / OMP submission 2
// with one cancelled and one declined reviewer), on PKP's default test dataset. The kit builds
// nothing; every step is a screen. OPS has no review stage: not walked.
//
//   9.  admin: Settings > Users & Roles > "Roles" > "Create New Role": "Assistant", "u27dt374 Vendor",
//       "U27V", every "Stage Assignment" box, "OK".
//   10. admin: Administration > Hosted Journals (Presses) > "Settings wizard" > "Users": Minoti Inoue
//       (minoue, Section editor / Series editor in the dataset), "Edit User", tick the role, "OK".
//   11. dbarnes: the submission's "Participants" > "Assign": "u27dt374 Vendor", Minoti Inoue, "OK".
//   12. minoue: her dashboard row, then the submission's "Reviewers".
//   13. dbarnes: "Assign": "Section editor" (OMP "Series editor"), Minoti Inoue, "OK".
//   14. minoue: the dashboard row and "Reviewers" again.
// Every step is recorded and none throws, so the same script reads the state a fix brings.
//
// Reset first, then walk.js, then this:
//   npm run fleet-prep -- --feature <feature> --dataset <n> --reset
//   PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js ojs,omp shared/playwright/checks/sync/pkp-lib-10076/walk.js
//   PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js ojs,omp shared/playwright/checks/sync/pkp-lib-10076/vendor.js
// (PKP_E2E_LINE=stable-3_5_0 in front of all three for 3.5.)
// Facts: .reports/<feature>/<id>/vendor-<app>.json. Fixed when `vendorRows.rows` lists the
// "Request Cancelled" and "Request Declined" rows (today: "No Items"); `controlRows.rows` lists them
// with the fix in and out.
const {forEachApp, launch, signIn, signOut, screen, shot, record} = require('../../../probe');
const H = require('./lib.js');

forEachApp(async (app) => {
    const c = H.CASES[app.name];
    if (!c) {
        console.log(`[vendor ${app.name}] no review stage: not walked`);
        return;
    }
    const V = H.VENDOR;
    const o = {app: app.name, line: app.line || 'main', submissionId: c.id};
    const {page, close} = await launch(app);
    page.setDefaultNavigationTimeout(120_000); // a loaded workstation can hold "load" past 30 s
    page.setDefaultTimeout(60_000);
    const api = H.watchUserStages(page, c.id);
    let n = 8;
    const step = async (key, fn) => {
        try {
            o[key] = await fn();
        } catch (e) {
            o[key] = {threw: H.flat(e.message, 600)};
        }
        console.log(`[vendor ${app.name}] ${key}`, JSON.stringify(o[key]).slice(0, 2500));
        const label = `vendor-${String(++n).padStart(2, '0')}-${key}`;
        record(label, await screen(page).catch(() => ({url: page.url()})));
        await shot(page, label).catch(() => {});
        record('vendor', o);
        return o[key];
    };
    const as = (username) => signIn(page, username, {contextPath: app.contextPath});
    const readAs = async () => {
        api.reset();
        const dashboard = await H.findInViews(page, app, c.id);
        await H.openReviewStage(page, app, c.id);
        const rows = await H.readReviewers(page);
        return {dashboard: {view: dashboard.openedView || dashboard.viewHeading, row: dashboard.row}, ...rows, api: api.latest()};
    };
    try {
        await step('createRole', async () => {                                          // 9
            await signIn(page, 'admin');
            return H.createRoleAllStages(page, app, {name: V.role, abbrev: V.abbrev, level: 'Assistant'});
        });
        await step('giveRole', () => H.giveRoleAsAdmin(page, app, {username: V.username, role: V.role}));   // 10
        await step('assignVendor', async () => {                                         // 11
            await as('dbarnes');
            return H.assignAs(page, app, c.id, {role: V.role, personName: V.name});
        });
        await step('vendorRows', async () => {                                           // 12
            await as(V.username);
            return readAs();
        });
        await step('assignEditor', async () => {                                         // 13
            await as('dbarnes');
            return H.assignAs(page, app, c.id, {role: V.editorRole[app.name], personName: V.name});
        });
        await step('controlRows', async () => {                                          // 14
            await as(V.username);
            return readAs();
        });
        await signOut(page).catch(() => {});
    } finally {
        record('vendor', o);
        console.log(JSON.stringify(o, null, 1));
        await close();
    }
});
