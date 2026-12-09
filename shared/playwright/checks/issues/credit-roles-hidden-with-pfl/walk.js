// Issue report docs/issues/pkp-lib-13098-pfl-hides-credit-roles.md (pkp/pkp-lib#13098): with the
// "CRediT Plugin" and the "Publication Facts Label plugin" both enabled, an article page's author list
// shows no CRediT roles.
//
// Takes the report's Steps through the screens on a dataset fleet freshly reset to PKP's default test
// dataset, as the dataset's editor `dbarnes` on `publicknowledge` (OJS only: OMP has neither plugin,
// OPS has no Publication Facts Label): Settings › Website › "Plugins", "CRediT Plugin" ticked and its
// "Settings" › "Show CRediT roles by author names on article landing pages." ticked (3.5; CRediT is core
// on main), "Publication Facts Label plugin" ticked; submission 17's "Contributors" › "Edit" on Vajiheh
// Karbasizaed, the role "Conceptualization", "Save" (with "Unpublish" before and "Publish" after only
// where "Edit" is not offered on the published version); the article page read. Then the
// control: "Publication Facts Label plugin" unticked, the article page read again. The kit builds nothing.
//
// Modes (first argument):
//   steps (default)  the Steps and the control.
//   nb               what a fix must leave alone (runs alone, on a fresh dataset): "CRediT Plugin"
//                    alone, a biography added beside the role, so the page holds a second `ul.authors`
//                    list (the biographies) which must stay without roles; the role shown once.
//
// Reset first:  [PKP_E2E_LINE=stable-3_5_0] npm run fleet-prep -- --feature issues-lr17[-3_5] --dataset 9 --reset
// Run (main):   PROBE_FEATURE=issues-lr17 PROBE_AGENT=lr17 node bin/probe.js ojs shared/playwright/checks/issues/credit-roles-hidden-with-pfl/walk.js [steps|nb]
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lr17-3_5 PROBE_AGENT=lr17 node bin/probe.js ojs …/walk.js
// Precondition walk (3.5 dataset as loaded): add `reorder` as the last argument.
// Fix trial:    on stable-3_5_0, PROBE_RUN=fix (steps), nb-in / nb-out (nb), with fix.diff applied or not.
// Facts: .reports/<feature>/lr17/credit-pfl[-<run>]-ojs.json
const {forEachApp, launch, signIn, screen, shot, record, idle, sql, serverLog} = require('../../../probe');
const L = require('./lib');

const mode = process.argv[2] && process.argv[2] !== 'reorder' ? process.argv[2] : 'steps';
// "reorder": first take the report's development-install precondition (CRediT's `versions` row
// deleted and inserted again, so it comes after PFL's), on the stable-3_5_0 dataset as loaded.
const reorder = process.argv.includes('reorder');

