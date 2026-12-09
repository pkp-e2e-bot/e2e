// U30 claim check, chunk I1: the incidentals row "The 'Request Author Response' page, a round whose
// assigned author's account is disabled" (docs/tracking/incidentals.md, 2026-12-08), and the spec
// lines it bears on: Rule 4 "The 'Request Author Response' page" and Rule 13 "Who is asked, who is
// named" (docs/specs/U30-author-response-to-reviews.md), with their footnotes f and n.
//
// Seeds its own scratch context per app (scratch users only, so the context's own manager may
// disable them: U53 Rule 13), signs in from the roster rule and records every screen with screen().
// This one file is the whole drive: no other script, no input file. Each run keeps its state in
// outFile('i1-state.json') (PROBE_RUN and the app are in the name), so run it twice, r1 and r2,
// at once if you like:
//
//   PROBE_FEATURE=U30 PROBE_AGENT=ccI1 PROBE_RUN=r1 PROBE_NOTES_FEATURE=U30 node bin/probe.js all shared/playwright/checks/U30/I1/i1.js
//   PROBE_FEATURE=U30 PROBE_AGENT=ccI1 PROBE_RUN=r2 PROBE_NOTES_FEATURE=U30 node bin/probe.js all shared/playwright/checks/U30/I1/i1.js
//   PHASES=seed,base,disabled,enabled,send,race,assigned   (default: all; later phases reuse the run's state file)
//
// OJS: every phase. OMP: seed, disabled, enabled (the request page opens there only by its typed
// address, the spec's absence paragraph). OPS has no review stage, so no round and no page: skipped.
//
// Phases (OJS):
//   base     — S4 (two assigned authors, one contributor without account, all enabled): the table,
//              "Request Response", the page as data (Rule 4's texts, "To" chips, greeting), Subject
//              edited and "Cancel" pressed (the way out with a change), nothing sent.
//   disabled — co-author of S1 and sole author of S2 disabled in Users & Roles by the scratch Journal
//              Manager; then the table and "Request Response" (Section Editor, Journal Manager,
//              admin) on S1 and S2: status, page or error, crashes, server log.
//   enabled  — both enabled again; the same press renders the page, "To" chips.
//   send     — S4 "Submit Request" (default "Notify All Authors"): the sent dialog, its controls,
//              "View Submission Summary" pressed; the mail (one message, To, greeting, the copy).
//   race     — S1 and S2: the page opened with every author enabled, the author disabled in another
//              browser by the manager, then "Submit Request": dialog, mail; re-enabled after.
//   assigned — "Notify All Authors" set to assigned authors only; S3 "Submit Request", Escape on the
//              sent dialog; the contributor's mailbox; S3's author opens the response window: the
//              "Authors" boxes list the never-emailed contributor, ticked alone, "Submit Response".
const fs = require('fs');
const {forEachApp, launch, signIn, signOut, screen, shot, record, loc, note, idle, tag, outFile, serverLog, sql} =
    require('../../../probe');

