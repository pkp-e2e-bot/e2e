// pkp/pkp-lib#13757 (issue report docs/issues/pkp-lib-13757-tasks-window-fails-on-task-of-deleted-object.md):
// one task whose object is gone makes the user's whole "Tasks" window fail. On PKP's default test dataset
// (a dataset fleet, harness.md "Dataset fleets"), context `publicknowledge`.
//
//   MODE=walk (default; OJS, the report's Steps: a journal's fee request is the one task the screens leave behind)
//     1-2  as dbarnes: Settings › Distribution › "Payments": "Enable", "US Dollar", "Manual Fee Payment",
//          instructions "Pay by bank transfer.", "Save"; the side menu read before and after a reload of
//          the page; "Payments" › "Payment Types": "Article Processing Charge" 50, "Save"
//     3    submission 4 (and 8, the control): "Accept and Skip Review" with "Request publication fee (50 USD)"
//     4-6  submission 4: sent back from Copyediting, "Decline Submission"; opened from the dashboard's
//          "Declined" view, "Delete" › "Confirm"
//     7-8  as cmontgomerie (the author of 4): "Tasks": the list request's answer, the window, the server log;
//          when the fee row is listed (the fixed code), the row pressed, then ticked and "Delete"
//     control  as eostrom (the author of 8, which exists): "Tasks" lists the fee task with its title
//   MODE=row (all three apps; the issue's own route, a check and not the report's Steps)
//     the row a reviewer's task is (EditorAction::addReviewer(): level 3, type 16777227, assoc type 517),
//     pointing at a review assignment id that does not exist, inserted by SQL for dbuskins; he opens
//     "Tasks"; when the row is listed (the fixed code) it is pressed, then ticked and "Delete". The row is
//     removed by SQL at the end.
//     KIND=discussion in front: the row of a discussion's task instead (level 3, type 16777249, assoc type
//     1048586), pointing at a discussion id that does not exist.
//   MODE=neighbour (all three apps; runs alone)
//     as dbuskins, and on OJS as eostrom: "Tasks", the rows (id, sentence, title) of tasks whose objects exist
//
// Reset first:  npm run fleet-prep -- --feature issues-lv1209a --dataset 1 --reset
// Run (main):   PROBE_FEATURE=issues-lv1209a PROBE_AGENT=lv1209a node bin/probe.js ojs shared/playwright/checks/issues/tasks-window-fails-on-task-of-deleted-object/walk.js
//               MODE=row … node bin/probe.js all …; MODE=neighbour … node bin/probe.js all …
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lv1209a-3_5 in front, after the line's reset
// Facts: .reports/<feature>/<agent>/facts-<mode>[-<run>]-<app>.json
// Each step records what it saw rather than throwing, so the same script shows the fixed code's behaviour.
const {forEachApp, launch, signIn, record, serverLog, sql} = require('../../../probe');

const MODE = process.env.MODE || 'walk';
const KIND = process.env.KIND || 'reviewer';
// the row of MODE=row: what the task's type and assoc type are, and where its object would be stored
const ROWS = {
    reviewer: {type: 16777227, assocType: 517, object: () => ['review_assignments', 'review_id']},
    discussion: {type: 16777249, assocType: 1048586, object: (app) => (app.line && app.line !== 'main' ? ['queries', 'query_id'] : ['edit_tasks', 'edit_task_id'])},
};
const DELETED = {id: 4, author: 'cmontgomerie', title: 'Computer Skill Requirements for New and Existing Teachers'};
const KEPT = {id: 8, author: 'eostrom', title: 'Traditions and Trends in the Study of the Commons'};
const BACK = ['Cancel Copyediting', 'Move to Submission', 'Move to Review', 'Back to Submission', 'Back to Review'];

