// Helpers of walk.js (issue report docs/issues/pkp-lib-13592-deleted-galley-doi-stays-taken.md).
// Requiring this file runs nothing. Copied, so this folder stands alone:
// stepper from checks/issues/datacite-remote-galley-export-deposit-fails/lib.js;
// createVersion and readVersionsWindow from checks/issues/minor-version-new-galley-dois/lib.js;
// openFormats from checks/issues/galley-format-moves-in-list-when-saved/lib.js.
const path = require('path');
const {expect} = require('@playwright/test');
const {record, shot, idle, serverLog} = require('../../../probe');

const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 400) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));

/** Every legacy and API call the page makes, with the body of the DOI ones and of every refusal. */
function traffic(page) {
    const seen = [];
    page.on('response', async (r) => {
        const u = r.url();
        if (!/\$\$\$call\$\$\$|\/api\/v1\//.test(u)) return;
        const e = {method: r.request().method(), status: r.status(), url: u.replace(/^https?:\/\/[^/]+/, '')};
        if (r.request().method() !== 'GET' && (/\/dois/.test(u) || r.status() >= 400)) e.body = flat(await r.text().catch(() => ''), 600);
        seen.push(e);
    });
    return {since: (n) => seen.slice(n), get n() { return seen.length; }};
}

/**
 * step(id, fn): runs one numbered step, records what fn returns plus the step's page errors, browser
 * dialogs, non-GET requests (DOI answers with their bodies), server-log error lines and the page notices
 * (DoisPages' recordNotices) into out.steps[id]; a throw is recorded, not raised.
 */
function stepper(app, page, name, out) {
    let cur = 'start';
    const errors = [];
    const dialogs = [];
    page.on('pageerror', (e) => errors.push({step: cur, kind: 'pageerror', text: flat(e.message)}));
    page.on('console', (m) => { if (m.type() === 'error') errors.push({step: cur, kind: 'console', text: flat(m.text())}); });
    page.on('dialog', async (d) => { dialogs.push({step: cur, type: d.type(), message: flat(d.message())}); await d.accept().catch(() => {}); });
    const tr = traffic(page);
    const slog = serverLog(app);
    const step = async (id, fn) => {
        cur = id;
        const e0 = errors.length, d0 = dialogs.length, t0 = tr.n, l0 = slog.mark();
        try {
            out.steps[id] = await fn();
        } catch (e) {
            out.steps[id] = {error: flat(e.message, 700)};
            console.log(`[${id} FAILED]`, flat(e.message, 300));
            await shot(page, `${name}-fail-${id}`).catch(() => {});
        }
        await sleep(800);
        out.steps[id] = {...out.steps[id], errors: errors.slice(e0), dialogs: dialogs.slice(d0),
            requests: tr.since(t0).filter((r) => r.method !== 'GET' || r.status >= 400),
            serverLog: slog.since(l0).slice(0, 12),
            notices: await page.evaluate(() => [...(window.__doiNotices || [])]).catch(() => [])};
        await page.evaluate(() => { if (window.__doiNotices) window.__doiNotices.length = 0; }).catch(() => {});
        record(name, out);
        console.log(`[step] ${app.name} ${id}: ${flat(JSON.stringify(out.steps[id]), 900)}`);
        return out.steps[id];
    };
    return {step};
}

/**
 * "Create New Version" on the open workflow, "Revision Significance" chosen by label; returns
 * {status, id, version, selects} from the window and the version request's answer.
 */
async function createVersion(page, frame, significance) {
    const item = await frame.revealPublicationEntry('Create New Version');
    await frame.expectVersionLoaded().catch(() => {});
    await item.click();
    const dialog = page.getByRole('dialog').filter({has: page.locator('select[name="versionIsMinor"]')}).last();
    await expect(dialog.locator('select[name="versionIsMinor"]')).toBeVisible({timeout: T});
    const out = {};
    out.selects = await dialog
        .locator('select')
        .evaluateAll((ss) => ss.map((s) => ({name: s.name, value: s.value, options: [...s.options].map((o) => o.text.trim())})));
    await dialog.getByLabel('Revision Significance').selectOption({label: significance});
    const created = page.waitForResponse((r) => /\/publications\/\d+\/version/.test(r.url()) && r.request().method() === 'POST', {timeout: T});
    await dialog.getByRole('button', {name: 'Confirm', exact: true}).click();
    const r = await created;
    out.status = r.status();
    if (r.ok()) {
        const j = await r.json();
        out.id = j.id;
        out.version = `${j.versionStage} ${j.versionMajor}.${j.versionMinor}`;
    }
    await expect(dialog).toHaveCount(0, {timeout: T});
    return out;
}

/** The "View all" window's blocks: [{heading, rows: [{type, doi, badge}]}], or null when not offered. */
async function readVersionsWindow(page, dois, id) {
    const row = dois.row(id);
    if (!(await dois.viewAllButton(row).count())) return null;
    await dois.openVersionsWindow(row);
    const blocks = await dois
        .versionsWindow()
        .locator('.doiListItem__versionContainer')
        .evaluateAll((cs) =>
            cs.map((c) => ({
                heading: (c.querySelector(':scope > a')?.textContent || '').replace(/\s+/g, ' ').trim(),
                rows: [...c.querySelectorAll('tbody tr')].map((tr) => ({
                    type: (tr.querySelector('td label')?.textContent || '').replace(/\s+/g, ' ').trim(),
                    doi: /** @type {HTMLInputElement|null} */ (tr.querySelector('input[type="text"]'))?.value ?? null,
                    badge: (tr.querySelector('.doiListItem__itemMetadata--badge')?.textContent || '').replace(/\s+/g, ' ').trim(),
                })),
            }))
        );
    await dois.closeVersionsWindow();
    return blocks;
}

/**
 * The workflow of `submissionId` › Publication › "Publication Formats" (on 3.5 the menu has no
 * version nodes: its own menu key, else the side menu's link). OMP only.
 */
async function openFormats(page, app, submissionId, publicationId) {
    const {PublicationFormatsPage} = require(path.join(app.suiteDir, 'pages', 'PublicationFormatPages.js'));
    const formats = new PublicationFormatsPage(page, app.contextPath);
    const key = app.line === 'stable-3_5_0' ? 'publication_publicationFormats' : `publication_${publicationId}_publicationFormats`;
    await formats.frame.gotoEditorial(submissionId, {menuKey: key});
    try {
        await formats.expectLoaded();
    } catch (e) {
        await formats.frame.dialog().getByRole('link', {name: 'Publication Formats', exact: true}).first().click();
        await formats.expectLoaded();
    }
    await idle(page);
    return formats;
}

module.exports = {T, sleep, flat, stepper, createVersion, readVersionsWindow, openFormats};
