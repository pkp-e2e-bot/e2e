// U69 claim check I1 (housekeeping 2026-12-09): the incidentals row "a publication format's PDF view page (OMP
// `main`), with the UI in Arabic, signed out: the page lays out left to right while the book's page runs right to
// left, as U13 A19 records for OJS's and OPS's reader pages". Spec lines it bears on: Fields "The PDF view page"
// (the bar "left to right"), Rule 13 (opening a free file), and U13 A19 (the journal and server counterpart).
// The same read on the HTML view page is the sweep's.
//
// Phases (PHASES=, comma separated; default: seed,rtl):
//   install  ONCE before the runs: `admin` installs Arabic on the site (Administration › Site Settings ›
//            Languages › "Install Locale", "ar" ticked, "Save"). Skipped when Arabic is already installed.
//   seed     a scratch press P (manager mg) with English and Arabic supported (seeded through the test API), one
//            published book B whose formats are "PDF" (article.pdf) and "HTML" (article.html).
//   rtl      signed out, /ar then /en: B's page (<html lang/dir>, the body's direction, where the main column and
//            the side column sit), its "PDF" pressed alone: the PDF view page (<html lang/dir>, the bar's boxes,
//            the pdf.js frame's own <html dir/lang> and toolbar order); in Arabic the bar's "Download" and the
//            return arrow each pressed alone; then B's "HTML" pressed alone: the HTML view page, the same reads,
//            and in Arabic its return arrow pressed.
//   cleanup  ONCE after both runs: each run's press gets Arabic unticked under "UI" by its manager (Settings ›
//            Website › Setup › Languages), then `admin` removes Arabic from the site.
//
// Run (OMP main, slot fleet; r1 then r2, one at a time on a busy slot):
//   PROBE_FEATURE=U69 PROBE_AGENT=ccI1 PHASES=install node bin/probe.js omp shared/playwright/checks/U69/I1/i1.js
//   PROBE_NOTES_FEATURE=U69 PROBE_FEATURE=U69 PROBE_AGENT=ccI1 PROBE_RUN=r1 node bin/probe.js omp shared/playwright/checks/U69/I1/i1.js
//   PROBE_FEATURE=U69 PROBE_AGENT=ccI1 PROBE_RUN=r2 node bin/probe.js omp shared/playwright/checks/U69/I1/i1.js
//   PROBE_FEATURE=U69 PROBE_AGENT=ccI1 PHASES=cleanup node bin/probe.js omp shared/playwright/checks/U69/I1/i1.js
// State: outFile('i1-state.json') (i1-state-<run>-omp.json), read by `rtl` of the same run and by `cleanup` (every
// run's file). Outputs: .reports/U69/ccI1/ (facts in i1-facts-<run>-omp.json). No assertions: the script records.
// The OJS and OPS counterpart is shared/playwright/checks/U13/I08D/i08d.js (its `rtl` phase; OMP there as a control).
const fs = require('fs');
const path = require('path');
const {forEachApp, launch, signIn, signOut, screen, shot, record, loc, note, idle, tag, outFile, outDir, sql} = require('../../../probe');

const T = 30_000;
const RUN = process.env.PROBE_RUN || 'r0';
const PHASES = (process.env.PHASES || 'seed,rtl').split(',');
const on = (p) => PHASES.includes(p);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 1500) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const log = (...a) => console.log('[u69i1]', ...a);

