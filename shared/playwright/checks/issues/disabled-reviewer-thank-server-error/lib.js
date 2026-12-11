// Helpers for the pkp/pkp-lib#12781 walk (disabled-reviewer-thank-server-error).
// Requiring this file runs nothing.
const {idle} = require('../../../probe');

const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 400) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

/** The reviewer row of the open workflow's review round, by the reviewer's name. */
function reviewerRow(page, name) {
    return page.locator('[data-cy="reviewer-manager"]').first().getByRole('row').filter({hasText: name});
}

/** Press a row action by its label: a button in the row, else under "More Actions". */
async function pressRowAction(page, name, label) {
    const r = reviewerRow(page, name);
    await r.first().waitFor({timeout: T});
    const direct = r.getByRole('button', {name: label, exact: true});
    if (await direct.count()) { await direct.first().click(); return 'button'; }
    await r.getByRole('button', {name: 'More Actions'}).first().click();
    await page.getByRole('menuitem', {name: label, exact: true}).first().click();
    return 'menu';
}

/**
 * Settings › Users & Roles › "Users": the row of `name`, its "…" menu, `label`,
 * then "OK" in the window. Falls back to the legacy grid's row arrow and link.
 * Returns what the window and the row showed.
 */
async function disableUser(page, contextPath, name, label = 'Disable User') {
    const {UsersListPage, DisableUserWindow, afterWindowClose} = require('../../../pages/UsersManagementPages.js');
    const list = new UsersListPage(page, contextPath);
    await list.goto();
    await list.search(name);
    const row = list.row(name).first();
    await row.waitFor({timeout: T});
    await list.chooseAction(row, label);
    const title = `Disable ${name}`;
    const win = new DisableUserWindow(page, title);
    await win.expectForm();
    const windowText = flat(await win.dialog.innerText());
    await win.ok();
    await afterWindowClose(page);
    await idle(page).catch(() => {});
    const disabledIcon = await list.disabledIcon(list.row(name).first()).count();
    return {title, windowText, disabledIcon};
}

/**
 * Wait for the legacy "Thank Reviewer" window's answer: its form, or the
 * "Error" dialog shown instead. Returns {dialog, form, error, reviewerField}.
 */
async function thankWindow(page) {
    const form = page.locator('form#sendThankYouForm').first();
    const error = page.getByRole('dialog', {name: 'Error', exact: true}).last();
    await Promise.race([
        form.waitFor({timeout: T}).catch(() => {}),
        error.waitFor({timeout: T}).catch(() => {}),
    ]);
    await idle(page).catch(() => {});
    const hasForm = await form.isVisible().catch(() => false);
    const hasError = await error.isVisible().catch(() => false);
    const dialog = hasError ? error : page.locator('[role="dialog"]').filter({has: form}).last();
    let reviewerField = null;
    if (hasForm) reviewerField = await form.locator('[name="reviewerName"]').first().inputValue({timeout: 3000}).catch(() => null);
    return {dialog, form: hasForm ? form : null, error: hasError ? flat(await error.innerText().catch(() => ''), 300) : null, reviewerField};
}

/** Close the "Review Details" window by its own "Close" control. */
async function closeReviewDetails(page) {
    const d = page.getByRole('dialog', {name: /^Review Details:/}).last();
    if (!(await d.isVisible().catch(() => false))) return 'not open';
    await d.getByRole('button', {name: 'Close', exact: true}).first().click();
    await d.waitFor({state: 'hidden', timeout: T}).catch(() => {});
    await sleep(600);
    await idle(page).catch(() => {});
    return (await d.isVisible().catch(() => false)) ? 'still open' : 'closed';
}

/** Close a side window by its own "Close" button, answering any leave question with OK. */
async function closeDialog(page, dialog) {
    const h = async (d) => { await d.accept().catch(() => {}); };
    page.on('dialog', h);
    await dialog.getByRole('button', {name: 'Close', exact: true}).first().click().catch(() => {});
    await sleep(800);
    page.off('dialog', h);
}

/** Read Review › "Mark as Complete" (and its question) [3.5: "Confirm"]. Returns what was pressed. */
async function markComplete(page, name) {
    await reviewerRow(page, name).getByRole('button', {name: 'Read Review', exact: true}).first().click();
    const done = page.getByRole('dialog').last().getByRole('button', {name: /^(Mark as Complete|Confirm)$/});
    await done.waitFor({timeout: T});
    const button = flat(await done.innerText());
    await done.click();
    let question = null;
    const ask = page.getByRole('dialog').filter({hasText: 'Mark this review as complete?'}).last();
    if (await ask.waitFor({timeout: 5000}).then(() => true).catch(() => false)) {
        question = flat(await ask.innerText(), 200);
        await ask.getByRole('button', {name: 'Mark as Complete', exact: true}).click();
    }
    return {button, question};
}

/** The row's status cell text, whitespace-collapsed. */
async function rowText(page, name) {
    return flat(await reviewerRow(page, name).first().innerText({timeout: T}).catch(() => ''), 300);
}

module.exports = {T, sleep, flat, reviewerRow, pressRowAction, disableUser, thankWindow, closeReviewDetails, closeDialog, markComplete, rowText};
