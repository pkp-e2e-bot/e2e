// Helpers of walk.js (issue report docs/issues/pkp-lib-13858-refused-form-logs-error-stack-trace.md).
// Requiring this file runs nothing. Every helper drives the screens a person uses.
// beginSubmission, typeRich, currentStep and pressContinue are copied from
// checks/issues/wizard-refused-save-hangs-saving/lib.js; enableSuggestions and the suggestion window's
// save from checks/issues/reviewer-suggestion-same-address-other-case/lib.js.
const {idle} = require('../../../probe');

const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 400) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const endAnchored = (name) => new RegExp(`${esc(name)}\\s*$`);
const L = (app) => (app.line && /3_[34]/.test(app.line) ? '' : '/en');

/** Per app: the default dataset's submission at Production that `dbarnes` opens, and one participant there. */
const DISCUSSION = {ojs: {id: 5, other: 'dbuskins'}, omp: {id: 4, other: 'gcox'}, ops: {id: 1, other: 'dbuskins'}};
const AUTHOR = {ojs: 'ccorino', omp: 'aclark'};
const SECTION = {ojs: 'Articles', omp: null};
const TASKS = /\/tasks(\/\d+)?$/;
const SUGGESTION_SAVE = /\/submissions\/\d+\/reviewers\/suggestions(\/\d+)?(\?|$)/;

/**
 * As the signed-in editor: the submission's Production "Tasks & Discussions", "Add", name, only
 * `other` ticked, a message, "Save". Records rather than throws: {status, body, closed, errors, ticked}.
 */
