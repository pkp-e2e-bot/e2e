// Helpers of walk.js here (pkp/pkp-lib#13905 regression, spec U30 A13; docs/issues/2026-12-04-pkp-lib-13905.md).
// Requiring this file runs nothing. Copied from the U30 A3 and A7 issue walks
// (shared/playwright/checks/issues/funding-coordinator-author-response-offered-then-refused/lib.js,
// …/author-response-gone-after-revisions-upload/lib.js) so this folder stands alone. Every helper drives
// the review stage's "Author Response" table, the author's card, the request page and the e-mail's
// button as a person does; none throws on a control a fix removes, it records the state instead.
const {idle, sql, screen, record} = require('../../../probe');

const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const REQUEST_SUBJECT = 'Request For Author Response To Reviewer Feedback';
const WINDOW = 'Submit Your Response to Reviewer Feedback';
/** The OJS page objects of the feature, required inside the calls (they read the app the kit has exported). */
const P = () => require('../../../../../apps/ojs/playwright/pages/AuthorResponsePages.js');

const table = (page) => page.getByRole('table', {name: 'Author Response'});
const row = (page, name) => table(page).locator('tbody tr').filter({has: page.locator('td:first-child').filter({hasText: name})});

async function state(locator) {
    if (!(await locator.count())) return 'absent';
    return (await locator.first().isEnabled()) ? 'enabled' : 'disabled';
}

/**
 * Open the submission's workflow (editorial dashboard, or "My Submissions" for an author) on its
 * current stage. Waits for the "Author Response" table or card; returns whether one showed.
 */
async function openStage(page, app, id, {author = false} = {}) {
    await page.goto('about:blank');
    const view = author ? 'mySubmissions' : 'editorial';
    await page.goto(app.url(`/index.php/${app.contextPath}/en/dashboard/${view}?workflowSubmissionId=${id}`));
    await page.getByRole('dialog').first().waitFor({timeout: 60_000});
    await idle(page);
    const shown = await page
        .getByRole('heading', {name: 'Author Response', exact: true})
        .first()
        .waitFor({timeout: 20_000})
        .then(() => true)
        .catch(() => false);
    if (shown && !author) {
        await table(page).locator('tbody tr').filter({hasNotText: 'No Items'}).first().waitFor({timeout: T}).catch(() => {});
        await idle(page);
    }
    return shown;
}

/** The table as read: its rows' cells, "Request Response" (absent, enabled, disabled) and each row's "More Actions". */
async function readTable(page) {
    if (!(await table(page).count())) return {table: false};
    const rows = [];
    for (const tr of await table(page).locator('tbody tr').all()) {
        rows.push({
            cells: (await tr.locator('td').allInnerTexts()).map((t) => flat(t, 200)),
            moreActions: await state(tr.getByRole('button', {name: 'More Actions'})),
        });
    }
    return {
        table: true,
        headers: (await table(page).locator('th').allInnerTexts()).map((t) => flat(t, 60)),
        requestResponse: await state(page.getByRole('button', {name: 'Request Response', exact: true})),
        rows,
    };
}


/** "More Actions" > the entry; returns false when the menu has no such entry. */
async function chooseFromMenu(page, name, entry) {
    const b = row(page, name).first().getByRole('button', {name: 'More Actions'});
    if (!(await b.count())) return false;
    await b.click();
    const menu = page.getByRole('menu').last();
    await menu.waitFor({timeout: 10_000});
    const item = menu.getByRole('menuitem', {name: entry, exact: true});
    if (!(await item.count())) {
        await b.click();
        return false;
    }
    await item.click();
    return true;
}

/** Visible pkp dialogs: their text and buttons. */
async function dialogs(page) {
    const out = [];
    for (const d of await page.locator('[data-cy="dialog"]').all()) {
        if (await d.isVisible().catch(() => false)) {
            out.push({text: flat(await d.innerText(), 400), buttons: (await d.getByRole('button').allInnerTexts()).map((t) => flat(t, 40)).filter(Boolean)});
        }
    }
    return out;
}

