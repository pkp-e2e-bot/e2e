// U50 claim check, housekeeping chunk I08I (2026-12-08): two incidentals rows of docs/tracking/incidentals.md
// (Issue Data's Save drops the publish time; the rich-text box rewrites the stored description), and the lines they
// bear on in docs/specs/U50-issues.md: Fields "The Issues page" / "Create Issue" and "Issue Data" / "Table of
// Contents" (body lines 55–100, A1 A4 A5 A6 A16), Rule 6 (212–222, A19), Rule 16 (351–366), Rule 20 (392–405, A23),
// Rules 25 and 25a (449–462, A13), scenario 2 (721–760). Brief: .reports/hk1208/brief-cc-U50.md.
//
// One script, no other part, no state file: every run seeds its own scratch journals (tag prefix u50i08i) and drives
// them from scratch, so r1 and r2 may run at the same time (each under its own PROBE_RUN):
//   PROBE_RUN=r1 PROBE_FEATURE=U50 PROBE_AGENT=ccI08I PROBE_NOTES_FEATURE=U50 \
//     bin/app-lock.sh shared ojs -- node bin/probe.js ojs shared/playwright/checks/U50/I08I/i08i.js
//   (then PROBE_RUN=r2 the same; the OMP/OPS controls: `… bin/app-lock.sh shared omp,ops -- node bin/probe.js all …`
//   with ONLY=omp,ops). PHASES=seed,page,… narrows (seed always runs). The run outlasts the Bash tool's 600 s cap:
//   start it in the background. It drains the fleet's job queue once (the issue email), via the kit's drainJobs().
//
// OJS scratch journals, every one through `POST scenarios/context`:
//   D  (Default theme) manager mg, Journal editor ed, author au, reader rd.
//      D1 Vol. 1 No. 1 (2025) published 2025-03-01 · D2 Vol. 1 No. 2 (2026) · D3 Vol. 2 No. 1 (2026) · D4 Vol. 2 No. 2
//      (2026) · D6 Vol. 2 No. 3 (2026), the three with a plain `<p>` description · D5 Vol. 3 No. 1 (2027) with the
//      rich description RICH (`<b>`, attributes) · D7 Vol. 3 No. 2 (2027) (the validation box) · D8 Vol. 4 No. 1
//      (2028) (published after the order). Articles: A scheduled into D3 (no date), B scheduled into D3 with
//      2023-05-05, E published at once into D3 from its workflow ("Assign To Future Issue and Publish Immediately").
//      Phases: page (Issues page, row actions, Create Issue, D7 validation, D1 date), pub (Rule 16: D2 typed date,
//      D3 Cancel then OK with the email box ticked), inc1 (D4, D6 published the same day; Save untouched on D4 then
//      D3; Back Issues and Archives read again and again), inc2 (D5's description: box, textarea, Save untouched),
//      order (Rule 20/A23: Order, drag, Cancel ordering, Done; D8 published after).
//   E  (Eidos) manager mg. E1 Vol. 1 No. 1 (2025) published 2025-03-01, E2–E4 Vol. 2 No. 1–3 (2026): inc1 again
//      under Eidos (signed in through the site's login: Eidos's journal login has no form#login).
//   C  scenario 2's journal: manager mg. Vol. 1 No. 1 (2025) published 2025-03-01, Vol. 1 No. 2 (2026).
//   S  "Publishing Mode" subscription: S1 (subscription) and S2 (open), published, an article in each (TOC tab).
//   L  form languages English + French: Title per language, one Description per language.
//   G  "Items per page" 2, three published issues: the archive's pages. N  no issue at all: "No Items", Archives empty.
// OMP, OPS: read-only controls on publicknowledge as manager.maya (/manageIssues, /issue/archive, /issue/current).
// Database reads (the kit's sql(), SELECT only) are evidence; nothing is written there. No assertions.
const path = require('path');
const {forEachApp, launch, signIn, signOut, screen, shot, record, loc, note, idle, tag, sql, apiAs, drainJobs, serverLog} = require('../../../probe');

