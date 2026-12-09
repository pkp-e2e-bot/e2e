// Helpers of walk.js here (issue report docs/issues/pkp-lib-9769-native-export-large-file-out-of-memory.md).
// Requiring this file runs nothing. Every helper presses what a person presses, or reads what the
// screen shows. Page objects are required inside the functions (probe kit rule). Copied, not
// required, from the issue walks that had them first (discussion-attachments-2mib,
// moderator-galleys-offered-then-refused, unknown-section-import-broken-submission), so this
// folder stays self-contained.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {expect} = require('@playwright/test');
const {idle, screen, shot, record, outFile} = require('../../../probe');

const T = 30_000;
const MIB = 1024 * 1024;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const rel = (u) => String(u || '').replace(/^https?:\/\/[^/]+/, '');
const NATIVE = '/management/importexport/plugin/NativeImportExportPlugin';
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** A PDF of `mib` MiB: the OJS fixture's PDF, then a comment padded with spaces. {path, name, bytes, sha256} */
function makePdf(name, mib) {
    const src = path.join(__dirname, '../../../../../apps/ojs/playwright/fixtures/files/article.pdf');
    const head = fs.readFileSync(src);
    const buf = Buffer.concat([head, Buffer.from('\n%'), Buffer.alloc(mib * MIB - head.length - 2, 0x20)]);
    const dir = outFile('files');
    fs.mkdirSync(dir, {recursive: true});
    const file = path.join(dir, name);
    fs.writeFileSync(file, buf);
    return {path: file, name, bytes: buf.length, sha256: sha256(buf)};
}

async function snap(page, name) {
    record(name, await screen(page));
    await shot(page, name).catch(() => {});
}

/** Every browser dialog, recorded and accepted. */
function watchDialogs(page) {
    const seen = [];
    page.on('dialog', async (d) => {
        seen.push({type: d.type(), message: flat(d.message(), 300)});
        await d.accept().catch(() => {});
    });
    return seen;
}

/** What the page's own script knows of the server's upload limit. */
async function pageLimit(page) {
    return page.evaluate(() => (window.pkp && window.pkp.const ? window.pkp.const.UPLOAD_MAX_FILESIZE : null)).catch(() => null);
}

// --- OJS: an issue galley -------------------------------------------------------------------

/** Issues › `tab` › the issue's "Edit" › "Issue Galleys": the issue window. */
async function openIssueGalleys(page, app, tab, issue) {
    const {IssuesAdmin} = require('../../../pages/IssuesPages.js');
    const issues = new IssuesAdmin(page, app.contextPath);
    await issues.goto(tab);
    const win = await issues.openManagement(tab, issue);
    await win.openTab('Issue Galleys');
    return win;
}

/** "Create Issue Galley": upload the file, "Galley Label" `label`, "Save". Returns the answers and the list. */
async function createIssueGalley(page, win, {label, file}) {
    const gw = await win.openCreateGalley();
    const up = await gw.upload(file.path);
    let upJson = null;
    try { upJson = await up.json(); } catch (e) { upJson = null; }
    await gw.labelBox().fill(label);
    const answered = page.waitForResponse((r) => /issue-galley-grid\/update/.test(r.url()) && r.request().method() === 'POST', {timeout: 120_000});
    await gw.saveButton().click();
    const r = await answered;
    await idle(page).catch(() => {});
    await sleep(800);
    const open = await gw.dialog.isVisible().catch(() => false);
    if (open) await gw.cancel().catch(() => {});
    const rows = await win.galleyGrid().locator('tr.gridRow').filter({visible: true}).allInnerTexts().catch(() => []);
    return {upload: up.status(), uploadStatus: upJson && upJson.status, save: r.status(), windowOpen: open, rows: rows.map((t) => flat(t, 120))};
}

// --- OMP: a production-ready file ----------------------------------------------------------

/** A legacy upload wizard already open: the first component, the file, "Continue", "Continue", "Complete". */
async function legacyWizardUpload(page, file, label) {
    const {UploadWizard, WIZARD_STEPS} = require('../../../pages/SubmissionFilesPages.js');
    const dlg = page.locator('[role="dialog"]').filter({has: page.locator('.pkp_controller_fileUpload')}).last();
    await dlg.waitFor({timeout: T});
    const title = flat(await dlg.getByRole('heading', {level: 1}).first().innerText());
    const wiz = new UploadWizard(page, title);
    await wiz.expectOpen();
    const out = {title};
    const sel = wiz.componentSelect();
    if (await sel.count()) {
        const opts = (await wiz.optionTexts(sel)).filter((o) => o && !/^Select|^\s*$/.test(o));
        out.component = opts[0];
        await wiz.chooseComponent(opts[0]);
    }
    await wiz.fileInput().setInputFiles(file.path);
    let uploaded = false;
    for (let i = 0; i < 240 && !uploaded; i++) {
        uploaded = (await wiz.uploadBox().innerText().catch(() => '')).includes(file.name) && (await wiz.continueButton().isEnabled().catch(() => false));
        if (!uploaded) await sleep(500);
    }
    out.box = flat(await wiz.uploadBox().innerText().catch(() => null), 300);
    record(`${label}-wizard-1`, await screen(page));
    out.uploaded = uploaded;
    if (!uploaded) return out;
    await wiz.continueTo(WIZARD_STEPS[1]);
    await wiz.continueTo(WIZARD_STEPS[2]);
    await wiz.complete();
    return out;
}

