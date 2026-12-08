// Helpers of walk.js (pkp/pkp-lib#12276; docs/issues/pkp-lib-12276-native-import-fails-on-promoted-files.md).
// The Native XML Plugin page helpers are copied from unknown-section-import-broken-submission/lib.js,
// the workflow and decision helpers from internal-round-revised-files-not-carried/lib.js.
// Requiring this file runs nothing.
const fs = require('fs');
const {screen, shot, record, idle, outFile} = require('../../../probe');

const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const rel = (u) => String(u || '').replace(/^https?:\/\/[^/]+/, '');
const NATIVE = '/management/importexport/plugin/NativeImportExportPlugin';
const LABELS = {
    ojs: {exportTab: 'Export Articles', exportBtn: 'Export Articles'},
    omp: {exportTab: 'Export', exportBtn: 'Export Submissions'},
    ops: {exportTab: 'Export Preprints', exportBtn: 'Export Preprints'},
};

// A database error's connection line (host, port, database) is cut from every record.
const redact = (s) => (s == null ? s : String(s).replace(/\(Connection: [^)]*\)?/g, '(Connection: …)').replace(/Host: [^,]+, Port: \d+, Database: [^,)]+/g, 'Host: …'));
async function snap(page, name) {
    const s = JSON.parse(redact(JSON.stringify(await screen(page))));
    record(name, s);
    await shot(page, name).catch(() => {});
    return name;
}

/** Collect every non-asset response of 400 or more and every non-GET request. */
function watch(page) {
    const seen = [];
    const on = (r) => {
        if (/\.(js|css|png|svg|woff2?)(\?|$)/.test(r.url())) return;
        if (r.request().method() === 'GET' && r.status() < 400) return;
        seen.push({method: r.request().method(), url: rel(r.url()).replace(/csrfToken=[^&]+/, 'csrf').slice(0, 160), status: r.status()});
    };
    page.on('response', on);
    return {seen, stop: () => page.off('response', on)};
}

/** Script errors the page raised. */
function scriptErrors(page) {
    const errs = [];
    page.on('pageerror', (e) => errs.push(flat(e.message, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && /^\w*Error\b/.test(m.text())) errs.push(flat(m.text(), 200)); });
    return errs;
}

// ---------------------------------------------------------------- workflow

/** Open a submission's workflow by the dashboard's address, on a side-menu page when given. */
async function openWorkflow(page, app, id, menuKey = null) {
    await page.goto('about:blank');
    await page.goto(app.url(`/index.php/${app.contextPath}/en/dashboard/editorial?workflowSubmissionId=${id}${menuKey ? `&workflowMenuKey=${menuKey}` : ''}`));
    await idle(page);
    await page.locator('[role="dialog"]:visible').first().waitFor({timeout: T}).catch(() => {});
    await page.waitForFunction(() => !document.body.innerText.includes('Loading'), null, {timeout: 15_000}).catch(() => {});
    await idle(page);
    await sleep(500);
}

const workflow = (page) => page.locator('[role="dialog"]:visible').first();

/** The rows of the workflow's file table `name` ({absent: true} when the page has no such table). */
async function tableRows(page, name) {
    const t = workflow(page).getByRole('table', {name, exact: true}).first();
    await t.waitFor({state: 'visible', timeout: 10_000}).catch(() => {});
    if (!(await t.count())) return {absent: true};
    await idle(page);
    return {rows: await t.evaluate((el) => [...el.querySelectorAll('tbody tr')].filter((r) => r.getClientRects().length).map((tr) => tr.innerText.trim().replace(/\s+/g, ' ').slice(0, 200)))};
}

/** The workflow's stage action buttons, as shown. */
const actionButtons = (page) => workflow(page).locator('[data-cy="workflow-action-items"]').getByRole('button').allInnerTexts().then((a) => a.map((x) => flat(x, 60)).filter(Boolean)).catch(() => []);

