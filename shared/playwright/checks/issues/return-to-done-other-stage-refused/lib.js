// Helpers of walk.js (issue report docs/issues/pkp-lib-13893-return-to-done-other-stage-refused.md:
// "Return to Done" on a published submission returned to a stage before Production is refused).
// Requiring this file runs nothing. Every helper presses what a person presses, or types an
// address, and records what it meets rather than throwing on a missing control, so the same walk
// runs with a fix in or out. open/readHeader/pressAndConfirm are copied from
// recommending-editor-return-to-workflow-refused/lib.js, publish from
// author-tags-given-name-alone-other-language/lib.js (publishItem).
const {idle, screen, record, shot} = require('../../../probe');

const T = 30_000;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 400) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const v35 = (app) => (app.line || 'main') === 'stable-3_5_0';

/** The Steps' submission per app (dataset ids, in Copyediting), and the control's (in Done, published from Production). */
const STEPS = {
    ojs: {id: 19, title: 'Finocchiaro: Arguments About Arguments', issue: 'Vol. 1 No. 2 (2014)'},
    omp: {id: 7, title: 'Accessible Elements: Teaching Science Online and at a Distance'},
};
const CONTROL = {ojs: {id: 17}, omp: {id: 14}, ops: {id: 12}};

const DIALOG_TEXT = {
    'Return to Workflow': 'Return this submission to the workflow stage it occupied before it was moved to Done.',
    'Return to Done': 'Return this submission to the Done stage.',
};

function workflow(page, app) {
    const {WorkflowPage} = require('../../../pages/WorkflowPage.js');
    return new WorkflowPage(page, app.contextPath);
}

/** Open the submission's workflow by its address (after a blank page, so it is a fresh load). */
async function open(page, app, sid) {
    await page.goto('about:blank');
    await page.goto(app.url(`/index.php/${app.contextPath}/en/dashboard/editorial?workflowSubmissionId=${sid}`));
    await page.locator('[data-cy="sidemodal-header"]').first().waitFor({timeout: T}).catch(() => {});
    await idle(page).catch(() => {});
    await pause(1_500);
    await idle(page).catch(() => {});
}

/** The header as the user sees it: the stage bubble and the buttons, left to right. */
async function readHeader(page, app) {
    const wf = workflow(page, app);
    return {
        bubble: flat(await wf.stageBubble().first().innerText().catch(() => null), 60),
        buttons: await wf.headerButtonLabels().catch(() => []),
    };
}

/**
 * Side menu "Title & Abstract", then the right controls' "Schedule For Publication" / "Publish"
 * / "Post", then each window's button until the publish call answers: on a journal "Assign To
 * Current/Back Issue" and `issue`. 3.5 journals assign the issue first ("Assign to Issue").
 */