const REPO = path.resolve(__dirname, '../../../../..');
const FIX = (f) => path.join(REPO, 'apps/ojs/playwright/fixtures/files', f);
const T = 60_000;
const RUN = process.env.PROBE_RUN || 'r0';
const ALL = ['page', 'form', 'toc', 'sc2', 'pub', 'inc1', 'inc2', 'order', 'eidos', 'arch', 'a4', 'order2'];
const PHASES = (process.env.PHASES || ALL.join(',')).split(',');
const on = (p) => PHASES.includes(p);
const log = (...a) => console.log('[i08i]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 1500) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const NOTIF_ISSUE = 268435477;
const RICH = '<p><b>Bold seed</b> then <span data-probe="kept" class="probecls" title="ttl" style="color: red;">span</span> '
    + '<a href="https://example.org/" target="_blank" rel="noopener" data-x="y">link</a> <i>it</i> <font color="red">font</font>'
    + '<br>line<br/>two</p><p></p><div id="d1" align="center">div</div>';
const N_READS = 6;

forEachApp(async (app) => {
    const facts = (k, v) => { record('i08i-facts', {[k]: v}, {merge: true}); log(`[${app.name} ${k}]`, JSON.stringify(v).slice(0, 1200)); };
    const u = (ctx, p) => app.url(`/index.php/${ctx}${p}`);
    const mgr = await launch(app);
    const vis = await launch(app);
    const page = mgr.page;
    // the slot's shared probe server answers slowly under load: generous timeouts on both contexts
    for (const b of [mgr, vis]) { b.context.setDefaultNavigationTimeout(120_000); b.context.setDefaultTimeout(T); }
    const dialogs = [];
    let dialogAnswer = 'dismiss';
    page.on('dialog', async (d) => {
        dialogs.push({type: d.type(), message: d.message(), url: page.url().replace(/^.*index\.php/, ''), answered: d.type() === 'beforeunload' ? 'accept' : dialogAnswer});
        if (d.type() === 'beforeunload' || dialogAnswer === 'accept') await d.accept().catch(() => {}); else await d.dismiss().catch(() => {});
    });
    async function snap(name, extra = {}, p = page) {
        let s;
        try { s = await screen(p); } catch (e) { s = {url: p.url(), screenError: flat(e.message, 300)}; }
        Object.assign(s, extra);
        record(name, s);
        await shot(p, name).catch(() => {});
        return s;
    }
    let cur = {};
    async function sect(name, fn) {
        log(`--- ${name}`);
        cur = {};
        try { await fn(); } catch (e) {
            facts(`${name}-partial`, cur);
            facts(`${name}-error`, flat(e.stack || e.message, 1500));
            await snap(`i-err-${name}`).catch(() => {});
        }
    }
    let who = null;
    async function as(user, ctx, {site = false} = {}) {
        if (who === `${user}@${ctx}`) return;
        if (site) await signIn(page, user); else await signIn(page, user, {contextPath: ctx});
        await idle(page);
        who = `${user}@${ctx}`;
    }
    async function visit(url, name, p = vis.page) {
        const r = await p.goto(url).catch((e) => ({err: flat(e.message, 200)}));
        await idle(p).catch(() => {});
        const s = await snap(name, {}, p);
        return {status: r && r.status ? r.status() : r, url: p.url().replace(/^.*index\.php/, ''), title: await p.title().catch(() => null), text: flat(s.text?.main || s.aria?.main, 900)};
    }

    // ------------------------------------------------------------------ OMP / OPS: read-only controls
    if (app.name !== 'ojs') {
        const out = (cur = {});
        await as('manager.maya', app.contextPath);
        for (const [k, p] of [['manage', '/manageIssues'], ['archive', '/issue/archive'], ['current', '/issue/current']]) {
            out[k] = await visit(u(app.contextPath, p), `i-ctl-${k}`, page);
        }
        out.nav = flat(await page.locator('nav').allInnerTexts().then((a) => a.join(' | ')).catch(() => null), 800);
        facts('ctl', out);
        await mgr.close(); await vis.close();
        return;
    }

    // ------------------------------------------------------------------ seed
    // the test API's requests get the same patience as the pages (its client's own default is 30 s)
    const origPost = app.api.context.post.bind(app.api.context);
    app.api.context.post = (url, opts = {}) => origPost(url, {timeout: 240_000, ...opts});
    const t = tag('u50i08i');
    const U = (c, k, r) => ({username: `${t}${c}${k}`, roles: [r]});
    const dIssues = [
        {volume: 1, number: 1, year: 2025, datePublished: '2025-03-01', published: true},
        {volume: 1, number: 2, year: 2026},
        {volume: 2, number: 1, year: 2026, description: '<p>D3 plain description.</p>'},
        {volume: 2, number: 2, year: 2026, description: '<p>D4 plain description.</p>'},
        {volume: 2, number: 3, year: 2026, description: '<p>D6 plain description.</p>'},
        {volume: 3, number: 1, year: 2027, description: RICH},
        {volume: 3, number: 2, year: 2027},
        {volume: 4, number: 1, year: 2028},
    ];
    const want = (...ps) => ps.some(on);
    const NONE = {path: null, contextId: null, issues: []};
    const D = !want('page', 'form', 'toc', 'pub', 'inc1', 'inc2', 'order', 'arch') ? NONE : await app.api.createContext({tag: `${t}d`, context: {name: `U50 I08I D ${t}`},
        users: [U('d', 'mg', 'manager'), U('d', 'ed', 'editor'), U('d', 'au', 'author'), U('d', 'rd', 'reader')], issues: dIssues});
    const E = !want('eidos') ? NONE : await app.api.createContext({tag: `${t}e`, context: {name: `U50 I08I E ${t}`}, theme: 'eidos', plugins: {eidostheme: {enabled: true}},
        users: [U('e', 'mg', 'manager')],
        issues: [{volume: 1, number: 1, year: 2025, datePublished: '2025-03-01', published: true}, {volume: 2, number: 1, year: 2026},
            {volume: 2, number: 2, year: 2026}, {volume: 2, number: 3, year: 2026}]});
    const C = !want('sc2') ? NONE : await app.api.createContext({tag: `${t}c`, context: {name: `U50 I08I C ${t}`}, users: [U('c', 'mg', 'manager')],
        issues: [{volume: 1, number: 1, year: 2025, datePublished: '2025-03-01', published: true}, {volume: 1, number: 2, year: 2026}]});
    const S = !want('toc') ? NONE : await app.api.createContext({tag: `${t}s`, context: {name: `U50 I08I S ${t}`}, publishingMode: 'subscription',
        users: [U('s', 'mg', 'manager'), U('s', 'au', 'author')],
        issues: [{volume: 1, number: 1, year: 2025, datePublished: '2025-03-01', published: true, accessStatus: 'subscription'},
            {volume: 1, number: 2, year: 2025, datePublished: '2025-06-01', published: true, accessStatus: 'open'}]});
    const L = !want('form') ? NONE : await app.api.createContext({tag: `${t}l`, context: {name: `U50 I08I L ${t}`, supportedLocales: ['en', 'fr_CA'], supportedFormLocales: ['en', 'fr_CA']},
        users: [U('l', 'mg', 'manager')], issues: [{volume: 1, number: 1, year: 2026}]});
    const G = !want('arch') ? NONE : await app.api.createContext({tag: `${t}g`, context: {name: `U50 I08I G ${t}`}, itemsPerPage: 2, users: [U('g', 'mg', 'manager')],
        issues: [{volume: 1, number: 1, year: 2023, datePublished: '2023-03-01', published: true}, {volume: 1, number: 1, year: 2024, datePublished: '2024-03-01', published: true},
            {volume: 1, number: 1, year: 2025, datePublished: '2025-03-01', published: true}]});
    const N = !want('page', 'a4') ? NONE : await app.api.createContext({tag: `${t}n`, context: {name: `U50 I08I N ${t}`}, users: [U('n', 'mg', 'manager')]});
    const O = !want('order2') ? NONE : await app.api.createContext({tag: `${t}o`, context: {name: `U50 I08I O ${t}`}, users: [U('o', 'mg', 'manager')],
        issues: [{volume: 1, number: 1, year: 2023, datePublished: '2023-06-01', published: true}, {volume: 2, number: 1, year: 2024, datePublished: '2024-06-01', published: true},
            {volume: 3, number: 1, year: 2025, datePublished: '2025-06-01', published: true}, {volume: 4, number: 1, year: 2026, datePublished: '2026-06-01', published: true}]});
    const J = (c, X) => ({path: X.path, id: X.contextId, issues: X.issues, mg: `${t}${c}mg`});
    const JD = {...J('d', D), ed: `${t}ded`, au: `${t}dau`, rd: `${t}drd`};
    const JE = J('e', E), JC = J('c', C), JS = {...J('s', S), au: `${t}sau`}, JL = J('l', L), JG = J('g', G), JN = J('n', N), JO = J('o', O);
    const sub = async (X, au, key, title, issue, extra = {}) => {
        const r = await app.api.createSubmission({context: X.path, submitter: au, tag: `${t}${key}`, title: `${title} ${t}`, issue, published: true, ...extra});
        return {id: r.submissionId, publicationId: r.publicationId, title: `${title} ${t}`};
    };
    const subs = {};
    if (JD.path) {
    subs.A = await sub(JD, JD.au, 'a', 'I08I Scheduled A', {volume: 2, number: 1, year: 2026});
    subs.B = await sub(JD, JD.au, 'b', 'I08I Dated B', {volume: 2, number: 1, year: 2026}, {datePublished: '2023-05-05'});
    const e = await app.api.createSubmission({context: JD.path, submitter: JD.au, tag: `${t}e`, title: `I08I Early E ${t}`, decisions: ['skipExternalReview', 'sendToProduction']});
    subs.E = {id: e.submissionId, publicationId: e.publicationId, title: `I08I Early E ${t}`};
    }
    if (JS.path) {
    subs.S1 = await sub(JS, JS.au, 's1', 'I08I Sub S1', {volume: 1, number: 1, year: 2025});
    subs.S2 = await sub(JS, JS.au, 's2', 'I08I Open S2', {volume: 1, number: 2, year: 2025});
    }
    const name = (v, n, y) => `Vol. ${v} No. ${n} (${y})`;
    const idOf = (X, v, n, y) => (X.issues || []).find((i) => +i.volume === v && String(i.number) === String(n) && +i.year === y)?.id;
    const dbIssues = (X) => sql(app, `select i.issue_id, i.volume, i.number, i.year, i.published, to_char(i.date_published,'YYYY-MM-DD HH24:MI:SS'), (j.current_issue_id = i.issue_id), i.ctid from issues i join journals j on j.journal_id=i.journal_id where i.journal_id=${X.id} order by i.issue_id`);
    const dbArchiveOrder = (X) => sql(app, `select i.issue_id from issues i left join custom_issue_orders o on o.issue_id=i.issue_id where i.journal_id=${X.id} and i.published=1 order by o.seq asc limit 25`).split('\n').join(',');
    const dbOrders = (X) => sql(app, `select issue_id, seq from custom_issue_orders where journal_id=${X.id} order by seq`);
    const dbDesc = (id) => sql(app, `select locale, setting_value from issue_settings where issue_id=${id} and setting_name='description' order by locale`);
    const dbPub = (sid) => sql(app, `select s.status, p.status, p.date_published, p.issue_id from submissions s join publications p on p.publication_id=s.current_publication_id where s.submission_id=${sid}`);
    facts('seed', {t, run: RUN, O: JO, D: JD, E: JE, C: JC, S: JS, L: JL, G: JG, N: JN, subs,
        themeE: sql(app, `select setting_value from journal_settings where journal_id=${JE.id} and setting_name='themePluginPath'`),
        d5desc: JD.path ? dbDesc(idOf(JD, 3, 1, 2027)) : null, pubs: Object.fromEntries(Object.entries(subs).map(([k, s]) => [k, dbPub(s.id)]))});
    const slog = serverLog(app);
    const from = slog.mark();

    // ------------------------------------------------------------------ Issues page helpers (legacy grids)
    async function gotoIssues(ctx, tab = 'Future Issues') {
        await page.goto(u(ctx, '/manageIssues')); await idle(page);
        await page.getByRole('tab', {name: tab, exact: true}).click(); await idle(page);
        const panel = page.getByRole('tabpanel', {name: tab});
        await panel.locator('table').first().waitFor({timeout: T});
        await idle(page); await sleep(300);
        return panel;
    }
    const readGrid = (panel) => panel.locator('table').first().evaluate((tb) => {
        const f = (s) => (s || '').split('$(function')[0].replace(/\s+/g, ' ').trim();
        return {heads: [...tb.querySelectorAll('thead th')].map((th) => f(th.innerText)),
            rows: [...tb.querySelectorAll('tbody tr.gridRow')].filter((tr) => tr.offsetParent !== null).map((tr) => [...tr.querySelectorAll(':scope > td')].map((td) => f(td.innerText)).filter(Boolean).join(' | ')),
            empty: [...tb.querySelectorAll('tbody.empty')].filter((b) => b.offsetParent !== null).map((b) => f(b.innerText)).join(' ')};
    }).catch((e) => ({err: flat(e.message, 200)}));
    const panelInfo = (panel) => panel.evaluate((root) => {
        const f = (s) => (s || '').replace(/\s+/g, ' ').trim();
        const vis = (e) => e.getClientRects().length;
        return {headings: [...root.querySelectorAll('h1,h2,h3,h4,.pkp_controllers_grid .header *')].filter(vis).map((h) => f(h.innerText)).filter(Boolean).slice(0, 6),
            actions: [...root.querySelectorAll('.header a, .header button, .actions a, .actions button')].filter(vis).map((a) => f(a.innerText)).filter(Boolean),
            orderLink: [...root.querySelectorAll('.pkp_linkaction_orderItems')].filter(vis).length,
            text: f(root.innerText).slice(0, 700)};
    }).catch((e) => ({err: flat(e.message, 200)}));
    const rowOf = (panel, nm) => panel.locator('tr.gridRow').filter({has: page.getByRole('link', {name: nm, exact: true})}).first();
    async function rowActions(panel, nm) {
        const row = rowOf(panel, nm);
        await row.waitFor({timeout: T});
        const arrow = row.locator('a.show_extras');
        if (await arrow.count()) await arrow.click();
        const ctl = row.locator('xpath=following-sibling::tr[1]');
        await ctl.getByRole('link').first().waitFor({timeout: 10000}).catch(() => {});
        const links = (await ctl.getByRole('link').allInnerTexts()).map((x) => flat(x, 60)).filter(Boolean);
        return {links, ctl, arrowName: await arrow.first().innerText().catch(() => null)};
    }
    const topDialog = () => page.locator('[role="dialog"]:visible').last();
    async function confirm(button = 'OK', urlRe = null) {
        const d = topDialog();
        await d.waitFor({timeout: T});
        await idle(page);
        const text = flat(await d.innerText().catch(() => null), 600);
        const w = urlRe ? page.waitForResponse((r) => r.request().method() === 'POST' && urlRe.test(r.url()), {timeout: T}).catch(() => null) : null;
        if (button === 'OK') await d.getByRole('button', {name: 'OK', exact: true}).click();
        else await d.locator('a.cancelButton').click(); // the window's "Cancel" is a link (fbvFormButtons)
        const r = w ? await w : null;
        await idle(page); await sleep(500);
        return {text, status: r ? r.status() : null, body: r ? flat(await r.text().catch(() => null), 300) : null};
    }
    async function issueWindow(ctx, nm, tab) {
        const panel = await gotoIssues(ctx, tab);
        await panel.getByRole('link', {name: nm, exact: true}).click();
        const dlg = page.getByRole('dialog', {name: /^Issue Management/});
        await dlg.waitFor({timeout: T}); await idle(page);
        await dlg.getByRole('tab').first().waitFor({timeout: T}); await idle(page); await sleep(300);
        return dlg;
    }
    async function windowTab(dlg, nm) {
        await dlg.getByRole('tab', {name: nm, exact: true}).click(); await idle(page);
        const tp = dlg.getByRole('tabpanel', {name: nm});
        await tp.locator('table, form').first().waitFor({timeout: T}).catch(() => {});
        await idle(page); await sleep(500);
        return tp;
    }
    async function openData(ctx, nm, tab) {
        const dlg = await issueWindow(ctx, nm, tab);
        const tp = await windowTab(dlg, 'Issue Data');
        const f = tp.locator('form#issueForm');
        await f.locator('input[name=volume]').waitFor({timeout: T});
        await page.waitForFunction(() => typeof tinymce !== "undefined" && (tinymce.get() || []).length > 0 && tinymce.get().every((ed) => ed.initialized), null, {timeout: 15000}).catch(() => {});
        await idle(page); await sleep(500);
        return {dlg, f};
    }
    async function readForm(f) {
        return f.evaluate((form) => {
            const vis = (e) => e.getClientRects().length;
            const items = [];
            for (const el of form.querySelectorAll('legend, label, .label, input, select, textarea, button, a, .description, p, span.error, label.error, img')) {
                if (!vis(el) && el.tagName !== 'TEXTAREA') continue;
                const t = (el.innerText || el.value || '').replace(/\s+/g, ' ').trim();
                if (el.tagName === 'IMG') items.push(`img alt=${JSON.stringify(el.alt)}`);
                else if (el.tagName === 'INPUT' && el.type === 'checkbox') items.push(`[${el.checked ? 'x' : ' '}] ${el.name}`);
                else if (['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName)) items.push(`<${el.tagName.toLowerCase()} ${el.name}${el.type ? ':' + el.type : ''}${el.maxLength > 0 ? ' max' + el.maxLength : ''}${vis(el) ? '' : ' hidden'}>=${JSON.stringify(el.value).slice(0, 200)}`);
                else if (t) items.push(`${el.tagName.toLowerCase()}${el.className ? '.' + String(el.className).split(' ')[0] : ''}: ${t.slice(0, 160)}`);
            }
            return items;
        }).catch((e) => [`err ${String(e.message).slice(0, 200)}`]);
    }
    const noticesNow = async () => (await page.locator('.pkp_notification:visible, .pkpNotification:visible, .ui-pnotify:visible').allInnerTexts().catch(() => [])).map((x) => flat(x, 200)).filter(Boolean);
    /** Press the form's own "Save" and read: the response, the posted fields, the notice, the window, the list behind. */
    async function saveForm(f, snapName, {fields = /date|volume|number|year|description|title|urlPath/i} = {}) {
        let posted = null;
        const onReq = (r) => { if (r.method() === 'POST' && /update-issue/.test(r.url())) posted = r.postData(); };
        page.on('request', onReq);
        const resp = page.waitForResponse((r) => r.request().method() === 'POST' && /update-issue/.test(r.url()), {timeout: T}).catch(() => null);
        await f.getByRole('button', {name: 'Save', exact: true}).click();
        const r = await resp;
        const t0 = Date.now(); const seen = [];
        while (Date.now() - t0 < 2500) { const n = await noticesNow(); if (n.length) seen.push(...n); await sleep(250); }
        page.off('request', onReq);
        await idle(page);
        const params = posted ? Object.fromEntries([...new URLSearchParams(posted)].filter(([k]) => fields.test(k))) : null;
        const open = await f.isVisible().catch(() => false);
        const res = {status: r ? r.status() : null, body: r ? flat(await r.text().catch(() => null), 300) : null, posted: params, notices: [...new Set(seen)], windowOpen: open,
            behind: await page.locator('main').evaluate((m) => [...m.querySelectorAll('tr.gridRow')].filter((tr) => tr.offsetParent !== null).map((tr) => tr.innerText.replace(/\s+/g, ' ').trim())).catch(() => [])};
        if (open) { res.form = await readForm(f); res.errors = (await f.locator('.error:visible, label.error:visible').allInnerTexts().catch(() => [])).map((x) => flat(x, 200)).filter(Boolean); }
        await snap(snapName, {save: res});
        return res;
    }
    async function closeWindow(how = 'Close') {
        const w = topDialog();
        if (how === 'Cancel') await w.getByRole('link', {name: 'Cancel', exact: true}).first().click().catch(() => {});
        else await w.getByRole('button', {name: 'Close', exact: true}).first().click().catch(() => {});
        await idle(page); await sleep(700);
    }
    async function publishRow(ctx, nm, {email = false, cancel = false, snapName} = {}) {
        const panel = await gotoIssues(ctx, 'Future Issues');
        const {links, ctl} = await rowActions(panel, nm);
        await ctl.getByRole('link', {name: 'Publish Issue', exact: true}).click();
        const d = topDialog();
        await d.locator('#sendIssueNotification').waitFor({timeout: T});
        await idle(page);
        const read = {rowLinks: links, text: flat(await d.innerText(), 800), boxDefault: await d.locator('#sendIssueNotification').isChecked()};
        if (snapName) await snap(snapName, {read});
        if (!email) await d.locator('#sendIssueNotification').uncheck();
        const at = new Date().toISOString();
        const res = await confirm(cancel ? 'Cancel' : 'OK', /publish-issue/);
        return {read, res, at};
    }
    /** The archive's issues in the order shown: the issue ids of the issue links in main, first occurrence each. */
    async function archiveOrder(p, ctx, idToName) {
        await p.goto(u(ctx, '/issue/archive')); await idle(p);
        const ids = await p.evaluate(() => {
            const seen = [];
            for (const a of document.querySelectorAll('main a[href*="/issue/view/"], .page a[href*="/issue/view/"]')) {
                const m = a.getAttribute('href').match(/issue\/view\/([^/?#]+)/);
                if (m && !seen.includes(m[1])) seen.push(m[1]);
            }
            return seen;
        });
        return ids.map((i) => idToName[i] || i);
    }
    async function archiveReads(ctx, X, label, n = N_READS) {
        const idToName = Object.fromEntries(X.issues.map((i) => [String(i.id), name(i.volume, i.number, i.year)]));
        const reads = [];
        for (let k = 0; k < n; k++) {
            reads.push((await archiveOrder(vis.page, ctx, idToName)).join(' ; '));
            if (k === 0) await snap(`i-${label}-archive`, {}, vis.page);
            await sleep(300);
        }
        const db = [];
        for (let k = 0; k < n; k++) db.push(dbArchiveOrder(X));
        return {reads, distinct: [...new Set(reads)].length, db, dbDistinct: [...new Set(db)].length};
    }
    async function backReads(ctx, label, n = 3) {
        const reads = [];
        for (let k = 0; k < n; k++) {
            const panel = await gotoIssues(ctx, 'Back Issues');
            const g = await readGrid(panel);
            reads.push((g.rows || []).join(' // '));
            if (k === 0) await snap(`i-${label}-back`, {grid: g});
        }
        return {reads, distinct: [...new Set(reads)].length};
    }
    const box = (f) => f.getByRole('group', {name: 'Date Published'}).getByRole('textbox');

    try {
        // ============================================================ page: Fields "The Issues page" (57–68)
        if (on('page')) await sect('page', async () => {
            const out = (cur = {});
            // N: nothing at all
            await as(JN.mg, JN.path);
            let fp = await gotoIssues(JN.path, 'Future Issues');
            out.nFuture = {info: await panelInfo(fp), grid: await readGrid(fp), tabs: (await page.getByRole('tab').allInnerTexts()).map((x) => flat(x, 40)), h1: await page.locator('h1').allInnerTexts().catch(() => [])};
            await snap('i-page-n-future', out.nFuture);
            let bp = await gotoIssues(JN.path, 'Back Issues');
            out.nBack = {info: await panelInfo(bp), grid: await readGrid(bp)};
            await snap('i-page-n-back', out.nBack);
            await loc(page, 'Issues › Back Issues: "Order"', bp.locator('.pkp_linkaction_orderItems'));
            // "Create Issue": the window, all four boxes, "Cancel"
            fp = await gotoIssues(JN.path, 'Future Issues');
            const create = fp.getByRole('link', {name: 'Create Issue', exact: true}).or(fp.getByRole('button', {name: 'Create Issue', exact: true}));
            await loc(page, 'Issues › Future Issues: "Create Issue"', create);
            out.createCount = await create.count();
            await create.first().click();
            const cw = topDialog();
            await cw.locator('form#issueForm').waitFor({timeout: T}); await idle(page); await sleep(800);
            const cf = cw.locator('form#issueForm');
            out.createForm = {title: flat(await cw.locator('h1, h2').first().innerText().catch(() => null), 120), form: await readForm(cf),
                dateGroup: flat(await cf.getByRole('group', {name: 'Date Published'}).innerText().catch(() => null), 300),
                coverGroup: flat(await cf.getByRole('group', {name: 'Cover image'}).innerText().catch(() => null), 300),
                urlPathText: flat(await cf.locator('input[name=urlPath]').locator('xpath=ancestor::*[contains(@class,"section") or self::fieldset][1]').innerText().catch(() => null), 300),
                descEditors: await page.evaluate(() => (window.tinymce ? (tinymce.get() || []).map((ed) => ed.id) : null))};
            await snap('i-create-window', out.createForm);
            // Cancel with a typed change: closes at once
            await cf.locator('input[name=volume]').fill('5'); await cf.locator('input[name=volume]').blur();
            const d0 = dialogs.length;
            await cw.getByRole('link', {name: 'Cancel', exact: true}).first().click();
            await idle(page); await sleep(800);
            out.createCancel = {dialogs: dialogs.slice(d0), windowOpen: await cf.isVisible().catch(() => false), grid: await readGrid(await gotoIssues(JN.path, 'Future Issues'))};
            // archive and current with no issue
            out.nArchive = await visit(u(JN.path, '/issue/archive'), 'i-n-archive');
            // D as manager: lists, columns, row actions per state
            await as(JD.mg, JD.path);
            fp = await gotoIssues(JD.path, 'Future Issues');
            out.dFuture = {info: await panelInfo(fp), grid: await readGrid(fp)};
            await snap('i-page-d-future', out.dFuture);
            out.rowUnpub = await rowActions(fp, name(1, 2, 2026)).then((x) => ({links: x.links, arrow: x.arrowName}));
            await loc(page, 'Issues: a row\'s arrow (a.show_extras)', rowOf(fp, name(1, 2, 2026)).locator('a.show_extras'));
            // "Preview" opens a new tab
            const ra = await rowActions(await gotoIssues(JD.path, 'Future Issues'), name(1, 2, 2026));
            const pop = page.waitForEvent('popup', {timeout: 10000}).catch(() => null);
            await ra.ctl.getByRole('link', {name: 'Preview', exact: true}).click();
            const pp = await pop;
            if (pp) { await pp.waitForLoadState().catch(() => {}); await idle(pp).catch(() => {}); out.previewPopup = {url: pp.url().replace(/^.*index\.php/, ''), title: await pp.title().catch(() => null)}; await snap('i-preview-popup', {}, pp); await pp.close(); } else out.previewPopup = null;
            bp = await gotoIssues(JD.path, 'Back Issues');
            out.dBack1 = {info: await panelInfo(bp), grid: await readGrid(bp)};
            await snap('i-page-d-back-one', out.dBack1);
            out.rowCurrent = (await rowActions(bp, name(1, 1, 2025))).links;
            const rv = await rowActions(await gotoIssues(JD.path, 'Back Issues'), name(1, 1, 2025));
            const pop2 = page.waitForEvent('popup', {timeout: 10000}).catch(() => null);
            await rv.ctl.getByRole('link', {name: 'View', exact: true}).click();
            const pv = await pop2;
            if (pv) { await pv.waitForLoadState().catch(() => {}); out.viewPopup = {url: pv.url().replace(/^.*index\.php/, ''), title: await pv.title().catch(() => null)}; await pv.close(); } else out.viewPopup = null;
            // the name link opens the window
            const dlg = await issueWindow(JD.path, name(1, 1, 2025), 'Back Issues');
            out.window = {title: flat(await dlg.locator('h1').first().innerText().catch(() => null), 120), tabs: (await dlg.getByRole('tab').allInnerTexts()).map((x) => flat(x, 40)),
                selected: flat(await dlg.locator('[role=tab][aria-selected="true"]').first().innerText().catch(() => null), 60)};
            await snap('i-window-d1', out.window);
            await closeWindow();
            // the Journal editor (manager-level) sees the same page
            await as(JD.ed, JD.path);
            fp = await gotoIssues(JD.path, 'Future Issues');
            out.editor = {future: await readGrid(fp), info: await panelInfo(fp), row: (await rowActions(fp, name(1, 2, 2026))).links};
            await snap('i-page-editor-future', out.editor);
            facts('page', out);
        });

        // ============================================================ form: Fields "Create Issue" / "Issue Data" (71–90)
        if (on('form')) await sect('form', async () => {
            const out = (cur = {});
            await as(JD.mg, JD.path);
            let n7 = name(3, 2, 2027);
            const id7 = idOf(JD, 3, 2, 2027);
            const renamed7 = () => { const r = sql(app, `select volume, number, year from issues where issue_id=${id7}`).split('|'); n7 = name(r[0], r[1], r[2]); return n7; };
            let {dlg, f} = await openData(JD.path, n7, 'Future Issues');
            out.d7 = {form: await readForm(f), dateGroup: flat(await f.getByRole('group', {name: 'Date Published'}).innerText().catch(() => null), 300),
                urlPathHelp: flat(await f.locator('input[name=urlPath]').locator('xpath=..').innerText().catch(() => null), 200),
                coverGroup: flat(await f.getByRole('group', {name: 'Cover image'}).innerText().catch(() => null), 300),
                uploadButton: await f.getByRole('button', {name: 'Upload File', exact: true}).count()};
            await snap('i-d7-issue-data', out.d7);
            // "A box with a date picker": the box pressed
            await box(f).click(); await sleep(600);
            const dp = page.locator('#ui-datepicker-div');
            out.d7.picker = {visible: await dp.isVisible().catch(() => false), title: flat(await dp.locator('.ui-datepicker-title').innerText().catch(() => null), 60)};
            if (out.d7.picker.visible) await snap('i-d7-date-picker', out.d7.picker);
            await page.keyboard.press('Escape').catch(() => {});
            await f.locator('input[name=volume]').click().catch(() => {});
            // Volume "abc"
            await f.locator('input[name=volume]').fill('abc');
            out.volAbc = await saveForm(f, 'i-d7-volume-abc');
            out.volAbc.dateAfter = await box(f).inputValue().catch(() => null);
            await closeWindow('Cancel');
            // Volume 99999
            ({dlg, f} = await openData(JD.path, n7, 'Future Issues'));
            await f.locator('input[name=volume]').fill('99999');
            out.vol99999 = await saveForm(f, 'i-d7-volume-99999');
            out.vol99999.db = dbIssues(JD).split('\n').filter((r) => r.startsWith(String(idOf(JD, 3, 2, 2027)))).join('');
            await closeWindow('Cancel');
            // Number: 41 typed; Year "20a6"
            ({dlg, f} = await openData(JD.path, n7, 'Future Issues'));
            await f.locator('input[name=number]').fill('');
            await f.locator('input[name=number]').pressSequentially('N'.repeat(41));
            out.number41 = (await f.locator('input[name=number]').inputValue()).length;
            await f.locator('input[name=number]').fill('2a');
            await f.locator('input[name=year]').fill('');
            await f.locator('input[name=year]').pressSequentially('20a6');
            out.yearTyped = await f.locator('input[name=year]').inputValue();
            await f.locator('input[name=year]').pressSequentially('7');
            out.yearFifth = await f.locator('input[name=year]').inputValue();
            out.yearSave = await saveForm(f, 'i-d7-year-20a6');
            out.yearDb = dbIssues(JD).split('\n').filter((r) => r.startsWith(String(idOf(JD, 3, 2, 2027)))).join('');
            out.d7NameAfterYear = renamed7();
            if (out.yearSave.windowOpen) await closeWindow('Cancel');
            // the published D1: Date Published emptied
            ({dlg, f} = await openData(JD.path, name(1, 1, 2025), 'Back Issues'));
            out.d1Before = {box: await box(f).inputValue(), dateGroup: flat(await f.getByRole('group', {name: 'Date Published'}).innerText().catch(() => null), 300)};
            await box(f).fill(''); await page.keyboard.press('Escape').catch(() => {});
            out.d1Empty = await saveForm(f, 'i-d1-date-emptied');
            out.d1Empty.boxAfter = await box(f).inputValue().catch(() => null);
            await closeWindow('Cancel');
            out.d1Db = dbIssues(JD).split('\n')[0];
            // leaving Issue Data: a description typed alone, then URL Path (A16; the text below the table)
            ({dlg, f} = await openData(JD.path, n7, 'Future Issues'));
            const frame = f.frameLocator('iframe').first();
            await frame.locator('body').click();
            await page.keyboard.type('Only a description, unsaved.');
            let d0 = dialogs.length;
            dialogAnswer = 'dismiss';
            await dlg.getByRole('tab', {name: 'Table of Contents', exact: true}).click(); await idle(page); await sleep(900);
            out.descOnlyTab = {dialogs: dialogs.slice(d0), selected: flat(await dlg.locator('[role=tab][aria-selected="true"]').first().innerText().catch(() => null), 60)};
            await snap('i-d7-desc-only-left-tab', out.descOnlyTab);
            await windowTab(dlg, 'Issue Data');
            out.descOnlyBack = await page.evaluate(() => (window.tinymce ? (tinymce.get() || []).map((ed) => ed.getContent()) : null));
            await closeWindow();
            ({dlg, f} = await openData(JD.path, n7, 'Future Issues'));
            await frame.locator('body').click();
            await page.keyboard.type('Only a description, then Close.');
            d0 = dialogs.length;
            await dlg.getByRole('button', {name: 'Close', exact: true}).first().click(); await idle(page); await sleep(900);
            out.descOnlyClose = {dialogs: dialogs.slice(d0), windowOpen: await dlg.isVisible().catch(() => false)};
            ({dlg, f} = await openData(JD.path, n7, 'Future Issues'));
            out.descAfterClose = {textarea: await f.locator('textarea[name^="description"]').first().inputValue().catch(() => null), db: dbDesc(idOf(JD, 3, 2, 2027))};
            // URL Path typed: the tab switch and Close ask; "Cancel" (the question's) keeps; the form's "Cancel" closes
            await f.locator('input[name=urlPath]').fill('i08iunsaved'); await f.locator('input[name=urlPath]').blur();
            d0 = dialogs.length;
            await dlg.getByRole('tab', {name: 'Table of Contents', exact: true}).click(); await idle(page); await sleep(900);
            out.urlTab = {dialogs: dialogs.slice(d0), selected: flat(await dlg.locator('[role=tab][aria-selected="true"]').first().innerText().catch(() => null), 60), urlPath: await f.locator('input[name=urlPath]').inputValue().catch(() => null)};
            await snap('i-d7-urlpath-left-tab', out.urlTab);
            d0 = dialogs.length;
            await dlg.getByRole('button', {name: 'Close', exact: true}).first().click(); await idle(page); await sleep(900);
            out.urlClose = {dialogs: dialogs.slice(d0), windowOpen: await dlg.isVisible().catch(() => false)};
            d0 = dialogs.length;
            await closeWindow('Cancel');
            out.formCancel = {dialogs: dialogs.slice(d0), windowOpen: await dlg.isVisible().catch(() => false)};
            // L: two form languages
            await as(JL.mg, JL.path);
            ({dlg, f} = await openData(JL.path, name(1, 1, 2026), 'Future Issues'));
            const titles = () => f.locator('input[name^="title"]').evaluateAll((els) => els.map((e) => ({name: e.name, visible: !!e.getClientRects().length})));
            out.l = {before: await titles(), descTextareas: await f.locator('textarea[name^="description"]').evaluateAll((els) => els.map((e) => e.name)),
                editors: await page.evaluate(() => (window.tinymce ? (tinymce.get() || []).map((ed) => ed.id) : null))};
            await f.locator('input[name^="title"]').first().focus(); await sleep(600);
            out.l.afterFocus = await titles();
            await snap('i-l-title-focused', out.l);
            await closeWindow('Cancel');
            facts('form', out);
        });

        // ============================================================ toc: Fields "Table of Contents" (92–100)
        if (on('toc')) await sect('toc', async () => {
            const out = (cur = {});
            await as(JS.mg, JS.path);
            for (const [k, nm] of [['sub', name(1, 1, 2025)], ['open', name(1, 2, 2025)]]) {
                const dlg = await issueWindow(JS.path, nm, 'Back Issues');
                const tp = await windowTab(dlg, 'Table of Contents');
                out[k] = {tabs: (await dlg.getByRole('tab').allInnerTexts()).map((x) => flat(x, 40)), grid: await readGrid(tp), info: await panelInfo(tp),
                    checkboxes: await tp.locator('input[type=checkbox]').count()};
                const art = tp.locator('tr.gridRow.has_extras').first();
                if (await art.count()) {
                    await art.locator('a.show_extras').click().catch(() => {}); await sleep(400);
                    out[k].rowLinks = (await art.locator('xpath=following-sibling::tr[1]').getByRole('link').allInnerTexts().catch(() => [])).map((x) => flat(x, 40));
                }
                await snap(`i-toc-s-${k}`, out[k]);
                await closeWindow();
            }
            // D1 (open access journal, no article): no Order, no Open Access
            await as(JD.mg, JD.path);
            const dlg = await issueWindow(JD.path, name(1, 1, 2025), 'Back Issues');
            const tp = await windowTab(dlg, 'Table of Contents');
            out.dEmpty = {grid: await readGrid(tp), info: await panelInfo(tp)};
            await snap('i-toc-d1-empty', out.dEmpty);
            await closeWindow();
            facts('toc', out);
        });

        // ============================================================ sc2: scenario 2 on C (721–760)
        if (on('sc2')) await sect('sc2', async () => {
            const out = (cur = {});
            const n1 = name(1, 1, 2025);
            await as(JC.mg, JC.path);
            const bp = await gotoIssues(JC.path, 'Back Issues');
            out.backOne = {grid: await readGrid(bp), info: await panelInfo(bp)};
            const ra = await rowActions(bp, n1);
            await ra.ctl.getByRole('link', {name: 'Edit', exact: true}).click();
            let dlg = page.getByRole('dialog', {name: /^Issue Management/});
            await dlg.waitFor({timeout: T}); await idle(page); await sleep(500);
            out.window = {title: flat(await dlg.locator('h1').first().innerText().catch(() => null), 120), tabs: (await dlg.getByRole('tab').allInnerTexts()).map((x) => flat(x, 40)),
                selected: flat(await dlg.locator('[role=tab][aria-selected="true"]').first().innerText().catch(() => null), 60)};
            await snap('i-sc2-window', out.window);
            let tp = await windowTab(dlg, 'Issue Data');
            let f = tp.locator('form#issueForm');
            await f.getByRole('checkbox', {name: 'Title', exact: true}).check();
            await f.locator('input[name^="title"]').first().fill('Special Issue');
            out.title = await saveForm(f, 'i-sc2-title-saved');
            out.title.list = await readGrid(await gotoIssues(JC.path, 'Back Issues'));
            ({dlg, f} = await openData(JC.path, `${n1}: Special Issue`, 'Back Issues'));
            await f.getByRole('checkbox', {name: 'Number', exact: true}).uncheck();
            out.fewer = await saveForm(f, 'i-sc2-fewer-saved');
            out.fewer.list = await readGrid(await gotoIssues(JC.path, 'Back Issues'));
            const n1b = 'Vol. 1 (2025): Special Issue';
            // leaving with an unsaved change
            ({dlg, f} = await openData(JC.path, n1b, 'Back Issues'));
            await f.frameLocator('iframe').first().locator('body').click();
            await page.keyboard.type('An issue about tides.');
            await f.locator('input[name=urlPath]').fill('tides'); await f.locator('input[name=urlPath]').blur();
            let d0 = dialogs.length;
            dialogAnswer = 'dismiss';
            await dlg.getByRole('tab', {name: 'Table of Contents', exact: true}).click(); await idle(page); await sleep(900);
            out.leaveTab = {dialogs: dialogs.slice(d0), selected: flat(await dlg.locator('[role=tab][aria-selected="true"]').first().innerText().catch(() => null), 60),
                urlPath: await f.locator('input[name=urlPath]').inputValue().catch(() => null), desc: await page.evaluate(() => (window.tinymce ? (tinymce.get() || []).map((ed) => ed.getContent()) : null))};
            await snap('i-sc2-leave-tab', out.leaveTab);
            d0 = dialogs.length;
            await dlg.getByRole('button', {name: 'Close', exact: true}).first().click(); await idle(page); await sleep(900);
            out.leaveClose = {dialogs: dialogs.slice(d0), windowOpen: await dlg.isVisible().catch(() => false)};
            d0 = dialogs.length;
            await f.getByRole('link', {name: 'Cancel', exact: true}).first().click(); await idle(page); await sleep(900);
            out.formCancel = {dialogs: dialogs.slice(d0), windowOpen: await dlg.isVisible().catch(() => false)};
            ({dlg, f} = await openData(JC.path, n1b, 'Back Issues'));
            out.reopened = {urlPath: await f.locator('input[name=urlPath]').inputValue(), desc: await page.evaluate(() => (window.tinymce ? (tinymce.get() || []).map((ed) => ed.getContent()) : null))};
            await snap('i-sc2-reopened-empty', out.reopened);
            // a description and a cover
            await f.frameLocator('iframe').first().locator('body').click();
            await page.keyboard.type('An issue about tides.');
            const chooser = page.waitForEvent('filechooser', {timeout: 10000}).catch(() => null);
            const up = page.waitForResponse((r) => /upload/i.test(r.url()) && r.request().method() === 'POST', {timeout: T}).catch(() => null);
            await f.getByRole('button', {name: 'Upload File', exact: true}).click();
            const fc = await chooser;
            if (fc) await fc.setFiles(FIX('profile-image-400.png'));
            out.upload = {chooser: !!fc, status: (await up)?.status() ?? null};
            await sleep(800);
            out.coverSave = await saveForm(f, 'i-sc2-cover-saved');
            if (out.coverSave.windowOpen) await closeWindow();
            ({dlg, f} = await openData(JC.path, n1b, 'Back Issues'));
            out.coverReopen = {coverGroup: flat(await f.getByRole('group', {name: 'Cover image'}).innerText().catch(() => null), 400), img: await f.locator('img').count(),
                alt: await f.locator('input[name^="coverImageAltText"]').count(), del: await f.getByRole('link', {name: 'Delete', exact: true}).or(f.getByRole('button', {name: 'Delete', exact: true})).count()};
            await snap('i-sc2-cover-reopened', out.coverReopen);
            await f.locator('input[name^="coverImageAltText"]').first().fill('A tide chart');
            out.altSave = await saveForm(f, 'i-sc2-alt-saved');
            if (out.altSave.windowOpen) await closeWindow();
            // the reader side
            await vis.page.goto(u(JC.path, '')); await idle(vis.page);
            await vis.page.locator('header').getByRole('link', {name: 'Current', exact: true}).first().click(); await idle(vis.page);
            const cs = await snap('i-sc2-visitor-current', {}, vis.page);
            out.current = {url: vis.page.url().replace(/^.*index\.php/, ''), h1: await vis.page.locator('h1').allInnerTexts().catch(() => []), main: flat(cs.text?.main, 600),
                cover: await vis.page.locator('main img, .page img').evaluateAll((els) => els.map((e) => ({alt: e.alt, src: (e.getAttribute('src') || '').slice(-50)}))).catch(() => []),
                aria: flat(cs.aria?.main, 900)};
            await vis.page.locator('header').getByRole('link', {name: 'Archives', exact: true}).first().click(); await idle(vis.page);
            const as2 = await snap('i-sc2-visitor-archive', {}, vis.page);
            out.archive = {main: flat(as2.text?.main, 600), aria: flat(as2.aria?.main, 900),
                summary: await vis.page.locator('.obj_issue_summary').first().evaluate((el) => ({html: el.innerHTML.replace(/\s+/g, ' ').slice(0, 900)})).catch(() => null)};
            out.db = dbIssues(JC);
            facts('sc2', out);
        });

        // ============================================================ pub: Rule 16 (351–366) and Rule 6's dates (212–222)
        if (on('pub')) await sect('pub', async () => {
            const out = (cur = {});
            const n2 = name(1, 2, 2026), n3 = name(2, 1, 2026);
            await as(JD.mg, JD.path);
            // E: published at once into D3 from its workflow (U49's path), through the suite's page object
            try {
                const {PublicationScreen} = require(path.join(app.suiteDir, 'pages', 'PublicationMetadataPages.js'));
                const ps = new PublicationScreen(page, null);
                await page.goto(u(JD.path, `/dashboard/editorial?workflowSubmissionId=${subs.E.id}&workflowMenuKey=publication_${subs.E.publicationId}_titleAbstract`));
                await idle(page); await sleep(1500);
                const pr = page.waitForResponse((x) => x.url().includes('/publish') && x.request().method() !== 'GET', {timeout: T}).catch(() => null);
                await ps.publish({futureIssueLabel: /Vol\. 2 No\. 1 \(2026\)/}).catch((er) => { out.eError = flat(er.message, 300); });
                out.ePublish = (await pr)?.status() ?? null;
                await idle(page);
                await snap('i-e-published');
            } catch (er) { out.eError = flat(er.message, 300); }
            out.pubsBefore = Object.fromEntries(['A', 'B', 'E'].map((k) => [k, dbPub(subs[k].id)]));
            out.visitorABefore = await visit(u(JD.path, `/article/view/${subs.A.id}`), 'i-pub-a-before');
            // D2: a typed date, saved, then published (box unticked)
            let {dlg, f} = await openData(JD.path, n2, 'Future Issues');
            await box(f).fill('2026-01-15'); await page.keyboard.press('Escape').catch(() => {});
            out.d2Save = await saveForm(f, 'i-pub-d2-date-typed');
            if (out.d2Save.windowOpen) await closeWindow();
            out.d2Publish = await publishRow(JD.path, n2, {email: false});
            out.afterD2 = dbIssues(JD);
            // D3: Cancel, then OK with the box left ticked
            const since = new Date();
            out.d3Cancel = await publishRow(JD.path, n3, {email: true, cancel: true, snapName: 'i-pub-window'});
            out.afterCancel = {db: dbIssues(JD), future: await readGrid(await gotoIssues(JD.path, 'Future Issues'))};
            out.d3Publish = await publishRow(JD.path, n3, {email: true});
            out.afterD3 = {db: dbIssues(JD), back: await readGrid(await gotoIssues(JD.path, 'Back Issues')), future: await readGrid(await gotoIssues(JD.path, 'Future Issues'))};
            await snap('i-pub-back-after-d3', out.afterD3);
            out.pubsAfter = Object.fromEntries(['A', 'B', 'E'].map((k) => [k, dbPub(subs[k].id)]));
            out.visitorAAfter = await visit(u(JD.path, `/article/view/${subs.A.id}`), 'i-pub-a-after');
            out.visitorBAfter = await visit(u(JD.path, `/article/view/${subs.B.id}`), 'i-pub-b-after');
            out.d3Page = await visit(u(JD.path, `/issue/view/${idOf(JD, 2, 1, 2026)}`), 'i-pub-d3-page');
            out.notifBefore = sql(app, `select count(*) from notifications where context_id=${JD.id} and type=${NOTIF_ISSUE}`);
            out.jobs = await drainJobs(app).then((r) => flat(JSON.stringify(r), 400)).catch((er) => `drain error ${flat(er.message, 200)}`);
            out.notifAfter = sql(app, `select u.username from notifications n join users u on u.user_id=n.user_id where n.context_id=${JD.id} and n.type=${NOTIF_ISSUE} order by 1`);
            out.mail = {};
            for (const x of [JD.mg, JD.rd, JD.au, JD.ed]) out.mail[x] = await app.mail.count({to: `${x}@mail.test`, since}).catch((er) => `err ${flat(er.message, 100)}`);
            try { const m = await app.mail.find({to: `${JD.rd}@mail.test`, since, timeoutMs: 15000}); out.mailSubject = m.Subject; } catch (er) { out.mailSubject = `none: ${flat(er.message, 100)}`; }
            facts('pub', out);
        });

        // ============================================================ inc1: Save untouched drops the time; the orders (Rules 6, 20, 25a; A13, A19)
        async function inc1(X, label, trio, older, {site = false, firstEmailed = false} = {}) {
            const out = (cur = {});
            await as(X.mg, X.path, {site});
            const [a, b, c] = trio;
            out.published = {};
            for (const nm of [a, b, c]) {
                if (label === 'd' && nm === a && firstEmailed) continue; // D3 was published in the pub phase
                out.published[nm] = (await publishRow(X.path, nm, {email: false})).res.status;
                await sleep(2500);
            }
            const state = async (k) => {
                const s = {db: dbIssues(X), back: await backReads(X.path, `${label}-${k}`), archive: await archiveReads(X.path, X, `${label}-${k}`)};
                out[k] = s;
                return s;
            };
            await state('s0-published');
            // Save untouched on b (published after a, not the current one)
            let {f} = await openData(X.path, b, 'Back Issues');
            out.bBox = {box: await box(f).inputValue(), desc: await f.locator('textarea[name^="description"]').first().inputValue().catch(() => null)};
            out.bSave = await saveForm(f, `i-${label}-b-saved`);
            out.bSave.boxSame = await box(f).inputValue().catch(() => null);
            if (out.bSave.windowOpen) await closeWindow();
            await state('s1-b-saved');
            // after a reload: the tab reopened
            await page.reload(); await idle(page);
            ({f} = await openData(X.path, b, 'Back Issues'));
            out.bReload = {box: await box(f).inputValue()};
            await closeWindow();
            // Save untouched on a: a and b now share one value
            ({f} = await openData(X.path, a, 'Back Issues'));
            out.aSave = await saveForm(f, `i-${label}-a-saved`);
            if (out.aSave.windowOpen) await closeWindow();
            await state('s2-a-saved');
            // a changed date (Rule 6): the older issue to the 15th, its column and page
            ({f} = await openData(X.path, older.name, 'Back Issues'));
            await box(f).fill(older.newDate); await page.keyboard.press('Escape').catch(() => {});
            out.olderSave = await saveForm(f, `i-${label}-older-date-saved`);
            if (out.olderSave.windowOpen) await closeWindow();
            out.olderBack = await readGrid(await gotoIssues(X.path, 'Back Issues'));
            out.olderPage = await visit(u(X.path, `/issue/view/${older.id}`), `i-${label}-older-page`);
            out.olderDb = dbIssues(X);
            facts(`inc1-${label}`, out);
        }
        if (on('inc1')) await sect('inc1', () => inc1(JD, 'd', [name(2, 1, 2026), name(2, 2, 2026), name(2, 3, 2026)], {name: name(1, 1, 2025), id: idOf(JD, 1, 1, 2025), newDate: '2025-03-15'}, {firstEmailed: on('pub')}));
        if (on('eidos')) await sect('eidos', async () => {
            await inc1(JE, 'e', [name(2, 1, 2026), name(2, 2, 2026), name(2, 3, 2026)], {name: name(1, 1, 2025), id: idOf(JE, 1, 1, 2025), newDate: '2025-03-15'}, {site: true});
            const s = await snap('i-e-archive-final', {}, vis.page);
            facts('eidos-archive-text', flat(s.text?.main, 1200));
        });

        // ============================================================ inc2: the description the box shows and Save sends (80, 89; Rule 6)
        if (on('inc2')) await sect('inc2', async () => {
            const out = (cur = {});
            const n5 = name(3, 1, 2027);
            const id5 = idOf(JD, 3, 1, 2027);
            await as(JD.mg, JD.path);
            out.db0 = dbDesc(id5);
            const readHalves = async () => page.evaluate(() => {
                const ta = document.querySelector('form#issueForm textarea[name^="description"]');
                const ed = window.tinymce && ta ? tinymce.get(ta.id) : null;
                return {taName: ta && ta.name, taId: ta && ta.id, taValue: ta && ta.value, taDefault: ta && ta.defaultValue, taVisible: !!(ta && ta.getClientRects().length),
                    editorContent: ed ? ed.getContent() : null, editorBody: ed ? ed.getBody().innerHTML : null, editorDirty: ed ? ed.isDirty() : null};
            });
            let {dlg, f} = await openData(JD.path, n5, 'Future Issues');
            out.open1 = await readHalves();
            await snap('i-inc2-open', {halves: out.open1});
            await loc(page, 'Issue Data: the Description rich-text box (iframe)', f.locator('iframe').first());
            await loc(page, 'Issue Data: the Description textarea', f.locator('textarea[name^="description"]').first());
            // the tab left with nothing touched: does the rewrite count as a change?
            let d0 = dialogs.length;
            dialogAnswer = 'dismiss';
            await dlg.getByRole('tab', {name: 'Table of Contents', exact: true}).click(); await idle(page); await sleep(900);
            out.leaveUntouched = {dialogs: dialogs.slice(d0), selected: flat(await dlg.locator('[role=tab][aria-selected="true"]').first().innerText().catch(() => null), 60)};
            await closeWindow();
            out.dbAfterLeave = dbDesc(id5);
            // Save with nothing touched
            ({dlg, f} = await openData(JD.path, n5, 'Future Issues'));
            out.open2 = await readHalves();
            out.save = await saveForm(f, 'i-inc2-saved', {fields: /description/});
            out.halvesAfterSave = out.save.windowOpen ? await readHalves() : null;
            out.db1 = dbDesc(id5);
            if (out.save.windowOpen) await closeWindow();
            // reopened, then after a reload
            ({dlg, f} = await openData(JD.path, n5, 'Future Issues'));
            out.reopen = await readHalves();
            await closeWindow();
            await page.reload(); await idle(page);
            ({dlg, f} = await openData(JD.path, n5, 'Future Issues'));
            out.reload = await readHalves();
            await snap('i-inc2-reloaded', {halves: out.reload});
            await closeWindow();
            // the other end: D4's plain <p> description (saved untouched in inc1) and D7 (no description)
            out.plainD4 = dbDesc(idOf(JD, 2, 2, 2026));
            out.plainD3 = dbDesc(idOf(JD, 2, 1, 2026));
            out.noneD7 = dbDesc(idOf(JD, 3, 2, 2027));
            // the issue's page as the manager previews it (the reader side of the rewrite)
            out.preview = await visit(u(JD.path, `/issue/view/${id5}`), 'i-inc2-preview', page);
            out.previewDescHtml = flat(await page.locator('.description').first().innerHTML().catch(() => null), 900);
            facts('inc2', out);
        });

        // ============================================================ order: Rule 20 and A23 (392–405), Rule 25a (458–461)
        if (on('order')) await sect('order', async () => {
            const out = (cur = {});
            await as(JD.mg, JD.path);
            let back = await gotoIssues(JD.path, 'Back Issues');
            out.before = {grid: await readGrid(back), db: dbIssues(JD), orders: dbOrders(JD), archive: await archiveReads(JD.path, JD, 'order-before', 3)};
            const orderLink = back.locator('.pkp_linkaction_orderItems').first();
            out.orderOffered = await orderLink.count();
            await orderLink.click(); await sleep(600);
            out.controls = (await back.locator('.order_finish_controls a, .order_finish_controls button').allInnerTexts().catch(() => [])).map((x) => flat(x, 40));
            await snap('i-order-mode', {controls: out.controls});
            const rows = (out.before.grid.rows || []).map((r) => r.split(' | ')[0].replace(/^Settings /, ''));
            const last = rows[rows.length - 1], second = rows[1];
            async function dragRowAbove(moving, target) {
                const mb = await rowOf(back, moving).boundingBox(); const tb = await rowOf(back, target).boundingBox();
                await page.mouse.move(mb.x + 40, mb.y + mb.height / 2);
                await page.mouse.down();
                await page.mouse.move(mb.x + 40, mb.y + mb.height / 2 - 6, {steps: 4});
                await page.mouse.move(tb.x + 40, tb.y + 4, {steps: 20});
                await page.mouse.move(tb.x + 40, tb.y - 8, {steps: 6});
                await sleep(250);
                await page.mouse.up();
                await sleep(500);
            }
            await dragRowAbove(last, second);
            out.afterDragCancel = await readGrid(back);
            await back.locator('.order_finish_controls .cancelFormButton').first().click(); await idle(page); await sleep(800);
            out.afterCancelOrdering = {grid: await readGrid(back), orders: dbOrders(JD)};
            await orderLink.click(); await sleep(600);
            await dragRowAbove(last, second); // the current issue stays at the top
            out.afterDrag = await readGrid(back);
            const w = page.waitForResponse((r) => /save-sequence|saveSequence/.test(r.url()), {timeout: T}).catch(() => null);
            await back.locator('.order_finish_controls .saveButton').first().click();
            out.done = (await w)?.status() ?? null;
            await idle(page); await sleep(800);
            out.afterDoneSamePage = await readGrid(back);
            back = await gotoIssues(JD.path, 'Back Issues');
            out.afterDone = {grid: await readGrid(back), orders: dbOrders(JD), db: dbIssues(JD), archive: await archiveReads(JD.path, JD, 'order-done', 3)};
            await snap('i-order-done', {grid: out.afterDone.grid});
            out.d8 = (await publishRow(JD.path, name(4, 1, 2028), {email: false})).res.status;
            out.afterD8 = {grid: await readGrid(await gotoIssues(JD.path, 'Back Issues')), orders: dbOrders(JD), db: dbIssues(JD), archive: await archiveReads(JD.path, JD, 'order-d8', 3)};
            await snap('i-order-after-d8', {grid: out.afterD8.grid});
            facts('order', out);
        });

        // ============================================================ arch: Rule 25 (449–456)
        if (on('arch')) await sect('arch', async () => {
            const out = (cur = {});
            out.p1 = await visit(u(JG.path, '/issue/archive'), 'i-arch-g-p1');
            out.p1Nav = flat(await vis.page.locator('.cmp_pagination, nav.pagination, .pagination').first().innerText().catch(() => null), 200);
            out.p2 = await visit(u(JG.path, '/issue/archive/2'), 'i-arch-g-p2');
            out.p2h1 = await vis.page.locator('h1').allInnerTexts().catch(() => []);
            out.p3 = await visit(u(JG.path, '/issue/archive/3'), 'i-arch-g-p3');
            // the header's "Archives", pressed
            await vis.page.goto(u(JD.path, '')); await idle(vis.page);
            await vis.page.locator('header').getByRole('link', {name: 'Archives', exact: true}).first().click(); await idle(vis.page);
            out.headerArchives = {url: vis.page.url().replace(/^.*index\.php/, ''), h1: await vis.page.locator('h1').allInnerTexts().catch(() => [])};
            out.unpublishedListed = (await vis.page.locator('main').innerText().catch(() => '')).match(/Vol\. 3 No\. [12] \(2027\)/g);
            await snap('i-arch-d-header', out.headerArchives, vis.page);
            facts('arch', out);
        });
        // ============================================================ order2: Rule 20's first PostgreSQL end (A23): the current issue left at the top on "Done"
        if (on('order2')) await sect('order2', async () => {
            const out = (cur = {});
            await as(JO.mg, JO.path);
            let back = await gotoIssues(JO.path, 'Back Issues');
            out.before = {grid: await readGrid(back), db: dbIssues(JO), archive: await archiveReads(JO.path, JO, 'order2-before', 3)};
            await snap('i-order2-before', {grid: out.before.grid});
            // Fields "Row actions": a published issue that is not the current one, and the current one
            out.rowNonCurrent = (await rowActions(back, name(3, 1, 2025))).links;
            back = await gotoIssues(JO.path, 'Back Issues');
            out.rowCurrent = (await rowActions(back, name(4, 1, 2026))).links;
            back = await gotoIssues(JO.path, 'Back Issues');
            const orderLink = back.locator('.pkp_linkaction_orderItems').first();
            await orderLink.click(); await sleep(600);
            // Vol. 1 (2023), the last row, dropped onto the upper half of Vol. 2 (2024), the third: the current Vol. 4 stays first
            const mv = rowOf(back, name(1, 1, 2023)), tg = rowOf(back, name(2, 1, 2024));
            const mb = await mv.boundingBox(); const tb = await tg.boundingBox();
            await page.mouse.move(mb.x + 40, mb.y + mb.height / 2);
            await page.mouse.down();
            await page.mouse.move(mb.x + 40, mb.y + mb.height / 2 - 6, {steps: 4});
            await page.mouse.move(tb.x + 40, tb.y + tb.height * 0.3, {steps: 20});
            await sleep(250);
            await page.mouse.up();
            await sleep(600);
            out.afterDrag = await readGrid(back);
            await snap('i-order2-dragged', {grid: out.afterDrag});
            const w = page.waitForResponse((r) => /save-sequence|saveSequence/.test(r.url()), {timeout: T}).catch(() => null);
            await back.locator('.order_finish_controls .saveButton').first().click();
            out.done = (await w)?.status() ?? null;
            await idle(page); await sleep(800);
            out.afterDoneSamePage = await readGrid(back);
            back = await gotoIssues(JO.path, 'Back Issues');
            out.afterDone = {grid: await readGrid(back), orders: dbOrders(JO), db: dbIssues(JO), archive: await archiveReads(JO.path, JO, 'order2-done', 3)};
            await snap('i-order2-done', {grid: out.afterDone.grid});
            facts('order2', out);
        });

        // ============================================================ a4: Fields "Date Published", A4's "the issue saved next does not get it" (76)
        if (on('a4')) await sect('a4', async () => {
            const out = (cur = {});
            await as(JN.mg, JN.path);
            const fp = await gotoIssues(JN.path, 'Future Issues');
            await fp.getByRole('link', {name: 'Create Issue', exact: true}).click();
            const cw = topDialog();
            const cf = cw.locator('form#issueForm');
            await cf.locator('input[name=volume]').waitFor({timeout: T}); await idle(page); await sleep(800);
            await cf.locator('input[name=volume]').fill('abc');
            await cf.locator('input[name=number]').fill('1');
            await cf.locator('input[name=year]').fill('2026');
            await cf.getByRole('checkbox', {name: 'Title', exact: true}).uncheck();
            out.createRefused = await saveForm(cf, 'i-a4-create-refused');
            out.createRefused.boxAfter = await box(cf).inputValue().catch(() => null);
            await cf.locator('input[name=volume]').fill('7');
            out.createSaved = await saveForm(cf, 'i-a4-create-saved');
            out.db1 = dbIssues(JN);
            // the same on "Issue Data" of the issue just created (unpublished, empty date)
            const {f} = await openData(JN.path, name(7, 1, 2026), 'Future Issues');
            out.dataBefore = await box(f).inputValue().catch(() => null);
            await f.locator('input[name=volume]').fill('abc');
            out.dataRefused = await saveForm(f, 'i-a4-data-refused');
            out.dataRefused.boxAfter = await box(f).inputValue().catch(() => null);
            await f.locator('input[name=volume]').fill('8');
            out.dataSaved = await saveForm(f, 'i-a4-data-saved');
            out.db2 = dbIssues(JN);
            facts('a4', out);
        });
    } finally {
        try { facts('serverLog', slog.since(from).slice(0, 40)); } catch (er) { facts('serverLog', `error ${flat(er.message, 200)}`); }
        facts('dialogs', dialogs);
        await mgr.close(); await vis.close();
    }
});
