// Helpers of the pkp/pkp-lib#13974 walk (issue report
// docs/issues/pkp-lib-13974-reviewer-upload-html-error.md). Requiring this file runs nothing.
// Every helper drives the screens a person uses: the reviewer's review page with its "Reviewer
// Files" upload window, and the editor's "Production Ready Files" upload window.
const {idle} = require('../../../probe');

const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 900) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));

/** A whole HTML page, so the server's content sniffing stores it as text/html. */
function htmlFile(name) {
    return {
        name,
        mimeType: 'text/html',
        buffer: Buffer.from('<!DOCTYPE html>\n<html>\n<head><title>Notes</title></head>\n<body><p>Notes on the tables</p></body>\n</html>\n'),
    };
}

/** A plain-text file (the control). */
function textFile(name) {
    return {name, mimeType: 'text/plain', buffer: Buffer.from('Notes on the tables\n')};
}

/** The review wizard's page object; required lazily, since base-test reads the app's env (patterns.md "Probe kit"). */
function wizard(page, app) {
    const {ReviewWizardPage} = require('../../../pages/ReviewerPages.js');
    return new ReviewWizardPage(page, app.contextPath);
}

/**
 * Watch the page for what the "Review Details" step brings: every browser dialog (answered OK, its
 * text kept) and every answer of the "Dependent Files" list's request (status and JSON body).
 */
function watch(page) {
    const seen = {dialogs: [], dependent: []};
    page.on('dialog', async (d) => {
        seen.dialogs.push({type: d.type(), message: flat(d.message(), 400)});
        await d.accept().catch(() => {});
    });
    page.on('response', async (r) => {
        if (!/dependent-files-grid|DependentFilesGrid/i.test(r.url())) return;
        const e = {url: r.url().replace(/^https?:\/\/[^/]+/, ''), status: r.status()};
        try {
            const b = JSON.parse(await r.text());
            e.jsonStatus = b.status;
            e.content = flat(b.content, 300);
        } catch (err) { /* not JSON */ }
        seen.dependent.push(e);
    });
    return seen;
}

/**
 * Open the signed-in reviewer's review by its address, "Accept Review, Continue to Step #2" (the
 * privacy box ticked when shown), "Continue to Step #3"; wait for "Reviewer Files".
 */
async function openStep3(page, app, id) {
    const w = wizard(page, app);
    await page.goto(app.url(`/index.php/${app.contextPath}/en/reviewer/submission/${id}`));
    await w.expectOpen();
    const out = {heading: flat(await page.getByRole('heading', {level: 1}).first().innerText(), 160)};
    await w.accept();
    await w.continueToStep3();
    await w.expectReviewerFilesSettled();
    await idle(page);
    out.tab = flat(await page.locator('li.ui-tabs-active').first().innerText().catch(() => null), 60);
    return out;
}

/** The open upload window (the one holding the "1. Upload File" tab). */
function uploadWindow(page) {
    return page.getByRole('dialog').filter({has: page.getByRole('tab', {name: '1. Upload File'})}).last();
}

/** What the "2. Review Details" step shows: its text, its boxes, a "Dependent Files" list. */
async function readDetails(page, win, seen, since) {
    await idle(page);
    await sleep(1500); // the list loads after the step, and an alert answers its refusal
    await idle(page);
    const panel = win.getByRole('tabpanel', {name: '2. Review Details'});
    return {
        selected: await win.getByRole('tab', {name: '2. Review Details'}).getAttribute('aria-selected').catch(() => null),
        text: flat(await panel.innerText().catch(() => null), 900),
        nameBoxes: await panel.getByRole('textbox').count().catch(() => null),
        dependentHeading: await panel.getByText('Dependent Files', {exact: true}).count().catch(() => null),
        dependentGrid: await panel.locator('[id^="component-grid-files-dependent"]').count().catch(() => null),
        dialogs: seen.dialogs.slice(since.dialogs),
        dependentRequests: seen.dependent.slice(since.dependent),
    };
}

/**
 * Under "Reviewer Files", "Upload File"; in "1. Upload File" the file, "Continue"; read "2. Review
 * Details"; then "Continue" and "Complete", each recorded, none throwing. Returns every read and
 * whether "Reviewer Files" lists the file after.
 */
async function reviewerUpload(page, app, seen, file) {
    const w = wizard(page, app);
    const out = {};
    const since = {dialogs: seen.dialogs.length, dependent: seen.dependent.length};
    const win = await w.openReviewerUploadWizard();
    out.step1 = flat(await win.getByRole('tabpanel', {name: '1. Upload File'}).innerText().catch(() => null), 600);
    await win.locator('input[type="file"]').last().setInputFiles(file);
    await win.getByRole('button', {name: /Change File/}).waitFor({timeout: T});
    await win.getByRole('button', {name: 'Continue', exact: true}).click();
    await win.getByRole('tab', {name: '2. Review Details'}).and(page.locator('[aria-selected="true"]')).waitFor({timeout: T}).catch(() => {});
    out.details = await readDetails(page, win, seen, since);
    out.detailsWin = win;
    return out;
}

