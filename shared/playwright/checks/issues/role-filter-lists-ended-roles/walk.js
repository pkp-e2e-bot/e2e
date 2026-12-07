// Issue report docs/issues/pkp-lib-13873-role-filter-lists-ended-roles.md (pkp/pkp-lib#13873):
// a user whose role has ended is still listed when the users grid is filtered by that role.
// Takes the report's Steps on PKP's default test dataset, all three apps (OJS and OMP: Stephen
// Hellier's "Layout Editor" role; OPS: Carlo Corino's "Author" role, lib.js CASE):
//   1. sign in as rvaca
//   2-3. Settings › Users & Roles › the user's "Edit" › "Remove Role" on the role, then "Remove Role"
//   4. the list again: the user's "Roles" cell (control)
//   5-6. "Merge user" on "Minoti Inoue": "Search", the role chosen, "Search"
//   7-8. as admin: Administration › Hosted … › "Settings wizard" › "Users": the same filter
// DASH=1 takes the dashboard steps alone: rvaca presses "Remove User" on David Buskins (his one
// editorial role), then Dashboard › "Active submissions" › "Filters", types "Buskins" in the
// "Assigned To" field, records what it offers, picks him if offered and applies the filter.
// NB=1 is the neighbour check for a fix trial, alone: rvaca presses "Remove User" on David
// Buskins (his one editorial role, shown on the masthead), then the Users & Roles list (search
// "Buskins"), "Editorial Masthead" and "Editorial History", each read before and after.
// Reset first: npm run fleet-prep -- --feature <feature> --dataset <n> --reset
// Run: PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/role-filter-lists-ended-roles/walk.js
//      (PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 in front for 3.5; PROBE_RUN=fix|nb-in|nb-out for the fix trial)
const {forEachApp, launch, signIn, signOut, screen, record, idle} = require('../../../probe');
const L = require('./lib');

