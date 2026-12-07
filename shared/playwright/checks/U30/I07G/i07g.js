// U30 claim check, chunk I07G: a picture pasted into the author's response box
// (incidentals row "U30 Author response to reviews", 2026-12-04): what the
// paste sends, what the response stores, and what the author's re-read, the
// editor's "View" and the article page show afterwards.
// Spec: docs/specs/U30-author-response-to-reviews.md — Fields row "Author
// Response" (80), Rules 8–10 (225–264), Side effects "A flag for the article
// page" (400–410); notes b, j, k, q, t.
//
// Runs on PKP's default test dataset (dataset fleet 1), OJS only: the response
// window exists nowhere else (spec note a, f-omp1). Submission 1 ("Signalling
// Theory Dividends", published, its review round accepted, so `amwandenga`
// sees the "Author Response" card). The fleet is reset before each run; the
// script is the whole drive, no other script and no input file:
//
//   npm run fleet-prep -- --feature issues-i07g --dataset 1 --reset --take
//   bin/app-lock.sh shared ojs -- env PROBE_FEATURE=issues-i07g PROBE_AGENT=ccI07G PROBE_RUN=r1 PROBE_NOTES_FEATURE=U30 node bin/probe.js ojs shared/playwright/checks/U30/I07G/i07g.js
//   (reset again, then the same with PROBE_RUN=r2)
//   stable-3_5_0 (the absence read only; 3.5 has no author response):
//   PKP_E2E_LINE=stable-3_5_0 npm run fleet-prep -- --feature U30-3_5 --dataset 1 --reset --take
//   PKP_E2E_LINE=stable-3_5_0 PROBE_FEATURE=U30-3_5 PROBE_AGENT=ccI07G PROBE_RUN=s1 node bin/probe.js ojs shared/playwright/checks/U30/I07G/i07g.js
//
//   PHASES=author,reread,editor,article (default: all, in that order; each
//   later phase needs the author phase's response on the round)
//
// The article phase sets one premise in the fleet's database that no screen
// of this chunk reaches: submission 1's three round-1 review assignments are
// made completed, publicly visible and considered (the open review display
// needs that); the response itself is confirmed through the review API as
// `dbarnes` (the API no screen calls yet, spec Rule 15). The default theme
// prints no peer review on the article page, so the phase then enables the
// Eidos theme plugin for the journal in the database (and empties the fleet's
// cache/opcache-ds<n>), chooses "Eidos" on screen as `dbarnes`, ticks
// "Publicly Show Reviewer Comments" (Workflow › Review › Setup, the tab's
// own condition) and reads the
// article's "Peer Review" section. Outputs: i07g-results-<run>-ojs.json and
// i07g-summary-<run>-ojs.json beside the snapshots, in
// .reports/<PROBE_FEATURE>/ccI07G/.
const zlib = require('zlib');
const {forEachApp, launch, signIn, signOut, screen, shot, record, loc, note, idle, apiAs, sql, serverLog, outFile} =
    require('../../../probe');
const fs = require('fs');

const PHASES = process.env.PHASES ? process.env.PHASES.split(',') : ['author', 'reread', 'editor', 'article'];
const on = (p) => PHASES.includes(p);
const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);
const SUB = 1;
const ROUND = 1;
const TEXT = 'We thank the reviewers. The figure below shows the revised model.';

