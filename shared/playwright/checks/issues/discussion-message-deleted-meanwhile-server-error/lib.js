// Helpers of walk.js here (issue report docs/issues/pkp-lib-13719-discussion-message-deleted-meanwhile-server-error.md).
// Requiring this file runs nothing. Every helper drives the screens a person uses, on PKP's default test
// dataset for stable-3_5_0: the stage's legacy "Discussions" grid and a discussion's window. The grid
// locator, the workflow address and the editor typing are copied from the U37 walks
// (../writer-told-of-own-message/lib.js, ../taken-off-manager-reply-unexpected-error/lib.js), so this
// folder stands alone.
const {screen, record, idle} = require('../../../probe');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 300) => (s == null ? null : String(s).replace(/\s+/g, ' ').trim().slice(0, n));

/**
 * Per app, on the stable-3_5_0 dataset (docs/process/dataset.md): the submission, its stage, and the
 * discussion dbarnes opens. OJS and OMP use the dataset's own "Editor Recommendation" discussion; OPS
 * holds none, so `create` says what dbarnes adds first (the person ticked, the subject, the message).
 * The workflow opens on the submission's current stage, which is the discussion's.
 */
const WORDS = {
    ojs: {id: 2, stage: 'Review', subject: 'Editor Recommendation'},
    omp: {id: 6, stage: 'Internal review', subject: 'Editor Recommendation'},
    ops: {id: 1, stage: 'Production', subject: 'Production check u1208k', create: {tickNames: ['David Buskins'], message: 'Please check the galley.'}},
};

const grid = (page) => page.locator('[id^="component-grid-queries-queriesgrid"]').first();
const notesGrid = '[id^="component-grid-queries-querynotesgrid"]';
const queryWindow = (page) => page.locator('[role="dialog"]').filter({has: page.locator(notesGrid)}).last();
const gridRow = (page, subject) => grid(page).locator('tbody tr.gridRow').filter({hasText: subject}).last();

/** The submission's workflow at its current stage (3.5 takes the dashboard address). */
async function openWorkflow(page, app, w) {
    await page.goto(app.url(`/index.php/${app.contextPath}/en/dashboard/editorial?workflowSubmissionId=${w.id}`));
    await idle(page);
    await grid(page).waitFor({timeout: 30_000});
    await idle(page);
}

async function typeInEditor(page, form, text) {
    const id = await form.locator('textarea[name="comment"]').getAttribute('id');
    await page.waitForFunction((i) => !!(window.tinymce && window.tinymce.get(i) && window.tinymce.get(i).initialized), id, {timeout: 30_000});
    await page.frameLocator(`#${id}_ifr`).locator('body').click();
    await page.keyboard.type(text);
}

async function editorText(page, form) {
    const id = await form.locator('textarea[name="comment"]').getAttribute('id').catch(() => null);
    if (!id) return null;
    return page.evaluate((i) => (window.tinymce && window.tinymce.get(i) ? window.tinymce.get(i).getContent({format: 'text'}) : null), id).catch(() => null);
}

/** "Add discussion": the people ticked by full name, "Subject", "Message", "OK". Returns the save's status. */
async function addDiscussion(page, {tickNames, subject, message, label}) {
    await grid(page).getByText(/Add discussion/i).first().click();
    const form = page.locator('form#queryForm').last();
    await form.waitFor({timeout: 30_000});
    await idle(page);
    for (const fullName of tickNames) {
        const box = form.locator('label', {hasText: fullName}).locator('input[type="checkbox"]').first();
        if (await box.count()) await box.check();
    }
    await form.locator('input[name="subject"]').fill(subject);
    await typeInEditor(page, form, message);
    record(`${label}-add-discussion`, await screen(page));
    const resp = page.waitForResponse((r) => /update-?query/i.test(r.url()), {timeout: 30_000}).catch(() => null);
    await form.getByRole('button', {name: /^(Save|OK)$/}).last().click();
    const r = await resp;
    await sleep(1500);
    await idle(page);
    return {status: r ? r.status() : null};
}