const PHASES = process.env.PHASES ? process.env.PHASES.split(',') : ['seed', 'base', 'disabled', 'enabled', 'send', 'race', 'assigned'];
const on = (p) => PHASES.includes(p);
const log = (...a) => console.log(...a);
const stateFile = () => outFile('i1-state.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// the fleet runs under heavy load: a dashboard address takes longer than the default 30 s "load"
const go = (page, url) => page.goto(url, {waitUntil: 'domcontentloaded', timeout: 120_000});

async function dialogTexts(page) {
    const out = [];
    for (const d of await page.locator('[role="dialog"]:visible').all()) out.push((await d.innerText().catch(() => '')).trim());
    return out;
}
async function buttonState(locator) {
    const count = await locator.count();
    if (!count) return {count};
    const el = locator.first();
    return {count, visible: await el.isVisible().catch(() => null), enabled: await el.isEnabled().catch(() => null), text: (await el.innerText().catch(() => '')).trim()};
}
async function editorStage(page, app, ctx, id, round) {
    await go(page, app.url(`/index.php/${ctx}/dashboard/editorial?workflowSubmissionId=${id}&workflowMenuKey=workflow_3_${round}`));
    await idle(page);
    await page.getByRole('dialog').first().waitFor({timeout: 30_000}).catch(() => {});
    await page.getByRole('heading', {name: 'Author Response'}).first().waitFor({timeout: 30_000}).catch(() => {});
    await page.getByRole('table', {name: 'Author Response'}).locator('tbody tr').filter({hasNotText: 'No Items'}).first().waitFor({timeout: 20_000}).catch(() => {});
    await idle(page);
}
async function captureWorkflow(page, name) {
    const s = await screen(page);
    s.dialogText = await dialogTexts(page);
    s.landedUrl = page.url();
    s.requestResponse = await buttonState(page.getByRole('button', {name: 'Request Response', exact: true}));
    const table = page.getByRole('table', {name: 'Author Response'});
    s.table = null;
    if (await table.count()) {
        s.table = {rows: []};
        for (const tr of await table.locator('tbody tr').all()) s.table.rows.push(await tr.locator('td').evaluateAll((els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim())));
    }
    const wf = page.getByRole('dialog').first();
    const t = await wf.innerText().catch(() => '');
    const i = t.indexOf('PARTICIPANTS'), j = t.search(/Participants/);
    s.participantsText = (i >= 0 ? t.slice(i, i + 600) : (j >= 0 ? t.slice(j, j + 600) : null));
    record(name, s);
    await shot(page, name).catch(() => {});
    return s;
}
async function waitRequestPage(page) {
    await page.getByRole('button', {name: 'Submit Request', exact: true}).waitFor({timeout: 30_000});
    await page.locator('iframe').first().waitFor({timeout: 30_000}).catch(() => {});
    await page.waitForFunction(() => {
        const t = document.querySelector('input[name="subject"], [aria-label="Subject"], input#subject');
        return t && t.value && t.value.length > 0;
    }, null, {timeout: 30_000}).catch(() => {});
    await page.getByText('Loading', {exact: true}).waitFor({state: 'hidden', timeout: 30_000}).catch(() => {});
    await page.waitForFunction(() => { const f = document.querySelector('iframe'); return f && f.contentDocument && f.contentDocument.body && f.contentDocument.body.innerText.length > 20; }, null, {timeout: 30_000}).catch(() => {});
    await idle(page);
}
// Where a press on "Request Response" (or a typed address) lands: the document's status, the page or not.
async function landing(page, app, act) {
    const docs = [];
    const onResp = (r) => { if (r.request().resourceType() === 'document') docs.push({status: r.status(), url: r.url().replace(/^https?:\/\/[^/]+/, '')}); };
    page.on('response', onResp);
    const slog = serverLog(app), from = slog.mark();
    await act();
    await page.waitForURL(/requestAuthorResponse|authorizationDenied/, {timeout: 90_000}).catch(() => {});
    await page.waitForLoadState('load', {timeout: 90_000}).catch(() => {});
    await idle(page);
    const rendered = await page.getByRole('button', {name: 'Submit Request', exact: true}).waitFor({timeout: 15_000}).then(() => true).catch(() => false);
    if (rendered) await waitRequestPage(page);
    page.off('response', onResp);
    return {
        landedUrl: page.url().replace(/^https?:\/\/[^/]+/, ''),
        documents: docs,
        rendered,
        title: await page.title().catch(() => null),
        bodyText: (await page.locator('body').innerText().catch(() => '')).trim().slice(0, 2500),
        serverLog: slog.since(from).slice(0, 20),
    };
}
async function captureRequestPage(page, name, extra = {}) {
    const s = await screen(page);
    Object.assign(s, extra);
    s.browserTitle = await page.title();
    s.h1 = await page.locator('h1').allInnerTexts().catch(() => []);
    s.h2 = await page.locator('h2').evaluateAll((els) => els.map((e) => ({dom: e.textContent.trim(), rendered: e.innerText, transform: getComputedStyle(e).textTransform}))).catch(() => []);
    s.breadcrumb = await page.locator('nav, ol').filter({hasText: 'Request Author Response'}).filter({hasText: 'Dashboard'}).first().evaluate((e) => ({text: e.innerText, links: [...e.querySelectorAll('a')].map((a) => ({text: a.textContent.trim(), href: a.getAttribute('href')}))})).catch(() => null);
    s.frames = [];
    for (const f of await page.locator('iframe').all()) {
        try {
            const body = f.contentFrame().locator('body');
            s.frames.push({id: await f.getAttribute('id'), text: (await body.innerText()).slice(0, 1500)});
        } catch (e) { s.frames.push({error: String(e.message).slice(0, 200)}); }
    }
    s.greeting = s.frames.length && s.frames[0].text ? s.frames[0].text.split('\n').find((l) => l.trim()) : null;
    // the "To" chips: the text between "To\nTo" and "Add CC/BCC"; the aria between them names any box or button
    const mt = (s.text && s.text.main) || '';
    const tm = mt.match(/\nTo\nTo\n([\s\S]*?)\nAdd CC\/BCC/);
    const am = JSON.stringify(s.aria || '').match(/text: To To [^"\\]*([\s\S]*?)button \\"Add CC\/BCC/);
    s.to = {chips: tm ? tm[1].split('\n').filter(Boolean) : null, ariaBetween: am ? am[0].slice(0, 300) : null};
    s.to.editable = am ? /textbox|combobox|button/.test(am[1]) : null;
    s.textboxes = [];
    for (const t of await page.getByRole('textbox').all()) s.textboxes.push({name: await t.getAttribute('aria-label') || await t.getAttribute('name'), value: await t.inputValue().catch(() => null), visible: await t.isVisible()});
    s.buttons = await page.getByRole('button').filter({visible: true}).allInnerTexts().catch(() => []);
    s.findTemplate = await page.getByRole('searchbox').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') || e.placeholder)).catch(() => []);
    s.switchLanguage = await page.getByRole('button', {name: /Switch to/}).allInnerTexts().catch(() => []);
    record(name, s);
    await shot(page, name).catch(() => {});
    return s;
}
async function submitRequest(page, name) {
    const answers = [];
    const onResp = (r) => { if (/authorResponse\/requestResponse/.test(r.url())) answers.push({method: r.request().method(), status: r.status()}); };
    page.on('response', onResp);
    await page.getByRole('button', {name: 'Submit Request', exact: true}).click();
    await page.getByRole('dialog').filter({hasText: /Request for review response sent|Error/}).waitFor({timeout: 30_000}).catch(() => {});
    await idle(page);
    page.off('response', onResp);
    const s = await screen(page);
    s.answers = answers;
    s.dialogText = await dialogTexts(page);
    const dlg = page.getByRole('dialog').filter({hasText: /Request for review response sent|Error/}).last();
    s.dialogControls = {
        buttons: await dlg.getByRole('button').evaluateAll((els) => els.map((e) => ({text: e.textContent.trim(), label: e.getAttribute('aria-label')}))).catch(() => []),
        links: await dlg.getByRole('link').evaluateAll((els) => els.map((e) => ({text: e.textContent.trim(), href: e.getAttribute('href')}))).catch(() => []),
    };
    record(name, s);
    await shot(page, name).catch(() => {});
    return s;
}
async function mailOf(app, to, contains, timeoutMs = 25_000) {
    try {
        const m = await app.mail.find({to, contains, timeoutMs});
        const full = await app.mail.fullMessage(m.ID);
        const text = full.Text || '';
        return {subject: full.Subject, from: full.From, to: full.To, cc: full.Cc, greeting: (text.match(/(Hello|Dear)[^\n]*/) || [null])[0], opening: text.slice(0, 500)};
    } catch (e) {
        return {none: true, error: String(e.message).slice(0, 160)};
    }
}
// Settings › Users & Roles: the scratch manager disables or enables an account through the row menu.
async function setDisabled(page, app, ctx, username, fullName, disable, name) {
    const {UsersListPage, DisableUserWindow} = require('../../../pages/UsersManagementPages.js');
    const list = new UsersListPage(page, ctx);
    await go(page, app.url(`/index.php/${ctx}/management/settings/access`));
    await list.table.locator('tbody tr').first().waitFor({timeout: 60_000});
    await idle(page);
    const row = list.row(`${username}@mail.test`);
    await row.first().waitFor({timeout: 30_000});
    const before = {labels: null, disabledIcon: await list.disabledIcon(row).count()};
    const action = disable ? 'Disable User' : 'Enable User';
    await list.openMenu(row);
    before.labels = (await page.getByRole('menuitem').allInnerTexts()).map((x) => x.trim());
    await page.getByRole('menuitem', {name: action, exact: true}).click();
    const win = new DisableUserWindow(page, `${disable ? 'Disable' : 'Enable'} ${fullName}`);
    await win.expectForm();
    const ws = await screen(page);
    ws.dialogText = await dialogTexts(page);
    if (disable) await win.reason.fill(`I1 probe: disabled to open the request page (${name}).`);
    await win.ok();
    await idle(page);
    await page.reload({waitUntil: 'domcontentloaded', timeout: 120_000});
    await idle(page);
    await list.table.locator('tbody tr').first().waitFor({timeout: 30_000});
    const after = {disabledIcon: await list.disabledIcon(list.row(`${username}@mail.test`)).count()};
    after.db = sql(app, `select disabled from users where username='${username}'`).trim();
    const out = {action, before, window: ws.dialogText, after};
    record(name, {...ws, out});
    log(`[${name}]`, JSON.stringify(out));
    return out;
}

forEachApp(async (app) => {
    if (app.name === 'ops') { log('OPS: no review stage, no round, no request page; skipped (K5 owns the OPS denial).'); return; }
    const isOJS = app.name === 'ojs';
    let sc = fs.existsSync(stateFile()) ? JSON.parse(fs.readFileSync(stateFile(), 'utf8')) : {};
    const save = () => fs.writeFileSync(stateFile(), JSON.stringify(sc, null, 2));
    const done = (name, data) => { record(`i1-${name}`, data); log(`[${name}]`, JSON.stringify(data).slice(0, 2500)); };

    if (on('seed')) {
        const t = tag('u30i1');
        const u = {mgr: `${t}m`, se: `${t}se`, au1: `${t}a1`, co1: `${t}c1`, au2: `${t}a2`, au3: `${t}a3`, au4: `${t}a4`, co4: `${t}c4`, rv: `${t}rv`};
        const names = {
            mgr: ['Mira', 'Manager'], se: ['Sol', 'Editor'], au1: ['Ama', 'Asante'], co1: ['Cyril', 'Coauthor'],
            au2: ['Bo', 'Baptiste'], au3: ['Dee', 'Dlamini'], au4: ['Eli', 'Eriksen'], co4: ['Fay', 'Fournier'], rv: ['Rowan', 'Reviewer'],
        };
        const roles = {mgr: ['manager'], se: ['sectionEditor'], rv: ['externalReviewer']};
        const c = await app.api.createContext({
            tag: t, context: {name: `U30 I1 ${t}`, supportedLocales: ['en', 'fr_CA']},
            users: Object.keys(u).map((k) => ({username: u[k], roles: roles[k] || ['author'], givenName: names[k][0], familyName: names[k][1]})),
        });
        const contrib = {cora: {givenName: 'Cora', familyName: 'Contrib', email: `${t}cora@mail.test`}, finn: {givenName: 'Finn', familyName: 'Free', email: `${t}finn@mail.test`}, gus: {givenName: 'Gus', familyName: 'Guest', email: `${t}gus@mail.test`}};
        // OMP's reviewer wizard has no "Recommendation" field (the seed refuses the key there)
        const review = (k) => [{reviewers: [{username: u.rv, status: 'completed', ...(isOJS ? {recommendation: 'accept'} : {}), comments: `I1 review comments ${k} ${t}.`}]}];
        const sub = async (key, submitter, extra) => {
            const title = `U30 I1 ${key} ${t}`;
            const r = await app.api.createSubmission({
                tag: `${t}${key.toLowerCase()}`, context: t, submitter, title, decisions: ['sendExternalReview'],
                participants: [{username: u.se, role: 'sectionEditor'}, ...(extra.participants || [])],
                contributors: extra.contributors || [],
                reviewRounds: review(key),
            });
            return {id: r.submissionId, round: r.reviewRounds[0].id, title};
        };
        sc = {tag: t, users: u, names, contrib, contextId: c.contextId, subs: {}};
        // S1: submitter + assigned co-author (not a contributor) + a contributor without account
        sc.subs.S1 = await sub('S1', u.au1, {participants: [{username: u.co1, role: 'author'}], contributors: [contrib.cora]});
        // S2: the submitter is the sole assigned author
        sc.subs.S2 = await sub('S2', u.au2, {});
        if (isOJS) {
            // S3: sole assigned author + a contributor (for "Notify All Authors" at assigned-only)
            sc.subs.S3 = await sub('S3', u.au3, {contributors: [contrib.finn]});
            // S4: two assigned authors + a contributor, all enabled: the ordinary send
            sc.subs.S4 = await sub('S4', u.au4, {participants: [{username: u.co4, role: 'author'}], contributors: [contrib.gus]});
        }
        save();
        done('seed', sc);
    }

    const t = sc.tag, u = sc.users, N = sc.names;
    const full = (k) => `${N[k][0]} ${N[k][1]}`;
    const reqUrl = (s) => app.url(`/index.php/${t}/reviewResponse/requestAuthorResponse?stageId=3&reviewRoundId=${s.round}&submissionId=${s.id}`);
    const {page, close} = await launch(app);
    const mg = await launch(app); // the scratch Journal Manager's own browser (Users & Roles)
    for (const pg of [page, mg.page]) { pg.setDefaultNavigationTimeout(120_000); pg.setDefaultTimeout(60_000); }
    try {
        await signIn(mg.page, u.mgr, {contextPath: t});

        // ---- base: Rule 4's page on S4, all enabled; Subject edited, then "Cancel" ----
        if (on('base') && isOJS) {
            const S4 = sc.subs.S4;
            await signIn(page, u.se, {contextPath: t});
            await editorStage(page, app, t, S4.id, S4.round);
            const st = await captureWorkflow(page, 'base-S4-stage');
            const l = await landing(page, app, () => page.getByRole('button', {name: 'Request Response', exact: true}).click());
            const rp = await captureRequestPage(page, 'base-S4-request-page', {landing: l});
            await loc(page, 'I1 request page: "Submit Request"', page.getByRole('button', {name: 'Submit Request', exact: true}));
            await loc(page, 'I1 request page: "Cancel"', page.getByRole('button', {name: 'Cancel', exact: true}));
            await loc(page, 'I1 request page: Subject box', page.getByRole('textbox', {name: 'Subject'}));
            // leave with a change: Subject edited, then "Cancel"
            const asked = [];
            const onDialog = async (d) => { asked.push({type: d.type(), message: d.message()}); await d.accept().catch(() => {}); };
            page.on('dialog', onDialog);
            const subj = page.getByRole('textbox', {name: 'Subject'});
            await subj.click();
            await subj.press('End');
            await subj.pressSequentially(' (edited)');
            await subj.blur();
            const mailBefore = {au4: await app.mail.count({to: `${u.au4}@mail.test`, contains: S4.title}), co4: await app.mail.count({to: `${u.co4}@mail.test`, contains: S4.title})};
            await page.getByRole('button', {name: 'Cancel', exact: true}).click();
            await sleep(2500);
            const inPage = await dialogTexts(page);
            const stillOnPage = /requestAuthorResponse/.test(page.url());
            let confirmButtons = null;
            if (stillOnPage && inPage.length) confirmButtons = await page.locator('[role="dialog"]:visible').last().getByRole('button').allInnerTexts();
            await page.waitForURL(/dashboard\/editorial/, {timeout: 15_000}).catch(() => {});
            await idle(page);
            const back = await captureWorkflow(page, 'base-S4-after-cancel');
            page.off('dialog', onDialog);
            await sleep(3000);
            const mailAfter = {au4: await app.mail.count({to: `${u.au4}@mail.test`, contains: S4.title}), co4: await app.mail.count({to: `${u.co4}@mail.test`, contains: S4.title})};
            done('base', {
                stage: {rows: st.table && st.table.rows, requestResponse: st.requestResponse},
                landing: {landedUrl: l.landedUrl, documents: l.documents, rendered: l.rendered, serverLog: l.serverLog},
                page: {title: rp.browserTitle, h1: rp.h1, h2: rp.h2, breadcrumb: rp.breadcrumb, to: rp.to, greeting: rp.greeting, switchLanguage: rp.switchLanguage, findTemplate: rp.findTemplate, buttons: rp.buttons, subject: rp.textboxes.find((x) => /subject/i.test(x.name || ''))},
                cancel: {browserDialogs: asked, inPageDialogs: inPage, confirmButtons, stillOnPageAfter2500ms: stillOnPage, landed: back.landedUrl, roundInUrl: back.landedUrl.includes(`workflow_3_${S4.round}`), requestResponse: back.requestResponse},
                mail: {before: mailBefore, after: mailAfter},
            });
        }

        // ---- disabled: S1's co-author and S2's sole author disabled, then the page ----
        if (on('disabled')) {
            const d1 = await setDisabled(mg.page, app, t, u.co1, full('co1'), true, 'disable-co1');
            const d2 = await setDisabled(mg.page, app, t, u.au2, full('au2'), true, 'disable-au2');
            const out = {disable: {co1: d1.after, au2: d2.after, menuBefore: d1.before.labels}, opens: {}};
            const who = isOJS ? [['se', u.se], ['mgr', u.mgr], ['admin', 'admin']] : [['se', u.se], ['mgr', u.mgr]];
            for (const [lvl, user] of who) {
                const pg = lvl === 'mgr' ? mg.page : page;
                if (lvl !== 'mgr') await signIn(pg, user, lvl === 'admin' ? {} : {contextPath: t});
                for (const key of ['S1', 'S2']) {
                    const S = sc.subs[key];
                    const name = `disabled-${key}-${lvl}`;
                    let st = null;
                    let l;
                    if (isOJS) {
                        await editorStage(pg, app, t, S.id, S.round);
                        st = await captureWorkflow(pg, `${name}-stage`);
                        l = await landing(pg, app, () => pg.getByRole('button', {name: 'Request Response', exact: true}).click());
                    } else {
                        l = await landing(pg, app, () => go(pg, reqUrl(S)));
                    }
                    const s = await captureRequestPage(pg, `${name}-landing`, {landing: l});
                    out.opens[`${key}-${lvl}`] = {
                        stageRows: st && st.table && st.table.rows, requestResponse: st && st.requestResponse,
                        landedUrl: l.landedUrl, documents: l.documents, rendered: l.rendered, title: l.title,
                        bodyText: l.bodyText.slice(0, 600), serverLog: l.serverLog, to: l.rendered ? s.to : null, greeting: l.rendered ? s.greeting : null,
                    };
                }
            }
            done('disabled', out);
        }

        // ---- enabled: both enabled again, the same press ----
        if (on('enabled')) {
            const e1 = await setDisabled(mg.page, app, t, u.co1, full('co1'), false, 'enable-co1');
            const e2 = await setDisabled(mg.page, app, t, u.au2, full('au2'), false, 'enable-au2');
            await signIn(page, u.se, {contextPath: t});
            const out = {enable: {co1: e1.after, au2: e2.after, menuBefore: e1.before.labels}, opens: {}};
            for (const key of ['S1', 'S2']) {
                const S = sc.subs[key];
                let st = null, l;
                if (isOJS) {
                    await editorStage(page, app, t, S.id, S.round);
                    st = await captureWorkflow(page, `enabled-${key}-stage`);
                    l = await landing(page, app, () => page.getByRole('button', {name: 'Request Response', exact: true}).click());
                } else {
                    l = await landing(page, app, () => go(page, reqUrl(S)));
                }
                const s = await captureRequestPage(page, `enabled-${key}-landing`, {landing: l});
                out.opens[key] = {breadcrumb: s.breadcrumb && s.breadcrumb.text, stageRows: st && st.table && st.table.rows, landedUrl: l.landedUrl, documents: l.documents, rendered: l.rendered, serverLog: l.serverLog, to: s.to, greeting: s.greeting};
            }
            done('enabled', out);
        }

        // ---- send: S4 "Submit Request", default "Notify All Authors"; "View Submission Summary" ----
        if (on('send') && isOJS) {
            const S4 = sc.subs.S4;
            await signIn(page, u.se, {contextPath: t});
            await editorStage(page, app, t, S4.id, S4.round);
            await landing(page, app, () => page.getByRole('button', {name: 'Request Response', exact: true}).click());
            const rp = await captureRequestPage(page, 'send-S4-request-page');
            const sent = await submitRequest(page, 'send-S4-sent');
            const link = page.getByRole('dialog').last().getByRole('link', {name: 'View Submission Summary', exact: true});
            await loc(page, 'I1 sent dialog: "View Submission Summary"', link);
            const linkCount = await link.count();
            if (linkCount) await link.click();
            await page.waitForURL(/dashboard\/editorial/, {timeout: 20_000}).catch(() => {});
            await idle(page);
            const back = await captureWorkflow(page, 'send-S4-after-link');
            const mail = {
                au4: await mailOf(app, `${u.au4}@mail.test`, S4.title),
                co4: await mailOf(app, `${u.co4}@mail.test`, S4.title),
                gus: await mailOf(app, sc.contrib.gus.email, S4.title),
            };
            await sleep(3000);
            mail.counts = {au4: await app.mail.count({to: `${u.au4}@mail.test`, contains: S4.title}), co4: await app.mail.count({to: `${u.co4}@mail.test`, contains: S4.title}), gus: await app.mail.count({to: sc.contrib.gus.email, contains: S4.title})};
            done('send', {to: rp.to, greetingOnPage: rp.greeting, answers: sent.answers, dialog: sent.dialogText, controls: sent.dialogControls, linkCount, landed: back.landedUrl, roundInUrl: back.landedUrl.includes(`workflow_3_${S4.round}`), mail});
        }

        // ---- race: page open with every author enabled, the author disabled meanwhile, then "Submit Request" ----
        if (on('race') && isOJS) {
            const out = {};
            await signIn(page, u.se, {contextPath: t});
            for (const [key, who] of [['S1', 'co1'], ['S2', 'au2']]) {
                const S = sc.subs[key];
                await editorStage(page, app, t, S.id, S.round);
                const l = await landing(page, app, () => page.getByRole('button', {name: 'Request Response', exact: true}).click());
                const rp = await captureRequestPage(page, `race-${key}-request-page`, {landing: l});
                const dis = await setDisabled(mg.page, app, t, u[who], full(who), true, `race-disable-${who}`);
                const slog = serverLog(app), from = slog.mark();
                const sent = await submitRequest(page, `race-${key}-sent`);
                const sLines = slog.since(from).slice(0, 20);
                // leave the dialog through its own link when it is the sent dialog, OK when Error
                const okBtn = page.getByRole('dialog').last().getByRole('button', {name: 'OK', exact: true});
                if (await okBtn.count()) { await okBtn.click(); await idle(page); }
                const mail = {};
                for (const k of key === 'S1' ? ['au1', 'co1'] : ['au2']) mail[k] = await mailOf(app, `${u[k]}@mail.test`, S.title, 15_000);
                if (key === 'S1') mail.cora = await mailOf(app, sc.contrib.cora.email, S.title, 15_000);
                const en = await setDisabled(mg.page, app, t, u[who], full(who), false, `race-enable-${who}`);
                // the table afterwards (a request recorded?)
                await editorStage(page, app, t, S.id, S.round);
                const st = await captureWorkflow(page, `race-${key}-stage-after`);
                out[key] = {to: rp.to, greetingOnPage: rp.greeting, disabledMeanwhile: dis.after, answers: sent.answers, dialog: sent.dialogText, controls: sent.dialogControls, serverLog: sLines, mail, reEnabled: en.after, stageAfter: {rows: st.table && st.table.rows, requestResponse: st.requestResponse}};
                if (key === 'S1') {
                    out[key].authorView = null;
                }
            }
            // what the author S2's submitter now sees (the card follows the request flag, Rule 6)
            await signIn(page, u.au2, {contextPath: t});
            await go(page, app.url(`/index.php/${t}/dashboard/mySubmissions?workflowSubmissionId=${sc.subs.S2.id}&workflowMenuKey=workflow_3_${sc.subs.S2.round}`));
            await idle(page);
            await page.getByRole('dialog').first().waitFor({timeout: 30_000}).catch(() => {});
            await idle(page);
            const av = await screen(page);
            av.dialogText = await dialogTexts(page);
            record('race-S2-author-view', av);
            await shot(page, 'race-S2-author-view').catch(() => {});
            out.S2.authorCard = {heading: await page.getByRole('dialog').first().getByRole('heading', {name: 'Author Response', exact: true}).count(), submit: await buttonState(page.getByRole('dialog').first().getByRole('button', {name: 'Submit Response', exact: true}))};
            done('race', out);
        }

        // ---- assigned: "Notify All Authors" at assigned-only; S3 send, Escape; the author's "Authors" boxes ----
        if (on('assigned') && isOJS) {
            const S3 = sc.subs.S3;
            const p = mg.page;
            await go(p, app.url(`/index.php/${t}/management/settings/workflow#emails`));
            await idle(p);
            const emailsTab = p.getByRole('tab', {name: 'Emails', exact: true});
            await emailsTab.waitFor({timeout: 30_000});
            await emailsTab.click();
            await idle(p);
            const radios = p.locator('input[name="notifyAllAuthors"]');
            await radios.first().waitFor({timeout: 30_000});
            const radiosBefore = await radios.evaluateAll((els) => els.map((e) => ({value: e.value, checked: e.checked, label: (document.querySelector(`label[for="${e.id}"]`) || e.closest('label') || {}).innerText})));
            const assignedRadio = p.locator('input[name="notifyAllAuthors"][value="false"], input[name="notifyAllAuthors"][value="0"]').first();
            await assignedRadio.check();
            await p.getByRole('tabpanel', {name: 'Emails', exact: true}).getByRole('button', {name: 'Save', exact: true}).first().click();
            await p.getByText('Saved').first().waitFor({timeout: 15_000}).catch(() => {});
            await idle(p);
            await p.reload({waitUntil: 'domcontentloaded', timeout: 120_000});
            await idle(p);
            await p.getByRole('tab', {name: 'Emails', exact: true}).click();
            await idle(p);
            const radiosAfter = await radios.evaluateAll((els) => els.map((e) => ({value: e.value, checked: e.checked})));
            record('assigned-settings', {...(await screen(p)), radiosBefore, radiosAfter});

            await signIn(page, u.se, {contextPath: t});
            await editorStage(page, app, t, S3.id, S3.round);
            await landing(page, app, () => page.getByRole('button', {name: 'Request Response', exact: true}).click());
            const rp = await captureRequestPage(page, 'assigned-S3-request-page');
            const sent = await submitRequest(page, 'assigned-S3-sent');
            // Escape on the sent dialog itself
            const dlg = page.getByRole('dialog').filter({hasText: 'Request for review response sent'}).last();
            const hadDialog = await dlg.count();
            if (hadDialog) await dlg.press('Escape');
            await page.waitForURL(/dashboard\/editorial/, {timeout: 20_000}).catch(() => {});
            await idle(page);
            const back = await captureWorkflow(page, 'assigned-S3-after-escape');
            const mail = {au3: await mailOf(app, `${u.au3}@mail.test`, S3.title)};
            await sleep(4000);
            mail.finnCount = await app.mail.count({to: sc.contrib.finn.email, contains: S3.title});
            // the author's response window: the "Authors" boxes
            await signIn(page, u.au3, {contextPath: t});
            await go(page, app.url(`/index.php/${t}/dashboard/mySubmissions?workflowSubmissionId=${S3.id}&workflowMenuKey=workflow_3_${S3.round}`));
            await idle(page);
            const wf = page.getByRole('dialog').first();
            await wf.waitFor({timeout: 30_000});
            const cardBtn = wf.getByRole('button', {name: 'Submit Response', exact: true});
            await cardBtn.waitFor({timeout: 30_000});
            await cardBtn.click();
            const modal = page.locator('[role="dialog"]:visible').filter({hasText: 'Submit Your Response to Reviewer Feedback'}).last();
            await modal.waitFor({timeout: 30_000});
            await modal.locator('iframe').first().waitFor({timeout: 30_000});
            await page.waitForFunction(() => (window.tinymce?.get() || []).some((e) => e.initialized), null, {timeout: 30_000}).catch(() => {});
            await idle(page);
            const ws = await screen(page);
            ws.dialogText = await dialogTexts(page);
            const boxes = [];
            for (const cb of await modal.getByRole('checkbox').all()) boxes.push({label: await cb.evaluate((e) => (document.querySelector(`label[for="${e.id}"]`) || e.closest('label') || {}).innerText || e.getAttribute('aria-label')), checked: await cb.isChecked()});
            record('assigned-S3-author-window', {...ws, boxes});
            await shot(page, 'assigned-S3-author-window').catch(() => {});
            const body = modal.frameLocator('iframe').first().locator('body');
            await body.click();
            await body.pressSequentially('We answer for Finn Free alone.');
            const finnBox = modal.getByRole('checkbox', {name: /Finn Free/});
            await finnBox.check();
            await idle(page);
            const submitBtn = modal.getByRole('button', {name: 'Submit Response', exact: true});
            const submitState = await buttonState(submitBtn);
            const posts = [];
            const onResp = (r) => { if (/authorResponse/.test(r.url()) && r.request().method() !== 'GET') posts.push({method: r.request().method(), status: r.status()}); };
            page.on('response', onResp);
            await submitBtn.click();
            await modal.waitFor({state: 'hidden', timeout: 30_000}).catch(() => {});
            await idle(page);
            page.off('response', onResp);
            const after = await screen(page);
            after.dialogText = await dialogTexts(page);
            record('assigned-S3-after-submit', after);
            // the editor's table names the submitter
            await signIn(page, u.se, {contextPath: t});
            await editorStage(page, app, t, S3.id, S3.round);
            const st = await captureWorkflow(page, 'assigned-S3-stage-after-response');
            // put the setting back
            await go(p, app.url(`/index.php/${t}/management/settings/workflow#emails`));
            await idle(p);
            await p.getByRole('tab', {name: 'Emails', exact: true}).click();
            await idle(p);
            await p.locator('input[name="notifyAllAuthors"][value="true"], input[name="notifyAllAuthors"][value="1"]').first().check();
            await p.getByRole('tabpanel', {name: 'Emails', exact: true}).getByRole('button', {name: 'Save', exact: true}).first().click();
            await idle(p);
            done('assigned', {radiosBefore, radiosAfter, to: rp.to, greetingOnPage: rp.greeting, answers: sent.answers, dialog: sent.dialogText, controls: sent.dialogControls, escape: {hadDialog, landed: back.landedUrl, roundInUrl: back.landedUrl.includes(`workflow_3_${S3.round}`)}, mail, boxes, submitState, posts, windowStillOpen: await modal.isVisible().catch(() => false), stageAfter: st.table && st.table.rows});
        }
    } finally {
        await mg.close().catch(() => {});
        await close();
    }
});
