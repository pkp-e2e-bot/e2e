// Helpers of walk.js here (pkp/pkp-lib#13894, docs/issues/pkp-lib-13894-reviewer-stuck-after-editor-completes.md).
// Requiring this file runs nothing. The screen helpers drive what a person uses: the workflow's
// "Reviewers" panel and its "Review Details" window (3.5: upload, recommendation, "Confirm";
// main: "Modify Review" and "Save Changes"), the legacy upload wizard, the reviewer's
// "My Assignments as Reviewer" list and the review page's step tabs. saveInstall() copies a
// walked install (database, files, public files, the dataset's config) into a folder laid out like
// a pkp/datasets dump, so a `main` dataset fleet can load it and run the upgrade on it
// (harness.md "Dataset fleets", PKP_E2E_DATASET_BRANCH).
// Copied, not required, from ../review-details-guidance-promises-upload/lib.js (rowMenu,
// awaitTopDialog, openModify), ../review-form-save-for-later-required-fields/lib.js (openWorkflow)
// and ../refused-history-second-alert-undefined/lib.js (the upload wizard).
const fs = require('fs');
const os = require('os');
const path = require('path');
const {execFileSync} = require('child_process');
const {idle} = require('../../../probe');

const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 4000) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));

/** Per app, on PKP's default test dataset (docs/process/dataset.md): a submission in review with two unanswered requests. */
const CASES = {
    ojs: {id: 12, title: 'Sodium butyrate improves growth performance', reviewer: {name: 'Paul Hudson', username: 'phudson'},
        neighbour: {name: 'Julie Janssen', username: 'jjanssen'}, recommendation: 'Accept Submission'},
    omp: {id: 17, title: 'Open Development: Networked Innovations', reviewer: {name: 'Paul Hudson', username: 'phudson'},
        neighbour: {name: 'Julie Janssen', username: 'jjanssen'}, recommendation: null},
};

const FILE = 'lt1207g-review.pdf';

/** A small PDF named lt1207g-review.pdf in a temp folder: {path, name}. */
function theFile() {
    const src = path.join(__dirname, '..', '..', '..', '..', '..', 'apps', 'ojs', 'playwright', 'fixtures', 'files', 'article.pdf');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lt1207g-'));
    const p = path.join(dir, FILE);
    fs.copyFileSync(src, p);
    return {path: p, name: FILE};
}

/** The editor's workflow of the submission (the dashboard's workflow window). */
async function openWorkflow(page, app, id) {
    await page.goto('about:blank');
    await page.goto(app.url(`/index.php/${app.contextPath}/en/dashboard/editorial?workflowSubmissionId=${id}`));
    const modal = page.locator('[data-cy="active-modal"]').first();
    await modal.locator('[data-cy="reviewer-manager"]').waitFor({timeout: T});
    await idle(page);
    return modal;
}

/** The reviewer's row in the "Reviewers" panel. */
function reviewerRow(page, name) {
    return page.locator('[data-cy="reviewer-manager"]').getByRole('row').filter({hasText: name}).first();
}

/** The top dialog, once its text names `needle`, is long enough and is no longer loading. */
async function awaitTopDialog(page, needle, minLength = 150) {
    await page.waitForFunction(([n, min]) => {
        const d = [...document.querySelectorAll('[role="dialog"]')].filter((e) => e.offsetWidth || e.offsetHeight);
        const last = d[d.length - 1];
        return !!last && last.innerText.includes(n) && last.innerText.length > min && !/Loading/.test(last.innerText);
    }, [needle, minLength], {timeout: T}).catch(() => {});
    await idle(page);
    await sleep(1000); // the review content arrives after the window's frame
    return page.getByRole('dialog').last();
}

