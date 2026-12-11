// Helpers of the pkp-lib#12387 walk (docs/issues/pkp-lib-12387-work-type-change-does-not-stick.md):
// a press book's workflow header and its work-type control, read and used once. Copied from
// issues/assistant-marketing-work-type-offered-then-refused/lib.js (openBook, the header locators,
// watchSubmissionSaves, chooseWorkType). Requiring this file runs nothing.
const {idle, screen, record, shot} = require('../../../probe');

const T = 30_000;
const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const workflow = (page) => page.getByRole('dialog').filter({has: page.locator('[data-cy="sidemodal-header"]')}).first();
const header = (page) => workflow(page).locator('[data-cy="sidemodal-header"]');
const workTypeButton = (page) => header(page).getByRole('button', {name: /^(Monograph|Edited Volume)$/});

/** Every non-GET request to /api/v1/submissions/<id>, with its answer: watch once per page. */
function watchSubmissionSaves(page) {
    const log = [];
    page.on('response', async (r) => {
        const req = r.request();
        const u = new URL(r.url());
        if (req.method() === 'GET' || !/\/api\/v1\/submissions\/\d+$/.test(u.pathname)) return;
        let body = null;
        try { body = await r.text(); } catch { body = null; }
        let workType = null;
        try { workType = JSON.parse(body).workType; } catch { /* not JSON */ }
        log.push({method: req.headers()['x-http-method-override'] || req.method(), path: u.pathname.replace(/^.*\/api\//, '/api/'), sent: flat(req.postData(), 300), status: r.status(), answeredWorkType: workType, body: flat(body, 300)});
    });
    return log;
}

/**
 * Open book `id` from the dashboard: the row naming `title` and its "View"; when the row is not
 * on the landing list, the dashboard's own address for the workflow (said in the result).
 */
async function openBook(page, app, id, title) {
    await page.goto(app.url(`/index.php/${app.contextPath}/en/dashboard/editorial`));
    await idle(page);
    const row = page.locator('tr').filter({hasText: title}).first();
    let via = 'address';
    if (await row.count()) {
        const view = row.getByRole('button', {name: /^View/});
        if (await view.count()) { await view.first().click(); via = 'row View'; }
    }
    if (via === 'address') await page.goto(app.url(`/index.php/${app.contextPath}/en/dashboard/editorial?workflowSubmissionId=${Number(id)}`));
    await header(page).waitFor({timeout: 60_000});
    await idle(page);
    return via;
}

/** The header's work-type button text, or null when the header has none. */
async function workTypeShown(page) {
    const b = workTypeButton(page);
    return (await b.count()) ? flat(await b.first().innerText()) : null;
}

/** The header's work-type control: absent, or its menu, the choice, and what that brought. */
async function chooseWorkType(page, saves, label, name) {
    const button = workTypeButton(page);
    if (!(await button.count())) return {offered: false, headerButtons: (await header(page).getByRole('button').allInnerTexts().catch(() => [])).map((x) => flat(x, 60))};
    const before = flat(await button.first().innerText());
    await button.first().click();
    await page.getByRole('menuitem').first().waitFor({timeout: T});
    const items = (await page.getByRole('menuitem').allInnerTexts()).map((x) => flat(x, 60));
    const n = saves.length;
    const answered = page.waitForResponse((r) => /\/api\/v1\/submissions\/\d+$/.test(new URL(r.url()).pathname) && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
    await page.getByRole('menuitem', {name: label, exact: true}).click();
    await answered;
    await sleep(1000);
    await idle(page);
    const s = await screen(page);
    record(name, s);
    await shot(page, name);
    const errorWin = page.getByRole('dialog').filter({hasNot: page.locator('[data-cy="sidemodal-header"]')}).filter({hasText: 'Error'});
    const window = (await errorWin.count()) ? flat(await errorWin.first().innerText()) : null;
    if (window) {
        await errorWin.first().getByRole('button', {name: 'OK', exact: true}).click().catch(() => {});
        await sleep(500);
    }
    return {offered: true, before, items, chose: label, requests: saves.slice(n), window, notices: s.notices, after: await workTypeShown(page)};
}

/** Reload the page and read the header again. */
async function reloadAndRead(page, name) {
    await page.reload();
    await header(page).waitFor({timeout: 60_000});
    await idle(page);
    const s = await screen(page);
    record(name, s);
    await shot(page, name);
    return workTypeShown(page);
}

module.exports = {T, flat, sleep, workflow, header, workTypeButton, watchSubmissionSaves, openBook, workTypeShown, chooseWorkType, reloadAndRead};
