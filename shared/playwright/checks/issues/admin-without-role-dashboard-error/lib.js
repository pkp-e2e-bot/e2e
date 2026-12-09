// Helpers of walk.js (U08 A22, pkp/pkp-lib#13386). Requiring this file runs nothing. Every helper presses what a
// person presses or opens a side-menu entry's own address; nothing writes to the database.
const {idle, screen} = require('../../../probe');

const T = 30_000;
const flat = (s) => (s || '').replace(/\s+/g, ' ').trim();
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** Per app: the manager role `admin` holds in the dataset, and an author account for the neighbour. */
const CASES = {
    ojs: {managerRole: 'Journal manager', author: 'ccorino', search: 'Signalling'},
    omp: {managerRole: 'Press manager', author: 'aclark', search: 'Survival'},
    ops: {managerRole: 'Preprint Server manager', author: 'ccorino', search: 'lactation'},
};

/** The side menu as shown: every entry's label and address (closed groups' entries included). */
async function sideMenu(page) {
    const nav = page.locator('#app-nav');
    if (!(await nav.count())) return {shown: false, entries: []};
    const entries = await nav.locator('a, button, input').evaluateAll((els) =>
        els
            .map((e) => ({
                tag: e.tagName.toLowerCase(),
                text: (e.innerText || e.getAttribute('aria-label') || e.getAttribute('placeholder') || '').replace(/\s+/g, ' ').trim(),
                href: e.getAttribute('href') || null,
            }))
            .filter((e) => e.text || e.href)
    );
    return {shown: true, text: flat(await nav.innerText()), entries};
}

/**
 * Open an editorial page at `url` and read it: the page's status, the side menu, the count
 * request's answer, and an "Error" window when one opens (its text, then closed with "OK").
 */
async function readPage(page, url, name) {
    const counts = [];
    const onResponse = async (r) => {
        if (/\/_submissions\/viewsCount/.test(r.url())) {
            counts.push({status: r.status(), query: decodeURIComponent(r.url().split('?')[1] || ''), body: (await r.text().catch(() => '')).slice(0, 300)});
        }
    };
    page.on('response', onResponse);
    const response = await page.goto(url);
    await idle(page);
    await pause(1500); // the side menu's count request fires on mount; its window follows the answer
    await idle(page);
    const out = {url: page.url(), status: response ? response.status() : null};
    const err = page.getByRole('dialog').filter({hasText: /^\s*Error/});
    out.errorWindow = (await err.count()) ? flat(await err.first().innerText()) : null;
    out.screen = await screen(page);
    out.menu = await sideMenu(page);
    out.heading = flat(await page.locator('main h1').first().innerText({timeout: 2000}).catch(() => ''));
    out.denied = /The current role does not have access to this operation\./.test(out.screen.text?.main || '');
    if (out.errorWindow) {
        const ok = err.first().getByRole('button', {name: 'OK', exact: true});
        if (await ok.count()) await ok.click();
        await pause(600);
    }
    page.off('response', onResponse);
    out.viewsCount = counts;
    out.name = name;
    return out;
}

/** Profile › "Roles": tick the context's "Reader" and "Save"; returns the box's state after the save. */
async function tickReader(page, app) {
    await page.goto(app.url(`/index.php/${app.contextPath}/en/user/profile`));
    await idle(page);
    await page.getByRole('link', {name: 'Roles', exact: true}).click();
    const form = page.locator('#rolesForm');
    await form.waitFor({timeout: T});
    await idle(page);
    const box = form.getByLabel('Reader', {exact: true});
    const before = await box.isChecked();
    if (!before) await box.check();
    const saved = page.waitForResponse((r) => /save-roles/.test(r.url()), {timeout: T});
    await form.getByRole('button', {name: 'Save', exact: true}).click();
    const r = await saved;
    await idle(page);
    await pause(500);
    return {before, status: r.status(), after: await box.isChecked()};
}

/**
 * On the open page, type `phrase` in the side menu's "Search submissions" box and press Enter
 * (main only; 3.5 has no box). Records the answers of the submission-list requests the search
 * starts, and an "Error" window when one opens (its text, then closed with "OK"). A missing box
 * is recorded, not thrown.
 */
