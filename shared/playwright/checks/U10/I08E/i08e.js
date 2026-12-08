// U10 claim check, chunk I08E: the incidental on ThemePlugin::isColourDark()
// (a three-digit colour read two digits per channel), driven through
// Settings › Website › Appearance › "Theme" "Colour" and the theme options
// API the tab itself calls; plus the spec lines the chunk owns.
// Spec: docs/specs/U10-appearance-and-theming.md — Rule 6 "Colour"
// (288–294), scenario 2's bullets from "Typography" to "Control" (900–939),
// footnotes l and td11 (and Rules 6a, 27, 34 as those bullets cite them).
//
// Seeds its own scratch contexts per app and run, signs in as their manager
// and as `admin`, and records every screen with screen():
//   A  a published item (OJS: in a published issue): typography, colour
//      (box: #FFFF00, #000080, red, #12345, #fff, #ff0; API: #fff, #ff0,
//      #FFFFFF), favicon, the Dashboard control
//   Z  no item, no issue: the Site Administrator's Settings Wizard
//
//   bin/app-lock.sh shared ojs -- env PROBE_FEATURE=U10 PROBE_AGENT=ccI08E PROBE_RUN=r1 node bin/probe.js ojs shared/playwright/checks/U10/I08E/i08e.js
//   (one per app: ojs, omp, ops; the lock keeps a fix trial off the checkout mid-run)
//   PROBE_RUN=r2 for the second run (each run seeds its own contexts; two runs may go at once).
//   No other script or env part is needed; the state file is outFile('i08e-state.json').
//   PHASES=seed,typo,colour,api,favicon,wizard,control,late (default: all; late waits 3 min);
//   a later phase alone reuses outFile('i08e-state.json') of its run.
const fs = require('fs');
const zlib = require('zlib');
const {forEachApp, launch, signIn, screen, shot, record, loc, note, idle, tag, apiAs, sql, outFile} =
    require('../../../probe');

const ALL = ['seed', 'typo', 'colour', 'api', 'favicon', 'wizard', 'control', 'late'];
const PHASES = process.env.PHASES ? process.env.PHASES.split(',') : ALL;
const on = (p) => PHASES.includes(p);
const T = 20_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (t, n = 400) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
// under load a request can time out: try it again, up to twice
const retry = async (what, fn, n = 2) => { for (let i = 0; ; i++) { try { return await fn(); } catch (e) { if (i >= n) throw e; console.log('[i08e] retry', what, String(e.message || e).slice(0, 80)); await sleep(5000); } } };
const log = (...a) => console.log('[i08e]', new Date().toISOString().slice(11, 19), ...a);

