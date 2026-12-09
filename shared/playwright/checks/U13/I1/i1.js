// U13 claim check, chunk I1 (housekeeping 2026-12-09): the incidentals row on
// `…/article/downloadSuppFile/<submissionId>` (the redirect kept for OJS 2 supplementary-file
// addresses) on a published article that has a galley without a file, and the spec lines it bears on:
// Fields "Galley links" / "Additional files" (95, 97, 206), Rule 10 (309–324) and Rule 13 (371–398).
// Spec: docs/specs/U13-article-landing-page-and-reading.md; footnotes e, f, q7, q10.
//
//   PROBE_NOTES_FEATURE=U13 PROBE_FEATURE=U13 PROBE_AGENT=ccI1 PROBE_RUN=r1 node bin/probe.js ojs shared/playwright/checks/U13/I1/i1.js
//   (the same with `ops`, and with PROBE_RUN=r2 for the second run; `omp` runs the read-only controls)
//   PHASES=seed,draft,versions,reads,supp,jats,comp,omp   (default: all; later phases read the state file
//   outFile('i1-state.json'), i.e. `i1-state-<run>-<app>.json` in the agent folder, so a phase re-runs alone).
//   A full app run takes 5–9 minutes: start it in the background, inside `bash bin/app-lock.sh shared <app> --`.
//   Server log lines are the fleet's: other agents' contexts appear in `serverLog`; read the lines naming u13i1.
//
// Scratch contexts per app (OJS, OPS; tag prefix u13i1):
//   G  en + fr_CA; category "cat"; OJS one published issue Vol. 1 No. 1 (2026). Users mg manager, au author
//      (submitter), rd reader.
//      L   at Production: PDF, HTML (fr_CA), Data (Data Set), Remote; "Draft" added on screen with its upload
//          wizard cancelled (no file, no remote address); order changed on screen ("Data" first, then "Remote");
//          published on screen (OJS into Vol. 1 No. 1); category "cat".
//      O   published: PDF (URL Path "pdf"), Print (none), Remote.
//      VB  published PDF ("pdf") + Print; a second version made on screen and published, "pdf" kept.
//      VC  the same with the copy's PDF renamed "pdfnew" before the publish.
//      N   published PDF (none); a second version made on screen and left unpublished; its PDF given the URL
//          Path "pdfv2" on screen half way (Rule 13c's two ends).
//      PP  published PDF, the version's URL Path seeded (OPS2).
//      S   (OJS) published PDF + Remote; T published PDF only; R published Remote only (no file at all);
//          U at Production with PDF + Remote, unpublished (downloadSuppFile matrix).
//      J   (OJS, phase jats) published PDF + Data (Data Set) with the JATS XML seeded public (Rule 10's JATS link).
//   F  manager; "Usage statistics display options" bar; FA published PDF, Data (Data Set), Notes (Other):
//      "Data Set" made not supplementary, then dependent, on screen (Rule 10's component ends).
// OMP: read-only controls on publicknowledge (signed out).
// No assertions: the script records, the reader judges.
const fs = require('fs');
const path = require('path');
const {forEachApp, launch, signIn, signOut, screen, shot, record, loc, note, idle, tag, serverLog, drainJobs, outFile} = require('../../../probe');

