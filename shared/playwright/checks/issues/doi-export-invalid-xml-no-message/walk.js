// Issue report docs/issues/pkp-lib-13415-doi-export-invalid-xml-no-message.md (from pkp/pkp-lib#13415):
// the report's Steps to reproduce, walked through the screens on PKP's default test dataset (a dataset
// fleet, harness.md "Dataset fleets"), context `publicknowledge`, as the dataset's own `dbarnes`. OJS
// (submission 17, control 1) and OPS (preprint 17, control 2); OMP has no Crossref plugin. The kit
// builds nothing; the script empties the test install's dead `[proxy]` keys (the Preconditions: the
// server reaches crossref.org, whose schema the plugin checks each export against).
//
//   1. sign in as dbarnes
//   2-4. Plugins: "Crossref Manager Plugin" ticked; DOIs › "Setup": prefix 10.1234, "Save";
//        "Registration": Crossref, depositor name and email, "Save"
//   5. submission 17: "Unpublish" ("Unpost"), confirmed
//   6. Publication › "Contributors": "Edit" Vajiheh Karbasizaed, "Family Name" (English) a 68-character
//      name, "Save"
//   7. "Publish" ("Post"), confirmed
//   8. DOIs: tick 1 [OPS 2] and 17, "Assign DOIs"
//   9. tick 17, "Export DOIs" › "Export DOIs": the window, the answer, any file
//  10. control: tick 1 [2], "Export DOIs" › "Export DOIs": the file, the confirmation closed
//
// Argument `neighbour` (runs alone, for the fix trial): steps 1-4, "Assign DOIs" on 1 [2], step 10.
//
// Reset first:  npm run fleet-prep -- --feature issues-lr1209e --dataset 2 --reset --apps ojs,ops
// Run (main):   bin/app-lock.sh shared ojs,ops -- env PROBE_FEATURE=issues-lr1209e PROBE_AGENT=lr1209e \
//                 node bin/probe.js all shared/playwright/checks/issues/doi-export-invalid-xml-no-message/walk.js [neighbour]
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 (fleet-prep with --feature issues-lr1209e-3_5), then
//               PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lr1209e-3_5 PROBE_AGENT=lr1209e node bin/probe.js all <this file>
// The fix (3.5): PKP_E2E_LINE=stable-3_5_0 node bin/try-fix.js apply …/fix-ojs.diff ojs; … fix-ops.diff ops
//               (PROBE_RUN=fix, nb-in; nb-out with the fix out)
// Facts: .reports/<feature>/lr1209e/export-<mode>-facts[-<run>]-<app>.json
const {forEachApp, launch, signIn, signOut, screen, shot, record, outFile} = require('../../../probe');
const L = require('./lib');

const NEIGHBOUR = process.argv.includes('neighbour');
const WORK = {ojs: 17, ops: 17};
const CONTROL = {ojs: 1, ops: 2};
const CONTRIBUTOR = 'Vajiheh Karbasizaed';
const LONG = 'Karbasizaed for the Isfahan Nosocomial Infection Study Group lr1209e'; // 68 characters

forEachApp(async (app) => {
    if (!['ojs', 'ops'].includes(app.name)) {
        console.log(`[lr1209e] ${app.name}: no Crossref plugin; skipped`);
        return;
    }
    if (!app.dataset) throw new Error('walk.js runs on a dataset fleet (fleet-prep --dataset n --reset)');
    const mode = NEIGHBOUR ? 'neighbour' : 'steps';
    const run = process.env.PROBE_RUN ? `-${process.env.PROBE_RUN}` : '';
    const nm = (s) => `export-${mode}-${s}${run}`;
    const facts = {app: app.name, line: app.line || 'main', dataset: app.dataset, mode, run: process.env.PROBE_RUN || null, steps: {}};
    facts.proxy = L.clearDeadProxy(app);
    const {page, close} = await launch(app);
    page.on('dialog', (d) => d.accept().catch(() => {}));
    const step = async (k, fn) => {
        try {
            const v = await fn();
            facts.steps[k] = v;
            console.log(`[lr1209e] ${app.name} ${k}: ${L.flat(JSON.stringify(v), 2000)}`);
            return v;
        } catch (e) {
            facts.steps[`ERROR ${k}`] = L.flat(String(e && e.stack ? e.stack : e), 1200);
            console.log(`[lr1209e] ${app.name} ERROR ${k}: ${L.flat(String(e), 400)}`);
            await shot(page, nm(`err-${k.replace(/\W+/g, '-')}`)).catch(() => {});
            return null;
        }
    };
    const exportStep = async (k, id, label) =>
        step(k, async () => {
            const r = await L.exportDois(page, app, id, nm(label), outFile);
            record(nm(`${label}-screen`), await screen(page));
            await shot(page, nm(label)).catch(() => {});
            r.closeError = await L.closeErrorWindow(page, app);
            return r;
        });
    try {
        await step('1 sign in', async () => {
            await signIn(page, 'dbarnes', {contextPath: app.contextPath});
            return {url: L.rel(page.url())};
        });
        await step('2-4 crossref setup', async () => L.setupCrossref(page, app));
        if (NEIGHBOUR) {
            await step('8 assign DOIs (control only)', async () => L.assignDois(page, app, [CONTROL[app.name]]));
            await exportStep('10 export the control', CONTROL[app.name], 'step10-control');
        } else {
            const id = WORK[app.name];
            await step('5 unpublish', async () => {
                const frame = L.workflowFrame(page, app);
                await frame.gotoEditorial(id);
                await page.waitForTimeout(1000);
                return L.unpostShown(page);
            });
            await step('6 family name', async () => {
                const r = await L.renameContributor(page, app, id, CONTRIBUTOR, LONG);
                record(nm('step6-contributors'), await screen(page));
                return r;
            });
            await step('7 publish', async () => {
                // The header's "Publish" sits on the Publication pages (3.5 opens on the stage).
                const opened = await L.openPage(L.workflowFrame(page, app), page, id, 'Title & Abstract');
                const r = {opened, ...(await L.publishShownVersion(page))};
                record(nm('step7-published'), await screen(page));
                return r;
            });
            await step('8 assign DOIs', async () => L.assignDois(page, app, [CONTROL[app.name], id]));
            await exportStep('9 export the work', id, 'step9-export');
            await exportStep('10 export the control', CONTROL[app.name], 'step10-control');
        }
        await signOut(page).catch(() => {});
    } finally {
        record(nm('facts'), facts);
        await close();
    }
});
