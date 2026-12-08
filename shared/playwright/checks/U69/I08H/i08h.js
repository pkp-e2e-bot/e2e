// U69 claim check I08H (housekeeping 2026-12-08): the incidentals row "An HTML publication format's
// reader page, OMP main, signed out or in, on a site with no Site Name: the PHP log gains the same
// str_replace() 'Passing null' deprecation as U46 OJS4, from htmlMonographFile's HtmlGalleyHelper, on
// every read. The file renders." Plus every checklist line of the passages it bears on:
// Fields "The HTML view page" (spec lines 188-200), Rule 13 / 13a / 13b (lines 410-424) and
// Settings bullets 2 and 3 (lines 627-630); notes f, j, r, td13, td21, td26; register A10, A24, A25.
//
// Phases (PHASES=a,b picks; the default is every phase but sitename):
//   seed     OMP: scratch press A (mg Press manager, se Series editor (not assigned), au Author, rd
//            Reader) with five books: a1 published, media figure.png, formats HTML (article.html, Book
//            Manuscript), Web (article.html, Book Manuscript: the format-name axis of the tab), PDF
//            (article.pdf), SuppPdf (replacement.pdf, "Appendix"), Other (notes.md, Book Manuscript),
//            Supp (notes.md, "Appendix"), EPUB (an .epub uploaded on screen by mg and set "Open
//            Access"); a2 published, HTML press.html (only an "omp://press" link); a3 published, HTML
//            uploaded on screen holding "omp://monograph/{a2}" and "omp://press"; a4 published, HTML
//            uploaded on screen holding the plugin's placeholders {$siteTitle} {$pressTitle}
//            {$currentUrl} and an "omp://press" link; a5 never published (in production) with PDF and
//            HTML. Press B: b1 with PDF and HTML; mg unticks "PDF.js PDF Viewer" and "HTML Monograph
//            File" on screen.
//   html     per role (visitor, Reader, Press manager): a1's "HTML" pressed from the book's page: the
//            HTML view page (tab, bar, the arrow's name, no Download, the frame and its image), the
//            return arrow pressed alone, the title link pressed alone; a1's "Web" (tab); a2's file and
//            its "omp://press" link pressed inside the frame; a4's file (placeholders).
//   files    per role: a1's PDF, SuppPdf, Other, Supp, EPUB pressed from the book's page.
//   bm       a6 published with one PDF of the "Book Manuscript" component (seeded here: the API seed
//            without `genre` makes a1's "PDF" an "Appendix" file too), pressed per role.
//   off      per role: b1's PDF and HTML pressed (both plugins off).
//   ver      mg makes a second version of a1 on screen and retitles it (SQL, scratch data); its
//            preview's HTML and PDF pressed by mg, se and au (13b); a5's preview by mg and au (the
//            other end: never published); mg publishes v2; per role the older version's HTML (bar,
//            notice, the notice's link, the title link, the arrow) and PDF (notice).
//   a25      per role: a3's file and its two links pressed inside the frame.
//   csl      press A's plugin list as mg (the three plugins' boxes); a1's page signed out ("How to Cite").
//   sitename OMP, EXCLUSIVE lock (changes the site's "Site Name", put back in `finally`): the Site Name as
//            the install has it (empty), a1's HTML and a4's file read in a browser signed out and as rd;
//            the frame addresses replayed through index.php in the PHP CLI with E_ALL
//            (cli-request.php), signed out twice and in rd's session twice, the view page once; the
//            Site Name set (POST _test/site `title`), the same reads; put back as it was, one replay.
//   ctl      OJS, OPS (read-only controls, multi-app rule 4): a scratch context with a published HTML
//            galley and an "other file" galley (OJS notes.md, OPS preprint.docx): signed out, the HTML
//            galley's page (OJS: its bar) and the other galley pressed.
//
// Run (main, twice: PROBE_RUN=r1 then r2; OMP outlasts 600 s, so run detached):
//   PROBE_FEATURE=U69 PROBE_AGENT=ccI08H PROBE_RUN=r1 \
//     bin/app-lock.sh shared omp -- node bin/probe.js omp shared/playwright/checks/U69/I08H/i08h.js
//   PROBE_FEATURE=U69 PROBE_AGENT=ccI08H PROBE_RUN=r1 PHASES=sitename \
//     bin/app-lock.sh exclusive omp -- node bin/probe.js omp shared/playwright/checks/U69/I08H/i08h.js
//     (after the first command of the same PROBE_RUN: it reads that run's state file, i08h-state via outFile())
//   PROBE_FEATURE=U69 PROBE_AGENT=ccI08H PROBE_RUN=r1 PHASES=ctl ONLY=ojs,ops \
//     node bin/probe.js all shared/playwright/checks/U69/I08H/i08h.js
// Outputs: .reports/U69/ccI08H/: facts in `i08h-facts-<run>-<app>.json` (record, merged per phase),
// the state in `i08h-state-<run>-<app>.json` (outFile), snapshots and PNGs by name.
// The one other file: shared/playwright/checks/U01/I07A/cli-request.php (the U01 checker's helper,
// run by cliRequest()): the fleets' `php -S` keep the CLI php.ini's E_ALL & ~E_DEPRECATED, so a
// "Passing null" deprecation never reaches their log.
const fs = require('fs');
const path = require('path');
const {execFileSync, spawnSync} = require('child_process');
const {forEachApp, launch, signIn, signOut, screen, shot, record, loc, note, idle, tag, outFile, serverLog, sql} = require('../../../probe');

const PHASES = (process.env.PHASES || 'seed,html,files,bm,off,ver,a25,csl,ctl').split(',').map((s) => s.trim());
const on = (p) => PHASES.includes(p);
const RUN = process.env.PROBE_RUN || 'r0';
const T = 30_000;
const REPO = path.resolve(__dirname, '../../../../..');
const CLI = path.resolve(__dirname, '../../U01/I07A/cli-request.php');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 400) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
const rel = (u) => String(u || '').replace(/^https?:\/\/[^/]+/, '').replace(/^\/index\.php/, '');
const vis = '[role="dialog"]:visible';
const V1 = /A small HTML file/;

function fact(key, value) {
    record('i08h-facts', {[key]: value}, {merge: true});
    console.log(`[fact] ${key}: ${JSON.stringify(value).slice(0, 2500)}`);
}

