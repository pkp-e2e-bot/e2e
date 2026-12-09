// Helpers of walk.js (issue report docs/issues/pkp-lib-13757-tasks-window-fails-on-task-of-deleted-object.md).
// Requiring this file runs nothing. Every helper presses what a person presses; the page objects are the
// suite's (shared/playwright/pages/PaymentsPages.js, WorkflowPage.js and the OJS DecisionWizardPages.js).
// setUpPayments, setApc and the fee request follow the U52 A2 walk (../fee-task-stays-after-fee-recorded/lib.js),
// copied here so this folder stands alone.
const path = require('path');
const {idle, screen, record, shot, sql} = require('../../../probe');

const T = 30_000;
const FEE_DUE = 'The publication fee is due for payment.';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 300) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const rel = (u) => String(u || '').replace(/^https?:\/\/[^/]+/, '');

/** The side menu's entries as read, top to bottom. */
async function sideLabels(page) {
    return page.locator('#app-nav [data-pc-section="header"]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') || e.textContent.replace(/\s+/g, ' ').trim()));
}

/**
 * Settings › Distribution › "Payments": "Enable", a currency, "Manual Fee Payment", instructions, "Save".
 * Then the side menu as it stands after the save, after a reload of the page, and where its "Payments"
 * entry leads.
 */
async function setUpPayments(page, app, {currency, instructions}) {
    const {PaymentSettingsTab} = require('../../../pages/PaymentsPages.js');
    const tab = new PaymentSettingsTab(page, app.contextPath);
    await tab.goto();
    const before = {enabled: await tab.enableBox().isChecked()};
    await tab.enableBox().check();
    await tab.currencySelect().waitFor({state: 'visible', timeout: T});
    await tab.currencySelect().selectOption(currency);
    await tab.pluginSelect().selectOption({label: 'Manual Fee Payment'});
    await tab.instructionsBox().fill(instructions);
    const chosen = {currency: await tab.chosenOption(tab.currencySelect()), method: await tab.chosenOption(tab.pluginSelect())};
    const response = await tab.save();
    const out = {before, chosen, saveStatus: response.status(), saved: flat(await tab.savedStatus().innerText().catch(() => null), 60)};
    await idle(page);
    await sleep(1500);
    out.sideMenuAfterSave = await sideLabels(page);
    await page.reload();
    await idle(page);
    await page.locator('#app-nav [data-pc-section="header"]').first().waitFor({state: 'visible', timeout: T});
    out.sideMenuAfterReload = await sideLabels(page);
    const entry = page.locator('#app-nav [data-pc-section="header"][aria-label="Payments"] a').first();
    if (await entry.count()) {
        await entry.click();
        await page.waitForLoadState('load', {timeout: T}).catch(() => {});
        await idle(page);
        out.paymentsEntryOpens = {url: rel(page.url()), heading: flat(await page.locator('h1').first().innerText().catch(() => null), 80)};
    }
    return out;
}

/** The "Payments" page › "Payment Types": "Article Processing Charge" `amount`, "Save". */
async function setApc(page, app, amount) {
    const {JournalPaymentsPage} = require('../../../pages/PaymentsPages.js');
    const payments = new JournalPaymentsPage(page, app.contextPath);
    await payments.goto();
    const tab = await payments.showPaymentTypes();
    await tab.type('Article Processing Charge', String(amount));
    const response = await tab.save();
    await idle(page);
    return {saveStatus: response.status(), box: await tab.box('Article Processing Charge').inputValue()};
}

/**
 * The submission's workflow, the first of `labels` its stage offers pressed, the decision's pages
 * walked with "Continue" as they arrive, "Record Decision". Returns what was offered, the page it
 * opened on, the first page's radios (the "Request Payment" page's), the answer and the closing dialog.
 */
