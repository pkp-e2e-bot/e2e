// Helpers of walk.js (issue report docs/issues/pkp-lib-12885-apc-payment-recorded-as-editors.md).
// Requiring this file runs nothing. Every helper presses what a person presses; the page objects are the
// suite's (shared/playwright/pages/PaymentsPages.js, NotificationsPages.js, WorkflowPage.js and the OJS
// DecisionWizardPages.js). acceptRequestingFee, setApc, recordFee and paymentsList are copied from
// ../fee-task-stays-after-fee-recorded/lib.js, the settings save from
// ../priced-file-link-price-twice-or-missing/lib.js (set to PayPal here), so this folder stays self-contained.
const path = require('path');
const {idle, screen, record, shot, sql} = require('../../../probe');

const T = 30_000;
const FEE_DUE = 'The publication fee is due for payment.';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 400) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const rel = (u) => (u == null ? u : String(u).replace(/^https?:\/\/[^/]+/, ''));

/**
 * Settings › Distribution › "Payments": "Enable", the currency, "Paypal Fee Payment" with its
 * "Account Name", "Client ID", "Secret" and "Test Mode", "Save".
 */
async function setUpPaypal(page, app, {currency, account}) {
    const {PaymentSettingsTab} = require('../../../pages/PaymentsPages.js');
    const tab = new PaymentSettingsTab(page, app.contextPath);
    await tab.goto();
    const before = {enabled: await tab.enableBox().isChecked()};
    await tab.enableBox().check();
    await tab.currencySelect().waitFor({state: 'visible', timeout: T});
    await tab.currencySelect().selectOption(currency);
    await tab.pluginSelect().selectOption({label: 'Paypal Fee Payment'});
    await tab.accountNameBox().waitFor({state: 'visible', timeout: T});
    await tab.accountNameBox().fill(account);
    await tab.clientIdBox().fill(account);
    await tab.secretBox().fill(account);
    // "Test Mode" › "Enable" (by its field name: the group's markup differs between main and 3.5)
    await tab.panel().locator('input[name="testMode"]').check();
    const chosen = {currency: await tab.chosenOption(tab.currencySelect()), method: await tab.chosenOption(tab.pluginSelect())};
    const response = await tab.save();
    return {before, chosen, saveStatus: response.status(), saved: flat(await tab.savedStatus().innerText().catch(() => null), 60)};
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
    const s = await screen(page);
    return {saveStatus: response.status(), notices: s.notices, box: await tab.box('Article Processing Charge').inputValue()};
}

/**
 * A submission in the Submission stage: "Accept and Skip Review", the "Request Payment" page as it
 * arrives (its choices, the one chosen), "Continue" to the last page, "Record Decision".
 */
async function acceptRequestingFee(page, app, submissionId) {
    const {WorkflowPage} = require('../../../pages/WorkflowPage.js');
    const {DecisionWizardPage} = require(path.join(app.suiteDir, 'pages', 'DecisionWizardPages.js'));
    const workflow = new WorkflowPage(page, app.contextPath);
    await workflow.gotoEditorial(submissionId);
    await idle(page);
    await workflow.actionButton('Accept and Skip Review').click();
    const wizard = new DecisionWizardPage(page);
    await wizard.heading().waitFor({state: 'visible', timeout: T});
    await wizard.currentStep().getByRole('radio').first().waitFor({state: 'visible', timeout: T});
    const out = {heading: flat(await wizard.heading().innerText(), 120)};
    out.radios = await wizard.currentStep().getByRole('radio').evaluateAll((els) =>
        els.map((e) => `${e.checked ? '(x)' : '( )'} ${(e.closest('label') || e.parentElement).innerText.replace(/\s+/g, ' ').trim()}`)
    );
    record(`request-payment-${submissionId}`, await screen(page));
    for (let i = 0; i < 4 && !(await wizard.recordButton.isVisible()); i++) {
        await wizard.continueStep();
        await sleep(500);
    }
    const posted = page.waitForResponse((r) => r.url().includes('/decisions') && r.request().method() === 'POST', {timeout: 60_000}).catch(() => null);
    const dialog = await wizard.recordDecision('Skipped Review');
    const r = await posted;
    out.decision = r ? r.status() : null;
    out.completion = flat(await dialog.innerText(), 200);
    return out;
}

/**
 * As the signed-in Author: My Submissions, "Tasks", the rows; then the fee task for `title`: press it
 * and read the page it opens. Returns the request's number from the page's address.
 */
async function authorTask(page, app, title, name) {
    const {TasksPanel} = require('../../../pages/NotificationsPages.js');
    await page.goto(app.url(`/index.php/${app.contextPath}/dashboard/mySubmissions`));
    await idle(page);
    const tasks = new TasksPanel(page);
    await tasks.bell().first().waitFor({state: 'visible', timeout: T});
    await tasks.open();
    const out = {rows: await tasks.rowTexts()};
    record(`${name}-tasks`, {...(await screen(page)), rows: out.rows});
    await shot(page, `${name}-tasks`).catch(() => {});
    const row = tasks.row(FEE_DUE).filter({hasText: title});
    out.feeTask = await row.count();
    if (!out.feeTask) return out;
    await tasks.link(row.first()).click();
    await page.waitForURL((u) => /\/payment\/pay\/\d+/.test(u.pathname), {waitUntil: 'commit', timeout: T}).catch(() => {});
    await idle(page);
    const s = await screen(page);
    record(`${name}-payment-page`, s);
    await shot(page, `${name}-payment-page`).catch(() => {});
    const m = /\/payment\/pay\/(\d+)/.exec(page.url());
    out.queuedPaymentId = m ? Number(m[1]) : null;
    out.opened = {url: rel(page.url()), page: flat(await page.locator('.page, main').first().innerText().catch(() => null), 300)};
    return out;
}

