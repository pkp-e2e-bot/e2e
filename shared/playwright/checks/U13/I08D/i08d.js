// U13 claim check I08D (housekeeping 2026-12-08): the incidentals row "the PDF and HTML reader pages lay out
// left to right while the article page runs right to left (UI in Arabic, signed out)", and the spec lines it
// bears on: Rule 11 "Opening a galley", Rule 12 "The readers and older versions" (with 12a), Settings bullets
// 1-2 ("PDF.JS PDF Viewer", "HTML Article Galley"), and U57 Rule 21b, whose exception it would be.
// Footnotes d, e, o, q8, q9, q16, f-a2.
//
// Phases (PHASES=, comma separated; default: seed,open,vprep,vread,wprep,wread,nprep,nread,leave,rtl,opsxml,off,omp):
//   install  ONCE before the runs, one app per process (ojs, omp, ops): `admin` installs Arabic on the site
//            (Administration › Site Settings › Languages › "Install Locale", "Save").
//   seed     {OJS OPS} a scratch context C (manager mg, author au) with English and Arabic under "UI" (seeded),
//            OJS one published issue Vol. 1 No. 1 (2026). Submissions (submitter au), all published (OJS into the
//            issue): O galleys PDF, HTML, Text (.md / .txt), Remote (C's About page), OJS XML (JATS fixture);
//            V PDF + HTML (older versions); N PDF + HTML (a new version's preview). {OMP} a scratch press with
//            Arabic under "UI" and one published book whose publication format "PDF" holds article.pdf (control).
//   open     {OJS OPS} signed out, English: O's page, each galley link pressed alone; on a reader page the
//            return arrow, the title and (PDF) "Download" pressed (Rule 11, Rule 12's first sentence).
//   vprep    {OJS OPS} mg: V's "Create New Version", " second" typed at the title's end, "Save", published.
//   vread    {OJS OPS} signed out: V's older version's page, its "PDF" and (OJS) "HTML" pressed: the notice, the
//            document shown, "Download", the arrow and the title (Rule 12).
//   wprep    {OJS OPS} a submission W seeded published with "PDF" (article.pdf, 243 bytes); mg: "Create New Version",
//            the new version's "PDF" › "Change File" given replacement.pdf (398 bytes), published.
//   wread    {OJS OPS} signed out: W's older and current PDF readers (the document's byte length in pdf.js) and
//            each one's "Download" (the bytes saved): Rule 12's "that version's document … that version's file".
//   nprep    {OJS OPS} mg: N's "Create New Version" (left unpublished).
//   nread    {OJS OPS} mg: the new version's "Preview", its "PDF" and (OJS) "HTML" pressed (Rule 12a); then the
//            version's "Publication Date" ("Publication Settings"; OPS "Preprint entry") set to 2026-11-20,
//            "Save" (read on the page and after a reload), the preview's readers read again.
//   leave    {OJS OPS} (after nread) mg on the new version's "Publication Settings" ("Preprint
//            entry"): "Publication Date" ("Date Posted") changed to 2026-11-19 and left unsaved through the side menu's
//            "Title & Abstract": what asks on the way out, then the page reopened: what the box holds.
//   rtl      {OJS OMP OPS} signed out, /ar and /en: the article (book, preprint) page, the PDF reader (OJS, OPS;
//            OMP the book's PDF view as a control) and OJS's HTML reader: <html lang/dir>, the body's dir and
//            computed direction, the header bar's boxes, the PDF.js frame's own <html dir> and toolbar order;
//            in Arabic the arrow and "تنزيل" pressed; V's older version's PDF reader in Arabic (the notice).
//   opsxml   {OPS} mg on a new submission X: "Add galley" "XML" with the OJS JATS fixture uploaded on screen,
//            posted; signed out, its "XML" pressed (Rule 11's "On a preprint server … XML … downloads").
//   off      {OJS OPS} mg on C's Settings › Website › "Plugins": the reader rows read (Settings 1-2), "PDF.JS PDF
//            Viewer" and (OJS) "HTML Article Galley" unticked ("OK"), signed out O's "PDF"/"HTML" pressed; both
//            ticked again, "PDF" pressed again.
//   omp      {OMP} the press's Settings › Website › "Plugins" rows (the control of Settings 1-2) and the book's
//            "PDF" pressed in English.
//   cleanup  ONCE after both runs, one app per process: each run's contexts get Arabic unticked under "UI"
//            (the manager, Settings › Website › Setup › Languages), then `admin` removes Arabic from the site.
//
// Run (main; the fleet's app locks shared; after `install`, r1 then r2 per app: on a busy slot two runs at once on one
// php -S server time out page loads, and a failed phase is re-run alone with PHASES= on the same PROBE_RUN):
//   PROBE_FEATURE=U13 PROBE_AGENT=ccI08D PHASES=install bin/app-lock.sh shared ojs -- node bin/probe.js ojs shared/playwright/checks/U13/I08D/i08d.js   (then omp, ops)
//   PROBE_FEATURE=U13 PROBE_AGENT=ccI08D PROBE_RUN=r1 bin/app-lock.sh shared ojs -- node bin/probe.js ojs shared/playwright/checks/U13/I08D/i08d.js   (then omp, ops; then r2 the same)
//   PROBE_FEATURE=U13 PROBE_AGENT=ccI08D PHASES=cleanup bin/app-lock.sh shared ojs -- node bin/probe.js ojs shared/playwright/checks/U13/I08D/i08d.js   (then omp, ops)
//   PROBE_NOTES_FEATURE=U13 in front adds the screen notes.
// State: outFile('i08d-state.json') (i08d-state-<run>-<app>.json), read by the later phases of the same run and by
// `cleanup` (every run's file of the app). Outputs: .reports/U13/ccI08D/. No assertions: the script records.
const fs = require('fs');
const path = require('path');
const {forEachApp, launch, signIn, signOut, screen, shot, record, loc, note, idle, tag, outFile, outDir, sql} = require('../../../probe');

const T = 30_000;
const RUN = process.env.PROBE_RUN || 'r0';
const DEFAULT = ['seed', 'open', 'vprep', 'vread', 'wprep', 'wread', 'nprep', 'nread', 'leave', 'rtl', 'opsxml', 'off', 'omp'];
const PHASES = (process.env.PHASES || DEFAULT.join(',')).split(',');
const on = (p) => PHASES.includes(p);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 1500) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const log = (...a) => console.log('[i08d]', ...a);
const NDATE = '2026-11-20';