/** A w×h PNG of one colour. */
function png(w, h, [r, g, b]) {
    const chunk = (type, data) => {
        const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
        const td = Buffer.concat([Buffer.from(type), data]);
        const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td));
        return Buffer.concat([len, td, crc]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
    const raw = Buffer.alloc((w * 3 + 1) * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; }
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const RED = png(40, 20, [200, 30, 30]).toString('base64');
const BLUE = png(40, 20, [30, 30, 200]).toString('base64');
const GREEN = png(40, 20, [30, 160, 30]).toString('base64');

const shortSrc = (s) => (s == null ? s : /^data:/.test(s) ? `${s.slice(0, 30)}… (${s.length} chars)` : s.replace(/^https?:\/\/127\.0\.0\.1:\d+/, ''));
const shortUrl = (u) => u.replace(/^https?:\/\/[^/]+/, '');

/** Every request the page sends while `fn` runs, except static assets: method, address, status, content types, body size. */
async function traffic(page, fn) {
    const seen = [];
    const onReq = (r) => {
        const u = r.url();
        if (r.method() === 'GET' && !/\/index\.php\/|\/api\//.test(u)) return;
        seen.push({req: r, method: r.method(), url: shortUrl(u), sentType: r.headers()['content-type'] || null, sentBytes: (r.postDataBuffer() || Buffer.alloc(0)).length});
    };
    page.on('request', onReq);
    try { await fn(); } finally { page.off('request', onReq); }
    const out = [];
    for (const s of seen) {
        const res = await s.req.response().catch(() => null);
        let head = null;
        if (res) { try { head = (await res.text()).slice(0, 160).replace(/\s+/g, ' '); } catch (e) { head = null; } }
        out.push({method: s.method, url: s.url, sentType: s.sentType && s.sentType.replace(/; boundary=.*/, '; boundary=…'), sentBytes: s.sentBytes,
            status: res ? res.status() : 'no response', answerType: res ? res.headers()['content-type'] || null : null, answerHead: head,
            failure: s.req.failure() ? s.req.failure().errorText : null});
    }
    return out;
}

const visibleDialogs = (page) => page.locator('[role="dialog"]:visible');
async function dialogTexts(page) {
    const out = [];
    for (const d of await visibleDialogs(page).all()) out.push((await d.innerText().catch(() => '')).trim());
    return out;
}

/** The rich text box of the topmost window: its iframe and TinyMCE editor id. */
async function box(modal) {
    const ifr = modal.locator('iframe').first();
    await ifr.waitFor({timeout: T});
    const id = (await ifr.getAttribute('id') || '').replace(/_ifr$/, '');
    return {ifr, id, frame: modal.frameLocator('iframe').first()};
}

/** The pictures the box shows (address, drawn or not) and those its text, as the form would post it, holds. */
async function pictures(page, b) {
    const frame = await (await b.ifr.elementHandle()).contentFrame();
    await sleep(800);
    const shown = await frame.evaluate(() => [...document.body.querySelectorAll('img')].map((i) => ({src: i.getAttribute('src'), drawn: i.complete && i.naturalWidth > 0, width: i.naturalWidth})));
    const content = await page.evaluate((id) => {
        const ed = window.tinymce && window.tinymce.get(id);
        return ed ? ed.getContent() : null;
    }, b.id);
    const inText = content == null ? null : [...content.matchAll(/<img[^>]*src="([^"]*)"/g)].map((m) => shortSrc(m[1]));
    return {shown: shown.map((s) => ({...s, src: shortSrc(s.src)})), inText, textHead: content == null ? null : shortSrc(content).slice(0, 300)};
}

async function caretToEnd(page, b) {
    await b.frame.locator('body').click();
    await page.keyboard.press('Control+End');
}
/** The browser's paste event on the writing area: a copied picture file (kind file) or copied HTML with a data-URL picture (kind html). */
async function paste(page, b, kind, b64, name) {
    const frame = await (await b.ifr.elementHandle()).contentFrame();
    await frame.evaluate(({kind, b64, name}) => {
        const dt = new DataTransfer();
        if (kind === 'file') {
            const bin = atob(b64); const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            dt.items.add(new File([bytes], name, {type: 'image/png'}));
        } else {
            dt.setData('text/html', `<img src="data:image/png;base64,${b64}" alt="${name}">`);
            dt.setData('text/plain', '');
        }
        document.body.dispatchEvent(new ClipboardEvent('paste', {bubbles: true, cancelable: true, clipboardData: dt}));
    }, {kind, b64, name});
    await sleep(2500);
    await idle(page);
}
async function editorNotices(page) {
    return (await page.locator('.tox-notification:visible').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim());
}

async function authorStage(page, app) {
    await page.goto(app.url(`/index.php/${app.contextPath}/dashboard/mySubmissions?workflowSubmissionId=${SUB}&workflowMenuKey=workflow_3_${ROUND}`));
    await idle(page);
    await page.getByRole('dialog').first().waitFor({timeout: T});
    await idle(page);
}
async function editorStage(page, app) {
    await page.goto(app.url(`/index.php/${app.contextPath}/dashboard/editorial?workflowSubmissionId=${SUB}&workflowMenuKey=workflow_3_${ROUND}`));
    await idle(page);
    await page.getByRole('heading', {name: 'Author Response'}).first().waitFor({timeout: T});
    await page.getByRole('table', {name: 'Author Response'}).locator('tbody tr').filter({hasNotText: 'No Items'}).first().waitFor({timeout: T}).catch(() => {});
    await idle(page);
}
async function cardText(page) {
    const h = page.getByRole('dialog').first().getByRole('heading', {name: 'Author Response', exact: true});
    if (!(await h.count())) return null;
    return (await h.first().locator('xpath=..').innerText().catch(() => '')).trim();
}
async function capture(page, name, extra = {}) {
    const s = await screen(page);
    s.dialogText = await dialogTexts(page);
    Object.assign(s, extra);
    record(name, s);
    await shot(page, name).catch(() => {});
    return s;
}

function storedResponse(app) {
    return sql(app, `select r.response_id, r.user_id, s.locale, left(s.setting_value, 400) from review_round_author_responses r join review_round_author_response_settings s using (response_id) where r.review_round_id = ${ROUND} and s.setting_name = 'authorResponse'`);
}

forEachApp(async (app) => {
    if (app.name !== 'ojs') { log(`${app.name}: no author response window (spec note a), skipped`); return; }
    const results = {line: app.line, dataset: app.dataset};
    const slog = serverLog(app, {match: /./});
    const errs = serverLog(app);
    const {page, close} = await launch(app);
    try {
        // ---- 3.5: the absence read ----
        if (app.line === 'stable-3_5_0') {
            await signIn(page, 'amwandenga', {contextPath: app.contextPath});
            await authorStage(page, app);
            const s = await capture(page, 'v35-author-stage', {card: await cardText(page),
                headings: await page.getByRole('dialog').first().locator('h2, h3, h4').allInnerTexts().catch(() => []),
                submitResponse: await page.getByRole('button', {name: 'Submit Response', exact: true}).count()});
            record('i07g-results', {v35: {url: s.url, card: s.card, headings: s.headings, submitResponse: s.submitResponse}}, {merge: true});
            await signOut(page);
            return;
        }

        // ---- author: the window, three pastes, the submit ----
        if (on('author')) {
            await signIn(page, 'amwandenga', {contextPath: app.contextPath});
            await authorStage(page, app);
            const stage = await capture(page, 'author-stage', {card: await cardText(page)});
            const cardBtn = page.getByRole('dialog').first().getByRole('button', {name: 'Submit Response', exact: true});
            await loc(page, 'the card\'s Submit Response', cardBtn);
            await cardBtn.click();
            const modal = visibleDialogs(page).filter({hasText: 'Submit Your Response to Reviewer Feedback'}).last();
            await modal.waitFor({timeout: T});
            const b = await box(modal);
            await idle(page);
            const submitState = async () => modal.getByRole('button', {name: 'Submit Response', exact: true}).isEnabled().catch(() => null);
            const w0 = await capture(page, 'author-window-empty', {toolbar: await modal.locator('.tox-tbtn').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') || e.getAttribute('title'))),
                boxes: await modal.locator('iframe').count(), submitEnabled: await submitState()});
            await b.frame.locator('body').click();
            await b.frame.locator('body').pressSequentially(TEXT);
            const r = {};
            for (const [key, kind, data, name] of [['file', 'file', RED, 'figure-red.png'], ['html', 'html', BLUE, 'figure-blue']]) {
                await caretToEnd(page, b);
                const from = slog.mark(), errFrom = errs.mark(), at = new Date().toISOString();
                const sent = await traffic(page, () => paste(page, b, kind, data, name));
                r[key] = {at, sent, pictures: await pictures(page, b), notices: await editorNotices(page),
                    serverLines: slog.since(from).slice(-12), serverErrors: errs.since(errFrom)};
                await capture(page, `author-window-after-paste-${key}`, {pictures: r[key].pictures, notices: r[key].notices});
            }
            // tick the contributor, then "Submit Response" in the window
            const boxes = modal.getByRole('checkbox');
            const labels = [];
            for (const cb of await boxes.all()) labels.push(await cb.evaluate((e) => ((document.querySelector(`label[for="${e.id}"]`) || e.closest('label') || {}).innerText || '').trim()));
            const enabledBeforeTick = await submitState();
            await boxes.first().check();
            await idle(page);
            const enabledAfterTick = await submitState();
            const submit = modal.getByRole('button', {name: 'Submit Response', exact: true});
            await loc(page, 'the response window\'s Submit Response', submit);
            const before = await pictures(page, b);
            let posted = null;
            const onReq = (q) => { if (/authorResponse/.test(q.url()) && q.method() !== 'GET') posted = {method: q.method(), url: shortUrl(q.url()), body: q.postData()}; };
            page.on('request', onReq);
            const from = slog.mark(), errFrom = errs.mark();
            const sent = await traffic(page, async () => {
                await submit.click();
                await modal.waitFor({state: 'hidden', timeout: T}).catch(() => {});
                await idle(page);
            });
            page.off('request', onReq);
            let postedPictures = null;
            if (posted && posted.body) {
                try {
                    const j = JSON.parse(posted.body);
                    const html = JSON.stringify(j.authorResponse || j);
                    postedPictures = [...html.matchAll(/<img[^>]*src=\\?"([^"\\]*)\\?"/g)].map((m) => shortSrc(m[1]));
                    posted.bodyHead = shortSrc(html).slice(0, 400);
                } catch (e) { posted.bodyHead = String(posted.body).slice(0, 300); }
                delete posted.body;
            }
            const after = await capture(page, 'author-stage-after-submit', {card: await cardText(page), windowsOpen: await dialogTexts(page)});
            r.submit = {boxes: labels, picturesBeforeSubmit: before, sent, posted, postedPictures, serverLines: slog.since(from).slice(-12), serverErrors: errs.since(errFrom),
                cardAfter: after.card, stored: storedResponse(app)};
            r.stage = {card: stage.card, url: stage.url};
            r.windowEmpty = {toolbar: w0.toolbar, boxes: w0.boxes, submitEnabled: w0.submitEnabled, title: w0.dialogText.slice(-1)[0].slice(0, 700)};
            r.submitStates = {empty: w0.submitEnabled, textAndPicturesNoTick: enabledBeforeTick, ticked: enabledAfterTick};
            results.author = r;
            record('i07g-results', {author: r}, {merge: true});
            log('author', JSON.stringify({sent: r.file.sent, pics: r.file.pictures, html: r.html.pictures, postedPictures, stored: r.submit.stored}, null, 1));
        }

        // ---- reread: "View Submitted Response", same page and after a reload; a paste in the read-only window ----
        if (on('reread')) {
            if (!on('author')) await signIn(page, 'amwandenga', {contextPath: app.contextPath});
            const rr = {};
            const openView = async (name) => {
                const btn = page.getByRole('dialog').first().getByRole('button', {name: 'View Submitted Response', exact: true});
                await btn.waitFor({timeout: T});
                await btn.click();
                const modal = visibleDialogs(page).filter({hasText: 'A review response has been submitted'}).last();
                await modal.waitFor({timeout: T});
                const b = await box(modal);
                await idle(page);
                await sleep(1500);
                const pics = await pictures(page, b);
                await capture(page, name, {pictures: pics});
                return {modal, b, pics};
            };
            const same = await openView('author-reread-same-page');
            rr.samePage = same.pics;
            // sweep: a paste in the window that cannot save
            await caretToEnd(page, same.b);
            const from = slog.mark();
            rr.pasteInReread = {sent: await traffic(page, () => paste(page, same.b, 'file', GREEN, 'figure-green.png')), serverLines: slog.since(from).slice(-8)};
            rr.pasteInReread.pictures = await pictures(page, same.b);
            rr.pasteInReread.submit = {enabled: await same.modal.getByRole('button', {name: 'Submit Response', exact: true}).isEnabled().catch(() => null)};
            await same.modal.getByRole('button', {name: 'Cancel', exact: true}).click();
            await same.modal.waitFor({state: 'hidden', timeout: T}).catch(() => {});
            await idle(page);
            rr.afterCancelWindows = await dialogTexts(page);
            await page.reload();
            await idle(page);
            await page.getByRole('dialog').first().waitFor({timeout: T});
            await idle(page);
            const reloaded = await openView('author-reread-after-reload');
            rr.afterReload = reloaded.pics;
            rr.stored = storedResponse(app);
            await reloaded.modal.getByRole('button', {name: 'Cancel', exact: true}).click();
            await idle(page);
            results.reread = rr;
            record('i07g-results', {reread: rr}, {merge: true});
            log('reread', JSON.stringify(rr, null, 1));
            await signOut(page);
        }

        // ---- editor: the row's "View", the pictures; a paste there, left unsaved ----
        if (on('editor')) {
            const ed = {};
            await signIn(page, 'dbarnes', {contextPath: app.contextPath});
            await editorStage(page, app);
            const table = page.getByRole('table', {name: 'Author Response'});
            await table.getByText('A response was submitted').first().waitFor({timeout: T}).catch(() => {});
            const st = await capture(page, 'editor-stage');
            ed.rows = await table.locator('tbody tr').allInnerTexts();
            const row = table.locator('tbody tr').filter({hasText: 'Mwandenga'}).first();
            const more = row.getByRole('button', {name: /More Actions/});
            await loc(page, 'the author row\'s More Actions', more);
            await more.click();
            await idle(page);
            await page.locator('[role="menu"]:visible').getByText('View', {exact: true}).click();
            const modal = visibleDialogs(page).filter({hasText: 'Author Response to Reviews'}).last();
            await modal.waitFor({timeout: T});
            const b = await box(modal);
            await idle(page);
            await sleep(1500);
            ed.view = await pictures(page, b);
            await capture(page, 'editor-view-window', {pictures: ed.view});
            await caretToEnd(page, b);
            const from = slog.mark(), errFrom = errs.mark();
            ed.paste = {sent: await traffic(page, () => paste(page, b, 'file', GREEN, 'figure-green.png')), serverLines: slog.since(from).slice(-8), serverErrors: errs.since(errFrom)};
            ed.paste.pictures = await pictures(page, b);
            ed.paste.notices = await editorNotices(page);
            await capture(page, 'editor-view-after-paste', {pictures: ed.paste.pictures});
            // leave it changed and unsaved: "Cancel", then what asks
            const asked = [];
            const onDialog = (d) => { asked.push({type: d.type(), message: d.message()}); d.dismiss().catch(() => {}); };
            page.on('dialog', onDialog);
            await modal.getByRole('button', {name: 'Cancel', exact: true}).click();
            await sleep(2000);
            page.off('dialog', onDialog);
            ed.cancel = {browserDialogs: asked, windowsAfter: await dialogTexts(page)};
            ed.storedAfterCancel = storedResponse(app);
            await capture(page, 'editor-stage-after-cancel');
            results.editor = ed;
            record('i07g-results', {editor: ed}, {merge: true});
            log('editor', JSON.stringify(ed, null, 1));
        }

        // ---- article: the response on the published article page and in the open review record ----
        if (on('article')) {
            const ar = {};
            const respId = sql(app, `select response_id from review_round_author_responses where review_round_id = ${ROUND}`).split('\n')[0];
            const rec = sql(app, `select min(reviewer_recommendation_id) from reviewer_recommendations`);
            sql(app, `update review_assignments set is_review_publicly_visible = true, date_confirmed = coalesce(date_confirmed, now()), date_completed = coalesce(date_completed, now()), considered = 3, date_considered = now(), reviewer_recommendation_id = coalesce(reviewer_recommendation_id, ${Number(rec) || 'null'}) where review_round_id = ${ROUND}`);
            ar.premise = sql(app, `select review_id, is_review_publicly_visible, date_completed is not null, considered from review_assignments where review_round_id = ${ROUND} order by 1`);
            if (!on('editor')) await signIn(page, 'dbarnes', {contextPath: app.contextPath});
            await editorStage(page, app);
            const conf = await apiAs(page, 'PUT', `reviews/${SUB}/${ROUND}/authorResponse/${respId}/confirmation`, {markAs: 'confirmed'});
            ar.confirm = {status: conf.status(), body: (await conf.text()).slice(0, 300)};
            await signOut(page);
            const from = slog.mark(), errFrom = errs.mark();
            await page.goto(app.url(`/index.php/${app.contextPath}/article/view/${SUB}`));
            await idle(page);
            await capture(page, 'article-page');
            const readBtn = page.getByRole('button', {name: /response/i});
            ar.responseButtons = await readBtn.allInnerTexts().catch(() => []);
            if (await readBtn.count()) {
                await loc(page, 'the article page\'s response toggle', readBtn.first());
                await readBtn.first().click();
                await idle(page);
                await sleep(1500);
            }
            ar.pictures = await page.locator('img').evaluateAll((els) => els.map((i) => ({src: i.getAttribute('src'), drawn: i.complete && i.naturalWidth > 0, width: i.naturalWidth})).filter((i) => /^(blob|data):/.test(i.src || '')));
            ar.pictures = ar.pictures.map((p) => ({...p, src: shortSrc(p.src)}));
            const resp = page.locator('[class*="authorResponse"]');
            ar.responseBlock = (await resp.first().innerText().catch(() => null));
            await capture(page, 'article-page-response-open', {pictures: ar.pictures});
            ar.serverLines = slog.since(from).filter((l) => /article|peerReviews|blob/.test(l)).slice(-10);
            ar.serverErrors = errs.since(errFrom);
            const api = await page.request.get(app.url(`/index.php/${app.contextPath}/api/v1/peerReviews/open/submissions/${SUB}`));
            let j = null; try { j = await api.json(); } catch (e) { j = null; }
            const resp1 = j && j.reviewRounds && j.reviewRounds[0] && j.reviewRounds[0].authorResponse;
            ar.openRecord = {status: api.status(), rounds: j && j.reviewRounds ? j.reviewRounds.length : null,
                response: resp1 ? shortSrc(JSON.stringify(resp1.response)).slice(0, 400) : resp1};
            // The default theme prints no peer review on the article page; Eidos does (its "Peer Review" tab).
            // Premise: Eidos enabled for the journal in the fleet's database (the fleet's cache emptied so it
            // is read), then chosen on screen as dbarnes (Settings › Website › Appearance › Theme, "Save").
            const eidosDir = require('path').join(require('path').resolve(app.root), 'plugins/themes/eidos');
            if (fs.existsSync(eidosDir)) {
                const ei = {};
                sql(app, `delete from plugin_settings where plugin_name = 'eidostheme' and context_id = 1 and setting_name = 'enabled'`);
                sql(app, `insert into plugin_settings (plugin_name, context_id, setting_name, setting_value, setting_type) values ('eidostheme', 1, 'enabled', '1', 'bool')`);
                const cacheDir = require('path').join(require('path').resolve(app.root), 'cache', `opcache-ds${app.dataset}`);
                if (fs.existsSync(cacheDir)) for (const f of fs.readdirSync(cacheDir)) fs.rmSync(require('path').join(cacheDir, f), {recursive: true, force: true});
                await signIn(page, 'dbarnes', {contextPath: app.contextPath});
                await page.goto(app.url(`/index.php/${app.contextPath}/en/management/settings/website`));
                await idle(page);
                await page.locator('#appearance-button').first().click();
                await idle(page);
                await page.locator('#theme-button').first().click();
                await idle(page);
                const panel = page.locator('[role="tabpanel"]#theme').first();
                ei.options = await panel.locator('select').first().evaluate((s) => [...s.options].map((o) => o.textContent.trim()));
                await panel.locator('select').first().selectOption({label: 'Eidos'});
                await sleep(1500);
                const saved = page.waitForResponse((r) => /\/contexts\/\d+\/theme/.test(r.url()) && r.request().method() !== 'GET', {timeout: T});
                await panel.getByRole('button', {name: 'Save', exact: true}).last().click();
                ei.themeSave = (await saved).status();
                await idle(page);
                // Eidos draws its "Peer Review" tab only with "Publicly Show Reviewer Comments" ticked
                // (Settings › Workflow › Review › "Setup").
                await page.goto(app.url(`/index.php/${app.contextPath}/en/management/settings/workflow`));
                await idle(page);
                await page.getByRole('tab', {name: 'Review', exact: true}).click(); await idle(page);
                await page.getByRole('tab', {name: 'Setup', exact: true}).click(); await idle(page);
                const pub = page.locator('input[name="defaultReviewPublicVisibility"]');
                await loc(page, 'Review › Setup › "Make reviewer comments publicly visible with published content"', pub);
                await pub.check();
                const savedPub = page.waitForResponse((r) => /\/contexts\/\d+/.test(r.url()) && r.request().method() !== 'GET', {timeout: T});
                await page.locator('#reviewSetup').getByRole('button', {name: 'Save', exact: true}).click();
                ei.publicCommentsSave = (await savedPub).status();
                await idle(page);
                await signOut(page);
                const eFrom = slog.mark(), eErr = errs.mark();
                await page.goto(app.url(`/index.php/${app.contextPath}/article/view/${SUB}?section=peer-review`));
                await idle(page);
                // the "?section=" survives no redirect: press the "Peer Review" tab itself
                const tabBtn = page.getByRole('tab', {name: /Peer Review/});
                ei.peerReviewTab = await tabBtn.count();
                if (ei.peerReviewTab) {
                    await loc(page, 'Eidos: the article page\'s "Peer Review" tab', tabBtn.first());
                    await tabBtn.first().click();
                    await idle(page);
                    await sleep(1000);
                }
                await capture(page, 'article-eidos');
                const item = page.locator('.peer-reviews-item-author-response');
                ei.responseItems = await item.count();
                if (ei.responseItems) {
                    ei.itemText = (await item.first().innerText().catch(() => '')).trim().slice(0, 400);
                    const open = item.first().locator('.peer-review-trigger').first();
                    ei.openLabel = (await open.innerText().catch(() => '')).trim();
                    await loc(page, 'Eidos: the author response item\'s button', open);
                    await open.click({timeout: 10_000}).catch((e) => { ei.openError = String(e.message).slice(0, 200); });
                    await idle(page);
                    await sleep(2000);
                }
                ei.pictures = (await page.locator('.peer-review-content-response-text img, .peer-reviews-item-author-response img').evaluateAll((els) => els.map((i) => ({src: i.getAttribute('src'), drawn: i.complete && i.naturalWidth > 0, width: i.naturalWidth}))))
                    .map((p) => ({...p, src: shortSrc(p.src)}));
                ei.responseText = (await page.locator('.peer-review-content-response-text').first().innerText().catch(() => null));
                await capture(page, 'article-eidos-response-open', {pictures: ei.pictures});
                ei.serverLines = slog.since(eFrom).filter((l) => /article|blob/.test(l)).slice(-10);
                ei.serverErrors = errs.since(eErr);
                ar.eidos = ei;
            }
            results.article = ar;
            record('i07g-results', {article: ar}, {merge: true});
            log('article', JSON.stringify(ar, null, 1));
        }
        fs.writeFileSync(outFile('i07g-summary.json'), JSON.stringify(results, null, 1));
    } finally {
        await close();
    }
});
