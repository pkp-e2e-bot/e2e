// Helpers of walk.js here (issue report docs/issues/pkp-lib-13045-reviewer-two-review-types-discussion-refused.md).
// Requiring this file runs nothing. Every helper drives the screens a person uses, on PKP's default
// test dataset: the editor's workflow (a decision button, "Add Reviewer" with a review type), the
// reviewer's review form, and the "Add" window of "Review Tasks & Discussions" (3.5: the stage's
// "Discussions" list and its "Add discussion" form). openWorkflow, workflowHeading, recordDecision,
// addReviewer and acceptReview are copied from ../reviewer-own-round-listed-under-previous-reviews/lib.js
// (addReviewer given a review type).
const {idle, screen, record, shot} = require('../../../probe');

const T = 30_000;
const PANEL = 'Review Tasks & Discussions';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 900) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));

/** The editor's workflow of the submission, on the stage and round it opens on. */
async function openWorkflow(page, app, id) {
    await page.goto('about:blank');
    await page.goto(app.url(`/index.php/${app.contextPath}/en/dashboard/editorial?workflowSubmissionId=${id}`));
    const modal = page.locator('[data-cy="active-modal"]').first();
    await modal.locator('[data-cy="workflow-action-items"]').waitFor({timeout: T});
    await idle(page);
    return modal;
}

/** The workflow's heading ("Workflow: Review (Round 2)"). */
async function workflowHeading(modal) {
    return flat(await modal.getByRole('heading', {name: /^Workflow:/}).first().innerText().catch(() => null), 120);
}

/** Press a decision button of the workflow and go through its page with "Continue" to "Record Decision". */
async function recordDecision(page, modal, label) {
    const R = require('../../../../../apps/omp/playwright/pages/ReviewStagePages.js'); // the decision page is the same on a journal
    const buttons = (await modal.locator('[data-cy="workflow-action-items"]').getByRole('button').allInnerTexts()).map((t) => flat(t, 60));
    await modal.locator('[data-cy="workflow-action-items"]').getByRole('button', {name: label, exact: true}).click();
    await page.getByRole('heading', {level: 1}).filter({hasText: /Review/}).first().waitFor({timeout: T});
    const heading = flat(await page.getByRole('heading', {level: 1}).first().innerText(), 120);
    await R.walkDecisionWizard(page);
    return {buttons, heading, recorded: true};
}

/**
 * On the open workflow's round: "Add Reviewer", search the list, press the entry's button ("Select …"
 * or "Reassign …"), choose `method` under "Review Type", then "Add Reviewer".
 */
async function addReviewer(page, modal, {search, name, method}) {
    const {waitForLegacyFormSettled} = require('../../../support/legacy.js');
    const out = {name, method};
    await modal.locator('[data-cy="reviewer-manager"]').getByRole('button', {name: 'Add Reviewer', exact: true}).click();
    const win = page.getByRole('dialog').filter({has: page.locator('.listPanel--selectReviewer')});
    const box = win.locator('.listPanel--selectReviewer input.pkpSearch__input');
    await box.waitFor({timeout: T});
    await box.fill(search);
    await box.press('Enter');
    const item = win.locator('.listPanel--selectReviewer .listPanel__item').filter({hasText: name});
    await item.waitFor({timeout: T});
    await page.waitForFunction(() => {
        const textarea = document.querySelector('#reviewerFormFooter textarea[name="personalMessage"]');
        const mce = window.tinyMCE || window.tinymce;
        return !!(textarea && mce && mce.get(textarea.id) && mce.get(textarea.id).initialized);
    }, undefined, {timeout: T});
    await idle(page);
    const pick = item.getByRole('button', {name: new RegExp(`^(Select|Reassign) ${name}`)});
    out.entryButton = flat(await pick.first().innerText().catch(() => null), 60);
    for (let i = 0; i < 6 && !(await win.locator('#regularReviewerForm').isVisible().catch(() => false)); i++) {
        await pick.first().click({timeout: 5000}).catch(() => {});
        await win.locator('#regularReviewerForm').waitFor({timeout: 3000}).catch(() => {});
    }
    await idle(page);
    const letter = win.frameLocator('iframe[id^="personalMessage"]').last().locator('body');
    for (let i = 0; i < 60 && !((await letter.innerText().catch(() => '')).trim()); i++) await sleep(500); // the request letter arrives by AJAX
    if (method) {
        const radio = win.getByRole('radio', {name: method, exact: true});
        await radio.check();
        out.methodChecked = await radio.isChecked();
    }
    await waitForLegacyFormSettled(page, win).catch(() => {});
    const saved = page.waitForResponse((r) => /update-reviewer|updateReviewer/i.test(r.url()), {timeout: T}).catch(() => null);
    await win.getByRole('button', {name: 'Add Reviewer', exact: true}).click();
    const s = await saved;
    out.status = s ? s.status() : null;
    const row = modal.locator('[data-cy="reviewer-manager"]').getByRole('row').filter({hasText: name});
    await row.first().waitFor({timeout: T}).catch(() => {});
    await idle(page);
    out.row = flat(await row.first().innerText().catch(() => null), 200);
    return out;
}