// A reader page (PDF or HTML) as data, with the direction facts.
const READER = () => {
    const f = (s) => (s || '').replace(/\s+/g, ' ').trim();
    const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return {x: Math.round(b.x), w: Math.round(b.width), y: Math.round(b.y), h: Math.round(b.height)}; };
    const h = document.querySelector('header.header_view, header.header_viewable_file'); // OMP's book file view: header_viewable_file
    const ret = h && h.querySelector('a.return');
    const ti = h && h.querySelector('a.title, span.title');
    const dl = h && h.querySelector('a.download');
    const notice = document.querySelector('.galley_view_notice_message');
    const ifr = document.querySelector('.galley_view iframe');
    const arrowGlyph = ret ? getComputedStyle(ret, '::before').content : null;
    return {
        title: document.title, lang: document.documentElement.getAttribute('lang'), htmlDir: document.documentElement.getAttribute('dir'),
        bodyDir: document.body.getAttribute('dir'), bodyDirection: getComputedStyle(document.body).direction,
        header: h ? {rect: r(h), direction: getComputedStyle(h).direction, text: f(h.innerText)} : null,
        ret: ret ? {srText: f(ret.querySelector('.pkp_screen_reader')?.textContent), href: ret.getAttribute('href'), rect: r(ret), glyph: arrowGlyph} : null,
        titleLink: ti ? {t: f(ti.innerText), href: ti.getAttribute('href'), rect: r(ti), textAlign: getComputedStyle(ti).textAlign} : null,
        download: dl ? {label: f(dl.querySelector('.label')?.innerText), srText: f(dl.querySelector('.pkp_screen_reader')?.textContent), href: dl.getAttribute('href'), rect: r(dl)} : null,
        notice: notice ? {t: f(notice.innerText), direction: getComputedStyle(notice).direction, textAlign: getComputedStyle(notice).textAlign, links: [...notice.querySelectorAll('a')].map((a) => ({t: f(a.innerText), h: a.getAttribute('href')}))} : null,
        iframe: ifr ? {title: ifr.getAttribute('title'), src: (ifr.getAttribute('src') || '').replace(/^https?:\/\/[^/]+/, '').slice(0, 200), name: ifr.getAttribute('name')} : null,
        viewport: innerWidth,
    };
};
// The landing page's galley links and direction facts.
const LANDING = () => {
    const f = (s) => (s || '').replace(/\s+/g, ' ').trim();
    const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return {x: Math.round(b.x), w: Math.round(b.width)}; };
    return {
        title: document.title, lang: document.documentElement.getAttribute('lang'), htmlDir: document.documentElement.getAttribute('dir'),
        bodyDir: document.body.getAttribute('dir'), bodyDirection: getComputedStyle(document.body).direction,
        h1: [...document.querySelectorAll('h1')].map((x) => f(x.innerText)),
        notices: [...document.querySelectorAll('.cmp_notification')].map((n) => f(n.innerText)),
        main: r(document.querySelector('.pkp_structure_main')), siteName: r(document.querySelector('.pkp_site_name')),
        galleyLinks: [...document.querySelectorAll('a.obj_galley_link')].map((a) => ({t: f(a.innerText), h: (a.getAttribute('href') || '').replace(/^https?:\/\/[^/]+/, ''), cls: a.className, rect: r(a)})),
        versions: [...document.querySelectorAll('.item.published .versions li, .versions li')].map((li) => ({t: f(li.innerText), a: (li.querySelector('a')?.getAttribute('href') || '').replace(/^https?:\/\/[^/]+/, '') || null})),
    };
};

