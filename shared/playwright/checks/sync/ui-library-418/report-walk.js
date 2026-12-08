// Kept walk of docs/issues/2026-12-03-ui-library-418.md (U35 A19), re-verified 2026-12-08: a participant
// whose account a manager disables, or whom a manager removes from the journal, drops off the
// submission's "Participants" panel while the stage assignment stays stored (3.5 and main).
// Takes the report's Steps through the screens on PKP's default test dataset (harness.md "Dataset
// fleets"), as dbarnes, on OJS submission 2 (Review Round 1, Stephanie Berardo, Section editor),
// OMP submission 6 (Internal Review, David Buskins, Series editor) and OPS preprint 1 (Production,
// David Buskins, Moderator). walk.js beside it is the first reproduction, kept as it is.
//
//   Disabling:  1 the panel before; 2 Users & Roles › "Disable User"; 3 the panel; 4 the discussion
//               "Editor Recommendation" (OJS, OMP); 6 "Enable User", the panel. (Step 5, "Assign",
//               was dropped from the report's Steps on 2026-12-08; its read stays, as "5-assign". The
//               record keys keep this numbering: "6-*" is the report's step 5, "7-*" and "8-*" its 6 and 7.)
//   Removing:   7 Users & Roles › "Remove User" › "OK"; 8 the panel. When the row is listed (the fix
//               in), 8b its menu › "Remove" › "OK" and the stored assignment after.
//   NEIGHBOUR=1 (alone): "Disable User" on the participant (OJS: the author Carlo Corino too), then
//               "Assign" › the role › "Search"; the panel of a submission they are not assigned to
//               (OJS 9, OMP 4); OJS: submission 2's "Author Response" table.
//   REACH=1 (alone, OJS): submission 2's "Author Response" table with Carlo Corino enabled, disabled,
//               enabled again and removed ("Remove User"); then Stephanie Berardo's role rows in the
//               journal deleted, as 3.4's "Remove User" left them (`deleteAssignmentsByContextId()`),
//               and the panel read.
// Reads fixed when steps 3 and 8 list the participant.
// Reset first:  [PKP_E2E_LINE=<line>] npm run fleet-prep -- --feature <feature> --dataset <n> --reset
// Run:          [PKP_E2E_LINE=<line>] [NEIGHBOUR=1] PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/sync/ui-library-418/report-walk.js
// Records:      .reports/<feature>/<id>/{walk,neighbour}-<app>.json and a screen() per step.
const {forEachApp, launch, signIn, screen, shot, record, idle, serverLog} = require('../../../probe');
const K = require('./lib.js');

const CASES = {
    ojs: {id: 2, stageId: 3, who: 'sberardo', name: 'Stephanie Berardo', role: 'Section editor', discussion: 'Editor Recommendation',
        notAssigned: 9, author: {who: 'ccorino', name: 'Carlo Corino'}},
    omp: {id: 6, stageId: 2, who: 'dbuskins', name: 'David Buskins', role: 'Series editor', discussion: 'Editor Recommendation', notAssigned: 4},
    ops: {id: 1, stageId: 5, who: 'dbuskins', name: 'David Buskins', role: 'Moderator', discussion: null, notAssigned: null},
};
const NEIGHBOUR = !!process.env.NEIGHBOUR;
const REACH = !!process.env.REACH;
const {sql} = require('../../../probe');

