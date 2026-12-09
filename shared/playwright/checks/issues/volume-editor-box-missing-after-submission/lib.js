// Helpers of walk.js here (issue report docs/issues/pkp-lib-13316-volume-editor-box-missing-after-submission.md).
// Self-contained: requires only the probe kit and the suite's page objects. Requiring this file runs nothing.
// Every step drives the screens a person uses: the workflow's "Contributors" page and its "Edit"
// window, the book page's preview, and the submission wizard's "Add Contributor" window.
const {idle} = require('../../../probe');

const T = 30_000;
const flat = (s, n = 800) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BOX = 'Identify this contributor as the editor of this volume.';

/** On PKP's default test dataset (OMP): the Edited Volume of the steps and the neighbour Monograph. */
const BOOK = {id: 2, contributor: 'Sarah Carter', page: '/index.php/publicknowledge/catalog/book/2'};
const NEIGHBOUR = {id: 1, page: '/index.php/publicknowledge/catalog/book/1'};

/** Steps 2 and 4 (copied from affiliations-space-before-comma/lib.js): the submission, then "Contributors". */
async function openContributors(page, wf, sid) {
    await wf.gotoEditorial(sid);
    await idle(page);
    await wf.expandLatestVersionNode().catch(() => {}); // 3.5 has no version nodes
    const links = wf.menuLink('Contributors');
    let opened = false;
    for (let i = (await links.count()) - 1; i >= 0; i--) {
        if (await links.nth(i).isVisible().catch(() => false)) {
            await links.nth(i).click();
            opened = true;
            break;
        }
    }
    await idle(page);
    await sleep(500);
    const items = await wf.dialog().locator('li.listPanel__item').allInnerTexts().catch(() => []);
    return {opened, items: items.map((t) => flat(t, 160))};
}

/** What an open contributor form offers: its field labels and legends, and the volume editor box. */
async function readForm(dlg) {
    const labels = await dlg
        .locator('.pkpFormFieldLabel, legend')
        .evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean));
    const box = dlg.getByRole('checkbox', {name: BOX});
    return {
        labels: [...new Set(labels)],
        volumeEditorBox: (await box.count()) > 0,
        volumeEditorChecked: (await box.count()) ? await box.first().isChecked() : null,
    };
}

/**
 * Steps 5-7: "Edit" on the contributor, read the form; when the box is there, tick it and "Save"
 * (and read the save's answer). The box missing is recorded, never thrown.
 */
async function editContributor(page, wf, contributor, {tick, onOpen = null}) {
    const item = contributor
        ? wf.dialog().locator('li.listPanel__item').filter({hasText: contributor}).first()
        : wf.dialog().locator('li.listPanel__item').first();
    await item.waitFor({timeout: T});
    const name = flat(await item.innerText(), 120);
    await item.getByRole('button', {name: /^Edit/}).first().click();
    const dlg = page.getByRole('dialog', {name: 'Edit', exact: true});
    await dlg.locator('form').first().waitFor({timeout: T});
    await idle(page);
    await sleep(500);
    const form = await readForm(dlg);
    if (onOpen) await onOpen();
    const out = {contributor: name, ...form, saved: null};
    if (tick && form.volumeEditorBox) {
        await dlg.getByRole('checkbox', {name: BOX}).first().check();
        const answer = page
            .waitForResponse((r) => /\/contributors\/\d+/.test(r.url()) && ['PUT', 'POST'].includes(r.request().method()), {timeout: T})
            .catch(() => null);
        await dlg.getByRole('button', {name: 'Save', exact: true}).click();
        const r = await answer;
        let body = null;
        if (r) body = await r.json().catch(() => null);
        out.saved = {status: r ? r.status() : null, isVolumeEditor: body ? body.isVolumeEditor : undefined};
        await dlg.waitFor({state: 'hidden', timeout: T}).catch(() => {});
    } else {
        await page.keyboard.press('Escape');
        await dlg.waitFor({state: 'hidden', timeout: 10_000}).catch(() => {});
    }
    await idle(page);
    return out;
}

/**
 * Step 3: the workflow's "Accept Submission", every email page skipped ("Skip this email"), then
 * "Record Decision"; back on the workflow. Returns the decision POST's status and the stage after.
 */
async function acceptSubmission(page, wf, sid) {
    await wf.gotoEditorial(sid);
    await idle(page);
    await wf.dialog().getByRole('button', {name: 'Accept Submission', exact: true}).first().click();
    await page.waitForURL(/\/decision\/record\//, {waitUntil: 'commit', timeout: T});
    await idle(page);
    const record = page.getByRole('button', {name: 'Record Decision', exact: true});
    const steps = [];
    for (let i = 0; i < 6; i++) {
        await page.locator('.composer__loadingTemplateMask').first().waitFor({state: 'detached', timeout: T}).catch(() => {});
        const skip = page.getByRole('button', {name: 'Skip this email', exact: true});
        if (await skip.isVisible().catch(() => false)) {
            await skip.click();
            steps.push('skip');
            await sleep(500);
        }
        const cont = page.getByRole('button', {name: 'Continue', exact: true});
        if (await cont.isVisible().catch(() => false)) {
            await cont.click();
            steps.push('continue');
            await sleep(500);
            continue;
        }
        if (await record.isVisible().catch(() => false)) break;
    }
    const posted = page.waitForResponse((r) => r.url().includes('/decisions') && r.request().method() === 'POST', {timeout: 60_000}).catch(() => null);
    await record.click();
    steps.push('record');
    const r = await posted;
    const done = page.getByRole('dialog').first();
    await done.waitFor({timeout: T}).catch(() => {});
    const dialogTitle = flat(await done.innerText().catch(() => null), 200);
    await wf.gotoEditorial(sid);
    await idle(page);
    return {steps, status: r ? r.status() : null, dialog: dialogTitle, stage: flat(await wf.stageBubble().innerText().catch(() => null), 80)};
}

/**
 * Worktype mode: in the workflow's header, the work-type menu ("Monograph") › "Edited Volume";
 * returns the menu's label before and after.
 */
async function switchToEditedVolume(page, wf, sid) {
    await wf.gotoEditorial(sid);
    await idle(page);
    const menu = wf.header().getByRole('button', {name: /^(Monograph|Edited Volume)$/}).first();
    await menu.waitFor({timeout: T});
    const before = flat(await menu.innerText(), 40);
    await menu.click();
    const answer = page.waitForResponse((r) => new RegExp(`/submissions/${sid}$`).test(r.url().split('?')[0]) && r.request().method() === 'PUT', {timeout: T}).catch(() => null);
    await page.getByRole('menuitem', {name: 'Edited Volume', exact: true}).first().click();
    const r = await answer;
    await idle(page);
    await sleep(1000);
    return {before, status: r ? r.status() : null, after: flat(await menu.innerText().catch(() => null), 40)};
}

/** Step 8: the book page (the preview for an editor): the contributor block as shown. */
async function readBookPage(page, app, address) {
    const r = await page.goto(app.url(address));
    await idle(page).catch(() => {});
    return {
        status: r ? r.status() : null,
        previewNotice: flat(await page.locator('.cmp_notification, .pkp_preview_notice, [class*="preview"]').first().innerText().catch(() => null), 200),
        authors: flat(await page.locator('.item.authors').first().innerText().catch(() => null), 600),
        labels: (await page.locator('.item.authors .sub_item .label').allInnerTexts().catch(() => [])).map((t) => flat(t, 120)),
    };
}

module.exports = {T, flat, sleep, BOX, BOOK, NEIGHBOUR, acceptSubmission, switchToEditedVolume, openContributors, readForm, editContributor, readBookPage};
