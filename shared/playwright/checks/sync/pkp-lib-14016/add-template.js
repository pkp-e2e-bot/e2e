// PR review of pkp/pkp-lib#14016 (for pkp/pkp-lib#13237): a form field without a value is sent as
// null, a multilingual field's empty languages included. On PKP's default test dataset as loaded, rvaca
// opens Settings › Workflow › "Emails" › "Manage Emails", opens "Submission Declined" and presses
// "Add Template": does the new template's "Body" editor appear, and does the page throw? The kit's run
// record (run-*.json, "crashes") keeps every page error. Walked at the PR head and at its base.
//   PROBE_FEATURE=pr13237 PROBE_AGENT=r1 PROBE_RUN=head node bin/probe.js all shared/playwright/checks/sync/pkp-lib-14016/add-template.js
const {forEachApp, launch, signIn, screen, record, idle} = require('../../../probe');
const H = require('../../issues/emails-confirmation-off-shows-unselected/lib.js');

const T = 30_000;

forEachApp(async (app) => {
    const facts = {app: app.name, line: app.line || 'main'};
    const {page, close} = await launch(app);
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e.message || e).slice(0, 300)));
    try {
        await signIn(page, 'rvaca');
        const tab = H.emailsPage(page, app);
        await tab.goto();
        const manage = await tab.openManageEmails();
        const declined = await manage.openEmail('Submission Declined');
        await manage.pastSideModalCloseWindow();
        await manage.addTemplateButton(declined.window).click();
        const form = manage.templateWindow();
        await form.locator('input[name^="name"]').first().waitFor({timeout: T}).catch(() => {});
        await idle(page);
        await page.waitForTimeout(3000);
        facts.nameBoxes = await form.locator('input[name^="name"]').count();
        facts.subjectBoxes = await form.locator('input[name^="subject"]').count();
        facts.bodyEditors = await page.evaluate(() => {
            const t = /** @type {any} */ (window).tinymce;
            return t ? t.get().map((e) => ({id: e.id, initialized: !!e.initialized})) : null;
        });
        facts.windowText = (await form.innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 500);
        facts.pageErrors = errors;
        facts.observed = {bodyShown: (facts.bodyEditors || []).some((e) => /body/.test(e.id) && e.initialized), errors: errors.length};
        record('add-template', await screen(page));
        record('add-template-facts', facts);
        console.log(JSON.stringify(facts));
    } finally {
        await close();
    }
});
