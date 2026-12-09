// U10 claim check, chunk I1 (housekeeping 2026-12-09): three incidentals rows
// for U10 in docs/tracking/incidentals.md, on all three apps.
// Spec: docs/specs/U10-appearance-and-theming.md — the Fields row "Colour",
// Rule 6 "Colour", Rule 6a (a browser that opened the journal before),
// register A10 and A27, footnotes l, f-a10, f-a27 (z is a code read).
//
//   field  Settings › Website › Appearance › "Theme": the "Colour" field as
//          a new journal shows it, read only.
//   box    "Colour" typed in the box and "Save" pressed: #FFFF00, #000080,
//          red, #12345, #fff, #ff0; the header on the home page, About,
//          the item page and the list page for a browser that never opened
//          the journal; the box on the page and after a reload.
//   api    the theme save the tab sends (`PUT contexts/{id}/theme`, its own
//          body captured from an untouched "Save"), with `baseColour` set to
//          #fff, #ff0, #FFFFFF, #12, #12345, ["#fff"] and null: the answer,
//          the stored row, the server log, the compiled sheet and the header
//          for a new visitor, the tab's box after a reload, and what an
//          untouched "Save" then sends.
//   leave  the "Theme" tab left with an unsaved colour (side tab and back,
//          then another page).
//   multi  two scratch journals A and B (Rule 6a, A10, row 9): a browser
//          that opened A right after a save; then both sheets left to age
//          185 s; browsers that opened A and B then; A saved (B's and the
//          site's compiled sheet files read before and after); a browser
//          that opens B after A's save; B saved at once; each browser's
//          reloads, with CDP's cache flags and the sheet's headers.
//   eidos  OJS only (row 3; note z): a third scratch journal on Eidos with a
//          published article; the article page's "Metrics" chart data as the
//          page's own HTML carries it (`monthLabels`), with "Default Theme"
//          ticked, then unticked on Settings › Website › "Plugins".
//
// Seeds its own scratch journals per app and run (tag u10i1), signs in as
// their managers, records every screen with screen().
//
//   bin/app-lock.sh shared ojs -- env PROBE_FEATURE=U10 PROBE_AGENT=ccI1 PROBE_RUN=r1 node bin/probe.js ojs shared/playwright/checks/U10/I1/i1.js
//   (one process per app: ojs, omp, ops, at once; the apps share nothing)
//   PROBE_RUN=r2 for the second run, started only after r1's "multi" phase
//   has ended on that app (any theme save on an install resets every
//   journal's sheet, so two runs at once spoil each other's timing).
//   PHASES=seed,field,box,api,leave,multi,eidos (default all); a later phase alone
//   reuses outFile('i1-state.json') of its run. No other script is needed.
const fs = require('fs');
const path = require('path');
const {forEachApp, launch, signIn, screen, shot, record, loc, note, idle, tag, apiAs, sql, outFile, serverLog} =
    require('../../../probe');

