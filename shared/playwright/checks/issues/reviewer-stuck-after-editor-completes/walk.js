// pkp/pkp-lib#13894 issue walk: when an editor completes a review for the reviewer, the reviewer's
// review page stays on "1. Request" and the reviewer cannot open the review again.
// Issue report: docs/issues/pkp-lib-13894-reviewer-stuck-after-editor-completes.md.
// On PKP's default test dataset (a dataset fleet, harness.md "Dataset fleets"), journal or press
// `publicknowledge`; the kit builds nothing. A preprint server has no review: not walked.
// Helpers: ./lib.js.
//
// MODE=walk (default), OJS submission 12 / OMP submission 17, reviewer Paul Hudson (`phudson`):
//   1 `dbarnes`; 2 the submission's workflow; 3 Paul Hudson's "More Actions" › "Review Details";
//   on 3.5 (the window has "Confirm"): 4 "Upload File" with lt1207g-review.pdf, 5 {OJS}
//   "Recommendation" "Accept Submission", 6 "Confirm"; on main (no "Confirm"): "Modify Review",
//   {OJS} the recommendation, "Save Changes". Then the reviewer's side (MODE=reviewer).
//   SAVE_INSTALL=<dir> (on stable-3_5_0) then copies the walked install into <dir>/<app>/pgsql/, so
//   the `main` fleet can load and upgrade it: reset with
//   PKP_E2E_DATASET_BRANCH=../../../<dir relative to the repo>/<app> (harness.md "Dataset fleets").
// MODE=reviewer, the reviewer's side alone (main, on the install upgraded from 3.5):
//   7 `phudson`; 8 "My Assignments as Reviewer" › "All assignments", the row's action button;
//   9 the step tabs and the open step; 10 the step's submit button (pressed when enabled);
//   step 3's tab when it can be selected; 11 the page's address with ?step=4.
// MODE=nb, the neighbour alone (with a fix in and out): Julie Janssen (`jjanssen`), whose request on
//   the same submission is unanswered, opens it with ?step=4: must stay on "1. Request", tabs 2-4
//   disabled.
//
// Reset first:  npm run fleet-prep -- --feature <feature> --dataset <n> --reset   (PKP_E2E_LINE=stable-3_5_0 for 3.5)
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=<3.5 feature> PROBE_AGENT=<id> [SAVE_INSTALL=<dir>] node bin/probe.js ojs,omp shared/playwright/checks/issues/reviewer-stuck-after-editor-completes/walk.js
// Run (main):   PROBE_FEATURE=<feature> PROBE_AGENT=<id> [MODE=reviewer|nb] node bin/probe.js ojs,omp shared/playwright/checks/issues/reviewer-stuck-after-editor-completes/walk.js
// Facts: .reports/<feature>/<id>/stuck-facts-<mode>[-<run>]-<app>.json
const path = require('path');
const {forEachApp, launch, signIn, screen, shot, record, idle, serverLog} = require('../../../probe');
const L = require('./lib.js');

const MODE = process.env.MODE || 'walk';