/** The reviewer's review form of the submission, as the signed-in reviewer opens it. */
async function openReview(page, app, id) {
    await page.goto('about:blank');
    await page.goto(app.url(`/index.php/${app.contextPath}/en/reviewer/submission/${id}`));
    await page.getByRole('heading', {level: 1}).first().waitFor({timeout: T}).catch(() => {});
    await idle(page);
}

/** On the open review page, step 1: "Accept Review, Continue to Step #2" (the consent box ticked when shown), then "Continue to Step #3". */
async function acceptAndGoToStep3(page) {
    const accept = page.getByRole('button', {name: /Accept Review, Continue to Step #2/});
    await accept.waitFor({timeout: T});
    const consent = page.locator('input[type="checkbox"][name="privacyConsent"]');
    if (await consent.count()) await consent.check();
    await accept.click();
    const next = page.getByRole('button', {name: 'Continue to Step #3'});
    await next.waitFor({timeout: T});
    await idle(page);
    await next.click();
    await page.getByRole('button', {name: /Submit Review/}).first().waitFor({timeout: T}).catch(() => {});
    await idle(page);
    return {tab: flat(await page.locator('li.ui-tabs-active, li.ui-state-active').first().innerText().catch(() => null), 80)};
}

/** main: the visible "Review Tasks & Discussions" panel (workflow or review form), its "Add" pressed. */
async function openAdd(page) {
    const TD = require('../../../pages/TasksDiscussionsPages.js');
    const panel = page.locator('[data-cy="discussion-manager"]:visible').filter({has: page.locator('h3', {hasText: PANEL})}).first();
    await panel.waitFor({timeout: T});
    await idle(page);
    await panel.locator('button').filter({hasText: /^\s*Add\s*$/}).first().click();
    const win = new TD.ItemWindow(page);
    await win.expectReady();
    return {win, panel};
}

/**
 * main: in the open "Add" window type `name`, tick `tick` (usernames), type `message`, press "Save".
 * Recorded, never thrown: the participants offered, the answer's status, the "Participants" error,
 * whether the window stayed, and whether the panel then lists `name`.
 */
async function tryDiscussion(page, app, {name, tick, message, label}) {
    const out = {name, tick};
    const {win, panel} = await openAdd(page);
    await win.participantBoxes().first().waitFor({timeout: T});
    await sleep(500);
    out.offered = (await win.participants()).map((p) => p.label);
    await win.nameField().fill(name);
    for (const u of tick) {
        const box = win.participantBox(u);
        if (await box.count()) await box.check();
        else out[`notOffered_${u}`] = true;
    }
    await win.typeMessage(message);
    const answered = page.waitForResponse((r) => /\/tasks(\/\d+)?$/.test(new URL(r.url()).pathname) && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
    await win.saveButton().click();
    const r = await answered;
    out.status = r ? r.status() : null;
    out.body = r ? flat(await r.text().catch(() => null), 600) : null;
    await sleep(1000);
    await idle(page);
    out.windowOpen = await win.root.isVisible().catch(() => false);
    out.participantsError = out.windowOpen ? flat(await win.fieldError('participants').innerText().catch(() => null), 300) : null;
    record(`${label}`, await screen(page));
    await shot(page, label).catch(() => {});
    if (out.windowOpen) {
        await win.cancelButton().click().catch(() => {});
        await win.root.waitFor({state: 'hidden', timeout: T}).catch(() => {});
        await sleep(600);
    }
    out.listed = flat(await panel.locator('tbody').innerText().catch(() => null), 600);
    out.listsName = !!(out.listed && out.listed.includes(name));
    return out;
}

// 3.5: the stage's legacy "Discussions" grid and its "Add discussion" form.
const grid35 = (page) => page.locator('[id^="component-grid-queries-queriesgrid"]:visible').first();

/**
 * 3.5: "Add discussion" in the visible "Discussions" grid, tick the people named `tickNames` (full
 * names), "Subject", "Message", "OK". Recorded, never thrown: the boxes offered, the answer, the
 * form's error, whether the grid then lists `subject`.
 */
async function tryDiscussion35(page, app, {subject, tickNames, message, label}) {
    const out = {subject, tickNames};
    const grid = grid35(page);
    await grid.waitFor({timeout: T});
    await idle(page);
    await grid.getByText(/Add discussion/i).first().click();
    const form = page.locator('form#queryForm').last();
    await form.waitFor({timeout: T});
    await idle(page);
    out.offered = await form.locator('label').filter({has: page.locator('input[type="checkbox"]')})
        .evaluateAll((ls) => ls.map((l) => l.innerText.replace(/\s+/g, ' ').trim()));
    for (const n of tickNames) {
        const box = form.locator('label', {hasText: n}).locator('input[type="checkbox"]').first();
        if (await box.count()) await box.check();
        else out[`notOffered_${n}`] = true;
    }
    await form.locator('input[name="subject"]').fill(subject);
    const id = await form.locator('textarea[name="comment"]').getAttribute('id');
    await page.waitForFunction((i) => !!(window.tinymce && window.tinymce.get(i) && window.tinymce.get(i).initialized), id, {timeout: T});
    await page.frameLocator(`#${id}_ifr`).locator('body').click();
    await page.keyboard.type(message);
    const resp = page.waitForResponse((r) => /update-?query/i.test(r.url()), {timeout: T}).catch(() => null);
    await form.getByRole('button', {name: /^(Save|OK)$/}).last().click();
    const r = await resp;
    out.status = r ? r.status() : null;
    await sleep(1500);
    await idle(page);
    out.formOpen = await form.isVisible().catch(() => false);
    out.formError = out.formOpen ? flat(await form.locator('.error, #formErrors, .pkp_form_error, label.error').allInnerTexts().then((a) => a.join(' | ')).catch(() => null), 400) : null;
    record(`${label}`, await screen(page));
    await shot(page, label).catch(() => {});
    if (out.formOpen) {
        await form.getByRole('button', {name: /Cancel/}).first().click().catch(() => {});
        await sleep(800);
    }
    out.listed = flat(await grid35(page).innerText().catch(() => null), 600);
    out.listsSubject = !!(out.listed && out.listed.includes(subject));
    return out;
}

module.exports = {T, PANEL, sleep, flat, openWorkflow, workflowHeading, recordDecision, addReviewer, openReview, acceptAndGoToStep3, openAdd, tryDiscussion, grid35, tryDiscussion35};
