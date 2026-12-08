// Helpers of the kept checks in this folder (docs/issues/2026-12-03-ui-library-418.md,
// U35 A19). Requiring this file runs nothing. Line-aware: `main` and `stable-3_5_0` open the Vue
// workflow (`dashboard/editorial?workflowSubmissionId=`), `stable-3_4_0` the old workflow page
// (`workflow/index/<id>/<stage>`) with its participants grid.
const {idle, sql} = require('../../../probe');

const T = 60_000;
const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const old = (app) => app.line === 'stable-3_4_0' || app.line === 'stable-3_3_0';
const loc = (app) => (old(app) ? '' : '/en');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A user's id and `disabled` flag. */
function user(app, username) {
    const [id, disabled] = sql(app, `select user_id, disabled from users where username = '${username}'`).split('|');
    return {id: Number(id), disabled: disabled === 't' || disabled === '1'};
}

/** The user's stage assignments on the submission: [{id, userGroupId}]. */
function assignments(app, submissionId, username) {
    const out = sql(app, `select sa.stage_assignment_id, sa.user_group_id from stage_assignments sa join users u on u.user_id = sa.user_id where sa.submission_id = ${Number(submissionId)} and u.username = '${username}' order by 1`);
    return out ? out.split('\n').map((l) => { const [id, g] = l.split('|').map(Number); return {id, userGroupId: g}; }) : [];
}

/** Open the submission's workflow on its current stage and wait for the Participants panel. */
async function openWorkflow(page, app, submissionId, stageId) {
    if (old(app)) {
        await page.goto(app.url(`/index.php/${app.contextPath}/workflow/index/${submissionId}/${stageId}`));
        await idle(page);
        await page.locator('[id^="component-grid-users-stageparticipant"]').first().waitFor({timeout: T});
        await page.locator('[id^="component-grid-users-stageparticipant"] .pkp_spinner').first().waitFor({state: 'detached', timeout: T}).catch(() => {});
    } else {
        await page.goto('about:blank');
        await page.goto(app.url(`/index.php/${app.contextPath}${loc(app)}/dashboard/editorial?workflowSubmissionId=${submissionId}`));
        await page.locator('[data-cy="workflow-secondary-items"] h3').filter({hasText: /^\s*Participants\s*$/i}).first().waitFor({timeout: T});
    }
    await idle(page);
    await sleep(1500);
    await idle(page);
}

/** The Participants panel's rows, each as its text lines. */
async function panel(page, app) {
    if (old(app)) {
        const grid = page.locator('[id^="component-grid-users-stageparticipant"]').first();
        return grid.locator('tbody tr').evaluateAll((trs) => trs
            .filter((tr) => tr.getClientRects().length > 0)
            .map((tr) => tr.innerText.split('\n').map((s) => s.trim()).filter(Boolean)));
    }
    const {ParticipantsPanel} = require('../../../pages/StageParticipantsPages.js');
    return new ParticipantsPanel(page, app.contextPath).rowLines();
}

/** Open the discussion named `title` and read its window's text; closes it again. */
async function discussion(page, app, title) {
    const link = page.locator('a, button').filter({hasText: new RegExp(`^\\s*${title}\\s*$`)}).first();
    if (!(await link.count())) return {found: false};
    await link.click();
    const win = page.locator('[role="dialog"]:visible').filter({hasText: title}).last();
    await win.waitFor({timeout: T});
    await idle(page);
    await sleep(1500);
    const text = flat(await win.innerText(), 1500);
    await page.keyboard.press('Escape');
    await sleep(800);
    await idle(page);
    return {found: true, text};
}

