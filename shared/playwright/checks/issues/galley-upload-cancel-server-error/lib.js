// Helpers of walk.js (pkp/pkp-lib#13825: "Cancel" in the upload wizard after a new galley's first
// file is up answers a server error on a journal). Requiring this file runs nothing. The suite page
// objects are required inside the calls (they read PKP_APP_ROOT, which forEachApp sets); the
// galley-page opener is copied from the U13 A4 walk (listing-offers-galley-without-file/lib.js) so
// this folder stays self-contained.
const fs = require('fs');
const os = require('os');
const path = require('path');
const {idle, sql} = require('../../../probe');

const T = 30_000;
const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STEPS = ['1. Upload File', '2. Review Details', '3. Confirm'];

/** A one-page PDF named `name` in a temp folder: {path, name}. */
function pdf(name = 'lr8ir.pdf') {
    const src = path.join(__dirname, '..', '..', '..', '..', '..', 'apps', 'ojs', 'playwright', 'fixtures', 'files', 'article.pdf');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lr8ir-'));
    const p = path.join(dir, name);
    fs.copyFileSync(src, p);
    return {path: p, name};
}

/** The fleet's files directory, read from its config (`files_dir`). */
function filesDir(app) {
    const cfg = fs.readFileSync(path.join(app.root, `config.test.ds${app.dataset}.inc.php`), 'utf8');
    const m = cfg.match(/^\s*files_dir\s*=\s*"?([^"\n]+?)"?\s*$/m);
    return m ? m[1].trim() : null;
}

/** A stored file: its `files` row and whether its copy is on disk. */
function fileState(app, fileId) {
    if (!fileId) return null;
    const row = sql(app, `select file_id, path from files where file_id = ${Number(fileId)}`).trim();
    if (!row) return {fileId: Number(fileId), row: false, onDisk: null};
    const rel = row.split('|')[1];
    const dir = filesDir(app);
    return {fileId: Number(fileId), row: true, path: rel, onDisk: dir ? fs.existsSync(path.join(dir, rel)) : null};
}

/** A galley found by label on a submission: its row, the submission file it points at, that file's stored copy. */
function galleyState(app, submissionId, label) {
    const g = sql(app, `select g.galley_id, coalesce(g.submission_file_id::text, '') from publication_galleys g
        join publications p on p.publication_id = g.publication_id
        where p.submission_id = ${Number(submissionId)} and g.label = '${label}' order by 1 desc limit 1`).trim();
    if (!g) return {galley: null};
    const [galleyId, sfId] = g.split('|');
    const out = {galleyId: Number(galleyId), submissionFileId: sfId ? Number(sfId) : null};
    if (sfId) {
        const sf = sql(app, `select file_id from submission_files where submission_file_id = ${Number(sfId)}`).trim();
        out.submissionFileRow = !!sf;
        out.file = sf ? fileState(app, sf) : null;
        out.revisions = sql(app, `select file_id from submission_file_revisions where submission_file_id = ${Number(sfId)} order by revision_id`).split('\n').filter(Boolean).map(Number);
    }
    return out;
}

/** The submission files hung on a submission's representations (galleys, formats; assoc 521), with their file ids. */
function representationFiles(app, submissionId) {
    return sql(app, `select sf.submission_file_id, sf.assoc_id, sf.file_id, (select string_agg(r.file_id::text, ',' order by r.revision_id) from submission_file_revisions r where r.submission_file_id = sf.submission_file_id)
        from submission_files sf where sf.submission_id = ${Number(submissionId)} and sf.assoc_type = 521 order by 1`).split('\n').filter(Boolean);
}

/** A submission's files as the database holds them: id, stage, assoc, name, file id, uploads. */
function storedFiles(app, submissionId) {
    return sql(app, `select sf.submission_file_id, sf.file_stage, coalesce(sf.assoc_type::text,''), coalesce(sf.assoc_id::text,''),
        (select string_agg(distinct setting_value, '/') from submission_file_settings s where s.submission_file_id = sf.submission_file_id and s.setting_name = 'name' and s.locale = 'en'),
        sf.file_id, (select string_agg(r.file_id::text, ',' order by r.revision_id) from submission_file_revisions r where r.submission_file_id = sf.submission_file_id)
        from submission_files sf where sf.submission_id = ${Number(submissionId)} order by 1`).split('\n').filter(Boolean);
}

