// Helpers for walk.js (issue report pkp-lib-12963). Requiring this file runs nothing.
// The "Languages" tab's grid helpers are adapted from the U57 claim checks
// (shared/playwright/checks/U57/K1/k1.js, K2/k2.js).
const {idle} = require('../../../probe');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A cell's control on the "Website Languages" grid ("contextPrimary", "uiLocale", "formLocale"). */
const cellSel = (code, col) => `#languageGridContainer input[id^="select-cell-${code}-${col}"]`;

/** Open Settings › Website › "Setup" › "Languages" and wait for its grid. */
async function openLanguages(page, url) {
    await page.goto(url);
    await idle(page).catch(() => {});
    const setup = page.locator('#setup-button').first();
    if (await setup.count()) {
        if ((await setup.getAttribute('aria-selected').catch(() => null)) !== 'true') await setup.click().catch(() => {});
    }
    const tab = page.locator('#languages-button').filter({visible: true}).first();
    if (await tab.count()) await tab.click().catch(() => {});
    await page.locator('#languageGridContainer .pkp_controllers_grid').first().waitFor({timeout: 20000});
    await idle(page).catch(() => {});
    await sleep(400);
}

/** The "Website Languages" rows: [{code, primary, ui, forms}]. */
async function readLanguageRows(page) {
    return page.locator('#languageGridContainer input[id^="select-cell-"]').evaluateAll((boxes) => {
        const rows = {};
        for (const b of boxes) {
            const m = b.id.match(/^select-cell-(.+?)-(contextPrimary|uiLocale|formLocale)/);
            if (!m) continue;
            rows[m[1]] = rows[m[1]] || {code: m[1]};
            rows[m[1]][m[2]] = b.checked;
        }
        return Object.values(rows);
    });
}

/**
 * Press the "Primary locale" radio of a row and wait for the grid's answer.
 * Returns {status, notices} (the page notices that appeared).
 */
async function pressPrimary(page, code) {
    const box = page.locator(cellSel(code, 'contextPrimary')).first();
    const answered = page.waitForResponse((r) => r.request().method() === 'POST' && /languages/.test(r.url()), {timeout: 20000});
    await box.click();
    const r = await answered;
    await idle(page).catch(() => {});
    await sleep(1000);
    const notices = await page
        .locator('.ui-pnotify, [class*="pnotify"], .pkpNotification, [role="alert"]')
        .evaluateAll((es) => es.map((e) => (e.innerText || '').trim()).filter(Boolean))
        .catch(() => []);
    return {status: r.status(), notices: [...new Set(notices)]};
}

/**
 * Read the "Masthead" form's "Journal Title" and "Journal Initials" boxes in every
 * language: shows each language's boxes by pressing its button above the form.
 * Returns {primaryShown, name: {locale: value}, acronym: {locale: value}, required}.
 */
async function readMasthead(form) {
    const page = form.page;
    const read = () =>
        form.form.locator('[id^="masthead-name-control"], [id^="masthead-acronym-control"]').evaluateAll((bs) =>
            bs.map((b) => ({id: b.id, value: /** @type {HTMLInputElement} */ (b).value, visible: !!b.getClientRects().length}))
        );
    const first = await read();
    const buttons = form.form.locator('.pkpFormLocales__locale');
    const n = await buttons.count();
    const pressed = [];
    for (let i = 0; i < n; i++) {
        const b = buttons.nth(i);
        if (!(await b.isVisible().catch(() => false))) continue;
        pressed.push((await b.innerText()).trim());
        await b.click().catch(() => {});
        await sleep(300);
    }
    const all = [...first, ...(await read())];
    const out = {shownFirst: first.filter((b) => b.visible).map((b) => b.id), languageButtons: pressed, name: {}, acronym: {}};
    for (const b of all) {
        const m = b.id.match(/^masthead-(name|acronym)-control-(.+)$/);
        if (m) out[m[1]][m[2]] = b.value;
    }
    out.requiredLabels = await form.form
        .locator('label, legend')
        .filter({hasText: /Journal Title|Journal Initials|Press Name|Press Initials|Server Title|Server Initials/})
        .evaluateAll((ls) => ls.filter((l) => l.getClientRects().length).map((l) => l.innerText.replace(/\s+/g, ' ').trim()))
        .catch(() => []);
    return out;
}

module.exports = {cellSel, openLanguages, readLanguageRows, pressPrimary, readMasthead, sleep};
