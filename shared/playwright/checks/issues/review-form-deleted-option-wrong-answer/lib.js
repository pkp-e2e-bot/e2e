// Helpers of walk.js here (pkp/pkp-lib#13606). Requiring this file runs nothing. Every helper drives
// the screens a person uses: Settings › Workflow › "Review" › "Review Forms" (a form with its items,
// a response option deleted from an item, the form made active), the workflow's "Reviewers" panel (a
// row's "Edit" › "Review Form", "Read Review"), the reviewer's own review, and Review Details ›
// "Download Review Form".
// Copied from ../review-form-choice-no-options-xml-error-window/lib.js (U27 A58; its own copies from the
// A57, A55 and U29 A5 walks), never required from there. New here: CASES with one request per app,
// createReviewForm and activateReviewForm apart (the deletions come between), deleteOption (an item's
// "Edit", the option row's delete control, "Save"), answerAll (step 6: every choice question of the
// form), answersShown (what Review Details shows under each question), the PDF's first page kept as a picture
// beside the download (which options a PDF marks is drawn, not text), and the file prefix `lv9d-`.
const fs = require('fs');
const path = require('path');
const {idle, outFile, launch} = require('../../../probe');

const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));

const ACTIVATE_FORM = /activate this review form/i;

/**
 * Per app, on PKP's default test dataset (docs/process/dataset.md): a submission in review with an
 * unanswered request (given the form) and a completed free-form review (the control).
 */
const CASES = {
    ojs: {id: 7, reviewer: {name: 'Aisla McCrae', username: 'amccrae'}, control: {name: 'Paul Hudson'}},
    omp: {id: 16, reviewer: {name: 'Al Zacharia', username: 'alzacharia'}, control: {name: 'Adela Gallego'}},
};

const ENTRIES = {
    editorPdf: /All Review Sections.*PDF/i,
    authorPdf: /Author-Only.*PDF/i,
    editorXml: /All Review Sections.*XML/i,
    authorXml: /Author-Only.*XML/i,
};

/** The journal's review page objects (the Reviewers panel is the same on a press). */
const R = () => require('../../../../../apps/ojs/playwright/pages/ReviewStagePages.js');

function wizard(page, app) {
    const {ReviewWizardPage} = require('../../../pages/ReviewerPages.js');
    return new ReviewWizardPage(page, app.contextPath, {privateBoxLabel: app.name === 'omp' ? 'For editor only' : 'For editor'});
}

/** The Review Forms list's page object. */
function reviewForms(page, app) {
    const {ReviewSettingsPage} = require('../../../pages/ReviewSettingsPages.js');
    const settings = new ReviewSettingsPage(page, app.contextPath);
    return {settings, forms: settings.forms};
}

/**
 * Settings › Workflow › "Review" › "Review Forms": "Create Review Form" with the title, then the
 * row's "Edit" › "Form Items" › "Create New Item" per item (`{question, type, options}`). The form's
 * window stays open on "Form Items". Returns the items' rows as listed.
 */
async function createReviewForm(page, app, {title, items}) {
    const {settings, forms} = reviewForms(page, app);
    await settings.goto('Review Forms');
    await idle(page);
    await forms.createForm(title);
    const controls = await forms.rowControls(forms.row(title).first());
    await forms.control(controls, 'Edit').click();
    await forms.windowHeading().waitFor({timeout: T});
    await forms.openWindowTab('Form Items');
    for (const item of items) {
        await forms.openCreateItem();
        await forms.fillItem({question: item.question, required: !!item.required, type: item.type});
        for (const option of item.options || []) await addOption(page, forms, option);
        await saveOpenItem(page, forms, item.question);
    }
    return {items: (await forms.itemRows().allInnerTexts()).map((t) => flat(t, 120))};
}

/** The "Response Options" rows of the open item window, as the screen lists them. */
async function optionRows(forms) {
    const rows = forms.itemForm.locator('#elementOptionsListbuilderContainer tbody tr.gridRow');
    return (await rows.evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('input[type="text"]')].map((i) => i.value).filter(Boolean).join(' | ') || tr.innerText))).map((t) => flat(t, 80));
}

/**
 * In the form's open window ("Form Items"): the item's "Edit", the option row's delete control, "Save".
 * Returns the options before and after, the control's name, and the item's options once reopened.
 */
