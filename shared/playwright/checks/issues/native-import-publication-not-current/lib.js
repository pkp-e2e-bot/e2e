// Helpers for walk.js and neighbour.js (pkp/pkp-lib#12729): the Native XML
// Plugin page (Tools › Import/Export › "Native XML Plugin"), the Dashboard
// row, OJS's issue "Table of Contents" and the public pages. Copied in part
// from the unknown-section-import-broken-submission report's lib.js, so this
// folder stands alone. Requiring this file runs nothing.
const fs = require('fs');
const {screen, shot, record, idle, sql} = require('../../../probe');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const rel = (u) => String(u || '').replace(/^https?:\/\/[^/]+/, '');
const NATIVE = '/management/importexport/plugin/NativeImportExportPlugin';
const LABELS = {
    ojs: {exportTab: 'Export Articles', exportBtn: 'Export Articles'},
    omp: {exportTab: 'Export', exportBtn: 'Export Submissions'},
    ops: {exportTab: 'Export Preprints', exportBtn: 'Export Preprints'},
};
const ISSUE = 'Vol. 1 No. 2 (2014)';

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
    return {name, serverText: false};
}

/** Collect every non-asset response of 400 or more, every non-GET request and the plugin's own requests. */
function watch(page) {
    const seen = [];
    const on = (r) => {
        if (/\.(js|css|png|svg|woff2?)(\?|$)/.test(r.url())) return;
        if (r.request().method() === 'GET' && r.status() < 400 && !/NativeImportExportPlugin\/(import|export)|toc-grid|TocGridHandler/i.test(r.url())) return;
        seen.push({method: r.request().method(), url: rel(r.url()).replace(/csrfToken=[^&]+/, 'csrf').replace(/temporaryFileId=\d+/, 'temporaryFileId=…').slice(0, 160), status: r.status()});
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

/** The export tab's list, as data. */
async function readExportList(page) {
    return page.locator('#exportSubmissions-tab').evaluate((el) => {
        const txt = (e) => (e ? e.innerText.replace(/\s+/g, ' ').trim() : null);
        const vis = (e) => !!(e && e.offsetParent !== null);
        return {
            items: [...el.querySelectorAll('.listPanel__item')].map(txt).slice(0, 30),
            buttons: [...el.querySelectorAll('button, a.pkpButton')].filter(vis).map(txt),
            text: txt(el).slice(0, 800),
        };
    }).catch((e) => ({error: flat(e.message, 200)}));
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

/**
 * Step 4, the text editor's edit: delete the `<id type="internal" …>` line
 * that directly follows each `<publication …>` opening tag. Returns the new
 * text and what was removed.
 */
function dropPublicationInternalIds(xml) {
    const removed = [];
    const out = xml.replace(/(<publication\b[^>]*>)(\s*)<id type="internal"[^>]*>([^<]*)<\/id>/g, (m, open, ws, id) => {
        removed.push(id);
        return open;
    });
    return {xml: out, removed};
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

/** The rows a submission has in the database: its current publication and its publications. */
function dbRead(app, id) {
    return {
        submission: sql(app, `SELECT submission_id, status, stage_id, coalesce(current_publication_id::text, 'NULL') FROM submissions WHERE submission_id = ${id}`),
        publications: sql(app, `SELECT publication_id, status FROM publications WHERE submission_id = ${id} ORDER BY publication_id`).split('\n').filter(Boolean),
        failedJobs: sql(app, `SELECT count(*) FROM failed_jobs`),
    };
}

/** Step 6: a Dashboard view (its address), the row of a submission id on its first page. */
async function dashboardRow(app, page, id, view = 'active') {
    await page.goto(app.url(`/index.php/${app.contextPath}/en/dashboard/editorial?currentViewId=${view}`));
    await idle(page).catch(() => {});
    await page.locator('main table tbody tr').first().waitFor({timeout: 20_000}).catch(() => {});
    await sleep(800);
    const row = page.locator('main table tbody tr').filter({hasText: new RegExp(`^\\s*${id}\\b`)});
    const n = await row.count();
    return {
        row,
        view,
        found: n,
        text: n ? flat(await row.first().innerText(), 300) : null,
        buttons: n ? (await row.first().getByRole('button').allInnerTexts()).map((x) => flat(x, 60)) : [],
    };
}

/** Step 6: press "View" on the row; returns the address and any window it opened. */
async function pressView(page, row) {
    const urlBefore = rel(page.url());
    await row.first().getByRole('button', {name: 'View', exact: true}).or(row.first().getByRole('link', {name: 'View', exact: true})).first().click();
    await sleep(2500); await idle(page).catch(() => {});
    const dialogs = await page.evaluate(() => [...document.querySelectorAll('[role="dialog"]')]
        .filter((e) => e.offsetWidth || e.offsetHeight)
        .map((d) => d.innerText.replace(/\s+/g, ' ').trim().slice(0, 300))).catch(() => []);
    return {urlBefore, urlAfter: rel(page.url()), dialogs};
}

/** Step 7 (OJS): Issues › "Back Issues" › the issue › "Table of Contents"; what the tab shows. */
async function openToc(page, app, name = ISSUE) {
    const {IssuesAdmin} = require('../../../pages/IssuesPages.js');
    const admin = new IssuesAdmin(page, app.contextPath);
    await admin.goto('Back Issues');
    const win = await admin.openManagement('Back Issues', name);
    const tocResp = page.waitForResponse((r) => /toc-grid|TocGridHandler/i.test(r.url()), {timeout: 20_000}).catch(() => null);
    const panel = await win.openTab('Table of Contents').catch((e) => ({error: flat(e.message, 200)}));
    const r = await tocResp;
    await sleep(1500); await idle(page).catch(() => {});
    const outline = await win.tocOutline().catch((e) => `error ${flat(e.message, 200)}`);
    const dialogText = flat(await page.getByRole('dialog').last().innerText().catch(() => null), 800);
    return {tocRequest: r ? {url: rel(r.url()).replace(/csrfToken=[^&]+/, 'csrf').slice(0, 160), status: r.status()} : null, panelError: panel && panel.error, outline, dialogText};
}

/** A public page by its address: status, heading, and the titles it lists. */
async function readPublic(page, app, tail, listSel) {
    const r = await page.goto(app.url(`/index.php/${app.contextPath}/${tail}`)).catch((e) => ({error: flat(e.message, 200)}));
    await idle(page).catch(() => {});
    const out = {tail, status: r && r.status ? r.status() : r, title: await page.title().catch(() => null)};
    out.heading = flat(await page.locator('h1').first().innerText({timeout: 3000}).catch(() => null), 200);
    out.items = await page.locator(listSel).evaluateAll((as) => as.map((a) => a.textContent.replace(/\s+/g, ' ').trim()).slice(0, 40)).catch(() => []);
    out.bodyStart = flat(await page.locator('body').innerText({timeout: 3000}).catch(() => null), 200);
    if (out.bodyStart && INTERNALS.test(out.bodyStart)) out.bodyStart = 'server error text; not kept';
    return out;
}

/** OJS's Archives › the issue: the link by its name on the archive page, then the issue page. */
async function readIssueFromArchive(page, app, name = ISSUE) {
    const archive = await readPublic(page, app, 'en/issue/archive', '.obj_issue_summary .title');
    const link = page.locator('.obj_issue_summary a.title').filter({hasText: name}).first();
    let issue = null;
    if (await link.count()) {
        const href = await link.getAttribute('href');
        const tail = rel(href).replace(new RegExp(`^/index\\.php/${app.contextPath}/`), '');
        issue = await readPublic(page, app, tail, '.obj_article_summary .title');
    }
    return {archive: {status: archive.status, items: archive.items}, issue};
}

module.exports = {
    ISSUE, LABELS, sleep, flat, rel, snap, watch, scriptErrors, openNative, openExportTab, readExportList,
    exportOne, dropPublicationInternalIds, importFile, dbRead, dashboardRow, pressView, openToc, readPublic,
    readIssueFromArchive,
};