forEachApp(async (app) => {
    const isOJS = app.name === 'ojs', isOPS = app.name === 'ops', isOMP = app.name === 'omp';
    const sf = outFile('i08d-state.json');
    const S = fs.existsSync(sf) ? JSON.parse(fs.readFileSync(sf, 'utf8')) : {};
    const save = () => fs.writeFileSync(sf, JSON.stringify(S, null, 1));
    const fact = (k, v) => { record('i08d-facts', {[k]: v}, {merge: true}); log(`[${app.name} ${RUN} ${k}]`, flat(JSON.stringify(v), 3000)); };
    const PDF = isOPS ? 'preprint.pdf' : 'article.pdf';
    const HTML = isOPS ? 'preprint.html' : 'article.html';
    const TXT = isOPS ? 'not-an-image.txt' : 'notes.md';
    const view = isOPS ? 'preprint' : 'article';
    const strip = (u) => String(u || '').replace(/^https?:\/\/[^/]+/, '');
    const pageOf = (ctx, id, rest = '', l = 'en') => `/index.php/${ctx}/${l}/${isOMP ? 'catalog/book' : `${view}/view`}/${id}${rest}`;
    const wfUrl = (ctx, sid, key) => app.url(`/index.php/${ctx}/en/dashboard/editorial?workflowSubmissionId=${sid}${key ? `&workflowMenuKey=${key}` : ''}`);
    const installed = () => sql(app, 'select installed_locales || \' \' || supported_locales from site');

    // ------------------------------------------------------------------ seed (no browser)
    if (on('seed') && !S.seeded) {
        const site = installed();
        if (!/"ar"/.test(site)) { log('Arabic is not installed on the site: run PHASES=install first', site); return; }
        const t = tag('u13i08d');
        S.t = t;
        const users = [{username: `${t}mg`, roles: ['manager'], givenName: 'Mira', familyName: 'Manager'},
            {username: `${t}au`, roles: ['author'], givenName: 'Ari', familyName: 'Author'}];
        const spec = {tag: t, users, context: {name: `U13 I08D ${t}`, acronym: 'IEDD', contactName: 'I08D Contact', contactEmail: `${t}c@mail.test`, supportedLocales: ['en', 'ar']}};
        if (isOJS) spec.issues = [{volume: 1, number: 1, year: 2026, published: true}];
        const c = await app.api.createContext(spec);
        S.ctx = c.path || t; S.mg = `${t}mg`; S.au = `${t}au`;
        save();
        const inIssue = isOJS ? {issue: {volume: 1, number: 1, year: 2026}} : {};
        const sub = async (key, extra) => {
            const r = await app.api.createSubmission({tag: `${t}${key}`, context: S.ctx, submitter: S.au, title: `I08D ${key} Quokka ${t}`, ...extra});
            return {id: r.submissionId, pub: r.publicationId, galleys: r.galleys || [], formats: r.publicationFormats || []};
        };
        if (isOMP) {
            S.B = await sub('b', {decisions: ['skipExternalReview', 'sendToProduction'], published: true, publicationFormats: [{name: 'PDF', file: 'article.pdf'}]});
        } else {
            const og = [{label: 'PDF', file: PDF}, {label: 'HTML', file: HTML}, {label: 'Text', file: TXT}, {label: 'Remote', urlRemote: app.url(`/index.php/${S.ctx}/en/about`)}];
            if (isOJS) og.push({label: 'XML', file: 'article.xml'});
            S.O = await sub('o', {published: true, ...inIssue, galleys: og});
            S.V = await sub('v', {published: true, ...inIssue, galleys: [{label: 'PDF', file: PDF}, {label: 'HTML', file: HTML}]});
            S.N = await sub('n', {published: true, ...inIssue, galleys: [{label: 'PDF', file: PDF}, {label: 'HTML', file: HTML}]});
        }
        S.siteAtSeed = site;
        S.ctxLocales = sql(app, `select setting_value from ${app.contextTables.settings} s join ${app.contextTables.table} c on c.${app.contextTables.id} = s.${app.contextTables.id} where c.path = '${S.ctx}' and s.setting_name in ('supportedLocales')`);
        S.seeded = true;
        save();
        fact('seed', S);
    }
    if (!S.seeded && !on('install') && !on('cleanup')) { log('no state; run seed first'); return; }

    // ------------------------------------------------------------------ browser and helpers
    const {page, close} = await launch(app);
    const jsDialogs = [];
    page.on('dialog', (d) => {
        jsDialogs.push({at: Date.now(), type: d.type(), message: flat(d.message(), 300), url: strip(page.url())});
        d.accept().catch(() => {});
    });
    const dialogsSince = (s) => jsDialogs.filter((d) => d.at >= s);
    const fileTraffic = [];
    page.on('response', (r) => {
        if (!/\/(download|view)\//.test(r.url())) return;
        fileTraffic.push({at: Date.now(), url: strip(r.url()), status: r.status(), type: r.headers()['content-type'] || null, disposition: r.headers()['content-disposition'] || null, location: r.headers().location || null,
            frame: r.frame() === page.mainFrame() ? 'main' : 'frame'});
    });
    const trafficSince = (s) => fileTraffic.filter((x) => x.at >= s);
    const consoleMsgs = [];
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) consoleMsgs.push({at: Date.now(), type: m.type(), t: flat(m.text(), 300)}); });
    page.on('pageerror', (e) => consoleMsgs.push({at: Date.now(), type: 'pageerror', t: flat(e.message, 300)}));
    const consoleSince = (s) => consoleMsgs.filter((x) => x.at >= s);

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

    // Press a link as a person does: what opens or what downloads, and where the browser is afterwards.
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
            out.downloadUrl = strip(r.d.url());
            const p = await r.d.path().catch(() => null);
            if (p) { const b = fs.readFileSync(p); out.bytes = b.length; out.head = b.slice(0, 8).toString('latin1'); }
            await sleep(800);
        } else if (r && r.nav) {
            out.kind = 'navigation';
            await idle(page).catch(() => {});
            await sleep(500);
        } else out.kind = 'nothing';
        out.after = strip(page.url());
        out.title = await page.title().catch(() => null);
        out.traffic = trafficSince(t0);
        out.console = consoleSince(t0);
        out.dialogs = dialogsSince(t0);
        await snap(name, {press: out});
        return out;
    }
    // A reader page, and inside it the pdf.js viewer or the HTML frame.
    async function reader(name) {
        const t0 = Date.now();
        await idle(page).catch(() => {});
        const d = await page.evaluate(READER).catch((e) => ({err: String(e.message).slice(0, 200)}));
        const pf = page.frames().find((x) => /pdf\.js\/web\/viewer\.html/.test(x.url()));
        if (pf) {
            let st = null;
            const until = Date.now() + 20000;
            while (Date.now() < until) {
                st = await pf.evaluate(() => {
                    const a = window.PDFViewerApplication;
                    return {pages: a && a.pagesCount, doc: !!(a && a.pdfDocument), rendered: document.querySelectorAll('#viewer .page canvas').length};
                }).catch((e) => ({err: String(e.message).slice(0, 120)}));
                if (st && st.doc) st.length = await pf.evaluate(async () => {
                    try { return (await window.PDFViewerApplication.pdfDocument.getDownloadInfo()).length; } catch (e) { return null; }
                }).catch((e) => ({err: String(e.message).slice(0, 120)}));
                if (st && (st.pages > 0 || st.err)) break;
                await sleep(500);
            }
            await sleep(800);
            d.pdfjs = {...st, ...(await pf.evaluate(() => {
                const v = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
                const tb = document.querySelector('#toolbarContainer');
                const btns = [...document.querySelectorAll('#toolbarContainer button, #toolbarContainer input')].filter(v)
                    .map((b) => ({id: b.id, label: b.getAttribute('aria-label') || b.title || '', x: Math.round(b.getBoundingClientRect().x)}));
                return {htmlDir: document.documentElement.getAttribute('dir'), htmlLang: document.documentElement.getAttribute('lang'),
                    toolbarDirection: tb ? getComputedStyle(tb).direction : null, buttons: btns,
                    text: (document.querySelector('#viewer')?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 200)};
            }).catch((e) => ({err2: String(e.message).slice(0, 120)})))};
            d.pdfjs.frameUrl = strip(pf.url()).slice(0, 240);
        }
        const hf = page.frames().find((x) => x.name() === 'htmlFrame');
        if (hf) {
            await hf.waitForLoadState('load', {timeout: 15000}).catch(() => {});
            d.htmlFrame = {url: strip(hf.url()), text: flat(await hf.locator('body').innerText().catch(() => ''), 300),
                dir: await hf.evaluate(() => ({htmlDir: document.documentElement.getAttribute('dir'), bodyDirection: document.body ? getComputedStyle(document.body).direction : null})).catch(() => null)};
        }
        d.traffic = trafficSince(t0 - 20000);
        d.console = consoleSince(t0 - 20000);
        await snap(name, {reader: d});
        return d;
    }
    // A reader reached by pressing a link: its read, then its "Download", arrow and title, each pressed alone.
    async function readerFull(openLink, pre, {skipDownload} = {}) {
        const out = {};
        const back = page.url();
        out.open = await press(openLink, `${pre}-a-open`);
        if (out.open.kind !== 'navigation') return out;
        const readerUrl = page.url();
        out.reader = await reader(`${pre}-b-reader`);
        await loc(page, `${pre}: reader page return arrow header.header_view a.return`, page.locator('header.header_view a.return, header.header_viewable_file a.return'));
        await loc(page, `${pre}: reader page title link header.header_view a.title`, page.locator('header.header_view a.title'));
        if (out.reader.download && !skipDownload) {
            await loc(page, `${pre}: PDF reader "Download" header.header_view a.download`, page.locator('header.header_view a.download, header.header_viewable_file a.download'));
            out.download = await press(page.locator('header.header_view a.download, header.header_viewable_file a.download'), `${pre}-c-download`);
            if (strip(page.url()) !== strip(readerUrl)) { await page.goto(readerUrl); await idle(page); }
        }
        out.returnArrow = await press(page.locator('header.header_view a.return, header.header_viewable_file a.return'), `${pre}-d-return`);
        await page.goto(readerUrl); await idle(page);
        out.titleLink = await press(page.locator('header.header_view a.title'), `${pre}-e-title`);
        await page.goto(back); await idle(page);
        return out;
    }
    async function landing(url, name) {
        await page.goto(app.url(url)); await idle(page); await sleep(300);
        const d = await page.evaluate(LANDING);
        await snap(name, {landing: d});
        return d;
    }
    const linkByHref = (h) => page.locator(`a.obj_galley_link[href$="${h.replace(/^.*\/index\.php/, '/index.php')}"]`).first();
    const linkByLabel = (label) => page.locator('a.obj_galley_link').filter({hasText: new RegExp(`^\\s*${label}(\\s*\\(.*\\))?\\s*$`)}).first();

    // --- workflow helpers (K2's, as driven there)
    async function fillVersionDetailsIfPresent(scope) {
        for (const [sel, val] of [['select[name="versionStage"]', 'VoR'], ['select[name="versionIsMinor"]', 'false']]) {
            const el = scope.locator(sel);
            if (await el.isVisible().catch(() => false)) {
                if (!(await el.inputValue().catch(() => ''))) await el.selectOption(val).catch(() => {});
            }
        }
    }
    async function publishNow(name) {
        const s = {};
        const waitPublish = () => page.waitForResponse((r) => /\/publications\/\d+\/publish/.test(r.url()) && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
        if (isOJS) {
            const button = page.locator('[data-cy="workflow-controls-right"]').getByRole('button', {name: /^(Schedule For Publication|Publish)$/});
            await button.waitFor({state: 'visible', timeout: T});
            await sleep(800);
            await button.click();
            const panel = page.locator('[data-cy="active-modal"]').filter({hasText: 'Review Publishing Details'}).last();
            const confirm = page.getByRole('dialog').filter({hasText: 'Are you sure you want to publish this?'});
            const which = () => Promise.race([
                panel.locator('select[name="versionStage"]').waitFor({state: 'visible', timeout: 15_000}).then(() => 'panel'),
                confirm.waitFor({state: 'visible', timeout: 15_000}).then(() => 'confirm'),
            ]).catch(() => null);
            let opened = await which();
            if (!opened) { await button.click({timeout: 5_000}).catch(() => {}); opened = await which(); }
            s.opened = opened;
            await idle(page);
            if (opened !== 'confirm') {
                await fillVersionDetailsIfPresent(panel);
                s.panel = flat(await panel.innerText().catch(() => ''), 600);
                await panel.getByRole('button', {name: 'Confirm', exact: true}).click();
                await confirm.waitFor({state: 'visible', timeout: T});
            }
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
        const link = page.getByRole('link', {name: 'Create New Version', exact: true}).last(); // the side menu's entry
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
    const wf = () => page.locator('[role="dialog"]:visible').first();
    async function openEntry(ctx, sid, pub, name) {
        await page.goto(wfUrl(ctx, sid, `publication_${pub}_titleAbstract`)); await idle(page); await sleep(800);
        if (name !== 'Title & Abstract') {
            const l = page.getByRole('link', {name, exact: true}).last();
            await l.waitFor({state: 'visible', timeout: T});
            await l.click();
            await idle(page); await sleep(800);
        }
        const start = Date.now();
        while (Date.now() - start < 20_000 && !(await wf().getByRole('button', {name: 'Save', exact: true}).count())) await sleep(250);
        await idle(page);
    }
    async function pressSave() {
        const button = wf().getByRole('button', {name: 'Save', exact: true}).last();
        const r = page.waitForResponse((x) => /\/publications\/\d+/.test(x.url()) && ['POST', 'PUT'].includes(x.request().method()), {timeout: T}).catch(() => null);
        await button.click();
        const resp = await r;
        await page.locator('[role="status"]:has-text("Saved")').first().waitFor({state: 'visible', timeout: 15_000}).catch(() => {});
        await sleep(400);
        return {status: resp ? resp.status() : null, errors: await page.locator('.pkpFieldError').allInnerTexts().catch(() => [])};
    }
    async function typeRich(idPrefix, text) {
        const iframe = page.locator(`iframe[id^="${idPrefix}"]`).first();
        if (!(await iframe.count())) return {typed: false};
        const id = (await iframe.getAttribute('id')).replace(/_ifr$/, '');
        await page.waitForFunction((i) => !!(window.tinymce && window.tinymce.get(i) && window.tinymce.get(i).initialized), id, {timeout: T}).catch(() => {});
        await page.frameLocator(`#${id}_ifr`).locator('body').click();
        await page.keyboard.press('ControlOrMeta+End');
        await page.keyboard.type(text);
        await sleep(300);
        return {typed: true, after: await page.evaluate((i) => window.tinymce.get(i).getContent(), id).catch(() => null)};
    }
    // Settings › Website › Plugins
    const pluginRow = (id) => page.locator(`#pluginGridContainer tr.gridRow[id$="-row-${id}"]`);
    async function gotoPlugins(ctx) {
        await page.goto(app.url(`/index.php/${ctx}/en/management/settings/website`));
        await idle(page);
        await page.getByRole('tab', {name: 'Plugins', exact: true}).first().click();
        await page.locator('#pluginGridContainer tr.gridRow').first().waitFor({timeout: T});
        await idle(page); await sleep(400);
    }
    async function pluginRead(ids) {
        const o = {};
        for (const id of ids) {
            const row = pluginRow(id);
            o[id] = (await row.count()) ? {text: flat(await row.innerText(), 160), checked: await row.getByRole('checkbox').first().isChecked().catch(() => null)} : null;
        }
        return o;
    }
    async function setPlugin(id, want) {
        const box = pluginRow(id).getByRole('checkbox').first();
        const out = {before: await box.isChecked(), want};
        if (out.before === want) return out;
        const t0 = Date.now();
        const w = page.waitForResponse((r) => /settings-plugin-grid\/(enable|disable)/.test(r.url()), {timeout: T}).catch(() => null);
        await box.click({noWaitAfter: true});
        await sleep(700);
        const dlg = page.locator('[role="dialog"]:visible');
        if (await dlg.count()) {
            out.confirm = flat(await dlg.last().innerText().catch(() => null), 300);
            const ok = dlg.last().getByRole('button', {name: /^(OK|Yes)$/}).first();
            if (await ok.count()) await ok.click();
        }
        const resp = await w;
        out.status = resp ? resp.status() : null;
        await sleep(1200); await idle(page);
        out.after = await pluginRow(id).getByRole('checkbox').first().isChecked().catch(() => null);
        const s = await screen(page).catch(() => ({}));
        out.notices = s.notices;
        out.dialogs = dialogsSince(t0);
        return out;
    }
    // Site and context language grids (U46 I07E's)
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
            if (!out.rowsBefore.some((r) => r.startsWith('ar:'))) {
                await page.locator('#languageGridContainer .header a').filter({hasText: 'Install Locale'}).first().click();
                const f = page.locator('form#installLanguageForm').first();
                await f.waitFor({timeout: T});
                await idle(page);
                const box = f.locator('input[type=checkbox][value="ar"]').first();
                out.arOffered = await box.count();
                await box.check();
                await snap('install-window');
                const w = page.waitForResponse((r) => /save-install-locale|saveInstallLocale/.test(r.url()), {timeout: 300_000}).catch(() => null);
                await f.getByRole('button', {name: 'Save', exact: true}).first().click();
                const r = await w;
                out.installStatus = r ? r.status() : null;
                await idle(page);
                const s = await snap('install-done');
                out.notices = s.notices;
                await landSite();
                out.rowsAfter = await siteRows();
            }
            out.siteAfter = installed();
            fact('install', out);
        });

        // ============================================================ open: Rule 11, Rule 12's first sentence (visitor, English)
        if (on('open') && !isOMP) await sect('open', async () => {
            const out = {};
            await visitor();
            const land = async () => { await page.goto(app.url(pageOf(S.ctx, S.O.id))); await idle(page); };
            out.landing = await landing(pageOf(S.ctx, S.O.id), 'op-01-landing');
            await loc(page, 'Article page: galley link "PDF" a.obj_galley_link', linkByLabel('PDF'));
            await land();
            out.pdf = await readerFull(linkByLabel('PDF'), 'op-02-pdf');
            await land();
            out.html = isOJS ? await readerFull(linkByLabel('HTML'), 'op-03-html') : {open: await press(linkByLabel('HTML'), 'op-03-html-a-open')};
            for (const k of ['Text', 'Remote', ...(isOJS ? ['XML'] : [])]) {
                await land();
                out[k] = await press(linkByLabel(k), `op-04-${k.toLowerCase()}`);
                if (k === 'XML' && out[k].kind === 'navigation') {
                    await sleep(3000);
                    out.xmlLens = {title: await page.title(), text: flat(await page.locator('body').innerText().catch(() => ''), 400), console: consoleSince(Date.now() - 30000)};
                    await snap('op-05-xml-lens', {lens: out.xmlLens});
                }
            }
            fact('open', out);
        });

        // ============================================================ vprep: V's second version, published
        if (on('vprep') && !isOMP && !S.V2) await sect('vprep', async () => {
            const o = {};
            await as(S.mg, S.ctx);
            await page.goto(wfUrl(S.ctx, S.V.id, `publication_${S.V.pub}_titleAbstract`)); await idle(page); await sleep(800);
            o.version = await createNewVersion('vp-01-create');
            const np = o.version.newPub;
            if (np) {
                await openEntry(S.ctx, S.V.id, np, 'Title & Abstract');
                o.title = await typeRich('titleAbstract-title-control-en', ' second');
                o.titleSave = await pressSave();
                await page.goto(wfUrl(S.ctx, S.V.id, `publication_${np}_titleAbstract`)); await idle(page); await sleep(800);
                o.publish = await publishNow('vp-02-published');
                S.V2 = np; save();
            }
            fact('vprep', o);
        });

        // ============================================================ vread: Rule 12 (visitor)
        if (on('vread') && !isOMP && S.V2) await sect('vread', async () => {
            const o = {};
            await visitor();
            o.current = await landing(pageOf(S.ctx, S.V.id), 'vr-01-current');
            const olderUrl = pageOf(S.ctx, S.V.id, `/version/${S.V.pub}`);
            o.older = await landing(olderUrl, 'vr-02-older-page');
            await page.goto(app.url(olderUrl)); await idle(page);
            o.pdf = await readerFull(linkByLabel('PDF'), 'vr-03-older-pdf');
            await page.goto(app.url(olderUrl)); await idle(page);
            o.html = isOJS ? await readerFull(linkByLabel('HTML'), 'vr-04-older-html') : {open: await press(linkByLabel('HTML'), 'vr-04-older-html-a-open')};
            // the current version's PDF, the document's control
            await page.goto(app.url(pageOf(S.ctx, S.V.id))); await idle(page);
            o.currentPdf = await press(linkByLabel('PDF'), 'vr-05-current-pdf');
            o.currentPdfReader = await reader('vr-05b-current-pdf-reader');
            fact('vread', o);
        });

        // ============================================================ wprep: W's second version with its PDF changed, published
        if (on('wprep') && !isOMP && !S.W2) await sect('wprep', async () => {
            const o = {};
            if (!S.W) {
                const r = await app.api.createSubmission({tag: `${S.t}w`, context: S.ctx, submitter: S.au, title: `I08D w Quokka ${S.t}`, published: true,
                    ...(isOJS ? {issue: {volume: 1, number: 1, year: 2026}} : {}), galleys: [{label: 'PDF', file: PDF}]});
                S.W = {id: r.submissionId, pub: r.publicationId, galleys: r.galleys || []}; save();
            }
            await as(S.mg, S.ctx);
            if (!S.W2pub) {
                await page.goto(wfUrl(S.ctx, S.W.id, `publication_${S.W.pub}_titleAbstract`)); await idle(page); await sleep(800);
                o.version = await createNewVersion('wp-01-create');
                if (o.version.newPub) { S.W2pub = o.version.newPub; save(); }
            }
            if (S.W2pub) {
                const {WorkflowPage} = require('../../../pages/WorkflowPage.js');
                const {GalleyManager} = require('../../../pages/GalleysPages.js');
                const frame = new WorkflowPage(page, S.ctx, isOPS ? {labels: {publicationGroup: 'Preprint'}} : {});
                const gm = new GalleyManager(page, frame);
                await gm.open(S.W.id, S.W2pub);
                await gm.openChangeFile('PDF');
                await snap('wp-02-changefile');
                await gm.uploadInWizard({file: path.resolve(__dirname, '../../../../../apps', app.name, 'playwright/fixtures/files/replacement.pdf'), name: 'replacement.pdf'});
                await idle(page);
                await snap('wp-03-after-change');
                o.rows = sql(app, `select g.publication_id || '|' || g.galley_id || '|' || g.submission_file_id || '|' || sf.file_id from publication_galleys g join submission_files sf on sf.submission_file_id = g.submission_file_id where g.publication_id in (${S.W.pub}, ${S.W2pub}) order by 1`).split('\n');
                await page.goto(wfUrl(S.ctx, S.W.id, `publication_${S.W2pub}_titleAbstract`)); await idle(page); await sleep(800);
                o.publish = await publishNow('wp-04-published');
                S.W2 = S.W2pub; save();
            }
            fact('wprep', o);
        });

        // ============================================================ wread: Rule 12, the older version's own document (visitor)
        if (on('wread') && !isOMP && S.W2) await sect('wread', async () => {
            const o = {};
            await visitor();
            const olderUrl = pageOf(S.ctx, S.W.id, `/version/${S.W.pub}`);
            o.older = await landing(olderUrl, 'wr-01-older-page');
            await page.goto(app.url(olderUrl)); await idle(page);
            o.olderPdf = await readerFull(linkByLabel('PDF'), 'wr-02-older-pdf');
            o.current = await landing(pageOf(S.ctx, S.W.id), 'wr-03-current-page');
            await page.goto(app.url(pageOf(S.ctx, S.W.id))); await idle(page);
            o.currentPdf = await readerFull(linkByLabel('PDF'), 'wr-04-current-pdf');
            fact('wread', o);
        });

        // ============================================================ nprep: N's new version, unpublished
        if (on('nprep') && !isOMP && !S.N2) await sect('nprep', async () => {
            const o = {};
            await as(S.mg, S.ctx);
            await page.goto(wfUrl(S.ctx, S.N.id, `publication_${S.N.pub}_titleAbstract`)); await idle(page); await sleep(800);
            o.version = await createNewVersion('np-01-create');
            if (o.version.newPub) { S.N2 = o.version.newPub; save(); }
            o.n2 = {status: sql(app, `select status, date_published from publications where publication_id = ${S.N2}`)};
            fact('nprep', o);
        });

        // ============================================================ nread: Rule 12a (manager, the preview)
        if (on('nread') && !isOMP && S.N2) await sect('nread', async () => {
            const o = {};
            await as(S.mg, S.ctx);
            const previewRead = async (pre) => {
                const r = {};
                await page.goto(wfUrl(S.ctx, S.N.id, `publication_${S.N2}_titleAbstract`)); await idle(page); await sleep(1200);
                const prev = page.locator('[data-cy="workflow-controls-right"]').getByRole('button', {name: 'Preview', exact: true});
                r.previewOffered = await prev.isVisible().catch(() => false);
                if (!r.previewOffered) { await snap(`${pre}-00-no-preview`); return r; }
                await loc(page, 'Workflow (new version): header "Preview" button', prev);
                const popup = page.context().waitForEvent('page', {timeout: 8000}).catch(() => null);
                await prev.click();
                const np = await popup;
                if (np) { r.openedInNewTab = true; r.previewUrl = strip(np.url()); await np.close(); await page.goto(np.url()); } else {
                    await page.waitForURL(/\/view\//, {timeout: T, waitUntil: 'commit'}).catch(() => {});
                }
                await idle(page);
                r.previewUrl = strip(page.url());
                r.preview = await page.evaluate(LANDING);
                await snap(`${pre}-01-preview`, {landing: r.preview});
                const pUrl = page.url();
                r.pdf = await press(linkByLabel('PDF'), `${pre}-02-pdf-open`);
                if (r.pdf.kind === 'navigation') r.pdfReader = await reader(`${pre}-02b-pdf-reader`);
                if (isOJS) {
                    await page.goto(pUrl); await idle(page);
                    r.html = await press(linkByLabel('HTML'), `${pre}-03-html-open`);
                    if (r.html.kind === 'navigation') r.htmlReader = await reader(`${pre}-03b-html-reader`);
                }
                return r;
            };
            o.undated = await previewRead('nr-a');
            o.storedBefore = sql(app, `select status, date_published from publications where publication_id = ${S.N2}`);
            // the version's "Publication Date"
            const entry = isOPS ? 'Preprint entry' : 'Publication Settings';
            await openEntry(S.ctx, S.N.id, S.N2, entry);
            const date = page.locator('input[name="datePublished"]').first();
            o.dateBoxCount = await date.count();
            await snap('nr-b-01-settings-before', {dateBoxCount: o.dateBoxCount});
            if (o.dateBoxCount) {
                await loc(page, `${entry} page: "Date Published" input[name="datePublished"]`, date);
                o.dateBefore = await date.inputValue().catch(() => null);
                o.dateLabel = flat(await page.locator(`label[for="${await date.getAttribute('id')}"]`).innerText().catch(() => null), 120);
                await date.fill(NDATE);
                await date.press('Tab').catch(() => {});
                o.save = await pressSave();
                o.dateAfterSave = await date.inputValue().catch(() => null);
                await snap('nr-b-02-settings-saved', {save: o.save});
                await openEntry(S.ctx, S.N.id, S.N2, entry);
                o.dateAfterReload = await page.locator('input[name="datePublished"]').first().inputValue().catch(() => null);
                await snap('nr-b-03-settings-reloaded', {dateAfterReload: o.dateAfterReload});
                o.storedAfter = sql(app, `select status, date_published from publications where publication_id = ${S.N2}`);
                o.dated = await previewRead('nr-c');
            }
            fact('nread', o);
        });

        // ============================================================ leave: the date page left with a change unsaved
        if (on('leave') && !isOMP && S.N2) await sect('leave', async () => {
            const o = {};
            await as(S.mg, S.ctx);
            const entry = isOPS ? 'Preprint entry' : 'Publication Settings';
            await openEntry(S.ctx, S.N.id, S.N2, entry);
            const date = page.locator('input[name="datePublished"]').first();
            o.before = await date.inputValue().catch(() => null);
            await date.fill('2026-11-19');
            await date.press('Tab').catch(() => {});
            await sleep(400);
            const t0 = Date.now();
            await page.getByRole('link', {name: 'Title & Abstract', exact: true}).last().click();
            await sleep(1500); await idle(page);
            o.dialogs = dialogsSince(t0);
            o.vueDialog = flat(await page.locator('[role="dialog"]:visible').filter({hasText: /unsaved|changes|leave/i}).last().innerText().catch(() => null), 300);
            const s1 = await snap('lv-01-after-leave', {leave: o});
            o.url = strip(page.url()); o.notices = s1.notices;
            await openEntry(S.ctx, S.N.id, S.N2, entry);
            o.afterReopen = await page.locator('input[name="datePublished"]').first().inputValue().catch(() => null);
            o.stored = sql(app, `select status, date_published from publications where publication_id = ${S.N2}`);
            await snap('lv-02-reopened', {afterReopen: o.afterReopen});
            fact('leave', o);
        });

        // ============================================================ rtl: the incidental (visitor, /ar and /en)
        if (on('rtl')) await sect('rtl', async () => {
            const o = {site: installed()};
            await visitor();
            const id = isOMP ? S.B.id : S.O.id;
            for (const lc of ['ar', 'en']) {
                const r = {};
                const lp = pageOf(S.ctx, id, '', lc);
                r.landing = await landing(lp, `rtl-${lc}-01-landing`);
                const links = isOMP
                    ? await page.locator(`a[href*="/catalog/view/${id}/"]`).evaluateAll((els) => els.map((a) => ({t: a.innerText.replace(/\s+/g, ' ').trim(), h: a.getAttribute('href').replace(/^https?:\/\/[^/]+/, '')})))
                    : r.landing.galleyLinks;
                r.links = links;
                const pdfL = links.find((l) => /^PDF/.test(l.t));
                const htmlL = isOJS ? links.find((l) => /^HTML/.test(l.t)) : null;
                const byHref = (h) => page.locator(`a[href$="${h}"]`).first();
                if (pdfL) {
                    await page.goto(app.url(lp)); await idle(page);
                    r.pdfOpen = await press(byHref(pdfL.h), `rtl-${lc}-02-pdf-open`);
                    if (r.pdfOpen.kind === 'navigation') {
                        await sleep(1500);
                        const readerUrl = page.url();
                        r.pdf = await reader(`rtl-${lc}-03-pdf-reader`);
                        if (lc === 'ar') {
                            await loc(page, 'PDF reader page (Arabic): header bar "تنزيل" a.download', page.locator('header.header_view a.download, header.header_viewable_file a.download'));
                            r.pdfDownload = await press(page.locator('header.header_view a.download, header.header_viewable_file a.download'), `rtl-${lc}-04-pdf-download`);
                            if (page.url() !== readerUrl) { await page.goto(readerUrl); await idle(page); }
                            r.pdfReturn = await press(page.locator('header.header_view a.return, header.header_viewable_file a.return'), `rtl-${lc}-05-pdf-return`);
                            r.pdfReturnLanding = await page.evaluate(LANDING).catch(() => null);
                        }
                    }
                }
                if (htmlL) {
                    await page.goto(app.url(lp)); await idle(page);
                    r.htmlOpen = await press(byHref(htmlL.h), `rtl-${lc}-06-html-open`);
                    if (r.htmlOpen.kind === 'navigation') {
                        r.html = await reader(`rtl-${lc}-07-html-reader`);
                        if (lc === 'ar') {
                            r.htmlReturn = await press(page.locator('header.header_view a.return, header.header_viewable_file a.return'), `rtl-${lc}-08-html-return`);
                            r.htmlReturnLanding = await page.evaluate(LANDING).catch(() => null);
                        }
                    }
                }
                // an older version's PDF reader in this language (the notice)
                if (!isOMP && S.V2 && lc === 'ar') {
                    const olderUrl = pageOf(S.ctx, S.V.id, `/version/${S.V.pub}`, lc);
                    r.older = await landing(olderUrl, `rtl-${lc}-09-older-page`);
                    await page.goto(app.url(olderUrl)); await idle(page);
                    const ol = r.older.galleyLinks.find((l) => /^PDF/.test(l.t));
                    if (ol) {
                        r.olderPdfOpen = await press(page.locator(`a.obj_galley_link[href$="${ol.h}"]`).first(), `rtl-${lc}-10-older-pdf-open`);
                        if (r.olderPdfOpen.kind === 'navigation') r.olderPdf = await reader(`rtl-${lc}-11-older-pdf-reader`);
                    }
                    if (isOJS) {
                        const oh = r.older.galleyLinks.find((l) => /^HTML/.test(l.t));
                        await page.goto(app.url(olderUrl)); await idle(page);
                        if (oh) {
                            r.olderHtmlOpen = await press(page.locator(`a.obj_galley_link[href$="${oh.h}"]`).first(), `rtl-${lc}-12-older-html-open`);
                            if (r.olderHtmlOpen.kind === 'navigation') r.olderHtml = await reader(`rtl-${lc}-13-older-html-reader`);
                        }
                    }
                }
                o[lc] = r;
            }
            fact('rtl', o);
        });

        // ============================================================ opsxml: OPS, an XML galley uploaded on screen
        if (on('opsxml') && isOPS) await sect('opsxml', async () => {
            const o = {};
            if (!S.X) {
                const r = await app.api.createSubmission({tag: `${S.t}x`, context: S.ctx, submitter: S.au, title: `I08D x Quokka ${S.t}`});
                S.X = {id: r.submissionId, pub: r.publicationId}; save();
            }
            if (!S.xDone) {
                await as(S.mg, S.ctx);
                await page.goto(wfUrl(S.ctx, S.X.id, `publication_${S.X.pub}_galleys`)); await idle(page);
                const gm = page.locator('[data-cy="galley-manager"]').first();
                await gm.waitFor({state: 'visible', timeout: T});
                await page.getByRole('button', {name: 'Add galley', exact: true}).first().click();
                const form = page.locator('form[id$="GalleyForm"]:visible').last();
                await form.locator('input[name="label"]').waitFor({state: 'attached', timeout: T});
                await idle(page); await sleep(400);
                await form.locator('[name="label"]').fill('XML');
                await form.getByRole('button', {name: 'Save', exact: true}).last().click();
                await sleep(1200); await idle(page);
                const w = page.getByRole('dialog').filter({has: page.locator('div[id^="fileUploadWizard"]')}).last();
                await w.locator('input[type="file"]').waitFor({state: 'attached', timeout: T});
                await idle(page); await sleep(500);
                const g = w.locator('select[id^="genreId"]');
                if (await g.count() && await g.isVisible().catch(() => false)) await g.selectOption({label: 'Preprint Text'});
                await w.locator('input[type="file"]').setInputFiles(path.resolve(__dirname, '../../../../../apps/ojs/playwright/fixtures/files/article.xml'));
                const cont = () => w.getByRole('button', {name: 'Continue', exact: true});
                const until = Date.now() + 30000;
                while (Date.now() < until && !(await cont().isEnabled().catch(() => false))) await sleep(200);
                await cont().click(); await idle(page); await sleep(800);
                await cont().click().catch(() => {}); await idle(page); await sleep(800);
                const complete = w.getByRole('button', {name: 'Complete', exact: true});
                await complete.waitFor({timeout: 20000}).catch(() => {});
                await complete.click().catch(() => {});
                await w.waitFor({state: 'hidden', timeout: 30000}).catch(() => {});
                await idle(page);
                await snap('ox-01-galleys-after');
                await page.goto(wfUrl(S.ctx, S.X.id, `publication_${S.X.pub}_titleAbstract`)); await idle(page); await sleep(800);
                o.publish = await publishNow('ox-02-posted');
                S.xDone = true; save();
            }
            await visitor();
            o.landing = await landing(pageOf(S.ctx, S.X.id), 'ox-03-landing');
            await page.goto(app.url(pageOf(S.ctx, S.X.id))); await idle(page);
            o.press = await press(linkByLabel('XML'), 'ox-04-press-xml');
            fact('opsxml', o);
        });

        // ============================================================ off: Settings bullets 1-2
        if (on('off') && !isOMP) await sect('off', async () => {
            const o = {};
            const ids = ['pdfjsviewerplugin', 'htmlarticlegalleyplugin', 'lensgalleyplugin'];
            await as(S.mg, S.ctx);
            await gotoPlugins(S.ctx);
            o.fresh = await pluginRead(ids);
            await snap('off-01-plugins', {plugins: o.fresh});
            await loc(page, 'Settings › Website › Plugins: "PDF.JS PDF Viewer" row', pluginRow('pdfjsviewerplugin'));
            o.off = {};
            for (const id of ['pdfjsviewerplugin', ...(isOJS ? ['htmlarticlegalleyplugin'] : [])]) o.off[id] = await setPlugin(id, false);
            await snap('off-02-plugins-off', {off: o.off});
            await visitor();
            o.offPress = {};
            for (const l of ['PDF', 'HTML']) {
                await page.goto(app.url(pageOf(S.ctx, S.O.id))); await idle(page);
                o.offPress[l] = await press(linkByLabel(l), `off-03-off-press-${l}`);
            }
            await as(S.mg, S.ctx);
            await gotoPlugins(S.ctx);
            o.on = {};
            for (const id of ['pdfjsviewerplugin', ...(isOJS ? ['htmlarticlegalleyplugin'] : [])]) o.on[id] = await setPlugin(id, true);
            await snap('off-04-plugins-on-again', {on: o.on});
            await visitor();
            o.onPress = {};
            for (const l of ['PDF', ...(isOJS ? ['HTML'] : [])]) {
                await page.goto(app.url(pageOf(S.ctx, S.O.id))); await idle(page);
                o.onPress[l] = await press(linkByLabel(l), `off-05-on-press-${l}`);
            }
            fact('off', o);
        });

        // ============================================================ omp: the press's controls
        if (on('omp') && isOMP) await sect('omp', async () => {
            const o = {};
            await as(S.mg, S.ctx);
            await gotoPlugins(S.ctx);
            o.rows = await page.locator('#pluginGridContainer tr.gridRow').evaluateAll((trs) => trs.map((tr) => tr.id.replace(/^.*-row-/, ''))).catch(() => []);
            o.readers = await pluginRead(['pdfjsviewerplugin', 'htmlmonographfileplugin', 'htmlarticlegalleyplugin', 'lensgalleyplugin']);
            await snap('omp-01-plugins', {readers: o.readers});
            await visitor();
            o.landing = await landing(pageOf(S.ctx, S.B.id), 'omp-02-book');
            const l = page.locator(`a[href*="/catalog/view/${S.B.id}/"]`).first();
            o.press = await press(l, 'omp-03-press-pdf');
            if (o.press.kind === 'navigation') o.reader = await reader('omp-04-pdf-reader');
            fact('omp', o);
        });

        // ============================================================ cleanup (once): Arabic off every run's context, then off the site
        if (on('cleanup')) await sect('cleanup', async () => {
            const o = {contexts: {}};
            const dir = outDir();
            const files = fs.readdirSync(dir).filter((f) => new RegExp(`^i08d-state-.*-${app.name}\\.json$`).test(f) || f === `i08d-state-${app.name}.json`);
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