async function deleteOption(page, app, {question, option, onOpen = null}) {
    const {forms} = reviewForms(page, app);
    const open = async () => {
        const ctrls = await forms.rowControls(forms.itemRow(question).first());
        await forms.control(ctrls, 'Edit').click();
        await forms.itemForm.waitFor({timeout: T});
        await forms.responseOptionRow('').first().waitFor({timeout: T});
        await idle(page);
    };
    await open();
    const out = {before: await optionRows(forms)};
    const row = forms.itemForm.locator('#elementOptionsListbuilderContainer tbody tr.gridRow').filter({has: page.locator(`input[value="${option}"]`)}).or(forms.responseOptionRow(option)).first();
    const del = row.locator('.pkp_linkaction_delete').first();
    out.control = {text: flat(await del.innerText().catch(() => ''), 40), title: await del.getAttribute('title').catch(() => null), count: await row.locator('.pkp_linkaction_delete').count(),
        html: flat(await del.evaluate((a) => a.outerHTML).catch(() => ''), 300)};
    await row.scrollIntoViewIfNeeded().catch(() => {});
    await row.hover().catch(() => {});
    if (onOpen) await onOpen();
    await del.click();
    await idle(page);
    out.afterDelete = await optionRows(forms);
    await saveOpenItem(page, forms, question);
    await open();
    out.reopened = await optionRows(forms);
    await page.getByRole('dialog').filter({has: forms.itemForm}).last().getByRole('button', {name: /Close|Cancel/}).first().click().catch(() => {});
    await forms.itemForm.waitFor({state: 'hidden', timeout: 10_000}).catch(() => {});
    await idle(page);
    return out;
}

/** The form's window closed, then the row's "Active" box ticked with "OK". Returns the row's text. */
async function activateReviewForm(page, app, title) {
    const {settings, forms} = reviewForms(page, app);
    await forms.closeWindow();
    await settings.goto('Review Forms');
    await idle(page);
    await forms.activeBox(forms.row(title).first()).click();
    await forms.answerConfirm(ACTIVATE_FORM, 'OK');
    await idle(page);
    const row = forms.row(title).first();
    return {active: await forms.activeBox(row).isChecked(), row: flat(await row.innerText(), 160)};
}

/** "Add Item" under "Response Options", the text typed into the row's English box, Enter. The
 * dataset's context has two languages, so a new row carries a box per language (the page object's
 * addResponseOption expects one). */
async function addOption(page, forms, text) {
    const {expect} = require('@playwright/test');
    const inputs = forms.itemForm.locator('input[name^="newRowId[possibleResponse]"]');
    const before = await inputs.count();
    await forms.itemAddOptionLink.dispatchEvent('mousedown');
    await expect.poll(() => inputs.count(), {timeout: T}).toBeGreaterThan(before);
    const box = forms.itemForm.locator('input[name^="newRowId[possibleResponse]"][name$="[en]"]').last();
    await box.fill(text);
    await box.press('Enter');
    await idle(page);
    await forms.responseOptionRow(text).first().waitFor({timeout: T});
}

/** The open item window's "Save": the window closes and the item's row lists. */
async function saveOpenItem(page, forms, question) {
    const saved = page.waitForResponse((r) => r.url().includes('/update-review-form-element') && r.request().method() === 'POST', {timeout: T}).catch(() => null);
    await forms.itemSaveButton.click();
    const response = await saved;
    const body = response ? await response.json().catch(() => null) : null;
    if (body && body.status === false) throw new Error(`The item window refused the save: ${flat(String(body.content || '').replace(/<[^>]+>/g, ' '), 400)}`);
    await forms.itemForm.waitFor({state: 'hidden', timeout: T});
    await idle(page);
    await forms.itemRow(question).first().waitFor({timeout: T});
}

/** The editor's workflow of the submission, on the stage and round it opens on. */
async function openWorkflow(page, app, id) {
    await page.goto('about:blank');
    await page.goto(app.url(`/index.php/${app.contextPath}/en/dashboard/editorial?workflowSubmissionId=${id}`));
    const modal = page.locator('[data-cy="active-modal"]').first();
    await modal.locator('[data-cy="reviewer-manager"]').waitFor({timeout: T});
    await idle(page);
    return modal;
}

/** The reviewer's row "Edit": choose the form under "Review Form", "OK". Returns the list's options and the choice. */
async function giveReviewForm(page, app, id, name, title) {
    const modal = await openWorkflow(page, app, id);
    const row = modal.locator('[data-cy="reviewer-manager"]').getByRole('row').filter({hasText: name});
    await row.first().waitFor({timeout: T});
    await R().clickRowAction(page, row.first(), 'Edit');
    const edit = R().legacyModal(page, 'editReviewForm');
    const select = edit.locator('select[name="reviewFormId"]');
    await select.waitFor({timeout: T});
    await idle(page);
    const options = (await select.locator('option').allInnerTexts()).map((t) => flat(t, 80));
    await select.selectOption({label: title});
    const saved = page.waitForResponse((r) => /update-review|updateReview/i.test(r.url()) && r.request().method() === 'POST', {timeout: T}).catch(() => null);
    await edit.getByRole('button', {name: 'OK', exact: true}).click();
    const s = await saved;
    await edit.locator('form#editReviewForm').waitFor({state: 'hidden', timeout: T}).catch(() => {});
    await idle(page);
    return {options, chose: title, status: s ? s.status() : null};
}

