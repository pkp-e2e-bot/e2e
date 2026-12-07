// Helpers of walk.js (issue report docs/issues/2026-09-26-webfeed-rss2-empty-feed-fails.md).
// Requiring this file runs nothing. Every helper drives the screens a person uses.
// createContext is copied from issues/all-dates-error-nothing-published/lib.js, the sidebar
// helpers from issues/custom-block-delete-fails-postgresql/lib.js, so this folder stands alone.
const fs = require('fs');
const {idle} = require('../../../probe');

const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const rel = (u) => (u ? String(u).replace(/^https?:\/\/[^/]+/, '') : u);

/** Per-app screen words of Administration's context list. */
const WORDS = {
    ojs: {noun: 'Journal', hosted: 'Hosted Journals', table: 'Journals', create: 'Create Journal'},
    omp: {noun: 'Press', hosted: 'Hosted Presses', table: 'Presses', create: 'Create Press'},
    ops: {noun: 'Server', hosted: 'Hosted Servers', table: 'Servers', create: 'Create Server'},
};

/**
 * Administration › Hosted Journals (Presses, Servers) › "Create Journal" (…), filled and saved:
 * name, initials, contact, country Canada, path, English, enabled. Returns the save's status.
 */
async function createContext(page, app, {name, initials, path: urlPath, email}) {
    const {HostedJournalsPage} = require('../../../pages/HostedJournalsPages.js');
    const hosted = new HostedJournalsPage(page, WORDS[app.name]);
    await page.goto(app.url('/index.php/index/en/admin/contexts'));
    await hosted.expectOpen();
    const win = await hosted.openCreate();
    await win.type(win.title('en'), name);
    await win.type(win.initials('en'), initials);
    await win.type(win.contactName, name);
    await win.type(win.contactEmail, email);
    await win.country.selectOption({label: 'Canada'});
    await win.type(win.path, urlPath);
    if (await win.languageBox('en').count()) {
        await win.setBox(win.languageBox('en'), true);
        await win.setBox(win.primaryChoice('en'), true);
    }
    await win.setBox(win.enableBox, true);
    const r = await win.pressSave();
    await page.waitForURL(/\/admin\/wizard\/\d+/, {timeout: T}).catch(() => {});
    return r.status();
}

/** Settings › Website › "Appearance" › "Setup" (a fresh load): the "Sidebar" boxes. */
async function openSidebarList(app, page, ctx) {
    await page.goto(app.url(`/index.php/${ctx}/en/management/settings/website`));
    await idle(page);
    await page.locator('#appearance-button').first().click();
    await idle(page);
    await page.locator('#appearance').getByRole('tab', {name: 'Setup', exact: true}).first().click();
    await page.locator('input[name="sidebar"]').first().waitFor({timeout: T});
    await idle(page);
    return page.locator('input[name="sidebar"]').evaluateAll((els) => els.map((e) => ({
        value: e.value, checked: e.checked, label: (e.closest('label') || e.parentElement).innerText.trim().split('\n')[0].trim(),
    })));
}

/** Tick the "Sidebar" box of this value (the row reads "Web Feed Plugin") and "Save"; returns the save's status and whether "Saved" showed. */
async function placeInSidebar(page, value) {
    const form = page.locator('form').filter({has: page.locator('input[name="sidebar"]')}).first();
    await form.locator(`input[name="sidebar"][value="${value}"]`).first().check();
    const answered = page.waitForResponse((r) => /\/api\/v1\/contexts\/\d+/.test(r.url()) && r.request().method() !== 'GET', {timeout: T});
    await form.getByRole('button', {name: 'Save', exact: true}).click();
    const r = await answered;
    const saved = r.ok() && await page.locator('[role="status"]:has-text("Saved")').first().waitFor({timeout: 5000}).then(() => true).catch(() => false);
    return {status: r.status(), saved};
}