forEachApp(async (app) => {
    if (!app.dataset) throw new Error('walk.js runs on a dataset fleet (fleet-prep --dataset)');
    if (app.name !== 'ojs') return; // the Publication Facts Label plugin is OJS's alone
    const {WorkflowPage} = require('../../../pages/WorkflowPage.js');
    const run = process.env.PROBE_RUN ? `-${process.env.PROBE_RUN}` : '';
    const old = /3_5/.test(app.line || '');
    const facts = {app: app.name, line: app.line || 'main', mode, run: process.env.PROBE_RUN || null};
    const fact = (k, v) => {
        facts[k] = v;
        console.log(`[fact] ${app.name} ${k}: ${L.flat(JSON.stringify(v), 1600)}`);
    };
    const {page, close} = await launch(app);
    const consoleErrors = [];
    page.on('console', (m) => m.type() === 'error' && consoleErrors.push(L.flat(m.text(), 300)));
    page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${L.flat(e.message, 300)}`));
    const log = serverLog(app);
    const from = log.mark();
    /** One part; a throw is recorded, never fatal (a fix changes the screen). */
    const part = async (key, fn) => {
        try {
            await fn();
        } catch (e) {
            fact(`${key} error`, L.flat(e.message, 500));
            await shot(page, `credit-pfl-${key}-error${run}`).catch(() => {});
        }
    };
    const wf = new WorkflowPage(page, app.contextPath, {labels: {publicationGroup: 'Publication'}});
    const c = L.CASE;
    let unpublished = false;

    /** Steps 4-6: the contributor's "Edit" (after "Unpublish" where needed), the role, `extra`, "Save", "Publish". */
    const giveRole = async (extra) => {
        await L.openPage(wf, page, c.id, 'Contributors');
        fact('5 published-version warning', L.flat(await wf.dialog().getByText(/This version has been published/).first().innerText({timeout: 5000}).catch(() => null), 300));
        let dlg = await L.openContributorEdit(page, wf, c.contributor);
        const readOnly = dlg && (await dlg.locator('input[name="email"]').isDisabled().catch(() => false));
        if (readOnly) {
            fact('4 published version\'s form is read-only', true);
            await dlg.getByRole('button', {name: 'Close', exact: true}).first().click().catch(() => {});
            await L.sleep(800);
        }
        if (!dlg || readOnly) {
            await L.openWorkflow(page, app, c.id);
            fact('4 Unpublish', await L.unpublish(page));
            unpublished = true;
            await L.openPage(wf, page, c.id, 'Contributors');
            dlg = await L.openContributorEdit(page, wf, c.contributor);
        }
        fact('5 role field', await L.setRole(page, dlg, c.role));
        if (extra) fact('5 extra', await extra(dlg));
        await shot(page, `credit-pfl-5-form${run}`);
        fact('5 Save', await L.saveContributor(page, dlg));
        if (unpublished) {
            await L.openWorkflow(page, app, c.id);
            fact('6 Publish', await L.publish(page));
        }
    };

    try {
        if (reorder) {
            fact('0 rows before (table order)', sql(app, L.ROW_ORDER).split('\n'));
            fact('0 precondition', sql(app, L.REORDER));
            fact('0 rows after (table order)', sql(app, L.ROW_ORDER).split('\n'));
        }
        // step 1
        await signIn(page, 'dbarnes');
        if (mode === 'nb') {
            await part('nb', async () => {
                await L.openPlugins(app, page);
                if (old) fact('nb CRediT Plugin', await L.setPlugin(app, page, L.PLUGINS.credit, true));
                if (old) fact('nb CRediT Plugin Settings', await L.showCreditRoles(app, page));
                fact('nb plugin load order (beside)', L.loadOrder(app, sql));
                await giveRole(async (dlg) => {
                    const frame = dlg.frameLocator('iframe[id*="biography"]').first();
                    await frame.locator('body').click();
                    await frame.locator('body').pressSequentially('Microbiologist lr17x.', {delay: 10});
                    await dlg.getByText('Biography', {exact: false}).first().click().catch(() => {}); // blur, so the form takes the text
                    await L.sleep(500);
                    return 'biography "Microbiologist lr17x."';
                });
                fact('nb article page', await L.readArticle(page, app, c.page));
                record(`credit-pfl-nb${run}-screen`, await screen(page));
                await shot(page, `credit-pfl-nb-article${run}`);
            });
            return;
        }
        // steps 2-3
        await part('2-3', async () => {
            await L.openPlugins(app, page);
            fact('2 CRediT Plugin', await L.setPlugin(app, page, L.PLUGINS.credit, true));
            if (old) fact('2 CRediT Plugin Settings, roles shown on article pages', await L.showCreditRoles(app, page));
            fact('3 Publication Facts Label plugin', await L.setPlugin(app, page, L.PLUGINS.pfl, true));
            fact('3 plugin load order (beside)', L.loadOrder(app, sql));
            fact('4 check query', sql(app, L.CHECK).split('\n'));
        });
        // steps 4-6
        await part('4-6', () => giveRole(null));
        // step 7
        await part('7', async () => {
            fact('7 article page', await L.readArticle(page, app, c.page));
            record(`credit-pfl-7${run}-screen`, await screen(page));
            await shot(page, `credit-pfl-7-article${run}`);
        });
        // control: the Publication Facts Label plugin off
        await part('control', async () => {
            await L.openPlugins(app, page);
            fact('8 Publication Facts Label plugin off', await L.setPlugin(app, page, L.PLUGINS.pfl, false));
            fact('9 article page, PFL off', await L.readArticle(page, app, c.page));
            await shot(page, `credit-pfl-9-article-pfl-off${run}`);
        });
    } finally {
        fact('console errors', consoleErrors);
        fact('server log', log.since(from));
        record(`credit-pfl${run}`, facts);
        await close();
    }
});