/** The signed-in reviewer's review: step 1 accepted (privacy box ticked when shown), on to step 3. */
async function openStep3(page, app, id) {
    const w = wizard(page, app);
    await page.goto('about:blank');
    await page.goto(app.url(`/index.php/${app.contextPath}/en/reviewer/submission/${id}`));
    await w.expectOpen();
    const out = {heading: flat(await page.getByRole('heading', {level: 1}).first().innerText(), 160)};
    await w.accept();
    await w.continueToStep3();
    await w.expectStep(3);
    await w.step3Form.waitFor({timeout: T});
    await idle(page);
    return out;
}

/**
 * Step 3: per answer `{question, kind: 'radio' | 'checkboxes' | 'drop', choose}` what the question
 * offers and the choice made (a label, or a list of labels for checkboxes), then (journal) the
 * recommendation, "Submit Review", "OK". Returns the offers and what the form posted.
 */
async function answerAll(page, app, {answers, recommendation}) {
    const w = wizard(page, app);
    const out = {questions: {}};
    for (const a of answers) {
        const section = page.locator('#reviewStep3Form .section').filter({hasText: a.question}).last();
        await section.waitFor({timeout: T});
        const q = out.questions[a.question] = {kind: a.kind};
        if (a.kind === 'drop') {
            const select = section.locator('select').first();
            q.offered = (await select.locator('option').evaluateAll((os) => os.map((o) => `${o.value}=${o.textContent.trim()}`)));
            await select.selectOption({label: a.choose});
            q.value = await select.inputValue();
        } else {
            const role = a.kind === 'radio' ? 'radio' : 'checkbox';
            q.offered = await section.locator(`input[type="${role}"]`).evaluateAll((is) => is.map((i) => `${i.value}=${(i.closest('label') || i.parentElement).innerText.trim()}`));
            for (const label of [].concat(a.choose)) await section.getByRole(role, {name: label, exact: true}).check();
            q.checked = await section.locator(`input[type="${role}"]:checked`).evaluateAll((is) => is.map((i) => `${i.value}=${(i.closest('label') || i.parentElement).innerText.trim()}`));
        }
    }
    const rec = page.locator('#reviewStep3Form select[name="reviewerRecommendationId"], #reviewStep3Form select[name="recommendation"]');
    if (await rec.count()) await rec.first().selectOption({label: recommendation});
    const posted = page.waitForRequest((r) => r.method() === 'POST' && /saveStep|step3|reviewStep3/i.test(r.url()), {timeout: T}).catch(() => null);
    await w.submitReview();
    const req = await posted;
    if (req) {
        const body = req.postData() || '';
        out.posted = decodeURIComponent(body.replace(/\+/g, ' ')).split('&').filter((kv) => /^reviewFormResponses/.test(kv));
    }
    await w.expectCompleted();
    out.completed = await w.completedHeading.isVisible();
    return out;
}

/** The "Review Details" window (3.5 heads it "Review: <title>"). */
const reviewDetails = (page) => page.getByRole('dialog', {name: /^Review( Details)?:/}).last();
const reviewersTable = (page) => page.getByRole('table', {name: 'Reviewers', exact: true});

/**
 * Review Details: the text that follows a question up to the next question (or the "Reviewer Files"
 * block), as the window shows it.
 */
function answerUnder(windowText, question, others) {
    const t = String(windowText || '');
    const i = t.indexOf(question);
    if (i < 0) return {found: false};
    let rest = t.slice(i + question.length);
    let end = rest.length;
    for (const stop of [...others, 'Reviewer Files', 'Reviewer Recommendation', 'Reviewer rating']) {
        const j = rest.indexOf(stop);
        if (j >= 0 && j < end) end = j;
    }
    return {found: true, answer: flat(rest.slice(0, end), 200)};
}

/**
 * Review Details: under each question, the text the window shows (main prints the chosen options) and
 * the inputs it marks (3.5 shows the reviewer's form read-only: the checked boxes and the select's choice).
 */