/** The messages the discussion's window lists, as flattened row texts ("" for an empty one). */
async function notesOf(dlg) {
    const rows = dlg.locator(`${notesGrid} tbody tr.gridRow`);
    const n = await rows.count().catch(() => 0);
    const out = [];
    for (let i = 0; i < n; i++) out.push(flat(await rows.nth(i).innerText().catch(() => null), 200));
    return out;
}

/** Press the discussion's subject: its window, left open. Null when the row is not listed. */
async function openDiscussion(page, subject, label) {
    const row = gridRow(page, subject);
    if (!(await row.count())) {
        record(`${label}-no-row`, await screen(page));
        return null;
    }
    await row.locator('a').filter({hasText: subject}).first().click();
    const dlg = queryWindow(page);
    await dlg.locator(`${notesGrid} tbody tr`).first().waitFor({timeout: 30_000});
    await idle(page);
    record(`${label}-window`, await screen(page));
    return dlg;
}

/** In the open window: "Add Message" pressed and the text typed. Returns the message form (or null). */
async function startMessage(page, dlg, text, label) {
    const add = dlg.getByText(/Add Message/i).first();
    if (!(await add.count())) return null;
    await add.click();
    const form = dlg.locator('form#noteForm').last();
    const opened = await form.waitFor({timeout: 30_000}).then(() => true).catch(() => false);
    if (!opened) {
        record(`${label}-no-form`, await screen(page));
        return null;
    }
    await idle(page);
    await typeInEditor(page, form, text);
    record(`${label}-typed`, await screen(page));
    return form;
}

/**
 * In the window: the message rows' actions toggle of the first row whose message text is empty, then
 * "Delete" and the confirmation's button. Takes what it finds: no empty row, or no "Delete", is recorded.
 */
async function deleteEmptyMessage(page, dlg, label) {
    const rows = dlg.locator(`${notesGrid} tbody tr.gridRow`);
    const n = await rows.count();
    const out = {rows: await notesOf(dlg)};
    let target = null;
    for (let i = 0; i < n; i++) {
        // The message cell's text without its row-actions toggle ("Settings").
        const message = await rows.nth(i).locator('td').first().evaluate((td) => {
            const c = td.cloneNode(true);
            c.querySelectorAll('.show_extras, .row_actions, .pkp_linkActions').forEach((e) => e.remove());
            return c.textContent.replace(/\s+/g, ' ').trim();
        }).catch(() => null);
        if (message === '') {
            target = rows.nth(i);
            out.emptyRow = i;
            break;
        }
    }
    if (!target) return out;
    const toggle = target.locator('a.show_extras, button.show_extras').first();
    if (await toggle.count()) await toggle.click();
    await sleep(500);
    const controls = dlg.locator(`${notesGrid} tr.row_controls:visible a, ${notesGrid} tr.row_controls:visible button`);
    out.actions = (await controls.allInnerTexts()).map((t) => t.trim()).filter(Boolean);
    const del = controls.filter({hasText: /^\s*Delete\s*$/});
    if (!(await del.count())) return out;
    await del.first().click();
    await sleep(800);
    const confirm = page.getByRole('dialog').last();
    out.confirmText = flat(await confirm.innerText().catch(() => null), 300);
    record(`${label}-confirm`, await screen(page));
    const resp = page.waitForResponse((r) => /delete-?note/i.test(r.url()), {timeout: 30_000}).catch(() => null);
    await confirm.getByRole('button', {name: /^(OK|Delete|Yes)$/}).last().click();
    const r = await resp;
    out.status = r ? r.status() : null;
    out.answer = r ? flat(await r.text().catch(() => ''), 200) : null;
    await sleep(1500);
    await idle(page);
    out.rowsAfter = await notesOf(dlg);
    record(`${label}-after-delete`, await screen(page));
    return out;
}

/**
 * "OK" under the message form: the save's status and answer, the browser dialogs it raised, and what the
 * window shows after (the form still there, its text, the messages listed).
 */
