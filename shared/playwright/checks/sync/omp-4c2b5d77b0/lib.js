// Helpers of walk.js (issue report docs/issues/2026-09-25-omp-series-page-blank.md, spec U17 OMP9).
// Requiring this file runs nothing. Every helper presses what a person presses or opens an address:
// the series table and window (Settings › Press › "Series"), a published book's workflow (Unpublish,
// "Catalog Entry", Publish; copied from ../../issues/one-item-reads-1-items/lib.js so this folder stays
// self-contained) and the public pages a visitor opens.
const path = require('path');
const {idle} = require('../../../probe');

const T = 30_000;
const CTX = 'publicknowledge';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 1500) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const rel = (u) => (u ? String(u).replace(/^https?:\/\/[^/]+/, '') : u);
const controls = (page) => page.locator('[data-cy="workflow-controls-right"]');
const lang = (app) => (app.line && /3_[34]/.test(app.line) ? '' : '/en');

/** The dataset's series and books the Steps use (OMP, main and 3.5). */
const SERIES = {title: 'Psychology', path: 'psy'};
const BOMB = {sid: 5, title: 'Bomb Canada and Other Unkind Remarks in the American Media'};
const BRICKS = {sid: 14, title: 'From Bricks to Brains: The Embodied Cognitive Science of LEGO Robots'};
const VALUES = {description: 'Studies of mind and behaviour.', onlineIssn: '0378-5955', printIssn: '2049-3630', bombDate: '2020-01-10'};

/** The series table of Settings › Press (the suite's page object, required inside forEachApp). */
function seriesTab(page, app) {
    const {SectionsTab} = require(path.join(__dirname, '..', '..', '..', 'pages', 'SectionsPages.js'));
    return new SectionsTab(page, CTX, {tab: 'Series', addLabel: 'Add Series'});
}

/** The series window's fields as the form holds them (the reopened window shows what was saved). */
async function readSeriesWindow(page) {
    return page.evaluate(() => {
        const f = document.querySelector('form#seriesForm');
        if (!f) return null;
        const t = (s) => (s || '').replace(/\s+/g, ' ').trim();
        const v = (n) => {
            const e = f.querySelector(`[name="${n}"]`);
            if (!e) return null;
            if (e.tagName === 'SELECT') return t(e.options[e.selectedIndex] && e.options[e.selectedIndex].text);
            if (e.tagName === 'TEXTAREA' && window.tinymce && window.tinymce.get(e.id)) return t(window.tinymce.get(e.id).getContent());
            return e.value;
        };
        return {
            title: v('title[en]'), prefix: v('prefix[en]'), description: v('description[en]'), onlineIssn: v('onlineIssn'),
            printIssn: v('printIssn'), sortOption: v('sortOption'), path: v('path'),
            images: [...f.querySelectorAll('img')].map((i) => ({alt: i.alt, src: rel(i.getAttribute('src'))})),
            errors: [...f.querySelectorAll('label.error')].filter((e) => e.offsetParent).map((e) => t(e.innerText)),
        };
        function rel(u) { return (u || '').replace(/^https?:\/\/[^/]+/, ''); }
    });
}

/** Choose `file` in the series window's "Cover Image" and wait for the upload's answer. */
async function uploadCover(page, file) {
    const input = page.locator('form#seriesForm input[type=file]').first();
    const w = page.waitForResponse((r) => /upload/i.test(r.url()) && r.request().method() === 'POST', {timeout: T}).catch(() => null);
    await input.setInputFiles(file);
    const r = await w;
    await idle(page).catch(() => {});
    await sleep(1000);
    return r ? r.status() : null;
}

/** The workflow of a submission from the editorial dashboard. */
async function openWorkflow(page, app, sid) {
    await page.goto(app.url(`/index.php/${CTX}${lang(app)}/dashboard/editorial?workflowSubmissionId=${sid}`));
    await idle(page).catch(() => {});
    await controls(page).waitFor({timeout: T});
    await sleep(1500);
}

