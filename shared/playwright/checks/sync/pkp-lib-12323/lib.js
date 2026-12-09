// Helpers of walk.js here (pkp/pkp-lib#12323; issue report
// docs/issues/2026-09-04-omp-ops-discussion-save-missing-notification-class.md).
// Requiring this file runs nothing. Copied from the U37 A3 and U05 A1 issue walks
// (writer-told-of-own-message/lib.js, discussion-activity-choice-governs-nothing/lib.js) so this
// folder stays self-contained: the per-app dataset facts, the mailbox read (Mailpit, by recipient
// and subject), the header's "Tasks" window read, the profile's Notifications row, and the 3.5
// "Discussions" grid ("Add discussion", the discussion window's "Add Message").
const {screen, record, idle} = require('../../../probe');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 300) => (s == null ? null : String(s).replace(/\s+/g, ' ').trim().slice(0, n));

/**
 * Per app, on PKP's default test dataset (docs/process/dataset.md): the submission and its stage,
 * the participant ticked on "Add" (`first`) and the one ticked on "Edit" (`second`).
 */
const WORDS = {
    ojs: {id: 3, menuKey: 'workflow_4', stage: 'Copyediting', writer: 'dbarnes', first: 'mfritz', firstName: 'Maria Fritz', second: 'sberardo', secondName: 'Stephanie Berardo'},
    omp: {id: 7, menuKey: 'workflow_4', stage: 'Copyediting', writer: 'dbarnes', first: 'mfritz', firstName: 'Maria Fritz', second: 'dkennepohl', secondName: 'Dietmar Kennepohl'},
    ops: {id: 1, menuKey: 'workflow_5', stage: 'Production', writer: 'dbarnes', first: 'dbuskins', firstName: 'David Buskins', second: 'sberardo', secondName: 'Stephanie Berardo'},
};

/** The Notifications tab's "Discussion added." row (NOTIFICATION_TYPE_NEW_QUERY). */
const ADDED = 'notificationNewQuery';

const address = (username) => (username === 'admin' ? 'pkpadmin@mailinator.com' : `${username}@mailinator.com`);

/**
 * The mails to `username` whose subject holds `subject`, sent since `since` (ms; every app and fleet
 * of the slot mails the one Mailpit with the same addresses): [{from, to, subject, created}], oldest first.
 */
async function mailbox(app, username, subject, since = 0) {
    const res = await app.mail._search({to: address(username), subject});
    return (res.messages || [])
        .filter((m) => Date.parse(m.Created) >= since)
        .map((m) => ({
            from: m.From ? `${m.From.Name} <${m.From.Address}>` : null,
            to: (m.To || []).map((t) => t.Address).join(', '),
            subject: m.Subject,
            created: m.Created,
            snippet: flat(m.Snippet, 120),
        }))
        .reverse();
}

/** Wait until `username` holds at least `n` mails for `subject` (the page reloaded between polls). */
async function waitForMail(page, app, username, subject, n, since, {tries = 8} = {}) {
    for (let i = 0; i < tries; i++) {
        const box = await mailbox(app, username, subject, since);
        if (box.length >= n) return box;
        await sleep(3000);
        await page.reload().catch(() => {});
        await idle(page).catch(() => {});
    }
    return mailbox(app, username, subject, since);
}

/** The header's "Tasks" window: the badge, every row, and the rows naming `marker`. */
async function readTasks(page, marker, name) {
    const {TasksPanel} = require('../../../pages/NotificationsPages.js');
    const tasks = new TasksPanel(page);
    const badge = await tasks.count().catch(() => null);
    await tasks.open();
    await sleep(500);
    record(name, await screen(page));
    const rows = await tasks.rowTexts();
    await tasks.close().catch(() => {});
    return {badge, total: rows.length, matching: rows.filter((r) => r.includes(marker))};
}

/**
 * Open the signed-in user's Notifications tab, set one row's boxes ({allow, email}: true = ticked,
 * undefined = leave), press "Save"; returns the row's boxes before and after, read from a fresh load.
 */
