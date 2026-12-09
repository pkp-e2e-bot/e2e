// PR review of pkp/pkp-lib#13072 (pkp/pkp-lib#14006, "Use correct class when importing Notification";
// app PRs pkp/ojs#6222, pkp/omp#2648, pkp/ops#1573 bump lib/pkp only). The task half of the change:
// EditorialTaskController::notifyParticipants() raises the participants' Tasks row and email from
// addTask, editTask and addNote alike, and it is the method that named APP\notification\Notification.
// The discussion half (add, reply, an edit adding a third person) is the issue walk
// checks/issues/writer-told-of-own-message/walk.js, run beside this one.
//
// Runs on a dataset fleet (PKP's default test dataset, docs/process/dataset.md), main:
//   PROBE_FEATURE=issues PROBE_AGENT=pr14006-<run> node bin/probe.js all \
//     shared/playwright/checks/sync/pkp-lib-14006/task.js
// Run with the app at its tip (lib/pkp ec9b4fe8c2, PROBE_AGENT=pr14006-base) and at the app PR head
// (lib/pkp c8eca1a424, PROBE_AGENT=pr14006-head), each time with the campaign's stand-in
// classes/notification/Notification.php (app-changes row 12) deleted from the OMP and OPS checkouts
// after `npm run mount`, so the press and the preprint server run as shipped. Reset the fleet first.
//
// Steps, as the writer of lib.js WORDS (dbarnes) on the stage's workflow page, through the API the
// "Tasks & Discussions" panel calls:
//   1. POST tasks: a task (type 2), the writer responsible, the other participant in.
//   2. PUT tasks/{id}: the same task with the third person added.
//   3. POST tasks/{id}/notes as the writer: a message on the task.
// After each: the status and message, the task's `notifications` rows (type NEW_QUERY 0x1000021 on
// ASSOC_TYPE_QUERY 0x010000a, level 3), and the mailboxes of the other and the third.
// No assertions: facts-<app>.json holds the reads.
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const {forEachApp, launch, signIn, record, idle, sql, apiAs, screen} = require(`${ROOT}/probe`);
const L = require(`${ROOT}/checks/issues/writer-told-of-own-message/lib.js`);

const TITLE = 'Index check pr14006';
const STAGE = {ojs: 4, omp: 4, ops: 5};

forEachApp(async (app) => {
    const w = L.WORDS[app.name];
    const t0 = Date.now() - 2000;
    const facts = {app: app.name, submission: w.id, writer: w.writer, other: w.other, third: w.third};
    const {page, close} = await launch(app);
    const T = require(`${ROOT}/pages/TasksDiscussionsPages.js`);
    const panel = new T.TasksDiscussionsPanel(page, app.contextPath, {title: `${w.stage} Tasks & Discussions`});
    const uid = (u) => Number(sql(app, `select user_id from users where username = '${u}'`).trim());
    const rows = (id) => sql(app, `select u.username, n.type, n.level from notifications n join users u on u.user_id = n.user_id where n.assoc_type = ${0x010000a} and n.assoc_id = ${id} order by u.username`).split('\n').filter(Boolean);
    const answer = async (res) => {
        const text = await res.text().catch(() => '');
        let body = null;
        try { body = JSON.parse(text); } catch { body = L.flat(text, 300); }
        return {status: res.status(), id: body && body.id, error: body && (body.errorMessage || body.error || (body.id ? undefined : body))};
    };
    try {
        const ids = {writer: uid(w.writer), other: uid(w.other), third: uid(w.third)};
        facts.ids = ids;
        await signIn(page, w.writer);
        await panel.gotoEditorial(w.id, w.menuKey);
        await idle(page);
        const due = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
        const base = {type: 2, title: TITLE, stageId: STAGE[app.name], dateDue: due, assocType: 0x0100009, assocId: w.id,
            description: '<p>Please check the index.</p>', submissionFileIds: []};

        // 1. Add the task.
        const added = await answer(await apiAs(page, 'POST', `submissions/${w.id}/tasks`,
            {...base, participants: [{userId: ids.writer, isResponsible: true}, {userId: ids.other, isResponsible: false}]}));
        facts.add = added;
        const taskId = added.id || Number(sql(app, `select max(edit_task_id) from edit_tasks where title = '${TITLE}'`).trim()) || null;
        facts.taskId = taskId;
        if (taskId) facts.rowsAfterAdd = rows(taskId);
        facts.otherMailAfterAdd = await L.waitForMail(page, app, w.other, TITLE, 1, t0);

        // 2. Edit it, adding the third person.
        if (taskId) {
            facts.edit = await answer(await apiAs(page, 'PUT', `submissions/${w.id}/tasks/${taskId}`,
                {...base, participants: [{userId: ids.writer, isResponsible: true}, {userId: ids.other, isResponsible: false}, {userId: ids.third, isResponsible: false}]}));
            facts.rowsAfterEdit = rows(taskId);
            facts.thirdMailAfterEdit = await L.waitForMail(page, app, w.third, TITLE, 1, t0);

            // 3. A message on the task.
            facts.note = await answer(await apiAs(page, 'POST', `submissions/${w.id}/tasks/${taskId}/notes`, {contents: '<p>Index attached soon.</p>'}));
            facts.rowsAfterNote = rows(taskId);
            facts.otherMailAfterNote = await L.waitForMail(page, app, w.other, TITLE, 2, t0);
            facts.thirdMailAfterNote = await L.mailbox(app, w.third, TITLE, t0);
        }
        await panel.reland().catch(() => {});
        record('01-panel-after', await screen(page));
    } catch (e) {
        facts.error = String(e && e.message).slice(0, 800);
        record('error-screen', await screen(page).catch(() => null));
    } finally {
        record('facts', facts);
        console.log(`[${app.name}] ${JSON.stringify(facts)}`);
        await close();
    }
});