/** "More Actions" > "Delete" > "OK": the DELETE's answer, the dialog then shown (answered "OK"). */
async function deleteResponse(page, name) {
    if (!(await chooseFromMenu(page, name, 'Delete'))) return {deleteOffered: false};
    const dlg = page.locator('[data-cy="dialog"]').filter({hasText: 'Are you sure you wish to delete this item?'});
    await dlg.waitFor({timeout: T});
    const confirm = flat(await dlg.innerText(), 300);
    const answered = page
        // the Vue fetch tunnels a DELETE as a POST with X-Http-Method-Override (patterns.md "Probe kit")
        .waitForResponse((r) => /\/authorResponse\/\d+/.test(r.url()) && [r.request().method(), r.request().headers()['x-http-method-override']].includes('DELETE'), {timeout: 15_000})
        .then(async (r) => ({status: r.status(), method: 'DELETE', body: flat(await r.text().catch(() => ''), 300)}))
        .catch(() => null);
    await dlg.getByRole('button', {name: 'OK', exact: true}).click();
    const response = await answered;
    await idle(page);
    await sleep(1200);
    const after = await dialogs(page);
    const err = page.locator('[data-cy="dialog"]').filter({hasText: 'Error'});
    if (await err.isVisible().catch(() => false)) {
        await err.getByRole('button', {name: 'OK', exact: true}).click().catch(() => {});
        await err.waitFor({state: 'hidden', timeout: 10_000}).catch(() => {});
    }
    return {deleteOffered: true, confirm, response, dialogsAfter: after};
}

/** As the author: the card's "Submit Response", type the text, tick the first "Authors" box, "Submit Response". */
async function authorSubmits(page, text) {
    const card = page.getByRole('dialog').first().getByRole('button', {name: 'Submit Response', exact: true});
    if (!(await card.count())) return {card: 'absent'};
    await card.click();
    const w = page.getByRole('dialog', {name: 'Submit Your Response to Reviewer Feedback'});
    await w.waitFor({timeout: T});
    const body = w.frameLocator('iframe').first().locator('body');
    await body.click();
    await body.pressSequentially(text);
    const box = w.getByRole('checkbox').first();
    const boxLabel = flat(await box.evaluate((e) => (document.querySelector(`label[for="${e.id}"]`) || e.closest('label') || {}).innerText || ''), 80);
    await box.check();
    await idle(page);
    const answered = page
        .waitForResponse((r) => /\/authorResponse\/?(\?|$)/.test(r.url()) && r.request().method() === 'POST', {timeout: 15_000})
        .then((r) => r.status())
        .catch(() => null);
    await w.getByRole('button', {name: 'Submit Response', exact: true}).click();
    const status = await answered;
    await w.waitFor({state: 'hidden', timeout: T}).catch(() => {});
    await idle(page);
    return {boxTicked: boxLabel, status};
}

/** As the editor on the open stage: "Request Response", wait for "Message" to fill, "Submit Request"; then "View Submission Summary". */
async function sendRequest(page, app, id, name) {
    const R = P();
    const table = new R.AuthorResponseTable(page);
    const req = new R.RequestAuthorResponsePage(page, app.contextPath);
    await table.requestResponseButton().click();
    await req.heading().waitFor({timeout: T});
    for (let i = 0; i < 60; i++) {
        const body = flat(await req.messageBody().innerText().catch(() => ''));
        const loading = await page.getByText('Loading', {exact: true}).count();
        if (body && body.length > 40 && !loading) break;
        await sleep(500);
    }
    await idle(page);
    const out = {
        url: page.url().replace(/^https?:\/\/[^/]+/, ''),
        heading: flat(await req.heading().innerText().catch(() => null)),
        to: flat(await req.recipientChips().allInnerTexts().catch(() => []), 200),
        subject: await req.subject().inputValue().catch(() => null),
    };
    const posted = page.waitForResponse((r) => /authorResponse\/requestResponse/.test(r.url()), {timeout: T}).catch(() => null);
    await req.submitRequestButton().click();
    const resp = await posted;
    out.post = resp ? resp.status() : null;
    const dialog = req.sentDialog();
    await dialog.waitFor({timeout: T}).catch(() => {});
    out.dialog = flat(await dialog.innerText().catch(() => null), 400);
    if (name) record(name, {...out, screen: await screen(page)});
    const link = req.viewSubmissionSummaryLink();
    if (await link.count()) {
        await link.click();
        await table.table().waitFor({timeout: T});
        await idle(page);
    }
    return out;
}

