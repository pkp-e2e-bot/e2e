// Helpers for walk.js (pkp-lib#13915b: the generated JATS runs a definition list's terms and
// definitions together). Requiring this file runs nothing. openVersionPage() is copied from
// ../jats-body-html-markup-as-text/lib.js, workflowFrame() from ../older-version-tab-current-title/lib.js,
// the "Title & Abstract" save from ../book-without-abstract-oai-lists-fail/lib.js.
const {expect} = require('@playwright/test');
const {idle} = require('../../../probe');

const T = 30_000;
const ABSTRACT = 'titleAbstract-abstract-control-en';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 400) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const rel = (u) => (u == null ? u : String(u).replace(/^https?:\/\/[^/]+/, ''));

function workflowFrame(page, app) {
    const {WorkflowPage} = require('../../../pages/WorkflowPage.js');
    return new WorkflowPage(page, app.contextPath, {labels: {publicationGroup: app.name === 'ops' ? 'Preprint' : 'Publication'}});
}

/** The workflow of a submission, by the dashboard address its "View" link opens. */
async function openWorkflow(app, page, id) {
    await page.goto(app.url(`/index.php/${app.contextPath}/en/dashboard/editorial?workflowSubmissionId=${id}`));
    await idle(page).catch(() => {});
}

/**
 * Copy a web page's whole text as a person does: open the file in a tab of the same browser,
 * Ctrl+A, Ctrl+C, close the tab.
 */
async function copyPage(page, file) {
    const context = page.context();
    await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
    const src = await context.newPage();
    await src.goto('file://' + file);
    await src.locator('body').click({position: {x: 5, y: 5}});
    await src.keyboard.press('Control+a');
    await src.keyboard.press('Control+c');
    await sleep(300);
    await src.close();
}

/** The editor's HTML, read through TinyMCE as the form sends it. */
const editorHtml = (page) => page.evaluate((id) => window.tinymce.get(id).getContent(), ABSTRACT);

/**
 * On the open workflow: Publication › "Title & Abstract", click into "Abstract", Ctrl+A, Ctrl+V
 * (the clipboard holding what copyPage() copied), "Save". Returns the box's HTML and text after
 * the paste, the save's status and the "Saved" notice. When the clipboard paste left nothing,
 * `fallbackHtml` is pasted as the browser's paste event with that HTML (what a paste sends),
 * and `route` says which ran.
 */
async function pasteAbstract(page, app, fallbackHtml) {
    const frame = workflowFrame(page, app);
    const entry = app.line === 'stable-3_5_0'
        ? frame.menuLink('Title & Abstract').last()
        : await frame.revealPublicationEntry('Title & Abstract');
    await entry.click();
    await idle(page);
    await page.waitForFunction((id) => !!window.tinymce?.get(id)?.initialized, ABSTRACT, {timeout: T});
    const body = page.frameLocator(`iframe#${ABSTRACT}_ifr`).locator('body');
    await body.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+v');
    await sleep(800);
    let route = 'clipboard';
    let html = await editorHtml(page);
    if (!/Agrobacterium|Closing paragraph/.test(html)) {
        route = 'paste-event';
        await body.click();
        await page.keyboard.press('Control+a');
        await body.evaluate((b, h) => {
            const dt = new DataTransfer();
            dt.setData('text/html', h);
            dt.setData('text/plain', h.replace(/<[^>]+>/g, ' '));
            b.dispatchEvent(new ClipboardEvent('paste', {clipboardData: dt, bubbles: true, cancelable: true}));
        }, fallbackHtml);
        await sleep(800);
        html = await editorHtml(page);
    }
    const shown = await body.innerText().catch(() => null);
    const saved = page
        .waitForResponse((r) => /\/submissions\/\d+\/publications\/\d+$/.test(new URL(r.url()).pathname) && r.request().method() !== 'GET', {timeout: T})
        .catch(() => null);
    await page.locator('[data-cy="workflow-primary-items"]').getByRole('button', {name: 'Save', exact: true}).click();
    const r = await saved;
    let stored = null;
    if (r) stored = await r.json().then((j) => (j.abstract || {}).en || null).catch(() => null);
    const notice = await page.locator('.pkpFormPage__status', {hasText: 'Saved'}).waitFor({state: 'visible', timeout: T}).then(() => 'Saved').catch(() => null);
    await idle(page);
    return {route, editorHtml: html, editorText: shown, save: r ? r.status() : null, stored, notice};
}

