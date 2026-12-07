// Issue report docs/issues/2026-10-28-pkp-lib-8887.md (U23 A1, pkp-e2e#1149): the editorial
// dashboard offers its "Declined" view to managers and authors only, so a section editor (series
// editor, moderator) or an assistant never finds a declined submission they are assigned to in
// any view of the dashboard. Self-contained (helpers in lib.js here); declined-view.js beside it
// is the sync's earlier reproduction and stays as it is.
// Takes the report's Steps on PKP's default test dataset (a dataset fleet); every state is made
// through the screens. The declined submission: OJS 18 (declined in Submission; dbuskins,
// sberardo assigned), OPS 4 (declined in Production; dbuskins, sberardo), OMP 6 (dbarnes declines
// it from Internal Review here; dbuskins, minoue assigned).
// Modes (WALK_MODE):
//   steps (default): setup (OJS, OMP: admin gives svogt "Funding coordinator"; dbarnes assigns
//     Sarah Vogt as Funding coordinator; OMP: dbarnes declines book 6), then per user (dbarnes,
//     dbuskins, svogt on OJS and OMP, and the unassigned section editor: minoue, OMP sberardo):
//     1 the side menu's views with counts, 2 every view opened and whether it lists the
//     submission (the Declined view recorded), 3 main: "Search submissions" for the title
//     (3.5: whether the box exists), 4 the workflow by its address.
//   nb: the neighbour check of the fix trial, run alone on a fresh reset: OMP declines book 6
//     first; then the manager rvaca (Declined must list it, as before) and the copyeditor mfritz
//     (OJS, OMP: an assistant assigned to no declined submission; Declined must list nothing).
// Fixed when: `dbuskins 1 views` (and `svogt 1 views`) list "Declined (1)" and
// `… 2 views listing <id>` names "Declined"; nb: `mfritz 2 Declined view` lists no row.
// Reset first: npm run fleet-prep -- --feature <feature> --dataset <n> --reset
// Run: PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/sync/pkp-lib-8887/walk.js
//      (PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 in front for 3.5; WALK_MODE=nb for the neighbour)
const {forEachApp, launch, signIn, signOut, screen, record, idle} = require('../../../probe');
const L = require('./lib.js');

const MODE = process.env.WALK_MODE || 'steps';
const CASES = {
    ojs: {id: 18, words: 'Self-Organization', assistant: true, decline: false, other: 'minoue'},
    omp: {id: 6, words: 'Information Literacy', assistant: true, decline: true, other: 'sberardo'},
    ops: {id: 4, words: 'Genetic transformation', assistant: false, decline: false, other: 'minoue'},
};
const COORD = {username: 'svogt', name: 'Sarah Vogt', role: 'Funding coordinator'};

forEachApp(async (app) => {
    if (!app.dataset) throw new Error('walk.js runs on a dataset fleet (fleet-prep --dataset n --reset)');
    const c = CASES[app.name];
    const ctx = app.contextPath;
    const main = !(app.line && /3_5/.test(app.line));
    const facts = {app: app.name, line: app.line || 'main', mode: MODE, item: c.id};
    const fact = (k, v) => {
        facts[k] = v;
        console.log(`[fact] ${app.name} ${k}: ${JSON.stringify(v).slice(0, 2000)}`);
    };
    const step = async (k, fn) => { try { fact(k, await fn()); } catch (e) { fact(k, {error: L.flat(e.message, 400)}); } };
    const {page, close} = await launch(app);
    try {
        // Setup
        if (MODE === 'steps' && c.assistant) {
            await signIn(page, 'admin');
            await step('setup role given', () => L.giveRoleAsAdmin(page, app, {username: COORD.username, role: COORD.role}));
            await signOut(page).catch(() => {});
        }
        await signIn(page, 'dbarnes', {contextPath: ctx});
        if (MODE === 'steps' && c.assistant) {
            await step('setup coordinator assigned', () => L.assignAs(page, app, c.id, {role: COORD.role, personName: COORD.name}));
        }
        if (c.decline) {
            await L.openWorkflow(page, app, c.id);
            await step('setup decline', () => L.decide(page, 'Decline Submission'));
        }
        await signOut(page).catch(() => {});

        const users = MODE === 'nb'
            ? ['rvaca', ...(c.assistant ? ['mfritz'] : [])]
            : ['dbarnes', 'dbuskins', ...(c.assistant ? [COORD.username] : []), c.other];
        for (const u of users) {
            await signIn(page, u, {contextPath: ctx});
            // 1
            await page.goto(app.url(`/index.php/${ctx}/en/dashboard/editorial`));
            await idle(page);
            await page.locator('#app-nav').waitFor({timeout: L.T});
            const vs = await L.views(page);
            fact(`${u} 1 views`, vs.map((v) => `${v.label}${v.count == null ? '' : ` (${v.count})`}`));
            // 2
            const where = [];
            for (const v of vs) {
                if (!v.href || !/currentViewId=/.test(v.href)) continue;
                if (v.count === 0 && !/^Declined/.test(v.label)) continue; // an empty view lists nothing
                await page.goto(new URL(v.href, page.url()).toString());
                const l = await L.listed(page);
                if (l.ids.includes(c.id)) where.push(l.heading);
                if (/^Declined/.test(v.label)) {
                    fact(`${u} 2 Declined view`, l);
                    record(`${MODE}-${u}-declined`, await screen(page));
                }
            }
            fact(`${u} 2 views listing ${c.id}`, where);
            if (MODE === 'steps') {
                // 3
                if (main) {
                    await step(`${u} 3 search "${c.words}"`, async () => {
                        const {EditorialDashboardPage} = require('../../../pages/EditorialDashboardPage.js');
                        const dash = new EditorialDashboardPage(page, ctx);
                        await page.goto(dash.url());
                        await dash.globalSearch(c.words);
                        return L.listed(page);
                    });
                    record(`${MODE}-${u}-search`, await screen(page));
                } else {
                    fact(`${u} 3 search box`, await page.locator('#app-nav').getByRole('searchbox').count());
                }
                // 4
                if (u !== c.other) {
                    await step(`${u} 4 workflow by address`, async () => {
                        await L.openWorkflow(page, app, c.id);
                        const dlg = page.locator('[role="dialog"]:visible').first();
                        return {open: await dlg.isVisible().catch(() => false), head: L.flat(await dlg.innerText().catch(() => page.locator('body').innerText()), 300)};
                    });
                }
            }
            await signOut(page).catch(() => {});
        }
    } finally {
        record(`${MODE}-walk-facts`, facts);
        await close();
    }
});