// ---- files -----------------------------------------------------------------
const crcTable = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
};
const png = (w, h, [r, g, b]) => {
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
    const raw = Buffer.alloc((w * 3 + 1) * h);
    for (let y = 0; y < h; y++) {
        raw[y * (w * 3 + 1)] = 0;
        for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; }
    }
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
};
const ICON = {name: 'icon.png', mimeType: 'image/png', buffer: png(32, 32, [0, 120, 0])};
const PHOTO = {name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64')};
const LORA = /^Lora\/Open Sans:/;

// ---- colour arithmetic (for the report; the app's own formula) --------------
const rgb = (s) => (String(s || '').match(/\d+(\.\d+)?/g) || []).map(Number);
const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const contrast = (a, b) => { const A = rgb(a), B = rgb(b); if (A.length < 3 || B.length < 3) return null; const [x, y] = [lum(A), lum(B)].sort((p, q) => q - p); return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100; };
const appBrightness = (hex) => { const c = String(hex).replace('#', ''); const h = (s) => (s === '' ? 0 : parseInt(s, 16) || 0); const r = h(c.substr(0, 2)), g = h(c.substr(2, 2)), b = h(c.substr(4, 2)); return Math.round(Math.sqrt(r * r * 0.241 + g * g * 0.691 + b * b * 0.068) * 10) / 10; };

// ---- reading helpers -----------------------------------------------------------
async function snap(page, name, extra = {}) {
    const s = await screen(page).catch((e) => ({url: page.url(), screenError: String(e.message || e).slice(0, 300)}));
    record(name, {...s, ...extra});
    await shot(page, name).catch(() => {});
    return s;
}

/** The public header as a visitor sees it, read after the theme's stylesheet applied. */
async function headerRead(page) {
    await page.locator('header.pkp_structure_head').first().waitFor({timeout: T}).catch(() => {});
    await page.waitForFunction(() => [...document.styleSheets].some((s) => /name=stylesheet|stylesheet/.test(s.href || '')), null, {timeout: T}).catch(() => {});
    await page.evaluate(() => document.fonts && document.fonts.ready).catch(() => {});
    const r = await page.evaluate(() => {
        const cs = (el) => (el ? getComputedStyle(el) : null);
        const txt = (el) => (el ? el.innerText.replace(/\s+/g, ' ').trim() : null);
        const head = document.querySelector('header.pkp_structure_head');
        const name = document.querySelector('.pkp_site_name a');
        const menu = document.querySelector('#navigationPrimary > li > a');
        const user = document.querySelector('#navigationUser > li > a, .pkp_navigation_user > li > a');
        const heading = [...document.querySelectorAll('.pkp_structure_main h1, .pkp_structure_main h2, .pkp_structure_main h3')].find((h) => h.offsetParent !== null);
        const text = [...document.querySelectorAll('.pkp_structure_main p')].find((p) => p.offsetParent !== null) || document.body;
        return {
            url: location.pathname,
            headerBg: head ? cs(head).backgroundColor : null,
            headerBgImage: head ? cs(head).backgroundImage.slice(0, 120) : null,
            name: name ? {text: txt(name), colour: cs(name).color, font: cs(name).fontFamily} : null,
            menu: menu ? {text: txt(menu), colour: cs(menu).color} : null,
            user: user ? {text: txt(user), colour: cs(user).color} : null,
            heading: heading ? {text: txt(heading).slice(0, 80), font: cs(heading).fontFamily} : null,
            textFont: cs(text).fontFamily,
            favicons: [...document.querySelectorAll('link[rel~="icon"]')].map((l) => l.getAttribute('href')),
            sheets: [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => (l.getAttribute('href') || '').replace(/^https?:\/\/[^/]+/, '')),
        };
    }).catch((e) => ({error: String(e.message || e).slice(0, 200)}));
    if (r.headerBg && r.name) r.nameContrast = contrast(r.headerBg, r.name.colour);
    if (r.headerBg && r.menu) r.menuContrast = contrast(r.headerBg, r.menu.colour);
    return r;
}

/** Watch the theme stylesheet's responses on a page (its address, status, headers, request headers, the header rules). */
function watchSheet(page) {
    const seen = [];
    page.on('response', async (resp) => {
        if (!/name=stylesheet/.test(resp.url())) return;
        const h = resp.headers();
        const rq = resp.request().headers();
        const e = {url: resp.url().replace(/^https?:\/\/[^/]+/, ''), status: resp.status(), fromCache: null,
            headers: {'last-modified': h['last-modified'] || null, 'content-length': h['content-length'] || null, 'cache-control': h['cache-control'] || null, etag: h.etag || null, expires: h.expires || null},
            ifModifiedSince: rq['if-modified-since'] || null, headerNames: Object.keys(h).sort(), headRules: null};
        seen.push(e);
        try {
            const body = await resp.text();
            e.size = body.length;
            e.headRules = (body.match(/[^}]*\.pkp_structure_head[^{]*\{[^}]*\}/g) || []).slice(0, 4).map((x) => flat(x, 300));
            e.siteNameRules = (body.match(/[^}]*\.pkp_site_name[^{]*a[^{]*\{[^}]*color[^}]*\}/g) || []).slice(0, 3).map((x) => flat(x, 300));
        } catch { /* a cached or aborted body */ }
    });
    page.on('requestfinished', (req) => {
        if (!/name=stylesheet/.test(req.url())) return;
        req.sizes().then((s) => { const last = seen.filter((x) => x.url === req.url().replace(/^https?:\/\/[^/]+/, '')).pop(); if (last) last.sizes = s; }).catch(() => {});
    });
    return seen;
}

const aboutLabel = (app) => (app.name === 'ojs' ? 'About the Journal' : app.name === 'omp' ? 'About the Press' : 'About the Server');