async function decide(page, app, submissionId, labels, name) {
    const {WorkflowPage} = require('../../../pages/WorkflowPage.js');
    const {DecisionWizardPage} = require(path.join(app.suiteDir, 'pages', 'DecisionWizardPages.js'));
    const workflow = new WorkflowPage(page, app.contextPath);
    await workflow.gotoEditorial(submissionId);
    await idle(page);
    const out = {offered: await workflow.actionButtonLabels()};
    out.pressed = labels.find((l) => out.offered.includes(l)) || null;
    if (!out.pressed) return out;
    await workflow.actionButton(out.pressed).click();
    const wizard = new DecisionWizardPage(page);
    await wizard.heading().waitFor({state: 'visible', timeout: T});
    await idle(page);
    out.heading = flat(await wizard.heading().innerText(), 120);
    out.radios = await wizard.currentStep().getByRole('radio').evaluateAll((els) =>
        els.map((e) => `${e.checked ? '(x)' : '( )'} ${(e.closest('label') || e.parentElement).innerText.replace(/\s+/g, ' ').trim()}`)
    ).catch(() => []);
    record(`decision-${name}`, await screen(page));
    out.pages = [out.heading];
    for (let i = 0; i < 5 && !(await wizard.recordButton.isVisible()); i++) {
        await wizard.continueStep();
        await sleep(500);
        out.pages.push(flat(await wizard.heading().innerText(), 120));
    }
    const posted = page.waitForResponse((r) => r.url().includes('/decisions') && r.request().method() === 'POST', {timeout: 60_000}).catch(() => null);
    const dialog = await wizard.recordDecision(/\S/);
    const r = await posted;
    out.decision = r ? r.status() : null;
    out.completion = flat(await dialog.innerText(), 200);
    return out;
}

/**
 * A declined submission, opened from the editors' dashboard view that lists it (`view`; by its address
 * when the view does not show it): "Delete", "Confirm". Returns the views read, how it was opened, the
 * buttons offered and the dialog's text.
 */