/** The newest event-log id, and the log lines after one. */
const lastLogId = (app) => Number(sql(app, 'select coalesce(max(log_id), 0) from event_log'));
const logSince = (app, after) => sql(app, `select e.log_id, e.assoc_type, e.message from event_log e where e.log_id > ${Number(after)} order by 1`).split('\n').filter(Boolean);

/**
 * Every answer to the wizard's upload, cancel and delete requests from now on: op, status,
 * the posted fields (CSRF token masked) and the answer's head. `list` fills as they arrive.
 */
function watchWizard(page) {
    const list = [];
    page.on('response', async (r) => {
        const q = r.request();
        const m = q.url().match(/upload-file|cancel-file-upload|delete-file|delete-galley|update-galley|update-format/);
        if (!m) return;
        const post = m[0] === 'upload-file' ? undefined : decodeURIComponent(q.postData() || '').replace(/csrfToken=[^&]*/, 'csrfToken=…').slice(0, 300);
        list.push({op: m[0], method: q.method(), status: r.status(), post, body: flat(await r.text().catch(() => null), 300)});
    });
    return list;
}

/** The open upload wizard (whatever its title). */
const wizard = (page) => page.getByRole('dialog').filter({has: page.locator('.pkp_controller_fileUpload')}).last();

/** The wizard's current step tab, or null when no wizard is open. */
async function wizardStep(page) {
    const w = wizard(page);
    if (!(await w.count()) || !(await w.isVisible().catch(() => false))) return null;
    return flat(await w.locator('[role="tab"][aria-selected="true"]').first().innerText().catch(() => null), 40);
}

/**
 * In the open wizard on "1. Upload File": the component (when the window asks for one) or the
 * file to revise, the file uploaded, then "Continue" to "2. Review Details". Returns what each
 * stage showed; never throws past the window's opening.
 */
async function uploadToReviewDetails(page, file, {component = null, revise = null} = {}) {
    const w = wizard(page);
    const out = {title: flat(await w.locator('h1').first().innerText().catch(() => null), 80)};
    await w.locator('.pkp_controller_fileUpload').first().waitFor({state: 'attached', timeout: T});
    await idle(page);
    if (revise !== null) {
        const sel = w.locator('select[id^="revisedFileId"]');
        const opts = (await sel.locator('option').allInnerTexts()).map((t) => flat(t, 120));
        out.reviseOptions = opts;
        const label = typeof revise === 'number' ? opts[revise] : opts.find((t) => t.startsWith(revise));
        if (label) { await sel.selectOption({index: opts.indexOf(label)}); out.revised = label; }
        await idle(page);
    }
    const genre = w.locator('select[id^="genreId"]');
    if (component && (await genre.count()) && (await genre.isEnabled().catch(() => false))) {
        await genre.selectOption({label: component});
        out.component = component;
    }
    const answered = page.waitForResponse((r) => /upload-file/.test(r.url()) && r.request().method() === 'POST', {timeout: 60_000});
    await w.locator('input[type="file"]').first().setInputFiles(file.path);
    const r = await answered;
    out.upload = {status: r.status()};
    try { const b = await r.json(); out.upload.uploadedFile = b && b.uploadedFile ? {id: b.uploadedFile.id, fileId: b.uploadedFile.fileId, name: flat(JSON.stringify(b.uploadedFile.name), 80)} : flat(JSON.stringify(b), 200); } catch (e) { /* not JSON */ }
    const next = w.getByRole('button', {name: 'Continue', exact: true});
    await next.waitFor({state: 'visible', timeout: T});
    await page.waitForFunction(() => { const b = [...document.querySelectorAll('[role="dialog"] button')].find((x) => x.innerText.trim() === 'Continue' && x.offsetParent); return b && !b.disabled; }, null, {timeout: T}).catch(() => {});
    await next.click();
    await w.getByRole('tab', {name: STEPS[1], exact: true}).and(page.locator('[aria-selected="true"]')).waitFor({timeout: T}).catch(() => {});
    await idle(page);
    out.step = await wizardStep(page);
    return out;
}

