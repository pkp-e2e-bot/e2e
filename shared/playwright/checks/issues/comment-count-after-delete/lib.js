// Helpers of walk.js (pkp/pkp-lib#13902). Requiring this file runs nothing. Every helper drives the
// screens through the OJS U14 suite's page objects (required inside the call, once withApp has set
// the app).
const {idle} = require('../../../probe');

const PAGES = '../../../../../apps/ojs/playwright/pages';
const po = () => require(`${PAGES}/ReaderCommentsPages.js`);
const flat = (s, n = 400) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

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

/** What the two comment blocks show: the version headings, the listed comments, the sidebar link. */
async function blocks(page) {
    const {ArticleCommentsPage} = po();
    const landing = new ArticleCommentsPage(page, '');
    await page.waitForTimeout(1000); // the heading follows the store; give a late update its chance
    return {
        headings: await landing.partLabels(),
        comments: (await landing.comments().locator('[class*="messageBody"]').allInnerTexts()).map((t) => flat(t, 120)),
        sidebar: flat(await landing.allCommentsLink().innerText().catch(() => null), 80),
    };
}

/** Type `text` in the comment box and press "Submit" (bounded by the POST). Returns the comment's id. */
async function writeComment(page, ctx, text) {
    const {ArticleCommentsPage} = po();
    const landing = new ArticleCommentsPage(page, ctx);
    const id = await landing.writeComment(text);
    await landing.comment(text).first().waitFor({timeout: 30_000});
    await idle(page);
    return id;
}

/** "…" › "Delete Comment" › "Delete" on the comment holding `text`; the DELETE's status. */
async function deleteComment(page, ctx, text) {
    const {ArticleCommentsPage} = po();
    const landing = new ArticleCommentsPage(page, ctx);
    const dialog = await landing.openDeleteDialog(landing.comment(text));
    const question = flat(await dialog.innerText(), 200);
    const answered = page.waitForResponse((r) => /\/api\/v1\/comments\/\d+$/.test(r.url()) && r.request().method() !== 'GET', {timeout: 30_000});
    await dialog.getByRole('button', {name: 'Delete', exact: true}).click();
    const r = await answered;
    await landing.deleteDialog().waitFor({state: 'detached', timeout: 30_000}).catch(() => null);
    await idle(page);
    return {question, status: r.status()};
}

/** Content › Comments: the row's "…" › "View Comment" › "Approve Comment". */
async function approve(page, ctx, text) {
    const {CommentsPage} = po();
    const comments = new CommentsPage(page, ctx);
    await comments.goto();
    await comments.viewComment(comments.row(text));
    await comments.setApproval('Approve Comment');
}

module.exports = {flat, po, enableComments, blocks, writeComment, deleteComment, approve};
