// Helpers of walk.js here (issue report docs/issues/pkp-lib-13887-native-export-blank-affiliation.md).
// Requiring this file runs nothing. The Native XML Plugin helpers are copied from
// ../unknown-section-import-broken-submission/lib.js and the contributor-form ones from
// ../affiliations-print-out-of-order/lib.js and ../affiliation-error-list-object-object/lib.js,
// so this folder stays self-contained.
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

/** Per app, on PKP's default test dataset: the submission the Steps export, and its first contributor's affiliation. */
const CASES = {
    ojs: {id: 8, title: 'Traditions and Trends in the Study of the Commons', contributor: 'Elinor Ostrom', institution: 'Indiana University'},
    omp: {id: 2, title: 'The West and Beyond: New Perspectives on an Imagined Region', contributor: 'Alvin Finkel', institution: 'Athabasca University'},
    ops: {id: 1, title: 'The influence of lactation on the quantity and quality of cashmere production', contributor: 'Carlo Corino', institution: 'University of Bologna'},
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
    return {name, serverText: false};
}

/** Collect every non-asset response of 400 or more, every non-GET request, and the plugin's own requests. */
function watch(page) {
    const seen = [];
    const on = (r) => {
        if (/\.(js|css|png|svg|woff2?)(\?|$)/.test(r.url())) return;
        if (r.request().method() === 'GET' && r.status() < 400 && !/NativeImportExportPlugin\/(import|export)/.test(r.url())) return;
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

/** Step 2: Tools › Import/Export › "Native XML Plugin". */
async function openNative(app, page) {
    const lang = app.line && /3_[34]/.test(app.line) ? '' : '/en';
    await page.goto(app.url(`/index.php/${app.contextPath}${lang}${NATIVE}`));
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

/**
 * Steps 3 and 6: on the export tab tick submission `id` (searching the list by its title), press the
 * export button, and download the file when one is offered. Returns the results and the file's text
 * (null when no download was offered).
 */
async function exportById(app, page, id, title) {
    await openExportTab(app, page);
    const tab = page.locator('#exportSubmissions-tab');
    let box = tab.locator(`input[type=checkbox][value="${id}"]`);
    if (!(await box.count())) {
        const search = tab.locator('input[type=search]').first();
        await search.fill(title.slice(0, 40));
        await sleep(1500); await idle(page).catch(() => {});
        box = tab.locator(`input[type=checkbox][value="${id}"]`);
    }
    const listed = await tab.locator('.listPanel__item').filter({hasText: title}).allInnerTexts().catch(() => []);
    await box.first().check();
    const res = await pressForResults(page, tab.getByRole('button', {name: LABELS[app.name].exportBtn, exact: true}));
    const dl = page.locator('#importExportTabs [role="tabpanel"]:visible').first().getByRole('button', {name: 'Download Exported File'});
    let xml = null, file = null;
    if (await dl.count()) {
        const dlP = page.waitForEvent('download', {timeout: 20_000});
        await dl.click();
        const d = await dlP;
        xml = fs.readFileSync(await d.path(), 'utf8');
        file = d.suggestedFilename();
    }
    return {listed: listed.map((x) => flat(x, 200)), res, file, xml};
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
    const uploaded = {status: u.status()};
    const res = await pressForResults(page, page.locator('#importXmlForm').getByRole('button', {name: 'Import', exact: true}));
    return {uploaded, ...res};
}

/** Step 4: the first `<affiliation>` of the file with every `<name>` inside it emptied. */
function blankFirstAffiliation(xml) {
    const m = /<affiliation>[\s\S]*?<\/affiliation>/.exec(xml);
    if (!m) return {xml, before: null, after: null};
    const after = m[0].replace(/(<name\b[^>]*>)[^<]*(<\/name>)/g, '$1$2');
    return {xml: xml.slice(0, m.index) + after + xml.slice(m.index + m[0].length), before: m[0], after};
}

/** Every `<affiliation>`/`<rorAffiliation>` element of an exported file, with the author it sits in. */
function affiliationsInFile(xml) {
    if (!xml) return null;
    return [...xml.matchAll(/<author\b[\s\S]*?<\/author>/g)].map((a) => ({
        author: flat([...a[0].matchAll(/<(givenname|familyname)[^>]*>([^<]*)</g)].filter((x) => /locale="en/.test(x[0]) || !/locale=/.test(x[0])).map((x) => x[2]).join(' '), 80),
        affiliations: [...a[0].matchAll(/<(affiliation|rorAffiliation)>[\s\S]*?<\/\1>/g)].map((x) => flat(x[0], 300)),
    }));
}

/** The file without what changes between two exports of the same data (the export date). */
const stable = (xml) => (xml == null ? null : xml.replace(/date_submitted="[^"]*"|date="[^"]*"|<date_[a-z]+>[^<]*<\/date_[a-z]+>/g, ''));

// ---------------------------------------------------------------- the contributor form (way round)

/** The workflow's page `label` ("Contributors") of the newest version (3.5 has no version nodes). */
async function openPage(wf, page, sub, label) {
    await wf.gotoEditorial(sub);
    await idle(page);
    await wf.expandLatestVersionNode().catch(() => {});
    const links = wf.menuLink(label);
    const n = await links.count();
    for (let i = n - 1; i >= 0; i--) {
        if (await links.nth(i).isVisible().catch(() => false)) {
            await links.nth(i).click();
            await idle(page);
            await sleep(800);
            return true;
        }
    }
    return false;
}

/** The contributor row's "Edit" in the Contributors list; returns the open form's dialog. */
async function openContributorEdit(page, wf, name) {
    const item = wf.dialog().locator('li.listPanel__item').filter({hasText: name}).first();
    await item.waitFor({timeout: T});
    await item.getByRole('button', {name: /^Edit/}).first().click();
    const dlg = page.getByRole('dialog', {name: 'Edit', exact: true});
    await dlg.waitFor({timeout: T});
    await dlg.locator('.pkpFormField--affiliations').first().waitFor({timeout: T});
    await idle(page);
    return dlg;
}

/** The Affiliations field's rows as the form draws them. */
async function affiliationRows(dlg) {
    return (await dlg.locator('.pkpFormField--affiliations tbody tr').allInnerTexts().catch(() => [])).map((t) => flat(t, 200));
}

/** Remove the Affiliations row at `index` through its "Click to edit or delete" menu ("Remove institution"), answering "Yes". */
async function deleteRow(page, dlg, index) {
    const row = dlg.locator('.pkpFormField--affiliations tbody tr').nth(index);
    await row.getByRole('button', {name: 'Click to edit or delete'}).click();
    await page.getByRole('menuitem', {name: 'Remove institution'}).click();
    await sleep(500);
    const confirm = page.getByRole('dialog').filter({hasText: 'Are you sure?'}).last();
    let text = null;
    if (await confirm.isVisible().catch(() => false)) {
        text = flat(await confirm.innerText(), 300);
        await confirm.getByRole('button', {name: 'Yes', exact: true}).first().click();
    }
    await sleep(500);
    await idle(page);
    return text;
}

/** Press the open form's "Save"; the contributor save's status and whether the form stayed open. */
async function saveContributor(page, dlg) {
    const answer = page
        .waitForResponse((r) => /\/contributors(\/\d+)?(\?|$)/.test(r.url()) && r.request().method() === 'POST', {timeout: 10_000})
        .catch(() => null);
    await dlg.getByRole('button', {name: 'Save', exact: true}).click();
    const r = await answer;
    await dlg.waitFor({state: 'hidden', timeout: 10_000}).catch(() => {});
    await idle(page);
    return {status: r ? r.status() : null, formOpen: await dlg.isVisible().catch(() => false)};
}

module.exports = {T, sleep, flat, LABELS, CASES, snap, watch, scriptErrors, openNative, exportById, importFile, blankFirstAffiliation, affiliationsInFile, stable, openPage, openContributorEdit, affiliationRows, deleteRow, saveContributor};