async function answersShown(page, questions) {
    const dialog = reviewDetails(page);
    const text = await dialog.innerText().catch(() => '');
    const out = {};
    for (const q of questions) out[q] = {text: answerUnder(text, q, questions.filter((x) => x !== q)).answer};
    const marks = await dialog.evaluate((el, qs) => {
        const res = {};
        for (const q of qs) {
            const sections = [...el.querySelectorAll('.section')].filter((s) => s.innerText.includes(q));
            const s = sections[sections.length - 1];
            if (!s) continue;
            const label = (i) => (i.closest('label') || i.parentElement).innerText.trim();
            res[q] = {
                checked: [...s.querySelectorAll('input[type="radio"]:checked, input[type="checkbox"]:checked')].map(label),
                selected: [...s.querySelectorAll('select')].map((x) => (x.selectedOptions[0] ? x.selectedOptions[0].textContent.trim() : null)),
            };
        }
        return res;
    }, questions).catch(() => ({}));
    for (const q of questions) if (marks[q]) Object.assign(out[q], marks[q]);
    return out;
}

/** "Read Review" on the reviewer's row (the row's "More Actions" › "Review Details" when the row has none). */
async function openReviewDetails(page, name) {
    const row = reviewersTable(page).getByRole('row').filter({hasText: name}).first();
    await row.waitFor({timeout: T});
    const out = {row: flat(await row.innerText(), 300)};
    const read = row.getByRole('button', {name: 'Read Review', exact: true});
    out.via = 'Read Review';
    if (await read.count()) await read.click();
    else {
        out.via = 'More Actions › Review Details';
        await R().clickRowAction(page, row, 'Review Details');
    }
    await reviewDetails(page).waitFor({timeout: T});
    await reviewDetails(page).getByRole('button', {name: /Download Review Form/}).first().waitFor({timeout: T}).catch(() => { out.noDownloadButton = true; });
    await idle(page);
    return out;
}

/** The window's own "Close", then the modal store's close slot (patterns pitfall 4f). */
async function closeReviewDetails(page) {
    const c = reviewDetails(page).getByRole('button', {name: 'Close', exact: true}).first();
    if (await c.count()) await c.click().catch(() => {});
    await reviewDetails(page).waitFor({state: 'hidden', timeout: 10_000}).catch(() => {});
    await sleep(600);
}

/**
 * Review Details › "Download Review Form" › the entry. Records the export request's status, whether a
 * file arrived (its name, size, an XML file's text), whether an "Error" window opened (its presence and its "OK"
 * only: its text is not kept), and the window's state after. Never throws on the state a fix brings.
 */
async function download(page, app, entry, label, {log, pdfReader = null}) {
    const out = {entry};
    const t0 = Date.now();
    const from = log.mark();
    const requests = [];
    const onResp = (r) => { if (/\/reviews\/\d+\/(\d+\/export-(pdf|xml)|exports\/)/.test(r.url())) requests.push(`${r.request().method()} ${r.status()} ${r.url().replace(/^https?:\/\/[^/]+/, '')}`); };
    page.on('response', onResp);
    try {
        const btn = reviewDetails(page).getByRole('button', {name: /Download Review Form/});
        await btn.first().click();
        await page.getByRole('menuitem').first().waitFor({timeout: 10_000}).catch(() => {});
        out.items = (await page.getByRole('menuitem').allInnerTexts().catch(() => [])).map((x) => flat(x, 80));
        const item = page.getByRole('menuitem').filter({hasText: ENTRIES[entry]}).first();
        out.pressed = flat(await item.innerText({timeout: 5000}).catch(() => '(none)'), 80);
        const answer = page.waitForResponse((r) => /\/reviews\/\d+\/\d+\/export-(pdf|xml)/.test(r.url()), {timeout: 60_000}).catch(() => null);
        const arrived = page.waitForEvent('download', {timeout: 60_000}).catch((e) => ({err: flat(e.message, 100)}));
        await item.click({timeout: 5000}).catch((e) => { out.itemClick = flat(e.message, 160); });
        const a = await answer;
        out.exportStatus = a ? a.status() : null;
        if (a && !a.ok()) out.exportBody = flat(await a.text().catch(() => ''), 300);
        const d = a && a.ok() ? await arrived : await Promise.race([arrived, sleep(4000).then(() => ({err: 'no download within 4 s of a failed export answer'}))]);
        await sleep(1000);
        await idle(page).catch(() => {});
        if (d && !d.err) {
            const file = await d.path().catch(() => null);
            out.file = d.suggestedFilename();
            out.bytes = file ? fs.statSync(file).size : null;
            if (file) {
                const keep = outFile(`lv9d-dl-${label}${path.extname(out.file) || ''}`);
                fs.copyFileSync(file, keep);
                out.kept = path.basename(keep);
                if (/\.xml$/i.test(out.file)) out.xml = flat(fs.readFileSync(file, 'utf8'), 4000);
                if (/\.pdf$/i.test(out.file) && pdfReader) {
                    out.pdf = await pdfReader(file);
                    if (out.pdf && out.pdf.picture) { fs.copyFileSync(out.pdf.picture, `${keep}.png`); out.pdf.picture = path.basename(`${keep}.png`); }
                }
            }
        } else out.noFile = d && d.err;
        out.windowOpen = await reviewDetails(page).isVisible().catch(() => false);
        const err = page.getByRole('dialog', {name: 'Error', exact: true});
        out.errorWindow = (await err.count()) > 0;
        if (out.errorWindow) {
            out.errorWindowText = flat(await err.last().innerText().catch(() => ''), 300);
            out.errorWindowButtons = (await err.last().getByRole('button').allInnerTexts().catch(() => [])).map((x) => flat(x, 40));
        }
    } catch (e) {
        out.threw = flat(e.message, 400);
    } finally {
        await sleep(300);
        page.off('response', onResp);
        out.requests = requests;
        out.serverLog = log.since(from).map((l) => flat(l, 300));
    }
    return out;
}