// A view page (PDF or HTML) as data, with the direction facts.
const VIEW = () => {
    const f = (s) => (s || '').replace(/\s+/g, ' ').trim();
    const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return {x: Math.round(b.x), w: Math.round(b.width), y: Math.round(b.y), h: Math.round(b.height)}; };
    const h = document.querySelector('header.header_viewable_file, header.header_view');
    const ret = h && h.querySelector('a.return');
    const ti = h && h.querySelector('.title');
    const dl = h && h.querySelector('a.download');
    const notice = document.querySelector('.galley_view_notice_message, .viewable_file_notice');
    const ifr = document.querySelector('iframe');
    return {
        title: document.title, lang: document.documentElement.getAttribute('lang'), htmlDir: document.documentElement.getAttribute('dir'),
        bodyDir: document.body.getAttribute('dir'), bodyDirection: getComputedStyle(document.body).direction,
        header: h ? {cls: h.className, rect: r(h), direction: getComputedStyle(h).direction, text: f(h.innerText)} : null,
        ret: ret ? {srText: f(ret.querySelector('.pkp_screen_reader')?.textContent), href: ret.getAttribute('href'), rect: r(ret), glyph: getComputedStyle(ret, '::before').content, float: getComputedStyle(ret).float} : null,
        titleBox: ti ? {tag: ti.tagName, t: f(ti.innerText), rect: r(ti), textAlign: getComputedStyle(ti).textAlign, direction: getComputedStyle(ti).direction} : null,
        download: dl ? {label: f(dl.querySelector('.label')?.innerText), srText: f(dl.querySelector('.pkp_screen_reader')?.textContent), href: dl.getAttribute('href'), rect: r(dl), float: getComputedStyle(dl).float} : null,
        notice: notice ? f(notice.innerText) : null,
        iframe: ifr ? {title: ifr.getAttribute('title'), name: ifr.getAttribute('name'), src: (ifr.getAttribute('src') || '').replace(/^https?:\/\/[^/]+/, '').slice(0, 200), rect: r(ifr)} : null,
        stylesheets: [...document.querySelectorAll('link[rel=stylesheet]')].map((l) => (l.getAttribute('href') || '').replace(/^https?:\/\/[^/]+/, '').replace(/\?.*$/, '')),
        viewport: innerWidth,
    };
};
// The book's page: direction facts and where the columns sit.
const BOOK = () => {
    const f = (s) => (s || '').replace(/\s+/g, ' ').trim();
    const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return {x: Math.round(b.x), w: Math.round(b.width)}; };
    const q = (s) => document.querySelector(s);
    return {
        title: document.title, lang: document.documentElement.getAttribute('lang'), htmlDir: document.documentElement.getAttribute('dir'),
        bodyDir: document.body.getAttribute('dir'), bodyDirection: getComputedStyle(document.body).direction,
        h1: [...document.querySelectorAll('h1')].map((x) => f(x.innerText)),
        main: r(q('.pkp_structure_main')), sidebar: r(q('.pkp_structure_sidebar')),
        bookMain: r(q('.obj_monograph_full .main_entry')), bookSide: r(q('.obj_monograph_full .entry_details')),
        siteName: r(q('.pkp_site_name')), navUser: r(q('.pkp_navigation_user_wrapper, #navigationUserWrapper')),
        fileLinks: [...document.querySelectorAll('a[href*="/catalog/view/"]')].map((a) => ({t: f(a.innerText), h: (a.getAttribute('href') || '').replace(/^https?:\/\/[^/]+/, ''), rect: r(a)})),
    };
};

