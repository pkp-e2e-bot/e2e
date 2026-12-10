// PR review of pkp/pkp-lib#14016 (for pkp/pkp-lib#13237): on PKP's default test dataset (the fleet is
// reset after this walk, which changes publicknowledge's signature), rvaca opens Settings › Workflow ›
// "Emails", empties "Signature", presses "Save", reloads and opens the tab again: is the "Signature"
// editor there, and does the page throw? The kit's run record keeps every page error.
//   PROBE_FEATURE=pr13237 PROBE_AGENT=r1 PROBE_RUN=head node bin/probe.js all shared/playwright/checks/sync/pkp-lib-14016/signature-emptied.js
const {forEachApp, launch, signIn, screen, record, idle, sql} = require('../../../probe');
const H = require('../../issues/emails-confirmation-off-shows-unselected/lib.js');

const SELECT_ALL = process.platform === 'darwin' ? 'Meta+A' : 'Control+A';

forEachApp(async (app) => {
    const facts = {app: app.name, line: app.line || 'main'};
    const {page, close} = await launch(app);
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e.message || e).slice(0, 300)));
    try {
        await signIn(page, 'rvaca');
        const tab = H.emailsPage(page, app);
        await tab.goto();
        const body = tab.signatureBody();
        await body.click();
        await page.keyboard.press(SELECT_ALL);
        await page.keyboard.press('Delete');
        await page.waitForTimeout(500);
        await tab.save();
        facts.stored = await H.storedSetting(app, 'emailSignature');
        errors.length = 0;
        await page.reload();
        await tab.tabButton.click();
        await page.locator('input[name="submissionAcknowledgement"]').first().waitFor({timeout: 30_000});
        await idle(page);
        await page.waitForTimeout(3000);
        facts.signatureEditor = await page.evaluate((id) => {
            const t = /** @type {any} */ (window).tinymce;
            const e = t && t.get(id);
            return e ? {initialized: !!e.initialized} : null;
        }, tab.signatureId);
        facts.signatureLabelShown = await tab.panel.getByText('Signature', {exact: true}).count();
        facts.pageErrorsAfterReload = [...errors];
        facts.observed = {signatureEditorShown: !!(facts.signatureEditor && facts.signatureEditor.initialized), errors: errors.length};
        record('signature-reopened', await screen(page));
        record('signature-facts', facts);
        console.log(JSON.stringify(facts));
    } finally {
        await close();
    }
});