// A minimal EPUB (a zip whose first entry is the uncompressed "mimetype"), as U69 S05's.
function makeEpub(file) {
    const py = `
import zipfile, sys
z = zipfile.ZipFile(sys.argv[1], 'w')
z.writestr(zipfile.ZipInfo('mimetype'), 'application/epub+zip', compress_type=zipfile.ZIP_STORED)
z.writestr('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>', compress_type=zipfile.ZIP_DEFLATED)
z.writestr('OEBPS/content.opf', '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">i08h</dc:identifier><dc:title>I08H</dc:title><dc:language>en</dc:language></metadata><manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c"/></spine></package>', compress_type=zipfile.ZIP_DEFLATED)
z.writestr('OEBPS/c.xhtml', '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>I08H</title></head><body><p>I08H epub.</p></body></html>', compress_type=zipfile.ZIP_DEFLATED)
z.close()
`;
    execFileSync('python3', ['-c', py, file]);
    return fs.statSync(file).size;
}

forEachApp(async (app) => {
    const isOMP = app.name === 'omp';
    if (!isOMP) {
        if (on('ctl')) await control(app);
        return;
    }
    const statePath = outFile('i08h-state.json');
    const S = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, 'utf8')) : {};
    const save = () => fs.writeFileSync(statePath, JSON.stringify(S, null, 1));
    const cUrl = (ctx, p = '') => app.url(`/index.php/${ctx}${p}`);
    const slog = serverLog(app);
    const dlog = serverLog(app, {match: /Deprecated|PHP |HtmlGalleyHelper|htmlMonographFile/});

    // ------------------------------------------------------------ seed (API part)
    if (on('seed') && !S.seeded) {
        const t = tag('u69i08h');
        S.t = t;
        const people = (p) => [
            {username: `${p}mg`, roles: ['manager'], givenName: 'Kim', familyName: 'Manager'},
            {username: `${p}se`, roles: ['sectionEditor'], givenName: 'Sam', familyName: 'Series'},
            {username: `${p}au`, roles: ['author'], givenName: 'Ada', familyName: 'Author'},
            {username: `${p}rd`, roles: ['reader'], givenName: 'Rae', familyName: 'Reader'},
        ];
        const f = (name, file, extra = {}) => ({name, file, genre: 'Book Manuscript', ...extra});
        const mk = async (k) => {
            const p = `${t}${k}`;
            const c = await app.api.createContext({tag: p, context: {name: {en: `I08H ${k} ${t}`}, contactName: 'Pat Contact', contactEmail: `${p}ct@mail.test`}, users: people(p)});
            S[k] = {path: c.path || p, mg: `${p}mg`, se: `${p}se`, au: `${p}au`, rd: `${p}rd`, subs: {}};
        };
        const book = async (k, s, extra) => {
            const r = await app.api.createSubmission({tag: `${S[k].path}${s}`, context: S[k].path, submitter: S[k].au, title: `I08H ${k}${s} book`, ...extra});
            S[k].subs[s] = {id: r.submissionId, pub: r.publicationId, formats: (r.publicationFormats || []).map((x) => ({name: x.name, id: x.id, submissionFileId: x.submissionFileId}))};
        };
        await mk('a');
        await book('a', '1', {published: true, mediaFiles: [{file: 'figure.png'}], publicationFormats: [
            f('HTML', 'article.html'), f('Web', 'article.html'), {name: 'PDF', file: 'article.pdf'}, {name: 'SuppPdf', file: 'replacement.pdf'},
            f('Other', 'notes.md'), {name: 'Supp', file: 'notes.md'}, {name: 'EPUB'}]});
        await book('a', '2', {published: true, publicationFormats: [f('HTML', 'press.html')]});
        await book('a', '3', {published: true, publicationFormats: [{name: 'HTML'}]});
        await book('a', '4', {published: true, publicationFormats: [{name: 'HTML'}]});
        await book('a', '5', {decisions: ['skipExternalReview', 'sendToProduction'], publicationFormats: [f('PDF', 'article.pdf'), f('HTML', 'article.html')]});
        await mk('b');
        await book('b', '1', {published: true, mediaFiles: [{file: 'figure.png'}], publicationFormats: [f('PDF', 'article.pdf'), f('HTML', 'article.html')]});
        S.seeded = true;
        save();
        note(`ccI08H [omp] ${RUN}: presses a ${S.a.path} (books ${JSON.stringify(S.a.subs)}), b ${S.b.path} (${JSON.stringify(S.b.subs)})`);
    }
    if (!S.seeded) { console.log('[i08h] no state for this PROBE_RUN: run the seed phase first'); return; }

    const {page, close} = await launch(app);
    page.setDefaultTimeout(60_000);
    page.setDefaultNavigationTimeout(120_000); // the slot's php -S is single-threaded and slow under a loaded VM
    const jsDialogs = [];
    page.on('dialog', async (d) => { jsDialogs.push({type: d.type(), message: d.message()}); await d.accept().catch(() => {}); });
    const resps = [];
    page.on('response', async (r) => {
        const u = r.url();
        if (!/catalog\/(view|download|book)|pdf\.js\/web\/viewer|\/login|\.css(\?|$)|figure\.png|\/index\.php\/[^/]+\/?(en\/?)?$/.test(u)) return;
        const h = r.headers();
        resps.push({at: Date.now(), status: r.status(), url: rel(u).slice(0, 220), frame: r.frame() === page.mainFrame() ? 'main' : 'sub',
            type: h['content-type'] || null, disposition: h['content-disposition'] || null});
    });
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push({at: Date.now(), msg: `pageerror: ${flat(e.message, 200)}`}));
    page.on('console', (m) => { if (m.type() === 'error') pageErrors.push({at: Date.now(), msg: `console: ${flat(m.text(), 200)}`}); });
    const since = (arr, t0) => arr.filter((x) => x.at >= t0).map(({at, ...x}) => x);

    async function snap(name, extra) {
        const s = await screen(page).catch((e) => ({url: page.url(), screenError: flat(e.message, 200)}));
        if (extra) Object.assign(s, extra);
        record(name, s);
        await shot(page, name).catch(() => {});
        return s;
    }
    const safe = async (label, fn) => {
        try { return await fn(); } catch (e) {
            const err = flat(String(e.message || e).split('\n')[0], 300);
            console.log(`[i08h ${label}] ERROR ${err}`);
            await snap(`err-${label.replace(/[^a-z0-9-]/gi, '-')}`).catch(() => {});
            return {error: err};
        }
    };
    let who = null;
    const as = async (user, ctx) => {
        if (user === null) { if (who !== null) await signOut(page).catch(() => {}); who = null; return; }
        if (who === `${user}@${ctx}`) return;
        // after a pressed download link the book page's "load" never comes back and the next
        // goto() waits for it (r1, r2: the login page timed out): leave the page first
        await page.goto('about:blank').catch(() => {});
        await signIn(page, user, {contextPath: ctx}).catch(async (e) => {
            console.log(`[i08h] signIn ${user} retried: ${flat(e.message, 120)}`);
            await sleep(3000);
            await signIn(page, user, {contextPath: ctx});
        });
        await idle(page);
        who = `${user}@${ctx}`;
    };
    const ROLES = (k) => [['visitor', null], ['reader', S[k].rd], ['manager', S[k].mg]];
    const settle = async () => { await idle(page).catch(() => {}); await page.waitForFunction(() => document.readyState === 'complete', null, {timeout: 10000}).catch(() => {}); await sleep(500); };

    async function bookPage(k, s, name, suffix = '') {
        const t0 = Date.now();
        const resp = await page.goto(cUrl(S[k].path, `/catalog/book/${S[k].subs[s].id}${suffix}`)).catch((e) => ({err: flat(e.message, 160)}));
        await settle();
        await snap(name);
        const links = await page.locator('.obj_monograph_full a[href*="/catalog/view/"]').evaluateAll((as) => as.map((a) => ({t: a.textContent.replace(/\s+/g, ' ').trim(), h: a.getAttribute('href')}))).catch(() => []);
        return {status: resp && resp.status ? resp.status() : resp, links: links.map((l) => ({t: l.t, h: rel(l.h)})), responses: since(resps, t0)};
    }
    const fmtOf = (k, s, name) => (S[k].subs[s].formats || []).find((x) => x.name === name) || {};
    const linkByFmt = (fmtId, fileId) => page.locator(`.obj_monograph_full a[href*="/${fmtId}/${fileId}"]`).first();

    // The view page as data: the bar, the notice, the frame and what it shows.
    async function viewPage() {
        const d = await page.evaluate(() => {
            const f = (s) => (s || '').replace(/\s+/g, ' ').trim();
            const h = document.querySelector('header.header_viewable_file');
            const ifr = document.querySelector('iframe');
            return {title: document.title, lang: document.documentElement.lang,
                bar: h ? [...h.children].map((e) => ({tag: e.tagName, cls: e.className, text: f(e.innerText), sr: f(e.querySelector('.pkp_screen_reader')?.textContent), href: (e.getAttribute('href') || '').replace(/^https?:\/\/[^/]+\/index\.php/, ''), download: e.hasAttribute('download'), title: e.getAttribute('title')})) : null,
                downloadLinks: [...document.querySelectorAll('a')].filter((a) => /download/i.test(a.className + ' ' + a.innerText)).length,
                notice: f(document.querySelector('.viewable_file_frame_notice')?.innerText) || null,
                noticeLinks: [...document.querySelectorAll('.viewable_file_frame_notice a')].map((a) => ({t: f(a.innerText), h: (a.getAttribute('href') || '').replace(/^https?:\/\/[^/]+\/index\.php/, '')})),
                frame: ifr ? {name: ifr.getAttribute('name'), title: ifr.getAttribute('title'), src: (ifr.getAttribute('src') || '').replace(/^https?:\/\/[^/]+\/index\.php/, ''),
                    rect: (() => { const r = ifr.getBoundingClientRect(); return {top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height)}; })(), vw: innerWidth, vh: innerHeight} : null,
                bodyOutside: f([...document.body.childNodes].filter((n) => n.nodeType === 1 && !n.matches('header, #htmlContainer, script, style')).map((n) => n.innerText || '').join(' ')).slice(0, 200)};
        }).catch((e) => ({error: flat(e.message, 200)}));
        d.barAria = await page.locator('header.header_viewable_file').ariaSnapshot().catch(() => null);
        d.frameContent = [];
        for (const fr of page.frames()) {
            if (fr === page.mainFrame()) continue;
            if (/viewer\.html/.test(fr.url())) {
                await fr.waitForFunction(() => window.PDFViewerApplication && (window.PDFViewerApplication.pdfDocument || !document.querySelector('#errorWrapper')?.hidden), null, {timeout: 12000}).catch(() => {});
                await sleep(800);
            }
            const c = await fr.evaluate(() => {
                const f = (s) => (s || '').replace(/\s+/g, ' ').trim();
                const a = window.PDFViewerApplication;
                return {url: location.href.replace(/^.*index\.php/, '').slice(0, 220), text: f(document.body && document.body.innerText).slice(0, 400),
                    pdfPages: a && a.pdfDocument ? a.pdfDocument.numPages : null,
                    links: [...document.querySelectorAll('a')].map((x) => ({id: x.id, t: f(x.textContent).slice(0, 60), h: (x.getAttribute('href') || '').replace(/^https?:\/\/[^/]+\/index\.php/, '').slice(0, 160)})).slice(0, 10),
                    imgs: [...document.querySelectorAll('img')].map((i) => ({src: (i.getAttribute('src') || '').replace(/^https?:\/\/[^/]+\/index\.php/, '').slice(0, 160), w: i.naturalWidth, complete: i.complete})),
                    css: [...document.querySelectorAll('link[rel=stylesheet]')].map((l) => (l.getAttribute('href') || '').replace(/^https?:\/\/[^/]+\/index\.php/, ''))};
            }).catch((e) => ({url: rel(fr.url()).slice(-160), error: flat(e.message, 160)}));
            d.frameContent.push(c);
        }
        return d;
    }
    const catchDownload = (ms, name) => page.waitForEvent('download', {timeout: ms}).then(async (d) => {
        const failure = await d.failure().catch((e) => String(e));
        let size = null;
        if (!failure) {
            const to = outFile(`dl-${name}-${d.suggestedFilename().replace(/[^A-Za-z0-9_.-]/g, '_')}`);
            await d.saveAs(to).catch(() => {});
            size = fs.existsSync(to) ? fs.statSync(to).size : null;
        }
        return {file: d.suggestedFilename(), url: rel(d.url()), failure, size};
    }).catch(() => null);
    // Press a link and record where it leads: a view page (with its frame), a download, or a page.
    async function press(locator, name, {waitMs = 3000} = {}) {
        const t0 = Date.now();
        const m0 = slog.mark();
        const n = await locator.count();
        if (!n) return {present: false};
        const r = {present: true, text: flat(await locator.innerText().catch(() => null), 120), href: rel(await locator.getAttribute('href').catch(() => null)), from: rel(page.url())};
        const dl = catchDownload(waitMs + 8000, name);
        await locator.click({noWaitAfter: true}).catch((e) => { r.clickErr = flat(e.message, 160); });
        await page.waitForLoadState('domcontentloaded', {timeout: 15000}).catch(() => {});
        await sleep(waitMs);
        await settle();
        r.download = await dl;
        r.landed = rel(page.url());
        r.docTitle = await page.title().catch(() => null);
        r.isView = await page.locator('header.header_viewable_file').count() > 0;
        if (r.isView) r.view = await viewPage();
        else r.h1 = flat(await page.locator('h1').first().innerText().catch(() => null), 120);
        r.notices = await page.locator('.cmp_notification').allInnerTexts().then((a) => a.map((x) => flat(x, 200))).catch(() => []);
        r.body = flat(await page.locator('body').innerText().catch(() => ''), 300);
        await sleep(500);
        r.responses = since(resps, t0);
        r.errors = since(pageErrors, t0);
        r.serverLog = slog.since(m0, {only: `/${S.a.path}`}).map((l) => flat(l, 400)).slice(0, 8);
        await snap(name, {press: r});
        r._snap = name;
        return r;
    }

    // ------------------------------------------------------------ on-screen seed helpers (as U69 S05)
    async function openWf(ctx, id, key) {
        await page.goto(cUrl(ctx, `/dashboard/editorial?workflowSubmissionId=${id}${key ? `&workflowMenuKey=${key}` : ''}`));
        await idle(page);
        await page.locator(vis).first().waitFor({timeout: T}).catch(() => {});
        await page.waitForFunction(() => !document.body.innerText.includes('Loading'), null, {timeout: 15000}).catch(() => {});
        await idle(page);
        await sleep(600);
    }
    const wf = () => page.locator(vis).first();
    const top = () => page.locator(vis).last();
    const grid = () => wf().locator('[id^="component-grid-catalogentry-publicationformatgrid"]').first();
    const cat = (label) => grid().locator('tbody.category_grid_body').filter({has: page.locator('span.label', {hasText: new RegExp(`^\\s*${label}(?=Digital|Physical|\\s|$)`)})}).first();
    const formatRow = (label) => cat(label).locator('tr.gridRow').first();
    const fileRowByName = (label, fileName) => cat(label).locator('tr.gridRow').filter({has: page.locator('a.pkp_linkaction_downloadFile')}).filter({hasText: fileName}).first();
    const wizard = () => page.getByRole('dialog').filter({has: page.locator('div[id^="fileUploadWizard"]')}).last();
    const contBtn = () => wizard().getByRole('button', {name: 'Continue', exact: true});
    async function formatsPage(k, s) {
        const sub = S[k].subs[s];
        await openWf(S[k].path, sub.id, `publication_${sub.pub}_publicationFormats`);
        await grid().waitFor({timeout: 20000}).catch(() => {});
        await idle(page);
    }
    async function changeFile(label, file) {
        await formatRow(label).getByRole('link', {name: 'Change File', exact: true}).first().click();
        await wizard().locator('input[type="file"]').waitFor({state: 'attached', timeout: T});
        await idle(page);
        const g = wizard().locator('select[id^="genreId"]');
        if (await g.count() && await g.isVisible().catch(() => false)) {
            const opts = await g.locator('option').evaluateAll((els) => els.map((o) => ({v: o.value, t: o.textContent.trim()})).filter((o) => o.v));
            const bm = opts.find((o) => /Book Manuscript/.test(o.t)) || opts[0];
            await g.selectOption(bm.v);
        }
        await wizard().locator('input[type="file"]').setInputFiles(file);
        const until = Date.now() + 30000;
        while (Date.now() < until) { if (await contBtn().isEnabled().catch(() => false)) break; await sleep(200); }
        for (const n of [2, 3]) {
            await contBtn().click();
            await wizard().getByRole('tab', {name: new RegExp(`^${n}\\.`)}).and(page.locator('[aria-selected="true"]')).waitFor({timeout: 30000}).catch(() => {});
            await idle(page);
        }
        await wizard().getByRole('button', {name: 'Complete', exact: true}).click();
        await wizard().waitFor({state: 'hidden', timeout: 30000}).catch(() => {});
        await idle(page); await sleep(900); await idle(page);
    }
    async function setOpenAccess(label, fileName) {
        const a = fileRowByName(label, fileName).locator('a').filter({hasText: /^\s*(Set Terms|Open Access|Direct Sales|Not Available)\s*$/}).first();
        await a.waitFor({timeout: 15000});
        await a.click();
        const form = page.locator('form#approvedProofForm:visible').last();
        await form.waitFor({timeout: 20000});
        await form.locator('input[type=radio][value="openAccess"]').click();
        await sleep(300);
        await top().getByRole('button', {name: 'Save', exact: true}).last().click();
        await sleep(1500); await idle(page);
        return flat(await fileRowByName(label, fileName).innerText().catch(() => null), 200);
    }
    async function uploadOpen(k, s, label, file) {
        await formatsPage(k, s);
        await changeFile(label, file);
        await formatsPage(k, s);
        const row = await setOpenAccess(label, path.basename(file));
        const fm = fmtOf(k, s, label);
        const id = sql(app, `select submission_file_id from submission_files where assoc_type=521 and assoc_id=${fm.id} order by submission_file_id desc limit 1`);
        fm.submissionFileId = Number(id) || null;
        save();
        return {row, fileId: id};
    }
    const pluginRow = (id) => page.locator(`#pluginGridContainer tr.gridRow[id$="-row-${id}"]`);
    async function gotoPlugins(ctx) {
        await page.goto(cUrl(ctx, '/management/settings/website'));
        await idle(page);
        await page.locator('#plugins-button').first().click();
        await page.locator('#pluginGridContainer tr.gridRow').first().waitFor({timeout: T});
        await idle(page); await sleep(400);
    }
    async function setPlugin(id, want) {
        const box = pluginRow(id).getByRole('checkbox').first();
        const out = {before: await box.isChecked(), want};
        if (out.before === want) return out;
        const w = page.waitForResponse((r) => /settings-plugin-grid\/(enable|disable)/.test(r.url()), {timeout: T}).catch(() => null);
        await box.click({noWaitAfter: true});
        await sleep(700);
        const dlg = page.locator(vis);
        if (await dlg.count()) {
            out.confirm = flat(await dlg.last().innerText().catch(() => null), 200);
            const ok = dlg.last().getByRole('button', {name: /^(OK|Yes)$/}).first();
            if (await ok.count()) await ok.click();
        }
        const resp = await w;
        out.status = resp ? resp.status() : null;
        await sleep(1200); await idle(page);
        out.after = await pluginRow(id).getByRole('checkbox').first().isChecked().catch(() => null);
        return out;
    }

    // A view page opened from the book's page (the link pressed), returned as data.
    async function openFile(k, s, fmtName, name, {suffix = '', waitMs = 2500, byText = false} = {}) {
        await bookPage(k, s, `${name}-book`, suffix);
        const x = fmtOf(k, s, fmtName);
        const link = suffix || byText ? page.locator('.obj_monograph_full a[href*="catalog/view"]').filter({hasText: new RegExp(`^\\s*${fmtName}\\s*$`)}).first() : linkByFmt(x.id, x.submissionFileId);
        return press(link, `${name}-pressed`, {waitMs});
    }
    // Press a link inside the HTML frame; where the page and the frame land.
    async function pressInFrame(selector, name) {
        const fr = page.frames().find((f) => f !== page.mainFrame() && /catalog\/download/.test(f.url()));
        if (!fr) return {noFrame: true};
        const a = fr.locator(selector).first();
        const o = {href: await a.getAttribute('href').catch(() => null), text: flat(await a.innerText().catch(() => null), 80)};
        const t0 = Date.now();
        const pop = page.context().waitForEvent('page', {timeout: 3000}).catch(() => null);
        await a.click({timeout: 4000, noWaitAfter: true}).catch((e) => { o.clickErr = flat(e.message, 120); });
        await sleep(2000);
        await idle(page).catch(() => {});
        const p2 = await pop;
        const fr2 = page.frames().find((f) => f !== page.mainFrame());
        Object.assign(o, {pageUrl: rel(page.url()), frameUrl: fr2 ? rel(fr2.url()) : null, newTab: p2 ? rel(p2.url()) : null,
            frameText: fr2 ? flat(await fr2.locator('body').innerText().catch(() => null), 200) : null, responses: since(resps, t0), errors: since(pageErrors, t0)});
        if (p2) await p2.close().catch(() => {});
        await snap(name, {inFrame: o});
        return o;
    }

    try {
        // ------------------------------------------------------------ seed (on-screen part)
        if (on('seed') && !S.screenSeeded) {
            const o = {};
            await as(S.a.mg, S.a.path);
            o.epub = await safe('seed-epub', async () => {
                const file = outFile('i08h-book.epub');
                const size = makeEpub(file);
                return {size, ...(await uploadOpen('a', '1', 'EPUB', file))};
            });
            o.a3 = await safe('seed-a3', async () => {
                const file = outFile('i08h-monograph-link.html');
                fs.writeFileSync(file, `<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><title>Linking</title></head>\n<body><h1>Linking chapter</h1>\n<p>Press: [{$pressTitle}]</p>\n<p>See also <a id="mono" href="omp://monograph/${S.a.subs['2'].id}">the other book</a> and <a id="press" href="omp://press">the press</a>.</p>\n</body></html>\n`);
                return uploadOpen('a', '3', 'HTML', file);
            });
            o.a4 = await safe('seed-a4', async () => {
                const file = outFile('i08h-placeholders.html');
                fs.writeFileSync(file, '<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><title>Placeholders</title></head>\n<body><h1>Placeholders</h1>\n<p id="site">Site: [{$siteTitle}]</p>\n<p id="press">Press: [{$pressTitle}]</p>\n<p id="url">Here: [{$currentUrl}]</p>\n<p><a id="presslink" href="omp://press">Visit the press</a></p>\n</body></html>\n');
                return uploadOpen('a', '4', 'HTML', file);
            });
            await snap('s-00-a4-formats');
            o.off = await safe('seed-off', async () => {
                await as(S.b.mg, S.b.path);
                await gotoPlugins(S.b.path);
                const r = {pdf: await setPlugin('pdfjsviewerplugin', false), html: await setPlugin('htmlmonographfileplugin', false)};
                await gotoPlugins(S.b.path);
                r.reloaded = {pdf: await pluginRow('pdfjsviewerplugin').getByRole('checkbox').first().isChecked(), html: await pluginRow('htmlmonographfileplugin').getByRole('checkbox').first().isChecked()};
                await snap('s-01-b-plugins-off', {plugins: r});
                return r;
            });
            await as(null);
            S.screenSeeded = true; save();
            fact('seed', {S, o});
        }

        // ------------------------------------------------------------ html: the HTML view page, per role
        if (on('html')) {
            const o = {};
            for (const [role, u] of ROLES('a')) {
                await as(u, S.a.path);
                o[role] = {};
                o[role].html = await safe(`html-${role}`, async () => {
                    const r = await openFile('a', '1', 'HTML', `h-${role}-a1-html`);
                    if (r.isView) {
                        await loc(page, 'HTML view page: the return arrow', page.locator('header.header_viewable_file a.return'));
                        await loc(page, 'HTML view page: the title link', page.locator('header.header_viewable_file a.title'));
                        await loc(page, 'HTML view page: the frame', page.locator('iframe[name="htmlFrame"]'));
                        const viewUrl = page.url();
                        // the return arrow pressed alone
                        r.arrow = await press(page.locator('header.header_viewable_file a.return'), `h-${role}-a1-arrow-pressed`, {waitMs: 1000});
                        await page.goto(viewUrl); await settle();
                        // the title link pressed alone
                        r.titleLink = await press(page.locator('header.header_viewable_file a.title'), `h-${role}-a1-title-pressed`, {waitMs: 1000});
                        // the view page reloaded: the same page
                        await page.goto(viewUrl); await settle();
                        r.reloaded = await viewPage();
                        await snap(`h-${role}-a1-reloaded`, {view: r.reloaded});
                        // keyboard sweep: Tab order through the bar
                        await page.locator('body').click({position: {x: 5, y: 600}}).catch(() => {});
                        await page.keyboard.press('Tab');
                        const tab1 = await page.evaluate(() => { const e = document.activeElement; return e ? `${e.tagName}.${e.className}` : null; });
                        await page.keyboard.press('Tab');
                        const tab2 = await page.evaluate(() => { const e = document.activeElement; return e ? `${e.tagName}.${e.className}` : null; });
                        r.tabOrder = [tab1, tab2];
                    }
                    return r;
                });
                o[role].web = await safe(`web-${role}`, () => openFile('a', '1', 'Web', `h-${role}-a1-web`));
                o[role].pressOnly = await safe(`a2-${role}`, async () => {
                    const r = await openFile('a', '2', 'HTML', `h-${role}-a2-html`);
                    if (r.isView) r.link = await pressInFrame('a[href]', `h-${role}-a2-presslink-pressed`);
                    return r;
                });
                o[role].placeholders = await safe(`a4-${role}`, () => openFile('a', '4', 'HTML', `h-${role}-a4-html`));
            }
            await as(null);
            fact('html', o);
        }

        // ------------------------------------------------------------ files: Rule 13 per kind of file, per role
        if (on('files')) {
            const o = {};
            for (const [role, u] of ROLES('a')) {
                await as(u, S.a.path);
                o[role] = {};
                for (const name of ['PDF', 'SuppPdf', 'Other', 'Supp', 'EPUB']) {
                    o[role][name] = await safe(`files-${role}-${name}`, () => openFile('a', '1', name, `f-${role}-${name}`, {waitMs: /PDF|Pdf/.test(name) ? 4000 : 2500}));
                }
            }
            await as(null);
            fact('files', o);
        }

        // ------------------------------------------------------------ off: both plugins off
        if (on('off')) {
            const o = {};
            for (const [role, u] of ROLES('b')) {
                await as(u, S.b.path);
                o[role] = {};
                for (const name of ['PDF', 'HTML']) o[role][name] = await safe(`off-${role}-${name}`, () => openFile('b', '1', name, `o-${role}-${name}`));
            }
            await as(null);
            fact('off', o);
        }

        // ------------------------------------------------------------ ver: preview (13b) and the older version (13a)
        if (on('ver')) {
            const o = {};
            if (!S.v2) {
                o.make = await safe('ver-make', async () => {
                    await as(S.a.mg, S.a.path);
                    await openWf(S.a.path, S.a.subs['1'].id);
                    const {WorkflowPage} = require(path.join(REPO, 'shared/playwright/pages/WorkflowPage.js'));
                    const w = new WorkflowPage(page, null);
                    const item = await w.revealPublicationEntry('Create New Version');
                    await w.expectVersionLoaded();
                    await item.click();
                    const dlg = page.getByRole('dialog', {name: 'Create New Version'});
                    await dlg.getByLabel('Publication Stage').waitFor({timeout: T});
                    const created = page.waitForResponse((r) => /\/publications\/\d+\/version/.test(r.url()) && r.request().method() === 'POST', {timeout: T});
                    await dlg.getByRole('button', {name: 'Confirm', exact: true}).click();
                    const resp = await created;
                    const id = (await resp.json().catch(() => ({}))).id;
                    await dlg.waitFor({state: 'detached', timeout: T}).catch(() => {});
                    await idle(page);
                    // scratch data: the new version's title, so the two versions' titles differ
                    sql(app, `update publication_settings set setting_value='I08H Second Version Title' where publication_id=${id} and setting_name='title'`);
                    S.v2 = id; S.v2published = false; save();
                    return {versionStatus: resp.status(), id, title: sql(app, `select locale||'='||setting_value from publication_settings where publication_id=${id} and setting_name='title'`)};
                });
            }
            // 13b: the new version's preview, then a book never published
            if (S.v2 && !S.v2published) {
                o.preview = {};
                for (const [role, u] of [['manager', S.a.mg], ['serieseditor', S.a.se], ['author', S.a.au]]) {
                    await as(u, S.a.path);
                    o.preview[role] = {};
                    for (const name of ['HTML', 'PDF']) {
                        o.preview[role][name] = await safe(`prev-${role}-${name}`, async () => {
                            const b = await bookPage('a', '1', `p-${role}-v2-${name}-book`, `/version/${S.v2}`);
                            const link = page.locator('.obj_monograph_full a[href*="catalog/view"]').filter({hasText: new RegExp(`^\\s*${name}\\s*$`)}).first();
                            const r = await press(link, `p-${role}-v2-${name}-pressed`, {waitMs: 2500});
                            r.book = {status: b.status, links: b.links};
                            return r;
                        });
                    }
                }
                for (const [role, u] of [['manager', S.a.mg], ['author', S.a.au]]) {
                    await as(u, S.a.path);
                    o.preview[`never-${role}`] = {};
                    for (const name of ['HTML', 'PDF']) {
                        o.preview[`never-${role}`][name] = await safe(`never-${role}-${name}`, async () => {
                            const b = await bookPage('a', '5', `p-${role}-a5-${name}-book`);
                            const link = page.locator('.obj_monograph_full a[href*="catalog/view"]').filter({hasText: new RegExp(`^\\s*${name}\\s*$`)}).first();
                            const r = await press(link, `p-${role}-a5-${name}-pressed`, {waitMs: 2500});
                            r.book = {status: b.status, links: b.links};
                            return r;
                        });
                    }
                }
                o.publish = await safe('ver-publish', async () => {
                    await as(S.a.mg, S.a.path);
                    await openWf(S.a.path, S.a.subs['1'].id, `publication_${S.v2}_titleAbstract`);
                    const btn = page.locator('[data-cy="workflow-controls-right"]').getByRole('button', {name: /^(Publish|Schedule For Publication)$/}).first();
                    await btn.waitFor({state: 'visible', timeout: T});
                    await sleep(600);
                    await btn.click();
                    const vs = page.locator('select[name="versionStage"]');
                    const confirm = page.getByRole('dialog').filter({has: page.getByRole('button', {name: 'Publish', exact: true})}).last();
                    const which = await Promise.race([vs.waitFor({state: 'visible', timeout: 20000}).then(() => 'stage'), confirm.waitFor({state: 'visible', timeout: 20000}).then(() => 'confirm')]).catch(() => null);
                    if (which === 'stage') {
                        const opts = await vs.locator('option').evaluateAll((os) => os.map((q) => ({v: q.value, t: q.textContent.trim()})));
                        const pick = opts.find((q) => /Version of Record/.test(q.t));
                        if (pick) await vs.selectOption(pick.v);
                        await page.getByRole('button', {name: 'Confirm', exact: true}).last().click();
                        await confirm.waitFor({state: 'visible', timeout: T});
                    }
                    await idle(page);
                    const done = page.waitForResponse((r) => /\/publish$/.test(new URL(r.url()).pathname), {timeout: T}).catch(() => null);
                    await confirm.getByRole('button', {name: 'Publish', exact: true}).click();
                    const pr = await done;
                    S.v2published = true; save();
                    await snap('v-00-published-v2');
                    return {publish: pr ? pr.status() : null, pubs: sql(app, `select publication_id, status, date_published from publications where submission_id=${S.a.subs['1'].id} order by 1`)};
                });
            }
            // 13a: the older version's files
            for (const [role, u] of ROLES('a')) {
                await as(u, S.a.path);
                o[role] = {};
                o[role].HTML = await safe(`ver-${role}-HTML`, async () => {
                    const r = await openFile('a', '1', 'HTML', `v-${role}-older-HTML`, {suffix: `/version/${S.a.subs['1'].pub}`});
                    if (r.isView) {
                        const viewUrl = page.url();
                        await loc(page, 'HTML view page: the outdated-version notice', page.locator('.viewable_file_frame_notice'));
                        r.noticeLink = await press(page.locator('.viewable_file_frame_notice a').first(), `v-${role}-older-HTML-notice-link-pressed`, {waitMs: 1000});
                        await page.goto(viewUrl); await settle();
                        r.titleLink = await press(page.locator('header.header_viewable_file a.title'), `v-${role}-older-HTML-title-pressed`, {waitMs: 1000});
                        await page.goto(viewUrl); await settle();
                        r.arrow = await press(page.locator('header.header_viewable_file a.return'), `v-${role}-older-HTML-arrow-pressed`, {waitMs: 1000});
                    }
                    return r;
                });
                o[role].PDF = await safe(`ver-${role}-PDF`, () => openFile('a', '1', 'PDF', `v-${role}-older-PDF`, {suffix: `/version/${S.a.subs['1'].pub}`, waitMs: 4000}));
                o[role].current = await safe(`ver-${role}-current`, () => openFile('a', '1', 'HTML', `v-${role}-current-HTML`, {byText: true}));
            }
            await as(null);
            fact('ver', o);
        }

        // ------------------------------------------------------------ a25: a file linking another book
        if (on('a25')) {
            const o = {};
            for (const [role, u] of ROLES('a')) {
                await as(u, S.a.path);
                o[role] = await safe(`a25-${role}`, async () => {
                    const r = await openFile('a', '3', 'HTML', `l-${role}-a3`);
                    if (r.isView) {
                        const viewUrl = page.url();
                        r.mono = await pressInFrame('a#mono', `l-${role}-a3-mono-pressed`);
                        await page.goto(viewUrl); await settle();
                        r.press = await pressInFrame('a#press', `l-${role}-a3-press-pressed`);
                    }
                    return r;
                });
            }
            await as(null);
            fact('a25', o);
        }

        // ------------------------------------------------------------ bm: a Book Manuscript PDF (the seed's a1 PDFs are "Appendix")
        if (on('bm')) {
            const o = {};
            if (!S.a.subs['6']) {
                const r = await app.api.createSubmission({tag: `${S.a.path}6`, context: S.a.path, submitter: S.a.au, title: 'I08H a6 book', published: true,
                    publicationFormats: [{name: 'PDF', file: 'article.pdf', genre: 'Book Manuscript'}]});
                S.a.subs['6'] = {id: r.submissionId, pub: r.publicationId, formats: (r.publicationFormats || []).map((x) => ({name: x.name, id: x.id, submissionFileId: x.submissionFileId}))};
                save();
                o.genre = sql(app, `select gs.setting_value from submission_files sf join genre_settings gs on gs.genre_id=sf.genre_id and gs.setting_name='name' and gs.locale='en' where sf.submission_file_id=${S.a.subs['6'].formats[0].submissionFileId}`);
            }
            for (const [role, u] of ROLES('a')) {
                await as(u, S.a.path);
                o[role] = await safe(`bm-${role}`, () => openFile('a', '6', 'PDF', `b-${role}-a6-PDF`, {waitMs: 4000}));
            }
            await as(null);
            fact('bm', o);
        }

        // ------------------------------------------------------------ csl: Settings bullets 2 and 3 on a new press
        if (on('csl')) {
            const o = {};
            o.plugins = await safe('csl-plugins', async () => {
                await as(S.a.mg, S.a.path);
                await gotoPlugins(S.a.path);
                const read = async (id) => ({shown: await pluginRow(id).count(), name: flat(await pluginRow(id).locator('td').first().innerText().catch(() => null), 120), checked: await pluginRow(id).getByRole('checkbox').first().isChecked().catch(() => null)});
                const r = {pdf: await read('pdfjsviewerplugin'), html: await read('htmlmonographfileplugin'), csl: await read('citationstylelanguageplugin')};
                await loc(page, 'Plugins: "HTML Monograph File" row', pluginRow('htmlmonographfileplugin'));
                await snap('c-01-a-plugins', {plugins: r});
                return r;
            });
            await as(null);
            o.book = await safe('csl-book', async () => {
                const b = await bookPage('a', '1', 'c-02-a1-book-visitor');
                return {status: b.status, howToCite: await page.getByText('How to Cite').count(), citationBlock: await page.locator('.item.citation, .citation_display').count()};
            });
            fact('csl', o);
        }

        // ------------------------------------------------------------ sitename: the deprecation through a CLI replay
        if (on('sitename')) {
            const titleRows = () => sql(app, "select locale || '=' || coalesce(setting_value,'') from site_settings where setting_name = 'title' order by 1");
            function cliRequest(p, {cookies} = {}) {
                const [pp, qq] = String(p).split('?');
                const spec = {root: path.resolve(REPO, app.root), method: 'GET', path: pp.replace(/^\/index\.php/, ''), query: qq || '', cookies, host: `127.0.0.1:${app.port}`};
                const r = spawnSync('php', [CLI, JSON.stringify(spec)], {
                    env: {...process.env, PKP_CONFIG_FILE: path.resolve(REPO, app.configFile), TEST_API_KEY: app.testApiKey},
                    encoding: 'utf8', timeout: 120_000, maxBuffer: 64 * 1024 * 1024});
                const err = String(r.stderr || '').split('\n');
                const body = String(r.stdout || '');
                return {request: `GET /index.php${spec.path}${spec.query ? `?${spec.query}` : ''}`, signedIn: !!(cookies && Object.keys(cookies).length), at: new Date().toISOString(),
                    exit: r.status, ended: err.some((l) => l.includes('-cli] end')),
                    php: err.filter((l) => /^PHP /.test(l)).map((l) => l.replace(/\s+/g, ' ').trim().replace(/\/home\/[^ ]*\/checkouts\//, 'checkouts/')),
                    bodyBytes: body.length, bodyV1: V1.test(body), site: (body.match(/Site: \[[^\]]*\]/) || [null])[0], press: (body.match(/Press: \[[^\]]*\]/) || [null])[0], bodyHead: flat(body, 160)};
            }
            const cookiesOf = async () => Object.fromEntries((await page.context().cookies()).map((c) => [c.name, c.value]));
            const o = {before: titleRows()};
            // the browser's reads (the frame addresses come from them)
            async function browserReads(label) {
                const r = {};
                for (const [role, u] of [['visitor', null], ['reader', S.a.rd]]) {
                    await as(u, S.a.path);
                    const m = dlog.mark();
                    r[role] = {};
                    r[role].a1 = await safe(`sn-${label}-${role}-a1`, () => openFile('a', '1', 'HTML', `n-${label}-${role}-a1`, {byText: true}));
                    r[role].a4 = await safe(`sn-${label}-${role}-a4`, () => openFile('a', '4', 'HTML', `n-${label}-${role}-a4`, {byText: true}));
                    r[role].fleetLog = dlog.since(m).map((l) => flat(l, 300)).filter((l) => /Deprecated|PHP |HtmlGalleyHelper/.test(l)).slice(0, 6);
                }
                return r;
            }
            const src = {};
            o.empty = {browser: await browserReads('empty')};
            src.a1 = o.empty.browser.visitor.a1 && o.empty.browser.visitor.a1.view && o.empty.browser.visitor.a1.view.frame && o.empty.browser.visitor.a1.view.frame.src;
            src.a4 = o.empty.browser.visitor.a4 && o.empty.browser.visitor.a4.view && o.empty.browser.visitor.a4.view.frame && o.empty.browser.visitor.a4.view.frame.src;
            src.view = o.empty.browser.visitor.a1 && o.empty.browser.visitor.a1.landed; // the view page's own address (after `ver`, a1's current file is v2's)
            o.src = src;
            await as(S.a.rd, S.a.path);
            const ck = await cookiesOf();
            const replays = () => ({
                outA1a: cliRequest(src.a1), outA1b: cliRequest(src.a1),
                inA1a: cliRequest(src.a1, {cookies: ck}), inA1b: cliRequest(src.a1, {cookies: ck}),
                outView: cliRequest(src.view),
                outA4: cliRequest(src.a4), inA4: cliRequest(src.a4, {cookies: ck}),
            });
            o.empty.cli = replays();
            try {
                o.set = await app.api.setSite({title: {en: 'I08H Site Name', fr_CA: 'I08H Nom du site'}});
                o.during = titleRows();
                o.named = {browser: await browserReads('named')};
                await as(S.a.rd, S.a.path);
                o.named.cli = replays();
            } finally {
                // put back as it was (empty on this install)
                const was = {};
                for (const l of String(o.before || '').split('\n').filter(Boolean)) { const [k, ...v] = l.split('='); was[k] = v.join('='); }
                o.putBack = await app.api.setSite({title: Object.keys(was).length && Object.values(was).some(Boolean) ? was : ''}).catch((e) => `ERR ${e.message}`);
                o.after = titleRows();
            }
            o.restored = {outA1: cliRequest(src.a1), inA1: cliRequest(src.a1, {cookies: ck})};
            await as(null);
            fact('sitename', o);
        }
    } finally {
        fact('dialogs', jsDialogs);
        await close();
    }
});

