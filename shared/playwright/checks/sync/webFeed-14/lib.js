// Helpers of walk.js (issue report docs/issues/2026-09-26-webfeed-ops-publisher-array.md).
// Requiring this file runs nothing. Every helper drives the screens a person uses.
// The sidebar and feed helpers are copied from sync/webFeed-19/lib.js (itself from
// issues/custom-block-delete-fails-postgresql/lib.js), so this folder stands alone.
const fs = require('fs');
const {idle} = require('../../../probe');

const T = 30_000;
const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const rel = (u) => (u ? String(u).replace(/^https?:\/\/[^/]+/, '') : u);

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

/** Tick the "Sidebar" boxes whose rows read these labels and press "Save"; returns the save's status and whether "Saved" showed. */
async function placeInSidebar(page, options, labels) {
    const form = page.locator('form').filter({has: page.locator('input[name="sidebar"]')}).first();
    const ticked = [];
    for (const label of labels) {
        const o = options.find((x) => x.label === label);
        if (!o) continue;
        await form.locator(`input[name="sidebar"][value="${o.value}"]`).first().check();
        ticked.push(label);
    }
    const answered = page.waitForResponse((r) => /\/api\/v1\/contexts\/\d+/.test(r.url()) && r.request().method() !== 'GET', {timeout: T});
    await form.getByRole('button', {name: 'Save', exact: true}).click();
    const r = await answered;
    const saved = r.ok() && await page.locator('[role="status"]:has-text("Saved")').first().waitFor({timeout: 5000}).then(() => true).catch(() => false);
    return {ticked, status: r.status(), saved};
}

/** A sidebar box of the page open now (`.block_web_feed`, `.block_language`): its heading, text and links. */
async function readBlock(page, cls) {
    return page.evaluate((c) => {
        const b = document.querySelector(`.${c}`);
        if (!b) return null;
        return {
            heading: (b.querySelector('.title') || {}).innerText || null,
            text: b.innerText.replace(/\s+/g, ' ').trim(),
            links: [...b.querySelectorAll('a')].map((a) => ({href: a.getAttribute('href'), text: a.innerText.trim(), alt: a.querySelector('img') && a.querySelector('img').getAttribute('alt')})),
        };
    }, cls);
}

/** The "Latest publications" box's link to the feed `type` ("atom", "rss2", "rss"), by its address (its logo's text is translated). */
const feedLink = (page, type) => page.locator(`.block_web_feed a[href$="/WebFeedGatewayPlugin/${type}"]`).first();

/** An RSS 1.0 (or any) feed document taken apart in the page: root, channel title, publisher, publicationName, language. */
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
        publisher: ch.getElementsByTagName('dc:publisher').length ? t(ch.getElementsByTagName('dc:publisher')[0]) : '(none)',
        publicationName: t(ch.getElementsByTagName('prism:publicationName')[0]),
        language: t(ch.getElementsByTagName('dc:language')[0]),
        itemCount: items.length,
    };
};

/** The raw `<dc:publisher>` line of a feed body, as a text editor shows it. */
const publisherLine = (body) => {
    const m = body && body.match(/^.*<dc:publisher>.*$/m);
    return m ? m[0].trim() : '(no dc:publisher line)';
};

/**
 * Press a feed link of the box as a visitor does and record what comes back: the response
 * (status, type, disposition) and the download (file name, the publisher line, parsed).
 */
async function pressFeed(page, type) {
    const link = feedLink(page, type);
    const out = {type, href: rel(await link.getAttribute('href')), alt: await link.locator('img').getAttribute('alt').catch(() => null)};
    const respP = page.waitForResponse((r) => r.url().includes('/gateway/plugin/WebFeedGatewayPlugin/'), {timeout: T}).catch(() => null);
    const dlP = page.waitForEvent('download', {timeout: T}).catch(() => null);
    await link.click();
    const resp = await respP;
    if (resp) {
        out.status = resp.status();
        out.contentType = resp.headers()['content-type'] || null;
        out.url = rel(resp.url());
    }
    const d = await dlP;
    let body = null;
    if (d) {
        out.mode = 'download';
        out.file = d.suggestedFilename();
        body = fs.readFileSync(await d.path(), 'utf8');
    } else {
        out.mode = 'page';
        out.pageUrl = rel(page.url());
        body = resp ? await resp.text().catch(() => null) : null;
    }
    out.publisherLine = publisherLine(body);
    out.parsed = body ? await page.evaluate(PARSE, body).catch((e) => ({parseError: String(e.message)})) : null;
    return out;
}

/** A feed read as a feed reader reads it: a plain GET of its address. */
async function readFeed(page, url) {
    const r = await page.request.get(url);
    const body = await r.text().catch(() => '');
    return {
        url: rel(url), status: r.status(), contentType: r.headers()['content-type'] || null,
        publisherLine: publisherLine(body),
        parsed: body ? await page.evaluate(PARSE, body).catch((e) => ({parseError: String(e.message)})) : null,
    };
}

module.exports = {T, flat, rel, openSidebarList, placeInSidebar, readBlock, feedLink, pressFeed, readFeed, publisherLine};
