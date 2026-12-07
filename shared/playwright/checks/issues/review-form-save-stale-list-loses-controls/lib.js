// Helpers of walk.js here (spec U29, register A21). Requiring this file runs nothing. Every helper
// drives the screens a person uses: Settings › Workflow › "Review" › "Review Forms", a row's arrow
// ("Settings") and its controls, the "Active" tick, the "Confirm" window, the form's window. The page
// object shared/playwright/pages/ReviewSettingsPages.js carries the locators. openReviewForms() and
// createForm() are copied from ../review-form-edit-opens-every-other-time/lib.js; traffic(),
// gridLines(), confirmOk() and noticesWithin() follow shared/playwright/checks/U29/INC1204/inc1204.js.
//
// Waits after an action are bounded and never wait for jQuery to go idle: the page error this report
// is about leaves jQuery's request counter up, so a jQuery-idle wait would stall 30 s on a broken page.
const {idle} = require('../../../probe');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));

const QUESTIONS = {
    copy: 'Are you sure you wish to create a copy of this review form?',
    del: 'Are you sure you wish to delete this review form?',
    activate: /wish to activate this review form/,
    deactivate: /wish to deactivate this review form/,
};

function settingsPage(page, app) {
    const {ReviewSettingsPage} = require('../../../pages/ReviewSettingsPages.js');
    return new ReviewSettingsPage(page, app.contextPath);
}

/** Settings › Workflow › "Review" › "Review Forms" (a fresh page load). Returns {settings, forms}. */
async function openReviewForms(page, app) {
    const settings = settingsPage(page, app);
    await settings.goto('Review Forms');
    await idle(page);
    return {settings, forms: settings.forms};
}

/** The browser's reload, then "Review" › "Review Forms" again (a reload forgets the tab). */
async function reloadForms(page, settings) {
    await settings.reloadAndOpen('Review Forms');
    await idle(page);
}

/** "Create Review Form", the title typed, "Save", on an up-to-date page: the row is listed. */
async function createForm(page, forms, title) {
    await forms.createForm(title);
    await idle(page);
}

/** The titles the list shows, in order (the first cell of each row). */
async function listedTitles(forms) {
    const rows = forms.rows();
    const n = await rows.count();
    const out = [];
    for (let i = 0; i < n; i++) out.push(flat(await rows.nth(i).locator('td').first().innerText().catch(() => ''), 120));
    return out;
}

/** The list's body lines in order: a form row or a controls line, its text, whether it shows. */
async function gridLines(forms) {
    return forms.grid.locator('table tbody tr').evaluateAll((trs) => trs.map((tr) => ({
        line: tr.classList.contains('row_controls') ? 'controls' : (tr.classList.contains('gridRow') ? 'row' : tr.className.trim()),
        text: tr.innerText.replace(/\s+/g, ' ').trim().slice(0, 60),
        shown: tr.getClientRects().length > 0,
    })));
}

/** Records the list's requests from now until stop(): the row and whole-list fetches, the action. */
function traffic(page) {
    const seen = [];
    const on = (x) => {
        const u = x.url();
        if (u.includes('review-form-grid/')) {
            const op = u.split('review-form-grid/')[1].split('?')[0];
            const rowId = new URL(u).searchParams.get('rowId');
            seen.push(`${x.request().method()} ${op}${rowId ? `?rowId=${rowId}` : ''} → ${x.status()}`);
        }
    };
    page.on('response', on);
    return {stop: () => { page.off('response', on); return seen; }};
}

/** The page notices that show within `ms` (polled). */
async function noticesWithin(page, ms = 4000) {
    const seen = new Set();
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
        for (const t of await page.locator('.pkpNotification:visible').allInnerTexts().catch(() => [])) seen.add(flat(t.replace(/×?\s*Close\s*$/, ''), 120));
        await sleep(200);
    }
    return [...seen];
}

/** Wait (bounded) until no page notice is on screen, so the next notice read is the next action's. */
async function noNotices(page) {
    for (let i = 0; i < 40; i++) {
        if (!(await page.locator('.pkpNotification:visible').count())) return;
        await sleep(250);
    }
}

/**
 * Press the arrow before a row (its "Settings") once, as a person does, and read what shows under
 * the row: whether the line after it is the row's controls, whether it shows, and the controls' link
 * names. Never throws: a press that shows nothing is the record.
 */
async function pressArrow(page, forms, title, nth = 0) {
    const r = {title, rowListed: await forms.row(title).count()};
    if (!r.rowListed) return r;
    const row = forms.row(title).nth(nth);
    r.nextLineIsControls = await row.locator('xpath=following-sibling::tr[1]').evaluate((el) => el.classList.contains('row_controls')).catch(() => null);
    const arrow = row.locator('a.show_extras, a.hide_extras').first();
    r.arrow = (await arrow.count()) ? await arrow.getAttribute('class') : null;
    if (r.arrow) await arrow.click({timeout: 10_000}).catch((e) => { r.arrowClick = flat(e.message, 160); });
    await sleep(1200);
    const controls = row.locator('xpath=following-sibling::tr[1][contains(@class,"row_controls")]');
    r.controlsVisible = await controls.isVisible().catch(() => false);
    r.controlLinks = r.controlsVisible ? (await controls.getByRole('link').allInnerTexts()).map((s) => flat(s, 40)) : [];
    // Close them again when they opened, so the next press starts from the same state.
    if (r.controlsVisible) { await arrow.click({timeout: 10_000}).catch(() => {}); await sleep(600); }
    return r;
}

