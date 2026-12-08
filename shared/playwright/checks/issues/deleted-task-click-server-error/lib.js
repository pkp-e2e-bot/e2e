// Helpers of the pkp/pkp-lib#13797 walk (issue report docs/issues/pkp-lib-13797-deleted-task-click-server-error.md).
// Requiring this file runs nothing. The "Tasks" window opening follows the U35 A16 walk's read
// (../notify-message-ignores-email-opt-out/lib.js), copied here so this folder stands alone.
const {screen, record, shot, idle} = require('../../../probe');

const flat = (s, n = 300) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Opens the dashboard and the header's "Tasks" window; returns the window's locator. */
async function openTasks(page, app) {
    await page.goto(app.url(`/index.php/${app.contextPath}/dashboard/editorial`));
    await idle(page);
    const bell = page.getByRole('button', {name: /^Tasks/}).first();
    await bell.waitFor({timeout: 30000});
    await bell.click();
    const dialog = page.locator('[role="dialog"]:visible').last();
    await dialog.waitFor({timeout: 30000});
    await dialog.getByText('Mark New').waitFor({timeout: 30000}).catch(() => {});
    await idle(page);
    return dialog;
}

/** The window's rows: the notification id (the row's checkbox value) and the row's text. */
async function rows(dialog) {
    return dialog.locator('tr.gridRow').evaluateAll((els) => els.map((e) => {
        const box = e.querySelector('input[type="checkbox"]');
        return {id: box ? box.value : null, text: e.innerText.replace(/\s+/g, ' ').trim().slice(0, 200)};
    }));
}

/** The row of notification `id` in the window. */
function row(dialog, id) {
    return dialog.locator('tr.gridRow').filter({has: dialog.page().locator(`input[type="checkbox"][value="${id}"]`)});
}

/** Ticks the row's box and presses one of the window's buttons ("Mark New", "Mark Read", "Delete"); returns the answer. */
async function bulk(page, dialog, id, label) {
    await row(dialog, id).locator('input[type="checkbox"]').check();
    const op = {'Mark New': 'mark-new', 'Mark Read': 'mark-read', 'Delete': 'delete-notifications'}[label];
    const answer = page.waitForResponse((r) => r.url().includes(op) && r.request().method() === 'POST', {timeout: 30000});
    await dialog.getByRole('link', {name: label, exact: true}).click();
    const r = await answer;
    const body = await r.text().catch(() => '');
    await idle(page);
    return {status: r.status(), body: flat(body, 400)};
}

/** Clicks the row's text (the task itself); returns the answer and where the page ended. */
async function clickTask(page, dialog, id) {
    const answer = page.waitForResponse((r) => r.url().includes('mark-read'), {timeout: 30000});
    await row(dialog, id).locator('a').first().click();
    const r = await answer;
    const body = await r.text().catch(() => '');
    await page.waitForLoadState('load', {timeout: 15000}).catch(() => {});
    await idle(page).catch(() => {});
    await page.waitForTimeout(1500);
    return {status: r.status(), body: flat(body, 400), urlAfter: page.url()};
}

/** Records the page as data and a picture under `name`. */
async function keep(page, name) {
    const s = await screen(page);
    record(name, s);
    await shot(page, name).catch(() => {});
    return {url: s.url, dialog: flat(s.text && s.text.dialog, 400)};
}

module.exports = {flat, openTasks, rows, row, bulk, clickTask, keep};
