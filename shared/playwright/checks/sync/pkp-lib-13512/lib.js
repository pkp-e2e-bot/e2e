// Helpers of highlight.js beside this file (issue report docs/issues/2026-10-19-pkp-lib-13512.md,
// spec U11 A11). Requiring this file runs nothing. Every helper drives the screens a person uses
// and never throws: a failure comes back in `error`, so a step records the state the code under
// test brings (a panel left open, a picture gone). Locators from the U11 page objects
// (apps/*/playwright/pages/HighlightsPages.js) and followup.js beside this file.
const zlib = require('zlib');
const {idle} = require('../../../probe');

const T = 30_000;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const CONTEXT_DIR = {ojs: 'journals', omp: 'presses', ops: 'contexts'};

/** An RGB PNG, w×h, one colour. */
function png(w, h, [r, g, b]) {
    const chunk = (type, data) => {
        const len = Buffer.alloc(4);
        len.writeUInt32BE(data.length);
        const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
        const crc = Buffer.alloc(4);
        crc.writeUInt32BE(zlib.crc32(td) >>> 0);
        return Buffer.concat([len, td, crc]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0);
    ihdr.writeUInt32BE(h, 4);
    ihdr.set([8, 2, 0, 0, 0], 8);
    const raw = Buffer.alloc((w * 3 + 1) * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set([r, g, b], y * (w * 3 + 1) + 1 + x * 3);
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** A 24-bit BMP, w×h, one colour: a real picture of a type the app does not store. */
function bmp(w, h, [r, g, b]) {
    const row = Math.ceil((w * 3) / 4) * 4;
    const buf = Buffer.alloc(54 + row * h);
    buf.write('BM', 0, 'ascii');
    buf.writeUInt32LE(buf.length, 2);
    buf.writeUInt32LE(54, 10);
    buf.writeUInt32LE(40, 14);
    buf.writeInt32LE(w, 18);
    buf.writeInt32LE(h, 22);
    buf.writeUInt16LE(1, 26);
    buf.writeUInt16LE(24, 28);
    buf.writeUInt32LE(row * h, 34);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) buf.set([b, g, r], 54 + y * row + x * 3);
    return buf;
}

/** The Steps' three files (photo.jpg is photo2.png's picture under a .jpg name), and two that are not pictures. */
function files() {
    const second = png(400, 200, [0, 153, 0]);
    return {
        'photo.png': {name: 'photo.png', mimeType: 'image/png', buffer: png(400, 200, [0, 102, 204])},
        'photo2.png': {name: 'photo2.png', mimeType: 'image/png', buffer: second},
        'photo.jpg': {name: 'photo.jpg', mimeType: 'image/jpeg', buffer: second},
        // Not pictures: a one-page PDF and a text file.
        'notes.pdf': {name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n')},
        'photo.bmp': {name: 'photo.bmp', mimeType: 'image/bmp', buffer: bmp(400, 200, [153, 0, 153])},
        'notes.txt': {name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('plain text, not a picture\n')},
    };
}

/** The context's public highlights folder on this install (a dataset fleet's own public dir). */
function highlightsDir(app, contextId) {
    const path = require('path');
    return path.join(app.root, app.dataset ? `public-ds${app.dataset}` : 'public', CONTEXT_DIR[app.name], String(contextId), 'highlights');
}

/** Settings › Website › "Setup" › "Highlights". */
async function openHighlights(page, app) {
    const out = {};
    try {
        await page.goto(app.url(`/index.php/${app.contextPath}/en/management/settings/website`));
        await idle(page);
        const setupTab = page.locator('#setup-button').first();
        await setupTab.waitFor({timeout: T});
        if ((await setupTab.getAttribute('aria-selected')) !== 'true') await setupTab.click();
        await page.locator('#setup').first().getByRole('tab', {name: 'Highlights', exact: true}).click();
        await page.locator('.highlightsListPanel').first().waitFor({timeout: T});
        await idle(page);
        out.rows = (await page.locator('.highlightsListPanel .listPanel__itemTitle').allInnerTexts()).map((x) => flat(x, 80));
    } catch (e) {
        out.error = flat(e.message);
    }
    return out;
}

const panel = (page, title) => page.getByRole('dialog', {name: title});
const imageField = (d) => d.locator('.pkpFormField--uploadImage');

/** Type into a TinyMCE box of the panel once its editor is ready. */
async function rich(page, d, id, text) {
    const body = d.locator(`#${id}_ifr`).contentFrame().locator('body');
    await body.waitFor({timeout: T});
    await page.waitForFunction((i) => window.tinymce && window.tinymce.get(i) && window.tinymce.get(i).initialized, id, {timeout: T});
    await body.click();
    await body.pressSequentially(text);
}

/** "Upload File" in the "Image" box: the temporary file's answer, then the preview. */
async function uploadImage(page, d, f, {timeout = T} = {}) {
    const out = {file: f.name};
    try {
        const up = page.waitForResponse((r) => /temporaryFiles/.test(r.url()) && r.request().method() === 'POST', {timeout});
        await imageField(d).locator('input[type=file]').first().setInputFiles({name: f.name, mimeType: f.mimeType, buffer: f.buffer});
        out.status = (await up).status();
        await imageField(d).locator('.pkpFormField--upload__preview img').first().waitFor({timeout: T}).catch(() => {});
    } catch (e) {
        out.error = flat(e.message);
    }
    return out;
}

/** "Save": the highlights API's answer (an edit tunnels PUT as a POST) and whether the panel stays. */
async function save(page, d) {
    const out = {};
    try {
        // A press the form stops in the browser sends nothing: the wait then answers null, never throws.
        const answered = page.waitForResponse((r) => /\/api\/v1\/highlights(\/\d+)?(\?|$)/.test(r.url()) && r.request().method() === 'POST', {timeout: 15_000}).catch(() => null);
        const button = d.getByRole('button', {name: 'Save', exact: true});
        out.saveEnabled = await button.isEnabled().catch(() => null);
        await button.click({timeout: 5000}).catch((e) => (out.clickError = flat(e.message, 200)));
        const r = await answered;
        if (!r) {
            out.request = null;
            await idle(page);
            out.panelOpen = await d.isVisible().catch(() => false);
            return out;
        }
        out.request = `${r.request().headers()['x-http-method-override'] || 'POST'} ${r.url().replace(/^https?:\/\/[^/]+/, '')}`;
        out.status = r.status();
        const text = await r.text().catch(() => '');
        try {
            const j = JSON.parse(text);
            out.body = r.status() >= 400 ? j : {id: j.id, image: j.image};
        } catch (e) {
            out.body = flat(text, 300);
        }
        await idle(page);
        await pause(1500);
        out.panelOpen = await d.isVisible().catch(() => false);
    } catch (e) {
        out.error = flat(e.message);
    }
    return out;
}

/** The "Image" box as shown: pictures (src, loaded width), alternate text, buttons, the message. */
async function readImageField(d) {
    const out = {};
    try {
        const f = imageField(d);
        out.pictures = await f.locator('img').evaluateAll((els) => els.map((e) => ({src: e.getAttribute('src'), alt: e.getAttribute('alt'), naturalWidth: e.naturalWidth})));
        out.altText = await f.locator('input.pkpFormField--uploadImage__altTextInput').inputValue().catch(() => null);
        out.buttons = (await f.getByRole('button').allInnerTexts()).map((x) => flat(x, 40)).filter(Boolean);
        // innerText keeps the line breaks, so a message printed a letter to a line shows as such.
        out.error = await f.locator('.pkpFieldError').allInnerTexts().catch(() => []);
        out.errorLines = out.error.map((x) => x.split('\n').length);
    } catch (e) {
        out.readError = flat(e.message);
    }
    return out;
}

/** The highlight panel's "Close" control. */
async function closePanel(page, d) {
    try {
        if (await d.isVisible().catch(() => false)) {
            await d.getByRole('button', {name: 'Close', exact: true}).first().click();
            await d.waitFor({state: 'detached', timeout: T}).catch(() => {});
        }
        return {closed: !(await d.isVisible().catch(() => false))};
    } catch (e) {
        return {error: flat(e.message)};
    }
}

/** "Edit" on the row titled `title`, on the list as it is now (no reload). */
async function editRow(page, title) {
    const row = page.locator('.highlightsListPanel .listPanel__item').filter({hasText: title}).first();
    await row.getByRole('button', {name: 'Edit', exact: true}).click();
    const d = panel(page, 'Edit Highlight');
    await d.getByRole('button', {name: 'Save', exact: true}).waitFor({timeout: T});
    await idle(page);
    await pause(800);
    return d;
}

/** The home page's slideshow: each slide's picture, headline, text and button, as shown. */
async function readSlides(page, app) {
    const out = {};
    try {
        await page.goto(app.url(`/index.php/${app.contextPath}`));
        await idle(page);
        await pause(800);
        out.slides = await page.locator('.highlights li.swiper-slide').evaluateAll((els) =>
            els.map((s) => {
                const img = s.querySelector('img');
                const vis = (sel) => {
                    const e = s.querySelector(sel);
                    if (!e) return null;
                    const r = e.getBoundingClientRect();
                    const box = s.getBoundingClientRect();
                    return {text: e.innerText.trim().slice(0, 80), inSlide: r.height > 0 && r.top >= box.top && r.bottom <= box.bottom + 1};
                };
                const r = s.getBoundingClientRect();
                return {
                    img: img ? {src: img.getAttribute('src'), alt: img.getAttribute('alt'), naturalWidth: img.naturalWidth} : null,
                    title: vis('.swiper-slide-title'),
                    desc: vis('.swiper-slide-desc'),
                    button: vis('a.swiper-slide-button'),
                    height: Math.round(r.height),
                };
            })
        );
    } catch (e) {
        out.error = flat(e.message);
    }
    return out;
}

module.exports = {T, pause, flat, files, highlightsDir, openHighlights, panel, imageField, rich, uploadImage, save, readImageField, closePanel, editRow, readSlides};
