// Issue report docs/issues/pkp-lib-13893-return-to-done-other-stage-refused.md (pkp/pkp-lib#13893):
// an editor publishes a submission from Copyediting, returns it to the workflow (it goes back to
// Copyediting), and "Return to Done" › "Confirm" is refused.
// Takes the report's Steps on PKP's default test dataset as dbarnes (OJS submission 19, OMP book 7):
//   1-2. sign in, open the submission (Copyediting)
//   3-4. Publication › "Title & Abstract" › "Schedule For Publication" ("Publish") and its windows
//   5.   "Return to Workflow" › "Confirm" (bubble "Copyediting")
//   6.   "Return to Done" › "Confirm" (records the request, any "Error" window, the header
//        before and after a reload), then the Activity Log
// OPS has no stage before Production: the steps mode records that and stops.
// NB=1 is the control and the fix's neighbour, alone: a submission published from Production
// (OJS 17, OMP 14, OPS 12, all in Done) is returned to the workflow and back to Done.
// WAY=1 is the way round, alone: steps 1-5, then the Copyediting stage's "Send To Production"
// › "Continue" … "Record Decision", then "Return to Done" › "Confirm" from Production.
// 3.5 has no Done stage: the steps record what the header offers instead.
// Reset first: npm run fleet-prep -- --feature <feature> --dataset <n> --reset
// Run: PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/return-to-done-other-stage-refused/walk.js
//      (PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 in front for 3.5; PROBE_RUN=fix|nb-in|nb-out for the fix trial)
const {forEachApp, launch, signIn, screen, record} = require('../../../probe');
const L = require('./lib');

forEachApp(async (app) => {
    if (!app.dataset) throw new Error('walk.js runs on a dataset fleet (fleet-prep --dataset n --reset)');
    const nb = !!process.env.NB;
    const item = nb ? L.CONTROL[app.name] : L.STEPS[app.name];
    const facts = {app: app.name, line: app.line || 'main', mode: nb ? 'neighbour' : 'steps', item: item ? item.id : null};
    const fact = (k, v) => {
        facts[k] = v;
        console.log(`[fact] ${app.name} ${k}: ${JSON.stringify(v).slice(0, 2000)}`);
    };
    const step = async (k, fn) => { try { fact(k, await fn()); } catch (e) { fact(k, {error: L.flat(e.message, 400)}); } };
    if (!item) {
        fact('skipped', 'no stage before Production on a preprint server');
        record('walk-facts', facts);
        return;
    }
    const {page, close} = await launch(app);
    try {
        // 1-2
        await signIn(page, 'dbarnes');
        await L.open(page, app, item.id);
        await step('2 header', () => L.readHeader(page, app));
        record('step2-workflow', await screen(page));
        if (!nb) {
            // 3-4
            await step('4 publish', () => L.publish(page, app, item.issue));
            await L.open(page, app, item.id);
            await step('4 header after publish', () => L.readHeader(page, app));
            record('step4-workflow', await screen(page));
        }
        // 5
        await step('5 return to workflow', () => L.pressAndConfirm(page, app, item.id, 'Return to Workflow', 'step5'));
        if (process.env.WAY) await step('5b send to production', () => L.sendToProduction(page, app, item.id));
        // 6
        await step('6 return to done', () => L.pressAndConfirm(page, app, item.id, 'Return to Done', 'step6'));
        await step('6 activity log', () => L.activityLog(page, app));
    } finally {
        record('walk-facts', facts);
        await close();
    }
});