/** "Continue" then "Complete" in the open upload window; whether "Reviewer Files" lists the file after. */
async function finishUpload(page, app, win, fileName) {
    const w = wizard(page, app);
    const out = {};
    try {
        await win.getByRole('button', {name: 'Continue', exact: true}).click();
        await win.getByRole('tab', {name: '3. Confirm'}).and(page.locator('[aria-selected="true"]')).waitFor({timeout: T});
        out.confirm = flat(await win.getByRole('tabpanel', {name: '3. Confirm'}).innerText().catch(() => null), 300);
        await win.getByRole('button', {name: 'Complete', exact: true}).click();
        await win.waitFor({state: 'hidden', timeout: T});
        out.completed = true;
    } catch (e) {
        out.completed = false;
        out.threw = flat(e.message, 300);
    }
    await idle(page);
    out.listed = await w.reviewerFileRow(fileName).first().isVisible({timeout: 10_000}).catch(() => false);
    out.row = out.listed ? flat(await w.reviewerFileRow(fileName).first().innerText(), 200) : null;
    return out;
}

/** A "Reviewer Files" row's "Edit": the "Edit a file" window's text and what it brought. */
async function reviewerEdit(page, app, seen, fileName) {
    const w = wizard(page, app);
    const since = {dialogs: seen.dialogs.length, dependent: seen.dependent.length};
    const controls = await w.reviewerFileActions(w.reviewerFileRow(fileName).first());
    await controls.getByRole('link', {name: 'Edit', exact: true}).click();
    const win = page.getByRole('dialog', {name: 'Edit a file'});
    await win.waitFor({timeout: T});
    await idle(page);
    await sleep(1500);
    await idle(page);
    const out = {
        text: flat(await win.innerText().catch(() => null), 700),
        dependentHeading: await win.getByText('Dependent Files', {exact: true}).count().catch(() => null),
        dialogs: seen.dialogs.slice(since.dialogs),
        dependentRequests: seen.dependent.slice(since.dependent),
    };
    await win.getByRole('button', {name: 'Close', exact: true}).first().click().catch(() => {});
    await win.waitFor({state: 'hidden', timeout: T}).catch(() => {});
    return out;
}

/**
 * The editor's path the fix must leave alone: the submission's workflow by its address, the side
 * menu's "Production", "Production Ready Files" › "Upload", the first component offered, the HTML
 * file, "Continue"; read "2. Review Details"; then the window's "Cancel".
 */
async function editorProductionUpload(page, app, seen, id, file) {
    const since = {dialogs: seen.dialogs.length, dependent: seen.dependent.length};
    const out = {};
    await page.goto(app.url(`/index.php/${app.contextPath}/en/dashboard/editorial?workflowSubmissionId=${id}`));
    await idle(page);
    await page.getByRole('link', {name: 'Production', exact: true}).first().click();
    await idle(page);
    const table = page.getByRole('table', {name: 'Production Ready Files', exact: true}).first();
    await table.waitFor({timeout: T});
    const panel = page.locator('div, section').filter({has: table}).filter({has: page.getByRole('button', {name: 'Upload', exact: true})}).last();
    await panel.getByRole('button', {name: 'Upload', exact: true}).first().click();
    const win = uploadWindow(page);
    await win.getByRole('tab', {name: '1. Upload File'}).waitFor({timeout: T});
    await idle(page);
    const genre = win.locator('select[id^="genreId"]');
    if (await genre.count()) {
        const opts = await genre.locator('option').evaluateAll((os) => os.filter((o) => o.value).map((o) => o.textContent.trim()));
        out.component = opts[0];
        await genre.selectOption({label: opts[0]});
    }
    await win.locator('input[type="file"]').first().setInputFiles(file);
    await win.getByRole('button', {name: /Change File/}).waitFor({timeout: T});
    await win.getByRole('button', {name: 'Continue', exact: true}).click();
    await win.getByRole('tab', {name: '2. Review Details'}).and(page.locator('[aria-selected="true"]')).waitFor({timeout: T}).catch(() => {});
    out.details = await readDetails(page, win, seen, since);
    out.detailsWin = win;
    return out;
}

module.exports = {T, sleep, flat, htmlFile, textFile, wizard, watch, openStep3, uploadWindow, readDetails,
    reviewerUpload, finishUpload, reviewerEdit, editorProductionUpload};