forEachApp(async (app) => {
    const c = CASES[app.name];
    const email = (who) => `${who}@mailinator.com`;
    const o = {app: app.name, line: app.line || 'main', mode: REACH ? 'reach' : NEIGHBOUR ? 'neighbour' : 'walk', case: c};
    const {page, close} = await launch(app);
    const log = serverLog(app);
    const from = log.mark();
    const calls = [];
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(K.flat(e.message, 300)));
    page.on('response', async (r) => {
        if (/\/participants\/\d+/.test(r.url()) && r.request().method() === 'GET') {
            const body = await r.json().catch(() => null);
            calls.push({status: r.status(), url: r.url().replace(/^https?:\/\/[^/]+/, ''),
                names: Array.isArray(body) ? body.map((u) => `${u.fullName}${u.disabled ? ' (disabled)' : ''}`) : null});
        } else if (r.status() >= 500) {
            calls.push({status: r.status(), url: r.url().replace(/^https?:\/\/[^/]+/, '')});
        }
    });
    const step = async (key, extra = {}) => {
        o[key] = {...extra};
        record(`${o.mode}-${app.name}-${key}`, await screen(page).catch((e) => ({threw: K.flat(e.message, 200)})));
        await shot(page, `${o.mode}-${app.name}-${key}`).catch(() => {});
        console.log(`[${o.mode} ${app.name}] ${key}`, JSON.stringify(o[key]).slice(0, 1500));
    };
    // The panel on the submission's current stage, its request, and the participant's stored assignment.
    const look = async (key, id = c.id, stageId = c.stageId) => {
        calls.length = 0;
        await K.openWorkflow(page, app, id, stageId);
        await step(key, {panel: await K.panel(page, app), request: calls.slice(), stored: K.assignments(app, id, c.who), user: K.user(app, c.who)});
    };
    const assign = async (key) => {
        try {
            await K.openWorkflow(page, app, c.id, c.stageId);
            const {ParticipantsPanel, AssignParticipantWindow} = require('../../../pages/StageParticipantsPages.js');
            const p = new ParticipantsPanel(page, app.contextPath);
            await p.assignButton().first().click();
            const win = new AssignParticipantWindow(page);
            await win.expectOpen();
            await win.chooseRole(c.role);
            await win.search();
            const people = await win.peopleNames();
            await step(key, {role: c.role, people});
            await win.cancel();
        } catch (e) {
            await step(key, {threw: K.flat(e.message, 400)});
        }
    };
    const rowMenu = async () => {
        const {ParticipantsPanel} = require('../../../pages/StageParticipantsPages.js');
        const p = new ParticipantsPanel(page, app.contextPath);
        if (!(await p.row(c.name).count())) return null;
        await p.openMenu(c.name);
        const labels = await p.menuLabels();
        await p.closeMenu(c.name);
        return labels;
    };
    try {
        await signIn(page, 'dbarnes', {contextPath: app.contextPath});
        if (REACH) {
            if (!c.author) return;
            const table = async (key) => {
                await K.openWorkflow(page, app, c.id, c.stageId);
                await step(key, {rows: await K.authorResponseRows(page), panel: await K.panel(page, app)});
            };
            await table('r1-before');
            await step('r2-disable-author', await K.setDisabled(page, app, c.author.who, email(c.author.who), true));
            await table('r3-author-disabled');
            await step('r4-enable-author', await K.setDisabled(page, app, c.author.who, email(c.author.who), false));
            await step('r5-remove-author', await K.removeUser(page, app, c.author.name, email(c.author.who)));
            o['r5-remove-author'].roles = K.roles(app, c.author.who);
            await table('r6-author-removed');
            // the state 3.4's "Remove User" left: no role row in the journal at all, the assignment kept
            sql(app, `delete from user_user_groups where user_id = (select user_id from users where username = '${c.who}') and user_group_id in (select user_group_id from user_groups where context_id = 1)`);
            await look('r7-no-role-row');
            o['r7-no-role-row'].roles = K.roles(app, c.who);
        } else if (!NEIGHBOUR) {
            await look('1-before');
            await step('2-disable', await K.setDisabled(page, app, c.who, email(c.who), true));
            await look('3-after-disable');
            o['3-after-disable'].menu = await rowMenu().catch((e) => ({threw: K.flat(e.message, 300)}));
            if (c.discussion) {
                o['4-discussion'] = await K.discussion(page, app, c.discussion).catch((e) => ({threw: K.flat(e.message, 300)}));
                await step('4-discussion', o['4-discussion']);
            }
            await assign('5-assign');
            await step('6-enable', await K.setDisabled(page, app, c.who, email(c.who), false));
            await look('6-after-enable');
            await step('7-remove-user', await K.removeUser(page, app, c.name, email(c.who)));
            o['7-remove-user'].roles = K.roles(app, c.who);
            await look('8-after-remove-user');
            o['8-after-remove-user'].menu = await rowMenu().catch((e) => ({threw: K.flat(e.message, 300)}));
            if (Array.isArray(o['8-after-remove-user'].menu) && o['8-after-remove-user'].menu.includes('Remove')) {
                try {
                    const {ParticipantsPanel} = require('../../../pages/StageParticipantsPages.js');
                    const dialog = await new ParticipantsPanel(page, app.contextPath).openRemove(c.name);
                    await dialog.ok();
                    await K.sleep(1500);
                    await look('8b-removed');
                } catch (e) {
                    await step('8b-removed', {threw: K.flat(e.message, 400)});
                }
            }
        } else {
            await look('n1-before');
            await step('n2-disable', await K.setDisabled(page, app, c.who, email(c.who), true));
            if (c.author) {
                await step('n2-disable-author', await K.setDisabled(page, app, c.author.who, email(c.author.who), true));
                await K.openWorkflow(page, app, c.id, c.stageId);
                await step('n3-author-response', {rows: await K.authorResponseRows(page)});
            }
            await assign('n4-assign');
            if (c.notAssigned) {
                calls.length = 0;
                await K.openWorkflow(page, app, c.notAssigned, null);
                await step('n5-not-assigned', {submission: c.notAssigned, panel: await K.panel(page, app), request: calls.slice(),
                    stored: K.assignments(app, c.notAssigned, c.who)});
            }
        }
    } catch (e) {
        o.error = K.flat(e.stack || e.message, 1200);
        await shot(page, `${o.mode}-${app.name}-error`).catch(() => {});
        console.log(`[${o.mode} ${app.name}] error`, o.error);
    } finally {
        o.pageErrors = pageErrors;
        o.serverLog = log.since(from, {only: `/${app.contextPath}/`}).slice(0, 20);
        record(`${o.mode}-${app.name}`, o);
        await idle(page).catch(() => {});
        await close();
    }
});
