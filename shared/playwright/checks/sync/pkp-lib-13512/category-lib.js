// Helpers for category.js (the kept walk of docs/issues/2026-10-19-pkp-lib-13512-category-picture-no-extension.md).
// Requiring it runs nothing. Kept apart from lib.js (the highlight report's helpers) so each report's walk stays
// self-contained when the other report goes.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const {idle, sql} = require('../../../probe');

const T = 30_000;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const CONTEXT_DIR = {ojs: 'journals', omp: 'presses', ops: 'contexts'};
const CATALOG_WORD = {ojs: 'catalog', omp: 'catalog', ops: 'preprints'};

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

/** The walk's files, as Playwright file payloads: photo.png, and the same kind of PNG named photo.jpg. */
function files() {
    return {
        'photo.png': {name: 'photo.png', mimeType: 'image/png', buffer: png(400, 200, [0, 102, 204])},
        'photo.jpg': {name: 'photo.jpg', mimeType: 'image/jpeg', buffer: png(400, 200, [204, 102, 0])},
    };
}

/** The context's public folder as the fleet's config names it (public_files_dir). */
function contextPublicDir(app, contextId) {
    const conf = fs.readFileSync(path.join(app.root, path.basename(app.configFile)), 'utf8');
    const dir = (conf.match(/^public_files_dir\s*=\s*"?([^"\n]+?)"?\s*$/m) || [])[1] || 'public';
    return path.join(path.isAbsolute(dir) ? dir : path.join(app.root, dir), CONTEXT_DIR[app.name], String(contextId));
}

/** 3.5 and older: the older category form stores the picture in the private files folder (files_dir), under
 *  <context folder>/<id>/categories/ (CategoryForm::execute()). */
function legacyCategoriesDir(app, contextId) {
    const conf = fs.readFileSync(path.join(app.root, path.basename(app.configFile)), 'utf8');
    const dir = (conf.match(/^files_dir\s*=\s*"?([^"\n]+?)"?\s*$/m) || [])[1];
    return path.join(path.isAbsolute(dir) ? dir : path.join(app.root, dir), CONTEXT_DIR[app.name], String(contextId), 'categories');
}

/** A category by its English name: {id, path}. */
function category(app, contextId, name) {
    const row = sql(app, `select c.category_id || '|' || c.path from categories c join category_settings s on s.category_id = c.category_id and s.setting_name = 'title' and s.locale = 'en' where c.context_id = ${contextId} and lower(s.setting_value) = lower('${name}')`).trim();
    if (!row) return null;
    const [id, p] = row.split('|');
    return {id: Number(id), path: p};
}

/** The category's stored image (the categories.image column), parsed. */
function storedImage(app, categoryId) {
    const v = sql(app, `select image from categories where category_id = ${categoryId}`).trim();
    try {
        return v ? JSON.parse(v) : null;
    } catch (e) {
        return v;
    }
}

/** The files of one category in the public folder: "<id>-category…". */
function categoryFiles(dir, categoryId) {
    return fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.startsWith(`${categoryId}-category`)).sort() : 'no folder';
}

/** Settings › Journal (Press, Server) › "Categories". */
async function openCategoriesTab(page, app) {
    await page.goto(`/index.php/${app.contextPath}/management/settings/context`);
    await page.locator('#categories-button').click();
    await page.locator('#categories table, #categoriesContainer table').first().waitFor({timeout: T});
    await idle(page);
}

/** main: the row's "More Actions" › "Edit", the Vue "Edit Category" window. Returns the window's locator. */
async function openEditMain(page, app, name) {
    const {CategoriesTab} = require('../../../pages/CategoriesPages.js');
    const tab = new CategoriesTab(page, app.contextPath);
    await tab.goto();
    const win = await tab.openEdit(name);
    await idle(page);
    return win;
}

/** 3.5: the category's name in the list opens the older form. */
async function openEditLegacy(page, app, name) {
    await openCategoriesTab(page, app);
    await page.locator('#categoriesContainer a.pkp_linkaction_editCategory').filter({hasText: new RegExp(`^\\s*${name}\\s*$`, 'i')}).first().click();
    await page.locator('form#categoryForm [name="name[en]"]').waitFor({timeout: T});
    await idle(page);
}