/** Open a row's controls (its arrow, repeated while the grid binds) and return them; null when they do not show. */
async function openControls(forms, title, nth = 0) {
    const row = forms.row(title).nth(nth);
    const controls = row.locator('xpath=following-sibling::tr[1][contains(@class,"row_controls")]');
    if (await controls.isVisible().catch(() => false)) return controls;
    for (let i = 0; i < 3; i++) {
        const t = row.locator('a.show_extras');
        if (await t.count()) await t.click();
        if (await controls.waitFor({state: 'visible', timeout: 8000}).then(() => true, () => false)) return controls;
    }
    return null;
}

/** Answer a "Confirm" window by its question with "OK"; returns whether it showed. Never waits on jQuery. */
async function confirmOk(page, question, button = 'OK') {
    const d = page.getByRole('dialog').filter({hasText: question});
    const shown = await d.waitFor({state: 'visible', timeout: 20_000}).then(() => true, () => false);
    if (shown) {
        await d.getByRole('button', {name: button, exact: true}).click();
        await d.waitFor({state: 'hidden', timeout: 20_000}).catch(() => {});
    }
    return shown;
}

/** What the page shows after an action: notices, the list, its lines, jQuery's open requests. */
async function after(page, forms) {
    return {
        notices: await noticesWithin(page),
        listed: await listedTitles(forms),
        lines: await gridLines(forms),
        jqueryActive: await page.evaluate(() => (window.jQuery ? window.jQuery.active : null)),
    };
}

/** Open a row's controls and press "Edit": the form window is open. */
async function openEdit(page, forms, title) {
    const controls = await openControls(forms, title);
    if (!controls) throw new Error(`the arrow before "${title}" showed no controls`);
    await forms.control(controls, 'Edit').click();
    await forms.titleInput.waitFor({state: 'visible', timeout: 30_000});
    await idle(page);
}

/** Type the window's "Title" and press "Save"; bounded waits. Records the save, the requests and what follows. */
async function saveWindow(page, forms, title) {
    await noNotices(page);
    const tr = traffic(page);
    await forms.titleInput.fill(title);
    const saved = page.waitForResponse((x) => x.url().includes('/update-review-form') && x.request().method() === 'POST', {timeout: 30_000}).catch(() => null);
    await forms.formSaveButton.click();
    const s = await saved;
    const windowClosed = await forms.formFields.waitFor({state: 'hidden', timeout: 30_000}).then(() => true, () => false);
    const a = await after(page, forms);
    await sleep(1000);
    return {save: s ? s.status() : null, windowClosed, ...a, requests: tr.stop()};
}

/** "Create Review Form" on a page that may be broken: open the window, type, "Save" (bounded waits). */
async function createFormBounded(page, forms, title) {
    await forms.openCreateForm();
    return saveWindow(page, forms, title);
}

/** Tick or untick a row's "Active", "OK" in "Confirm". */
async function toggleActive(page, forms, title) {
    await noNotices(page);
    const box = forms.activeBox(forms.row(title).first());
    const before = await box.isChecked();
    const tr = traffic(page);
    await box.click();
    const confirmed = await confirmOk(page, before ? QUESTIONS.deactivate : QUESTIONS.activate);
    await sleep(1500);
    const a = await after(page, forms);
    return {tickBefore: before, confirmed, tickAfter: await forms.activeBox(forms.row(title).first()).isChecked().catch(() => null), ...a, requests: tr.stop()};
}

/** A row's controls › "Copy", "OK" in "Confirm". */
async function copyForm(page, forms, title) {
    const controls = await openControls(forms, title);
    if (!controls) return {controls: false};
    await noNotices(page);
    const tr = traffic(page);
    await forms.control(controls, 'Copy').click();
    const confirmed = await confirmOk(page, QUESTIONS.copy);
    await sleep(2000);
    const a = await after(page, forms);
    // The controls line that shows on its own above the rows, if any, and its links.
    const firstLine = forms.grid.locator('table tbody tr').first();
    const top = {
        isControls: await firstLine.evaluate((el) => el.classList.contains('row_controls')).catch(() => null),
        shown: await firstLine.isVisible().catch(() => false),
    };
    top.links = top.isControls && top.shown ? (await firstLine.getByRole('link').allInnerTexts()).map((s) => flat(s, 30)) : [];
    return {confirmed, copies: await forms.row(title).count(), ...a, firstLine: top, requests: tr.stop()};
}

/** A row's controls › "Delete", "OK" in "Confirm". */
async function deleteForm(page, forms, title) {
    const controls = await openControls(forms, title);
    if (!controls) return {controls: false};
    await noNotices(page);
    const tr = traffic(page);
    await forms.control(controls, 'Delete').click();
    const confirmed = await confirmOk(page, QUESTIONS.del);
    await sleep(2000);
    const a = await after(page, forms);
    return {confirmed, ...a, requests: tr.stop()};
}

/** "Order" above the list, then "Cancel ordering" under it; the order before, between and after. */
async function orderThenCancel(page, forms) {
    const o = {before: await listedTitles(forms)};
    await forms.orderLink.click();
    const cancel = forms.grid.locator('.order_finish_controls').getByRole('link', {name: 'Cancel ordering', exact: true});
    o.orderingShown = await cancel.waitFor({state: 'visible', timeout: 15_000}).then(() => true, () => false);
    if (o.orderingShown) {
        await cancel.click();
        o.orderingEnded = await cancel.waitFor({state: 'hidden', timeout: 15_000}).then(() => true, () => false);
    }
    await sleep(1000);
    o.after = await listedTitles(forms);
    return o;
}

module.exports = {
    sleep, flat, openReviewForms, reloadForms, createForm, createFormBounded, listedTitles, gridLines, traffic,
    pressArrow, openControls, confirmOk, openEdit, saveWindow, toggleActive, copyForm, deleteForm, orderThenCancel,
};