/** As the author on the open stage: the card (its text and "Submit Response"), and the stage's "Notifications" rows naming the request. */
async function readAuthor(page) {
    const dialog = page.getByRole('dialog').first();
    const text = await dialog.innerText().catch(() => '');
    const card = dialog.getByRole('heading', {name: 'Author Response', exact: true});
    const win = page.getByRole('dialog', {name: WINDOW});
    return {
        url: page.url().replace(/^https?:\/\/[^/]+/, ''),
        card: (await card.count()) ? flat(await card.locator('xpath=ancestor::div[1]').innerText().catch(() => null), 200) : null,
        submitResponse: await dialog.getByRole('button', {name: 'Submit Response', exact: true}).count(),
        window: (await win.count()) ? flat(await win.innerText().catch(() => null), 300) : null,
        requestNotifications: (text.match(new RegExp(REQUEST_SUBJECT, 'g')) || []).length,
        headings: (await dialog.locator('h2, h3, h4').allInnerTexts().catch(() => [])).map((x) => flat(x, 60)).filter(Boolean),
    };
}

/** As the author: open the submission's workflow and read it (the card loads with the round). */
async function authorView(page, app, id) {
    await openStage(page, app, id, {author: true});
    await sleep(1500);
    return readAuthor(page);
}

/**
 * The newest e-mail to `to` with the request's subject sent since `since` by this install (its links
 * carry the install's own host): the subject, the count, and the "Submit Author Response" button's address.
 */
async function mailButton(app, to, since) {
    const host = new URL(app.baseURL).host;
    const msg = await app.mail.find({to, subject: REQUEST_SUBJECT, contains: host, since, timeoutMs: 30_000});
    const full = await app.mail.fullMessage(msg.ID);
    const link = app.mail.extractLink(full.HTML || '', 'Submit Author Response');
    return {subject: msg.Subject, button: link, count: await app.mail.count({to, subject: REQUEST_SUBJECT, contains: host, since})};
}

/** As the signed-in author: press the e-mail's button (open its address), give the window time to open, read the stage. */
async function pressButton(page, link) {
    await page.goto('about:blank');
    await page.goto(link);
    await page.locator('[data-cy="sidemodal-header"]').first().waitFor({timeout: 60_000});
    await idle(page);
    await page.getByRole('dialog', {name: WINDOW}).waitFor({timeout: 15_000}).catch(() => {});
    return readAuthor(page);
}

/** Evidence, not a step: the round's request settings and stored responses as the database holds them. */
function roundRow(app, id) {
    return sql(app, `select rr.review_round_id, coalesce(string_agg(s.setting_name || '=' || coalesce(s.setting_value, 'null'), ', '), '-'), (select count(*) from review_round_author_responses r where r.review_round_id = rr.review_round_id) from review_rounds rr left join review_round_settings s on s.review_round_id = rr.review_round_id where rr.submission_id = ${id} group by rr.review_round_id order by rr.review_round_id desc limit 1`);
}

module.exports = {T, sleep, flat, REQUEST_SUBJECT, table, row, state, openStage, readTable, chooseFromMenu, dialogs, deleteResponse, authorSubmits, sendRequest, readAuthor, authorView, mailButton, pressButton, roundRow};
