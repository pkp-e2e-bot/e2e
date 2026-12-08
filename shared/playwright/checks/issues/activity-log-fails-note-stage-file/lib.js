// Helpers of walk.js here (pkp/pkp-lib#13731 part d: a submission file of stage "note" makes the
// submission's Activity Log fail). Requiring this file runs nothing. The Native XML Plugin helpers
// are copied from ../unknown-section-import-broken-submission/lib.js, so this folder stands alone.
const fs = require('fs');
const {screen, shot, record, idle} = require('../../../probe');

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

// A server error's own text is never kept in a file here; only whether one was shown.
const INTERNALS = /SQLSTATE|Stack trace|\.php(:| on line )\d+/;
async function snap(page, name) {
    const s = await screen(page);
    if (INTERNALS.test(JSON.stringify(s))) {
        record(name, {url: s.url, title: s.title, withheld: 'server error text; not kept'});
        return {name, serverText: true};
    }
    record(name, s);
    await shot(page, name).catch(() => {});
    return {name, serverText: false, dialog: flat(s.text && s.text.dialog, 600)};
}

/** Collect every non-asset response of 400 or more, every non-GET request, and the event-log grid's requests. */
function watch(page) {
    const seen = [];
    const on = (r) => {
        if (/\.(js|css|png|svg|woff2?)(\?|$)/.test(r.url())) return;
        const keep = r.status() >= 400 || r.request().method() !== 'GET' || /event-log|eventLog|download-file/.test(r.url());
        if (!keep) return;
        seen.push({method: r.request().method(), url: rel(r.url()).replace(/csrfToken=[^&]+/, 'csrf').replace(/temporaryFileId=\d+/, 'temporaryFileId=…').slice(0, 200), status: r.status()});
    };
    page.on('response', on);
    return {seen, stop: () => page.off('response', on)};
}

/** Script errors the page raised, caught or not. */
function scriptErrors(page) {
    const errs = [];
    page.on('pageerror', (e) => errs.push(flat(e.message, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && /^\w*Error\b/.test(m.text())) errs.push(flat(m.text(), 200)); });
    return errs;
}

const tabs = (page) => page.locator('#importExportTabs > ul [role="tab"]').evaluateAll((ts) => ts.map((t) => ({text: t.innerText.trim(), selected: t.getAttribute('aria-selected') === 'true'}))).catch(() => []);
const panelText = async (page) => flat(await page.locator('#importExportTabs [role="tabpanel"]:visible').first().innerText().catch(() => null), 2000);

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
    for (let i = 0; i < 60; i++) {
        await sleep(500);
        if ((await tabs(page)).length > before) {
            added = true;
            const t = await panelText(page);
            if (t && /completed|failed|error|warning|Download/i.test(t)) break;
        }
        if (i === 20 && !added) break;
    }
    await idle(page).catch(() => {});
    await sleep(800);
    return {tabs: (await tabs(page)).map((t) => `${t.text}${t.selected ? '*' : ''}`), panel: await panelText(page)};
}

async function openExportTab(app, page) {
    await page.getByRole('tab', {name: LABELS[app.name].exportTab, exact: true}).first().click();
    await idle(page).catch(() => {});
    await page.locator('#exportSubmissions-tab .listPanel__item, #exportSubmissions-tab .listPanel__empty').first().waitFor({timeout: 10_000}).catch(() => {});
    await idle(page).catch(() => {});
}

/** Step 3: tick the submission by title (searching the list), export, download; returns the file's text. */
async function exportOne(app, page, title) {
    await openExportTab(app, page);
    const tab = page.locator('#exportSubmissions-tab');
    let item = tab.locator('.listPanel__item').filter({hasText: title});
    if (!(await item.count())) {
        const search = tab.locator('input[type=search]').first();
        await search.fill(title.slice(0, 40));
        await sleep(1200); await idle(page).catch(() => {});
        item = tab.locator('.listPanel__item').filter({hasText: title});
    }
    await item.first().locator('input[type=checkbox]').check();
    const res = await pressForResults(page, tab.getByRole('button', {name: LABELS[app.name].exportBtn, exact: true}));
    const dlP = page.waitForEvent('download', {timeout: 20_000});
    await page.locator('#importExportTabs [role="tabpanel"]:visible').first().getByRole('button', {name: 'Download Exported File'}).click();
    const d = await dlP;
    const xml = fs.readFileSync(await d.path(), 'utf8');
    return {res, file: d.suggestedFilename(), xml};
}

