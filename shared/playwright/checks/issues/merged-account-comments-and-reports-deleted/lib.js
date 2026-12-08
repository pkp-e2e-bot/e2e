// Helpers of walk.js (pkp/pkp-lib#13813). Requiring this file runs nothing. Every helper drives the
// screens, through the OJS U14 suite's page objects and the shared U53 ones (required inside the call,
// once withApp has set the app). enableComments, writeComment, approve, report and readTasks are copied
// from ../deleted-comment-tasks-stay-blank/lib.js, mergeUser from ../merge-fails-for-discussion-opener/lib.js.
const {idle, screen, signIn} = require('../../../probe');

const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 400) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const PAGES = '../../../../../apps/ojs/playwright/pages';
const SHARED = '../../../pages';
const TABS = ['All', 'Approved', 'Hidden/Needs Approval', 'Reported'];
const po = () => ({
    ...require(`${PAGES}/ReaderCommentsPages.js`),
    ...require(`${SHARED}/UsersManagementPages.js`),
    TasksPanel: require(`${SHARED}/NotificationsPages.js`).TasksPanel,
});

/** Does Settings › Website offer the "Comments" side tab under "Content"? (stable-3_5_0 has no public comments.) */
async function commentsOffered(page, ctx) {
    const {CommentsSettingsTab} = po();
    const tab = new CommentsSettingsTab(page, ctx);
    await page.goto(tab.url());
    await page.locator('main [role="tab"]').first().waitFor({timeout: T});
    await idle(page);
    const read = async () => (await page.locator('main [role="tab"]:visible').allInnerTexts()).map((t) => flat(t));
    const topTabs = await read();
    if (await tab.contentTab().count()) {
        await tab.contentTab().click();
        await idle(page);
    }
    return {offered: (await tab.commentsSideTab().count()) > 0, topTabs, tabs: await read()};
}

/** The article's page: is there a comment box or a "Log in to comment" button? */
async function landingOffers(page, ctx, submissionId) {
    await page.goto(`/index.php/${ctx}/article/view/${submissionId}`);
    await page.locator('h1').first().waitFor({timeout: T});
    await idle(page);
    return {
        commentsHeading: await page.getByText('Comments on this publication').count(),
        textareas: await page.locator('textarea').count(),
    };
}

/** Settings › Website › Content › Comments: tick "Enable Public Comments", "Save". */
async function enableComments(page, ctx) {
    const {CommentsSettingsTab} = po();
    const tab = new CommentsSettingsTab(page, ctx);
    await tab.goto();
    const was = await tab.box().isChecked();
    if (!was) await tab.box().check();
    await tab.save();
    await tab.openCommentsTab();
    return {was, now: await tab.box().isChecked()};
}

/** The reader writes `text` in the article's comment box and presses "Submit". Returns the comment's id. */
async function writeComment(page, ctx, submissionId, text) {
    const {ArticleCommentsPage} = po();
    const landing = new ArticleCommentsPage(page, ctx);
    await landing.goto(submissionId);
    return await landing.writeComment(text);
}

/** Content › Comments: the row's "…" › "View Comment" › "Approve Comment". */
async function approve(page, ctx, text) {
    const {CommentsPage} = po();
    const comments = new CommentsPage(page, ctx);
    await comments.goto();
    await comments.viewComment(comments.row(text));
    await comments.setApproval('Approve Comment');
}

/** The reader's "…" › "Report" on the comment holding `text`, reason `reason`, "Submit". */
async function report(page, ctx, submissionId, text, reason) {
    const {ArticleCommentsPage} = po();
    const landing = new ArticleCommentsPage(page, ctx);
    await landing.goto(submissionId);
    const dialog = await landing.openReportDialog(landing.comment(text));
    await landing.reasonBox(dialog).fill(reason);
    await landing.submitReport(dialog);
}

/**
 * Content › Comments: every tab's rows as cells [Submission, Comment, User, Status, Actions], or
 * "No Items"; plus the page's error dialog when one shows.
 */