/** Settings › Users & Roles: press "Disable" / "Enable" on the user's row and confirm. Returns what the window said. */
async function setDisabled(page, app, username, email, disable) {
    await page.goto(app.url(`/index.php/${app.contextPath}${loc(app)}/management/settings/access`));
    await idle(page);
    const vue = page.getByRole('table', {name: /^Current Users \(/});
    const out = {};
    if (await vue.first().isVisible({timeout: 15_000}).catch(() => false)) {
        out.list = 'Current Users (Vue list)';
        const row = vue.locator('tbody tr').filter({hasText: email}).first();
        await row.waitFor({timeout: T});
        await row.getByRole('button', {name: /Options|userAccess\.management\.options/}).click();
        out.menu = (await page.getByRole('menuitem').allInnerTexts()).map((s) => flat(s));
        await page.getByRole('menuitem', {name: disable ? 'Disable User' : /^Enable/}).first().click();
    } else {
        out.list = 'users grid';
        const grid = page.locator('[id^="component-grid-settings-user-usergrid"]').first();
        await grid.waitFor({timeout: T});
        const row = grid.locator('tr.gridRow').filter({hasText: username}).first();
        await row.locator('a.show_extras').click();
        const actions = row.locator('xpath=following-sibling::tr[1]').locator('a');
        out.menu = (await actions.allInnerTexts()).map((s) => flat(s)).filter(Boolean);
        await actions.filter({hasText: disable ? /^\s*Disable\s*$/ : /^\s*Enable\s*$/}).first().click();
    }
    const dialog = page.locator('[role="dialog"]:visible').last();
    await dialog.waitFor({timeout: T});
    await idle(page);
    const reason = dialog.locator('textarea[name="disableReason"]');
    await reason.waitFor({timeout: T}).catch(() => {});
    out.window = flat(await dialog.innerText(), 400);
    if (disable && (await reason.count())) await reason.fill('Account closed');
    await dialog.getByRole('button', {name: 'OK', exact: true}).click();
    await dialog.waitFor({state: 'hidden', timeout: T}).catch(() => {});
    await idle(page);
    await sleep(1000);
    return out;
}

/**
 * Settings › Users & Roles: the user's row (found by typing `name` in the search box) › "Options" ›
 * "Remove User" › "OK". Returns the menu's labels, the window's text and the request's status.
 * (main and stable-3_5_0: the Vue "Current Users" list.)
 */
async function removeUser(page, app, name, email) {
    const {UsersListPage, RemoveUserDialog} = require('../../../pages/UsersManagementPages.js');
    const list = new UsersListPage(page, app.contextPath);
    await list.goto();
    await idle(page);
    await list.search(name);
    await idle(page);
    const row = list.row(email).first();
    await row.waitFor({timeout: T});
    const out = {menu: await list.menuLabels(row)};
    await list.chooseAction(row, 'Remove User');
    const dlg = new RemoveUserDialog(page);
    await dlg.expectOpen();
    out.window = flat(await dlg.dialog.innerText(), 300);
    const response = await dlg.ok();
    out.status = response.status();
    await idle(page);
    await sleep(1000);
    return out;
}

/** The user's roles in the context: [{userGroupId, dateEnd}] (read to show what "Remove User" stored). */
function roles(app, username) {
    const out = sql(app, `select uug.user_group_id, coalesce(to_char(uug.date_end, 'YYYY-MM-DD HH24:MI'), '-') from user_user_groups uug join users u on u.user_id = uug.user_id where u.username = '${username}' order by 1`);
    return out ? out.split('\n').map((l) => { const [g, end] = l.split('|'); return {userGroupId: Number(g), dateEnd: end}; }) : [];
}

/** OJS `main`: the "Author Response" table's rows on the open Review stage (null when the stage has none). */
async function authorResponseRows(page) {
    const table = page.getByRole('table', {name: 'Author Response'});
    if (!(await table.isVisible({timeout: 15_000}).catch(() => false))) return null;
    for (let i = 0; i < 20; i++) {
        const t = flat(await table.locator('tbody').innerText().catch(() => ''));
        if (t && !/No Items/i.test(t)) break;
        await sleep(500);
    }
    return table.locator('tbody tr').evaluateAll((trs) => trs.map((tr) => tr.innerText.replace(/\s+/g, ' ').trim()));
}

module.exports = {T, flat, old, loc, sleep, user, assignments, openWorkflow, panel, discussion, setDisabled, removeUser, roles, authorResponseRows};