forEachApp(async (app) => {
    const c = L.CASES[app.name];
    if (!c) { console.log(`[stuck ${app.name}] no review stage: not walked`); return; }
    const o = {app: app.name, line: app.line || 'main', mode: MODE, submission: c.id};
    const {page, close} = await launch(app);
    const log = serverLog(app);
    const from = log.mark();
    const step = async (key, fn) => {
        try { o[key] = await fn(); } catch (e) {
            o[key] = {threw: L.flat(e.message, 400)};
            record(`stuck-${MODE}-${key}-threw`, await screen(page).catch(() => ({url: page.url()})));
            await shot(page, `stuck-${MODE}-${key}-threw`).catch(() => {});
        }
        console.log(`[stuck ${app.name} ${MODE}] ${key}`, JSON.stringify(o[key]).slice(0, 2500));
        return o[key];
    };
    const snap = async (label) => { record(label, await screen(page)); await shot(page, label).catch(() => {}); };

    // The reviewer's side: steps 7-11 (or the neighbour's ?step=4 alone).
    const reviewer = async (who, {neighbour = false} = {}) => {
        await step(`${who.username}-signIn`, async () => { await signIn(page, who.username, {contextPath: app.contextPath}); return {ok: true}; });
        if (neighbour) {
            await step('nb-list', () => L.openFromList(page, app, c));
            await step('nb-step4', async () => {
                await page.goto(L.withStep(page, 4));
                await idle(page);
                const t = await L.tabs(page);
                const p = await L.panel(page);
                await snap('stuck-nb-step4');
                return {url: page.url().replace(/^https?:\/\/[^/]+/, ''), tabs: t, panel: p};
            });
            return;
        }
        await step('list', () => L.openFromList(page, app, c));                                                     // 8
        await step('opened', async () => {                                                                         // 9
            const t = await L.tabs(page);
            const p = await L.panel(page);
            await snap(`stuck-${MODE}-9-opened`);
            return {tabs: t, panel: p};
        });
        await step('submitStep', async () => {                                                                     // 10
            const p = page.locator('[role="tabpanel"]:visible').first();
            const submit = p.locator('button[type="submit"], button.submitFormButton').filter({hasText: /Accept Review|Save and continue|Continue to Step/}).first();
            if (!(await submit.count())) return {button: null};
            const name = L.flat(await submit.innerText(), 80);
            if (await submit.isDisabled()) return {button: name, disabled: true};
            const privacy = p.locator('input[name="privacyConsent"]');
            if (await privacy.count() && !(await privacy.isChecked())) await privacy.check();
            const sent = page.waitForResponse((r) => /saveStep|save-step/i.test(r.url()) && r.request().method() === 'POST', {timeout: L.T}).catch(() => null);
            await submit.click();
            const res = await sent;
            await idle(page);
            await L.sleep(1000);
            const after = {tabs: await L.tabs(page).catch(() => null)};
            await snap(`stuck-${MODE}-10-after-submit`);
            return {button: name, disabled: false, status: res ? res.status() : null, answer: res ? L.flat(await res.text().catch(() => null), 300) : null, after};
        });
        await step('step3', async () => {                                                                          // step 3, when it can be selected
            const tab = page.locator('#reviewTabs [role="tab"]').filter({hasText: /^3\./}).first();
            if ((await tab.getAttribute('aria-disabled')) === 'true') return {selectable: false};
            await tab.click();
            const p = await L.panel(page);
            await snap(`stuck-${MODE}-step3`);
            return {selectable: true, panel: p, fileListed: p.text.includes(L.FILE)};
        });
        await step('typedStep4', async () => {                                                                     // 11
            await page.goto(L.withStep(page, 4));
            await idle(page);
            const t = await L.tabs(page);
            const p = await L.panel(page);
            await snap(`stuck-${MODE}-11-step4-typed`);
            return {url: page.url().replace(/^https?:\/\/[^/]+/, ''), tabs: t, panel: p};
        });
    };

    try {
        if (MODE === 'nb') {
            await reviewer(c.neighbour, {neighbour: true});
            return;
        }
        if (MODE === 'walk') {
            await step('signIn', async () => { await signIn(page, 'dbarnes', {contextPath: app.contextPath}); return {ok: true}; });  // 1
            await step('workflow', async () => { await L.openWorkflow(page, app, c.id); return {url: page.url()}; });                // 2
            await step('rowBefore', async () => ({row: L.flat(await L.reviewerRow(page, c.reviewer.name).innerText(), 300)}));
            let details = null;
            await step('details', async () => {                                                                                       // 3
                const m = await L.rowMenu(page, c.reviewer.name, 'Review Details');
                details = m.dialog;
                await snap('stuck-3-review-details');
                return {menu: m.items, ...(await L.controls(details))};
            });
            await step('complete', async () => {                                                                                      // 4-6
                const legacy = await details.getByRole('button', {name: 'Confirm', exact: true}).count();
                const r = legacy ? await L.confirmInDetails(page, c, details, L.theFile()) : await L.saveInModify(page, c, details);
                await snap('stuck-6-after-complete');
                return {path: legacy ? 'Review Details › Confirm' : 'Modify Review › Save Changes', ...r};
            });
        }
        await reviewer(c.reviewer);
        if (MODE === 'walk' && process.env.SAVE_INSTALL) {
            await step('saveInstall', async () => {
                const branch = app.line && app.line !== 'main' ? app.line : 'main';
                const datasetConfig = path.join(__dirname, '..', '..', '..', '..', '..', 'checkouts', 'datasets', app.name, branch, 'pgsql', 'config.inc.php');
                return L.saveInstall(app, path.resolve(process.env.SAVE_INSTALL), datasetConfig);
            });
        }
    } finally {
        o.serverLog = log.since(from).slice(0, 40);
        record(`stuck-facts-${MODE}`, o);
        await idle(page).catch(() => {});
        await close();
    }
});
