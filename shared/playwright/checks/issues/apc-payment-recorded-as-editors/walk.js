// Issue report docs/issues/pkp-lib-12885-apc-payment-recorded-as-editors.md (pkp/pkp-lib#12885): the
// article processing charge an editor requests at acceptance is queued under the editor's account, so a
// fee the author pays online is listed under the editor's name. Takes the report's Steps on PKP's default
// test dataset (a dataset fleet, harness.md "Dataset fleets"), journal `publicknowledge`. The kit builds
// nothing; step 5 (PayPal confirming the payment) is the SQL lib.paypalConfirmsSql() gives, which writes
// what OJSPaymentManager::fulfillQueuedPayment() writes on PayPal's return.
//
//   setup  sign in as dbarnes; Settings › Distribution › "Payments": "Enable", "US Dollar", "Paypal Fee
//          Payment" (Account Name, Client ID, Secret "lr1211e", "Test Mode"), "Save"; "Payments" ›
//          "Payment Types": "Article Processing Charge" 50, "Save"
//   1-2    submission 4: "Accept and Skip Review" with "Request publication fee (50 USD)"
//   3      the charge as stored (queued_payments.payment_data: its userId)
//   4      as cmontgomerie: "Tasks", the fee task, the payment page (payment/pay/<n>)
//   5      PayPal confirms (the SQL)
//   6      as dbarnes: "Payments" › "Payments": the list's "User"
//
//   MODE=nb  the neighbour, alone: setup, then as dbarnes submission 8's workflow "Payments" › "Waived" ›
//            "Save"; the list names the editor who waived (fix in and out)
//
// Reset first:  npm run fleet-prep -- --feature issues-lr1211e --dataset 2 --reset
// Run (main):   PROBE_FEATURE=issues-lr1211e PROBE_AGENT=lr1211e node bin/probe.js ojs shared/playwright/checks/issues/apc-payment-recorded-as-editors/walk.js
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 npm run fleet-prep -- --feature issues-lr1211e-3_5 --dataset 2 --reset
//               PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lr1211e-3_5 PROBE_AGENT=lr1211e node bin/probe.js ojs shared/playwright/checks/issues/apc-payment-recorded-as-editors/walk.js
// Facts: .reports/<feature>/lr1211e/facts[-<run>]-ojs.json
const {forEachApp, launch, signIn, record} = require('../../../probe');

const MODE = process.env.MODE || 'walk';
const SUB = {id: 4, author: 'cmontgomerie', title: 'Computer Skill Requirements for New and Existing Teachers'};
const WAIVE = {id: 8};

forEachApp(async (app) => {
    if (app.name !== 'ojs') return; // the article processing charge exists only on a journal
    if (!app.dataset) throw new Error('walk.js runs on a dataset fleet');
    const L = require('./lib');
    const facts = {app: app.name, line: app.line || 'main', mode: MODE};
    const step = async (name, fn) => {
        try {
            facts[name] = await fn();
        } catch (e) {
            facts[name] = {failed: String(e.stack || e).split('\n').slice(0, 4).join(' | ')};
        }
        console.log(`[fact] ${name}: ${JSON.stringify(facts[name]).slice(0, 2500)}`);
    };
    const {page, close} = await launch(app);
    page.on('dialog', async (d) => {
        await d.accept().catch(() => {});
    });
    try {
        await signIn(page, 'dbarnes');
        await step('setup paypal', () => L.setUpPaypal(page, app, {currency: 'USD', account: 'lr1211e'}));
        await step('setup apc', () => L.setApc(page, app, 50));
        if (MODE === 'nb') {
            await step('nb waive 8', () => L.recordFee(page, app, WAIVE.id, 'Waived'));
            await step('nb payments list', () => L.paymentsList(page, app, 'nb'));
            await step('nb stored', () => L.stored(app));
            return;
        }
        await step('1-2 accept 4 requesting the fee', () => L.acceptRequestingFee(page, app, SUB.id));
        await step('3 stored after the request', () => L.stored(app));
        await step('3 editor tasks', () => L.ownTasks(page, app, 'editor'));
        await signIn(page, SUB.author);
        await step('4 author task and payment page', () => L.authorTask(page, app, SUB.title, 'author'));
        const n = facts['4 author task and payment page'] && facts['4 author task and payment page'].queuedPaymentId;
        await step('5 paypal confirms (sql)', async () => {
            if (!n) throw new Error('no request number from the payment page');
            const q = L.paypalConfirmsSql(n);
            const {sql} = require('../../../probe');
            return {sql: q, out: sql(app, q)};
        });
        await step('5 stored after the payment', () => L.stored(app));
        await signIn(page, 'dbarnes');
        await step('6 payments list', () => L.paymentsList(page, app, 'step5'));
    } finally {
        record('facts', facts);
        await close();
    }
});
