// U62 claim check, chunk I07B (housekeeping 2026-12-07): three incidental rows of docs/tracking/incidentals.md.
//   PART=acron    the PHP log of an install upgraded from PKP's 3.4 dataset (the 3.4 "Acron" plugin, gone from
//                 `main`, still registered): public pages signed out, Settings › Website › Plugins and
//                 Administration as `admin`, the server log read per request. Dataset fleet, OJS and OMP.
//   PART=gallery  the Plugin Gallery with a gallery XML whose one release carries no <description>: staged in the
//                 app's own cache (gallery-cache.php), first a well-formed XML (the control), then the malformed
//                 one; Settings › Website › Plugins › "Plugin Gallery" as `admin` and the manager, and the site's
//                 gallery as `admin`; the cache entry removed in `finally`. Campaign fleet, OJS/OMP/OPS.
//   PART=default  a scratch context's manager unticks "Default Theme" and ticks it again (home page, Appearance ›
//                 Theme), then `admin` opens the scratch context's Settings Wizard "Plugin Gallery". Campaign fleet.
//   PART=theme    a scratch theme that ships its own header.tpl (including a search-form template only it has),
//                 uploaded by `admin` in a scratch context, ticked and chosen by its manager, then unticked and
//                 deleted; the home, About and article pages signed out after each step, then Administration ›
//                 "Delete Template Cache", then "Default Theme" saved. Campaign fleet, OJS/OMP/OPS.
//
// Runs (each phase twice, PROBE_RUN r1/r2 on main, s1/s2 on stable-3_5_0):
//   acron (dataset fleet 4, prepared from the 3.4 dataset, which the reset upgrades with `php tools/upgrade.php
//   upgrade`, the upgrade part of shared/playwright/checks/issues/reviewer-link-from-before-upgrade-opens-login):
//     PKP_E2E_DATASET_BRANCH=stable-3_4_0 npm run fleet-prep -- --feature issues-i07b --dataset 4 --reset --apps ojs,omp
//     bin/app-lock.sh shared ojs,omp -- env PART=acron PROBE_FEATURE=issues-i07b PROBE_NOTES_FEATURE=U62 \
//       PROBE_AGENT=ccI07B PROBE_RUN=r1 node bin/probe.js all shared/playwright/checks/U62/I07B/i07b.js
//     control: the same after `npm run fleet-prep -- --feature issues-i07b --dataset 4 --reset --apps ojs,omp`
//     (PKP's main dataset, no upgrade) with PROBE_RUN=c1; reset the fleet again afterwards.
//   gallery and theme change the checkout's cache and plugins/ folder, so each takes the app's lock exclusive:
//     bin/app-lock.sh exclusive ojs -- env PART=theme PROBE_FEATURE=U62 PROBE_AGENT=ccI07B PROBE_RUN=r1 \
//       node bin/probe.js ojs shared/playwright/checks/U62/I07B/i07b.js          (then omp, ops; PART=gallery the same)
//     PART=default changes only its scratch context: the lock `shared`, `all` apps at once.
//     stable-3_5_0: PKP_E2E_LINE=stable-3_5_0 in front, PROBE_RUN=s1; PART=theme there runs on a 3.5 dataset fleet
//     (the overlay's published seed answers 500 on 3.5): PKP_E2E_LINE=stable-3_5_0 npm run fleet-prep -- --feature
//     issues-i07b-3_5 --dataset 4 --reset --apps ojs, then PROBE_FEATURE=issues-i07b-3_5 (MGR=rvaca), reset after.
// Other files: theme.js (the theme package), gallery-cache.php (the gallery XML in the app's cache: put, forget,
// get). Outputs: .reports/<PROBE_FEATURE>/ccI07B/. No assertions: the script records, the reader judges.
const fs = require('fs');
const path = require('path');
const {execFileSync} = require('child_process');
const {forEachApp, launch, signIn, signOut, screen, shot, record, note, idle, sql, serverLog, outDir, outFile, loc, tag} = require('../../../probe');
const G = require('../K1/grid');
const TH = require('./theme');

const {T, sleep, flat, rel} = G;
const RUN = process.env.PROBE_RUN || 'r0';
const PART = process.env.PART || 'theme';
const log = (...a) => console.log('[i07b]', new Date().toISOString().slice(11, 19), ...a);
const CTX = {ojs: ['journals', 'journal_id', 'journal_settings'], omp: ['presses', 'press_id', 'press_settings'], ops: ['servers', 'server_id', 'server_settings']};
const GALLERY = /plugin-gallery-grid\//;

