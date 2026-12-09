// U14 claim check, chunk SW (the drift sweep of 2026-12-09): the lines the
// kept checks' outputs (K1, K2, K3, K4, C14, Ks01, Ks27, I28 and the walks)
// do not settle.
// Spec: docs/specs/U14-reader-comments-and-moderation.md — Rule 2b's address
// ending in "/" and carrying one more part (104–111, scenario 1 at 466–474),
// the Actors row "Open the Comments page" at the site address (55, scenario 6
// at 688–697), Rule 6c's "Show 1 more comments" (195–199, scenario 7 at
// 701–713).
//
// Seeds two scratch contexts of its own on each app: "off" (public comments
// off; a manager, a reader) and "on" (public comments on; a manager and a
// reader; one published article carrying 26 approved comments). Phases:
//   seed     the two contexts and the article
//   off      the manager at the Comments page's address, its "/" end and its
//            "/x" end, setting off (Rule 2b)
//   oncontrol the same three addresses on the "on" context (the control)
//   site     the site address ".../index.php/index/management/settings/userComments"
//            signed out and as the Site Administrator (Actors row 55, S6)
//   more     OJS: the article signed out: the part's heading, 25 comments,
//            "Show 1 more comments"; press it; 26 and no button (Rule 6c, S7)
//   foreign  OJS: the "off" context's Reader (no role in "on") signs in on the
//            "on" context, writes and reports on a second article carrying one
//            approved comment; the manager's Hidden/Needs Approval and Reported
//            tabs and the report row; signed out the control (Actors rows 51
//            and 52, scenario 16)
//
//   PROBE_FEATURE=U14 PROBE_AGENT=ccSW PROBE_NOTES_FEATURE=U14 PROBE_RUN=r1 \
//     bin/app-lock.sh shared <app> -- node bin/probe.js <app> shared/playwright/checks/U14/SW/sw.js
//   (run twice per app, PROBE_RUN=r1 and r2; outputs in .reports/U14/ccSW/)
//   PHASES=seed,off,… narrows; later phases reuse sw-state-<app>.json from the seed phase.
const fs = require('fs');
const path = require('path');
const {forEachApp, launch, signIn, signOut, screen, shot, record, loc, note, tag, outDir} =
    require('../../../probe');

const ALL_PHASES = ['seed', 'off', 'oncontrol', 'site', 'more', 'foreign'];
const PHASES = process.env.PHASES ? process.env.PHASES.split(',') : ALL_PHASES;
const on = (p) => PHASES.includes(p);
const log = (...a) => console.log('[sw]', new Date().toISOString().slice(11, 19), ...a);
const stateFile = (app) => path.join(outDir(), `sw-state-${app.name}.json`);
const T = 30_000;

async function snap(page, name, extra = {}) {
    let s;
    try {
        s = await screen(page);
    } catch (e) {
        s = {url: page.url(), title: await page.title().catch(() => null), error: String(e.message).slice(0, 300)};
    }
    Object.assign(s, extra);
    record(name, s);
    await shot(page, name).catch(() => {});
    return s;
}

/** What an address answers: final URL, status, headings, the "Access denied." text, a login form. */
async function readAddress(page, app, address, name) {
    const resp = await page.goto(app.url(address)).catch((e) => ({error: String(e.message)}));
    const status = resp && resp.status ? resp.status() : null;
    const body = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
    const read = {
        address,
        status,
        finalUrl: page.url(),
        h1: await page.locator('h1').allInnerTexts().catch(() => []),
        accessDenied: /Access denied\./.test(body),
        commentsHeading: await page.getByRole('heading', {name: 'Comments', exact: true}).count(),
        loginForm: await page.locator('input#username, input[name="username"]').count(),
        notices: (body.match(/No (journal|press) was found that matched your request\.|No server in context!/g) || []),
        bodyHead: body.slice(0, 400),
    };
    await snap(page, name, {read});
    log(name, JSON.stringify(read));
    return read;
}

