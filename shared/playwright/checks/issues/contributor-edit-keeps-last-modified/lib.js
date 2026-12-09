// Helpers of walk.js (issue report docs/issues/pkp-lib-13074-contributor-edit-keeps-last-modified.md).
// Self-contained: requires only the probe kit and the suite's page objects. Requiring this file
// runs nothing. Every helper reads or drives what a person reaches: the OAI-PMH address, the
// item page's source, the REST API address typed into the signed-in browser, and the
// workflow's "Contributors" and "Title & Abstract" pages.
const {idle} = require('../../../probe');
const {readOai} = require('../../../pages/OaiPages.js');

const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 800) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));

/** Per app, on PKP's default test dataset: a published item with one contributor (the Steps). */
const CASES = {
    ojs: {id: 17, pub: 18, contributor: 'Karbasizaed', to: 'Karbasizadeh', page: '/index.php/publicknowledge/article/view/17', oai: 'article/17', repo: 'ojs2.localhost'},
    omp: {id: 5, pub: 5, contributor: 'Allan', to: 'Allen', page: '/index.php/publicknowledge/catalog/book/5', oai: null, repo: 'omp.localhost'},
    ops: {id: 6, pub: 7, contributor: 'Sokoloff', to: 'Sokolova', page: '/index.php/publicknowledge/preprint/view/6', oai: 'preprint/6', repo: 'ops.localhost'},
};

/**
 * The neighbour (MODE=nb): a contributor edited on another publication; the sibling publication
 * (and on OJS the published record of the same article) must keep its date.
 * OJS: submission 1's unpublished version 1.1 (publication 2), sibling the published version
 * (publication 1, record article/1). OMP: book 14 (publication 14), sibling book 5's
 * publication 5. OPS: submission 3's newest version (publication 4), sibling its first
 * version (publication 3).
 */
const NEIGHBOURS = {
    ojs: {id: 1, pub: 2, siblingId: 1, sibling: 1, contributor: 'Mansour', to: 'Mansoor', page: '/index.php/publicknowledge/article/view/1', oai: 'article/1', repo: 'ojs2.localhost'},
    omp: {id: 14, pub: 14, siblingId: 5, sibling: 5, contributor: 'Dupuis', to: 'Dupuy', page: '/index.php/publicknowledge/catalog/book/5', oai: null, repo: 'omp.localhost'},
    ops: {id: 3, pub: 4, siblingId: 3, sibling: 3, contributor: 'Irvine', to: 'Irving', page: '/index.php/publicknowledge/preprint/view/3', oai: null, repo: 'ops.localhost'},
};

/** Step 1: the item's OAI-PMH record read as a harvester reads it (no session): datestamp and creators. */
async function oaiRecord(app, c) {
    if (!c.oai) return null;
    const a = await readOai(app.baseURL, app.contextPath, `verb=GetRecord&metadataPrefix=oai_dc&identifier=oai:${c.repo}:${c.oai}`);
    const h = (a.headers || [])[0] || {};
    const creators = [...String(a.body || '').matchAll(/<dc:creator[^>]*>([^<]*)<\/dc:creator>/g)].map((m) => m[1]);
    return {status: a.status, error: a.error ? `${a.error.code}: ${a.error.message}` : null, identifier: h.identifier || null, datestamp: h.datestamp || null, creators};
}

/** Step 2: the item page's DC.Date.modified tag and its contributor names, signed out. */
async function itemPage(page, app, address) {
    const r = await page.goto(app.url(address));
    await idle(page).catch(() => {});
    const meta = async (name) => page.locator(`meta[name="${name}"]`).evaluateAll((ms) => ms.map((m) => m.getAttribute('content')));
    return {
        status: r ? r.status() : null,
        dcDateModified: (await meta('DC.Date.modified'))[0] || null,
        creators: await meta('DC.Creator.PersonalName'),
        citationAuthors: await meta('citation_author'),
    };
}

