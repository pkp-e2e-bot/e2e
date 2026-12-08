// pkp/pkp-lib#13797 (issue report docs/issues/pkp-lib-13797-deleted-task-click-server-error.md): a task
// deleted in another tab, then clicked in a "Tasks" window that still lists it, answers HTTP 500. The steps
// of the report, through the screens, on PKP's default dataset, as dbuskins (a task in each app):
//   MODE=walk (default)
//     tab 1, 3, 4  "Tasks" opened; they list the task
//     tab 2        "Tasks", the task's box ticked, "Delete"
//     tab 1        the task's text clicked (redirect=1): the answer, the page after, the server log
//     tab 3, 4     the task's box ticked, "Mark Read" / "Mark New": the answers and the server log
//   MODE=neighbour
//     tab 1        "Tasks", a task that exists clicked: the address it opens, and that it is marked read
//
//   PROBE_FEATURE=issues-lt1208e PROBE_AGENT=lt1208e node bin/probe.js all shared/playwright/checks/issues/deleted-task-click-server-error/walk.js
//   (MODE=neighbour in front for the neighbour; 3.5: PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lt1208e-3_5.)
// Each step records what it saw rather than throwing, so the same script shows the fixed code's behaviour.
const {forEachApp, launch, signIn, signOut, record, serverLog, sql} = require('../../../probe');
const L = require('./lib.js');

const MODE = process.env.MODE || 'walk';

forEachApp(async (app) => {
    const facts = {app: app.name, line: app.line || 'main', mode: MODE};
    const step = async (name, fn) => {
        try {
            facts[name] = await fn();
        } catch (e) {
            facts[name] = {failed: String(e.stack || e).split('\n').slice(0, 4).join(' | ')};
        }
        console.log(`[${app.name}]`, name, JSON.stringify(facts[name]));
        return facts[name];
    };
    const log = serverLog(app);
    const userId = sql(app, "select user_id from users where username = 'dbuskins'");
    const readState = (id) => sql(app, `select coalesce(to_char(date_read, 'YYYY-MM-DD HH24:MI'), 'unread') from notifications where notification_id = ${Number(id)}`) || 'no such row';
    const {page, close} = await launch(app);
    const dialogs = [];
    page.context().on('page', (p) => p.on('dialog', async (d) => {
        dialogs.push({type: d.type(), message: L.flat(d.message(), 300)});
        await d.accept().catch(() => {});
    }));
    page.on('dialog', async (d) => {
        dialogs.push({type: d.type(), message: L.flat(d.message(), 300)});
        await d.accept().catch(() => {});
    });
    try {
        await signIn(page, 'dbuskins', {contextPath: app.contextPath});
        const tab1 = await L.openTasks(page, app);
        const before = await step('tasks', async () => ({rows: await L.rows(tab1), ...(await L.keep(page, `${MODE}-tasks`))}));
        const id = before.rows && before.rows[0] && before.rows[0].id;
        facts.taskId = id;
        facts.userId = userId;
        if (!id) throw new Error('dbuskins has no task');

        if (MODE === 'neighbour') {
            const from = log.mark();
            await step('click', () => L.clickTask(page, tab1, id));
            await step('after', () => L.keep(page, 'neighbour-after'));
            facts.readState = readState(id);
            facts.log = log.since(from);
            return;
        }

        const ctx = page.context();
        const t3 = await ctx.newPage();
        const tab3 = await L.openTasks(t3, app);
        const t4 = await ctx.newPage();
        const tab4 = await L.openTasks(t4, app);
        const t2 = await ctx.newPage();
        const tab2 = await L.openTasks(t2, app);
        await step('delete', async () => ({...(await L.bulk(t2, tab2, id, 'Delete')), rowsAfter: await L.rows(tab2), row: sql(app, `select count(*) from notifications where notification_id = ${Number(id)}`)}));
        await L.keep(t2, 'walk-tab2-deleted');

        await page.bringToFront();
        await step('stillListed', async () => (await L.rows(tab1)).some((r) => r.id === id));
        let from = log.mark();
        await step('click', () => L.clickTask(page, tab1, id));
        await step('afterClick', async () => ({...(await L.keep(page, 'walk-after-click')), rows: await L.rows(page.locator('[role="dialog"]:visible').last()).catch(() => null)}));
        facts.clickLog = log.since(from);

        await t3.bringToFront();
        from = log.mark();
        await step('markRead', async () => ({...(await L.bulk(t3, tab3, id, 'Mark Read')), rowsAfter: await L.rows(tab3)}));
        await L.keep(t3, 'walk-after-markread');
        facts.markReadLog = log.since(from);

        await t4.bringToFront();
        from = log.mark();
        await step('markNew', async () => ({...(await L.bulk(t4, tab4, id, 'Mark New')), rowsAfter: await L.rows(tab4)}));
        await L.keep(t4, 'walk-after-marknew');
        facts.markNewLog = log.since(from);
        await signOut(page).catch(() => {});
    } finally {
        facts.dialogs = dialogs;
        record(`facts-${MODE}`, facts);
        await close();
    }
});