/** The row's "More Actions" entries; with `choose`, that entry is pressed and the window it opens returned. */
async function rowMenu(page, name, choose = null) {
    const row = reviewerRow(page, name);
    await row.waitFor({timeout: T});
    await row.getByRole('button', {name: 'More Actions'}).click();
    const menu = page.getByRole('menu');
    await menu.getByRole('menuitem').first().waitFor({timeout: T});
    const items = (await menu.getByRole('menuitem').allInnerTexts()).map((t) => flat(t, 80));
    if (!choose || !items.includes(choose)) {
        await row.getByRole('button', {name: 'More Actions'}).click(); // closes it (never Escape)
        return {items, dialog: null};
    }
    await menu.getByRole('menuitem', {name: choose, exact: true}).click();
    return {items, dialog: await awaitTopDialog(page, name)};
}

/** The visible names of a window's buttons and links. */
async function controls(dialog) {
    const names = async (role) => (await dialog.getByRole(role).evaluateAll((els) =>
        els.filter((e) => e.offsetWidth || e.offsetHeight).map((e) => (e.getAttribute('aria-label') || e.innerText || '').replace(/\s+/g, ' ').trim())))
        .filter(Boolean);
    return {buttons: await names('button'), links: await names('link')};
}

/** The open upload wizard (whatever its title). */
const wizard = (page) => page.getByRole('dialog').filter({has: page.locator('.pkp_controller_fileUpload')}).last();

/**
 * In a legacy window: "Upload File", the file chosen in the upload box, "Continue", "Continue",
 * "Complete". Returns the steps passed and whether the wizard closed.
 */
async function uploadThroughWizard(page, dialog, file) {
    await dialog.getByRole('link', {name: 'Upload File', exact: true}).first().click();
    await wizard(page).waitFor({timeout: T});
    await idle(page);
    const answered = page.waitForResponse((r) => /upload-file/.test(r.url()) && r.request().method() === 'POST', {timeout: 60_000});
    await wizard(page).locator('input[type="file"]').first().setInputFiles(file.path);
    const r = await answered;
    await wizard(page).locator('.pkp_controller_fileUpload').getByText(file.name).first().waitFor({state: 'visible', timeout: T}).catch(() => {});
    await idle(page);
    const passed = [];
    for (const next of ['2. Review Details', '3. Confirm']) {
        const dlg = page.getByRole('dialog').filter({has: page.getByRole('tab', {name: next, exact: true})}).last();
        await dlg.getByRole('button', {name: 'Continue', exact: true}).click();
        await dlg.getByRole('tab', {name: next, exact: true}).and(page.locator('[aria-selected="true"]')).waitFor({timeout: T});
        await idle(page);
        passed.push(next);
    }
    const dlg = page.getByRole('dialog').filter({has: page.getByRole('tab', {name: '3. Confirm', exact: true})}).last();
    await dlg.getByRole('button', {name: 'Complete', exact: true}).click();
    await dlg.waitFor({state: 'hidden', timeout: T}).catch(() => {});
    await idle(page);
    await sleep(800); // the closed window's slot (patterns.md pitfall 4)
    return {uploadStatus: r.status(), passed, closed: !(await wizard(page).isVisible().catch(() => false))};
}

/**
 * 3.5's "Review Details" window: the file uploaded, {OJS} the recommendation chosen, "Confirm".
 * Returns what the save answered and the row's text after.
 */
async function confirmInDetails(page, c, dialog, file) {
    const out = {window: await controls(dialog)};
    out.upload = await uploadThroughWizard(page, dialog, file);
    out.filesListed = flat(await dialog.locator('[id^="readReviewAttachmentsGridContainer"], #readReviewAttachmentsGridContainer').first().innerText().catch(() => null), 400);
    const select = dialog.locator('select[name="recommendation"]');
    if (c.recommendation && await select.count()) {
        await select.selectOption({label: c.recommendation});
        out.recommendation = c.recommendation;
    }
    const sent = page.waitForResponse((r) => /review-read|reviewRead/i.test(r.url()) && r.request().method() === 'POST', {timeout: T}).catch(() => null);
    await dialog.getByRole('button', {name: 'Confirm', exact: true}).click();
    const res = await sent;
    if (res) {
        out.status = res.status();
        out.answer = flat(await res.text().catch(() => null), 300);
    }
    await dialog.waitFor({state: 'hidden', timeout: T}).then(() => { out.closed = true; }, () => { out.closed = false; });
    await sleep(800);
    await idle(page);
    out.row = flat(await reviewerRow(page, c.reviewer.name).innerText().catch(() => null), 300);
    return out;
}