/** The "Latest publications" box of the page open now: its text and links. */
async function readBox(page) {
    return page.evaluate(() => {
        const b = document.querySelector('.block_web_feed');
        if (!b) return null;
        return {
            text: b.innerText.replace(/\s+/g, ' ').trim(),
            links: [...b.querySelectorAll('a')].map((a) => ({href: a.getAttribute('href'), alt: a.querySelector('img') && a.querySelector('img').getAttribute('alt')})),
        };
    });
}

/** The box's link whose logo reads `alt` ("Atom logo", "RSS2 logo", "RSS1 logo"). */
const boxLink = (page, alt) => page.locator('.block_web_feed a').filter({has: page.locator(`img[alt="${alt}"]`)}).first();

/** A feed document taken apart in the page: root, channel title, channel date, item titles. */
const PARSE = (xml) => {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    if (doc.getElementsByTagName('parsererror')[0]) return {parseError: doc.getElementsByTagName('parsererror')[0].textContent.slice(0, 300)};
    const t = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : null);
    const root = doc.documentElement;
    const ch = root.getElementsByTagName('channel')[0] || root;
    const items = [...root.getElementsByTagName('item'), ...root.getElementsByTagName('entry')];
    return {
        root: root.tagName,
        title: t(ch.getElementsByTagName('title')[0]),
        pubDate: t(ch.getElementsByTagName('pubDate')[0]),
        updated: t(root.getElementsByTagName('updated')[0]),
        itemCount: items.length,
        items: items.slice(0, 5).map((i) => t(i.getElementsByTagName('title')[0])),
    };
};

/**
 * Press a box link as a visitor does and record what comes back: a page (status, content type,
 * tab title, body length, shown text, the document parsed) or a download (file name, parsed).
 */
async function pressFeed(page, alt) {
    const link = boxLink(page, alt);
    const out = {alt, href: rel(await link.getAttribute('href'))};
    let resp = null;
    const respP = page.waitForResponse((r) => r.url().includes('/gateway/plugin/WebFeedGatewayPlugin/'), {timeout: T}).catch(() => null);
    const dlP = page.waitForEvent('download', {timeout: 8000}).catch(() => null);
    await link.click();
    resp = await respP;
    if (resp) {
        out.status = resp.status();
        out.contentType = resp.headers()['content-type'] || null;
        out.disposition = resp.headers()['content-disposition'] || null;
    }
    let body = null;
    // Chromium downloads a feed whose type it does not show (RSS 1.0's application/rdf+xml), Content-Disposition or not.
    const d = await Promise.race([dlP, page.waitForLoadState('load').then(() => (page.url().includes('/gateway/') ? null : dlP))]);
    if (d) {
        out.mode = 'download';
        out.file = d.suggestedFilename();
        body = fs.readFileSync(await d.path(), 'utf8');
    } else {
        out.mode = 'page';
        body = resp ? await resp.text().catch(() => null) : null;
        await page.waitForLoadState('load').catch(() => {});
        out.pageUrl = rel(page.url());
        out.tabTitle = await page.title().catch(() => null);
        out.shownText = await page.evaluate(() => (document.body ? document.body.innerText.slice(0, 600) : null)).catch(() => null);
    }
    out.bodyLength = body ? body.length : 0;
    out.head = body ? body.slice(0, 400) : null;
    out.parsed = body ? await page.evaluate(PARSE, body).catch((e) => ({parseError: String(e.message)})) : null;
    return out;
}

/** A feed read as a feed reader reads it: a plain GET, status, type, length, parsed. */
async function readFeed(page, url) {
    const r = await page.request.get(url);
    const body = await r.text().catch(() => '');
    return {
        url: rel(url), status: r.status(), contentType: r.headers()['content-type'] || null, bodyLength: body.length,
        parsed: body ? await page.evaluate(PARSE, body).catch((e) => ({parseError: String(e.message)})) : null,
    };
}

module.exports = {T, sleep, flat, rel, WORDS, createContext, openSidebarList, placeInSidebar, readBox, boxLink, pressFeed, readFeed};