async function commentsPage(page, ctx) {
    const {CommentsPage} = po();
    const comments = new CommentsPage(page, ctx);
    await comments.goto();
    const out = {tabs: {}};
    for (const tab of TABS) {
        await comments.openTab(tab);
        await comments.tableSettled();
        const rows = [];
        if (!(await comments.noItems().count())) {
            for (const row of await comments.rows().all()) rows.push((await comments.cells(row)).slice(0, 4));
        }
        out.tabs[tab] = rows.length ? rows : flat(await comments.panel().locator('tbody').innerText(), 80);
    }
    const error = comments.errorDialog();
    out.errorDialog = (await error.count()) ? flat(await error.innerText()) : null;
    return out;
}

/**
 * Content › Comments › "All": the "View Comment" panel of the row holding `text`: the writer's line and
 * the "Reports" table's rows as text. null when no row holds the text.
 */
async function commentPanel(page, ctx, text) {
    const {CommentsPage} = po();
    const comments = new CommentsPage(page, ctx);
    await comments.goto();
    await comments.openTab('All');
    await comments.tableSettled();
    const row = comments.row(text);
    if (!(await row.count())) return null;
    const panel = await comments.viewComment(row.first());
    await idle(page);
    await comments.reportsTable().locator('tbody tr').first().waitFor({timeout: T});
    const out = {
        title: flat(await panel.locator('h1').first().innerText()),
        person: flat(await comments.panelPerson(panel).innerText()),
        note: (await comments.note().count()) ? flat(await comments.note().first().innerText()) : null,
        reports: (await comments.reportsTable().locator('tbody tr').allInnerTexts()).map((t) => flat(t)),
        screen: await screen(page),
    };
    await comments.closeCommentPanel();
    return out;
}

/** The article's page: every comment shown, as {author, body}. */
async function landingComments(page, ctx, submissionId) {
    const {ArticleCommentsPage} = po();
    const landing = new ArticleCommentsPage(page, ctx);
    await landing.goto(submissionId);
    await idle(page);
    await sleep(1500);
    const out = [];
    for (const article of await landing.comments().all()) {
        out.push({author: flat(await landing.author(article).innerText()), body: flat(await landing.body(article).innerText())});
    }
    return out;
}

/**
 * Content › Comments opened without expecting its table: the status of the list request the page
 * sends (`GET …/api/v1/comments?…`), then what each tab shows 4 s later (rows, "No Items" or
 * "Loading"), and the page's dialogs. For a page whose list request may fail.
 */
async function commentsPageLoose(page, ctx) {
    const {CommentsPage} = po();
    const comments = new CommentsPage(page, ctx);
    const list = page
        .waitForResponse((r) => /\/api\/v1\/comments\?/.test(r.url()) && r.request().method() === 'GET', {timeout: T})
        .catch(() => null);
    await page.goto(comments.url());
    await comments.heading().waitFor({timeout: T});
    const r = await list;
    let body = null;
    if (r && r.status() >= 400) body = flat(await r.text().catch(() => ''), 300);
    const out = {listRequest: r ? {status: r.status(), body} : null, tabs: {}};
    await sleep(3000);
    // An "Error" dialog over the page hides the tabs from role queries: read it, then press its "OK".
    const error = comments.errorDialog();
    out.errorDialog = (await error.count()) ? flat(await error.first().innerText()) : null;
    const s = await screen(page);
    out.notices = s.notices || [];
    if (out.errorDialog) {
        await error.first().getByRole('button', {name: 'OK', exact: true}).click();
        await sleep(1000);
    }
    for (const tab of TABS) {
        await page.locator('main [role="tab"]', {hasText: new RegExp(`^\\s*${tab.replace('/', '\\/')}\\s*$`)}).click();
        await sleep(4000);
        out.tabs[tab] = (await comments.panel().locator('tbody tr').allInnerTexts()).map((t) => flat(t, 200));
        // each tab sends its own list request; a failed one raises the dialog again
        const again = comments.errorDialog();
        if (await again.count()) {
            out.tabs[tab].push(`dialog: ${flat(await again.first().innerText())}`);
            await again.first().getByRole('button', {name: 'OK', exact: true}).click();
            await sleep(1000);
        }
    }
    return out;
}