forEachApp(async (app) => {
    const isOjs = app.name === 'ojs', isOmp = app.name === 'omp';
    const {WebsiteSettings, SettingsWizard, PublicLook, EditorialLook} = require('../../../pages/AppearancePages.js');
    const stateFile = outFile('i08e-state.json');
    let st = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : null;
    const saveState = () => fs.writeFileSync(stateFile, JSON.stringify(st, null, 2));
    const fact = (k, v) => { record('facts', {[k]: v}, {merge: true}); log(app.name, k, JSON.stringify(v).slice(0, 1200)); };
    const cu = (ctx, p = '') => app.url(`/index.php/${ctx}${p}`);
    const itemPath = (id) => (isOjs ? `/article/view/${id}` : isOmp ? `/catalog/book/${id}` : `/preprint/view/${id}`);
    const listPath = () => (isOjs ? `/issue/view/${st.issueA}` : isOmp ? '/catalog' : '/preprints');
    const stored = (ctxId) => sql(app, `select coalesce(setting_value,'<NULL>') from plugin_settings where plugin_name='defaultthemeplugin' and context_id=${ctxId} and setting_name='baseColour'`);
    const cacheFiles = (ctxId) => { try { return fs.readdirSync(`${app.root}/cache`).filter((f) => f.startsWith(`${ctxId}-stylesheet-`)); } catch { return null; } };

    // ---- seed ---------------------------------------------------------------
    if (on('seed') || !st) {
        const t = tag('u10i08e');
        const tA = `${t}a`, tZ = `${t}z`;
        const specA = {tag: tA, context: {name: `U10 I08E A ${t}`, acronym: 'I8A'}, users: [{username: `${tA}m`, roles: ['manager'], givenName: 'Ida', familyName: 'Manager'}, {username: `${tA}au`, roles: ['author'], givenName: 'Abe', familyName: 'Author'}]};
        if (isOjs) specA.issues = [{volume: 1, number: 1, year: 2026, published: true}];
        const A = await retry('seed A', () => app.api.createContext(specA));
        const subA = {tag: `${tA}s`, context: tA, submitter: `${tA}au`, title: `I08E item ${t}`, published: true};
        if (isOjs) subA.issue = {volume: 1, number: 1, year: 2026};
        const sA = await retry('seed item', () => app.api.createSubmission(subA));
        const Z = await retry('seed Z', () => app.api.createContext({tag: tZ, context: {name: `U10 I08E Z ${t}`, acronym: 'I8Z'}, users: [{username: `${tZ}m`, roles: ['manager'], givenName: 'Zoe', familyName: 'Manager'}]}));
        st = {t, A: tA, Z: tZ, idA: A.contextId, idZ: Z.contextId, nameA: `U10 I08E A ${t}`, nameZ: `U10 I08E Z ${t}`, itemA: sA.submissionId, issueA: isOjs && A.issues ? A.issues[0].id : null};
        saveState();
        note(`I08E [${app.name}] ${process.env.PROBE_RUN || ''}: A=${tA} (id ${st.idA}, item ${st.itemA}${isOjs ? `, issue ${st.issueA}` : ''}), Z=${tZ} (id ${st.idZ}, no item, no issue)`);
    }

    // the manager's browser, the visitor's (opened once, reloaded), the dashboard tab
    const mgr = await launch(app);
    const page = mgr.page;
    const mgrDialogs = [];
    page.on('dialog', (d) => { mgrDialogs.push({type: d.type(), message: d.message(), at: page.url()}); d.accept().catch(() => {}); });
    const vis = await launch(app);
    const vpage = vis.page;
    const vSheets = watchSheet(vpage);
    await retry('signIn', () => signIn(page, `${st.A}m`, {contextPath: st.A}));
    await idle(page);
    const settings = new WebsiteSettings(page, st.A);
    const home = new PublicLook(vpage, st.A);
    const dash = await mgr.context.newPage().catch(() => null) || page;
    const dashRead = async () => {
        await dash.goto(cu(st.A, '/dashboard/editorial')); await idle(dash);
        return new EditorialLook(dash).read().catch((e) => ({error: String(e.message).slice(0, 200)}));
    };

    /** A fresh signed-out browser's read of a public page (never opened the journal before). */
    const freshRead = async (p, name) => {
        const f = await launch(app);
        const sheets = watchSheet(f.page);
        try {
            await f.page.goto(cu(st.A, p)); await idle(f.page);
            const h = await headerRead(f.page);
            if (name) await snap(f.page, name, {header: h});
            await sleep(300);
            return {...h, sheet: sheets.slice(-1)[0] || null};
        } finally { await f.close(); }
    };
    /** The visitor's browser: reload of the home page, then About from the header's About menu. */
    const visitorRead = async (name) => {
        const n = vSheets.length;
        await vpage.goto(cu(st.A)); await idle(vpage);
        const homeH = await headerRead(vpage);
        await snap(vpage, `${name}-v-home`, {header: homeH});
        let aboutH = null;
        try {
            await home.openFromMenu('About', aboutLabel(app));
            await idle(vpage);
            aboutH = await headerRead(vpage);
            await snap(vpage, `${name}-v-about`, {header: aboutH});
        } catch (e) { aboutH = {error: String(e.message || e).slice(0, 300)}; }
        await sleep(300);
        return {home: homeH, about: aboutH, sheets: vSheets.slice(n)};
    };

    // a reload of Settings › Website that, under load, can miss its "load" event: then a fresh open
    const reloadSettings = async (ws = settings) => {
        try { await ws.reload(); } catch (e) { log(app.name, 'reload retried', String(e.message).slice(0, 80)); await retry('goto', () => ws.goto()); }
    };

    /** Type a code in the colour box (the picker's first box), then press "Save"; read the box after, on the page and after a reload. */
    const colourSave = async (code, name) => {
        const o = {code};
        if (!/\/management\/settings\/website/.test(page.url())) await retry('goto', () => settings.goto());
        const theme = await settings.open('theme');
        o.before = await theme.colourBox.inputValue();
        await theme.typeColour(code);
        await sleep(300);
        o.typed = await theme.colourBox.inputValue();
        o.pickerInputs = await theme.colourField.locator('input').evaluateAll((els) => els.map((e) => ({value: e.value, label: (e.closest('.vc-editable-input') || {}).innerText || null})));
        const sent = [];
        const onReq = (r) => { if (/\/api\/v1\/contexts\/\d+\/theme/.test(r.url()) && r.method() !== 'GET') { let b = null; try { b = r.postDataJSON(); } catch { b = r.postData(); } sent.push({method: r.method(), override: r.headers()['x-http-method-override'] || null, url: r.url().replace(/^https?:\/\/[^/]+/, ''), body: b}); } };
        page.on('request', onReq);
        const w = page.waitForResponse((r) => /\/api\/v1\/contexts\/\d+\/theme/.test(r.url()) && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
        await theme.saveButton.click();
        const r = await w;
        page.off('request', onReq);
        o.response = r ? {status: r.status()} : null;
        try { const b = r ? await r.json() : null; o.responseBaseColour = b && typeof b === 'object' ? (b.baseColour ?? (b.themeOptions && b.themeOptions.baseColour) ?? '(absent)') : null; } catch { o.responseBaseColour = null; }
        o.saved = await theme.savedStatus.first().waitFor({timeout: 8000}).then(() => true).catch(() => false);
        await idle(page);
        o.sentBaseColour = sent.map((s) => (s.body && typeof s.body === 'object' ? s.body.baseColour : s.body));
        o.sent = sent.map((s) => ({method: s.method, override: s.override, url: s.url}));
        o.lastBody = sent.length && typeof sent[0].body === 'object' ? sent[0].body : null;
        o.afterSave = await theme.colourBox.inputValue();
        o.fieldErrors = (await theme.colourField.locator('.pkpFieldError').allInnerTexts().catch(() => [])).map((x) => flat(x, 200));
        await snap(page, `${name}-tab-saved`, {colour: o});
        await reloadSettings();
        const t2 = await settings.open('theme');
        o.afterReload = await t2.colourBox.inputValue();
        await snap(page, `${name}-tab-reloaded`, {afterReload: o.afterReload});
        o.db = stored(st.idA);
        o.cache = cacheFiles(st.idA);
        return o;
    };

    try {
        // ---- the Dashboard before any save (Control, 938–939) ------------------
        if (on('control') || on('typo')) {
            const d = await dashRead();
            await snap(dash, '00-dashboard-before', {look: d});
            if (!st.dashBefore) { st.dashBefore = d; saveState(); }
        }
        // the visitor opens the home page once before any save
        if (on('typo') || on('colour')) {
            await vpage.goto(cu(st.A)); await idle(vpage);
            await snap(vpage, '00-visitor-home-first', {header: await headerRead(vpage)});
        }

        // ---- Typography (896–901, Rule 5, td11) ---------------------------------------
        if (on('typo')) {
            try {
                await retry('goto', () => settings.goto());
                const theme = await settings.open('theme');
                await snap(page, '01-theme-tab', {colour: await theme.colourBox.inputValue(), labels: await theme.fieldLabels()});
                await loc(page, 'Theme: the colour box (picker\'s first input)', theme.colourBox);
                await loc(page, 'Theme: Lora/Open Sans radio', theme.form.getByRole('radio', {name: LORA}));
                await theme.form.getByRole('radio', {name: LORA}).check();
                const w = page.waitForResponse((r) => /\/api\/v1\/contexts\/\d+\/theme/.test(r.url()) && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
                await theme.saveButton.click();
                const r = await w;
                const saved = await theme.savedStatus.first().waitFor({timeout: 8000}).then(() => true).catch(() => false);
                await snap(page, '02-typo-saved', {status: r && r.status(), saved});
                const v = await visitorRead('03-typo');
                const fr = await freshRead('', null);
                fact('typo', {status: r && r.status(), saved, visitor: v, fresh: fr});
            } catch (e) { fact('ERROR-typo', String(e.stack || e).slice(0, 800)); }
        }

        // ---- Colour through the box (288–294, 902–911, footnote l) ------------------
        if (on('colour')) {
            const codes = ['#FFFF00', '#000080', 'red', '#12345', '#fff', '#ff0'];
            const queue = codes.map((c) => [c, 0]);   // a step that timed out under load is tried once more
            while (queue.length) {
                const [code, att] = queue.shift();
                const nm = `10-colour-${code.replace(/\W/g, '') || 'x'}`;
                try {
                    const o = await colourSave(code, nm);
                    o.visitor = await visitorRead(nm);
                    o.fresh = await freshRead('', `${nm}-fresh-home`);
                    if (code === '#FFFF00' || code === '#000080') {
                        o.freshAbout = await freshRead('/about', `${nm}-fresh-about`);
                        o.freshItem = await freshRead(itemPath(st.itemA), `${nm}-fresh-item`);
                        o.freshList = await freshRead(listPath(), `${nm}-fresh-list`);
                    }
                    o.cacheAfterVisit = cacheFiles(st.idA);
                    if (o.lastBody) { st.formBody = o.lastBody; saveState(); }
                    fact(`colour ${code}`, o);
                } catch (e) { fact(`ERROR-colour ${code}${att ? ' retry' : ''}`, String(e.stack || e).slice(0, 800)); if (!att) queue.unshift([code, 1]); }
            }
        }

        // ---- Colour through the theme options API the tab calls (I08E) ------------------
        if (on('api')) {
            const queue = ['#fff', '#ff0', '#FFFFFF'].map((c) => [c, 0]);
            while (queue.length) {
                const [code, att] = queue.shift();
                const nm = `20-api-${code.replace(/\W/g, '')}`;
                try {
                    const o = {code, brightness: appBrightness(code)};
                    await retry('goto', () => settings.goto());
                    await idle(page);
                    const body = {...(st.formBody || {themePluginPath: 'default'}), baseColour: code};
                    delete body.csrfToken;
                    const resp = await apiAs(page, 'PUT', `contexts/${st.idA}/theme`, body);
                    o.status = resp.status();
                    try { const j = await resp.json(); o.respBaseColour = j && (j.baseColour ?? '(absent)'); } catch { o.respBaseColour = null; }
                    o.db = stored(st.idA);
                    o.fresh = await freshRead('', `${nm}-fresh-home`);
                    o.freshAbout = await freshRead('/about', `${nm}-fresh-about`);
                    // what the tab shows for the stored code, and what an untouched "Save" sends back
                    await reloadSettings();
                    const theme = await settings.open('theme');
                    o.tabShows = await theme.colourBox.inputValue();
                    o.pickerInputs = await theme.colourField.locator('input').evaluateAll((els) => els.map((e) => e.value));
                    o.swatch = await theme.colourField.locator('.vc-chrome-active-color').first().evaluate((e) => getComputedStyle(e).backgroundColor).catch(() => null);
                    await snap(page, `${nm}-tab`, {tabShows: o.tabShows});
                    const sent = [];
                    const onReq = (r) => { if (/\/api\/v1\/contexts\/\d+\/theme/.test(r.url()) && r.method() !== 'GET') { try { sent.push(r.postDataJSON().baseColour); } catch { sent.push(null); } } };
                    page.on('request', onReq);
                    const w = page.waitForResponse((r) => /\/api\/v1\/contexts\/\d+\/theme/.test(r.url()) && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
                    await theme.saveButton.click();
                    const r2 = await w;
                    page.off('request', onReq);
                    o.untouchedSave = {status: r2 && r2.status(), sentBaseColour: sent, saved: await theme.savedStatus.first().waitFor({timeout: 8000}).then(() => true).catch(() => false)};
                    o.dbAfterUntouched = stored(st.idA);
                    await snap(page, `${nm}-tab-untouched-save`, {untouched: o.untouchedSave});
                    o.freshAfterUntouched = await freshRead('', `${nm}-fresh-home-after-untouched`);
                    fact(`api ${code}`, o);
                    // put the three-digit code back for the next read, unless it was the control
                    if (code !== '#FFFFFF' && o.dbAfterUntouched !== code) {
                        await apiAs(page, 'PUT', `contexts/${st.idA}/theme`, body);
                    }
                } catch (e) { fact(`ERROR-api ${code}${att ? ' retry' : ''}`, String(e.stack || e).slice(0, 800)); if (!att) queue.unshift([code, 1]); }
            }
        }

        // ---- Favicon (912–919, Rule 27) ---------------------------------------
        if (on('favicon')) {
            try {
                const o = {};
                const uploads = [];
                const onReq = (r) => { if (/temporaryFiles/.test(r.url())) uploads.push(r.method()); };
                page.on('request', onReq);
                await retry('goto', () => settings.goto());
                let adv = await settings.open('advanced');
                let fav = adv.favicon('en');
                await snap(page, '30-advanced', {});
                await loc(page, 'Advanced: Favicon drop area', fav.dropzone);
                await loc(page, 'Advanced: Favicon "Upload File"', fav.uploadButton);
                await fav.drop(PHOTO);
                o.refusal = await fav.refusal.first().waitFor({timeout: 8000}).then(() => true).catch(() => false);
                o.refusalText = (await fav.field.locator('.dz-error-message, .pkpFieldError').allInnerTexts().catch(() => [])).map((x) => flat(x, 200));
                await sleep(800);
                o.uploadsAfterDrop = uploads.length;
                await snap(page, '31-favicon-jpg-dropped', {o});
                await reloadSettings();
                adv = await settings.open('advanced');
                fav = adv.favicon('en');
                o.afterReload = {uploadVisible: await fav.uploadButton.isVisible().catch(() => null), previews: await fav.preview.count()};
                await snap(page, '32-favicon-after-reload', {afterReload: o.afterReload});
                o.choose = await fav.choose(ICON).catch((e) => `ERR ${String(e.message).slice(0, 200)}`);
                o.uploadsAfterChoose = uploads.length;
                const w = page.waitForResponse((r) => /\/api\/v1\/contexts\/\d+/.test(r.url()) && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
                await adv.saveButton.click();
                const r = await w;
                o.save = {status: r && r.status(), saved: await adv.savedStatus.first().waitFor({timeout: 8000}).then(() => true).catch(() => false)};
                page.off('request', onReq);
                await snap(page, '33-favicon-saved', {o});
                const v = await visitorRead('34-favicon');
                o.visitorIcons = v.home.favicons;
                const iconHref = (v.home.favicons || [])[0];
                if (iconHref) {
                    const resp = await vpage.request.get(/^https?:/.test(iconHref) ? iconHref : app.url(iconHref));
                    const b = await resp.body();
                    o.iconFile = {status: resp.status(), type: resp.headers()['content-type'], sameBytes: Buffer.compare(b, ICON.buffer) === 0};
                }
                const d = await dashRead();
                o.dashboardIcons = d.favicons;
                await snap(dash, '35-dashboard-favicon', {look: d});
                fact('favicon', o);
            } catch (e) { fact('ERROR-favicon', String(e.stack || e).slice(0, 800)); }
        }

        // ---- The Site Administrator's wizard (920–937, Rule 34, OJS4) -----------------
        if (on('wizard')) {
            const adm = await launch(app);
            const ap = adm.page;
            const admDialogs = [];
            ap.on('dialog', (d) => { admDialogs.push({type: d.type(), message: d.message()}); d.accept().catch(() => {}); });
            const zMgr = await launch(app);
            try {
                const o = {};
                // Z's own Theme tab before (its manager)
                await retry('signIn', () => signIn(zMgr.page, `${st.Z}m`, {contextPath: st.Z})); await idle(zMgr.page);
                const zSettings = new WebsiteSettings(zMgr.page, st.Z);
                await retry('goto', () => zSettings.goto());
                let zt = await zSettings.open('theme');
                o.ownBefore = {colour: await zt.colourBox.inputValue(), org: isOjs ? await zt.chosen('journalContentOrganization') : null, labels: await zt.fieldLabels()};
                await snap(zMgr.page, '40-z-own-theme-before', o.ownBefore);
                await retry('signIn', () => signIn(ap, 'admin', {contextPath: 'index'})); await idle(ap);
                const wiz = new SettingsWizard(ap);
                await retry('hosted', () => wiz.gotoHostedContexts());
                await snap(ap, '41-hosted');
                o.rowActions = await wiz.openRowActions(st.nameZ);
                await snap(ap, '42-hosted-row-open', {rowActions: o.rowActions});
                await loc(ap, 'Hosted: row arrow', wiz.contextRow(st.nameZ).locator('a.show_extras'));
                await wiz.chooseWizard(st.nameZ);
                await idle(ap);
                o.url = ap.url().replace(/^https?:\/\/[^/]+/, '');
                o.topTabs = await wiz.topTabNames();
                o.sideTabs = await wiz.sideTabNames();
                await snap(ap, '43-wizard-landing', {topTabs: o.topTabs, sideTabs: o.sideTabs});
                let a = await wiz.openAppearance();
                o.appearanceLabels = await a.fieldLabels();
                o.appearanceColour = await a.colourBox.inputValue();
                o.appearanceOrg = isOjs ? await a.chosen('journalContentOrganization') : null;
                await snap(ap, '44-wizard-appearance', {labels: o.appearanceLabels, colour: o.appearanceColour, org: o.appearanceOrg});
                // unsaved: typed, the first side tab and back, then a reload
                await a.typeColour('#1B5E20');
                o.unsavedTyped = await a.colourBox.inputValue();
                const first = o.sideTabs[0];
                await wiz.openSideTab(first);
                await snap(ap, '45-wizard-first-side', {first});
                await wiz.openSideTab('Appearance');
                o.unsavedBack = await a.colourBox.inputValue();
                const nd = admDialogs.length;
                await ap.reload(); await idle(ap);
                await ap.getByRole('tab').first().waitFor({timeout: T});
                o.reloadDialogs = admDialogs.slice(nd);
                a = await wiz.openAppearance();
                o.unsavedAfterReload = await a.colourBox.inputValue();
                await snap(ap, '46-wizard-after-reload', {unsavedAfterReload: o.unsavedAfterReload, reloadDialogs: o.reloadDialogs});
                // saved
                await a.typeColour('#1B5E20');
                const sent = [];
                const onReq = (r) => { if (/\/api\/v1\/contexts\/\d+\/theme/.test(r.url()) && r.method() !== 'GET') { try { sent.push(r.postDataJSON()); } catch { sent.push(null); } } };
                ap.on('request', onReq);
                const w = ap.waitForResponse((r) => /\/api\/v1\/contexts\/\d+\/theme/.test(r.url()) && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
                await a.saveButton.click();
                const r = await w;
                ap.off('request', onReq);
                o.save = {status: r && r.status(), saved: await a.savedStatus.first().waitFor({timeout: 8000}).then(() => true).catch(() => false), sentBaseColour: sent.map((b) => b && b.baseColour), sentOrg: sent.map((b) => b && (b.journalContentOrganization ?? b['journalContentOrganization[]']))};
                await snap(ap, '47-wizard-saved', {save: o.save});
                o.db = stored(st.idZ);
                const f = await launch(app);
                try {
                    await f.page.goto(cu(st.Z)); await idle(f.page);
                    o.visitor = await headerRead(f.page);
                    await snap(f.page, '48-z-visitor-home', {header: o.visitor});
                } finally { await f.close(); }
                await reloadSettings(zSettings);
                zt = await zSettings.open('theme');
                o.ownAfter = {colour: await zt.colourBox.inputValue(), org: isOjs ? await zt.chosen('journalContentOrganization') : null};
                await snap(zMgr.page, '49-z-own-theme-after', o.ownAfter);
                o.dialogsAll = admDialogs;
                fact('wizard', o);
            } catch (e) { fact('ERROR-wizard', String(e.stack || e).slice(0, 800)); await shot(ap, 'error-wizard').catch(() => {}); }
            finally { await adm.close(); await zMgr.close(); }
        }

        // ---- Sweep: the Theme tab left with an unsaved change ------------------------
        if (on('colour')) {
            try {
                await retry('goto', () => settings.goto());
                const theme = await settings.open('theme');
                const before = await theme.colourBox.inputValue();
                await theme.typeColour('#123456');
                const nd = mgrDialogs.length;
                await settings.openSideTab('appearance-setup');
                await settings.openSideTab('theme');
                const back = await theme.colourBox.inputValue();
                await page.goto(cu(st.A, '/dashboard/editorial')); await idle(page);
                const leaveDialogs = mgrDialogs.slice(nd);
                await retry('goto', () => settings.goto());
                const t2 = await settings.open('theme');
                const after = await t2.colourBox.inputValue();
                await snap(page, '50-leave-unsaved', {before, back, after, leaveDialogs});
                fact('leave', {before, typed: '#123456', back, leaveDialogs, after});
            } catch (e) { fact('ERROR-leave', String(e.stack || e).slice(0, 800)); }
        }

        // ---- Control: the Dashboard after every save (938–939) -----------------
        if (on('control')) {
            const d = await dashRead();
            await snap(dash, '60-dashboard-after', {look: d});
            fact('control', {before: st.dashBefore, after: d, sameBg: st.dashBefore && st.dashBefore.headerBackground === d.headerBackground, sameFont: st.dashBefore && st.dashBefore.font === d.font});
        }

        // ---- Late: a browser that opened the pages before the save (290–291, Rule 6a) ----
        // C1 saved and its sheet compiled; three minutes later browser B opens the
        // home page, C2 is saved at once, B reloads at once and again ~30 s after it opened.
        if (on('late')) {
            try {
                const quickSave = async (code) => {
                    if (!/\/management\/settings\/website/.test(page.url())) await retry('goto', () => settings.goto());
                    const theme = await settings.open('theme');
                    await theme.typeColour(code);
                    const w = page.waitForResponse((r) => /\/api\/v1\/contexts\/\d+\/theme/.test(r.url()) && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
                    await theme.saveButton.click();
                    const r = await w;
                    return {status: r && r.status(), at: Date.now()};
                };
                const o = {};
                o.c1 = await quickSave('#8B0000');
                o.c1Fresh = (await freshRead('', null)).headerBg;
                await sleep(185_000);
                const B = await launch(app);
                const bSheets = watchSheet(B.page);
                try {
                    const t0 = Date.now();
                    await B.page.goto(cu(st.A)); await idle(B.page);
                    o.bOpen = {ms: Date.now() - t0, header: (await headerRead(B.page)).headerBg};
                    o.c2 = await quickSave('#006400');
                    o.c2.msAfterOpen = o.c2.at - t0;
                    await B.page.reload(); await idle(B.page);
                    o.bReload1 = {ms: Date.now() - t0, header: (await headerRead(B.page)).headerBg};
                    await snap(B.page, '70-late-b-reload-at-once', {read: o.bReload1});
                    o.cFresh = (await freshRead('', '70-late-fresh')).headerBg;
                    const wait = 32_000 - (Date.now() - t0);
                    if (wait > 0) await sleep(wait);
                    await B.page.reload(); await idle(B.page);
                    o.bReload2 = {ms: Date.now() - t0, header: (await headerRead(B.page)).headerBg};
                    await snap(B.page, '71-late-b-reload-later', {read: o.bReload2});
                    o.bSheets = bSheets.map((s) => ({status: s.status, lm: s.headers['last-modified'], ims: s.ifModifiedSince, names: s.headerNames, rules: s.headRules}));
                } finally { await B.close(); }
                fact('late', o);
            } catch (e) { fact('ERROR-late', String(e.stack || e).slice(0, 800)); }
        }
        fact('dialogs-manager', mgrDialogs);
    } finally {
        await vis.close();
        await mgr.close();
    }
});
