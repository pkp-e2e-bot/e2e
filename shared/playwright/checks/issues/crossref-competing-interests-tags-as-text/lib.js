// Helpers of walk.js (issue report docs/issues/pkp-lib-13912-crossref-competing-interests-tags-as-text.md).
// Requiring this file runs nothing. The Crossref setup, "Assign DOIs" and "Export DOIs" are copied from
// ../crossref-abstract-paragraphs-merged/lib.js, the review round helpers from
// ../cancelled-review-doi-still-deposited/lib.js, so this folder stays self-contained.
const fs = require('fs');
const path = require('path');
const {idle, serverLog} = require('../../../probe');

const T = 30_000;
const REPO = path.resolve(__dirname, '../../../../..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 400) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const rel = (u) => (u == null ? u : String(u).replace(/^https?:\/\/[^/]+/, ''));

/**
 * The Preconditions' "the server reaches crossref.org": the test install's config points `[proxy]`
 * at a dead port, which makes every Crossref export fail its schema check. Empty the two keys in the
 * fleet's own config, as a team install has them. Returns the lines before and after.
 */
function clearDeadProxy(app) {
    const file = app.configFile;
    const before = fs.readFileSync(file, 'utf8');
    const after = before
        .replace(/^http_proxy = .*$/m, 'http_proxy = ""')
        .replace(/^https_proxy = .*$/m, 'https_proxy = ""');
    if (after !== before) fs.writeFileSync(file, after);
    const keys = (s) => s.split('\n').filter((l) => /^https?_proxy =/.test(l));
    return {file: path.relative(REPO, file), before: keys(before), after: keys(after)};
}

/** The workflow frame, with the publication group's label per app ("Preprint" on a server). */
function workflowFrame(page, app) {
    const {WorkflowPage} = require('../../../pages/WorkflowPage.js');
    return new WorkflowPage(page, app.contextPath, {labels: {publicationGroup: app.name === 'ops' ? 'Preprint' : 'Publication'}});
}

/**
 * Steps 2-4: Settings › Website › "Plugins": "Crossref Manager Plugin" ticked; DOIs › "Setup":
 * prefix (and the kinds in `kinds`, by label, when offered); "Save"; "Registration": Crossref and
 * the depositor; "Save". Returns what each screen showed and answered.
 */
async function setupCrossref(page, app, {prefix = '10.1234', kinds = []} = {}) {
    const {DoiSettings} = require('../../../pages/DoisPages.js');
    const settings = new DoiSettings(page, app.contextPath);
    const out = {};
    await settings.gotoPlugins('crossrefplugin');
    out.pluginRow = flat(await settings.pluginRow('crossrefplugin').innerText().catch(() => null), 200);
    out.pluginWasOn = await settings.pluginBox('crossrefplugin').isChecked();
    if (!out.pluginWasOn) await settings.setPluginEnabled('crossrefplugin', true);
    await settings.goto('Setup');
    await settings.prefixBox().fill(prefix);
    out.kindsOffered = await settings.kinds().catch(() => null);
    out.kindsTicked = [];
    for (const k of kinds) {
        const box = settings.kindsGroup().getByRole('checkbox', {name: k});
        if (await box.count()) {
            await box.first().check();
            out.kindsTicked.push(String(k));
        }
    }
    const r = await settings.save(settings.setup);
    out.setupSave = r.status();
    await settings.goto('Registration');
    await settings.chooseAgency('Crossref');
    await settings.field('depositorName').fill('Public Knowledge Project');
    await settings.field('depositorEmail').fill('dbarnes@mailinator.com');
    const r2 = await settings.save(settings.registration);
    out.registrationSave = r2.status();
    return out;
}

/** Step 8: DOIs page, the work ticked, "Assign DOIs" confirmed; returns the answer's status. */
async function assignDois(page, app, id) {
    const {DoisPage} = require('../../../pages/DoisPages.js');
    const dois = new DoisPage(page, app.contextPath);
    await dois.goto();
    await dois.row(id).waitFor({timeout: T});
    const r = await dois.runBulk('Assign DOIs', [id]);
    await sleep(600);
    return {status: r.status()};
}

/**
 * Step 9: DOIs page, the work ticked, "Export DOIs" in "Bulk Actions", the window's "Export DOIs".
 * Returns the window's words, the export answer, every file the browser downloaded (saved as
 * `<label>-<n>.xml` in the run folder, with its text) and the server log's error lines.
 */
async function exportDois(page, app, id, label, outFile) {
    const {DoisPage} = require('../../../pages/DoisPages.js');
    const dois = new DoisPage(page, app.contextPath);
    const log = serverLog(app);
    const from = log.mark();
    await dois.goto();
    await dois.row(id).waitFor({timeout: T});
    await dois.tick([id]);
    const dialog = await dois.chooseBulkAction('Export DOIs');
    const question = flat(await dialog.innerText(), 400);
    const downloads = [];
    const onDl = (d) => downloads.push(d);
    page.on('download', onDl);
    const answered = page.waitForResponse((r) => /\/api\/v1\/dois\/submissions\/export/.test(r.url()) && r.request().method() !== 'GET', {timeout: 120_000});
    await dialog.getByRole('button', {name: 'Export DOIs', exact: true}).click();
    const r = await answered;
    const out = {question, request: `${r.request().method()} ${rel(r.url())}`, status: r.status(), body: flat(await r.text().catch(() => ''), 900)};
    let want = 0;
    try { want = (JSON.parse(await r.text()).temporaryFileIds || []).length; } catch (e) { want = 0; }
    for (let i = 0; i < 30 && downloads.length < want; i++) await sleep(500);
    await sleep(1500);
    page.off('download', onDl);
    out.files = [];
    for (const [i, d] of downloads.entries()) {
        const to = outFile(`${label}-${i + 1}.xml`);
        await d.saveAs(to);
        const xml = fs.readFileSync(to, 'utf8');
        out.files.push({name: d.suggestedFilename(), url: rel(d.url()), saved: path.relative(REPO, to), bytes: xml.length, xml});
    }
    out.windows = await page.getByRole('dialog').allInnerTexts().then((a) => a.map((x) => flat(x, 600))).catch(() => []);
    await dois.errorDialog().getByRole('button', {name: 'OK', exact: true}).click({timeout: 2000}).catch(() => {});
    out.log = log.since(from);
    return out;
}

/** Every `<jats:abstract>` element of a Crossref file, verbatim. */
function abstractsOf(xml) {
    if (!xml) return [];
    return xml.match(/<jats:abstract\b[\s\S]*?<\/jats:abstract>/g) || [];
}

/** Every `<titles>` element of a Crossref file, verbatim. */
function titlesOf(xml) {
    if (!xml) return [];
    return xml.match(/<titles>[\s\S]*?<\/titles>/g) || [];
}

/** A Crossref file with its batch id and timestamp blanked, for a comparison of two exports. */
function comparable(xml) {
    return (xml || '')
        .replace(/<doi_batch_id>[^<]*<\/doi_batch_id>/, '<doi_batch_id/>')
        .replace(/<timestamp>[^<]*<\/timestamp>/, '<timestamp/>');
}


/** Every `<competing_interest_statement>` element of a Crossref file, verbatim. */
function statementsOf(xml) {
    if (!xml) return [];
    return xml.match(/<competing_interest_statement>[\s\S]*?<\/competing_interest_statement>/g) || [];
}

/**
 * Step 2: Settings › Workflow › "Review" › "Reviewer Guidance": "Competing Interests" (the primary
 * language's box) replaced by `text`; "Save". Returns the save's outcome.
 */
async function setCompetingInterestsGuidance(page, app, text) {
    const {ReviewSettingsPage} = require('../../../pages/ReviewSettingsPages.js');
    const s = new ReviewSettingsPage(page, app.contextPath);
    await s.goto('Reviewer Guidance');
    await s.guidance.typeInto('competingInterests', text);
    await s.guidance.save();
    return {saved: true, headings: await s.guidance.headings().catch(() => null)};
}

/** The reviewer row of `name` in the work's review round, the round picked when the stage opens elsewhere. */
async function openRound(page, app, id, name) {
    const {WorkflowPage} = require('../../../pages/WorkflowPage.js');
    const frame = new WorkflowPage(page, app.contextPath, {labels: {publicationGroup: 'Publication'}});
    await frame.gotoEditorial(id);
    await idle(page);
    const R = require(path.join(app.suiteDir, 'pages', 'ReviewStagePages.js'));
    const wf = new R.WorkflowPage(page, app.contextPath);
    const row = wf.reviewerRow(name);
    if (!(await row.isVisible().catch(() => false))) {
        await frame.selectRound(1);
        await idle(page);
    }
    await row.waitFor({state: 'visible', timeout: T});
    return {R, row};
}

/**
 * Step 6: the reviewer row's "Edit": "Review Type" "Open" (unless `open` is false: the type left as
 * it is) and the public-visibility box ticked; "OK". Returns the labels the window showed and the row after.
 */
async function editReviewOpenAndPublic(page, app, id, name, {open = true} = {}) {
    const {R, row} = await openRound(page, app, id, name);
    const before = flat(await row.innerText(), 300);
    const modal = await R.openEditReview(page, row);
    const types = await modal.getByRole('radio').evaluateAll((rs) => rs.map((r) => `${(r.closest('label') || r.parentElement).textContent.replace(/\s+/g, ' ').trim()}${r.checked ? ' [x]' : ''}`)).catch(() => null);
    if (open) await R.reviewTypeRadio(modal, 'Open').check();
    const box = R.publicVisibilityCheckbox(modal);
    const boxLabel = flat(await box.evaluate((el) => (el.closest('label') || el.parentElement || el).textContent).catch(() => null), 200);
    await box.check();
    await R.saveEditReview(page, modal);
    await idle(page);
    const {row: after} = await openRound(page, app, id, name);
    return {before, types, boxLabel, after: flat(await after.innerText(), 300)};
}

/**
 * Steps 7-9, signed in as the reviewer: the review wizard of `id`; step 1 "I may have competing
 * interests" and the statement typed at a person's pace with the word between the two Ctrl+I in
 * italics; "Accept Review, Continue to Step #2"; "Continue to Step #3"; a comment, the
 * recommendation; "Submit Review" › "OK". Returns what step 1 offered and the statement's HTML.
 */
async function reviewWithStatement(page, app, id, parts, {comment, recommendation}) {
    const {ReviewWizardPage} = require('../../../pages/ReviewerPages.js');
    const w = new ReviewWizardPage(page, app.contextPath);
    await w.goto(id);
    await w.expectStep(1);
    const out = {};
    out.radios = await page.locator('input[name="competingInterestOption"]').evaluateAll((rs) => rs.map((r) => `${(document.querySelector(`label[for="${r.id}"]`) || r.parentElement).textContent.replace(/\s+/g, ' ').trim()}${r.checked ? ' [x]' : ''}`));
    await w.hasCompetingInterestsRadio.check();
    await w.competingInterestsFrame.waitFor({state: 'visible', timeout: T});
    await page.waitForFunction(() => {
        const ed = (window.tinymce || window.tinyMCE)?.get().find((e) => e.id.startsWith('reviewerCompetingInterests'));
        return !!ed && ed.initialized;
    }, undefined, {timeout: T});
    await sleep(1500); // the box re-initializes once after the radio reveals it (ReviewerPages typeInto)
    await w.competingInterestsBody.click();
    const [a, italic, b] = parts;
    await page.keyboard.type(a, {delay: 60});
    await page.keyboard.press('Control+I');
    await page.keyboard.type(italic, {delay: 60});
    await page.keyboard.press('Control+I');
    await page.keyboard.type(b, {delay: 60});
    await sleep(800);
    out.statement = await page.evaluate(() => {
        const mce = window.tinymce || window.tinyMCE;
        const ed = mce.get().find((e) => e.id.startsWith('reviewerCompetingInterests'));
        for (const e of mce.get()) if (e.initialized) { e.fire('change'); e.save(); }
        return ed ? ed.getContent() : null;
    });
    await w.accept();
    await w.continueToStep3();
    await w.typeComments(comment);
    await w.chooseRecommendation(recommendation);
    await w.submitReview();
    await w.expectCompleted();
    return out;
}

/**
 * Step 10: the reviewer row's "Read Review", then "Mark as Complete" and its confirmation. Returns
 * the window's words and what shows after (the next window, the row).
 */
async function markComplete(page, app, id, name) {
    const {R, row} = await openRound(page, app, id, name);
    const before = flat(await row.innerText(), 300);
    const modal = await R.openReviewDetails(page, row);
    await R.awaitReviewDetailsSettled(modal);
    const details = flat(await modal.innerText(), 1200);
    await R.markReviewComplete(page, modal);
    await sleep(1500);
    const windows = await page.getByRole('dialog').allInnerTexts().then((a) => a.map((x) => flat(x, 500))).catch(() => []);
    await page.keyboard.press('Escape').catch(() => {});
    await sleep(800);
    const {row: after} = await openRound(page, app, id, name);
    return {before, details, windows, after: flat(await after.innerText(), 300)};
}

module.exports = {T, REPO, sleep, flat, rel, clearDeadProxy, workflowFrame, setupCrossref, assignDois, exportDois, abstractsOf, titlesOf, comparable,
    statementsOf, setCompetingInterestsGuidance, openRound, editReviewOpenAndPublic, reviewWithStatement, markComplete};