/** Press the decision button `name`, then wait for the decision's pages. */
async function pressDecision(page, name) {
    const btn = workflow(page).locator('[data-cy="workflow-action-items"]').getByRole('button', {name, exact: true}).first();
    await btn.waitFor({state: 'visible', timeout: 10_000}).catch(() => {});
    if (!(await btn.count())) return {absent: true, offered: await actionButtons(page)};
    await btn.click();
    await page.waitForURL(/decision\/record/, {timeout: 20_000}).catch(() => {});
    await idle(page);
    return {onWizard: /\/decision\/record\//.test(page.url())};
}

/** One page of the decision: its heading and each file list with its rows (ticked or not). */
async function wizardPage(page) {
    await page.locator('.composer__loadingTemplateMask').waitFor({state: 'hidden', timeout: T}).catch(() => {});
    await idle(page);
    await sleep(400);
    return page.evaluate(() => {
        const vis = (e) => e.getClientRects().length > 0;
        const txt = (e) => (e ? e.innerText.trim().replace(/\s+/g, ' ') : null);
        const main = document.querySelector('main') || document.body;
        const step = [...main.querySelectorAll('.pkpStep')].find(vis) || main;
        return {
            h1: txt(main.querySelector('h1')),
            step: txt(step.querySelector('h2, h3')),
            lists: [...step.querySelectorAll('.listPanel')].filter(vis).map((p) => ({
                title: txt(p.querySelector('.listPanel__title, h2, h3')),
                files: [...p.querySelectorAll('.listPanel__item')].map((it) => ({text: txt(it).slice(0, 160), ticked: it.querySelector('input[type=checkbox]') ? it.querySelector('input[type=checkbox]').checked : null})),
            })),
        };
    });
}

/** "Continue" through the decision's pages (each read and passed to `each`), then "Record Decision". */
async function throughWizard(page, each = async () => {}) {
    const pages = [];
    const rec = page.getByRole('button', {name: 'Record Decision', exact: true}).first();
    for (let n = 1; n < 8; n++) {
        const p = await wizardPage(page);
        pages.push(p);
        await each(n, p);
        if (await rec.isVisible().catch(() => false)) break;
        const cont = page.getByRole('button', {name: 'Continue', exact: true}).first();
        if (!(await cont.isVisible().catch(() => false))) break;
        await cont.click();
        await idle(page);
    }
    if (!(await rec.isVisible().catch(() => false))) return {pages, requests: null, done: null};
    const requests = [];
    const on = (r) => { if (/\/submissions\/\d+\/(decisions|files\/\d+\/copy)/.test(r.url()) && r.request().method() !== 'GET') requests.push({url: rel(r.url()).slice(0, 160), status: r.status()}); };
    page.on('response', on);
    await rec.click();
    await idle(page);
    await page.waitForFunction(() => [...document.querySelectorAll('[role=dialog]')].some((e) => e.getClientRects().length), null, {timeout: T}).catch(() => {});
    await sleep(800);
    await idle(page);
    page.off('response', on);
    const done = flat(await page.locator('[role="dialog"]:visible').last().innerText().catch(() => null), 400);
    return {pages, requests, done};
}

/**
 * A file row's "More Actions" › "Delete" › "OK" in the workflow's table `list`.
 * Returns the dialog's text, the DELETE's status and the table's rows after.
 */
async function deleteFileRow(page, list, fileName) {
    const table = workflow(page).getByRole('table', {name: list, exact: true}).first();
    const row = table.getByRole('row').filter({hasText: fileName}).first();
    await row.getByRole('button', {name: /More Actions/}).click();
    await page.getByRole('menuitem', {name: 'Delete', exact: true}).click();
    const dialog = page.getByRole('dialog').filter({hasText: /delete/i}).last();
    await dialog.waitFor({timeout: 20_000});
    const text = flat(await dialog.innerText(), 300);
    const resp = page.waitForResponse((r) => r.request().method() === 'DELETE' || /\/files\/\d+/.test(r.url()) && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
    await dialog.getByRole('button', {name: 'OK', exact: true}).click();
    const r = await resp;
    await idle(page);
    await sleep(800);
    return {dialog: text, status: r ? r.status() : null, after: await tableRows(page, list)};
}

// ---------------------------------------------------------------- Native XML Plugin

const tabs = (page) => page.locator('#importExportTabs > ul [role="tab"]').evaluateAll((ts) => ts.map((t) => ({text: t.innerText.trim(), selected: t.getAttribute('aria-selected') === 'true'}))).catch(() => []);
const panelText = async (page) => redact(flat(await page.locator('#importExportTabs [role="tabpanel"]:visible').first().innerText().catch(() => null), 2000));

async function openNative(app, page) {
    await page.goto(app.url(`/index.php/${app.contextPath}/en${NATIVE}`));
    await page.locator('#importExportTabs').waitFor({timeout: 20_000});
    await idle(page).catch(() => {});
}

/** Press a tab button and wait for a results tab to be added and filled; returns what it shows. */
async function pressForResults(page, button) {
    const before = (await tabs(page)).length;
    await button.click();
    let added = false;
    for (let i = 0; i < 90; i++) {
        await sleep(500);
        if ((await tabs(page)).length > before) {
            added = true;
            const t = await panelText(page);
            if (t && /completed|failed|error|warning|Download/i.test(t)) break;
        }
        if (i === 30 && !added) break;
    }
    await idle(page).catch(() => {});
    await sleep(800);
    return {tabs: (await tabs(page)).map((t) => `${t.text}${t.selected ? '*' : ''}`), panel: await panelText(page)};
}

/** The export tab: tick the submission by title, export, "Download Exported File"; returns the file's path and text. */
async function exportOne(app, page, title, name) {
    await openNative(app, page);
    await page.getByRole('tab', {name: LABELS[app.name].exportTab, exact: true}).first().click();
    await idle(page).catch(() => {});
    const tab = page.locator('#exportSubmissions-tab');
    await tab.locator('.listPanel__item, .listPanel__empty').first().waitFor({timeout: 10_000}).catch(() => {});
    let item = tab.locator('.listPanel__item').filter({hasText: title});
    if (!(await item.count())) {
        await tab.locator('input[type=search]').first().fill(title.slice(0, 40));
        await sleep(1200); await idle(page).catch(() => {});
        item = tab.locator('.listPanel__item').filter({hasText: title});
    }
    await item.first().locator('input[type=checkbox]').check();
    const res = await pressForResults(page, tab.getByRole('button', {name: LABELS[app.name].exportBtn, exact: true}));
    const dlP = page.waitForEvent('download', {timeout: 20_000});
    await page.locator('#importExportTabs [role="tabpanel"]:visible').first().getByRole('button', {name: 'Download Exported File'}).click();
    const d = await dlP;
    const xml = fs.readFileSync(await d.path(), 'utf8');
    const file = outFile(`${name}-${app.name}.xml`);
    fs.writeFileSync(file, xml);
    return {res, file, xml};
}

/** The "Import" tab: upload the file, "Import"; returns the results tab and the submissions it lists. */
async function importFile(app, page, file) {
    await openNative(app, page);
    await page.getByRole('tab', {name: 'Import', exact: true}).first().click();
    await idle(page).catch(() => {});
    const up = page.waitForResponse((r) => r.url().includes('uploadImportXML'), {timeout: 30_000});
    await page.locator('#importXmlForm input[type=file]').first().setInputFiles(file);
    const u = await up;
    await idle(page).catch(() => {});
    await sleep(500);
    const res = await pressForResults(page, page.locator('#importXmlForm').getByRole('button', {name: 'Import', exact: true}));
    const imported = [...(res.panel || '').matchAll(/"(\d+)" - "([^"]*)"/g)].map((m) => ({id: Number(m[1]), listed: m[2]}));
    return {uploadStatus: u.status(), ...res, imported};
}

/** Each <submission_file> of an exported file: its id, stage and source_submission_file_id, in file order. */
function xmlFiles(xml) {
    return [...xml.matchAll(/<submission_file\b([^>]*)>/g)].map((m) => {
        const a = (k) => { const x = m[1].match(new RegExp(`\\b${k}="([^"]*)"`)); return x ? x[1] : null; };
        return {id: a('id'), stage: a('stage'), source: a('source_submission_file_id')};
    });
}

module.exports = {T, sleep, flat, redact, snap, watch, scriptErrors, openWorkflow, tableRows, actionButtons, pressDecision, wizardPage, throughWizard, deleteFileRow, openNative, exportOne, importFile, xmlFiles};