/** The category API's writes (POST, with PUT as an override). */
const isCategoryWrite = (r) => /\/api\/v1\/categories(\/\d+)?(\?|$)/.test(r.url()) && r.request().method() === 'POST';

async function answer(r) {
    let body = null;
    try {
        body = await r.json();
    } catch (e) {
        body = flat(await r.text().catch(() => ''), 300);
    }
    return {status: r.status(), body};
}

/** "Cover Image" › "Upload File" with f, then "Save" (main) or "Upload" then "OK" (3.5). */
async function putPicture(page, app, name, f, {legacy}) {
    if (!legacy) {
        const win = await openEditMain(page, app, name);
        const up = await win.uploadCover(f);
        const saved = await win.save();
        await idle(page);
        await pause(800);
        const notices = (await page.getByRole('status').allInnerTexts().catch(() => [])).map((t) => flat(t)).filter(Boolean);
        return {upload: up.status(), save: await answer(saved), windowOpen: await win.root().isVisible().catch(() => false), notices};
    }
    await openEditLegacy(page, app, name);
    const uploaded = page.waitForResponse((r) => /upload-?[Ii]mage/.test(r.url()) && r.request().method() === 'POST', {timeout: T});
    await page.locator('form#categoryForm #plupload input[type=file]').setInputFiles(f);
    const up = await uploaded;
    await idle(page);
    const saved = page.waitForResponse((r) => /update-?[Cc]ategory/.test(r.url()) && r.request().method() === 'POST', {timeout: T});
    await page.locator('form#categoryForm').getByRole('button', {name: 'OK', exact: true}).click();
    const s = await saved;
    await idle(page);
    await pause(800);
    return {upload: up.status(), save: {status: s.status(), body: flat(await s.text().catch(() => ''), 300)}, windowOpen: await page.locator('form#categoryForm').isVisible().catch(() => false)};
}

/** main: "Edit", change only "Alternate text", "Save". */
async function changeAltText(page, app, name, text) {
    const win = await openEditMain(page, app, name);
    await win.altTextBox().fill(text);
    const saved = await win.save();
    await idle(page);
    return {save: await answer(saved)};
}

/** main: "Edit", "Remove" under "Cover Image", "Save". */
async function removePicture(page, app, name) {
    const win = await openEditMain(page, app, name);
    const remove = win.root().locator('.pkpFormField--uploadImage').getByRole('button', {name: 'Remove', exact: true});
    await remove.click();
    await pause(400);
    const saved = await win.save();
    await idle(page);
    return {save: await answer(saved)};
}

/** The "Edit Category" window's picture preview (main) or the older form's (3.5). */
async function readEditPreview(page, app, name, {legacy}) {
    if (legacy) await openEditLegacy(page, app, name);
    else await openEditMain(page, app, name);
    await pause(1000);
    const scope = legacy ? page.locator('form#categoryForm') : page.getByRole('dialog', {name: 'Edit Category'}).last();
    return scope.locator('img').evaluateAll((els) => els.map((e) => ({src: e.getAttribute('src'), naturalWidth: e.naturalWidth})));
}

/** The category's public page: its picture (the small copy). */
async function readCategoryPage(page, app, catPath) {
    const res = await page.goto(`/index.php/${app.contextPath}/${CATALOG_WORD[app.name]}/category/${catPath}`);
    await idle(page);
    await pause(500);
    const pictures = await page.locator('.about_section .cover img').evaluateAll((els) => els.map((e) => ({src: e.getAttribute('src'), naturalWidth: e.naturalWidth})));
    return {status: res && res.status(), pictures};
}

/** The full-size address, typed: status, type, disposition, size. */
async function readFullSize(page, app, categoryId) {
    const address = `/index.php/${app.contextPath}/${CATALOG_WORD[app.name]}/fullSize?type=category&id=${categoryId}`;
    const r = await page.request.get(address);
    const body = await r.body().catch(() => Buffer.alloc(0));
    return {address, status: r.status(), contentType: r.headers()['content-type'] || null, disposition: r.headers()['content-disposition'] || null, bytes: body.length, isPng: body.slice(0, 4).toString('hex') === '89504e47'};
}

module.exports = {T, pause, flat, png, files, contextPublicDir, legacyCategoriesDir, category, storedImage, categoryFiles, openCategoriesTab, openEditMain, openEditLegacy, putPicture, changeAltText, removePicture, readEditPreview, readCategoryPage, readFullSize};