/**
 * The wizard's "Cancel" (a link under the steps) pressed once: the cancel request's answer
 * (status and body), whether the window closed, and what is on screen after it.
 */
async function pressCancel(page) {
    const w = wizard(page);
    const link = w.getByRole('link', {name: 'Cancel', exact: true}).or(w.getByRole('button', {name: 'Cancel', exact: true})).first();
    const answered = page.waitForResponse((r) => /cancel-file-upload/.test(r.url()), {timeout: 15_000}).catch(() => null);
    await link.click();
    const r = await answered;
    await w.waitFor({state: 'hidden', timeout: 10_000}).catch(() => {});
    await idle(page);
    await sleep(800); // the closed window's slot (patterns.md pitfall 4)
    return {
        request: r ? {status: r.status(), body: flat(await r.text().catch(() => null), 400)} : null,
        closed: !(await w.isVisible().catch(() => false)),
        stepAfter: await wizardStep(page),
    };
}

/** Open the "Galleys" page of the submission's newest version (editorial view), through the side menu. */
async function openGalleys(page, app, submissionId) {
    const {expect} = require('@playwright/test');
    const {WorkflowPage} = require('../../../pages/WorkflowPage.js');
    const {GalleyManager} = require('../../../pages/GalleysPages.js');
    const group = app.name === 'ops' ? 'Preprint' : 'Publication';
    const frame = new WorkflowPage(page, app.contextPath, {labels: {publicationGroup: group}});
    await frame.gotoEditorial(submissionId);
    await frame.expectVersionLoaded().catch(() => {});
    await idle(page);
    const link = frame.menuLink('Galleys');
    if (!(await link.last().isVisible().catch(() => false))) {
        if (app.line !== 'stable-3_5_0' && (await frame.latestVersionNode().isVisible().catch(() => false))) await frame.latestVersionNode().click();
        else await frame.publicationGroup().click();
    }
    await expect(link.last()).toBeVisible({timeout: T});
    await link.last().click();
    const galleys = new GalleyManager(page, frame);
    await galleys.expectLoaded();
    await idle(page);
    return galleys;
}

/** The galley list's rows as flat text. */
async function galleyRows(galleys) {
    return (await galleys.rowsOrEmpty().allInnerTexts().catch(() => [])).map((t) => flat(t, 200));
}

/** "Add galley", the label typed, "Save": the upload wizard opens by itself. */
async function addGalley(page, galleys, label) {
    const win = await galleys.openCreate();
    await win.type(win.labelBox(), label);
    const saved = page.waitForResponse((r) => r.url().includes('update-galley') && r.request().method() === 'POST', {timeout: T});
    await win.saveButton().click();
    const r = await saved;
    await wizard(page).locator('.pkp_controller_fileUpload').first().waitFor({state: 'attached', timeout: T});
    await idle(page);
    return {saveStatus: r.status(), wizardStep: await wizardStep(page)};
}

/**
 * Press a galley row's label link, as an editor checks the file: the address it opens and the
 * answer that address gets (in the new tab, or as a download).
 */