/** "Unpublish", confirmed. Returns the request's status. */
async function unpublish(page) {
    await controls(page).getByRole('button', {name: /^Unpublish$/}).first().click();
    const win = page.getByRole('dialog').filter({hasText: /Are you sure you don't want this to be/}).last();
    await win.waitFor({timeout: T});
    const w = page.waitForResponse((x) => /\/unpublish/.test(x.url()) && x.request().method() !== 'GET', {timeout: T}).catch(() => null);
    await win.getByRole('button', {name: /^Unpublish$/}).last().click();
    const r = await w;
    await controls(page).getByRole('button', {name: /^(Publish|Schedule For Publication)$/}).first().waitFor({timeout: T}).catch(() => {});
    await idle(page).catch(() => {});
    await sleep(800);
    return r ? r.status() : null;
}

/** Publication › "Catalog Entry" in the side menu; returns whether its "Series" list is there. */
async function openCatalogEntry(page) {
    const link = page.getByRole('link', {name: 'Catalog Entry', exact: true}).first();
    if (!(await link.isVisible().catch(() => false))) {
        const group = page.getByRole('link', {name: 'Publication', exact: true}).first();
        if (await group.isVisible().catch(() => false)) await group.click().catch(() => {});
        await sleep(300);
    }
    await link.click();
    await idle(page).catch(() => {});
    await sleep(1500);
    return seriesSelect(page).isVisible().catch(() => false);
}

/** The "Series" list of the Catalog Entry form. */
function seriesSelect(page) {
    return page.locator('select[name="seriesId"]').first();
}

/**
 * On the open Catalog Entry form: "Series" `seriesTitle`, "Date Published" `date`, "Save". After
 * "Unpublish" the open form may still be greyed out; a person reloads the page and opens it again,
 * which is recorded.
 */
async function placeInSeries(page, app, sid, seriesTitle, date) {
    const out = {opened: await openCatalogEntry(page)};
    if (await seriesSelect(page).isDisabled().catch(() => true)) {
        out.reloaded = true;
        await page.reload();
        await idle(page).catch(() => {});
        await controls(page).waitFor({timeout: T});
        await sleep(1500);
        out.reopened = await openCatalogEntry(page);
    }
    out.optionsOffered = (await seriesSelect(page).locator('option').allInnerTexts()).map((x) => flat(x, 80));
    await seriesSelect(page).selectOption({label: seriesTitle});
    const dateBox = page.locator('input[name="datePublished"]').first();
    out.dateBefore = await dateBox.inputValue().catch(() => null);
    await dateBox.fill(date);
    await dateBox.press('Tab').catch(() => {});
    const form = seriesSelect(page).locator('xpath=ancestor::form[1]');
    const w = page.waitForResponse((r) => /\/publications\/\d+/.test(r.url()) && r.request().method() === 'POST', {timeout: T}).catch(() => null);
    await form.getByRole('button', {name: 'Save', exact: true}).first().click();
    const r = await w;
    out.saveStatus = r ? r.status() : null;
    await idle(page).catch(() => {});
    await sleep(800);
    out.formErrors = (await form.locator('.pkpFormFieldError, [class*="error"]:visible').allInnerTexts().catch(() => [])).map((x) => flat(x, 200)).filter(Boolean);
    return out;
}

/** "Publish", through "Review Publishing Details" when it opens, confirmed. */
async function publish(page) {
    const out = {};
    const button = controls(page).getByRole('button', {name: /^(Schedule For Publication|Publish)$/}).first();
    await button.waitFor({state: 'visible', timeout: T});
    out.button = flat(await button.innerText(), 60);
    await button.click();
    const pnl = page.locator('[data-cy="active-modal"], [role=dialog]').filter({hasText: 'Review Publishing Details'}).last();
    const confirm = page.getByRole('dialog').filter({hasText: /Are you sure you want to/}).last();
    out.opened = await Promise.race([
        pnl.getByRole('button', {name: 'Confirm', exact: true}).waitFor({state: 'visible', timeout: 15_000}).then(() => 'panel'),
        confirm.waitFor({state: 'visible', timeout: 15_000}).then(() => 'confirm'),
    ]).catch(() => null);
    await idle(page).catch(() => {});
    await sleep(2500);
    if (out.opened === 'panel') {
        out.panel = flat(await pnl.innerText().catch(() => null), 600);
        await pnl.getByRole('button', {name: 'Confirm', exact: true}).click();
        await confirm.waitFor({state: 'visible', timeout: T});
        await idle(page).catch(() => {});
        await sleep(800);
    }
    out.confirmText = flat(await confirm.innerText().catch(() => null), 300);
    const w = page.waitForResponse((r) => /\/publications\/\d+\/publish/.test(r.url()) && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
    await confirm.getByRole('button', {name: /^(Publish|Schedule For Publication)$/}).last().click();
    const r = await w;
    out.status = r ? r.status() : null;
    await controls(page).getByRole('button', {name: /^(Unpublish|Unschedule)$/}).first().waitFor({timeout: T}).catch(() => {});
    await idle(page).catch(() => {});
    out.after = flat(await controls(page).innerText().catch(() => null), 200);
    return out;
}

/** A public series page as a visitor reads it: every place a series field shows, and the books in order. */
async function readSeriesPage(page, app, seriesPath) {
    const r = await page.goto(app.url(`/index.php/${CTX}${lang(app)}/catalog/series/${seriesPath}`));
    await idle(page).catch(() => {});
    const facts = await page.evaluate(() => {
        const t = (s) => (s || '').replace(/\s+/g, ' ').trim();
        const q = (s) => document.querySelector(s);
        const img = q('.about_section .cover img');
        return {
            tabTitle: document.title,
            pageClass: (q('.page') || {}).className || null,
            h1: q('.page h1') ? JSON.stringify(q('.page h1').textContent) : null,
            trail: [...document.querySelectorAll('.cmp_breadcrumbs li')].map((li) => t(li.innerText)),
            trailCurrent: q('.cmp_breadcrumbs .current') ? JSON.stringify(q('.cmp_breadcrumbs .current').textContent.replace(/\s+/g, ' ')) : null,
            count: q('.monograph_count') ? t(q('.monograph_count').innerText) : null,
            cover: img ? {alt: JSON.stringify(img.getAttribute('alt')), src: (img.getAttribute('src') || '').replace(/^https?:\/\/[^/]+/, ''), loaded: img.complete && img.naturalWidth > 0} : null,
            description: q('.about_section .description') ? t(q('.about_section .description').innerText) : null,
            onlineIssn: q('.onlineISSN') ? t(q('.onlineISSN').innerText) : null,
            printIssn: q('.printISSN') ? t(q('.printISSN').innerText) : null,
            listHeadings: [...document.querySelectorAll('.page h2')].map((h) => t(h.innerText)),
            books: [...document.querySelectorAll('.obj_monograph_summary .title')].map((e) => t(e.innerText)),
            mainText: t((q('.page') || document.body).innerText).slice(0, 1500),
        };
    });
    return {status: r ? r.status() : null, url: rel(page.url()), ...facts};
}

/** A book's page: its "Series" item (the name, the link, the ISSNs). */
async function readBookSeries(page, app, sid) {
    const r = await page.goto(app.url(`/index.php/${CTX}${lang(app)}/catalog/book/${sid}`));
    await idle(page).catch(() => {});
    const facts = await page.evaluate(() => {
        const t = (s) => (s || '').replace(/\s+/g, ' ').trim();
        const item = document.querySelector('.item.series');
        return {
            item: item ? t(item.innerText) : null,
            links: item ? [...item.querySelectorAll('a')].map((a) => ({text: t(a.innerText), href: (a.getAttribute('href') || '').replace(/^https?:\/\/[^/]+/, '')})) : [],
        };
    });
    return {status: r ? r.status() : null, ...facts};
}

module.exports = {T, CTX, sleep, flat, rel, lang, SERIES, BOMB, BRICKS, VALUES, seriesTab, readSeriesWindow, uploadCover, openWorkflow, unpublish, openCatalogEntry, placeInSeries, publish, readSeriesPage, readBookSeries};