forEachApp(async (app) => {
    const isOjs = app.name === 'ojs';
    await app.api.bootstrapProbe(app.contextPath);
    let st;
    if (on('seed')) {
        const off = tag('u14swof');
        const onc = tag('u14swon');
        // The "off" context's Reader is the other journal's reader of scenario 16: a name of its own.
        const roster = (t) => [
            {username: `${t}mgr`, roles: ['manager'], givenName: 'Mona', familyName: 'Manager'},
            t === off ? {username: `${t}rd`, roles: ['reader'], givenName: 'Otto', familyName: 'Outsider'}
                : {username: `${t}rd`, roles: ['reader'], givenName: 'Rita', familyName: 'Reader'},
            {username: `${t}au`, roles: ['author'], givenName: 'Ada', familyName: 'Author'},
        ];
        const offContext = await app.api.createContext({tag: off, users: roster(off)});
        const onContext = await app.api.createContext({tag: onc, enablePublicComments: true, users: roster(onc)});
        const sub = await app.api.createSubmission({
            tag: `${onc}s`, context: onc, submitter: `${onc}au`, published: true, title: `SW article ${onc}`,
            userComments: Array.from({length: 26}, (_, i) => ({user: `${onc}rd`, text: `SW bulk comment ${String(i + 1).padStart(2, '0')}.`, approved: true})),
        });
        const sub2 = await app.api.createSubmission({
            tag: `${onc}t`, context: onc, submitter: `${onc}au`, published: true, title: `SW article two ${onc}`,
            userComments: [{user: `${onc}rd`, text: `SW approved comment ${onc}.`, approved: true}],
        });
        st = {off, on: onc, offContext, onContext, submissionId: sub.submissionId, comments: (sub.userComments || []).length, submissionId2: sub2.submissionId};
        fs.writeFileSync(stateFile(app), JSON.stringify(st, null, 2));
        record('seed', st);
        log('seeded', off, onc, sub.submissionId, st.comments);
    } else {
        st = JSON.parse(fs.readFileSync(stateFile(app), 'utf8'));
    }
    const addr = (ctx) => `/index.php/${ctx}/management/settings/userComments`;

    const {page, close} = await launch(app);
    page.setDefaultTimeout(T);
    const browserDialogs = [];
    page.on('dialog', async (d) => { browserDialogs.push({type: d.type(), message: d.message(), url: page.url()}); await d.dismiss().catch(() => {}); });
    try {
        if (on('off')) {
            await signIn(page, `${st.off}mgr`, {contextPath: st.off});
            const r = [];
            r.push(await readAddress(page, app, addr(st.off), 'off-mgr-bare'));
            r.push(await readAddress(page, app, `${addr(st.off)}/`, 'off-mgr-slash'));
            r.push(await readAddress(page, app, `${addr(st.off)}/x`, 'off-mgr-x'));
            record('off-summary', r.map((x) => ({address: x.address, finalUrl: x.finalUrl, accessDenied: x.accessDenied, commentsHeading: x.commentsHeading})));
            await signOut(page);
        }
        if (on('oncontrol')) {
            await signIn(page, `${st.on}mgr`, {contextPath: st.on});
            const r = [];
            r.push(await readAddress(page, app, addr(st.on), 'on-mgr-bare'));
            await loc(page, 'the Comments page heading', page.getByRole('heading', {name: 'Comments', exact: true}));
            r.push(await readAddress(page, app, `${addr(st.on)}/`, 'on-mgr-slash'));
            r.push(await readAddress(page, app, `${addr(st.on)}/x`, 'on-mgr-x'));
            record('on-summary', r.map((x) => ({address: x.address, finalUrl: x.finalUrl, accessDenied: x.accessDenied, commentsHeading: x.commentsHeading})));
            await signOut(page);
        }
        if (on('site')) {
            await signOut(page);
            const anon = await readAddress(page, app, '/index.php/index/management/settings/userComments', 'site-anon');
            await signIn(page, 'admin', {contextPath: st.on});
            const admin = await readAddress(page, app, '/index.php/index/management/settings/userComments', 'site-admin');
            record('site-summary', {anon: {finalUrl: anon.finalUrl, loginForm: anon.loginForm}, admin: {finalUrl: admin.finalUrl, status: admin.status, notices: admin.notices}});
            await signOut(page);
        }
        if (on('more') && isOjs) {
            await signOut(page);
            await page.goto(app.url(`/index.php/${st.on}/article/view/${st.submissionId}`));
            const block = page.locator('#public-comments');
            await block.waitFor();
            await block.scrollIntoViewIfNeeded();
            // The comments arrive after the block (a fetch of their own): wait for the 25th before counting.
            await block.locator('article').nth(24).waitFor({timeout: 15_000}).catch(() => {});
            const moreBtn = page.getByRole('button', {name: /^Show \d+ more comments?$/});
            const before = {
                partHeadings: await block.getByRole('heading', {level: 3}).allInnerTexts().catch(() => []),
                comments: await block.locator('article').count(),
                moreButtons: await moreBtn.allInnerTexts().catch(() => []),
            };
            await loc(page, 'the "Show 1 more comments" button', moreBtn);
            await snap(page, 'more-before', {before});
            log('more-before', JSON.stringify(before));
            let after = null;
            if (before.moreButtons.length) {
                await moreBtn.first().click();
                await block.locator('article').nth(25).waitFor({timeout: 15_000}).catch(() => {});
                const texts = await block.locator('article').allInnerTexts().catch(() => []);
                after = {
                    comments: texts.length,
                    moreButtons: await moreBtn.allInnerTexts().catch(() => []),
                    last: (texts[texts.length - 1] || '').replace(/\s+/g, ' ').slice(0, 160),
                };
                await snap(page, 'more-after', {after});
                log('more-after', JSON.stringify(after));
            }
            record('more-summary', {before, after});
            if (before.moreButtons.includes('Show 1 more comments')) note('Rule 6c at 26 approved comments: the part\'s button reads "Show 1 more comments" (`getByRole(\'button\', {name: /^Show \\d+ more comments?$/})`); the 26th comment is appended after the press and the button goes.');
        }
        if (on('foreign') && isOjs) {
            const BOX = 'What do you think about this publication? Type your comments here.';
            const NEW = "A comment from another journal's reader.";
            const REASON = "Reported by another journal's reader.";
            const approvedText = `SW approved comment ${st.on}.`;
            const article = `/index.php/${st.on}/article/view/${st.submissionId2}`;
            await signOut(page);
            await signIn(page, `${st.off}rd`, {contextPath: st.on});
            await page.goto(app.url(article));
            const block = page.locator('#public-comments');
            await block.locator('article').first().waitFor().catch(() => {});
            const approved = block.locator('article').filter({hasText: approvedText}).first();
            // Read the box before the menu: an open "…" menu hides the rest of the page from role queries.
            const boxCount = await page.getByRole('textbox', {name: BOX}).count();
            const submitCount = await block.getByRole('button', {name: 'Submit', exact: true}).count();
            await approved.getByRole('button').first().click();
            const menu = (await page.getByRole('menuitem').allInnerTexts().catch(() => [])).map((x) => x.trim());
            const landingRead = {box: boxCount, submit: submitCount, menu};
            await snap(page, 'foreign-landing', {landingRead});
            await page.keyboard.press('Escape');
            log('foreign-landing', JSON.stringify(landingRead));
            const box = page.getByRole('textbox', {name: BOX});
            await box.fill(NEW);
            const post = page.waitForResponse((r) => /\/api\/v1\/comments$/.test(r.url()) && r.request().method() === 'POST', {timeout: T}).catch(() => null);
            await block.getByRole('button', {name: 'Submit', exact: true}).click();
            const resp = await post;
            const mine = block.locator('article').filter({hasText: NEW}).first();
            await mine.waitFor({timeout: 15_000}).catch(() => {});
            const texts = (await block.locator('article').allInnerTexts().catch(() => [])).map((x) => x.replace(/\s+/g, ' ').trim());
            const written = {status: resp ? resp.status() : null, boxValue: await box.inputValue().catch(() => null), firstArticle: texts[0] || null, articles: texts.length};
            await snap(page, 'foreign-written', {written});
            log('foreign-written', JSON.stringify(written));
            await approved.getByRole('button').first().click();
            await page.getByRole('menuitem', {name: 'Report', exact: true}).click();
            const dialog = page.getByRole('dialog', {name: 'Report Comment'});
            await dialog.waitFor().catch(() => {});
            await dialog.getByRole('textbox').fill(REASON);
            const rep = page.waitForResponse((r) => /\/reports$/.test(r.url()) && r.request().method() === 'POST', {timeout: T}).catch(() => null);
            await dialog.getByRole('button', {name: 'Submit', exact: true}).click();
            const repResp = await rep;
            await dialog.waitFor({state: 'hidden', timeout: 10_000}).catch(() => {});
            const reported = {status: repResp ? repResp.status() : null, dialogOpen: await dialog.count()};
            await snap(page, 'foreign-reported', {reported});
            log('foreign-reported', JSON.stringify(reported));
            await signOut(page);
            await signIn(page, `${st.on}mgr`, {contextPath: st.on});
            await page.goto(app.url(addr(st.on)));
            await page.getByRole('tab', {name: 'Hidden/Needs Approval'}).click();
            await page.getByRole('row', {name: /another journal's reader/}).first().waitFor({timeout: 15_000}).catch(() => {});
            const pendingRows = (await page.getByRole('row').allInnerTexts().catch(() => [])).map((x) => x.replace(/\s+/g, ' ').trim());
            await snap(page, 'foreign-mgr-needs-approval', {pendingRows});
            await page.getByRole('tab', {name: 'Reported'}).click();
            const repRow = page.getByRole('row', {name: new RegExp(approvedText.replace(/\./g, '\\.'))}).first();
            await repRow.waitFor({timeout: 15_000}).catch(() => {});
            const reportedRows = (await page.getByRole('row').allInnerTexts().catch(() => [])).map((x) => x.replace(/\s+/g, ' ').trim());
            await repRow.getByRole('button').first().click();
            await page.getByRole('menuitem', {name: 'View Comment'}).click();
            const panel = page.getByRole('dialog').last();
            const reportsTable = panel.getByRole('table', {name: 'Reports'});
            // The table shows "No one has reported this comment yet" until its own fetch returns: wait for the reason.
            await reportsTable.getByRole('row', {name: /Reported by another journal's reader/}).waitFor({timeout: 15_000}).catch(() => {});
            const reportRows = (await reportsTable.getByRole('row').allInnerTexts().catch(() => [])).map((x) => x.replace(/\s+/g, ' ').trim());
            await snap(page, 'foreign-mgr-reported-panel', {reportedRows, reportRows});
            log('foreign-mgr', JSON.stringify({pendingRows, reportedRows, reportRows}));
            await signOut(page);
            await page.goto(app.url(article));
            await block.locator('article').first().waitFor().catch(() => {});
            const outTexts = (await block.locator('article').allInnerTexts().catch(() => [])).map((x) => x.replace(/\s+/g, ' ').trim());
            await snap(page, 'foreign-out', {outTexts});
            log('foreign-out', JSON.stringify(outTexts));
            record('foreign-summary', {landingRead, written, reported, pendingRows, reportedRows, reportRows, outTexts});
        }
        record('browser-dialogs', browserDialogs);
    } finally {
        await close();
    }
});