/**
 * The article's page opened without expecting comments: the status of the request the page sends for
 * them (`GET …/api/v1/comments/public?…`), then the comments shown and the block's text.
 */
async function landingLoose(page, ctx, submissionId) {
    const {ArticleCommentsPage} = po();
    const landing = new ArticleCommentsPage(page, ctx);
    const list = page
        .waitForResponse((r) => /\/api\/v1\/comments\/public/.test(r.url()) && r.request().method() === 'GET', {timeout: T})
        .catch(() => null);
    await landing.goto(submissionId);
    const r = await list;
    let body = null;
    if (r && r.status() >= 400) body = flat(await r.text().catch(() => ''), 300);
    await sleep(3000);
    const shown = [];
    for (const article of await landing.comments().all()) {
        shown.push({author: flat(await landing.author(article).innerText()), body: flat(await landing.body(article).innerText())});
    }
    return {
        publicRequest: r ? {status: r.status(), body} : null,
        comments: shown,
        block: (await landing.mainBlock().count()) ? flat(await landing.mainBlock().innerText(), 500) : null,
    };
}

/** The editorial dashboard, then "Tasks": every row as {sentence, title, unread}; the bell's count. */
async function readTasks(page, ctx) {
    const {TasksPanel} = po();
    await page.goto(`/index.php/${ctx}/dashboard/editorial`);
    const tasks = new TasksPanel(page);
    await tasks.bell().waitFor({timeout: T});
    await idle(page);
    const badge = await tasks.count();
    await tasks.open();
    const rows = await tasks.rows().evaluateAll((trs) =>
        trs.map((tr) => {
            const t = (sel) => (tr.querySelector(sel)?.textContent || '').replace(/\s+/g, ' ').trim();
            return {sentence: t('.task .message'), title: t('.task .details .submission'), unread: !!tr.querySelector('div.task.unread')};
        })
    );
    await tasks.close();
    return {badge, rows};
}

/**
 * Settings › Users & Roles: search `search`, the row of `from`'s address, "…" › "Merge user"; in the
 * window search `intoSearch`, the row of `into` › "Merge into this User" › "OK". Returns what the
 * screen showed: the "Confirm" sentence, the merge request's status, whether the dialog and the
 * window were still open 3 s later, the page notices, the server log's lines.
 */
async function mergeUser(page, app, {from, search, into, intoSearch, log}) {
    const {UsersListPage, MergeUserWindow} = po();
    const list = new UsersListPage(page, app.contextPath);
    await list.goto();
    await list.search(search);
    await idle(page);
    const row = list.row(`${from}@mailinator.com`);
    await list.chooseAction(row, 'Merge user');
    const win = new MergeUserWindow(page);
    await win.expectOpen();
    await win.grid.search({text: intoSearch});
    await win.mergeInto(`${into}@mailinator.com`);
    const question = flat(await win.confirmDialog.innerText(), 500);
    const from0 = log ? log.mark() : 0;
    const r = await win.confirm();
    let body = null;
    try { body = flat(await r.text(), 300); } catch (e) { body = null; }
    await sleep(3000);
    await idle(page).catch(() => {});
    const s = await screen(page);
    return {
        question,
        status: r.status(),
        body: r.status() >= 500 ? body : (body || '').slice(0, 120),
        confirmOpen: await win.confirmDialog.isVisible().catch(() => false),
        windowOpen: await win.dialog.isVisible().catch(() => false),
        notices: s.notices || [],
        log: log ? log.since(from0).map((l) => flat(l, 500)) : [],
    };
}

module.exports = {
    T, flat, po, signIn, commentsOffered, landingOffers, enableComments, writeComment, approve, report,
    commentsPage, commentsPageLoose, commentPanel, landingComments, landingLoose, readTasks, mergeUser,
};