/** The tasks a signed-in user's "Tasks" panel lists (for the editor: no fee task of their own). */
async function ownTasks(page, app, name) {
    const {TasksPanel} = require('../../../pages/NotificationsPages.js');
    await page.goto(app.url(`/index.php/${app.contextPath}/dashboard/editorial`));
    await idle(page);
    const tasks = new TasksPanel(page);
    const bell = await tasks.bell().first().isVisible().catch(() => false);
    if (!bell) return {bell: false};
    await tasks.open();
    const rows = await tasks.rowTexts();
    record(`${name}-tasks`, {...(await screen(page)), rows});
    return {rows, feeTasks: rows.filter((r) => r.includes(FEE_DUE)).length};
}

/**
 * Step 4 on an install with no PayPal account: the SQL that writes what OJS writes when PayPal confirms
 * the payment (PaypalPaymentPlugin::handle() → OJSPaymentManager::fulfillQueuedPayment():
 * createCompletedPayment() with the request's user, OJSCompletedPaymentDAO::insertObject(),
 * QueuedPaymentDAO::deleteById(), which deletes the request's notifications first). The values are read
 * from the request's stored (serialized) data, as the code reads them.
 */
function paypalConfirmsSql(queuedPaymentId) {
    const n = Number(queuedPaymentId);
    return [
        'INSERT INTO completed_payments (timestamp, payment_type, context_id, user_id, assoc_id, amount, currency_code_alpha, payment_method_plugin_name)',
        "SELECT now(), substring(payment_data from 's:4:\"type\";i:(\\d+);')::int,",
        "  substring(payment_data from 's:9:\"contextId\";i:(\\d+);')::bigint,",
        "  substring(payment_data from 's:6:\"userId\";i:(\\d+);')::bigint,",
        "  substring(payment_data from 's:7:\"assocId\";i:(\\d+);')::bigint,",
        "  substring(payment_data from 's:6:\"amount\";d:([0-9.]+);')::float,",
        "  substring(payment_data from 's:12:\"currencyCode\";s:3:\"([A-Z]{3})\";'),",
        "  'PaypalPayment'",
        `FROM queued_payments WHERE queued_payment_id = ${n};`,
        `DELETE FROM notifications WHERE assoc_type = 1048587 AND assoc_id = ${n};`,
        `DELETE FROM queued_payments WHERE queued_payment_id = ${n};`,
    ].join('\n');
}

/** The workflow header's "Payments" menu: `option` and "Save". */
async function recordFee(page, app, submissionId, option) {
    const {WorkflowPage} = require('../../../pages/WorkflowPage.js');
    const {WorkflowPaymentsMenu} = require('../../../pages/PaymentsPages.js');
    const workflow = new WorkflowPage(page, app.contextPath);
    await workflow.gotoEditorial(submissionId);
    await idle(page);
    const menu = new WorkflowPaymentsMenu(page);
    await menu.open();
    const response = await menu.saveOption(option);
    return {save: `${response.request().method()} ${rel(response.url())} ${response.status()}`, saved: flat(await menu.savedStatus().innerText().catch(() => null), 40)};
}

/** The side menu's "Payments" › tab "Payments": the list's rows as cells. */
async function paymentsList(page, app, name) {
    const {JournalPaymentsPage} = require('../../../pages/PaymentsPages.js');
    const payments = new JournalPaymentsPage(page, app.contextPath);
    await payments.gotoTab('Payments');
    await idle(page);
    record(`${name}-payments-list`, await screen(page));
    await shot(page, `${name}-payments-list`).catch(() => {});
    return {
        columns: await payments.listColumns().evaluateAll((ths) => ths.map((th) => th.textContent.replace(/\s+/g, ' ').trim())),
        rows: await payments.listRows().evaluateAll((rows) => rows.map((tr) => [...tr.querySelectorAll(':scope > td')].map((td) => td.textContent.replace(/\s+/g, ' ').trim()).join(' | '))),
    };
}

/** What is stored, read only: the requests (owner, submission), the fee tasks, the records. */
async function stored(app) {
    return {
        raw: sql(app, 'SELECT queued_payment_id, payment_data FROM queued_payments ORDER BY 1'),
        queued: sql(app, "SELECT queued_payment_id, substring(payment_data from 's:6:\"userId\";i:(\\d+);') AS user_id, substring(payment_data from 's:7:\"assocId\";i:(\\d+);') AS assoc_id, substring(payment_data from 's:6:\"amount\";[di]:([0-9.]+);') AS amount FROM queued_payments ORDER BY 1"),
        feeTasks: sql(app, 'SELECT n.user_id, u.username, n.assoc_id FROM notifications n JOIN users u ON u.user_id = n.user_id WHERE n.type = 16777256 ORDER BY n.assoc_id, n.user_id'),
        completed: sql(app, 'SELECT c.user_id, u.username, c.assoc_id, c.amount, c.currency_code_alpha, c.payment_method_plugin_name FROM completed_payments c LEFT JOIN users u ON u.user_id = c.user_id ORDER BY c.completed_payment_id'),
    };
}

module.exports = {T, FEE_DUE, sleep, flat, rel, setUpPaypal, setApc, acceptRequestingFee, authorTask, ownTasks, paypalConfirmsSql, recordFee, paymentsList, stored};