/** The workflow's Production › "Production Ready Files" › "Upload": the wizard, the file. Returns the list after it. */
async function uploadProductionReady(page, app, submissionId, file, label) {
    const {WorkflowPage} = require('../../../pages/WorkflowPage.js');
    const {FileList} = require('../../../pages/SubmissionFilesPages.js');
    const frame = new WorkflowPage(page, app.contextPath);
    await frame.gotoEditorial(submissionId, {menuKey: 'workflow_5'});
    const list = new FileList(page, frame, 'Production Ready Files');
    await list.uploadButton().click();
    const w = await legacyWizardUpload(page, file, label);
    await sleep(1000);
    w.listNames = await list.names().catch((e) => `error: ${flat(e.message, 200)}`);
    return w;
}

// --- OPS: a preprint galley ----------------------------------------------------------------

/** The workflow, then "Preprint" › the version › "Galleys": the page object. */
async function openPreprintGalleys(page, app, submissionId) {
    const {WorkflowPage} = require('../../../pages/WorkflowPage.js');
    const {GalleyManager} = require('../../../pages/GalleysPages.js');
    const frame = new WorkflowPage(page, app.contextPath, {labels: {publicationGroup: 'Preprint'}});
    await frame.gotoEditorial(submissionId);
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

// --- The Native XML Plugin -----------------------------------------------------------------

const EXPORT = {
    ojs: {tab: 'Export Articles', button: 'Export Articles'},
    omp: {tab: 'Export', button: 'Export Submissions'},
    ops: {tab: 'Export Preprints', button: 'Export Preprints'},
};

const tabs = (page) => page.locator('#importExportTabs > ul [role="tab"]').evaluateAll((ts) => ts.map((t) => `${t.innerText.trim()}${t.getAttribute('aria-selected') === 'true' ? '*' : ''}`)).catch(() => []);
const panelText = async (page) => flat(await page.locator('#importExportTabs [role="tabpanel"]:visible').first().innerText().catch(() => null), 1500);

/** Tools › Import/Export › "Native XML Plugin". */
async function openNative(app, page) {
    await page.goto(app.url(`/index.php/${app.contextPath}/en${NATIVE}`));
    await page.locator('#importExportTabs').waitFor({timeout: T});
    await idle(page).catch(() => {});
}

/** {OJS} "Export Issues": tick the issue by its name. */
async function tickIssue(page, issue) {
    await page.locator('#importExportTabs > ul').getByRole('tab', {name: 'Export Issues', exact: true}).click();
    await idle(page).catch(() => {});
    const row = page.locator('#exportIssues-tab tr.gridRow').filter({hasText: issue}).first();
    await row.waitFor({timeout: T});
    await row.locator('input[type=checkbox]').check();
    return page.locator('#exportIssuesXmlForm').getByRole('button', {name: 'Export Issues', exact: true});
}

/** The submissions export tab: tick the submission by its title. */
async function tickSubmission(app, page, title) {
    await page.getByRole('tab', {name: EXPORT[app.name].tab, exact: true}).first().click();
    await idle(page).catch(() => {});
    const tab = page.locator('#exportSubmissions-tab');
    await tab.locator('.listPanel__item').first().waitFor({timeout: T}).catch(() => {});
    let item = tab.locator('.listPanel__item').filter({hasText: title});
    if (!(await item.count())) {
        await tab.locator('input[type=search]').first().fill(title.slice(0, 40));
        await sleep(1500);
        await idle(page).catch(() => {});
        item = tab.locator('.listPanel__item').filter({hasText: title});
    }
    await item.first().locator('input[type=checkbox]').check();
    return tab.getByRole('button', {name: EXPORT[app.name].button, exact: true});
}

/**
 * Press an export button and read what follows: the bounce and the export request (status, time,
 * the start of a body that is not the results' JSON), the tabs, the new tab's text, whether it
 * offers "Download Exported File".
 */
async function pressExport(page, button) {
    const before = (await tabs(page)).length;
    const started = Date.now();
    const exported = page.waitForResponse((r) => /(NativeImportExportPlugin|Onix30ExportPlugin)\/export(Issues|Submissions)(\?|$)/.test(r.url()) && !/Bounce/.test(r.url()), {timeout: 300_000});
    await button.click();
    const r = await exported.catch((e) => ({error: flat(e.message, 200)}));
    const out = {seconds: null, status: null, jsonStatus: null, bodyStart: null};
    if (r.error) {
        out.error = r.error;
    } else {
        out.seconds = Math.round((Date.now() - started) / 100) / 10;
        out.status = r.status();
        out.url = rel(r.url()).replace(/csrfToken=[^&]+/, 'csrf').slice(0, 200);
        const text = await r.text().catch(() => '');
        out.bodyBytes = text.length;
        try { out.jsonStatus = JSON.parse(text).status; } catch (e) { out.bodyStart = flat(text, 300); }
    }
    for (let i = 0; i < 20; i++) {
        if ((await tabs(page)).length > before) break;
        await sleep(500);
    }
    await idle(page).catch(() => {});
    await sleep(1500);
    out.tabs = await tabs(page);
    out.panel = await panelText(page);
    out.download = await page.locator('#importExportTabs [role="tabpanel"]:visible').first().getByRole('button', {name: 'Download Exported File'}).count();
    return out;
}

/** "Download Exported File" on the open results tab: the file's size and, for `file`, its embed checked. */
async function download(page, name, file) {
    const dl = page.waitForEvent('download', {timeout: 120_000});
    await page.locator('#importExportTabs [role="tabpanel"]:visible').first().getByRole('button', {name: 'Download Exported File'}).click();
    const d = await dl;
    const to = outFile(`${name}.xml`);
    await d.saveAs(to);
    const xml = fs.readFileSync(to, 'latin1');
    const out = {name: d.suggestedFilename(), bytes: xml.length, embeds: (xml.match(/<embed /g) || []).length};
    if (file) {
        // The file's embed: the longest <embed>'s text, decoded, against the uploaded file.
        let best = '';
        const re = /<embed[^>]*>([^<]*)<\/embed>/g;
        let m;
        while ((m = re.exec(xml))) if (m[1].length > best.length) best = m[1];
        const decoded = Buffer.from(best, 'base64');
        out.largestEmbed = {base64Chars: best.length, decodedBytes: decoded.length, sameAsUploaded: sha256(decoded) === file.sha256};
    }
    return {path: to, ...out};
}

// --- {OMP} The ONIX 3.0 tool (the other caller of the export writer) ---------------------------

/** Settings › Press › "Masthead": fill the four "Publisher Identity" details the ONIX tool needs, "Save". */
async function fillPublisherIdentity(app, page, d) {
    await page.goto(app.url(`/index.php/${app.contextPath}/en/management/settings/context`));
    await idle(page).catch(() => {});
    await page.getByRole('tab', {name: 'Masthead'}).first().click().catch(() => {});
    await page.locator('[name="publisher"]').first().waitFor({timeout: 20_000});
    await idle(page).catch(() => {});
    const f = page.locator('form').filter({has: page.locator('[name=publisher]')}).first();
    await f.locator('[name="publisher"]').first().fill(d.publisher);
    await f.locator('[name="location"]').first().fill(d.location);
    await f.locator('select[name="codeType"]').first().selectOption({label: d.codeType});
    await f.locator('[name="codeValue"]').first().fill(d.codeValue);
    await f.getByRole('button', {name: 'Save', exact: true}).first().click();
    return page.locator('[role="status"]:has-text("Saved")').first().waitFor({timeout: 15_000}).then(() => true).catch(() => false);
}

/** Tools › Import/Export › "ONIX 3.0 Monograph Export Plugin" › "Export": tick the book by title; returns the button. */
async function tickOnix(app, page, title) {
    await page.goto(app.url(`/index.php/${app.contextPath}/en/management/importexport/plugin/Onix30ExportPlugin`));
    await page.locator('#importExportTabs').waitFor({timeout: T});
    await idle(page).catch(() => {});
    const tab = page.locator('#export-tab');
    await tab.locator('.listPanel__item').first().waitFor({timeout: T}).catch(() => {});
    let item = tab.locator('.listPanel__item').filter({hasText: title});
    if (!(await item.count())) {
        await tab.locator('input[type=search]').first().fill(title.slice(0, 40));
        await sleep(1500);
        await idle(page).catch(() => {});
        item = tab.locator('.listPanel__item').filter({hasText: title});
    }
    await item.first().locator('input[type=checkbox]').check();
    return tab.getByRole('button', {name: 'Export Submissions', exact: true});
}

module.exports = {T, MIB, sleep, flat, rel, sha256, makePdf, snap, watchDialogs, pageLimit, openIssueGalleys, createIssueGalley, legacyWizardUpload, uploadProductionReady, openPreprintGalleys, openNative, tickIssue, tickSubmission, pressExport, download, tabs, panelText, fillPublisherIdentity, tickOnix};