/**
 * Open a page of one version in the workflow's side menu. `which` is 'first' or 'latest'.
 * main lists a node per version, its pages under it; 3.5 lists one version's pages, the one
 * the "All Versions" menu picks.
 */
async function openVersionPage(page, app, frame, which, label) {
    if (app.line === 'stable-3_5_0') {
        const all = page.getByRole('button', {name: 'All Versions'}).first();
        if (await all.isVisible().catch(() => false)) {
            await all.click();
            const items = page.getByRole('menuitem');
            await expect(items.first()).toBeVisible({timeout: T});
            const item = which === 'first' ? items.filter({hasText: /^\s*Version 1:/}).first() : items.last();
            await item.click();
            await idle(page);
            await sleep(800);
        }
        await frame.revealPublicationEntry(label);
        await frame.menuLink(label).first().click();
        await idle(page);
        return {version: null};
    }
    const nodes = frame.versionNodes();
    await expect(nodes.first()).toBeVisible({timeout: T});
    const node = which === 'first' ? nodes.first() : nodes.last();
    const nodeLabel = flat(await node.innerText());
    for (let attempt = 0; attempt < 2; attempt++) {
        const entries = await frame.menuEntries();
        const at = entries.findIndex((e) => e.level === 2 && e.label === nodeLabel);
        let j = at + 1;
        for (; j < entries.length && entries[j].level > 2; j++) {
            if (entries[j].label === label) break;
        }
        if (at >= 0 && j < entries.length && entries[j].label === label) {
            const nth = entries.slice(0, j).filter((e) => e.label === label).length;
            await frame.menuLink(label).nth(nth).click();
            await idle(page);
            return {version: nodeLabel};
        }
        await node.click();
        await idle(page);
        await sleep(500);
    }
    throw new Error(`no "${label}" under "${nodeLabel}"`);
}

/** Every <abstract> and <trans-abstract> element of an XML string. */
function abstractsOf(xml) {
    return xml ? [...String(xml).matchAll(/<(trans-)?abstract\b[^>]*>[\s\S]*?<\/(trans-)?abstract>/g)].map((m) => m[0]) : [];
}

/**
 * Open the latest version's "JATS XML" page and read it: the XML the page's own GET brought,
 * the text the page shows, the line under it, and the abstracts of each.
 */
async function openJats(page, app, which = 'latest') {
    const frame = workflowFrame(page, app);
    const respP = page.waitForResponse((r) => /\/publications\/\d+\/jats(\?|$)/.test(r.url()) && r.request().method() === 'GET', {timeout: T}).catch(() => null);
    const opened = await openVersionPage(page, app, frame, which, 'JATS XML');
    const r = await respP;
    let json = null;
    if (r) json = await r.json().catch(() => null);
    const panel = page.locator('.jatsPanel').first();
    await panel.locator('.filePanel__fileContent').first().waitFor({state: 'visible', timeout: T}).catch(() => {});
    await idle(page);
    await sleep(500);
    const shown = await panel.locator('.filePanel__fileContent').first().innerText().catch(() => null);
    const xml = json ? json.jatsContent : null;
    return {
        version: opened.version,
        request: r ? `GET ${r.status()} ${rel(r.url()).replace(/^.*\/index\.php/, '')}` : null,
        isDefaultContent: json ? json.isDefaultContent : null,
        line: flat(await panel.locator('.filePanel__defaultContentFooter, .filePanel__fileContentFooter').first().innerText().catch(() => null), 200),
        abstracts: abstractsOf(xml),
        shownAbstracts: abstractsOf(shown),
        xml,
    };
}

module.exports = {T, sleep, flat, rel, workflowFrame, openWorkflow, copyPage, pasteAbstract, openVersionPage, openJats, abstractsOf};
