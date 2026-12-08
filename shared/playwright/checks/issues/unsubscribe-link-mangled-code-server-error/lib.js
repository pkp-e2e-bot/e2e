// Helpers of the pkp/pkp-lib#12955 walk (issue report
// docs/issues/pkp-lib-12955-unsubscribe-link-mangled-code-server-error.md). Requiring this file runs
// nothing. The discussion (main's "Tasks & Discussions" panel, 3.5's grid) and the mailbox read are
// copied from ../merge-fails-for-discussion-opener/lib.js and
// ../review-change-email-unsubscribe-omits-type/lib.js, so this folder stands alone.
const {idle, screen, record, shot} = require('../../../probe');

const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const is35 = (app) => app.line === 'stable-3_5_0';
const mailOf = (username) => `${username}@mailinator.com`;

/** Per app, on PKP's default test dataset (docs/process/dataset.md): a submission and its author. */
const CASES = {
    ojs: {author: 'ckwantes', authorName: 'Catherine Kwantes', where: {id: 3, menuKey: 'workflow_4', panelTitle: 'Copyediting Tasks & Discussions'}},
    omp: {author: 'dkennepohl', authorName: 'Dietmar Kennepohl', where: {id: 7, menuKey: 'workflow_4', panelTitle: 'Copyediting Tasks & Discussions'}},
    ops: {author: 'ccorino', authorName: 'Carlo Corino', where: {id: 1, menuKey: 'workflow_5', panelTitle: 'Production Tasks & Discussions'}},
};

/** The code in pkp/pkp-lib#12955's access log, as the issue quotes it. */
const ISSUE_CODE = 'flW3fKBvBvWXI4DvYDWucTdvBvWVHmV4AvW2.JlW4caA4LaAwdzyvMF3kYGF5ZF3kAmVkADWe.daEAD4vaC9UTJ8CLFATLi1bF9bMcGhAaFGc6fiH1GCf';

/** Open the panel (main) or the grid (3.5) of submission `id` at `menuKey`. */
async function openDiscussions(page, app, {id, menuKey, panelTitle}) {
    if (is35(app)) {
        await page.goto(app.url(`/index.php/${app.contextPath}/dashboard/editorial?workflowSubmissionId=${id}&workflowMenuKey=${menuKey}`));
        await idle(page);
        await page.locator('[id^="component-grid-queries-queriesgrid"]').first().waitFor({timeout: T});
        await idle(page);
        return null;
    }
    const {TasksDiscussionsPanel} = require('../../../pages/TasksDiscussionsPages.js');
    const panel = new TasksDiscussionsPanel(page, app.contextPath, {title: panelTitle});
    await panel.gotoEditorial(id, menuKey);
    await idle(page);
    return panel;
}

/** "Add" (3.5: "Add discussion"), the name, the participant ticked, a message, "Save" ("OK"). */
async function addDiscussion(page, app, where, {name, participant, participantName, message, label}) {
    const panel = await openDiscussions(page, app, where);
    if (is35(app)) {
        const grid = page.locator('[id^="component-grid-queries-queriesgrid"]').first();
        await grid.getByText(/Add discussion/i).first().click();
        const form = page.locator('form#queryForm').last();
        await form.waitFor({timeout: T});
        await idle(page);
        await form.locator('label', {hasText: participantName}).locator('input[type="checkbox"]').first().check();
        await form.locator('input[name="subject"]').fill(name);
        const id = await form.locator('textarea[name="comment"]').getAttribute('id');
        await page.waitForFunction((i) => !!(window.tinymce && window.tinymce.get(i) && window.tinymce.get(i).initialized), id, {timeout: T});
        await page.frameLocator(`#${id}_ifr`).locator('body').click();
        await page.keyboard.type(message);
        record(`${label}-add-filled`, await screen(page));
        const resp = page.waitForResponse((r) => /update-?query/i.test(r.url()), {timeout: T}).catch(() => null);
        await form.getByRole('button', {name: /^(Save|OK)$/}).last().click();
        const r = await resp;
        await sleep(1500);
        await idle(page);
        return {status: r ? r.status() : null};
    }
    const win = await panel.openAdd();
    await win.nameField().fill(name);
    await win.tick(participant);
    await win.typeMessage(message);
    record(`${label}-add-filled`, await screen(page));
    const answer = await win.saveAndAnswer();
    await win.root.waitFor({state: 'hidden', timeout: T}).catch(() => {});
    await idle(page);
    return {status: answer.status()};
}

/** Every email this install sent to `to` since `since`, oldest first: subject, footer, its unsubscribe link. */
async function mailsTo(app, to, since) {
    const host = new URL(app.baseURL).host;
    const found = await app.mail._search({to, since});
    const out = [];
    for (const m of found.messages || []) {
        const full = await app.mail.fullMessage(m.ID);
        const html = full.HTML || '';
        if (!html.includes(host)) continue;
        const links = [...html.matchAll(/href=['"]([^'"]+)['"]/g)].map((x) => x[1].replace(/&amp;/g, '&'));
        out.push({
            subject: full.Subject,
            at: m.Created,
            footer: flat((full.Text || '').split('—').pop(), 300),
            unsubscribe: links.find((l) => /notification\/unsubscribe/.test(l)) || null,
        });
    }
    return out.sort((x, y) => String(x.at).localeCompare(String(y.at)));
}

/** The newest email to `to` since `since` whose subject is `subject` and that carries an "unsubscribe" link (polled up to `ms`). */
async function unsubscribeMail(app, to, since, subject, ms = 60_000) {
    const deadline = Date.now() + ms;
    for (;;) {
        const all = await mailsTo(app, to, since);
        const hit = all.filter((m) => m.unsubscribe && m.subject === subject);
        if (hit.length || Date.now() > deadline) return {mail: hit[hit.length - 1] || null, subjects: all.map((m) => m.subject)};
        await sleep(1500);
    }
}

/** The link with its `validate` code replaced by `code` (the rest, `&id=` included, as it was). */
function withCode(link, code) {
    const u = new URL(link);
    u.searchParams.set('validate', code);
    return u.toString();
}

/** The link with its `id` replaced by `id`. */
function withId(link, id) {
    const u = new URL(link);
    u.searchParams.set('id', String(id));
    return u.toString();
}

/**
 * Types `url` in the address bar (a navigation) and records what the page shows: the answer's
 * status, the page's heading and text, the server log lines since. Never throws.
 */
async function open(page, url, label, log) {
    const from = log.mark();
    let resp = null;
    let error = null;
    try {
        resp = await page.goto(url);
        await idle(page).catch(() => {});
    } catch (e) {
        error = flat(String(e), 300);
    }
    const body = resp ? await resp.text().catch(() => '') : '';
    const out = {
        url,
        status: resp ? resp.status() : null,
        error,
        title: await page.title().catch(() => null),
        heading: flat(await page.locator('h1').first().innerText({timeout: 2000}).catch(() => null), 160),
        text: flat(await page.locator('body').innerText({timeout: 2000}).catch(() => ''), 700),
        bodyLength: body.length,
        hasUnsubscribeForm: (await page.locator('form#unsubscribeNotificationForm').count().catch(() => 0)) > 0,
    };
    await sleep(300);
    out.log = log.since(from).map((l) => flat(l, 400));
    record(label, {...(await screen(page).catch(() => ({}))), ...out});
    await shot(page, label).catch(() => {});
    return out;
}

module.exports = {T, sleep, flat, is35, mailOf, CASES, ISSUE_CODE, openDiscussions, addDiscussion, mailsTo, unsubscribeMail, withCode, withId, open};