/**
 * main's way: "Modify Review" in the "Review Details" window, its dialog's "Modify Review",
 * {OJS} the "Recommendation", "Save Changes". Returns what the save answered and the row after.
 */
async function saveInModify(page, c, details) {
    const out = {window: await controls(details)};
    const button = details.getByRole('button', {name: 'Modify Review', exact: true});
    if (!(await button.count())) return {...out, offered: false};
    await button.click();
    const confirm = page.getByRole('dialog').filter({hasText: 'Modify this review?'}).last();
    await confirm.waitFor({timeout: T});
    await confirm.getByRole('button', {name: 'Modify Review', exact: true}).click();
    const dialog = page.getByRole('dialog', {name: /^Modify Review/}).last();
    await dialog.waitFor({timeout: T});
    await dialog.getByRole('button', {name: 'Save Changes', exact: true}).waitFor({timeout: T});
    await idle(page);
    await sleep(1000);
    const select = dialog.locator('select[name="reviewerRecommendationId"]');
    if (c.recommendation && await select.count()) {
        await select.selectOption({label: c.recommendation});
        out.recommendation = c.recommendation;
        await sleep(300);
    }
    const sent = page.waitForRequest((r) => /reviewAssignments\/\d+\/review/.test(r.url()) && r.method() !== 'GET', {timeout: 15_000}).catch(() => null);
    await dialog.getByRole('button', {name: 'Save Changes', exact: true}).click();
    const req = await sent;
    if (req) {
        const res = await req.response();
        out.status = res ? res.status() : null;
    }
    await dialog.waitFor({state: 'hidden', timeout: T}).then(() => { out.closed = true; }, () => { out.closed = false; });
    await sleep(800);
    await idle(page);
    const left = page.getByRole('dialog').filter({hasText: 'Review Details'}).last();
    if (await left.isVisible().catch(() => false)) {
        const cancel = left.getByRole('button', {name: 'Cancel', exact: true});
        if (await cancel.count()) await cancel.last().click().catch(() => {});
        await sleep(800);
    }
    out.row = flat(await reviewerRow(page, c.reviewer.name).innerText().catch(() => null), 300);
    return out;
}

/** The review page's step tabs: name, selected, disabled. */
async function tabs(page) {
    const list = page.locator('#reviewTabs [role="tab"]');
    await list.first().waitFor({timeout: T});
    return list.evaluateAll((els) => els.map((e) => ({
        name: (e.innerText || '').replace(/\s+/g, ' ').trim(),
        selected: e.getAttribute('aria-selected') === 'true',
        disabled: e.getAttribute('aria-disabled') === 'true',
    })));
}