forEachApp(async (app) => {
    if (MODE === 'walk' && app.name !== 'ojs') return; // the fee request exists only on a journal
    if (!app.dataset) throw new Error('walk.js runs on a dataset fleet');
    const L = require('./lib');
    const facts = {app: app.name, line: app.line || 'main', mode: MODE};
    const step = async (name, fn) => {
        try {
            facts[name] = await fn();
        } catch (e) {
            facts[name] = {failed: String(e.stack || e).split('\n').slice(0, 4).join(' | ')};
        }
        console.log(`[${app.name}] ${name}: ${JSON.stringify(facts[name]).slice(0, 2500)}`);
        return facts[name];
    };
    const log = serverLog(app);
    const {page, close} = await launch(app);
    page.on('dialog', async (d) => {
        await d.accept().catch(() => {});
    });

    /** "Tasks" as the signed-in user; when `deadId` is listed, the row pressed, then ticked and "Delete". */
    const tasks = async (name, landing, deadRow) => {
        const from = log.mark();
        const {out, dialog} = await L.openTasks(page, app, landing, name);
        out.log = log.since(from);
        const dead = deadRow && out.rows.find(deadRow);
        if (dead) {
            const pressFrom = log.mark();
            out.deadRowPressed = await L.pressTask(page, dialog, dead.id, name);
            out.deadRowPressed.log = log.since(pressFrom);
            const again = await L.openTasks(page, app, landing, `${name}-again`);
            out.deadRowDeleted = await L.deleteTask(page, again.dialog, dead.id);
        }
        return out;
    };

    try {
        if (MODE === 'walk') {
            await signIn(page, 'dbarnes', {contextPath: app.contextPath});
            await step('1 payments', () => L.setUpPayments(page, app, {currency: 'USD', instructions: 'Pay by bank transfer.'}));
            await step('2 apc', () => L.setApc(page, app, 50));
            for (const s of [DELETED, KEPT]) await step(`3 fee request ${s.id}`, () => L.decide(page, app, s.id, ['Accept and Skip Review'], `accept-${s.id}`));
            await step('3 stored', () => L.stored(app));
            await step('4 back from copyediting', () => L.decide(page, app, DELETED.id, BACK, 'back'));
            await step('5 decline', () => L.decide(page, app, DELETED.id, ['Decline Submission'], 'decline'));
            await step('6 delete', () => L.deleteSubmission(page, app, DELETED.id, {view: 'Declined', title: DELETED.title}));
            await step('6 stored', () => L.stored(app));
            await signIn(page, DELETED.author, {contextPath: app.contextPath});
            await step('7-8 author of the deleted submission', () => tasks('victim', 'mySubmissions', (r) => r.sentence === L.FEE_DUE));
            await signIn(page, KEPT.author, {contextPath: app.contextPath});
            await step('control author of the kept submission', () => tasks('control', 'mySubmissions'));
            await step('end stored', () => L.stored(app));
        } else if (MODE === 'row') {
            const userId = sql(app, "SELECT user_id FROM users WHERE username = 'dbuskins'");
            const contextId = sql(app, `SELECT ${app.contextTables.id} FROM ${app.contextTables.table} WHERE path = '${app.contextPath}'`);
            const row = ROWS[KIND];
            if (!row) throw new Error(`KIND=${KIND}: reviewer or discussion`);
            const [table, key] = row.object(app);
            facts.kind = KIND;
            facts.noSuchObject = sql(app, `SELECT count(*) FROM ${table} WHERE ${key} = 999999`);
            sql(app, `INSERT INTO notifications (context_id, user_id, level, type, date_created, assoc_type, assoc_id) VALUES (${Number(contextId)}, ${Number(userId)}, 3, ${row.type}, NOW(), ${row.assocType}, 999999)`);
            const rowId = sql(app, `SELECT max(notification_id) FROM notifications WHERE user_id = ${Number(userId)} AND assoc_type = ${row.assocType} AND assoc_id = 999999`);
            facts.inserted = {notificationId: rowId, userId, contextId, table};
            try {
                await signIn(page, 'dbuskins', {contextPath: app.contextPath});
                await step('tasks with the row', () => tasks('row', 'editorial', (r) => r.id === String(rowId)));
            } finally {
                sql(app, `DELETE FROM notifications WHERE notification_id = ${Number(rowId)}`);
            }
        } else if (MODE === 'neighbour') {
            await signIn(page, 'dbuskins', {contextPath: app.contextPath});
            await step('dbuskins', () => tasks('nb-dbuskins', 'editorial'));
            if (app.name === 'ojs') {
                await signIn(page, KEPT.author, {contextPath: app.contextPath});
                await step('eostrom', () => tasks('nb-eostrom', 'mySubmissions'));
            }
        } else {
            throw new Error(`MODE=${MODE}: walk, row or neighbour`);
        }
    } finally {
        record(`facts-${MODE}${MODE === 'row' && KIND !== 'reviewer' ? `-${KIND}` : ''}`, facts);
        await close();
    }
});