async function addDiscussionWithOne(page, app, name) {
    const {TasksDiscussionsPanel} = require('../../../pages/TasksDiscussionsPages.js');
    const {id, other} = DISCUSSION[app.name];
    const panel = new TasksDiscussionsPanel(page, app.contextPath, {title: 'Production Tasks & Discussions'});
    await panel.gotoEditorial(id, 'workflow_5');
    await idle(page);
    const win = await panel.openAdd();
    await win.nameField().fill(name);
    const boxes = win.participantBoxes();
    for (let i = 0; i < (await boxes.count()); i++) await boxes.nth(i).setChecked(false);
    await win.tick(other, true);
    const ticked = (await win.participants()).filter((p) => p.checked).map((p) => p.label);
    await win.typeMessage('lt8d');
    const answered = page.waitForResponse((r) => TASKS.test(new URL(r.url()).pathname) && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
    await win.saveButton().click({timeout: T});
    const r = await answered;
    await idle(page);
    await sleep(800);
    const out = {ticked, status: r ? r.status() : null, body: r ? flat(await r.text().catch(() => null), 600) : null};
    out.closed = (await win.root.count()) === 0;
    if (!out.closed) {
        out.errors = (await win.root.locator('[id$="-error"]').allInnerTexts()).map((t) => flat(t, 200)).filter(Boolean);
        out.summary = flat(await win.errorSummary().innerText({timeout: 2000}).catch(() => null), 300);
    }
    return out;
}

/** As a manager: Settings › Workflow › "Review" › "Setup", tick the suggestions box, "Save". */
async function enableSuggestions(page, app) {
    await page.goto(app.url(`/index.php/${app.contextPath}${L(app)}/management/settings/workflow`));
    await idle(page);
    await page.locator('#review-button').click();
    const box = page.getByRole('checkbox', {name: 'Allow authors to suggest potential reviewers at submission process'});
    await box.waitFor({state: 'visible', timeout: T});
    if (await box.isChecked()) return null;
    await box.check();
    const form = page.locator('form').filter({has: box});
    const saved = page.waitForResponse((r) => r.request().method() !== 'GET' && /\/api\/v1\/contexts\/\d+/.test(r.url()), {timeout: T});
    await form.getByRole('button', {name: 'Save', exact: true}).click();
    const r = await saved;
    await form.locator('.pkpFormPage__status', {hasText: 'Saved'}).waitFor({timeout: T}).catch(() => {});
    return r.status();
}

/** Type into a rich-text box of the wizard by its control id (replacing what it holds). */
async function typeRich(page, id, text) {
    const {waitForEditorReady} = require('../../../support/richtext.js');
    await page.locator(`#${id}_ifr`).waitFor({state: 'visible', timeout: T});
    await waitForEditorReady(page, id);
    await page.frameLocator(`#${id}_ifr`).locator('body').click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.press('Delete');
    await page.keyboard.type(text);
}

/** "Make a Submission": title, the section / language when offered, the boxes, "Begin Submission". Returns the id. */
async function beginSubmission(page, app, {title, section}) {
    await page.goto(app.url(`/index.php/${app.contextPath}${L(app)}/submission`));
    await page.getByRole('heading', {name: /Make a Submission/}).first().waitFor({timeout: T});
    await typeRich(page, 'startSubmission-title-control', title);
    if (section) {
        const r = page.getByRole('radio', {name: section, exact: true});
        if (await r.count()) await r.check();
    }
    const en = page.getByRole('radio', {name: 'English', exact: true});
    if (await en.count()) await en.check();
    for (const name of [/meets all of these requirements/, /agree to have my data collected/]) {
        const b = page.getByRole('checkbox', {name});
        if (await b.count()) await b.check();
    }
    await page.getByRole('button', {name: 'Begin Submission'}).click();
    await page.waitForURL(/[?&]id=\d+/, {waitUntil: 'commit', timeout: 45_000});
    await page.locator('.pkpSteps__step__label--current').waitFor({timeout: T});
    await idle(page);
    return Number(new URL(page.url()).searchParams.get('id'));
}

const current = (page) => page.locator('.pkpSteps__step__label--current');
async function currentStep(page) {
    return flat(await current(page).innerText().catch(() => ''), 80);
}

/** Press the footer's "Continue" and wait until the next rail step is current. */
async function pressContinue(page) {
    const labels = (await page.locator('.pkpSteps__step__label').allInnerTexts()).map((x) => flat(x));
    const c = await currentStep(page);
    const k = labels.findIndex((l) => l === c);
    const next = k >= 0 && labels[k + 1] ? labels[k + 1].replace(/^\d+\s*/, '') : null;
    await page.locator('.submissionWizard__footer').getByRole('button', {name: 'Continue', exact: true}).click({timeout: 10_000});
    if (next) await current(page).filter({hasText: endAnchored(next)}).waitFor({timeout: 10_000}).catch(() => {});
    return next;
}

/** "Continue" until `target` is the current step. Returns the steps passed. */
async function toStep(page, target) {
    const passed = [];
    for (let i = 0; i < 10; i++) {
        const step = (await currentStep(page)).replace(/^\d+\s*/, '');
        if (step === target) return passed;
        passed.push(step);
        await pressContinue(page);
        await idle(page);
        await sleep(500);
    }
    throw new Error(`step "${target}" not reached; passed ${passed.join(' > ')}`);
}

/** "Add Reviewer Suggestion", fill, "Save". Records rather than throws: {status, body, closed, errors}. */
async function addSuggestion(page, fields) {
    const {ReviewerSuggestionStep} = require('../../../pages/ReviewerSuggestionPages.js');
    const w = await new ReviewerSuggestionStep(page).openAdd();
    await w.fill(fields);
    const resp = page.waitForResponse((r) => r.request().method() !== 'GET' && SUGGESTION_SAVE.test(r.url()), {timeout: T}).catch(() => null);
    await w.saveButton().click();
    const r = await resp;
    await idle(page);
    await sleep(1200);
    const out = {status: r ? r.status() : null, body: r ? flat(await r.text().catch(() => null), 600) : null};
    out.closed = (await w.dialog().count()) === 0;
    if (!out.closed) out.errors = (await w.fieldErrors().allInnerTexts()).map((t) => flat(t, 200));
    return out;
}

/** The server log's lines since `from`, all of them, with a count of the stack-trace frames. */
function logSince(log, from) {
    const lines = log.since(from);
    return {
        lines: lines.length,
        entries: lines.filter((l) => /\.ERROR: |ValidationException/.test(l) && !/^#\d+ /.test(l)).map((l) => flat(l, 400)),
        frames: lines.filter((l) => /^#\d+ /.test(l) || /\] #\d+ /.test(l)).length,
        first: lines.slice(0, 4).map((l) => flat(l, 400)),
        last: lines.slice(-2).map((l) => flat(l, 300)),
    };
}

module.exports = {DISCUSSION, AUTHOR, SECTION, flat, sleep, addDiscussionWithOne, enableSuggestions, beginSubmission, toStep, addSuggestion, logSince};