async function deleteSubmission(page, app, submissionId, {view, title}) {
    const {WorkflowPage} = require('../../../pages/WorkflowPage.js');
    const {EditorialDashboardPage} = require('../../../pages/EditorialDashboardPage.js');
    const workflow = new WorkflowPage(page, app.contextPath);
    const dash = new EditorialDashboardPage(page, app.contextPath);
    const out = {};
    try {
        await dash.goto();
        await idle(page);
        out.views = await dash.sideNav().locator('a[href*="dashboard/editorial"]').evaluateAll((as) => as.map((a) => a.textContent.replace(/\s+/g, ' ').trim()));
        await dash.openView(view);
        await idle(page);
        out.viewHeading = flat(await dash.heading().innerText().catch(() => null), 80);
        const row = dash.row(title);
        out.rowsInView = await row.count();
        await dash.viewButton(row.first()).click();
        await workflow.expectOpen(submissionId);
        out.openedFrom = `the "${view}" view, the row's "View"`;
    } catch (e) {
        out.viewFailed = String(e.message || e).split('\n')[0].slice(0, 200);
        await workflow.gotoEditorial(submissionId);
        out.openedFrom = 'its address';
    }
    await idle(page);
    out.offered = await workflow.actionButtonLabels();
    await workflow.actionButton('Delete').click();
    const dialog = page.getByRole('dialog', {name: 'Delete', exact: true});
    await dialog.waitFor({state: 'visible', timeout: T});
    out.dialog = flat(await dialog.innerText(), 200);
    // the dashboard's delete is a POST tunnelled as DELETE to …/api/v1/_submissions/{id}
    const answered = page.waitForResponse((r) => /\/_?submissions\/\d+$/.test(r.url().split('?')[0]) && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
    await dialog.getByRole('button', {name: 'Confirm', exact: true}).click();
    const r = await answered;
    out.answer = r ? `${r.request().method()} ${rel(r.url())} ${r.status()}` : null;
    await dialog.waitFor({state: 'detached', timeout: T}).catch(() => {});
    await idle(page);
    out.row = await sql(app, `SELECT count(*) FROM submissions WHERE submission_id = ${Number(submissionId)}`);
    return out;
}

/**
 * The signed-in user's dashboard (`landing`: "editorial" or "mySubmissions"), the top bar's "Tasks"
 * pressed. The window is read as it is, the failed one too: the bell's text, the list request's
 * answer, the window's text and its rows (the notification's id, its sentence, its title line).
 */
async function openTasks(page, app, landing, name) {
    await page.goto(app.url(`/index.php/${app.contextPath}/dashboard/${landing}`));
    await idle(page);
    const bell = page.getByRole('button', {name: /^Tasks/}).first();
    await bell.waitFor({state: 'visible', timeout: T});
    const out = {bell: flat(await bell.innerText(), 40)};
    const fetched = page.waitForResponse((r) => r.url().includes('task-notifications-grid/fetch-grid'), {timeout: T}).catch(() => null);
    await bell.click();
    const dialog = page.getByRole('dialog').filter({has: page.getByRole('heading', {name: 'Tasks', exact: true})}).last();
    await dialog.waitFor({state: 'visible', timeout: T});
    const r = await fetched;
    out.list = r ? `${r.request().method()} ${rel(r.url()).split('?')[0]} ${r.status()}` : null;
    out.listBody = r && r.status() >= 400 ? flat(await r.text().catch(() => ''), 300) : undefined;
    await idle(page);
    await sleep(1000);
    out.rows = await dialog.locator('tr.gridRow').evaluateAll((trs) =>
        trs.map((tr) => {
            const t = (sel) => (tr.querySelector(sel)?.textContent || '').replace(/\s+/g, ' ').trim();
            const box = tr.querySelector('input[type="checkbox"]');
            return {id: box ? box.value : null, sentence: t('.task .message'), title: t('.task .details .submission')};
        })
    );
    const s = await screen(page);
    record(`${name}-tasks`, {...s, rows: out.rows, list: out.list});
    await shot(page, `${name}-tasks`).catch(() => {});
    out.window = flat(s.text && s.text.dialog, 400);
    out.notices = s.notices;
    return {out, dialog};
}

/** Presses a task's text in the open window; returns the answer and where the page ended. */
async function pressTask(page, dialog, id, name) {
    const answer = page.waitForResponse((r) => r.url().includes('mark-read'), {timeout: T}).catch(() => null);
    await dialog.locator('tr.gridRow').filter({has: page.locator(`input[type="checkbox"][value="${id}"]`)}).locator('a').first().click();
    const r = await answer;
    await page.waitForLoadState('load', {timeout: 15_000}).catch(() => {});
    await idle(page).catch(() => {});
    await sleep(1500);
    const s = await screen(page);
    record(`${name}-pressed`, s);
    await shot(page, `${name}-pressed`).catch(() => {});
    return {answer: r ? `${r.request().method()} ${rel(r.url()).split('?')[0]} ${r.status()}` : null, urlAfter: rel(page.url()), heading: flat(await page.locator('h1').first().innerText().catch(() => null), 100)};
}

/** Ticks a task's box in the open window and presses "Delete"; returns the answer and the rows left. */
async function deleteTask(page, dialog, id) {
    await dialog.locator(`input[type="checkbox"][value="${id}"]`).check();
    const answer = page.waitForResponse((r) => r.url().includes('delete-notifications') && r.request().method() === 'POST', {timeout: T}).catch(() => null);
    await dialog.getByRole('link', {name: 'Delete', exact: true}).click();
    const r = await answer;
    await idle(page);
    await sleep(1000);
    return {answer: r ? r.status() : null, rowsLeft: await dialog.locator('tr.gridRow').count()};
}

/** What is stored, read only: the fee requests waiting and the fee tasks. */
async function stored(app) {
    return {
        queuedPayments: await sql(app, 'SELECT queued_payment_id FROM queued_payments ORDER BY 1'),
        feeTasks: await sql(app, 'SELECT notification_id, user_id, assoc_id FROM notifications WHERE type = 16777256 ORDER BY 1'),
    };
}

module.exports = {T, FEE_DUE, sleep, flat, rel, sideLabels, setUpPayments, setApc, decide, deleteSubmission, openTasks, pressTask, deleteTask, stored};
