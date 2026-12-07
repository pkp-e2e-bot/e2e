// Helpers for walk.js (docs/issues/pkp-lib-13873-role-filter-lists-ended-roles.md).
// Requiring this file runs nothing. The page objects are required inside the
// functions, since they read the app's root when called (patterns.md "Probe kit").
const {idle} = require('../../../probe');

const T = 30_000;

/** Per app: the user whose role ends, that role, a current holder, the merge row, the hosted label. */
const CASE = {
    ojs: {user: 'Stephen Hellier', search: 'Hellier', role: 'Layout Editor', keeps: 'Reviewer', current: 'Graham Cox', hosted: 'Hosted Journals'},
    omp: {user: 'Stephen Hellier', search: 'Hellier', role: 'Layout Editor', keeps: 'External Reviewer', current: 'Graham Cox', hosted: 'Hosted Presses'},
    ops: {user: 'Carlo Corino', search: 'Corino', role: 'Author', keeps: 'Reader', current: 'Diaga Diouf', hosted: 'Hosted Servers'},
};

function flat(text, max) {
    const s = String(text || '').replace(/\s+/g, ' ').trim();
    return max ? s.slice(0, max) : s;
}

function rel(url) {
    return url.replace(/^https?:\/\/[^/]+/, '');
}

function pages() {
    return require('../../../pages/UsersManagementPages.js');
}

/** Settings › Users & Roles, then the search box; returns the list page object. */
async function openUsersList(app, page, search) {
    const {UsersListPage} = pages();
    const list = new UsersListPage(page, app.contextPath);
    await list.goto();
    await idle(page);
    if (search) {
        await list.search(search);
        await idle(page);
    }
    return list;
}

/** The rows of the Users & Roles list: name and roles cell. */
async function listRows(list) {
    const rows = list.rows();
    const n = await rows.count();
    const out = [];
    for (let i = 0; i < n; i++) {
        const cells = rows.nth(i).getByRole('cell');
        if ((await cells.count()) < 3) {
            out.push({text: flat(await rows.nth(i).innerText(), 120)});
            continue;
        }
        out.push({name: flat(await cells.nth(0).innerText()), roles: (await cells.nth(2).innerText()).split('\n').map((s) => s.trim()).filter(Boolean)});
    }
    return out;
}

/** A row's "…" menu, then one of its actions. */
async function rowAction(list, name, label) {
    await list.chooseAction(list.row(name).first(), label);
}

/**
 * On the user's roles page: "Remove Role" on the role's row, then the dialog's own
 * "Remove Role". Returns the dialog's text and the request's answer.
 */
async function removeRole(page, role) {
    await page.waitForURL(/management\/settings\/user\/\d+/, {timeout: T});
    await idle(page);
    const row = page.locator('tr').filter({has: page.getByRole('cell', {name: role, exact: true})})
        .filter({has: page.getByRole('button', {name: 'Remove Role', exact: true})}).first();
    await row.getByRole('button', {name: 'Remove Role', exact: true}).click();
    const dialog = page.getByRole('dialog').filter({has: page.getByRole('button', {name: 'Remove Role', exact: true})}).last();
    await dialog.waitFor({timeout: T});
    const dialogText = flat(await dialog.innerText(), 600);
    const answer = page.waitForResponse((r) => /\/endRole\//.test(r.url()), {timeout: T});
    await dialog.getByRole('button', {name: 'Remove Role', exact: true}).click();
    const r = await answer;
    await idle(page);
    const rows = await page.locator('tr').filter({has: page.getByRole('cell')}).evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
    return {dialogText, request: `${r.request().method()} ${rel(r.url())}`, status: r.status(), rolesTableRows: rows};
}

/** A legacy users grid: choose a role in the filter, press "Search"; returns the role list offered and the rows. */
async function filterGridByRole(page, grid, role) {
    await grid.openSearchForm();
    const options = (await grid.roleSelect.locator('option').allInnerTexts()).map((s) => flat(s));
    await grid.roleSelect.selectOption({label: role});
    const answer = page.waitForResponse((r) => /fetch-grid/.test(r.url()), {timeout: T});
    await grid.searchButton.click();
    const r = await answer;
    await idle(page);
    const rows = [];
    const n = await grid.rows().count();
    for (let i = 0; i < n; i++) {
        const cells = (await grid.rows().nth(i).locator('td').allInnerTexts()).map((c) => flat(c).replace(/^Settings\s*/, ''));
        rows.push(cells);
    }
    return {roleOptions: options, chosen: await grid.selectedRole(), request: `${r.request().method()} ${rel(r.url()).slice(0, 200)}`, status: r.status(), rows, paging: await grid.pagingLine().catch(() => null)};
}

/** The rows' "First name Last name" from a grid read (Given Name, Family Name cells). */
function gridNames(read) {
    return (read.rows || []).map((c) => `${c[0]} ${c[1]}`.trim());
}

/** Signed out or in, a public page's text: the names a masthead or history page lists. */
async function publicPage(app, page, path) {
    const resp = await page.goto(app.url(`/index.php/${app.contextPath}${path}`));
    await idle(page);
    const main = page.locator('main, .page, body').first();
    return {status: resp && resp.status(), url: rel(page.url()), text: flat(await main.innerText(), 3000)};
}

/** How many submissions a user is assigned to in the context (read for Evidence, not a step). */
function assignedCount(app, username) {
    const {sql} = require('../../../probe');
    return sql(app, `select count(distinct sa.submission_id) from stage_assignments sa join users u on u.user_id = sa.user_id where u.username = '${username}'`);
}

/**
 * Dashboard › "Active submissions" › "Filters": type into the "Assigned To" field, read what it
 * offers; when `name` is offered, pick it, press "Apply Filters" and read the list's heading.
 */
async function dashboardAssignedTo(app, page, typed, name) {
    const {EditorialDashboardPage} = require('../../../pages/EditorialDashboardPage.js');
    const dashboard = new EditorialDashboardPage(page, app.contextPath);
    await dashboard.gotoView('active');
    await idle(page);
    await dashboard.openFilters();
    const field = dashboard.filtersModal().getByRole('combobox', {name: /Assigned To/i}).first();
    const label = L_flat(await field.getAttribute('aria-label').catch(() => null));
    await field.click();
    await field.pressSequentially(typed, {delay: 25});
    await page.waitForResponse((r) => /\/api\/v1\/users\?/.test(r.url()), {timeout: T}).catch(() => null);
    await idle(page);
    await page.waitForTimeout(800);
    const options = (await page.locator('[role="listbox"]:visible [role="option"]').allInnerTexts()).map((x) => flat(x));
    const out = {label, offered: options};
    if (options.some((o) => o.includes(name))) {
        await page.locator('[role="listbox"]:visible [role="option"]').filter({hasText: name}).first().click();
        await dashboard.applyFilters();
        await idle(page);
        out.afterApply = flat(await page.locator('#app-main h1, #app-main h2').first().innerText().catch(() => ''), 200);
        out.rows = await page.locator('#app-main table tbody tr').count();
    }
    return out;
}

function L_flat(x) { return flat(x || ''); }

module.exports = {assignedCount, dashboardAssignedTo,CASE, T, flat, rel, openUsersList, listRows, rowAction, removeRole, filterGridByRole, gridNames, publicPage, pages};