forEachApp(async (app) => {
    if (!app.dataset) throw new Error('walk.js runs on a dataset fleet (fleet-prep --dataset n --reset)');
    const nb = !!process.env.NB;
    const dash = !!process.env.DASH;
    const c = L.CASE[app.name];
    const facts = {app: app.name, line: app.line || 'main', mode: dash ? 'dashboard' : nb ? 'neighbour' : 'steps', case: c};
    const fact = (k, v) => {
        facts[k] = v;
        console.log(`[fact] ${app.name} ${k}: ${JSON.stringify(v).slice(0, 2500)}`);
    };
    const step = async (k, fn) => { try { const v = await fn(); fact(k, v); return v; } catch (e) { fact(k, {error: L.flat(e.message, 400)}); return null; } };
    const {page, close} = await launch(app);
    const errs = [];
    page.on('pageerror', (e) => errs.push(L.flat(e.message, 200)));
    const fails = [];
    page.on('response', (r) => { if (r.status() >= 400) fails.push(`${r.status()} ${r.request().method()} ${L.rel(r.url()).slice(0, 160)}`); });
    try {
        if (dash) {
            await signIn(page, 'rvaca', {contextPath: app.contextPath});
            const usersCalls = [];
            page.on('response', (r) => { if (/\/api\/v1\/users\?/.test(r.url())) usersCalls.push(`${r.status()} ${L.rel(r.url()).slice(0, 220)}`); });
            await step('d1 assigned submissions (Buskins)', () => L.assignedCount(app, 'dbuskins'));
            await step('d2 remove user', async () => {
                const {RemoveUserDialog} = L.pages();
                const list = await L.openUsersList(app, page, 'Buskins');
                await L.rowAction(list, 'David Buskins', 'Remove User');
                const dialog = new RemoveUserDialog(page);
                await dialog.expectOpen();
                const r = await dialog.ok();
                return {status: r.status()};
            });
            const picked = await step('d3 dashboard "Assigned To" typed "Buskins"', () => L.dashboardAssignedTo(app, page, 'Buskins', 'David Buskins'));
            record('d3-dashboard', await screen(page));
            fact('d users API calls', usersCalls);
            void picked;
        } else if (nb) {
            await step('nb masthead before', () => L.publicPage(app, page, '/about/editorialMasthead'));
            await step('nb history before', () => L.publicPage(app, page, '/about/editorialHistory'));
            await signIn(page, 'rvaca', {contextPath: app.contextPath});
            await step('nb list before', async () => L.listRows(await L.openUsersList(app, page, 'Buskins')));
            await step('nb remove user', async () => {
                const {RemoveUserDialog} = L.pages();
                const list = await L.openUsersList(app, page, 'Buskins');
                await L.rowAction(list, 'David Buskins', 'Remove User');
                const dialog = new RemoveUserDialog(page);
                await dialog.expectOpen();
                const text = L.flat(await dialog.dialog.innerText(), 400);
                const r = await dialog.ok();
                return {dialogText: text, status: r.status()};
            });
            await step('nb list after (search "Buskins")', async () => {
                const list = await L.openUsersList(app, page, 'Buskins');
                return {rows: await L.listRows(list), heading: L.flat(await page.getByRole('heading', {name: /^Current Users \(/}).first().innerText())};
            });
            record('nb-list', await screen(page));
            await signOut(page).catch(() => {});
            await step('nb masthead after', () => L.publicPage(app, page, '/about/editorialMasthead'));
            record('nb-masthead', await screen(page));
            await step('nb history after', () => L.publicPage(app, page, '/about/editorialHistory'));
            record('nb-history', await screen(page));
        } else {
            // 1
            await signIn(page, 'rvaca', {contextPath: app.contextPath});
            // 2
            await step('2 list row before', async () => L.listRows(await L.openUsersList(app, page, c.search)));
            const list = await L.openUsersList(app, page, c.search);
            await L.rowAction(list, c.user, 'Edit');
            // 3
            await step(`3 remove role "${c.role}"`, () => L.removeRole(page, c.role));
            record('3-user-roles', await screen(page));
            // 4
            await step('4 list row after', async () => L.listRows(await L.openUsersList(app, page, c.search)));
            record('4-list', await screen(page));
            // 5
            await step('5 open "Merge user" on Minoti Inoue', async () => {
                const {MergeUserWindow} = L.pages();
                const l = await L.openUsersList(app, page, 'Inoue');
                await L.rowAction(l, 'Minoti Inoue', 'Merge user');
                await new MergeUserWindow(page).expectOpen();
                return true;
            });
            // 6
            const merge = await step(`6 merge window filtered by "${c.role}"`, async () => {
                const {MergeUserWindow} = L.pages();
                return L.filterGridByRole(page, new MergeUserWindow(page).grid, c.role);
            });
            if (merge && merge.rows) fact('6 names listed', L.gridNames(merge));
            record('6-merge-filtered', await screen(page));
            // 7
            await signIn(page, 'admin');
            const wizard = await step('7 Settings wizard "Users" tab', async () => {
                const {HostedContextsPage} = L.pages();
                const hosted = new HostedContextsPage(page, {hostedLabel: c.hosted});
                await hosted.gotoFromAdministration();
                await hosted.openSettingsWizard(app.contextPath);
                await hosted.openWizardTab('Users');
                return {url: L.rel(page.url())};
            });
            // 8
            if (wizard && !wizard.error) {
                const {HostedContextsPage, UserGrid} = L.pages();
                const hosted = new HostedContextsPage(page, {hostedLabel: c.hosted});
                const read = await step(`8 wizard "Users" filtered by "${c.role}"`, () => L.filterGridByRole(page, new UserGrid(page, hosted.wizardGridPanel()), c.role));
                if (read && read.rows) fact('8 names listed', L.gridNames(read));
                record('8-wizard-filtered', await screen(page));
            }
        }
        await idle(page).catch(() => {});
        fact('errors', {script: errs, responses4xx5xx: fails});
    } finally {
        record(dash ? 'dash-facts' : nb ? 'nb-facts' : 'facts', facts);
        await close();
    }
});