async function setRow(page, app, settingName, {allow, email} = {}, shotName = null) {
    const {ProfilePage} = require('../../../pages/ProfilePage.js');
    const profile = new ProfilePage(page, app.contextPath);
    await profile.goto('notifications');
    const read = async () => {
        const pair = profile.notificationPair(settingName);
        return {allow: await pair.allow.isChecked(), email: await pair.email.isChecked()};
    };
    const before = await read();
    const pair = profile.notificationPair(settingName);
    if (email !== undefined) await pair.email.setChecked(email);
    if (allow !== undefined) await pair.allow.setChecked(allow);
    if (shotName) record(shotName, await screen(page));
    await profile.save();
    await idle(page);
    await profile.goto('notifications');
    return {before, after: await read()};
}

// ---------------------------------------------------------------------------------------------
// 3.5: the stage's legacy "Discussions" grid.
const grid = (page) => page.locator('[id^="component-grid-queries-queriesgrid"]').first();

/** The workflow at the stage (3.5 takes the same dashboard address). */
async function openWorkflow35(page, app, w) {
    await page.goto(app.url(`/index.php/${app.contextPath}/en/dashboard/editorial?workflowSubmissionId=${w.id}&workflowMenuKey=${w.menuKey}`));
    await idle(page);
    await grid(page).waitFor({timeout: 30000});
    await idle(page);
}

/** "Add discussion": the participant ticked, "Subject", "Message", "OK". */
async function addQuery35(page, {participantName, subject, message}) {
    await grid(page).getByText(/Add discussion/i).first().click();
    const form = page.locator('form#queryForm').last();
    await form.waitFor({timeout: 30000});
    await idle(page);
    await form.locator('label', {hasText: participantName}).locator('input[type="checkbox"]').first().check();
    await form.locator('input[name="subject"]').fill(subject);
    const id = await form.locator('textarea[name="comment"]').getAttribute('id');
    await page.waitForFunction((i) => !!(window.tinymce && window.tinymce.get(i) && window.tinymce.get(i).initialized), id, {timeout: 30000});
    await page.frameLocator(`#${id}_ifr`).locator('body').click();
    await page.keyboard.type(message);
    record('r35-01-add-filled', await screen(page));
    const resp = page.waitForResponse((r) => /update-?query/i.test(r.url()), {timeout: 30000}).catch(() => null);
    await form.getByRole('button', {name: /^(Save|OK)$/}).last().click();
    const r = await resp;
    await sleep(1500);
    await idle(page);
    return {status: r ? r.status() : null, body: r ? flat(await r.text().catch(() => null), 400) : null};
}

/** Press the discussion's subject, "Add Message", type `message`, "OK"; the window closed after. */
async function reply35(page, {subject, message}) {
    await grid(page).locator('tbody tr.gridRow').filter({hasText: subject}).last().locator('a').filter({hasText: subject}).first().click();
    const dlg = page.locator('[role="dialog"]').filter({has: page.locator('[id^="component-grid-queries-querynotesgrid"]')}).last();
    await dlg.locator('[id^="component-grid-queries-querynotesgrid"] tbody tr').first().waitFor({timeout: 30000});
    await idle(page);
    await dlg.getByText(/Add Message/i).first().click();
    const form = dlg.locator('form').filter({has: page.locator('textarea[name="comment"]')}).last();
    await form.waitFor({timeout: 30000});
    const id = await form.locator('textarea[name="comment"]').getAttribute('id');
    await page.waitForFunction((i) => !!(window.tinymce && window.tinymce.get(i) && window.tinymce.get(i).initialized), id, {timeout: 30000});
    await page.frameLocator(`#${id}_ifr`).locator('body').click();
    await page.keyboard.type(message);
    record('r35-02-reply-filled', await screen(page));
    const resp = page.waitForResponse((r) => /insert-?note/i.test(r.url()), {timeout: 30000}).catch(() => null);
    await form.getByRole('button', {name: /^(OK|Save|Add)$/}).last().click();
    const r = await resp;
    await sleep(1500);
    await idle(page);
    const notes = (await dlg.locator('[id^="component-grid-queries-querynotesgrid"] tbody tr').allInnerTexts().catch(() => [])).map((t) => flat(t, 200)).filter((t) => t && t !== 'No Items');
    record('r35-03-after-reply', await screen(page));
    await dlg.getByRole('button', {name: /Close/}).first().click().catch(() => {});
    await sleep(800);
    return {status: r ? r.status() : null, notes};
}

module.exports = {WORDS, ADDED, sleep, flat, address, mailbox, waitForMail, readTasks, setRow, grid, openWorkflow35, addQuery35, reply35};