/** Step 5: upload the file on the "Import" tab and press "Import". */
async function importFile(page, file) {
    await page.getByRole('tab', {name: 'Import', exact: true}).first().click();
    await idle(page).catch(() => {});
    const up = page.waitForResponse((r) => r.url().includes('uploadImportXML'), {timeout: 30_000});
    await page.locator('#importXmlForm input[type=file]').first().setInputFiles(file);
    const u = await up;
    await idle(page).catch(() => {});
    await sleep(500);
    const uploaded = {status: u.status(), box: flat(await page.locator('#importXmlForm').innerText().catch(() => null), 300)};
    const res = await pressForResults(page, page.locator('#importXmlForm').getByRole('button', {name: 'Import', exact: true}));
    return {uploaded, ...res};
}

/** Step 6: the workflow of a submission by the address its Dashboard "View" leads to. */
async function openWorkflow(app, page, id) {
    await page.goto(app.url(`/index.php/${app.contextPath}/en/dashboard/editorial?workflowSubmissionId=${id}`));
    await idle(page).catch(() => {});
    await page.getByRole('dialog').first().waitFor({timeout: 15_000}).catch(() => {});
    await sleep(1500); await idle(page).catch(() => {});
}

/**
 * Step 7: press the header's "Activity Log" and read the window: its rows, whether the list
 * loaded, the requests it sent. Never throws on a state the fix brings or takes away.
 */
async function openActivityLog(page, w) {
    const out = {};
    const mark = w.seen.length;
    const btn = page.getByRole('button', {name: 'Activity Log', exact: true}).first();
    out.offered = await btn.isVisible().catch(() => false);
    if (!out.offered) return out;
    await btn.click();
    const log = page.getByRole('dialog', {name: 'Activity Log & Notes', exact: true});
    out.opened = await log.waitFor({timeout: T}).then(() => true).catch(() => false);
    const rows = log.locator('tbody tr.gridRow');
    await rows.first().waitFor({timeout: 15_000}).catch(() => {});
    await idle(page).catch(() => {});
    await sleep(1500);
    out.rowCount = await rows.count();
    out.rows = (await rows.allInnerTexts().catch(() => [])).map((t) => flat(t, 200)).slice(0, 20);
    out.windowText = flat(await log.innerText().catch(() => null), 1200);
    out.requests = w.seen.slice(mark);
    return {out, log, rows};
}

/**
 * The "Download" link of the first upload line naming `fileName` (expanding the row's extras when
 * they are folded), pressed: whether a file arrived, or what answered instead. Never throws.
 */
async function pressUploadDownload(page, rows, fileName, w) {
    const out = {};
    const line = rows.filter({hasText: fileName}).filter({hasText: 'was uploaded'}).first();
    out.line = flat(await line.innerText().catch(() => null), 200);
    if (!out.line) return out;
    let link = line.getByRole('link', {name: 'Download', exact: true}).or(line.getByRole('button', {name: 'Download', exact: true})).first();
    if (!(await link.count())) {
        await line.locator('a.show_extras').click().catch(() => {});
        await sleep(500);
        const strip = line.locator('xpath=following-sibling::tr[1]');
        link = strip.getByRole('link', {name: 'Download', exact: true}).or(strip.getByRole('button', {name: 'Download', exact: true})).first();
    }
    if (!(await link.count())) {
        link = line.locator('a').filter({hasText: fileName}).first();
    }
    out.linkOffered = (await link.count()) > 0;
    if (!out.linkOffered) return out;
    const href = await link.getAttribute('href').catch(() => null);
    out.href = href && rel(href).replace(/csrfToken=[^&]+/, 'csrf').slice(0, 200);
    const mark = w.seen.length;
    const dl = page.waitForEvent('download', {timeout: 10_000}).then((d) => d.suggestedFilename()).catch(() => null);
    const pop = page.context().waitForEvent('page', {timeout: 10_000}).catch(() => null);
    await link.click().catch((e) => { out.clickError = flat(e.message, 200); });
    out.downloaded = await dl;
    const p2 = await pop;
    if (p2) {
        await p2.waitForLoadState().catch(() => {});
        out.newPage = {url: rel(p2.url()).slice(0, 200), text: flat(await p2.locator('body').innerText().catch(() => null), 300)};
        await p2.close().catch(() => {});
    }
    await sleep(800);
    out.requests = w.seen.slice(mark);
    return out;
}

module.exports = {T, sleep, flat, rel, LABELS, snap, watch, scriptErrors, openNative, openExportTab, exportOne, importFile, openWorkflow, openActivityLog, pressUploadDownload};
