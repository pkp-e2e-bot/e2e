// Helpers of walk.js (issue report docs/issues/U13-A5-author-view-submission-access-denied.md).
// Requiring this file runs nothing. Every helper drives the screens a person uses.
const {idle, screen, record} = require('../../../probe');

const T = 30_000;
const flat = (s, n = 400) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rel = (u) => String(u).replace(/^https?:\/\/[^/]+/, '');
const oldLine = (app) => !!(app.line && /3_[34]/.test(app.line));
const L = (app) => (oldLine(app) ? '' : '/en');
const DENIED = 'The current role does not have access to this operation.';
const HOSTED = {ojs: 'Hosted Journals', omp: 'Hosted Presses', ops: 'Hosted Servers'};

/**
 * As the site administrator: Administration › "Hosted Journals" (Presses, Servers), the
 * context's arrow › "Settings wizard", tab "Users", search the username, "Edit User",
 * tick the role, "OK". (Copied from ../assistant-add-reviewer-search-refused/lib.js.)
 */
async function giveRoleAsAdmin(page, app, {username, role}) {
    const {HostedContextsPage, UserDetailsWindow} = require('../../../pages/UsersManagementPages.js');
    const hosted = new HostedContextsPage(page, {hostedLabel: HOSTED[app.name]});
    await hosted.gotoFromAdministration();
    await hosted.openSettingsWizard(app.contextPath);
    const grid = await hosted.openWizardTab('Users');
    await grid.search({text: username});
    await grid.chooseAction(username, 'Edit User');
    const win = new UserDetailsWindow(page, 'Edit User');
    await win.expectOpen();
    await win.roleBox(role).check();
    await win.pressOk();
    await win.expectClosed();
    await idle(page);
    return {given: role, row: (await grid.rowCells(username).catch(() => [])).join(' | ')};
}

/**
 * Steps 2-3: type the preview's address, read the notice, press "View submission" when the
 * notice offers it, and read where it lands. Records both screens; never throws on a
 * notice without the link (the state a fix may bring).
 */
async function previewAndViewSubmission(app, page, {who, path, label}) {
    await page.goto(app.url(`/index.php/${app.contextPath}${L(app)}/${path}`), {timeout: T});
    await idle(page);
    const notice = page.locator('.cmp_notification', {hasText: 'This is a preview and has not been published.'}).first();
    const link = notice.getByRole('link', {name: 'View submission'});
    const preview = {
        who,
        url: rel(page.url()),
        title: await page.title(),
        notice: flat(await notice.innerText({timeout: 5000}).catch(() => null)),
        href: (await link.count()) ? await link.getAttribute('href') : null,
    };
    record(`${label}-preview`, {...preview, screen: await screen(page)});
    if (!preview.href) return {preview, after: null};
    await link.click();
    await page.waitForLoadState('domcontentloaded', {timeout: T});
    await idle(page);
    await sleep(2000);
    await idle(page);
    const s = await screen(page);
    const body = (await page.locator('body').innerText().catch(() => '')) || '';
    const errorDialog = page.getByRole('dialog').filter({hasText: DENIED});
    const after = {
        who,
        url: rel(page.url()),
        title: await page.title(),
        deniedPage: /user\/authorizationDenied/.test(page.url()) && body.includes(DENIED),
        errorDialog: (await errorDialog.count()) ? flat(await errorDialog.last().innerText()) : null,
        dialog: flat(s.text && s.text.dialog, 300),
        heading: flat(await page.locator('h1').first().innerText().catch(() => null), 200),
    };
    record(`${label}-after`, {...after, screen: s});
    return {preview, after};
}

module.exports = {T, flat, rel, L, DENIED, giveRoleAsAdmin, previewAndViewSubmission};