async function pressGalleyLabel(page, galleys, label) {
    const link = galleys.nameLink(label);
    if (!(await link.count())) return {link: false, rowText: flat(await galleys.row(label).innerText().catch(() => null), 200)};
    const href = await link.first().getAttribute('href');
    const seen = [];
    const ctx = page.context();
    const onResp = (r) => { if (/download|file-api|\/article\/|\/preprint\//.test(r.url())) seen.push({url: r.url().replace(/^https?:\/\/[^/]+/, '').slice(0, 200), status: r.status()}); };
    ctx.on('response', onResp);
    const tabP = ctx.waitForEvent('page', {timeout: 10_000}).catch(() => null);
    const dlP = page.waitForEvent('download', {timeout: 10_000}).catch(() => null);
    await link.first().click();
    const tab = await tabP;
    let tabText = null;
    if (tab) {
        await tab.waitForLoadState('domcontentloaded', {timeout: 15_000}).catch(() => {});
        await sleep(1500);
        tabText = flat(await tab.locator('body').innerText().catch(() => null), 400);
        await tab.close().catch(() => {});
    }
    const dl = await dlP;
    ctx.off('response', onResp);
    return {href: href && href.replace(/^https?:\/\/[^/]+/, ''), responses: seen, download: dl ? dl.suggestedFilename() : null, tabText};
}

/** A galley row's "More Actions" › "Delete", confirmed: the delete's answer and the list after. */
async function deleteGalley(page, galleys, label) {
    await galleys.openMenu(label);
    await galleys.choose('Delete');
    const dlg = galleys.deleteDialog();
    await dlg.waitFor({timeout: T});
    const answered = page.waitForResponse((r) => /delete-galley/.test(r.url()), {timeout: T}).catch(() => null);
    await dlg.getByRole('button', {name: /^(Delete|OK|Yes)$/}).last().click();
    const r = await answered;
    await idle(page);
    await sleep(800);
    return {status: r ? r.status() : null, body: r ? flat(await r.text().catch(() => null), 300) : null};
}

/** A galley row's "More Actions" › "Change File": the wizard open on step 1. */
async function openChangeFile(page, galleys, label) {
    await galleys.openMenu(label);
    await galleys.choose('Change File');
    await wizard(page).locator('.pkp_controller_fileUpload').first().waitFor({state: 'attached', timeout: T});
    await idle(page);
}

/** OMP: the book's "Publication Formats" page (the side menu, else the page's address). */
async function openFormats(page, app, submissionId) {
    const {PublicationFormatsPage} = require(path.join(app.suiteDir, 'pages', 'PublicationFormatPages.js'));
    const formats = new PublicationFormatsPage(page, app.contextPath);
    await formats.frame.gotoEditorial(submissionId);
    await idle(page);
    try {
        await formats.openFromMenu();
    } catch (e) {
        const pub = sql(app, `select current_publication_id from submissions where submission_id = ${Number(submissionId)}`).trim();
        const key = app.line === 'stable-3_5_0' ? 'publication_publicationFormats' : `publication_${pub}_publicationFormats`;
        await formats.frame.gotoEditorial(submissionId, {menuKey: key});
        await formats.expectLoaded();
    }
    await idle(page);
    return formats;
}

/** OMP: "Add publication format", the name typed, "OK"; then the new format's "Change File" (the upload wizard). */
async function addFormatAndOpenUpload(page, formats, name) {
    const add = await formats.openAdd();
    await add.typeName(name);
    await add.ok();
    await formats.formatRow(name).waitFor({state: 'visible', timeout: T});
    await idle(page);
    await formats.rowLink(formats.formatRow(name), 'Change File').click();
    await wizard(page).locator('.pkp_controller_fileUpload').first().waitFor({state: 'attached', timeout: T});
    await idle(page);
}

/** OMP: the file rows under a format, as flat text. */
async function formatFileRows(formats, name) {
    return (await formats.fileRows(name).allInnerTexts().catch(() => [])).map((t) => flat(t, 200));
}

/** A workflow file list (`title`, "Submission Files"): its rows as flat text. */
async function listRows(page, title = 'Submission Files') {
    const table = page.getByRole('table', {name: title, exact: true}).first();
    await table.waitFor({state: 'visible', timeout: T});
    await idle(page);
    return (await table.locator('tbody tr').filter({has: page.getByRole('rowheader')}).allInnerTexts()).map((t) => flat(t, 200));
}

/** "Upload" above the list `title`: the upload wizard open on step 1. */
async function openListUpload(page, title = 'Submission Files') {
    await page.locator('div')
        .filter({has: page.getByRole('heading', {name: title, exact: true, level: 3})})
        .filter({has: page.getByRole('table', {name: title, exact: true})})
        .last()
        .getByRole('button', {name: /^Upload( File)?$/})
        .click();
    await wizard(page).locator('.pkp_controller_fileUpload').first().waitFor({state: 'attached', timeout: T});
    await idle(page);
}

/** Open a submission's workflow by address (the dashboard's "View"). */
async function openWorkflow(page, app, id) {
    await page.goto(app.url(`/index.php/${app.contextPath}/en/dashboard/editorial?workflowSubmissionId=${Number(id)}`));
    await idle(page);
}

/**
 * OJS: "Schedule For Publication" › "Assign To Current/Back Issue", the issue matching `issueLabel`,
 * "Confirm", "Publish" (the suite's PublicationScreen.publish()). Returns the left controls' text.
 */
async function publishToIssue(page, app, submissionId, issueLabel) {
    const {PublicationScreen} = require(path.join(app.suiteDir, 'pages', 'PublicationMetadataPages.js'));
    const pub = new PublicationScreen(page, app.contextPath);
    await pub.gotoWorkflow(submissionId);
    await pub.openEntry('Title & Abstract');
    await pub.publish({backIssueLabel: issueLabel});
    await idle(page);
    return flat(await pub.leftControls().innerText().catch(() => ''), 200);
}

/**
 * A visitor (signed out) opens the article's page and presses the galley link `label`: the
 * page's galley links, and the answer the link's address gets (the galley page, then its
 * download, which the PDF viewer's page fetches).
 */
async function readerOpensGalley(page, app, submissionId, label) {
    await page.goto(app.url(`/index.php/${app.contextPath}/en/article/view/${Number(submissionId)}`));
    await idle(page);
    const links = page.locator('.galleys_links a, a.obj_galley_link');
    const list = [];
    for (let i = 0; i < (await links.count()); i++) list.push({label: flat(await links.nth(i).innerText(), 80), href: (await links.nth(i).getAttribute('href') || '').replace(/^https?:\/\/[^/]+/, '')});
    const out = {articleTitle: flat(await page.title(), 160), galleyLinks: list};
    const link = links.filter({hasText: label}).first();
    if (!(await link.count())) return out;
    const seen = [];
    const onResp = (r) => { if (/\/article\/(view|download)\//.test(r.url())) seen.push({url: r.url().replace(/^https?:\/\/[^/]+/, '').slice(0, 200), status: r.status()}); };
    page.context().on('response', onResp);
    await link.click();
    await page.waitForLoadState('domcontentloaded').catch(() => {});
    await idle(page);
    await sleep(3000);
    const dl = page.locator('a.download').first();
    out.galleyPage = {url: page.url().replace(/^https?:\/\/[^/]+/, ''), title: flat(await page.title(), 160), downloadHref: (await dl.count()) ? (await dl.getAttribute('href') || '').replace(/^https?:\/\/[^/]+/, '') : null};
    if (out.galleyPage.downloadHref) {
        // the galley page's own "Download" pressed
        const answered = page.waitForResponse((r) => /\/article\/download\//.test(r.url()), {timeout: 15_000}).catch(() => null);
        await dl.click().catch(() => {});
        const r = await answered;
        out.downloadPressed = r ? {status: r.status(), contentType: r.headers()['content-type'] || null} : null;
        await sleep(1000);
        out.afterDownload = flat(await page.locator('body').innerText().catch(() => null), 200);
    }
    page.context().off('response', onResp);
    out.responses = seen;
    return out;
}

module.exports = {
    T, STEPS, flat, sleep, pdf, filesDir, fileState, galleyState, representationFiles, storedFiles, lastLogId, logSince,
    watchWizard, wizard, wizardStep, uploadToReviewDetails, pressCancel, openGalleys, galleyRows, addGalley,
    pressGalleyLabel, deleteGalley, openChangeFile, openFormats, addFormatAndOpenUpload, formatFileRows, listRows,
    openListUpload, openWorkflow, publishToIssue, readerOpensGalley,
};
