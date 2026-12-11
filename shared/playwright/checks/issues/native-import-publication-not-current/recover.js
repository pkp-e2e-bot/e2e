// Recovery check for pkp/pkp-lib#12729 (OJS): after Steps 1–5 of walk.js,
// can the manager remove the imported submission on screen, and does that
// bring the public pages back?
//
//   a. Dashboard: the sidebar's "Search submissions" with the article's title,
//      the imported submission's row in "Search Results", "View"; failing
//      that, the address a "View" leads to (?workflowSubmissionId=<id>)
//   b. the workflow window: what it shows and which actions it offers;
//      "Unpublish" (and its confirmation) and "Delete" when offered
//   c. the journal's home page and the issue page again
//
// Reset first:  npm run fleet-prep -- --feature issues-lr1211i --dataset 7 --reset
// Run:          PROBE_RUN=recover PROBE_FEATURE=issues-lr1211i PROBE_AGENT=lr1211i node bin/probe.js ojs shared/playwright/checks/issues/native-import-publication-not-current/recover.js
const fs = require('fs');
const {forEachApp, launch, signIn, record, sql, outFile} = require('../../../probe');
const L = require('./lib');

const TITLE = 'Antimicrobial, heavy metal resistance and plasmid profile';

async function dialogState(page) {
    return page.evaluate(() => [...document.querySelectorAll('[role="dialog"]')]
        .filter((e) => e.offsetWidth || e.offsetHeight)
        .map((d) => ({
            text: d.innerText.replace(/\s+/g, ' ').trim().slice(0, 600),
            buttons: [...d.querySelectorAll('button')].filter((b) => b.offsetWidth || b.offsetHeight).map((b) => b.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 40),
        }))).catch(() => []);
}

forEachApp(async (app) => {
    if (app.name !== 'ojs') return;
    const facts = {app: app.name, line: app.line || 'main'};
    const {page, close} = await launch(app);
    page.setDefaultTimeout(20_000);
    const errs = L.scriptErrors(page);
    const w = L.watch(page);
    try {
        await signIn(page, 'rvaca');
        await L.openNative(app, page);
        const ex = await L.exportOne(app, page, TITLE);
        const ed = L.dropPublicationInternalIds(ex.xml);
        const f = outFile('edited.xml');
        fs.writeFileSync(f, ed.xml);
        facts.import = await L.importFile(page, f);
        const newId = sql(app, 'SELECT max(submission_id) FROM submissions');
        facts.newId = newId;
        facts.db = L.dbRead(app, newId);
        // a
        const {EditorialDashboardPage} = require('../../../pages/EditorialDashboardPage.js');
        const dash = new EditorialDashboardPage(page, app.contextPath);
        await dash.goto('?currentViewId=active');
        await dash.globalSearch(TITLE.slice(0, 30)).catch((e) => { facts.searchError = L.flat(e.message, 200); });
        await L.sleep(1500);
        const row = page.locator('main table tbody tr').filter({hasText: new RegExp(`^\\s*${newId}\\b`)});
        facts.dashboard = {
            rows: (await page.locator('main table tbody tr').allInnerTexts().catch(() => [])).map((t) => L.flat(t, 160)),
            found: await row.count(),
        };
        await L.snap(page, 'rec-dashboard');
        // b
        {
            const e0 = errs.length; const r0 = w.seen.length;
            if (facts.dashboard.found) facts.view = await L.pressView(page, row);
            else {
                await page.goto(app.url(`/index.php/${app.contextPath}/en/dashboard/editorial?workflowSubmissionId=${newId}`));
                await L.sleep(4000);
                facts.view = {byAddress: true, url: L.rel(page.url())};
            }
            await L.sleep(2000);
            facts.workflow = await dialogState(page);
            facts.workflowErrors = errs.slice(e0);
            facts.workflowResponses = w.seen.slice(r0);
            await L.snap(page, 'rec-workflow');
            for (const name of ['Unpublish', 'Delete']) {
                const b = page.getByRole('dialog').getByRole('button', {name, exact: true}).first();
                if (!(await b.isVisible().catch(() => false))) { facts[`offers${name}`] = false; continue; }
                facts[`offers${name}`] = true;
                const r1 = w.seen.length; const e1 = errs.length;
                await b.click();
                await L.sleep(1500);
                facts[`${name}Question`] = await dialogState(page);
                const confirm = page.getByRole('dialog').last().getByRole('button', {name: new RegExp(`^(${name}|OK|Yes|Confirm)$`)}).first();
                if (await confirm.isVisible().catch(() => false)) { await confirm.click(); await L.sleep(2500); }
                facts[`${name}Responses`] = w.seen.slice(r1);
                facts[`${name}Errors`] = errs.slice(e1);
                facts[`${name}After`] = await dialogState(page);
                facts[`${name}Db`] = L.dbRead(app, newId);
            }
        }
        // c
        facts.homeAfter = await L.readPublic(page, app, 'en', '.obj_article_summary .title');
        facts.issueAfter = await L.readPublic(page, app, 'en/issue/view/1', '.obj_article_summary .title');
    } catch (e) {
        facts.error = L.flat(e.stack, 900);
        await L.snap(page, 'rec-error').catch(() => {});
    } finally {
        w.stop();
        facts.scriptErrors = errs;
        record('recover', facts);
        console.log('[recover]', JSON.stringify(facts, null, 1).slice(0, 6000));
        await close();
    }
});