async function publish(page, app, issue) {
    const {expect} = require('@playwright/test');
    const wf = workflow(page, app);
    const out = {windows: []};
    try {
        const entry = await wf.revealPublicationEntry('Title & Abstract');
        await entry.click();
    } catch (e) {
        out.menu = flat(e.message, 200);
    }
    await idle(page).catch(() => {});
    await pause(1_000);
    if (v35(app) && app.name === 'ojs') {
        // 3.5: the "Issue" page's "Assign to Issue" window comes first.
        const issueEntry = await wf.revealPublicationEntry('Issue').catch(() => null);
        if (issueEntry) await issueEntry.click();
        await idle(page).catch(() => {});
        await pause(1_000);
        const assignButton = page.getByRole('button', {name: /^(Assign to Issue|Change Issue)$/}).first();
        await assignButton.waitFor({state: 'visible', timeout: T});
        await assignButton.click();
        const dialog = page.getByRole('dialog').filter({has: page.locator('select[name="issueId"]')}).last();
        const select = dialog.locator('select[name="issueId"]');
        await expect(select).toBeVisible({timeout: T});
        const value = await select.locator('option').filter({hasText: issue}).first().getAttribute('value');
        await select.selectOption(value || '');
        const saved = page.waitForResponse((r) => /\/publications\/\d+$/.test(new URL(r.url()).pathname) && r.request().method() !== 'GET', {timeout: T});
        await dialog.getByRole('button', {name: /^(Save|Assign|OK)$/}).last().click();
        out.issueSave = (await saved).status();
        await idle(page).catch(() => {});
        await pause(1000);
    }
    const controls = page.locator('[data-cy="workflow-controls-right"]');
    const published = page.waitForResponse((r) => /\/publish$/.test(new URL(r.url()).pathname) && r.request().method() !== 'GET', {timeout: 90_000});
    let done = false;
    published.then(() => { done = true; }, () => { done = true; });
    const button = controls.getByRole('button', {name: /^(Publish|Post|Schedule For Publication)$/}).first();
    await button.waitFor({state: 'visible', timeout: T});
    out.button = flat(await button.innerText(), 60);
    await button.click();
    for (let i = 0; i < 6 && !done; i++) {
        const dlg = page.getByRole('dialog').last();
        const btn = dlg.getByRole('button', {name: /^(Confirm|Publish|Post|Schedule For Publication)$/}).last();
        const shown = await btn.waitFor({state: 'visible', timeout: 15_000}).then(() => true).catch(() => false);
        if (done) break;
        if (!shown) continue;
        await pause(1200);
        const stage = dlg.locator('select[name="versionStage"]');
        if (await stage.isVisible().catch(() => false)) {
            await stage.selectOption('VoR').catch(() => {});
            const minor = dlg.locator('select[name="versionIsMinor"]');
            if (await minor.isVisible().catch(() => false)) await minor.selectOption('false').catch(() => {});
        }
        const assign = dlg.getByRole('radio', {name: 'Assign To Current/Back Issue', exact: true});
        if (issue && (await assign.isVisible().catch(() => false))) {
            if (!(await assign.isChecked().catch(() => false))) await assign.check();
            const select = dlg.locator('select[name="issueId"]');
            await expect(select).toBeVisible({timeout: T});
            const value = await select.locator('option').filter({hasText: issue}).first().getAttribute('value');
            await select.selectOption(value || '');
            out.issue = issue;
            await pause(400);
        }
        out.windows.push({text: flat(await dlg.innerText().catch(() => null), 400), pressed: flat(await btn.innerText().catch(() => null), 40)});
        await shot(page, `publish-${i}`).catch(() => {});
        await btn.click();
        await pause(1500);
    }
    const r = await published;
    out.publish = r.status();
    await idle(page).catch(() => {});
    await pause(800);
    return out;
}

/**
 * Press a header button ("Return to Workflow" / "Return to Done"), read its dialog, press
 * "Confirm", and read what follows: the request the press sent (method, path, status, the
 * answer's `error` and `errorMessage`), an "Error" window's text (then its "OK"), the header
 * after, and the header after a reload. `label` names the snapshots.
 */