/** Step 3: the publication typed as an address in the signed-in browser; its lastModified. */
async function apiPublication(page, app, id, pub) {
    const r = await page.goto(app.url(`/index.php/${app.contextPath}/api/v1/submissions/${id}/publications/${pub}`));
    const body = await page.locator('body').innerText().catch(() => '');
    let json = null;
    try { json = JSON.parse(body); } catch (e) { return {status: r ? r.status() : null, error: flat(body, 300)}; }
    return {status: r ? r.status() : null, lastModified: json.lastModified, authors: (json.authors || []).map((a) => a.fullName || flat(JSON.stringify(a.familyName), 80))};
}

/** Step 4: the submission from the editorial dashboard, then "Contributors" (under the newest version on main). */
async function openContributors(page, wf, id) {
    await wf.gotoEditorial(id);
    await idle(page);
    await wf.expandLatestVersionNode().catch(() => {}); // 3.5 has no version nodes
    const links = wf.menuLink('Contributors');
    let opened = false;
    for (let i = (await links.count()) - 1; i >= 0; i--) {
        if (await links.nth(i).isVisible().catch(() => false)) {
            await links.nth(i).click();
            opened = true;
            break;
        }
    }
    await idle(page);
    await sleep(500);
    return {
        opened,
        notice: flat(await wf.dialog().getByText(/This version has been published/).first().innerText().catch(() => null), 200),
        rows: (await wf.dialog().locator('li.listPanel__item').allInnerTexts().catch(() => [])).map((x) => flat(x, 160)),
    };
}

/** Step 5: "Edit" on the contributor, "Family Name" retyped, "Save". Returns what the save sent and answered. */
async function editFamilyName(page, wf, family, to) {
    const out = {};
    const item = wf.dialog().locator('li.listPanel__item').filter({hasText: family}).first();
    await item.waitFor({timeout: T});
    await item.getByRole('button', {name: /^Edit/}).first().click();
    const dlg = page.getByRole('dialog', {name: 'Edit', exact: true});
    const box = dlg.locator('input[name="familyName-en"]');
    await box.waitFor({timeout: T});
    await idle(page);
    out.before = await box.inputValue();
    await box.fill(to);
    const answer = page.waitForResponse((r) => /\/contributors\/\d+/.test(r.url()) && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
    await dlg.getByRole('button', {name: 'Save', exact: true}).click();
    const r = await answer;
    out.request = r ? {method: r.request().method(), override: r.request().headers()['x-http-method-override'] || null, url: r.url().replace(/^https?:\/\/[^/]+/, ''), status: r.status()} : null;
    out.at = new Date().toISOString();
    await dlg.waitFor({state: 'hidden', timeout: T}).catch(() => {});
    await idle(page);
    out.windowClosed = !(await dlg.isVisible().catch(() => false));
    out.rows = (await wf.dialog().locator('li.listPanel__item').allInnerTexts().catch(() => [])).map((x) => flat(x, 160));
    return out;
}

/** Control: "Title & Abstract" of the newest version, "Save" with nothing changed. */
async function saveTitleAbstract(page, wf) {
    await wf.expandLatestVersionNode().catch(() => {});
    const links = wf.menuLink('Title & Abstract');
    for (let i = (await links.count()) - 1; i >= 0; i--) {
        if (await links.nth(i).isVisible().catch(() => false)) {
            await links.nth(i).click();
            break;
        }
    }
    const d = wf.dialog();
    const save = d.getByRole('button', {name: 'Save', exact: true}).first();
    await save.waitFor({timeout: T});
    await idle(page);
    await sleep(1000);
    const w = page.waitForResponse((r) => /\/publications\/\d+$/.test(new URL(r.url()).pathname) && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
    await save.click();
    const r = await w;
    const shown = await page.locator('[role="status"]').filter({hasText: 'Saved'}).first().waitFor({timeout: 10_000}).then(() => 'Saved').catch(() => null);
    await idle(page);
    return {status: r ? r.status() : null, shown, at: new Date().toISOString()};
}

module.exports = {T, sleep, flat, CASES, NEIGHBOURS, oaiRecord, itemPage, apiPublication, openContributors, editFamilyName, saveTitleAbstract};