/** The selected step's panel, once loaded: its text and its visible buttons with their disabled state. */
async function panel(page) {
    const tab = page.locator('#reviewTabs [role="tab"][aria-selected="true"]').first();
    await tab.waitFor({timeout: T});
    await page.waitForFunction(() => {
        const t = document.querySelector('#reviewTabs [role="tab"][aria-selected="true"]');
        if (!t || t.classList.contains('ui-tabs-loading')) return false;
        const p = document.getElementById(t.getAttribute('aria-controls'));
        return !!p && p.getAttribute('aria-busy') !== 'true' && p.innerText.trim().length > 20;
    }, undefined, {timeout: T}).catch(() => {});
    await idle(page);
    await sleep(800);
    const id = await tab.getAttribute('aria-controls');
    const p = page.locator(`[id="${id}"]`);
    const buttons = await p.locator('button, input[type="submit"]').evaluateAll((els) => els.filter((e) => e.offsetWidth || e.offsetHeight)
        .map((e) => ({name: (e.innerText || e.value || e.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim(), disabled: e.disabled})));
    const links = await p.getByRole('link').evaluateAll((els) => els.filter((e) => e.offsetWidth || e.offsetHeight)
        .map((e) => (e.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean));
    return {tab: flat(await tab.innerText(), 60), text: flat(await p.innerText(), 2500), buttons, links};
}

/**
 * The reviewer's "My Assignments as Reviewer" › "All assignments": the submission's row (its text and
 * buttons); with `open`, its first action button is pressed and the review page awaited.
 */
async function openFromList(page, app, c, {open = true} = {}) {
    await page.goto(app.url(`/index.php/${app.contextPath}/en/dashboard/reviewAssignments?currentViewId=reviewer-assignments-all`));
    const table = page.locator('main table');
    await table.waitFor({timeout: T});
    await table.locator('tbody tr').filter({hasText: c.title}).first().waitFor({timeout: T}).catch(() => {});
    await idle(page);
    const row = table.locator('tbody tr').filter({hasText: c.title}).first();
    const out = {row: flat(await row.innerText().catch(() => null), 400)};
    out.buttons = await row.getByRole('button').evaluateAll((els) => els.map((e) => (e.innerText || e.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim()));
    if (open && out.buttons.length) {
        await row.locator('td:last-child button').first().click();
        await page.waitForURL(/\/reviewer\/submission\//, {timeout: T, waitUntil: 'commit'});
        await idle(page);
        out.url = page.url().replace(/^https?:\/\/[^/]+/, '');
    }
    return out;
}

/** The address of the open review page with `?step=<n>` set. */
function withStep(page, n) {
    const u = new URL(page.url());
    u.searchParams.set('step', String(n));
    return u.toString();
}

/**
 * Copy a walked dataset fleet (its database, files and public files, and the dataset's own
 * config.inc.php) into `<dir>/<app>/pgsql/`, laid out like a pkp/datasets dump, so a dataset
 * fleet of a newer line can load it with PKP_E2E_DATASET_BRANCH and upgrade it on reset.
 * `datasetConfig` is the pkp/datasets config the fleet was loaded from.
 */
function saveInstall(app, dir, datasetConfig) {
    const out = path.join(dir, app.name, 'pgsql');
    fs.rmSync(out, {recursive: true, force: true});
    fs.mkdirSync(out, {recursive: true});
    const config = fs.readFileSync(app.configFile, 'utf8');
    const filesDir = (config.match(/^files_dir\s*=\s*"?([^"\n]+?)"?\s*$/m) || [])[1];
    const publicDir = (config.match(/^public_files_dir\s*=\s*"?([^"\n]+?)"?\s*$/m) || [])[1];
    const dump = execFileSync('pg_dump', ['--no-owner', '--no-privileges', '-d', app.db], {encoding: 'utf8', maxBuffer: 512 * 1024 * 1024});
    fs.writeFileSync(path.join(out, 'database.sql'), dump);
    fs.copyFileSync(datasetConfig, path.join(out, 'config.inc.php'));
    fs.cpSync(filesDir, path.join(out, 'files'), {recursive: true});
    fs.cpSync(path.isAbsolute(publicDir) ? publicDir : path.join(app.root, publicDir), path.join(out, 'public'), {recursive: true});
    return {out, bytes: dump.length, filesDir, publicDir};
}

module.exports = {
    T, sleep, flat, CASES, FILE, theFile, openWorkflow, reviewerRow, awaitTopDialog, rowMenu, controls,
    uploadThroughWizard, confirmInDetails, saveInModify, tabs, panel, openFromList, withStep, saveInstall,
};