async function pressAndConfirm(page, app, sid, button, label) {
    const wf = workflow(page, app);
    const out = {button, offered: (await wf.headerButton(button).count()) > 0};
    if (!out.offered) {
        out.header = await readHeader(page, app);
        record(`${label}-not-offered`, await screen(page));
        return out;
    }
    await wf.headerButton(button).click();
    const dialog = page.getByRole('dialog', {name: button, exact: true});
    await dialog.waitFor({timeout: T}).catch(() => {});
    out.dialog = {
        text: flat(await dialog.innerText().catch(() => null), 300),
        bodyMatches: (await dialog.filter({hasText: DIALOG_TEXT[button]}).count()) > 0,
        buttons: (await dialog.getByRole('button').allInnerTexts().catch(() => [])).map((t) => flat(t)).filter(Boolean),
    };
    record(`${label}-dialog`, await screen(page));
    const requests = [];
    const listen = async (r) => {
        const u = new URL(r.url());
        if (r.request().method() === 'POST' && new RegExp(`/api/v1/submissions/${sid}/(decisions|returnToDone)$`).test(u.pathname)) {
            let body = null;
            try {
                body = await r.json();
            } catch (e) {
                body = null;
            }
            requests.push({path: u.pathname.replace(/^.*\/api\//, 'api/'), post: r.request().postData(), status: r.status(),
                error: body && (body.error || null), errorMessage: body && (body.errorMessage || null)});
        }
    };
    page.on('response', listen);
    try {
        await dialog.getByRole('button', {name: 'Confirm', exact: true}).click();
        await idle(page).catch(() => {});
        await pause(2_000);
        await idle(page).catch(() => {});
    } finally {
        page.off('response', listen);
    }
    out.requests = requests;
    const error = page.getByRole('dialog', {name: 'Error', exact: true});
    out.errorWindow = (await error.count()) > 0 && (await error.isVisible().catch(() => false));
    out.dialogStillOpen = (await dialog.count()) > 0 && (await dialog.isVisible().catch(() => false));
    record(`${label}-after-confirm`, await screen(page));
    await shot(page, `${label}-after-confirm`).catch(() => {});
    if (out.errorWindow) {
        out.errorText = flat(await error.innerText().catch(() => null), 300);
        out.errorButtons = (await error.getByRole('button').allInnerTexts()).map((t) => flat(t)).filter(Boolean);
        await error.getByRole('button', {name: 'OK', exact: true}).click().catch(() => {});
        await error.waitFor({state: 'detached', timeout: T}).catch(() => {});
        await pause(1_000);
        record(`${label}-after-ok`, await screen(page));
    }
    out.headerAfter = await readHeader(page, app);
    await open(page, app, sid);
    out.headerAfterReload = await readHeader(page, app);
    record(`${label}-after-reload`, await screen(page));
    return out;
}

/** Header "Activity Log": the rows naming the Done stage or the workflow return; then "Close". */
async function activityLog(page, app) {
    const wf = workflow(page, app);
    if (!(await wf.headerButton('Activity Log').count())) return {offered: false};
    const dialog = await wf.openActivityLog();
    const rows = (await dialog.getByRole('row').allInnerTexts()).map((t) => flat(t, 200))
        .filter((t) => /Done stage|returned this submission|published/i.test(t));
    await wf.closeActivityLog().catch(() => {});
    return {rows};
}

/**
 * The way round: the stage's "Send To Production" (the button the Copyediting stage shows),
 * through the decision's pages ("Continue") to "Record Decision". Pages copied in shape from
 * internal-round-revised-files-not-carried/lib.js (pressDecision, throughWizard).
 */
async function sendToProduction(page, app, sid) {
    const out = {};
    const dlg = page.locator('[role="dialog"]:visible').first();
    const btn = dlg.locator('[data-cy="workflow-action-items"]').getByRole('button', {name: 'Send To Production', exact: true}).first();
    await btn.waitFor({state: 'visible', timeout: 15_000}).catch(() => {});
    out.offered = (await btn.count()) > 0;
    if (!out.offered) return out;
    await btn.click();
    await page.waitForURL(/decision\/record/, {timeout: T}).catch(() => {});
    await idle(page).catch(() => {});
    out.pages = [];
    const rec = page.getByRole('button', {name: 'Record Decision', exact: true}).first();
    for (let n = 1; n < 8; n++) {
        await page.locator('.composer__loadingTemplateMask').waitFor({state: 'hidden', timeout: T}).catch(() => {});
        await idle(page).catch(() => {});
        await pause(500);
        out.pages.push(flat(await page.locator('main h1, main h2').first().innerText().catch(() => null), 80));
        if (await rec.isVisible().catch(() => false)) break;
        const cont = page.getByRole('button', {name: 'Continue', exact: true}).first();
        if (!(await cont.isVisible().catch(() => false))) break;
        await cont.click();
    }
    const answered = page.waitForResponse((r) => new RegExp(`/submissions/${sid}/decisions$`).test(new URL(r.url()).pathname) && r.request().method() === 'POST', {timeout: T}).catch(() => null);
    await rec.click().catch(() => {});
    const r = await answered;
    out.decision = r ? r.status() : null;
    await idle(page).catch(() => {});
    await pause(1_000);
    out.after = flat(await page.locator('[role="dialog"]:visible').last().innerText().catch(() => null), 300);
    await open(page, app, sid);
    out.header = await readHeader(page, app);
    return out;
}

module.exports = {T, flat, STEPS, CONTROL, open, readHeader, publish, pressAndConfirm, activityLog, sendToProduction};
