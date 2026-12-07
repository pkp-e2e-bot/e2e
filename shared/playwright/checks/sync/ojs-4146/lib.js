// Helpers of walk.js (issue report docs/issues/2026-09-26-ojs-dc-source-uri-404.md).
// Requiring this file runs nothing. Every helper reads what the browser was served.
const {idle} = require('../../../probe');

const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const rel = (u) => (u ? String(u).replace(/^https?:\/\/[^/]+/, '') : u);

/** The page's `DC.*` meta tags, in document order, as `name[lang]=content` lines (the "View Page Source" read). */
async function readDc(page) {
    return page.evaluate(() => Array.from(document.querySelectorAll('meta[name^="DC."]')).map((m) => {
        const lang = m.getAttribute('xml:lang');
        return `${m.getAttribute('name')}${lang ? `[${lang}]` : ''}=${m.getAttribute('content')}`;
    }));
}

/** The content of one meta tag by name (first match), or null. */
async function meta(page, name) {
    return page.evaluate((n) => document.querySelector(`meta[name="${n}"]`)?.getAttribute('content') ?? null, name);
}

/** Opens an address as a person would by typing it: status, landed address, tab title, the page's heading and text. */
async function openAddress(page, url) {
    const r = await page.goto(url).catch((e) => ({error: e.message}));
    await idle(page);
    const status = r && typeof r.status === 'function' ? r.status() : r;
    const h1 = await page.locator('h1').first().innerText({timeout: 2000}).catch(() => null);
    const body = await page.locator('body').innerText({timeout: 2000}).catch(() => null);
    return {status, landed: rel(page.url()), title: await page.title(), h1: flat(h1, 200), text: flat(body, 300)};
}

/** Presses the first link in the page's main region whose name holds the title; returns the link's text, or null when none. */
async function pressTitle(page, title) {
    const link = page.locator('main, .pkp_structure_main, body').first().getByRole('link', {name: title}).first();
    if (!(await link.count())) return null;
    const text = flat(await link.innerText());
    await link.click();
    await page.waitForLoadState('load');
    await idle(page);
    return text;
}

module.exports = {flat, rel, readDc, meta, openAddress, pressTitle};
