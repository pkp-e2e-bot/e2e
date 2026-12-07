// pkp/pkp-lib#13902 issue walk: after a reader deletes their own public comment, the version heading's
// count (and, for an approved comment, the sidebar's "All Comments (N)") keeps counting it until the
// page is reloaded. On PKP's default test
// dataset, OJS (a press and a preprint server have no reader comments; 3.5 and older no public
// comments). Steps: docs/issues/pkp-lib-13902-comment-count-after-delete.md.
//
//   PROBE_FEATURE=issues-lt1207c PROBE_AGENT=lt1207c node bin/probe.js ojs \
//     shared/playwright/checks/issues/comment-count-after-delete/walk.js
//
// MODE=walk (default) takes steps 1-5: dbarnes switches comments on; ccorino opens article 17, writes
// one comment, deletes it, reloads. MODE=nb, the neighbour, alone: ccorino writes two comments and
// deletes the older one (the heading must count the one left, the sidebar must not move, the other
// comment stays). MODE=approved, steps 6-9, alone: ccorino writes the comment, dbarnes approves it
// on Content › Comments, ccorino opens the article again and deletes it (the version heading and the
// sidebar's "All Comments (N)" both counted it). Every step records what it saw rather than throwing, so the fix's state is read too.
const {forEachApp, launch, signIn, record, screen, serverLog, idle} = require('../../../probe');
const L = require('./lib.js');

const MODE = process.env.MODE || 'walk';
const ARTICLE = 17; // "Antimicrobial, heavy metal resistance and plasmid profile of coliforms …", published, one version
const COMMENT = 'lt1207c comment by ccorino';
const SECOND = 'lt1207c second comment by ccorino';

forEachApp(async (app) => {
    if (app.name !== 'ojs') return; // the reader-side comments are OJS's alone
    const A = app.contextPath;
    const out = {mode: MODE, line: app.line || 'main'};
    const step = (name, data) => { out[name] = data; record(MODE, out); };
    const guard = async (name, fn) => {
        try { const v = await fn(); step(name, v === undefined ? 'ok' : v); return v; } catch (e) { step(name, {error: L.flat(e && e.message, 500)}); return null; }
    };
    const log = serverLog(app);
    const from = log.mark();
    const {page, close} = await launch(app);
    try {
        // Precondition: dbarnes switches public comments on, through the screens.
        await signIn(page, 'dbarnes', {contextPath: A});
        step('p1-enable-comments', await L.enableComments(page, A));
        step('p1-screen', await screen(page));

        // 1. ccorino signs in. 2. Opens article 17.
        await signIn(page, 'ccorino');
        const {ArticleCommentsPage} = L.po();
        const landing = new ArticleCommentsPage(page, A);
        await landing.goto(ARTICLE);
        await idle(page);
        step('s2-opened', await L.blocks(page));
        step('s2-screen', await screen(page));

        if (MODE === 'approved') {
            await guard('a1-written', async () => ({id: await L.writeComment(page, A, COMMENT), ...(await L.blocks(page))}));
            await signIn(page, 'dbarnes', {contextPath: A});
            await guard('a2-approved', async () => { await L.approve(page, A, COMMENT); return true; });
            await signIn(page, 'ccorino');
            await guard('a3-reopened', async () => { await landing.goto(ARTICLE); await idle(page); return L.blocks(page); });
            step('a3-screen', await screen(page));
            await guard('a4-deleted', async () => ({...(await L.deleteComment(page, A, COMMENT)), ...(await L.blocks(page))}));
            step('a4-screen', await screen(page));
            await guard('a5-reloaded', async () => { await page.reload(); await idle(page); return L.blocks(page); });
            step('a5-screen', await screen(page));
            return;
        }

        if (MODE === 'nb') {
            await guard('n1-first-written', async () => ({id: await L.writeComment(page, A, COMMENT), ...(await L.blocks(page))}));
            await guard('n2-second-written', async () => ({id: await L.writeComment(page, A, SECOND), ...(await L.blocks(page))}));
            await guard('n3-older-deleted', async () => ({...(await L.deleteComment(page, A, COMMENT)), ...(await L.blocks(page))}));
            step('n3-screen', await screen(page));
            await guard('n4-reloaded', async () => { await landing.goto(ARTICLE); await idle(page); return L.blocks(page); });
            step('n4-screen', await screen(page));
            return;
        }

        // 3. Type the comment, "Submit".
        await guard('s3-written', async () => ({id: await L.writeComment(page, A, COMMENT), ...(await L.blocks(page))}));
        step('s3-screen', await screen(page));
        // 4. "…" › "Delete Comment" › "Delete".
        await guard('s4-deleted', async () => ({...(await L.deleteComment(page, A, COMMENT)), ...(await L.blocks(page))}));
        step('s4-screen', await screen(page));
        // 5. Reload.
        await guard('s5-reloaded', async () => { await page.reload(); await idle(page); return L.blocks(page); });
        step('s5-screen', await screen(page));
    } catch (e) {
        step('error', String((e && e.stack) || e).slice(0, 2000));
        throw e;
    } finally {
        step('server-log', log.since(from));
        await close();
    }
});