const ALL = ['seed', 'field', 'box', 'api', 'leave', 'multi', 'eidos'];
const PHASES = process.env.PHASES ? process.env.PHASES.split(',') : ALL;
const on = (p) => PHASES.includes(p);
const AGE = parseInt(process.env.AGE || '185', 10);
const T = 20_000;
const REPO = path.resolve(__dirname, '../../../../..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (t, n = 400) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const retry = async (what, fn, n = 2) => { for (let i = 0; ; i++) { try { return await fn(); } catch (e) { if (i >= n) throw e; console.log('[i1] retry', what, String(e.message || e).slice(0, 80)); await sleep(4000); } } };
const log = (...a) => console.log('[i1]', new Date().toISOString().slice(11, 19), ...a);
const THEME_SAVE = /\/api\/v1\/contexts\/\d+\/theme/;

// ---- colour arithmetic --------------------------------------------------------
const rgb = (s) => (String(s || '').match(/\d+(\.\d+)?/g) || []).map(Number);
const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const contrast = (a, b) => { const A = rgb(a), B = rgb(b); if (A.length < 3 || B.length < 3) return null; const [x, y] = [lum(A), lum(B)].sort((p, q) => q - p); return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100; };

async function snap(page, name, extra = {}) {
    const s = await screen(page).catch((e) => ({url: page.url(), screenError: String(e.message || e).slice(0, 300)}));
    record(name, {...s, ...extra});
    await shot(page, name).catch(() => {});
    return s;
}

/** The public header as the page draws it. */
async function headerRead(page) {
    await page.locator('header.pkp_structure_head').first().waitFor({timeout: T}).catch(() => {});
    const r = await page.evaluate(() => {
        const cs = (el) => (el ? getComputedStyle(el) : null);
        const head = document.querySelector('header.pkp_structure_head');
        const name = document.querySelector('.pkp_site_name a');
        const menu = document.querySelector('#navigationPrimary > li > a');
        return {
            url: location.pathname,
            headerBg: head ? cs(head).backgroundColor : null,
            name: name ? {text: name.innerText.replace(/\s+/g, ' ').trim().slice(0, 80), colour: cs(name).color} : null,
            menu: menu ? {text: menu.innerText.replace(/\s+/g, ' ').trim(), colour: cs(menu).color} : null,
            sheets: [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => (l.getAttribute('href') || '').replace(/^https?:\/\/[^/]+/, '')).filter((h) => /stylesheet/.test(h)),
        };
    }).catch((e) => ({error: String(e.message || e).slice(0, 200)}));
    if (r.headerBg && r.name) r.nameContrast = contrast(r.headerBg, r.name.colour);
    if (r.headerBg && r.menu) r.menuContrast = contrast(r.headerBg, r.menu.colour);
    return r;
}

/** CDP on a page: every request for the theme's compiled sheet, with cache flags and headers. */
async function watchSheet(page, label) {
    const seen = [];
    const byId = {};
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    cdp.on('Network.requestWillBeSent', (e) => {
        if (!/css\?name=stylesheet/.test(e.request.url)) return;
        byId[e.requestId] = {label, at: Date.now(), url: e.request.url.replace(/^https?:\/\/[^/]+/, ''), ifModifiedSince: e.request.headers['If-Modified-Since'] || null};
    });
    cdp.on('Network.requestServedFromCache', (e) => { if (byId[e.requestId]) byId[e.requestId].servedFromCache = true; });
    cdp.on('Network.responseReceived', (e) => {
        const x = byId[e.requestId];
        if (!x) return;
        const h = Object.fromEntries(Object.entries(e.response.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
        Object.assign(x, {status: e.response.status, fromDiskCache: !!e.response.fromDiskCache,
            lastModified: h['last-modified'] || null, date: h.date || null, cacheControl: h['cache-control'] || null, etag: h.etag || null, expires: h.expires || null, contentLength: h['content-length'] || null,
            headerNames: Object.keys(h).sort()});
        if (x.lastModified && x.date) x.ageAtResponse = (Date.parse(x.date) - Date.parse(x.lastModified)) / 1000;
    });
    cdp.on('Network.loadingFinished', (e) => { const x = byId[e.requestId]; if (x) { x.encodedDataLength = e.encodedDataLength; seen.push(x); delete byId[e.requestId]; } });
    cdp.on('Network.loadingFailed', (e) => { const x = byId[e.requestId]; if (x) { x.failed = e.errorText; seen.push(x); delete byId[e.requestId]; } });
    return seen;
}

const aboutLabel = (app) => (app.name === 'ojs' ? 'About the Journal' : app.name === 'omp' ? 'About the Press' : 'About the Server');

forEachApp(async (app) => {
    const isOjs = app.name === 'ojs', isOmp = app.name === 'omp';
    const {WebsiteSettings, PublicLook} = require('../../../pages/AppearancePages.js');
    const stateFile = outFile('i1-state.json');
    let st = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : null;
    const saveState = () => fs.writeFileSync(stateFile, JSON.stringify(st, null, 2));
    const fact = (k, v) => { record('facts', {[k]: v}, {merge: true}); log(app.name, k, JSON.stringify(v).slice(0, 1500)); };
    const cu = (ctx, p = '') => app.url(`/index.php/${ctx}${p}`);
    const itemPath = (id) => (isOjs ? `/article/view/${id}` : isOmp ? `/catalog/book/${id}` : `/preprint/view/${id}`);
    const listPath = () => (isOjs ? `/issue/view/${st.issueA}` : isOmp ? '/catalog' : '/preprints');
    const stored = (ctxId) => sql(app, `select coalesce(setting_value,'<NULL>') || ' [' || setting_type || ']' from plugin_settings where plugin_name='defaultthemeplugin' and context_id=${ctxId} and setting_name='baseColour'`) || '(no row)';
    const cacheDir = path.join(path.isAbsolute(app.root) ? app.root : path.join(REPO, app.root), 'cache');
    const sheets = (ids) => { try { return fs.readdirSync(cacheDir).filter((f) => ids.some((id) => f.startsWith(`${id}-stylesheet-`))).map((f) => ({f, mtime: new Date(fs.statSync(path.join(cacheDir, f)).mtimeMs).toISOString().slice(11, 23)})); } catch (e) { return `ERR ${e.message}`; } };
    const allCss = () => { try { return fs.readdirSync(cacheDir).filter((f) => f.endsWith('.css')).length; } catch { return null; } };
    const slog = serverLog(app, {match: /deprecat|error|exception|fatal|warning|\[5\d\d\]/i});

    // ---- seed -----------------------------------------------------------------
    if (on('seed') || !st) {
        const t = tag('u10i1');
        const tA = `${t}a`, tB = `${t}b`;
        const specA = {tag: tA, context: {name: `U10 I1 A ${t}`, acronym: 'I1A'}, users: [{username: `${tA}m`, roles: ['manager'], givenName: 'Ida', familyName: 'Manager'}, {username: `${tA}au`, roles: ['author'], givenName: 'Abe', familyName: 'Author'}]};
        if (isOjs) specA.issues = [{volume: 1, number: 1, year: 2026, published: true}];
        const A = await retry('seed A', () => app.api.createContext(specA));
        const subA = {tag: `${tA}s`, context: tA, submitter: `${tA}au`, title: `I1 item ${t}`, published: true};
        if (isOjs) subA.issue = {volume: 1, number: 1, year: 2026};
        const sA = await retry('seed item', () => app.api.createSubmission(subA));
        const B = await retry('seed B', () => app.api.createContext({tag: tB, context: {name: `U10 I1 B ${t}`, acronym: 'I1B'}, users: [{username: `${tB}m`, roles: ['manager'], givenName: 'Bo', familyName: 'Manager'}]}));
        st = {t, A: tA, B: tB, idA: A.contextId, idB: B.contextId, itemA: sA.submissionId, issueA: isOjs && A.issues ? A.issues[0].id : null};
        saveState();
        note(`I1 [${app.name}] ${process.env.PROBE_RUN || ''}: A=${tA} (id ${st.idA}, item ${st.itemA}${isOjs ? `, issue ${st.issueA}` : ''}), B=${tB} (id ${st.idB}, empty)`);
    }

    const mgr = await launch(app);
    const page = mgr.page;
    const mgrDialogs = [];
    page.on('dialog', (d) => { mgrDialogs.push({type: d.type(), message: d.message(), at: page.url()}); d.accept().catch(() => {}); });
    await retry('signIn', () => signIn(page, `${st.A}m`, {contextPath: st.A}));
    await idle(page);
    const settings = new WebsiteSettings(page, st.A);
    const reloadSettings = async (ws = settings) => { try { await ws.reload(); } catch { await retry('goto', () => ws.goto()); } };

    /** A browser that never opened the journal: its read of one public page. */
    const freshRead = async (ctx, p, name) => {
        const f = await launch(app);
        const seen = await watchSheet(f.page, 'fresh');
        try {
            await f.page.goto(cu(ctx, p)); await idle(f.page);
            const h = await headerRead(f.page);
            if (name) await snap(f.page, name, {header: h});
            await sleep(200);
            return {...h, sheet: seen.slice(-1)[0] || null};
        } finally { await f.close(); }
    };

    /** Press the tab's "Save" alone and read what it sent and got. */
    const pressSave = async (theme) => {
        const sent = [];
        const onReq = (r) => { if (THEME_SAVE.test(r.url()) && r.method() !== 'GET') { let b = null; try { b = r.postDataJSON(); } catch { b = r.postData(); } sent.push({method: r.method(), override: r.headers()['x-http-method-override'] || null, body: b}); } };
        page.on('request', onReq);
        const w = page.waitForResponse((r) => THEME_SAVE.test(r.url()) && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
        await theme.saveButton.click();
        const r = await w;
        page.off('request', onReq);
        const saved = await theme.savedStatus.first().waitFor({timeout: 8000}).then(() => true).catch(() => false);
        let resp = null; try { resp = r ? await r.json() : null; } catch { /* not JSON */ }
        return {status: r && r.status(), saved, sent: sent.map((s) => ({method: s.method, override: s.override})), sentBaseColour: sent.map((s) => (s.body && typeof s.body === 'object' ? s.body.baseColour : s.body)), body: sent.length && typeof sent[0].body === 'object' ? sent[0].body : null, respBaseColour: resp && typeof resp === 'object' ? (resp.baseColour === undefined ? '(absent)' : resp.baseColour) : null};
    };

    try {
        // ---- field: the "Colour" field as a new journal shows it (line 110) ------------
        if (on('field')) {
            try {
                await retry('goto', () => settings.goto());
                const theme = await settings.open('theme');
                const f = theme.colourField;
                const o = {
                    label: flat(await f.locator('legend, label, .pkpFormFieldLabel').first().innerText().catch(() => null)),
                    description: flat(await f.locator('.pkpFormField__description').first().innerText().catch(() => null)),
                    fieldText: flat(await f.innerText().catch(() => null), 600),
                    box: await theme.colourBox.inputValue(),
                    inputs: await f.locator('input').evaluateAll((els) => els.map((e) => ({value: e.value, labelledby: e.getAttribute('aria-labelledby'), label: (document.getElementById(e.getAttribute('aria-labelledby') || '') || {}).innerText || null}))),
                    labels: await theme.fieldLabels(),
                    db: stored(st.idA),
                };
                await snap(page, '01-theme-tab-new', {colour: o});
                await loc(page, 'Theme: the "Colour" field', f);
                await loc(page, 'Theme: the colour box (picker\'s first input)', theme.colourBox);
                await loc(page, 'Theme: "Save"', theme.saveButton);
                fact('field', o);
            } catch (e) { fact('ERROR-field', String(e.stack || e).slice(0, 800)); }
        }

        // ---- box: "Colour" through the box (Rule 6, 288–297; A27 1861) -----------------
        if (on('box')) {
            for (const code of ['#FFFF00', '#000080', 'red', '#12345', '#fff', '#ff0']) {
                const nm = `10-box-${code.replace(/\W/g, '') || 'x'}`;
                try {
                    const o = {code};
                    if (!/\/management\/settings\/website/.test(page.url())) await retry('goto', () => settings.goto());
                    let theme = await settings.open('theme');
                    o.before = await theme.colourBox.inputValue();
                    await theme.typeColour(code);
                    await sleep(300);
                    o.typed = await theme.colourBox.inputValue();
                    Object.assign(o, await pressSave(theme));
                    if (o.body && !st.formBody) { st.formBody = o.body; saveState(); }
                    delete o.body;
                    await idle(page);
                    o.boxAfterSave = await theme.colourBox.inputValue();
                    o.fieldErrors = (await theme.colourField.locator('.pkpFieldError').allInnerTexts().catch(() => [])).map((x) => flat(x, 200));
                    await snap(page, `${nm}-saved`, {colour: o});
                    await reloadSettings();
                    theme = await settings.open('theme');
                    o.boxAfterReload = await theme.colourBox.inputValue();
                    await snap(page, `${nm}-reloaded`, {boxAfterReload: o.boxAfterReload});
                    o.db = stored(st.idA);
                    o.home = await freshRead(st.A, '', `${nm}-fresh-home`);
                    if (code === '#FFFF00' || code === '#000080') {
                        o.about = await freshRead(st.A, '/about', `${nm}-fresh-about`);
                        o.item = await freshRead(st.A, itemPath(st.itemA), `${nm}-fresh-item`);
                        o.list = await freshRead(st.A, listPath(), `${nm}-fresh-list`);
                    }
                    fact(`box ${code}`, o);
                } catch (e) { fact(`ERROR-box ${code}`, String(e.stack || e).slice(0, 800)); }
            }
        }

        // ---- api: the theme save with a hand-built baseColour (row 2; A27, f-a27, l) ----
        if (on('api')) {
            const values = ['#fff', '#ff0', '#FFFFFF', '#12', '#12345', ['#fff'], null];
            // the tab's own body, from an untouched "Save"
            if (!st.formBody) {
                await retry('goto', () => settings.goto());
                const theme = await settings.open('theme');
                const s = await pressSave(theme);
                st.formBody = s.body; saveState();
            }
            const base = {...st.formBody}; delete base.csrfToken;
            for (const value of values) {
                const key = JSON.stringify(value);
                const nm = `20-api-${value === null ? 'null' : Array.isArray(value) ? 'list' : String(value).replace(/\W/g, '')}`;
                try {
                    const o = {value};
                    await retry('goto', () => settings.goto());
                    await idle(page);
                    // start from the default colour
                    const r0 = await apiAs(page, 'PUT', `contexts/${st.idA}/theme`, {...base, baseColour: '#1E6292'});
                    o.reset = {status: r0.status(), db: stored(st.idA)};
                    const from = slog.mark();
                    const resp = await apiAs(page, 'PUT', `contexts/${st.idA}/theme`, {...base, baseColour: value});
                    o.status = resp.status();
                    o.contentType = resp.headers()['content-type'] || null;
                    const text = await resp.text().catch(() => '');
                    o.bodyLength = text.length;
                    try { const j = JSON.parse(text); o.bodyKeys = j && typeof j === 'object' ? Object.keys(j) : typeof j; o.respBaseColour = j && typeof j === 'object' && 'baseColour' in j ? j.baseColour : '(absent)'; o.bodyHead = o.status >= 400 ? text.slice(0, 300) : null; } catch { o.bodyHead = text.slice(0, 300); }
                    await sleep(500);
                    o.log = slog.since(from, {only: `/${st.A}/`}).map((l) => flat(l, 300)).slice(0, 8);
                    o.db = stored(st.idA);
                    o.cacheAfterSave = sheets([st.idA]);
                    o.home = await freshRead(st.A, '', `${nm}-fresh-home`);
                    if (['#fff', '#ff0', '#12', '#12345'].includes(value)) o.about = await freshRead(st.A, '/about', `${nm}-fresh-about`);
                    // the sheet's rule for the header, from the compiled file
                    try {
                        const f = sheets([st.idA]);
                        if (Array.isArray(f) && f.length) {
                            const css = fs.readFileSync(path.join(cacheDir, f[0].f), 'utf8');
                            o.sheetHeadRules = (css.match(/[^}]*\.pkp_structure_head\{[^}]*\}/g) || []).slice(0, 2).map((x) => flat(x, 200));
                            o.sheetSiteNameRules = (css.match(/[^}]*\.pkp_site_name[^{]*\{[^}]*color[^}]*\}/g) || []).slice(0, 2).map((x) => flat(x, 200));
                        }
                    } catch (e) { o.sheetReadError = String(e.message).slice(0, 100); }
                    // what the tab shows, and what an untouched "Save" sends
                    await reloadSettings();
                    const theme = await settings.open('theme');
                    o.tabBox = await theme.colourBox.inputValue();
                    o.tabInputs = await theme.colourField.locator('input').evaluateAll((els) => els.map((e) => e.value));
                    await snap(page, `${nm}-tab`, {tabBox: o.tabBox, tabInputs: o.tabInputs});
                    const from2 = slog.mark();
                    o.untouched = await pressSave(theme);
                    delete o.untouched.body;
                    await sleep(500);
                    o.untouched.log = slog.since(from2, {only: `/${st.A}/`}).map((l) => flat(l, 300)).slice(0, 8);
                    o.untouched.db = stored(st.idA);
                    await snap(page, `${nm}-tab-untouched-save`, {untouched: o.untouched});
                    fact(`api ${key}`, o);
                } catch (e) { fact(`ERROR-api ${key}`, String(e.stack || e).slice(0, 800)); }
            }
            // leave A on the default colour
            await apiAs(page, 'PUT', `contexts/${st.idA}/theme`, {...base, baseColour: '#1E6292'}).catch(() => {});
        }

        // ---- leave: the tab left with an unsaved colour (sweep) -------------------------
        if (on('leave')) {
            try {
                await retry('goto', () => settings.goto());
                const theme = await settings.open('theme');
                const before = await theme.colourBox.inputValue();
                await theme.typeColour('#123456');
                const nd = mgrDialogs.length;
                await settings.openSideTab('appearance-setup');
                await snap(page, '30-leave-setup-side-tab', {});
                await settings.openSideTab('theme');
                const back = await theme.colourBox.inputValue();
                await page.goto(cu(st.A, '/dashboard/editorial')); await idle(page);
                const leaveDialogs = mgrDialogs.slice(nd);
                await retry('goto', () => settings.goto());
                const t2 = await settings.open('theme');
                const after = await t2.colourBox.inputValue();
                await snap(page, '31-leave-reopened', {before, back, after, leaveDialogs});
                fact('leave', {before, typed: '#123456', back, leaveDialogs, after, db: stored(st.idA)});
            } catch (e) { fact('ERROR-leave', String(e.stack || e).slice(0, 800)); }
        }

        // ---- multi: Rule 6a, A10, f-a10, row 9 (two journals) -----------------------
        if (on('multi')) {
            const bm = await launch(app);
            const bpage = bm.page;
            const opened = [];
            const close = async () => { for (const b of opened) await b.close().catch(() => {}); await bm.close().catch(() => {}); };
            try {
                await retry('signIn B', () => signIn(bpage, `${st.B}m`, {contextPath: st.B})); await idle(bpage);
                const bSettings = new WebsiteSettings(bpage, st.B);
                const saveOn = async (ws, pg, code) => {
                    if (!/\/management\/settings\/website/.test(pg.url())) await retry('goto', () => ws.goto());
                    const theme = await ws.open('theme');
                    await theme.typeColour(code);
                    const w = pg.waitForResponse((r) => THEME_SAVE.test(r.url()) && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
                    const at = Date.now();
                    await theme.saveButton.click();
                    const r = await w;
                    return {code, status: r && r.status(), at, answeredMs: Date.now() - at};
                };
                const browser = async (label) => { const b = await launch(app); opened.push(b); const seen = await watchSheet(b.page, label); return {b, page: b.page, seen}; };
                const readOn = async (v, nm, extra = {}) => { const h = await headerRead(v.page); await snap(v.page, nm, {header: h, ...extra}); return h.headerBg; };
                const o = {AGE};

                // leg 1: opened right after the previous save (Rule 6a line 305)
                o.s1 = await saveOn(settings, page, '#8B0000');
                const v1 = await browser('v1');
                let t0 = Date.now();
                await v1.page.goto(cu(st.A)); await idle(v1.page);
                o.v1Open = {ms: Date.now() - t0, bg: await readOn(v1, '40-v1-open')};
                o.s2 = await saveOn(settings, page, '#000080');
                await v1.page.reload(); await idle(v1.page);
                o.v1Reload = {ms: Date.now() - t0, bg: await readOn(v1, '41-v1-reload')};
                await new PublicLook(v1.page, st.A).openFromMenu('About', aboutLabel(app)).catch(() => {});
                await idle(v1.page);
                o.v1About = {ms: Date.now() - t0, bg: await readOn(v1, '42-v1-about')};
                o.v1Sheets = v1.seen;

                // both journals saved, their sheets compiled, then left to age
                o.sB1 = await saveOn(bSettings, bpage, '#4B0082');
                o.compileA = (await freshRead(st.A, '', null)).sheet;
                o.compileB = (await freshRead(st.B, '', null)).sheet;
                o.compileSite = (await freshRead('index', '', null)).sheet;
                o.filesAfterCompile = sheets([st.idA, st.idB, '']);
                const tc = Date.now();
                o.poll = [];
                // B's tab is made ready while the sheets age
                await retry('goto B', () => bSettings.goto());
                const bTheme = await bSettings.open('theme');
                while (Date.now() - tc < AGE * 1000) {
                    await sleep(15_000);
                    o.poll.push({s: Math.round((Date.now() - tc) / 1000), files: sheets([st.idA, st.idB]), css: allCss()});
                }
                const v2 = await browser('v2'), v3 = await browser('v3'), v4 = await browser('v4');
                // the manager's own browser opens A's home page in a second tab
                const mtab = await mgr.context.newPage();
                const mseen = await watchSheet(mtab, 'mgr');
                if (!/\/management\/settings\/website/.test(page.url())) await retry('goto', () => settings.goto());
                await settings.open('theme');
                await bTheme.typeColour('#8B4513');

                t0 = Date.now();
                await Promise.all([
                    v2.page.goto(cu(st.A)).then(() => idle(v2.page)),
                    v3.page.goto(cu(st.B)).then(() => idle(v3.page)),
                    mtab.goto(cu(st.A)).then(() => idle(mtab)),
                ]);
                o.opened = {ms: Date.now() - t0, v2: await readOn(v2, '50-v2-open-A'), v3: await readOn(v3, '50-v3-open-B'), mgr: (await headerRead(mtab)).headerBg};
                o.filesBeforeSaveA = sheets([st.idA, st.idB, '']);
                o.sA3 = await saveOn(settings, page, '#006400');
                o.filesAfterSaveA = sheets([st.idA, st.idB, '']);
                o.sA3.msAfterOpen = o.sA3.at - t0;
                await v2.page.reload(); await idle(v2.page);
                o.v2Reload1 = {ms: Date.now() - t0, bg: await readOn(v2, '51-v2-reload-at-once')};
                await mtab.goto(cu(st.A, '/about')); await idle(mtab);
                o.mgrAbout = {ms: Date.now() - t0, bg: (await headerRead(mtab)).headerBg};
                await snap(mtab, '51-mgr-about-at-once', {bg: o.mgrAbout});
                // a browser that opens B now, after A's save; then B is saved at once
                await v4.page.goto(cu(st.B)); await idle(v4.page);
                o.v4Open = {ms: Date.now() - t0, bg: await readOn(v4, '52-v4-open-B-after-A-save')};
                o.sB2 = await saveOn(bSettings, bpage, '#8B4513');
                o.sB2.msAfterOpen = o.sB2.at - t0;
                await v4.page.reload(); await idle(v4.page);
                o.v4Reload1 = {ms: Date.now() - t0, bg: await readOn(v4, '53-v4-reload-at-once')};
                await v3.page.reload(); await idle(v3.page);
                o.v3Reload1 = {ms: Date.now() - t0, bg: await readOn(v3, '53-v3-reload-at-once')};
                await new PublicLook(v2.page, st.A).openFromMenu('About', aboutLabel(app)).catch(() => {});
                await idle(v2.page);
                o.v2About = {ms: Date.now() - t0, bg: await readOn(v2, '54-v2-about')};
                o.freshA = (await freshRead(st.A, '', '55-fresh-A')).headerBg;
                o.freshB = (await freshRead(st.B, '', '55-fresh-B')).headerBg;
                const wait = 32_000 - (Date.now() - t0);
                if (wait > 0) await sleep(wait);
                await v2.page.reload(); await idle(v2.page);
                o.v2Reload2 = {ms: Date.now() - t0, bg: await readOn(v2, '56-v2-reload-later')};
                await v3.page.reload(); await idle(v3.page);
                o.v3Reload2 = {ms: Date.now() - t0, bg: await readOn(v3, '56-v3-reload-later')};
                await mtab.goto(cu(st.A)); await idle(mtab);
                o.mgrLater = {ms: Date.now() - t0, bg: (await headerRead(mtab)).headerBg};
                o.sheets = {v2: v2.seen, v3: v3.seen, v4: v4.seen, mgr: mseen};
                await mtab.close();
                fact('multi', o);
            } catch (e) { fact('ERROR-multi', String(e.stack || e).slice(0, 800)); }
            finally { await close(); }
        }
        // ---- eidos: the chart's month labels under another theme (row 3, note z) --------
        if (on('eidos') && isOjs) {
            const {PluginsTab} = require('../../../pages/CustomContentPages.js');
            const em = await launch(app);
            try {
                if (!st.E) {
                    const tE = `${st.t}e`;
                    const E = await retry('seed E', () => app.api.createContext({tag: tE, context: {name: `U10 I1 E ${st.t}`, acronym: 'I1E'}, theme: 'eidos', plugins: {eidostheme: {enabled: true}}, issues: [{volume: 1, number: 1, year: 2026, published: true}], users: [{username: `${tE}m`, roles: ['manager'], givenName: 'Eve', familyName: 'Manager'}, {username: `${tE}au`, roles: ['author'], givenName: 'Ari', familyName: 'Author'}]}));
                    const sE = await retry('seed E item', () => app.api.createSubmission({tag: `${tE}s`, context: tE, submitter: `${tE}au`, title: `I1 Eidos item ${st.t}`, published: true, issue: {volume: 1, number: 1, year: 2026}}));
                    Object.assign(st, {E: tE, idE: E.contextId, itemE: sE.submissionId}); saveState();
                    note(`I1 [ojs] ${process.env.PROBE_RUN || ''}: E=${tE} (id ${st.idE}, Eidos, item ${st.itemE})`);
                }
                const read = async (nm) => {
                    const f = await launch(app);
                    try {
                        const resp = await f.page.goto(cu(st.E, `/article/view/${st.itemE}`));
                        const html = resp ? await resp.text() : '';
                        await idle(f.page);
                        const m = html.match(/"monthLabels":(\[[^\]]*\])/);
                        const o = {status: resp && resp.status(), monthLabels: m ? JSON.parse(m[1]) : null, chartTag: /<pkp-usage-chart/.test(html), chartType: (html.match(/"chartType":("[^"]*"|false|null)/) || [])[1] || null, noStats: (html.match(/"noStatsMessage":("[^"]*")/) || [])[1] || null, sheetHasEidos: /eidos/i.test(html)};
                        await snap(f.page, `${nm}-article`, {chart: o});
                        const tab = f.page.getByRole('tab', {name: /Metrics/});
                        o.metricsTab = await tab.count();
                        if (o.metricsTab) {
                            await tab.first().click().catch(() => {});
                            await idle(f.page); await sleep(800);
                            o.canvas = await f.page.locator('.article-tab-metrics canvas').count();
                            o.metricsText = flat(await f.page.locator('.article-tab-metrics').first().innerText().catch(() => null), 300);
                            await snap(f.page, `${nm}-metrics-tab`, {chart: o});
                        }
                        return o;
                    } finally { await f.close(); }
                };
                const o = {};
                o.withDefault = await read('60-eidos-default-ticked');
                await retry('signIn E', () => signIn(em.page, `${st.E}m`));
                await idle(em.page);
                const plugins = new PluginsTab(em.page, st.E);
                await retry('plugins', () => plugins.goto());
                await snap(em.page, '61-eidos-plugins', {});
                o.defaultTicked = await plugins.enabledBox('defaultthemeplugin').isChecked().catch((e) => `ERR ${e.message}`);
                o.eidosTicked = await plugins.enabledBox('eidostheme').isChecked().catch((e) => `ERR ${e.message}`);
                const from = slog.mark();
                o.disable = await plugins.disable('defaultthemeplugin').catch((e) => `ERR ${String(e.message).slice(0, 200)}`);
                o.disableLog = slog.since(from, {only: `/${st.E}/`}).map((l) => flat(l, 300)).slice(0, 6);
                await snap(em.page, '62-eidos-default-unticked', {disable: o.disable});
                await retry('plugins', () => plugins.goto());
                o.defaultTickedAfter = await plugins.enabledBox('defaultthemeplugin').isChecked().catch((e) => `ERR ${e.message}`);
                const from2 = slog.mark();
                o.withoutDefault = await read('63-eidos-default-unticked');
                o.withoutDefaultLog = slog.since(from2, {only: `/${st.E}/`}).map((l) => flat(l, 300)).slice(0, 6);
                fact('eidos', o);
            } catch (e) { fact('ERROR-eidos', String(e.stack || e).slice(0, 800)); }
            finally { await em.close(); }
        }
        fact('dialogs-manager', mgrDialogs);
    } finally {
        await mgr.close();
    }
});