// ---------------------------------------------------------------- OJS / OPS controls (read-only on scratch data)
async function control(app) {
    const isOJS = app.name === 'ojs';
    const t = tag('u69i08hc');
    const other = isOJS ? 'notes.md' : 'preprint.docx';
    const html = isOJS ? 'article.html' : 'preprint.html';
    const spec = {tag: t, context: {name: `I08H ctl ${t}`, contactName: 'Pat Contact', contactEmail: `${t}c@mail.test`},
        users: [{username: `${t}au`, roles: ['author']}, {username: `${t}mg`, roles: ['manager']}]};
    if (isOJS) spec.issues = [{volume: 1, number: 1, year: 2026, published: true}];
    const ctx = await app.api.createContext(spec);
    const CTX = ctx.path || t;
    const sub = {tag: `${t}s`, context: CTX, submitter: `${t}au`, title: `I08H control ${t}`, published: true,
        mediaFiles: [{file: 'figure.png'}],
        galleys: [{label: 'HTML', file: html}, {label: 'Other', file: other}]};
    if (isOJS) Object.assign(sub, {decisions: ['skipExternalReview', 'sendToProduction'], issue: {volume: 1, number: 1, year: 2026}});
    const r = await app.api.createSubmission(sub);
    note(`ccI08H [${app.name}] ${RUN} ctl: context ${CTX}, submission ${r.submissionId}, galleys ${JSON.stringify(r.galleys)}`);
    const {page, close} = await launch(app);
    const o = {CTX, id: r.submissionId, galleys: r.galleys};
    try {
        const landing = app.url(`/index.php/${CTX}/${isOJS ? 'article' : 'preprint'}/view/${r.submissionId}`);
        for (const label of ['HTML', 'Other']) {
            await page.goto(landing);
            await idle(page);
            const link = page.locator('a.obj_galley_link').filter({hasText: new RegExp(`^\\s*${label}\\s*$`)}).first();
            const x = {href: rel(await link.getAttribute('href').catch(() => null))};
            const dl = page.waitForEvent('download', {timeout: 10000}).then((d) => ({file: d.suggestedFilename(), url: rel(d.url())})).catch(() => null);
            await link.click({noWaitAfter: true}).catch((e) => { x.clickErr = flat(e.message, 160); });
            await page.waitForLoadState('domcontentloaded', {timeout: 15000}).catch(() => {});
            await sleep(2500);
            await idle(page).catch(() => {});
            x.download = await dl;
            x.landed = rel(page.url());
            x.title = await page.title().catch(() => null);
            x.bar = await page.evaluate(() => {
                const h = document.querySelector('header.header_view, header.header_viewable_file');
                return h ? [...h.children].map((e) => ({tag: e.tagName, cls: e.className, text: (e.innerText || '').trim(), sr: (e.querySelector('.pkp_screen_reader')?.textContent || '').trim()})) : null;
            }).catch(() => null);
            x.barAria = await page.locator('header.header_view, header.header_viewable_file').first().ariaSnapshot({timeout: 3000}).catch(() => null);
            const s = await screen(page).catch((e) => ({screenError: flat(e.message, 200)}));
            record(`ctl-${label}`, {...s, read: x});
            await shot(page, `ctl-${label}`).catch(() => {});
            o[label] = x;
        }
    } finally {
        await close();
    }
    fact('ctl', o);
}
