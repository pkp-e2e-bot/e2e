// PR review of pkp/pkp-lib#13808 (pkp/ui-library#1088, stable-3_5_0): the journal's publish button
// as an assigned Section Editor on 3.5, where it opens the issue form (not the 3.4/main panel) when
// the version has no issue. walk.js's publish() does not drive that form; this does.
//   1. dbuskins (Section editor, may edit the publication) on submission 5: "Title & Abstract",
//      "Schedule For Publication", the issue form: the first future issue chosen, "Save", then the
//      confirm window's button; the status read after. Then on submission 17 (published), 3.5's
//      "Create New Version" button and its confirm window (walk.js's createVersion() expects main's form).
//   2. dbarnes unticks "Allow this person to make changes to the publication…" on sberardo's
//      assignment on submission 6 (Production); sberardo presses "Schedule For Publication" and
//      "Save" in the issue form; every window's text and every refused request recorded.
// Reset first: PKP_E2E_LINE=stable-3_5_0 npm run fleet-prep -- --feature sync-13808-3_5 --dataset 3 --reset --apps ojs
// Run: PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=form PROBE_FEATURE=sync-13808-3_5 PROBE_AGENT=pr13808 node bin/probe.js ojs shared/playwright/checks/sync/pkp-lib-13808/issue-form-3_5.js
// No assertions: the script records, the reader judges.
const {forEachApp, launch, signIn, screen, record, idle} = require('../../../probe');
const L = require('../../issues/section-editor-not-offered-publish/lib');

forEachApp(async (app) => {
    if (app.name !== 'ojs') return;
    const {page, close} = await launch(app);
    const facts = {};
    const fact = (k, v) => { facts[k] = v; console.log(`[${app.name}] ${k}: ${JSON.stringify(v).slice(0, 1200)}`); };
    let refused = [];
    page.on('response', (r) => {
        if (r.status() >= 400 && /\/api\/v1\/|\$\$\$call\$\$\$/.test(r.url())) {
            refused.push({method: r.request().headers()['x-http-method-override'] || r.request().method(), path: new URL(r.url()).pathname.replace(/^.*\/index\.php/, ''), status: r.status()});
        }
    });
    const drain = () => { const x = refused; refused = []; return x; };
    const windows = async () => (await page.locator('[role="dialog"]:visible, [data-cy="active-modal"]:visible').allInnerTexts().catch(() => [])).map((t) => L.flat(t, 400));
    let n = 0;
    const snap = async (name) => record(`form-${String(++n).padStart(2, '0')}-${name}`, await screen(page));

    /** Press the publish button, fill the issue form when it opens, and press through. */
    async function publishThroughForm(who, sid) {
        await L.openWorkflow(page, app, sid);
        await L.openEntry(page, 'Title & Abstract');
        const out = {who, sid, before: await L.readControls(page)};
        await L.controls(page).getByRole('button', {name: 'Schedule For Publication', exact: true}).click();
        const form = page.locator('[role="dialog"]:visible, [data-cy="active-modal"]:visible').filter({has: page.getByRole('button', {name: 'Save', exact: true})}).last();
        await form.waitFor({timeout: L.T}).catch(() => { out.noForm = true; });
        await idle(page).catch(() => {});
        await L.pause(1000);
        if (!out.noForm) {
            const select = form.locator('select').first();
            const values = await select.locator('option').evaluateAll((os) => os.map((o) => o.value).filter((v) => v && !v.startsWith('-')));
            await select.selectOption(values[0]);
            out.issueChosen = L.flat(await select.locator('option:checked').innerText(), 80);
            await snap(`${who}-${sid}-form`);
            const save = page.waitForResponse((r) => /\/publications\/\d+$/.test(new URL(r.url()).pathname) && ['PUT', 'POST'].includes(r.request().method()), {timeout: L.T}).catch(() => null);
            await form.getByRole('button', {name: 'Save', exact: true}).click();
            const r = await save;
            out.saveStatus = r ? r.status() : null;
            await idle(page).catch(() => {});
            await L.pause(1500);
        }
        out.windowsAfterSave = await windows();
        await snap(`${who}-${sid}-after-save`);
        const confirm = page.getByRole('dialog').filter({hasText: /Are you sure you want to/}).last();
        if (await confirm.isVisible().catch(() => false)) {
            const w = page.waitForResponse((r) => /\/publications\/\d+\/publish/.test(r.url()) && r.request().method() !== 'GET', {timeout: L.T}).catch(() => null);
            await confirm.getByRole('button', {name: /^(Publish|Schedule For Publication)$/}).last().click();
            const r = await w;
            out.publishStatus = r ? r.status() : null;
            await idle(page).catch(() => {});
            await L.pause(1500);
        }
        out.refused = drain();
        out.after = await L.readControls(page);
        await snap(`${who}-${sid}-after`);
        return out;
    }

    try {
        await signIn(page, 'dbuskins', {contextPath: app.contextPath});
        fact('sectionEditor', await publishThroughForm('dbuskins', 5));
        await L.openWorkflow(page, app, 17);
        await L.openEntry(page, 'Title & Abstract');
        const v = {before: await L.readControls(page)};
        await L.controls(page).getByRole('button', {name: 'Create New Version', exact: true}).click();
        const dlg = page.getByRole('dialog').filter({hasText: /new version/i}).last();
        await dlg.waitFor({timeout: L.T}).catch(() => { v.noWindow = true; });
        v.window = L.flat(await dlg.innerText().catch(() => null), 300);
        const w = page.waitForResponse((r) => /\/publications\/\d+\/version/.test(r.url()) && r.request().method() === 'POST', {timeout: L.T}).catch(() => null);
        await dlg.getByRole('button', {name: /^(Yes|OK|Create New Version|Create)$/}).last().click().catch((e) => { v.pressErr = L.flat(e.message, 200); });
        const r = await w;
        v.versionStatus = r ? r.status() : null;
        await idle(page).catch(() => {});
        await L.pause(1500);
        v.refused = drain();
        v.after = await L.readControls(page);
        await snap('dbuskins-17-after-create-version');
        fact('createVersion', v);

        await signIn(page, 'dbarnes', {contextPath: app.contextPath});
        await L.openWorkflow(page, app, 6);
        await L.openStage(page, 'Production');
        fact('noEditSet', await L.setAssignmentBox(page, 'Stephanie Berardo', 'canChangeMetadata', false).catch((e) => ({err: L.flat(e.message, 300)})));
        drain();
        await signIn(page, 'sberardo', {contextPath: app.contextPath});
        fact('noEdit', await publishThroughForm('sberardo', 6));
    } finally {
        record('form-facts', facts);
        await close();
    }
});