forEachApp(async (app) => {
    const root = path.resolve(app.root);
    const factName = `i07b-${PART}-facts`;
    const fact = (k, v) => { record(factName, {[k]: v}, {merge: true}); log(`[${app.name} ${k}]`, JSON.stringify(v).slice(0, 1500)); };
    const slog = serverLog(app);
    const {page, close} = await launch(app);
    const visitor = await launch(app);
    const dialogs = [];
    page.on('dialog', async (d) => { dialogs.push(`${d.type()}: ${flat(d.message(), 200)}`); await d.accept().catch(() => {}); });
    // Every response of the gallery grid, with its status and the start of its body.
    const gal = [];
    page.on('response', (r) => { if (GALLERY.test(r.url())) gal.push(r.text().then((t) => ({status: r.status(), url: rel(r.url()).replace(/\?.*$/, ''), body: flat(t, 300)})).catch(() => ({status: r.status(), url: rel(r.url())}))); });
    const go = async (p, u) => { let st = null; try { const r = await p.goto(app.url(u)); st = r && r.status(); } catch (e) { st = flat(e.message, 100); } await idle(p).catch(() => {}); return st; };
    const snap = async (p, name, extra = {}) => { const s = await screen(p).catch((e) => ({url: p.url(), screenError: flat(e.message, 300)})); record(name, {...s, ...extra}); await shot(p, name).catch(() => {}); return s; };
    const as = async (user, ctx = app.contextPath) => { await signIn(page, user, {contextPath: ctx}); await idle(page).catch(() => {}); };
    const out = async () => { await signOut(page).catch(() => {}); };
    /** A public page in `p`: status, the server log lines its request wrote (raw, with their time), the text. */
    const pub = async (p, name, u, marker, find = []) => {
        const from = slog.mark();
        const o = {path: u, status: await go(p, u)};
        await sleep(300);
        Object.assign(o, await p.evaluate((m) => ({
            title: document.title,
            marker: m ? !!document.getElementById(m) : null,
            sheets: [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => (l.getAttribute('href') || '').replace(/^https?:\/\/[^/]+/, '').replace(/\?.*$/, '')).filter((h) => !/fonts|googleapis/.test(h)),
            text: document.body ? document.body.innerText.replace(/\s+/g, ' ').trim().slice(0, 600) : null,
            htmlLength: document.documentElement.outerHTML.length,
        }), marker || null).catch((e) => ({error: flat(e.message, 200)})));
        const body = await p.locator('body').innerText().catch(() => '');
        o.found = Object.fromEntries(find.filter(Boolean).map((f) => [f, body.includes(f)]));
        o.url = rel(p.url());
        o.log = slog.since(from).map((l) => flat(l, 500)).slice(0, 12);
        await snap(p, name, o);
        return o;
    };

    try {
        if (PART === 'acron') await partAcron();
        else if (PART === 'gallery') await partGallery();
        else if (PART === 'default') await partDefault();
        else await partTheme();
    } finally {
        fact('dialogs', dialogs);
        fact('galleryResponses', await Promise.all(gal));
        await visitor.close().catch(() => {});
        await close();
    }

    // ---- PART=acron ---------------------------------------------------------------------------------------------
    async function partAcron() {
        if (!app.dataset) throw new Error('PART=acron drives a dataset fleet (see the header)');
        const q = (s) => sql(app, s).split('\n').filter(Boolean);
        fact('db', {
            version: q("SELECT major||'.'||minor||'.'||revision||'.'||build FROM versions WHERE current=1 AND product_type='core'"),
            acronVersions: q("SELECT product_type||'|'||product||'|current='||current||'|'||major||'.'||minor||'.'||revision||'.'||build FROM versions WHERE product='acron'"),
            acronSettings: q("SELECT coalesce(context_id::text,'site')||'|'||setting_name||'|'||left(setting_value,60) FROM plugin_settings WHERE plugin_name='acronplugin'"),
            folder: fs.existsSync(path.join(root, 'plugins/generic/acron')),
        });
        const ctx = app.contextPath;
        const article = app.name === 'ojs'
            ? `/index.php/${ctx}/article/view/${q("SELECT s.submission_id FROM submissions s JOIN publications p ON p.publication_id=s.current_publication_id WHERE p.status=3 ORDER BY s.submission_id LIMIT 1")[0]}`
            : `/index.php/${ctx}/catalog/book/${q("SELECT s.submission_id FROM submissions s JOIN publications p ON p.publication_id=s.current_publication_id WHERE p.status=3 ORDER BY s.submission_id LIMIT 1")[0]}`;
        // Signed out: the site index, the context's home, About, a published item (two loads of the home).
        const outPages = {};
        for (const [k, u] of [['index', '/index.php/index'], ['home', `/index.php/${ctx}`], ['home2', `/index.php/${ctx}`], ['about', `/index.php/${ctx}/about`], ['item', article]]) {
            outPages[k] = await pub(visitor.page, `i07b-acron-out-${k}`, u);
        }
        fact('signedOut', outPages);
        // Signed in as admin: the Login page itself, the dashboard, Settings › Website › Plugins, Administration.
        const inPages = {};
        let from = slog.mark();
        await as('admin');
        inPages.signIn = {url: rel(page.url()), log: slog.since(from).map((l) => flat(l, 500)).slice(0, 12)};
        from = slog.mark();
        const opened = await G.openWebsitePlugins(page, app, ctx);
        const grid = await G.readGrid(page);
        inPages.plugins = {opened, generic: (grid.cats || []).filter((c) => /Generic/.test(c.heading || '')).map((c) => c.rows.map((r) => `${r.name}${r.checked ? '[x]' : '[ ]'}`)), acronRow: G.findRow(grid, 'acronplugin'), anyAcron: JSON.stringify(grid).includes('Acron'), log: slog.since(from).map((l) => flat(l, 500)).slice(0, 12)};
        await snap(page, 'i07b-acron-in-plugins', inPages.plugins);
        await loc(page, 'Installed Plugins: the grid', page.locator(G.GRID).first());
        from = slog.mark();
        inPages.admin = {status: await go(page, '/index.php/index/admin')};
        inPages.admin.log = slog.since(from).map((l) => flat(l, 500)).slice(0, 12);
        await snap(page, 'i07b-acron-in-admin', inPages.admin);
        from = slog.mark();
        inPages.sysinfo = {status: await go(page, '/index.php/index/admin/systemInfo')};
        inPages.sysinfo.log = slog.since(from).map((l) => flat(l, 500)).slice(0, 12);
        inPages.sysinfo.acronText = /acron/i.test(await page.locator('body').innerText().catch(() => ''));
        await snap(page, 'i07b-acron-in-sysinfo', inPages.sysinfo);
        fact('signedIn', inPages);
        await out();
        // The raw lines naming acron since the run began, with the line before each (its request).
        const lines = fs.readFileSync(slog.file, 'utf8').split('\n');
        fact('acronLinesInLog', {count: lines.filter((l) => /acron/i.test(l)).length, file: path.relative(process.cwd(), slog.file)});
    }

    // ---- PART=gallery -------------------------------------------------------------------------------------------
    async function partGallery() {
        const helper = path.join(__dirname, 'gallery-cache.php');
        const env = {...process.env, PKP_CONFIG_FILE: path.resolve(app.configFile)};
        const php = (...args) => JSON.parse(execFileSync('php', [helper, ...args], {cwd: root, env, encoding: 'utf8'}).trim().split('\n').pop());
        const before = php('get');
        fact('cache-before', before);
        const xml = (withDescription) => `<?xml version="1.0"?>
<plugins xmlns="http://pkp.sfu.ca">
${['good', 'nodesc', 'other'].map((p, i) => `	<plugin category="generic" product="u62i07b${p}">
		<name locale="en">U62 I07B ${{good: 'Described', nodesc: 'Undescribed', other: 'Incompatible'}[p]} Plugin</name>
		<homepage>https://example.org/u62i07b${p}</homepage>
		<summary locale="en">U62 I07B gallery entry ${i + 1} summary</summary>
		<description locale="en">U62 I07B gallery entry ${i + 1} description</description>
		<maintainer><name>U62 I07B</name><institution>pkp-e2e</institution><email>u62i07b@mail.test</email></maintainer>
		<release date="2026-12-07" version="1.0.0.0" md5="00000000000000000000000000000000">
			<package>http://127.0.0.1:9/u62i07b${p}.tar.gz</package>
			<compatibility application="${before.app}"><version>${p === 'other' ? '3.1.0.0' : before.version}</version></compatibility>
${p !== 'nodesc' || withDescription ? `			<description locale="en">U62 I07B release ${i + 1}</description>\n` : ''}		</release>
	</plugin>`).join('\n')}
</plugins>
`;
        const files = {good: outFile('gallery-good.xml'), bad: outFile('gallery-nodesc.xml')};
        fs.writeFileSync(files.good, xml(true));
        fs.writeFileSync(files.bad, xml(false));
        /** Settings › Website › "Plugins" › "Plugin Gallery" (a context), or the site's (ctx 'index'). */
        const galleryTab = async (name, ctx) => {
            const g0 = gal.length;
            const from = slog.mark();
            const o = {};
            o.status = await go(page, ctx === 'index' ? '/index.php/index/admin/settings' : `/index.php/${ctx}/management/settings/website`);
            const pt = page.locator('#plugins-button').first();
            o.pluginsTab = await pt.count() > 0;
            if (o.pluginsTab) {
                await pt.click(); await idle(page).catch(() => {});
                const gt = page.locator('#pluginGallery-button').first();
                await loc(page, 'Plugins: the "Plugin Gallery" inner tab', gt);
                await gt.click().catch((e) => { o.tabError = flat(e.message, 120); });
                await idle(page).catch(() => {}); await sleep(1500);
                const box = page.locator('#pluginGallery').first();
                o.text = flat(await box.innerText().catch(() => null), 600);
                o.rows = await page.locator('tr[id*="plugingallery"]:visible').evaluateAll((trs) => trs.map((t) => t.innerText.replace(/\s+/g, ' ').trim().slice(0, 160))).catch(() => []);
                o.spinner = await box.locator('.pkp_spinner:visible, .pkp_loading:visible').count().catch(() => null);
                await loc(page, 'Plugin Gallery: the rows', page.locator('tr[id*="plugingallery"]:visible'));
            }
            await sleep(300);
            o.galleryResponses = (await Promise.all(gal.slice(g0))).map((r) => `${r.status} ${r.url} ${flat(r.body, 160)}`);
            o.log = slog.since(from).map((l) => flat(l, 600)).slice(0, 12);
            o.toasts = await G.readToast(page, 1500);
            await snap(page, name, o);
            return o;
        };
        try {
            // Unstaged (Rule 23): the gallery as the test install shows it.
            await as('admin');
            fact('unstaged-admin', await galleryTab('i07b-gallery-unstaged-admin', app.contextPath));
            // The control: a well-formed list, both releases described.
            fact('put-good', php('put', files.good));
            fact('good-admin', await galleryTab('i07b-gallery-good-admin', app.contextPath));
            // A plugin's details (Rule 25), from the control list.
            const link = page.locator('tr[id*="plugingallery"]:visible a').filter({hasText: 'U62 I07B Described Plugin'}).first();
            if (await link.count()) {
                await link.click(); await idle(page).catch(() => {}); await sleep(800);
                const dlg = page.locator('[role="dialog"]:visible').last();
                fact('good-details', {text: flat(await dlg.innerText().catch(() => null), 600)});
                await snap(page, 'i07b-gallery-good-details');
                await page.keyboard.press('Escape').catch(() => {});
            }
            // The malformed list: the second release has no <description>.
            fact('put-nodesc', php('put', files.bad));
            fact('nodesc-admin', await galleryTab('i07b-gallery-nodesc-admin', app.contextPath));
            fact('nodesc-admin-site', await galleryTab('i07b-gallery-nodesc-site', 'index'));
            await out();
            await as('manager.maya');
            fact('nodesc-manager', await galleryTab('i07b-gallery-nodesc-manager', app.contextPath));
            await out();
        } finally {
            fact('forget', php('forget'));
        }
    }

    // ---- PART=default -------------------------------------------------------------------------------------------
    // A scratch context's manager unticks "Default Theme" (the theme in use), reads the home page and Appearance ›
    // Theme, ticks it again and reads the home page; then `admin` opens the scratch context's Settings Wizard
    // "Plugins" › "Plugin Gallery" (Rule 23's third screen).
    async function partDefault() {
        const t = tag('u62i07bd');
        const spec = {tag: t, context: {name: `U62 I07B D ${t}`, acronym: 'I07D'}, users: [{username: `${t}mgr`, roles: ['manager']}]};
        if (app.name === 'ojs') spec.issues = [{volume: 1, number: 1, year: 2026, published: true}];
        const c = await app.api.createContext(spec);
        const ctx = c.path || t;
        const [ctable, cid] = CTX[app.name];
        const ctxId = Number(sql(app, `SELECT ${cid} FROM ${ctable} WHERE path='${ctx}'`));
        fact('seed', {ctx, ctxId});
        const home = (name) => pub(visitor.page, name, `/index.php/${ctx}`, null, app.name === 'ojs' ? ['Current Issue', 'Vol. 1 No. 1 (2026)'] : []);
        const appearance = async (name) => {
            await go(page, `/index.php/${ctx}/management/settings/website`);
            await page.locator('#appearance-button').first().click().catch(() => {}); await idle(page).catch(() => {});
            await page.locator('#theme-button').first().click().catch(() => {}); await idle(page).catch(() => {});
            await sleep(600);
            const o = {select: await page.locator('[role="tabpanel"]#theme select').first().evaluate((s) => ({value: s.value, selectedIndex: s.selectedIndex, options: [...s.options].map((x) => `${x.text.trim()}=${x.value}${x.selected ? '*' : ''}`)})).catch((e) => ({error: flat(e.message, 120)}))};
            o.panel = flat(await page.locator('[role="tabpanel"]#theme').first().innerText().catch(() => ''), 300);
            await snap(page, name, o);
            return o;
        };
        fact('home-0', await home('i07b-default-0-home'));
        await as(`${t}mgr`, ctx);
        await G.openWebsitePlugins(page, app, ctx);
        fact('untick', await G.pressBox(page, 'defaultthemeplugin', {answer: 'OK'}));
        await snap(page, 'i07b-default-1-unticked');
        fact('home-1', await home('i07b-default-1-home'));
        fact('appearance-1', await appearance('i07b-default-1-appearance'));
        await G.openWebsitePlugins(page, app, ctx);
        fact('retick', await G.pressBox(page, 'defaultthemeplugin'));
        fact('home-2', await home('i07b-default-2-home'));
        fact('appearance-2', await appearance('i07b-default-2-appearance'));
        await out();
        // The Settings Wizard's "Plugins" › "Plugin Gallery", as admin (unstaged: Rule 23).
        await as('admin');
        const g0 = gal.length;
        const o = {status: await go(page, `/index.php/index/en/admin/wizard/${ctxId}`)};
        await sleep(500);
        o.tabs = await G.tabStrips(page);
        const pt = page.getByRole('tab', {name: 'Plugins', exact: true}).first();
        if (await pt.count()) {
            await pt.click(); await idle(page).catch(() => {});
            const gt = page.getByRole('tab', {name: 'Plugin Gallery', exact: true}).first();
            await loc(page, 'Settings Wizard: the "Plugin Gallery" tab', gt);
            await gt.click().catch((e) => { o.tabError = flat(e.message, 120); });
            await idle(page).catch(() => {}); await sleep(1500);
            o.galleryText = flat(await page.locator('[role="tabpanel"]:visible').filter({hasText: /Loading|Plugin Gallery/}).last().innerText().catch(() => null), 200);
            o.spinner = await page.locator('.pkp_spinner:visible').count().catch(() => null);
        }
        o.galleryResponses = (await Promise.all(gal.slice(g0))).map((r) => `${r.status} ${r.url}`);
        await snap(page, 'i07b-default-3-wizard-gallery', o);
        fact('wizard-gallery', o);
        await out();
    }

    // ---- PART=theme ---------------------------------------------------------------------------------------------
    async function partTheme() {
        const product = `u62i07b${RUN.replace(/[^a-z0-9]/g, '')}${Date.now().toString(36).slice(-4)}theme`;
        const N = TH.themeNames(product);
        const displayName = `U62 I07B ${RUN} Theme`;
        const [ctable, cid, csettings] = CTX[app.name];
        const gitPlugins = () => { try { return execFileSync('git', ['-C', root, 'status', '--porcelain', '--', 'plugins']).toString().trim(); } catch (e) { return `git failed ${flat(e.message, 80)}`; } };
        // A scratch context with a manager, an author and a published item; on a dataset fleet (stable-3_5_0, where the
        // overlay's published seed answers 500) the dataset's own context, its manager MGR (default rvaca), and its
        // first published item.
        let ctx; let mgr; let item; let itemTitle; let issueTitle = null; let seedError = null;
        const ISSUE_RE = /Vol\. \d+ No\. \d+ \(\d{4}\)/;
        if (app.dataset) {
            ctx = app.contextPath;
            mgr = process.env.MGR || 'rvaca';
            const q = sql(app, `SELECT s.submission_id||'|'||coalesce((SELECT ps.setting_value FROM publication_settings ps WHERE ps.publication_id=p.publication_id AND ps.setting_name='title' AND ps.locale='en' LIMIT 1),'') FROM submissions s JOIN publications p ON p.publication_id=s.current_publication_id JOIN ${ctable} c ON c.${cid}=s.context_id WHERE c.path='${ctx}' AND p.status=3 ORDER BY s.submission_id LIMIT 1`).split('|');
            item = q[0]; itemTitle = q[1];
        } else {
            const t = tag('u62i07b');
            const spec = {tag: t, context: {name: `U62 I07B ${t}`, acronym: 'I07B'}, users: [{username: `${t}mgr`, roles: ['manager']}, {username: `${t}au`, roles: ['author']}]};
            if (app.name === 'ojs') spec.issues = [{volume: 1, number: 1, year: 2026, published: true}];
            const c = await app.api.createContext(spec);
            ctx = c.path || t;
            mgr = `${t}mgr`;
            itemTitle = `I07B Harbour Lights ${t}`;
            try {
                const sub = await app.api.createSubmission({tag: `${t}s`, context: ctx, submitter: `${t}au`, title: itemTitle,
                    ...(app.name === 'ops' ? {published: true} : {files: [{file: 'article.pdf'}], decisions: ['skipExternalReview', 'sendToProduction'], published: true, ...(app.name === 'ojs' ? {issue: {volume: 1, number: 1, year: 2026}} : {})})});
                item = sub.submissionId;
            } catch (e) { seedError = flat(e.message, 300); item = null; }
        }
        if (app.name === 'ojs') issueTitle = 'Current Issue';
        const ctxId = Number(sql(app, `SELECT ${cid} FROM ${ctable} WHERE path='${ctx}'`));
        const itemPath = item ? {ojs: `/index.php/${ctx}/article/view/${item}`, omp: `/index.php/${ctx}/catalog/book/${item}`, ops: `/index.php/${ctx}/preprint/view/${item}`}[app.name] : null;
        const db = () => ({
            themePluginPath: sql(app, `SELECT setting_value FROM ${csettings} WHERE ${cid}=${ctxId} AND setting_name='themePluginPath'`),
            themeEnabled: sql(app, `SELECT coalesce(context_id::text,'site')||':'||setting_value FROM plugin_settings WHERE plugin_name='${N.id}' AND setting_name='enabled' ORDER BY context_id`).split('\n').filter(Boolean),
            version: sql(app, `SELECT current||' '||product_type FROM versions WHERE product='${product}'`),
            folder: !!TH.themeFolder(root, product),
        });
        fact('seed', {ctx, ctxId, mgr, item, itemPath, itemTitle, seedError, product, line: app.line, dataset: app.dataset, db: db(), git: gitPlugins()});
        const pages = async (step) => {
            const o = {};
            const list = [['home', `/index.php/${ctx}`], ['about', `/index.php/${ctx}/about`], ...(itemPath ? [['item', itemPath]] : []), ...(app.name === 'ojs' ? [['archive', `/index.php/${ctx}/issue/archive`]] : [])];
            for (const [k, u] of list) o[k] = await pub(visitor.page, `i07b-theme-${step}-${k}`, u, N.marker, k === 'home' ? [issueTitle, itemTitle] : []);
            return o;
        };
        let cleared = false;
        const clearCache = async (name) => {
            await go(page, '/index.php/index/admin');
            const clear = page.getByRole('button', {name: 'Delete Template Cache', exact: true}).first();
            await loc(page, 'Administration: "Delete Template Cache"', clear);
            const d0 = dialogs.length;
            await clear.click();
            await page.waitForLoadState('load').catch(() => {}); await idle(page).catch(() => {}); await sleep(800);
            cleared = true;
            const o = {dialogs: dialogs.slice(d0), url: rel(page.url()), toast: await G.readToast(page, 2000)};
            await snap(page, name, o);
            return o;
        };
        const themeTab = async (name, choose) => {
            const o = {};
            o.status = await go(page, `/index.php/${ctx}/management/settings/website`);
            await page.locator('#appearance-button').first().click().catch(() => {}); await idle(page).catch(() => {});
            await page.locator('#theme-button').first().click().catch(() => {}); await idle(page).catch(() => {});
            await sleep(600);
            const panel = page.locator('[role="tabpanel"]#theme').first();
            const sel = panel.locator('select').first();
            const readSel = () => sel.evaluate((s) => ({value: s.value, selectedIndex: s.selectedIndex, options: [...s.options].map((x) => `${x.text.trim()}=${x.value}${x.selected ? '*' : ''}`)})).catch((e) => ({error: flat(e.message, 120)}));
            o.select = await readSel();
            if (choose) {
                o.choose = await sel.selectOption({label: choose}).catch((e) => `select failed: ${flat(e.message, 150)}`);
                await idle(page).catch(() => {}); await sleep(400);
                await panel.getByRole('button', {name: 'Save', exact: true}).first().click();
                o.saved = await page.locator('[role="status"]').filter({hasText: 'Saved'}).first().waitFor({timeout: 15000}).then(() => true).catch(() => false);
                await idle(page).catch(() => {}); await sleep(500);
                o.selectAfterSave = await readSel();
            }
            await snap(page, name, o);
            return o;
        };
        const pkg = TH.buildTheme(outDir(), {appRoot: root, product, displayName});
        try {
            fact('pages-0-before', await pages('0-before'));
            // 1. admin uploads the theme in the scratch context's Settings › Website › Plugins.
            await as('admin', ctx);
            fact('open-admin', await G.openWebsitePlugins(page, app, ctx));
            const link = page.locator(G.GRID).first().locator('a[id*="-upload-button"]').first();
            await link.click();
            const dlg = page.locator('[role="dialog"]:visible').filter({has: page.locator('input[type=file]')}).last();
            await dlg.waitFor({timeout: T});
            await dlg.locator('input[type=file]').first().setInputFiles(pkg);
            const tf = dlg.locator('input[name=temporaryFileId]');
            const end = Date.now() + 20000;
            while (Date.now() < end && !(await tf.inputValue().catch(() => ''))) await sleep(200);
            await dlg.locator('button[type=submit], button.submitFormButton').first().click();
            fact('upload', {toast: await G.readToast(page, 10000)});
            await idle(page).catch(() => {}); await sleep(800);
            await out();
            // 2. The manager ticks it, chooses it in Appearance › Theme, saves.
            await as(mgr, ctx);
            await G.openWebsitePlugins(page, app, ctx);
            fact('enable', await G.pressBox(page, N.id));
            fact('choose', await themeTab('i07b-theme-2-appearance-choose', displayName));
            fact('db-2', db());
            fact('pages-2-chosen', await pages('2-chosen'));
            // 3. The manager unticks it: what the "Disable" window says, and the notice. First the row's arrow as offered
            // to the manager (A4: "Delete" is the Site Administrator's alone).
            await G.openWebsitePlugins(page, app, ctx);
            fact('manager-arrow', await G.rowLinks(page, N.id));
            const dis = await G.pressBox(page, N.id, {answer: 'OK'});
            fact('disable', dis);
            await snap(page, 'i07b-theme-3-disabled', {disable: dis});
            fact('db-3', db());
            fact('pages-3-disabled', await pages('3-disabled'));
            fact('appearance-3-manager', await themeTab('i07b-theme-3-appearance-manager'));
            await out();
            // 4. admin deletes it: the "Delete" window, "OK", the notice.
            await as('admin', ctx);
            await G.openWebsitePlugins(page, app, ctx);
            fact('admin-arrow', await G.rowLinks(page, N.id));
            // A4: the rows whose box cannot be pressed, as offered to admin (not pressed).
            fact('admin-arrow-locked', {tinymce: await G.rowLinks(page, 'tinymceplugin'), usageEvent: await G.rowLinks(page, 'usageeventplugin')});
            /** The row's arrow › "Delete" › answer; what the window said, the notice, and whether the row stays. */
            const del = async (answer, name) => {
                const o = {};
                const row = G.rowLoc(page, N.id);
                o.listed = await row.count() > 0;
                if (!o.listed) return o;
                await row.locator('a.show_extras').first().click(); await sleep(400);
                const link = row.locator('xpath=following-sibling::tr[1]').locator('a[id*="-delete-button"]').first();
                await loc(page, 'Installed Plugins: a row\'s "Delete"', link);
                o.link = flat(await link.innerText().catch(() => null), 40);
                const traffic = [];
                const onResp = (r) => { if (/\$\$\$call\$\$\$/.test(r.url()) && !/fetchNotification/.test(r.url())) traffic.push(`${r.request().method()} ${rel(r.url()).replace(/\?.*$/, '')} ${r.status()}`); };
                page.on('response', onResp);
                await link.click();
                const w = page.locator('[role="dialog"]:visible').last();
                await w.waitFor({timeout: T}).catch(() => {});
                o.window = flat(await w.innerText().catch(() => ''), 300);
                await w.getByRole('button', {name: answer, exact: true}).click();
                o.toast = await G.readToast(page, answer === 'OK' ? 8000 : 2000);
                await idle(page).catch(() => {}); await sleep(800);
                page.off('response', onResp);
                o.traffic = traffic;
                o.listedAfter = await G.rowLoc(page, N.id).count() > 0;
                o.folder = !!TH.themeFolder(root, product);
                await snap(page, name, o);
                if (o.listedAfter) await G.openWebsitePlugins(page, app, ctx);
                o.listedAfterReload = await G.rowLoc(page, N.id).count() > 0;
                return o;
            };
            fact('delete-cancel', await del('Cancel', 'i07b-theme-4a-delete-cancel'));
            // The server cannot remove the files: the theme's folder made read-only for the moment of one "OK".
            const folder = TH.themeFolder(root, product);
            const dirs = (dir) => [dir, ...fs.readdirSync(dir, {withFileTypes: true}).filter((e) => e.isDirectory()).flatMap((e) => dirs(path.join(dir, e.name)))];
            const locked = folder ? dirs(folder) : [];
            let d0;
            try {
                for (const dir of locked) fs.chmodSync(dir, 0o555);
                d0 = await del('OK', 'i07b-theme-4b-delete-refused');
            } finally { for (const dir of locked) if (fs.existsSync(dir)) fs.chmodSync(dir, 0o755); }
            fact('delete-refused', {...d0, db: db()});
            const d = await del('OK', 'i07b-theme-4-deleted');
            fact('delete', d);
            // Every other list: the dataset's or the campaign's publicknowledge, and the site's (shown with two contexts or more).
            const other = {};
            if (ctx !== app.contextPath) {
                await G.openWebsitePlugins(page, app, app.contextPath);
                other.publicknowledge = {listed: await G.rowLoc(page, N.id).count() > 0, rows: (await G.readGrid(page)).found};
            }
            await go(page, '/index.php/index/admin/settings');
            const spt = page.locator('#plugins-button').first();
            other.sitePluginsTab = await spt.count() > 0;
            if (other.sitePluginsTab) {
                await spt.click(); await idle(page).catch(() => {});
                await page.locator(G.GRID).first().locator('tr.gridRow').first().waitFor({timeout: T}).catch(() => {});
                await sleep(400);
                other.site = {listed: await G.rowLoc(page, N.id).count() > 0, themes: (G.findRow(await G.readGrid(page), 'defaultthemeplugin') || {}).cat};
                await snap(page, 'i07b-theme-4-site-list', other);
            }
            fact('delete-other-lists', other);
            fact('db-4', {...db(), git: gitPlugins()});
            fact('pages-4-deleted', await pages('4-deleted'));
            fact('appearance-4-admin', await themeTab('i07b-theme-4-appearance-admin'));
            // 5. Administration › "Delete Template Cache".
            fact('clear', await clearCache('i07b-theme-5-cleared'));
            fact('db-5', db());
            fact('pages-5-cleared', await pages('5-cleared'));
            await out();
            // 6. The manager saves "Default Theme". First the tab left once with "Default Theme" chosen and not saved:
            // what asks on the way out, and what the tab holds when opened again.
            await as(mgr, ctx);
            {
                const o = {};
                await go(page, `/index.php/${ctx}/management/settings/website`);
                await page.locator('#appearance-button').first().click().catch(() => {}); await idle(page).catch(() => {});
                await page.locator('#theme-button').first().click().catch(() => {}); await idle(page).catch(() => {});
                await sleep(600);
                const sel = page.locator('[role="tabpanel"]#theme select').first();
                o.choose = await sel.selectOption({label: 'Default Theme'}).catch((e) => `select failed: ${flat(e.message, 150)}`);
                await sleep(300);
                const d0 = dialogs.length;
                await page.locator('#setup-button, #information-button').first().click().catch(() => {}); await sleep(600);
                o.otherTopTab = await G.tabStrips(page);
                o.dialogsOnTab = dialogs.slice(d0);
                const d1 = dialogs.length;
                o.leave = await go(page, `/index.php/${ctx}/management/settings/context`);
                o.dialogsOnLeave = dialogs.slice(d1);
                await snap(page, 'i07b-theme-6a-left-unsaved', o);
                fact('leave-unsaved', o);
            }
            fact('default', await themeTab('i07b-theme-6-appearance-default', 'Default Theme'));
            fact('db-6', db());
            fact('pages-6-default', await pages('6-default'));
            await out();
        } finally {
            // Restore: the theme's folder gone, the compiled templates cleared.
            const left = TH.themeFolder(root, product);
            if (left) fs.rmSync(left, {recursive: true, force: true});
            if (!cleared) { await as('admin').catch(() => {}); await clearCache('i07b-theme-9-cleanup').catch((e) => fact('cleanup-error', flat(e.message, 200))); }
            fact('after', {removedByScript: left, db: db(), git: gitPlugins()});
        }
    }
});