/** The "Error" window's "OK" (step 9): what is left afterwards. */
async function pressErrorOk(page) {
    const err = page.getByRole('dialog', {name: 'Error', exact: true});
    if (!(await err.count())) return {errorWindow: false};
    await err.last().getByRole('button', {name: 'OK', exact: true}).click().catch(() => {});
    await err.last().waitFor({state: 'hidden', timeout: 10_000}).catch(() => {});
    await sleep(600);
    return {
        errorWindow: true,
        errorWindowsLeft: await err.count(),
        reviewDetailsOpen: await reviewDetails(page).isVisible().catch(() => false),
        downloadButton: await reviewDetails(page).getByRole('button', {name: /Download Review Form/}).count(),
    };
}

/** Close a "Download Review Form" menu left open (never a page Escape: pitfall 3b). */
async function closeOpenMenu(page) {
    const m = page.locator('[data-reka-menu-content][role="menu"]');
    if (await m.count()) await m.press('Escape').catch(() => {});
}


/**
 * A PDF's text through the app's own pdf.js (plugins/generic/pdfJsViewer), in a browser of its own that
 * leaves the run record alone. Returns a reader `(file) => {pages, text}` and its `close()`.
 */
function pdfTextReader(app) {
    let b = null;
    const read = async (file) => {
        try {
            if (!b) {
                b = await launch(app, {record: false});
                await b.page.goto(app.url('/plugins/generic/pdfJsViewer/pdf.js/LICENSE'));
            }
            const b64 = fs.readFileSync(file).toString('base64');
            return await b.page.evaluate(async (data) => {
                const lib = await import('/plugins/generic/pdfJsViewer/pdf.js/build/pdf.mjs');
                lib.GlobalWorkerOptions.workerSrc = '/plugins/generic/pdfJsViewer/pdf.js/build/pdf.worker.mjs';
                const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
                const doc = await lib.getDocument({data: bytes}).promise;
                const out = [];
                for (let i = 1; i <= doc.numPages; i++) out.push((await (await doc.getPage(i)).getTextContent()).items.map((x) => x.str).join(' '));
                // the first page as a picture: which boxes and buttons the PDF marks is drawn, not text
                const first = await doc.getPage(1);
                const vp = first.getViewport({scale: 1.6});
                const canvas = document.createElement('canvas');
                canvas.width = vp.width; canvas.height = vp.height;
                await first.render({canvasContext: canvas.getContext('2d'), viewport: vp}).promise;
                return {pages: doc.numPages, text: out.join(' \n ').replace(/\s+/g, ' ').slice(0, 1500), png: canvas.toDataURL('image/png')};
            }, b64).then((r) => {
                const png = `${file}.png`;
                fs.writeFileSync(png, Buffer.from(r.png.split(',')[1], 'base64'));
                return {pages: r.pages, text: r.text, picture: png};
            });
        } catch (e) { return {error: flat(e.message, 300)}; }
    };
    return {read, close: async () => { if (b) await b.close().catch(() => {}); }};
}

module.exports = {
    T, sleep, flat, CASES, ENTRIES, createReviewForm, deleteOption, activateReviewForm, openWorkflow, giveReviewForm, openStep3, answerAll,
    reviewDetails, answerUnder, answersShown, pdfTextReader, openReviewDetails, closeReviewDetails, download, pressErrorOk, closeOpenMenu,
};