forEachApp(async (app) => {
    if (app.name !== 'omp') { log(`${app.name}: OMP only`); return; }
    const sf = outFile('i1-state.json');
    const S = fs.existsSync(sf) ? JSON.parse(fs.readFileSync(sf, 'utf8')) : {};
    const save = () => fs.writeFileSync(sf, JSON.stringify(S, null, 1));
    const fact = (k, v) => { record('i1-facts', {[k]: v}, {merge: true}); log(`[${RUN} ${k}]`, flat(JSON.stringify(v), 4000)); };
    const strip = (u) => String(u || '').replace(/^https?:\/\/[^/]+/, '');
    const installed = () => sql(app, 'select installed_locales || \' \' || supported_locales from site');
    const bookUrl = (lc) => `/index.php/${S.ctx}/${lc}/catalog/book/${S.B.id}`;

    // ------------------------------------------------------------------ seed (no browser)
    if (on('seed') && !S.seeded) {
        const site = installed();
        if (!/"ar"/.test(site)) { log('Arabic is not installed on the site: run PHASES=install first', site); return; }
        const t = tag('u69i1');
        S.t = t;
        const c = await app.api.createContext({tag: t, users: [{username: `${t}mg`, roles: ['manager'], givenName: 'Mira', familyName: 'Manager'},
            {username: `${t}au`, roles: ['author'], givenName: 'Ari', familyName: 'Author'}],
        context: {name: `U69 I1 ${t}`, acronym: 'UIONE', contactName: 'I1 Contact', contactEmail: `${t}c@mail.test`, supportedLocales: ['en', 'ar']}});
        S.ctx = c.path || t; S.mg = `${t}mg`; S.au = `${t}au`;
        save();
        const r = await app.api.createSubmission({tag: `${t}b`, context: S.ctx, submitter: S.au, title: `I1 Book Quokka ${t}`,
            decisions: ['skipExternalReview', 'sendToProduction'], published: true,
            publicationFormats: [{name: 'PDF', file: 'article.pdf'}, {name: 'HTML', file: 'article.html'}]});
        S.B = {id: r.submissionId, pub: r.publicationId, formats: r.publicationFormats || []};
        S.siteAtSeed = site;
        S.ctxLocales = sql(app, `select s.setting_name || '=' || s.setting_value from press_settings s join presses c on c.press_id = s.press_id where c.path = '${S.ctx}' and s.setting_name in ('supportedLocales', 'supportedFormLocales', 'supportedSubmissionLocales', 'primaryLocale')`);
        S.seeded = true;
        save();
        fact('seed', S);
    }
    if (!S.seeded && !on('install') && !on('cleanup')) { log('no state; run seed first'); return; }

    const {page, close} = await launch(app);
    const jsDialogs = [];
    page.on('dialog', (d) => { jsDialogs.push({at: Date.now(), type: d.type(), message: flat(d.message(), 300)}); d.accept().catch(() => {}); });
    const traffic = [];
    page.on('response', (r) => {
        if (!/\/catalog\/(download|view)\/|pdf\.js/.test(r.url())) return;
        traffic.push({at: Date.now(), url: strip(r.url()).slice(0, 200), status: r.status(), type: r.headers()['content-type'] || null, disposition: r.headers()['content-disposition'] || null,
            frame: r.frame() === page.mainFrame() ? 'main' : 'frame'});
    });
    const consoleMsgs = [];
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) consoleMsgs.push({at: Date.now(), type: m.type(), t: flat(m.text(), 300)}); });
    page.on('pageerror', (e) => consoleMsgs.push({at: Date.now(), type: 'pageerror', t: flat(e.message, 300)}));
    const since = (arr, t0) => arr.filter((x) => x.at >= t0);

    async function snap(name, extra = {}) {
        let s;
        try { s = await Promise.race([screen(page), sleep(30_000).then(() => null)]); } catch (e) { s = {url: page.url(), error: String(e.message).slice(0, 200)}; }
        if (!s) s = {url: page.url(), unsettled: true};
        Object.assign(s, extra);
        record(name, s);
        await shot(page, name).catch(() => {});
        return s;
    }
    async function sect(name, fn) {
        try { return await fn(); } catch (e) {
            log(`[${name} FAILED]`, String(e.stack || e).split('\n').slice(0, 4).join(' | '));
            fact(`${name}.FAILED`, String(e.message || e).slice(0, 600));
            await snap(`zz-failed-${name}`).catch(() => {});
            return null;
        }
    }
    const as = async (user, ctx) => { await signIn(page, user, {contextPath: ctx}); await idle(page); };
    const visitor = async () => { await signOut(page).catch(() => {}); };

    // Press one link as a person does: what opens or what downloads, and where the browser is afterwards.
    async function press(locator, name) {
        const before = page.url();
        const t0 = Date.now();
        const out = {href: strip(await locator.getAttribute('href').catch(() => null)), text: flat(await locator.innerText().catch(() => null), 100), from: strip(before)};
        const dlP = page.waitForEvent('download', {timeout: 20000}).then((d) => ({d}), () => null);
        const navP = page.waitForURL((x) => x.href !== before, {timeout: 20000, waitUntil: 'load'}).then(() => ({nav: true}), () => new Promise(() => {}));
        await locator.click();
        const r = await Promise.race([dlP, navP, sleep(21000).then(() => null)]);
        if (r && r.d) {
            out.kind = 'download';
            out.file = r.d.suggestedFilename();
            out.failure = await r.d.failure().catch(() => null);
            const p = await r.d.path().catch(() => null);
            if (p) { const b = fs.readFileSync(p); out.bytes = b.length; out.head = b.slice(0, 5).toString('latin1'); }
            await sleep(800);
        } else if (r && r.nav) {
            out.kind = 'navigation';
            await idle(page).catch(() => {});
            await sleep(500);
        } else out.kind = 'nothing';
        out.after = strip(page.url());
        out.title = await page.title().catch(() => null);
        out.traffic = since(traffic, t0);
        out.console = since(consoleMsgs, t0);
        out.dialogs = since(jsDialogs, t0);
        await snap(name, {press: out});
        return out;
    }
    // A view page, and inside it the pdf.js viewer or the HTML frame.
    async function view(name) {
        const t0 = Date.now();
        await idle(page).catch(() => {});
        const d = await page.evaluate(VIEW).catch((e) => ({err: String(e.message).slice(0, 200)}));
        const pf = page.frames().find((x) => /pdf\.js\/web\/viewer\.html/.test(x.url()));
        if (pf) {
            let st = null;
            const until = Date.now() + 20000;
            while (Date.now() < until) {
                st = await pf.evaluate(() => { const a = window.PDFViewerApplication; return {pages: a && a.pagesCount, doc: !!(a && a.pdfDocument)}; }).catch((e) => ({err: String(e.message).slice(0, 120)}));
                if (st && (st.pages > 0 || st.err)) break;
                await sleep(500);
            }
            await sleep(800);
            d.pdfjs = {...st, ...(await pf.evaluate(() => {
                const v = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
                const tb = document.querySelector('#toolbarContainer');
                const btns = [...document.querySelectorAll('#toolbarContainer button, #toolbarContainer input, #toolbarContainer select')].filter(v)
                    .map((b) => ({id: b.id, label: b.getAttribute('aria-label') || b.title || '', x: Math.round(b.getBoundingClientRect().x)}));
                return {htmlDir: document.documentElement.getAttribute('dir'), htmlLang: document.documentElement.getAttribute('lang'),
                    bodyDirection: document.body ? getComputedStyle(document.body).direction : null,
                    toolbarDirection: tb ? getComputedStyle(tb).direction : null, buttons: btns,
                    pageNumberLabel: (document.querySelector('#numPages')?.textContent || '').trim()};
            }).catch((e) => ({err2: String(e.message).slice(0, 120)})))};
            d.pdfjs.frameUrl = strip(pf.url()).slice(0, 240);
        }
        const hf = page.frames().find((x) => x !== page.mainFrame() && !/pdf\.js/.test(x.url()));
        if (hf) {
            await hf.waitForLoadState('load', {timeout: 15000}).catch(() => {});
            d.htmlFrame = {url: strip(hf.url()).slice(0, 200), name: hf.name(), text: flat(await hf.locator('body').innerText().catch(() => ''), 200),
                dir: await hf.evaluate(() => ({htmlDir: document.documentElement.getAttribute('dir'), lang: document.documentElement.getAttribute('lang'), bodyDirection: document.body ? getComputedStyle(document.body).direction : null})).catch(() => null)};
        }
        d.traffic = since(traffic, t0 - 20000);
        d.console = since(consoleMsgs, t0 - 20000);
        await snap(name, {view: d});
        return d;
    }
    async function book(lc, name) {
        await page.goto(app.url(bookUrl(lc))); await idle(page); await sleep(300);
        const d = await page.evaluate(BOOK);
        await snap(name, {book: d});
        return d;
    }
    const fileLink = (label) => page.locator(`a[href*="/catalog/view/${S.B.id}/"]`).filter({hasText: new RegExp(`^\\s*${label}\\s*$`)}).first();
    const bar = (cls) => page.locator(`header.header_viewable_file a.${cls}, header.header_view a.${cls}`).first();

    async function landSite() {
        await page.goto(app.url('/index.php/index/en/admin/settings'));
        await idle(page);
        await page.locator('#setup-button').first().click().catch(() => {});
        await page.locator('#languages-button').filter({visible: true}).first().click().catch(() => {});
        await page.locator('#languageGridContainer tr.gridRow').first().waitFor({timeout: T}).catch(() => {});
        await idle(page); await sleep(400);
    }
    const siteRows = () => page.locator('#languageGridContainer tbody tr.gridRow').evaluateAll((rs) => rs.map((r) => r.id.replace(/^.*-row-/, '') + ':' + r.innerText.replace(/\s+/g, ' ').trim()));
    async function landContextLanguages(ctx) {
        await page.goto(app.url(`/index.php/${ctx}/en/management/settings/website`));
        await idle(page);
        await page.locator('#setup-button').first().click().catch(() => {});
        await page.locator('#languages-button').filter({visible: true}).first().click().catch(() => {});
        await page.locator('#languageGridContainer tr.gridRow').first().waitFor({timeout: T}).catch(() => {});
        await idle(page); await sleep(400);
    }
    const uiBox = () => page.locator('#languageGridContainer input[id^="select-cell-ar-uiLocale"]').first();

    try {
        // ============================================================ install (once)
        if (on('install')) await sect('install', async () => {
            const out = {siteBefore: installed()};
            await as('admin', 'index');
            await landSite();
            out.rowsBefore = await siteRows();
            await snap('install-01-languages');
            if (!out.rowsBefore.some((r) => r.startsWith('ar:'))) {
                await page.locator('#languageGridContainer .header a').filter({hasText: 'Install Locale'}).first().click();
                const f = page.locator('form#installLanguageForm').first();
                await f.waitFor({timeout: T});
                await idle(page);
                const box = f.locator('input[type=checkbox][value="ar"]').first();
                out.arOffered = await box.count();
                await box.check();
                await snap('install-02-window');
                const w = page.waitForResponse((r) => /save-install-locale|saveInstallLocale/.test(r.url()), {timeout: 300_000}).catch(() => null);
                await f.getByRole('button', {name: 'Save', exact: true}).first().click();
                const r = await w;
                out.installStatus = r ? r.status() : null;
                await idle(page);
                const s = await snap('install-03-done');
                out.notices = s.notices;
                await landSite();
                out.rowsAfter = await siteRows();
            }
            out.siteAfter = installed();
            fact('install', out);
        });

        // ============================================================ rtl: the incidental (visitor, /ar and /en)
        if (on('rtl') && S.seeded) await sect('rtl', async () => {
            const o = {site: installed()};
            await visitor();
            for (const lc of ['ar', 'en']) {
                const r = {};
                r.book = await book(lc, `rtl-${lc}-01-book`);
                await loc(page, `book page (${lc}): the "PDF" format's file link a[href*="/catalog/view/"] hasText PDF`, fileLink('PDF'));
                r.pdfOpen = await press(fileLink('PDF'), `rtl-${lc}-02-pdf-open`);
                if (r.pdfOpen.kind === 'navigation') {
                    await sleep(1500);
                    const viewUrl = page.url();
                    r.pdf = await view(`rtl-${lc}-03-pdf-view`);
                    if (lc === 'ar') {
                        await loc(page, 'PDF view page (Arabic): bar "Download" header.header_viewable_file a.download', bar('download'));
                        r.pdfDownload = await press(bar('download'), `rtl-${lc}-04-pdf-download`);
                        if (page.url() !== viewUrl) { await page.goto(viewUrl); await idle(page); }
                        await loc(page, 'PDF view page (Arabic): return arrow header.header_viewable_file a.return', bar('return'));
                        r.pdfReturn = await press(bar('return'), `rtl-${lc}-05-pdf-return`);
                        r.pdfReturnBook = await page.evaluate(BOOK).catch(() => null);
                    }
                }
                await page.goto(app.url(bookUrl(lc))); await idle(page);
                r.htmlOpen = await press(fileLink('HTML'), `rtl-${lc}-06-html-open`);
                if (r.htmlOpen.kind === 'navigation') {
                    await sleep(800);
                    r.html = await view(`rtl-${lc}-07-html-view`);
                    if (lc === 'ar') {
                        r.htmlReturn = await press(bar('return'), `rtl-${lc}-08-html-return`);
                        r.htmlReturnBook = await page.evaluate(BOOK).catch(() => null);
                    }
                }
                o[lc] = r;
            }
            fact('rtl', o);
            const a = o.ar && o.ar.pdf;
            if (a && a.header) {
                note(`PDF view page (OMP, Arabic, ${RUN}): <html lang="${a.lang}" dir="${a.htmlDir}">, body direction ${a.bodyDirection}; bar header.${a.header.cls}, `
                    + `return arrow x=${a.ret && a.ret.rect.x}, Download x=${a.download && a.download.rect.x}; pdf.js frame <html dir="${a.pdfjs && a.pdfjs.htmlDir}">. `
                    + 'Locators: the book page\'s file link a[href*="/catalog/view/{book}/"] filtered by its format name; the bar\'s a.return and a.download.');
            }
        });

        // ============================================================ cleanup (once): Arabic off every run's press, then off the site
        if (on('cleanup')) await sect('cleanup', async () => {
            const o = {contexts: {}};
            const dir = outDir();
            const files = fs.readdirSync(dir).filter((f) => /^i1-state-.*omp\.json$/.test(f));
            for (const f of files) {
                const st = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
                if (!st.ctx) continue;
                const r = {};
                await as(st.mg, st.ctx);
                await landContextLanguages(st.ctx);
                const b = uiBox();
                r.found = await b.count();
                if (r.found && await b.isChecked()) {
                    const w = page.waitForResponse((x) => x.request().method() === 'POST' && /language/i.test(x.url()), {timeout: 60_000}).catch(() => null);
                    await b.click();
                    const resp = await w;
                    r.status = resp ? resp.status() : null;
                    await idle(page); await sleep(1200);
                    await landContextLanguages(st.ctx);
                    r.afterReload = await uiBox().isChecked().catch(() => null);
                }
                o.contexts[st.ctx] = r;
                await visitor();
            }
            await as('admin', 'index');
            await landSite();
            const row = page.locator('#languageGridContainer tr.gridRow[id$="-row-ar"]').first();
            if (await row.count()) {
                await row.locator('a.show_extras').first().click();
                await sleep(400);
                await page.locator('#languageGridContainer tr[id$="-row-ar-control-row"] a').filter({hasText: /^\s*Remove\s*$/}).first().click();
                const d = page.locator('[role=dialog]:visible').last();
                await d.waitFor({timeout: 10_000});
                o.removeQuestion = flat(await d.innerText(), 300);
                await d.getByRole('button', {name: 'OK', exact: true}).first().click();
                await idle(page); await sleep(1500);
                const s = await snap('cleanup-removed');
                o.removeNotices = s.notices;
            }
            await landSite();
            o.rowsAfter = await siteRows();
            o.siteAfter = installed();
            fact('cleanup', o);
        });
    } finally {
        await close();
    }
});
