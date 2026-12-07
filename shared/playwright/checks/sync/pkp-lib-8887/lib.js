// Helpers of walk.js here (issue report docs/issues/2026-10-28-pkp-lib-8887.md: section editors and
// assistants have no "Declined" view). Requiring this file runs nothing. Each helper takes a step
// through the screens as a person does; copied from the U54 A3 and U71 OMP2 walks' lib.js so this
// folder stands alone.
const {idle} = require('../../../probe');

const T = 30_000;
const flat = (s, n = 400) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const HOSTED = {ojs: 'Hosted Journals', omp: 'Hosted Presses', ops: 'Hosted Servers'};

/** The submission's workflow by the dashboard's address; resolves once its window is up (or not). */
async function openWorkflow(page, app, id) {
    // Leave the page first: a goto that changes only the query of the page already open reloads nothing.
    await page.goto('about:blank');
    await page.goto(app.url(`/index.php/${app.contextPath}/en/dashboard/editorial?workflowSubmissionId=${id}`));
    await idle(page);
    await page.locator('[role="dialog"]:visible').first().waitFor({timeout: T}).catch(() => {});
    await page.waitForFunction(() => !document.body.innerText.includes('Loading'), null, {timeout: 15_000}).catch(() => {});
    await idle(page);
    await page.waitForTimeout(400);
}

/** As the site administrator: Administration > Hosted Journals (Presses), "Settings wizard", "Users", the user's "Edit User", tick the role, "OK". */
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
    return role;
}

/** The submission's workflow, "Participants" > "Assign": the role, "Search", the person, "OK"; returns the save's status. */
async function assignAs(page, app, id, {role, personName}) {
    const {ParticipantsPanel} = require('../../../pages/StageParticipantsPages.js');
    const panel = new ParticipantsPanel(page, app.contextPath);
    await page.goto('about:blank');
    await page.goto(app.url(`/index.php/${app.contextPath}/en/dashboard/editorial?workflowSubmissionId=${id}`));
    await panel.heading().waitFor({timeout: 60_000});
    await idle(page);
    const win = await panel.openAssign();
    await idle(page);
    await win.chooseRole(role);
    await win.search();
    await win.choosePerson(personName);
    const answered = page.waitForResponse((r) => r.url().includes('save-participant'), {timeout: T});
    await win.root.getByRole('button', {name: 'OK', exact: true}).click();
    const response = await answered;
    await win.expectClosed();
    await idle(page);
    return {status: response.status()};
}

/** The decision buttons of the open workflow. */
const decisions = (page) => page.evaluate(() => {
    const vis = (e) => e.getClientRects().length > 0;
    const root = [...document.querySelectorAll('[role=dialog]')].filter(vis)[0] || document.body;
    const actions = root.querySelector('[data-cy="workflow-action-items"]');
    return actions ? [...actions.querySelectorAll('button, a')].filter(vis).map((b) => b.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean) : null;
});

/**
 * On the open workflow: press the decision `name`, "Continue" through its pages to "Record
 * Decision" and press it. Returns the pages' headings, the decision request's status and the
 * window that follows; {absent: true} when the workflow offers no such button.
 */
async function decide(page, name) {
    const dlg = page.locator('[role="dialog"]:visible').first();
    const btn = dlg.locator('[data-cy="workflow-action-items"]').getByRole('button', {name, exact: true}).first();
    await btn.waitFor({state: 'visible', timeout: 10_000}).catch(() => {});
    if (!(await btn.count())) return {absent: true, offered: await decisions(page)};
    await btn.click();
    await page.waitForURL(/decision\/record/, {timeout: 20_000}).catch(() => {});
    await idle(page);
    const pages = [];
    const rec = page.getByRole('button', {name: 'Record Decision', exact: true}).first();
    for (let n = 1; n < 8; n++) {
        await page.locator('.composer__loadingTemplateMask').waitFor({state: 'hidden', timeout: T}).catch(() => {});
        await idle(page);
        pages.push(flat(await page.locator('main h1, h1').first().innerText().catch(() => null), 120));
        if (await rec.isVisible().catch(() => false)) break;
        const cont = page.getByRole('button', {name: 'Continue', exact: true}).first();
        if (!(await cont.isVisible().catch(() => false))) break;
        await cont.click();
        await idle(page);
    }
    if (!(await rec.isVisible().catch(() => false))) return {pages, recorded: false};
    const answered = page.waitForResponse((r) => /\/submissions\/\d+\/decisions/.test(r.url()) && r.request().method() === 'POST', {timeout: T}).catch(() => null);
    await rec.click();
    const r = await answered;
    await page.waitForFunction(() => [...document.querySelectorAll('[role=dialog]')].some((e) => e.getClientRects().length), null, {timeout: T}).catch(() => {});
    await page.waitForTimeout(800);
    await idle(page);
    const done = flat(await page.locator('[role="dialog"]:visible').last().innerText().catch(() => null), 400);
    return {pages, status: r ? r.status() : null, done};
}

/** The side menu's editorial views: label, count and address. */
async function views(page) {
    return page.locator('#app-nav a[href*="dashboard/editorial"]').evaluateAll((as) => as.map((a) => {
        const t = (a.innerText || '').replace(/\s+/g, ' ').trim();
        // The count sits before the label on main ("1 Declined") and after it on 3.5.
        const m = t.match(/^(\d+)\s+(.*)$/) || t.match(/^(.*?)\s+(\d+)$/);
        const [label, count] = !m ? [t, null] : /^\d+$/.test(m[1]) ? [m[2], Number(m[1])] : [m[1], Number(m[2])];
        return {label, count, href: a.getAttribute('href')};
    }));
}

/** The open view: its heading and the IDs of the rows listed (first page). */
async function listed(page) {
    await idle(page);
    await page.waitForFunction(() => !/Loading/.test(document.querySelector('#app-main')?.innerText || ''), null, {timeout: T}).catch(() => {});
    await page.waitForTimeout(500);
    const heading = flat(await page.getByRole('heading', {level: 1}).first().innerText().catch(() => null));
    const ids = await page.locator('#app-main table tbody tr').evaluateAll((trs) => trs
        .map((tr) => (tr.querySelector('td, th')?.innerText || '').trim())
        .filter((s) => /^\d+$/.test(s))
        .map(Number));
    return {heading, ids};
}

module.exports = {T, flat, openWorkflow, giveRoleAsAdmin, assignAs, decide, decisions, views, listed};