async function pressOk(page, dlg, form, label) {
    const dialogs = [];
    // Recorded, then closed as a person closes an alert (the kit leaves a dialog alone once a script listens).
    const onDialog = (d) => {
        dialogs.push(`${d.type()}: ${flat(d.message(), 300)}`);
        d.accept().catch(() => {});
    };
    page.on('dialog', onDialog);
    const resp = page.waitForResponse((r) => /insert-?note/i.test(r.url()), {timeout: 30_000}).catch(() => null);
    await form.getByRole('button', {name: /^(OK|Save)$/}).last().click();
    const r = await resp;
    const out = {status: r ? r.status() : null, answer: r ? flat(await r.text().catch(() => ''), 400) : null};
    await sleep(2000);
    await idle(page);
    page.off('dialog', onDialog);
    out.dialogs = dialogs;
    out.formStillOpen = (await dlg.locator('form#noteForm').count()) > 0;
    out.formText = out.formStillOpen ? flat(await editorText(page, dlg.locator('form#noteForm').last()), 200) : null;
    out.okEnabled = out.formStillOpen ? await dlg.locator('form#noteForm').last().getByRole('button', {name: /^(OK|Save)$/}).last().isEnabled().catch(() => null) : null;
    const errorWin = page.getByRole('dialog').filter({hasNot: page.locator(notesGrid)}).filter({hasText: /error/i}).last();
    out.errorWindow = (await errorWin.count()) ? flat(await errorWin.innerText().catch(() => null), 300) : null;
    out.notes = await notesOf(dlg);
    record(`${label}-after-ok`, await screen(page));
    return out;
}

/** The workflow landed afresh and the discussion opened: the messages it lists. The window is closed after. */
async function readAfterReload(page, app, w, label) {
    await openWorkflow(page, app, w);
    const dlg = await openDiscussion(page, w.subject, label);
    if (!dlg) return {rowListed: false};
    const out = {rowListed: true, notes: await notesOf(dlg)};
    await dlg.getByRole('button', {name: /Close/}).first().click().catch(() => {});
    await sleep(800);
    return out;
}

/**
 * The discussion's row in the stage's grid: its actions toggle, "Delete", the confirmation's button.
 * Takes what it finds: no "Delete" for this user is recorded, not thrown.
 */
async function deleteDiscussion(page, subject, label) {
    const row = gridRow(page, subject);
    const out = {rowListed: (await row.count()) > 0};
    if (!out.rowListed) return out;
    const toggle = row.locator('a.show_extras, button.show_extras').first();
    if (await toggle.count()) await toggle.click();
    await sleep(500);
    const controls = grid(page).locator('tr.row_controls:visible a, tr.row_controls:visible button');
    out.actions = (await controls.allInnerTexts()).map((t) => t.trim()).filter(Boolean);
    const del = controls.filter({hasText: /^\s*Delete\s*$/});
    if (!(await del.count())) return out;
    await del.first().click();
    await sleep(800);
    const confirm = page.getByRole('dialog').last();
    out.confirmText = flat(await confirm.innerText().catch(() => null), 300);
    const resp = page.waitForResponse((r) => /delete-?query/i.test(r.url()), {timeout: 30_000}).catch(() => null);
    await confirm.getByRole('button', {name: /^(OK|Delete|Yes)$/}).last().click();
    const r = await resp;
    out.status = r ? r.status() : null;
    out.answer = r ? flat(await r.text().catch(() => ''), 200) : null;
    await sleep(1500);
    await idle(page);
    out.rowListedAfter = (await gridRow(page, subject).count()) > 0;
    record(`${label}-after-delete`, await screen(page));
    return out;
}

/** Whether the open window lists a row with an empty message (the empty draft row), as `deleteEmptyMessage` reads it. */
async function hasEmptyRow(dlg) {
    const rows = dlg.locator(`${notesGrid} tbody tr.gridRow`);
    const n = await rows.count();
    for (let i = 0; i < n; i++) {
        const message = await rows.nth(i).locator('td').first().evaluate((td) => {
            const c = td.cloneNode(true);
            c.querySelectorAll('.show_extras, .row_actions, .pkp_linkActions').forEach((e) => e.remove());
            return c.textContent.replace(/\s+/g, ' ').trim();
        }).catch(() => null);
        if (message === '') return true;
    }
    return false;
}

module.exports = {WORDS, sleep, flat, openWorkflow, addDiscussion, openDiscussion, startMessage, deleteEmptyMessage, pressOk, readAfterReload, notesOf, deleteDiscussion, hasEmptyRow};