async function searchMenu(page, phrase) {
    const box = page.locator('#app-nav input[type="search"]').first();
    if (!(await box.count())) return {box: false};
    if (!(await box.isVisible().catch(() => false))) {
        // the box sits in the "Editor Dashboard" group, closed: press the group first
        await page.locator('#app-nav').getByRole('link', {name: 'Editor Dashboard', exact: true}).first().click().catch(() => {});
        await pause(600);
    }
    if (!(await box.isVisible().catch(() => false))) return {box: 'not visible'};
    const apis = [];
    const onResponse = async (r) => {
        if (/\/_?submissions(\/assigned)?\?/.test(r.url()) || /\/_submissions\/(assigned|viewsCount)/.test(r.url())) {
            apis.push({status: r.status(), path: r.url().replace(/.*index\.php/, ''), body: (await r.text().catch(() => '')).slice(0, 300)});
        }
    };
    page.on('response', onResponse);
    await box.fill(phrase);
    await box.press('Enter');
    await idle(page);
    await pause(1500);
    await idle(page);
    const out = {box: true, url: page.url()};
    const err = page.getByRole('dialog').filter({hasText: /^\s*Error/});
    out.errorWindow = (await err.count()) ? flat(await err.first().innerText()) : null;
    out.screen = await screen(page);
    out.heading = flat(await page.locator('main h1, main h2').first().innerText({timeout: 2000}).catch(() => ''));
    if (out.errorWindow) {
        const ok = err.first().getByRole('button', {name: 'OK', exact: true});
        if (await ok.count()) await ok.click();
        await pause(600);
    }
    page.off('response', onResponse);
    out.apis = apis;
    return out;
}

// The next four helpers are copies of those in ../remove-user-upcoming-role-error/lib.js, kept
// here so this folder stands alone.

/** Settings > Users & Roles > "Users", opened, with the list's page object. */
async function openList(page, app) {
    const {UsersListPage} = require('../../../pages/UsersManagementPages.js');
    const list = new UsersListPage(page, app.contextPath);
    await list.goto();
    await idle(page);
    return list;
}

/** Type `phrase` in the list's search box, press Enter, and return the row holding `address`. */
async function findRow(page, list, phrase, address) {
    await list.search(phrase);
    await idle(page);
    const row = list.row(address).first();
    await row.waitFor({timeout: T});
    return row;
}

/** The roles page ("…" › "Edit"): each role row's text. */
async function rolesPage(page, list, row) {
    await list.chooseAction(row, 'Edit');
    await page.waitForURL(/management\/settings\/user\/\d+/, {timeout: T});
    await idle(page);
    await pause(800);
    return roleRows(page);
}

async function roleRows(page) {
    return page
        .locator('tr')
        .filter({has: page.getByRole('cell')})
        .evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()).filter((t) => /\d{4}-\d{2}-\d{2}|---/.test(t)))
        .catch(() => []);
}

/**
 * On the roles page, "Remove Role" on the row naming `role`, and the dialog it opens: when it
 * offers "Remove Role", press it and wait for the request's answer. Returns the dialog's text,
 * the request's status and the rows after a reload.
 */
async function removeRole(page, role) {
    const out = {};
    const row = page.locator('tr').filter({hasText: role}).filter({has: page.getByRole('button', {name: /Remove Role/})}).first();
    if (!(await row.count())) return {offered: false};
    out.offered = true;
    await row.getByRole('button', {name: /Remove Role/}).click();
    const dlg = page.getByRole('dialog').filter({hasText: /\S/}).last();
    await dlg.waitFor({timeout: T});
    out.dialog = flat(await dlg.innerText());
    const confirm = dlg.getByRole('button', {name: /^Remove Role$/});
    if (await confirm.count()) {
        const answer = page.waitForResponse((r) => /endRole/.test(r.url()), {timeout: T}).catch(() => null);
        await confirm.click();
        const r = await answer;
        out.status = r ? r.status() : null;
        out.answer = r ? await r.json().catch(() => null) : null;
        await idle(page);
        await pause(800);
    } else {
        const close = dlg.getByRole('button', {name: /Close|OK/});
        if (await close.count()) await close.first().click();
        await pause(500);
    }
    await page.reload();
    await idle(page);
    await pause(800);
    out.rowsAfterReload = await roleRows(page);
    return out;
}

module.exports = {T, CASES, flat, pause, sideMenu, readPage, tickReader, searchMenu, openList, findRow, rolesPage, roleRows, removeRole};