const T = 30_000;
const ALL = ['seed', 'draft', 'versions', 'reads', 'supp', 'jats', 'comp', 'omp'];
const PHASES = (process.env.PHASES || ALL.join(',')).split(',');
const on = (p) => PHASES.includes(p);
const log = (...a) => console.log('[i1]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 1500) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));

// The landing page's galley lists, side column order and notices.
const GALLEYS = () => {
    const f = (s) => (s || '').replace(/\s+/g, ' ').trim();
    const sr = (e) => !!(e && (e.classList.contains('pkp_screen_reader') || e.closest('.pkp_screen_reader')));
    const root = document.querySelector('.obj_article_details, .obj_preprint_details');
    const out = {title: document.title, h1: [...document.querySelectorAll('h1')].map((h) => f(h.innerText))};
    out.notices = [...document.querySelectorAll('.cmp_notification')].map((n) => f(n.innerText));
    if (!root) { out.root = null; out.body = f(document.body.innerText).slice(0, 300); return out; }
    out.blocks = [...root.querySelectorAll('.item.galleys')].map((b) => {
        const h = b.querySelector('h2, h3');
        return {heading: h ? f(h.textContent) : null, headingScreenReaderOnly: h ? sr(h) : null, ulClass: b.querySelector('ul')?.className || null,
            links: [...b.querySelectorAll('a')].map((a) => ({t: f(a.innerText), h: a.getAttribute('href'), cls: a.className}))};
    });
    out.sideOrder = [...(root.querySelector('.entry_details')?.children || [])].map((c) => {
        const h = c.querySelector('h2,h3');
        return `${c.tagName.toLowerCase()}.${String(c.className).replace(/\s+/g, '.')}${h ? ` [${f(h.textContent)}${sr(h) ? ' (sr)' : ''}]` : ''}`;
    });
    out.versions = [...root.querySelectorAll('.item.published .versions li')].map((li) => ({t: f(li.innerText), a: li.querySelector('a')?.getAttribute('href') || null}));
    return out;
};
// A reader page as data.
const READER = () => {
    const f = (s) => (s || '').replace(/\s+/g, ' ').trim();
    const h = document.querySelector('header.header_view');
    const notice = document.querySelector('.galley_view_notice_message');
    return {title: document.title, header: h ? f(h.innerText) : null,
        ret: h?.querySelector('a.return')?.getAttribute('href') || null, titleLink: h?.querySelector('a.title')?.getAttribute('href') || null,
        download: h?.querySelector('a.download')?.getAttribute('href') || null,
        notice: notice ? f(notice.innerText) : null, iframe: document.querySelector('.galley_view iframe')?.getAttribute('src') || null};
};
// Summaries on a listing page.
const SUMMARIES = () => [...document.querySelectorAll('.obj_article_summary, .obj_preprint_summary')].map((x) => ({
    title: (x.querySelector('.title')?.innerText || '').replace(/\s+/g, ' ').trim(),
    galleys: [...x.querySelectorAll('.galleys_links a, a.obj_galley_link')].map((a) => ({t: a.innerText.replace(/\s+/g, ' ').trim(), h: a.getAttribute('href')}))}));

forEachApp(async (app) => {
    const isOJS = app.name === 'ojs';
    const isOPS = app.name === 'ops';
    const isOMP = app.name === 'omp';
    const statePath = outFile('i1-state.json');
    const S = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, 'utf8')) : {};
    const save = () => fs.writeFileSync(statePath, JSON.stringify(S, null, 1));
    const fact = (k, v) => { record('i1-facts', {[k]: v}, {merge: true}); log(`[${app.name} ${k}]`, JSON.stringify(v).slice(0, 2500)); };
    const PDF = isOPS ? 'preprint.pdf' : 'article.pdf';
    const HTML = isOPS ? 'preprint.html' : 'article.html';
    const view = isOPS ? 'preprint' : 'article';
    const strip = (u) => (u || '').replace(app.baseURL, '').replace(/^https?:\/\/127\.0\.0\.1:\d+/, '');
    const slog = serverLog(app);

    // ------------------------------------------------------------------ seed
    if (on('seed') && !S.seeded && !isOMP) {
        const t = tag('u13i1');
        S.t = t;
        const ctxBase = (p, name) => ({name: `U13 I1 ${name} ${p}`, acronym: 'IONE', contactName: 'I1 Contact', contactEmail: `${p}c@mail.test`});
        const u = (p, k, roles, g, fam) => ({username: `${p}${k}`, roles, givenName: g, familyName: fam});
        const mk = async (key, spec, users) => {
            const p = `${t}${key}`;
            const r = await app.api.createContext({tag: p, context: ctxBase(p, key), users, ...spec});
            return {path: r.path || p, contextId: r.contextId, issues: r.issues || null, u: Object.fromEntries(users.map((x) => [x.username.slice(p.length), x.username]))};
        };
        const pg = `${t}g`;
        const gSpec = {context: {...ctxBase(pg, 'galleys'), supportedLocales: ['en', 'fr_CA'], supportedSubmissionLocales: ['en', 'fr_CA'], supportedFormLocales: ['en', 'fr_CA']},
            categories: [{path: 'cat', title: 'Cat'}]};
        if (isOJS) gSpec.issues = [{volume: 1, number: 1, year: 2026, published: true}];
        S.G = await mk('g', gSpec, [u(pg, 'mg', ['manager'], 'Mia', 'Manager'), u(pg, 'au', ['author'], 'Ari', 'Author'), u(pg, 'rd', ['reader'], 'Rae', 'Reader')]);
        const pf = `${t}f`;
        S.F = await mk('f', {themeOptions: {displayStats: 'bar'}}, [u(pf, 'mg', ['manager'], 'Fay', 'Manager'), u(pf, 'au', ['author'], 'Fin', 'Author')]);
        save();
        const prod = isOJS ? {files: [{file: 'article.pdf'}], decisions: ['skipExternalReview', 'sendToProduction']} : {};
        const inIssue = isOJS ? {issue: {volume: 1, number: 1, year: 2026}} : {};
        const sub = async (ctx, key, spec) => {
            try {
                const r = await app.api.createSubmission({tag: `${t}${key}`, context: ctx.path, submitter: ctx.u.au, title: `I1 ${key} ${t}`, ...spec});
                log('seed', key, r.submissionId, r.publicationId, JSON.stringify(r.galleys));
                return {id: r.submissionId, pub: r.publicationId, galleys: (r.galleys || []).map((g) => ({id: g.id, label: g.label, urlPath: g.urlPath || null, submissionFileId: g.submissionFileId ?? null}))};
            } catch (e) { log('seed FAILED', key, String(e.message).slice(0, 600)); return {error: String(e.message).slice(0, 600)}; }
        };
        const G = S.G;
        const remote = {label: 'Remote', urlRemote: app.url(`/index.php/${G.path}/about`)};
        S.s = {};
        S.s.L = await sub(G, 'lists', {...prod, categories: ['cat'],
            galleys: [{label: 'PDF', file: PDF}, {label: 'HTML', locale: 'fr_CA', file: HTML}, {label: 'Data', file: PDF, genre: 'Data Set'}, remote]});
        S.s.O = await sub(G, 'open', {published: true, ...inIssue, galleys: [{label: 'PDF', file: PDF, urlPath: 'pdf'}, {label: 'Print', file: PDF}, remote]});
        const two = [{label: 'PDF', file: PDF, urlPath: 'pdf'}, {label: 'Print', file: PDF}];
        S.s.VB = await sub(G, 'vb', {published: true, ...inIssue, galleys: two});
        S.s.VC = await sub(G, 'vc', {published: true, ...inIssue, galleys: two});
        S.s.N = await sub(G, 'n', {published: true, ...inIssue, galleys: [{label: 'PDF', file: PDF}]});
        S.s.PP = await sub(G, 'pp', {published: true, ...inIssue, urlPath: `${t}pp`, galleys: [{label: 'PDF', file: PDF}]});
        if (isOJS) {
            S.s.S = await sub(G, 's', {published: true, ...inIssue, galleys: [{label: 'PDF', file: PDF}, remote]});
            S.s.T = await sub(G, 'tt', {published: true, ...inIssue, galleys: [{label: 'PDF', file: PDF}]});
            S.s.R = await sub(G, 'r', {published: true, ...inIssue, galleys: [remote]});
            S.s.U = await sub(G, 'u', {...prod, galleys: [{label: 'PDF', file: PDF}, remote]});
        }
        S.s.FA = await sub(S.F, 'fa', {published: true, galleys: [{label: 'PDF', file: PDF}, {label: 'Data', file: PDF, genre: 'Data Set'}, {label: 'Notes', file: PDF, genre: 'Other'}]});
        S.seeded = true;
        save();
        record('i1-seed', S);
    }
    if (!isOMP && !S.seeded) { log('no state; run seed first'); return; }
    if (PHASES.length === 1 && PHASES[0] === 'seed') return;
    if (isOMP && !on('omp')) return;

    // ------------------------------------------------------------------ browser and helpers
    const {page, close} = await launch(app);
    const jsDialogs = [];
    page.on('dialog', (d) => {
        jsDialogs.push({at: Date.now(), type: d.type(), message: flat(d.message(), 300), url: strip(page.url())});
        d.accept().catch(() => {});
    });
    const dialogsSince = (s) => jsDialogs.filter((d) => d.at >= s);

    async function snap(name, extra = {}) {
        let s;
        try { s = await screen(page); } catch (e) { s = {url: page.url(), error: String(e.message).slice(0, 200)}; }
        Object.assign(s, extra);
        record(name, s);
        await shot(page, name).catch(() => {});
        return s;
    }
    async function sect(name, fn) {
        try { return await fn(); } catch (e) {
            log(`[${name} FAILED]`, String(e.stack || e).split('\n').slice(0, 4).join(' | '));
            fact(`${name}.FAILED`, String(e.message || e).slice(0, 600));
            await snap(`zz-failed-${name.replace(/[^a-z0-9]+/gi, '-')}`).catch(() => {});
            return null;
        }
    }
    let who = 'visitor';
    const as = async (user, ctx) => { await signIn(page, user, {contextPath: ctx}); await idle(page); who = user; };
    const visitor = async () => { await signOut(page).catch(() => {}); who = 'visitor'; };
    const wfUrl = (ctx, sid, key) => app.url(`/index.php/${ctx}/dashboard/editorial?workflowSubmissionId=${sid}${key ? `&workflowMenuKey=${key}` : ''}`);
    const pageOf = (ctx, id, rest = '', l = 'en') => `/index.php/${ctx}${l ? `/${l}` : ''}/${view}/view/${id}${rest}`;

    // Open an address as typed: the navigation chain, the final address, the page's galley lists or reader,
    // and the server log lines it wrote.
    async function typed(url, name) {
        const chain = [];
        const onResp = (r) => { try { if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) chain.push({url: strip(r.url()), status: r.status(), location: r.headers().location || null, disposition: r.headers()['content-disposition'] || null}); } catch (e) { /* none */ } };
        page.on('response', onResp);
        const from = slog.mark();
        const dlP = page.waitForEvent('download', {timeout: 8000}).then((d) => d, () => null);
        const resp = await page.goto(app.url(url)).catch((e) => ({err: String(e.message).slice(0, 200)}));
        let dl = null;
        if (resp && resp.err) dl = await dlP;
        await idle(page).catch(() => {});
        await sleep(300);
        page.off('response', onResp);
        const data = await page.evaluate(GALLEYS).catch((e) => ({err: String(e.message).slice(0, 200)}));
        const rd = await page.evaluate(READER).catch(() => null);
        await sleep(400);
        const out = {typed: url, who, status: resp && typeof resp.status === 'function' ? resp.status() : null, gotoErr: resp && resp.err, finalUrl: strip(page.url()), chain,
            title: data.title, h1: data.h1, notices: data.notices, bodyStart: flat(await page.locator('body').innerText().catch(() => ''), 240),
            reader: rd && rd.header ? rd : null, links: (data.blocks || []).map((b) => b.links.map((l) => `${l.t} ${l.h}`)),
            download: dl ? {file: dl.suggestedFilename()} : null, serverLog: slog.since(from).map((l) => flat(l, 400))};
        await snap(name, {typed: out, galleys: data});
        log(name, out.status, out.finalUrl, out.title, out.serverLog.length ? `LOG ${out.serverLog.join(' || ').slice(0, 400)}` : '');
        return out;
    }
    async function lists(url, name) {
        await page.goto(app.url(url)); await idle(page); await sleep(300);
        const g = await page.evaluate(GALLEYS);
        await snap(name, {galleys: g, who});
        return g;
    }
    // Press a link: where it goes, or what it downloads.
    async function press(locator, name) {
        const before = page.url();
        const chain = [];
        const onResp = (r) => { try { if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) chain.push({url: strip(r.url()), status: r.status(), location: r.headers().location || null}); } catch (e) { /* none */ } };
        page.on('response', onResp);
        const out = {href: await locator.getAttribute('href').catch(() => null), text: flat(await locator.innerText().catch(() => null), 100), from: strip(before)};
        const dlP = page.waitForEvent('download', {timeout: 20000}).then((d) => ({d}), () => null);
        const navP = page.waitForURL((x) => x.href !== before, {timeout: 20000, waitUntil: 'load'}).then(() => ({nav: true}), () => new Promise(() => {}));
        await locator.click();
        const r = await Promise.race([dlP, navP, sleep(21000).then(() => null)]);
        if (r && r.d) { out.kind = 'download'; out.file = r.d.suggestedFilename(); await sleep(800); } else if (r && r.nav) { out.kind = 'navigation'; await idle(page).catch(() => {}); await sleep(500); } else out.kind = 'nothing';
        page.off('response', onResp);
        out.after = strip(page.url());
        out.chain = chain;
        out.title = await page.title().catch(() => null);
        out.reader = await page.evaluate(READER).catch(() => null);
        await snap(name, {press: out});
        return out;
    }

    // --- workflow helpers (K2's, as driven there)
    async function fillVersionDetailsIfPresent(scope) {
        for (const [sel, val] of [['select[name="versionStage"]', 'VoR'], ['select[name="versionIsMinor"]', 'false']]) {
            const el = scope.locator(sel);
            if (await el.isVisible().catch(() => false)) {
                if (!(await el.inputValue().catch(() => ''))) await el.selectOption(val).catch(() => {});
            }
        }
    }
    async function publishNow(name, {backIssue} = {}) {
        const s = {};
        const waitPublish = () => page.waitForResponse((r) => /\/publications\/\d+\/publish/.test(r.url()) && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
        if (isOJS) {
            const {PublicationScreen} = require(path.join(app.suiteDir, 'pages', 'PublicationMetadataPages.js'));
            const pub = new PublicationScreen(page, null);
            const button = page.locator('[data-cy="workflow-controls-right"]').getByRole('button', {name: /^(Schedule For Publication|Publish)$/});
            await button.waitFor({state: 'visible', timeout: T});
            s.button = flat(await button.innerText().catch(() => null), 60);
            await sleep(800);
            await button.click();
            const panel = page.locator('[data-cy="active-modal"]').filter({hasText: 'Review Publishing Details'}).last();
            const confirm = page.getByRole('dialog').filter({hasText: 'Are you sure you want to publish this?'});
            const which = () => Promise.race([
                panel.locator('select[name="versionStage"]').waitFor({state: 'visible', timeout: 15_000}).then(() => 'panel'),
                confirm.waitFor({state: 'visible', timeout: 15_000}).then(() => 'confirm'),
            ]).catch(() => null);
            let opened = await which();
            if (!opened) { s.secondPress = true; await button.click({timeout: 5_000}).catch(() => {}); opened = await which(); }
            s.opened = opened;
            await idle(page);
            if (opened !== 'confirm') {
                await fillVersionDetailsIfPresent(panel);
                if (backIssue) {
                    const back = panel.getByRole('radio', {name: 'Assign To Current/Back Issue'});
                    await back.waitFor({state: 'visible', timeout: T});
                    await pub.awaitAssignmentPreselected(panel).catch(() => {});
                    await back.check();
                    await pub.selectIssueOption(panel, backIssue);
                }
                await panel.getByRole('button', {name: 'Confirm', exact: true}).click();
                await confirm.waitFor({state: 'visible', timeout: T});
            }
            s.confirm = flat(await confirm.innerText().catch(() => ''), 400);
            const done = waitPublish();
            await confirm.getByRole('button', {name: 'Publish', exact: true}).click();
            const r = await done;
            s.status = r ? r.status() : null;
            await page.getByRole('button', {name: 'Unpublish', exact: true}).waitFor({state: 'visible', timeout: T}).catch(() => {});
        } else {
            const postControl = page.getByRole('button', {name: 'Post', exact: true});
            await postControl.first().waitFor({state: 'visible', timeout: T});
            await postControl.first().click();
            const confirm = page.getByRole('dialog').filter({hasText: 'Are you sure you want to post this?'});
            await confirm.waitFor({state: 'visible', timeout: T});
            await idle(page);
            await fillVersionDetailsIfPresent(confirm);
            s.confirm = flat(await confirm.innerText().catch(() => ''), 400);
            const done = waitPublish();
            await confirm.getByRole('button', {name: 'Post', exact: true}).last().click();
            const r = await done;
            s.status = r ? r.status() : null;
            await page.getByRole('button', {name: 'Unpost', exact: true}).waitFor({state: 'visible', timeout: T}).catch(() => {});
        }
        await idle(page);
        await snap(name, {publish: s});
        return s;
    }
    async function createNewVersion(name) {
        const link = page.getByRole('link', {name: 'Create New Version', exact: true});
        await link.waitFor({state: 'visible', timeout: T}).catch(() => {});
        if (!(await link.isVisible().catch(() => false))) return {offered: false};
        await sleep(1500);
        await link.click();
        const w = page.getByRole('dialog').filter({has: page.locator('select[name="versionStage"]')}).last();
        await w.locator('select[name="versionStage"]').waitFor({state: 'visible', timeout: T});
        await idle(page); await sleep(1000);
        await fillVersionDetailsIfPresent(w);
        await snap(`${name}-window`);
        const r = page.waitForResponse((x) => /\/publications\/\d+\/version/.test(x.url()) && x.request().method() === 'POST', {timeout: T}).catch(() => null);
        await w.getByRole('button', {name: 'Confirm', exact: true}).click();
        const resp = await r;
        let newPub = null;
        if (resp) { try { newPub = (await resp.json()).id; } catch (e) { /* none */ } }
        await w.waitFor({state: 'detached', timeout: T}).catch(() => {});
        await idle(page);
        return {offered: true, status: resp && resp.status(), newPub};
    }
    // The Galleys page through the suite's page objects (required inside fn: base-test reads the app env).
    function galleyPage(ctx) {
        const {WorkflowPage} = require('../../../pages/WorkflowPage.js');
        const {GalleyManager} = require('../../../pages/GalleysPages.js');
        return new GalleyManager(page, new WorkflowPage(page, ctx, isOPS ? {labels: {publicationGroup: 'Preprint'}} : {}));
    }
    async function setGalleyUrlPath(ctx, sid, pub, label, value, name) {
        const gm = galleyPage(ctx);
        await gm.open(sid, pub);
        const win = await gm.openEdit(label);
        const before = await win.urlPathBox().inputValue().catch(() => null);
        await win.type(win.urlPathBox(), value);
        const r = await win.save();
        await idle(page);
        const rows = await gm.labels().catch(() => null);
        await snap(name, {urlPath: {before, after: value, status: r && r.status(), rows}});
        return {before, status: r && r.status(), rows};
    }

    try {
        const G = S.G; const F = S.F; const s = S.s || {};
        const gPage = (id, rest = '', l = 'en') => pageOf(G.path, id, rest, l);
        const gid = (x, label) => ((x.galleys || []).find((g) => g.label === label) || {}).id;

        // ============================================================ OMP: read-only controls
        if (isOMP) {
            await sect('omp', async () => {
                const out = {};
                await visitor();
                out.articleSupp = await typed('/index.php/publicknowledge/en/article/downloadSuppFile/1', 'om-01-article-downloadSuppFile-1');
                out.catalogSupp = await typed('/index.php/publicknowledge/en/catalog/downloadSuppFile/1', 'om-02-catalog-downloadSuppFile-1');
                fact('omp', out);
            });
            return;
        }

        // ============================================================ draft: Rule 10's file-less galley, the order, the publish (L)
        if (on('draft')) await sect('draft', async () => {
            const out = S.draftOut || {};
            const L = s.L;
            await as(G.u.mg, G.path);
            const gm = galleyPage(G.path);
            if (!S.lDraft) {
                await gm.open(L.id, L.pub);
                out.seededRows = await gm.labels();
                await snap('dr-01-galleys-page-seeded', {rows: out.seededRows});
                await loc(page, 'Galleys page: "Add galley"', gm.addButton());
                const win = await gm.openCreate();
                await win.type(win.labelBox(), 'Draft');
                await win.save();
                const {galleyUploadWizard} = require('../../../pages/GalleysPages.js');
                const wiz = galleyUploadWizard(page);
                await wiz.expectOpen();
                await idle(page);
                out.wizardComponents = await wiz.componentSelect().locator('option').allInnerTexts().catch(() => null);
                await snap('dr-02-draft-wizard-open', {components: out.wizardComponents});
                await gm.cancelWizard();
                await idle(page);
                out.rowsWithDraft = await gm.labels();
                await snap('dr-03-galleys-page-with-draft', {rows: out.rowsWithDraft});
                S.lDraft = true; save();
            }
            // the preview page's order before and after an order change on the Galleys page
            if (!S.lOrdered) {
                out.previewBefore = await lists(gPage(L.id, `/version/${L.pub}`), 'dr-04-preview-before-order');
                await gm.open(L.id, L.pub);
                out.rowsBeforeOrder = await gm.labels();
                await gm.startOrdering();
                const target = ['Data', 'Remote', ...out.rowsBeforeOrder.filter((x) => !['Data', 'Remote'].includes(x))];
                await gm.arrange(target);
                const r = await gm.saveOrder();
                out.orderSave = r && r.status();
                await gm.reload();
                out.rowsAfterOrder = await gm.labels();
                await snap('dr-05-galleys-page-after-order', {rows: out.rowsAfterOrder});
                out.previewAfter = await lists(gPage(L.id, `/version/${L.pub}`), 'dr-06-preview-after-order');
                S.lOrdered = true; save();
            }
            if (!S.lPublished) {
                await page.goto(wfUrl(G.path, L.id, `publication_${L.pub}_titleAbstract`)); await idle(page); await sleep(800);
                // a run stopped after the publish but before the state save: already published
                const already = page.getByRole('button', {name: isOPS ? 'Unpost' : 'Unpublish', exact: true});
                if (await already.waitFor({state: 'visible', timeout: 8000}).then(() => true, () => false)) { S.lPublished = true; save(); }
            }
            if (!S.lPublished) {
                out.publish = await publishNow('dr-07-published', isOJS ? {backIssue: /Vol\. 1 No\. 1/} : {});
                S.lPublished = out.publish.status === 200; save();
            }
            S.draftOut = out; save();
            fact('draft', out);
        });

        // ============================================================ versions: VB, VC published v2; N unpublished v2 (13c)
        if (on('versions')) await sect('versions', async () => {
            const out = S.versionsOut || {};
            await as(G.u.mg, G.path);
            S.v2 = S.v2 || {};
            for (const k of ['VB', 'VC', 'N']) {
                const x = s[k];
                const o = out[k] || {};
                if (!S.v2[k] || !S.v2[k].pub) {
                    await page.goto(wfUrl(G.path, x.id, `publication_${x.pub}_titleAbstract`)); await idle(page); await sleep(800);
                    o.version = await createNewVersion(`ve-${k}-01-create`);
                    S.v2[k] = {pub: o.version.newPub}; save();
                }
                const np = S.v2[k].pub;
                if (!np) { out[k] = o; continue; }
                if (k === 'VC' && !S.v2[k].renamed) {
                    o.rename = await setGalleyUrlPath(G.path, x.id, np, 'PDF', 'pdfnew', 've-VC-02-pdf-renamed');
                    S.v2[k].renamed = true; save();
                }
                if (k === 'N') {
                    // 13c, the first end: the new version's galley with no URL Path
                    if (!S.v2.N.pathSet) {
                        o.previewNoPath = await lists(gPage(x.id, `/version/${np}`), 've-N-02-preview-no-path');
                        const link = (o.previewNoPath.blocks || []).flatMap((b) => b.links).find((l) => /^PDF/.test(l.t));
                        S.v2.N.galley = link ? (strip(link.h).match(/\/(\d+)$/) || [])[1] : null; save();
                        o.mgNumberNoPath = await typed(gPage(x.id, `/version/${np}/${S.v2.N.galley}`), 've-N-03-manager-typed-number-no-path');
                        await as(G.u.au, G.path);
                        o.auNumberNoPath = await typed(gPage(x.id, `/version/${np}/${S.v2.N.galley}`), 've-N-04-author-typed-number-no-path');
                        await visitor();
                        o.visNumberNoPath = await typed(gPage(x.id, `/version/${np}/${S.v2.N.galley}`), 've-N-05-visitor-typed-number-no-path');
                        await as(G.u.mg, G.path);
                        o.setPath = await setGalleyUrlPath(G.path, x.id, np, 'PDF', 'pdfv2', 've-N-06-pdf-urlpath-set');
                        S.v2.N.pathSet = true; save();
                    }
                    // the second end: with "pdfv2"
                    o.preview = await lists(gPage(x.id, `/version/${np}`), 've-N-07-preview-with-path');
                    o.mgNumber = await typed(gPage(x.id, `/version/${np}/${S.v2.N.galley}`), 've-N-08-manager-typed-number');
                    await lists(gPage(x.id, `/version/${np}`), 've-N-09-preview-again');
                    const pl = (o.preview.blocks || []).flatMap((b) => b.links).find((l) => /^PDF/.test(l.t));
                    if (pl) o.mgPressPreviewLink = await press(page.locator(`.item.galleys a[href="${pl.h}"]`).first(), 've-N-10-manager-press-preview-pdf');
                    await as(G.u.au, G.path);
                    o.auNumber = await typed(gPage(x.id, `/version/${np}/${S.v2.N.galley}`), 've-N-11-author-typed-number');
                    o.auPath = await typed(gPage(x.id, `/version/${np}/pdfv2`), 've-N-12-author-typed-path');
                    await visitor();
                    o.visNumber = await typed(gPage(x.id, `/version/${np}/${S.v2.N.galley}`), 've-N-13-visitor-typed-number');
                    o.visPath = await typed(gPage(x.id, `/version/${np}/pdfv2`), 've-N-14-visitor-typed-path');
                    await as(G.u.mg, G.path);
                    out[k] = o;
                    continue;
                }
                if (!S.v2[k].published) {
                    await page.goto(wfUrl(G.path, x.id, `publication_${np}_titleAbstract`)); await idle(page); await sleep(800);
                    o.publish = await publishNow(`ve-${k}-09-published`);
                    S.v2[k].published = o.publish.status === 200; save();
                }
                out[k] = o;
            }
            S.versionsOut = out; save();
            fact('versions', out);
        });

        // ============================================================ reads: Rule 10, 10a, 10b, 13, 13a, 13b, Fields 206
        if (on('reads')) await sect('reads', async () => {
            const out = {};
            for (const role of ['visitor', 'reader']) {
                if (role === 'visitor') await visitor(); else await as(G.u.rd, G.path);
                const o = {};
                const L = s.L;
                o.Len = await lists(gPage(L.id), `rd-${role}-01-L-en`);
                if (role === 'visitor') {
                    await loc(page, 'Landing page: main galley links ul.galleys_links a.obj_galley_link', page.locator('ul.galleys_links a.obj_galley_link'));
                    await loc(page, 'Landing page: additional files ul.supplementary_galleys_links a.obj_galley_link_supplementary', page.locator('ul.supplementary_galleys_links a.obj_galley_link_supplementary'));
                }
                o.Lfr = await lists(gPage(L.id, '', 'fr_CA'), `rd-${role}-02-L-fr`);
                await page.goto(app.url(gPage(L.id))); await idle(page);
                // Rule 13 on the current version (O): the PDF by number, with a version part, no such galley
                const O = s.O;
                o.O = await lists(gPage(O.id), `rd-${role}-03-O`);
                o.OpdfNumber = await typed(gPage(O.id, `/${gid(O, 'PDF')}`), `rd-${role}-04-O-typed-pdf-number`);
                o.OpdfNumberVersion = await typed(gPage(O.id, `/version/${O.pub}/${gid(O, 'PDF')}`), `rd-${role}-05-O-typed-pdf-number-version`);
                o.OprintNumber = await typed(gPage(O.id, `/${gid(O, 'Print')}`), `rd-${role}-06-O-typed-print-number`);
                o.OnoSuch = await typed(gPage(O.id, '/nosuchgalley'), `rd-${role}-07-O-typed-nosuchgalley`);
                // VB: "pdf" kept; VC: "pdf" -> "pdfnew"
                for (const k of ['VB', 'VC']) {
                    const x = s[k];
                    const v1 = x.pub;
                    o[`${k}cur`] = await lists(gPage(x.id), `rd-${role}-10-${k}-current`);
                    o[`${k}old`] = await lists(gPage(x.id, `/version/${v1}`), `rd-${role}-11-${k}-older-page`);
                    o[`${k}oldPdfVersion`] = await typed(gPage(x.id, `/version/${v1}/${gid(x, 'PDF')}`), `rd-${role}-12-${k}-typed-older-pdf-number-version`);
                    o[`${k}oldPrintVersion`] = await typed(gPage(x.id, `/version/${v1}/${gid(x, 'Print')}`), `rd-${role}-13-${k}-typed-older-print-number-version`);
                    o[`${k}oldPdfNumber`] = await typed(gPage(x.id, `/${gid(x, 'PDF')}`), `rd-${role}-14-${k}-typed-older-pdf-number`);
                    o[`${k}oldPrintNumber`] = await typed(gPage(x.id, `/${gid(x, 'Print')}`), `rd-${role}-15-${k}-typed-older-print-number`);
                    o[`${k}pathPdf`] = await typed(gPage(x.id, '/pdf'), `rd-${role}-16-${k}-typed-path-pdf`);
                    if (k === 'VC') o.VCpathPdfnew = await typed(gPage(x.id, '/pdfnew'), `rd-${role}-17-VC-typed-path-pdfnew`);
                    // the current version's PDF by its number
                    const cur = (o[`${k}cur`].blocks || []).flatMap((b) => b.links).find((l) => /^PDF/.test(l.t));
                    o[`${k}curHref`] = cur ? strip(cur.h) : null;
                    const v2 = S.v2 && S.v2[k] && S.v2[k].pub;
                    // the v2 galley number: from the older page there is none; read it off the version's Galleys order (seeded ids + copies)
                    o[`${k}v2`] = v2;
                }
                // 13b and OPS2: no such galley after an article URL Path, and after the number of one that has it
                const PP = s.PP;
                o.PPnumberNoSuch = await typed(gPage(PP.id, '/nosuchgalley'), `rd-${role}-20-PP-typed-number-nosuchgalley`);
                o.PPpathNoSuch = await typed(gPage(`${S.t}pp`, '/nosuchgalley'), `rd-${role}-21-PP-typed-path-nosuchgalley`);
                o.PPnumber = await typed(gPage(PP.id), `rd-${role}-22-PP-typed-number`);
                out[role] = o;
            }
            // Rule 22 / Fields 206: the listing pages (visitor)
            await visitor();
            const lst = {};
            await page.goto(app.url(`/index.php/${G.path}/en`)); await idle(page);
            lst.home = await page.evaluate(SUMMARIES);
            await snap('rd-30-home-visitor', {summaries: lst.home});
            if (isOJS && G.issues && G.issues[0]) {
                await page.goto(app.url(`/index.php/${G.path}/en/issue/view/${G.issues[0].id}`)); await idle(page);
                lst.toc = await page.evaluate(SUMMARIES);
                await snap('rd-31-issue-toc-visitor', {summaries: lst.toc});
            }
            if (isOPS) {
                await page.goto(app.url(`/index.php/${G.path}/en/preprints`)); await idle(page);
                lst.archives = await page.evaluate(SUMMARIES);
                await snap('rd-32-archives-visitor', {summaries: lst.archives});
            }
            await drainJobs(app).catch((e) => { lst.drainError = String(e.message).slice(0, 200); });
            await page.goto(app.url(`/index.php/${G.path}/en/search/search?query=${encodeURIComponent(`lists ${S.t}`)}`)); await idle(page);
            lst.search = await page.evaluate(SUMMARIES);
            await snap('rd-33-search-visitor', {summaries: lst.search});
            await page.goto(app.url(`/index.php/${G.path}/en/${isOPS ? 'preprints' : 'catalog'}/category/cat`)); await idle(page);
            lst.category = await page.evaluate(SUMMARIES);
            await snap('rd-34-category-visitor', {summaries: lst.category});
            out.listings = lst;
            fact('reads', out);
        });

        // ============================================================ supp: the incidentals row, downloadSuppFile
        if (on('supp')) await sect('supp', async () => {
            const out = {};
            const sup = (id, rest = '', l = 'en', handler = 'article') => `/index.php/${G.path}${l ? `/${l}` : ''}/${handler}/downloadSuppFile/${id}${rest}`;
            for (const role of ['visitor', 'reader', 'manager']) {
                if (role === 'visitor') await visitor(); else if (role === 'reader') await as(G.u.rd, G.path); else await as(G.u.mg, G.path);
                const o = {};
                if (isOJS) {
                    // S: PDF + Remote (the remote galley has no file)
                    o.S = await typed(sup(s.S.id), `su-${role}-01-S-no-second-arg`);
                    o.Snolocale = await typed(sup(s.S.id, '', ''), `su-${role}-02-S-no-locale`);
                    o.Sremote = await typed(sup(s.S.id, `/${gid(s.S, 'Remote')}`), `su-${role}-03-S-remote-galley-id`);
                    o.Spdf = await typed(sup(s.S.id, `/${gid(s.S, 'PDF')}`), `su-${role}-04-S-pdf-galley-id`);
                    o.Sfile = await typed(sup(s.S.id, `/${((s.S.galleys || []).find((g) => g.label === 'PDF') || {}).submissionFileId}`), `su-${role}-05-S-pdf-file-id`);
                    o.Szero = await typed(sup(s.S.id, '/0'), `su-${role}-06-S-zero`);
                    o.Sbig = await typed(sup(s.S.id, '/999999'), `su-${role}-07-S-999999`);
                    // L: the on-screen "Draft" (no file, no remote) plus a remote galley
                    o.L = await typed(sup(s.L.id), `su-${role}-08-L-draft-no-second-arg`);
                    // controls: T PDF only, R remote only (no file), U unpublished with PDF + Remote, an unknown submission
                    o.T = await typed(sup(s.T.id), `su-${role}-09-T-pdf-only`);
                    o.R = await typed(sup(s.R.id), `su-${role}-10-R-remote-only`);
                    o.U = await typed(sup(s.U.id), `su-${role}-11-U-unpublished`);
                    o.unknown = await typed(sup(99999999), `su-${role}-12-unknown-submission`);
                    // the article's own page, to set beside it
                    o.Spage = await lists(gPage(s.S.id), `su-${role}-13-S-landing`);
                } else {
                    // OPS: no such handler; the journal's address on a server
                    o.preprintSupp = await typed(sup(s.O.id, '', 'en', 'preprint'), `su-${role}-01-ops-preprint-downloadSuppFile`);
                    o.articleSupp = await typed(sup(s.O.id, '', 'en', 'article'), `su-${role}-02-ops-article-downloadSuppFile`);
                }
                out[role] = o;
            }
            fact('supp', out);
        });

        // ============================================================ jats (OJS): Rule 10's "after a journal's JATS XML link"
        if (on('jats') && isOJS) await sect('jats', async () => {
            if (!s.J) {
                const r = await app.api.createSubmission({tag: `${S.t}j`, context: G.path, submitter: G.u.au, title: `I1 j ${S.t}`, published: true,
                    issue: {volume: 1, number: 1, year: 2026}, jats: {file: 'article.xml', makePublic: true},
                    galleys: [{label: 'PDF', file: PDF}, {label: 'Data', file: PDF, genre: 'Data Set'}]});
                s.J = {id: r.submissionId, pub: r.publicationId}; S.s = s; save();
            }
            await visitor();
            const g = await lists(gPage(s.J.id), 'ja-01-J-landing-jats-public');
            fact('jats', {blocks: (g.blocks || []).map((b) => [b.heading, b.links.map((l) => l.t)]), sideOrder: g.sideOrder});
        });

        // ============================================================ comp: Rule 10's components (F), with a chart chosen
        if (on('comp')) await sect('comp', async () => {
            const out = {};
            const FA = s.FA;
            const fPage = pageOf(F.path, FA.id);
            await visitor();
            out.before = await lists(fPage, 'co-01-FA-defaults-chart');
            if (!S.compDone) {
                await as(F.u.mg, F.path);
                const comps = async () => {
                    await page.goto(app.url(`/index.php/${F.path}/management/settings/workflow`)); await idle(page);
                    const subTab = page.getByRole('tab', {name: 'Submission', exact: true}).first();
                    if (await subTab.count()) { await subTab.click(); await idle(page); }
                    await page.getByRole('tab', {name: 'Components', exact: true}).first().click(); await idle(page);
                    await page.locator('[id^="component-grid-settings-genre"] tr.gridRow').first().waitFor({timeout: 20000});
                    await idle(page);
                    return page.evaluate(() => [...document.querySelectorAll('[id^="component-grid-settings-genre"] tr.gridRow')].filter((tr) => tr.getClientRects().length).map((tr) => ({id: tr.id, text: tr.innerText.replace(/\s+/g, ' ').trim()})));
                };
                const openDs = async () => {
                    const rows = await comps();
                    const ds = rows.find((r) => /\bData Set$/.test(r.text));
                    const tr = page.locator(`tr#${ds.id}`);
                    const tog = tr.locator('a.show_extras');
                    if (await tog.count()) { await tog.first().click(); await sleep(300); }
                    await page.locator(`tr#${ds.id} + tr`).getByRole('link', {name: 'Edit', exact: true}).first().click();
                    const form = page.locator('#genreForm').last();
                    await form.waitFor({timeout: 20000}); await idle(page); await sleep(300);
                    return form;
                };
                const saveForm = async (form, n) => {
                    const t0 = Date.now();
                    await form.locator('button[type="submit"]').first().click();
                    await form.waitFor({state: 'hidden', timeout: 15000}).catch(() => {});
                    await idle(page); await sleep(600);
                    await snap(n, {dialogs: dialogsSince(t0)});
                };
                let form = await openDs();
                await form.locator('input[name="supplementary"]').setChecked(false);
                await saveForm(form, 'co-02-dataset-not-supplementary-saved');
                await visitor();
                out.unsupp = await lists(fPage, 'co-03-FA-dataset-not-supplementary');
                await as(F.u.mg, F.path);
                form = await openDs();
                await form.locator('input[name="dependent"]').setChecked(true);
                await saveForm(form, 'co-04-dataset-dependent-saved');
                await visitor();
                out.dependent = await lists(fPage, 'co-05-FA-dataset-dependent');
                S.compDone = true; save();
            } else {
                out.after = await lists(fPage, 'co-06-FA-after');
            }
            fact('comp', out);
        });
    } finally {
        await close();
    }
});
