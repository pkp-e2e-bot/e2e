// U46 claim check I07E (housekeeping 2026-12-07): two incidentals rows on U46 Galleys, driven on a
// DATASET fleet (PKP's default test dataset; dataset users `admin` only, the rest scratch accounts
// in scratch contexts; `publicknowledge` is never changed). Spec passages: Side effects "What
// readers see" (lines 253-265), register OJS3 and notes p, q17, f-ojs3.
//
// Parts (PART=, default reader):
//   reader    shared lock, ojs,omp,ops. A scratch context (journal: one published issue) with a
//             manager (mg), an author (au) and a reader (rd), and one published version carrying
//             the galleys PDF (en), HTML (fr_CA, URL Path "html-fr"), Remote (en, example.org),
//             HTMLA and HTMLB (en, the fixture HTML). OMP: a scratch press, one published book whose
//             publication format "HTML" holds the fixture HTML (row 1's control; a press has no galleys).
//             R1  the manager's "Galleys" page (the list order), then signed out the English and
//                 French article page: the galley links, their addresses, the Remote link followed.
//             R2  (row 1) HTMLA's reader page opened signed out with its download blocked, for the
//                 frame's address; that download replayed through index.php in the PHP CLI with E_ALL
//                 (cli-request.php), signed out twice (cold, then warm) and the reader page itself
//                 once; the Laravel store's copy read; then the page read in a browser signed out and
//                 signed in as mg, and the download replayed in mg's session twice.
//             R3  (OJS3; OJS and OPS, main only) mg's "Change File" on HTMLA and HTMLB (OJS) / HTMLA (OPS)
//                 with a VERSION-TWO file; signed out, mg, au (the submitter) and rd (a Reader) read A, signed out B; the copy read;
//                 OJS: Administration › "Delete Data Caches" as `admin`, the copy, a last signed-out A.
//   sitename  EXCLUSIVE lock, ojs,omp (changes the site's "Site Name" and puts it back in `finally`):
//             one HTML galley (OJS: two, S1/S2) in a scratch context; with the Site Name set
//             (POST _test/site `title`) the download replayed signed out (cold) and signed in;
//             the Site Name emptied again (the install state), the replays repeated (S2 cold).
//   rtl       EXCLUSIVE lock, one app per command (installs Arabic on the site and removes it in
//             `finally`): `admin` installs Arabic (Administration › Site Settings › Languages ›
//             "Install Locale"), the scratch context's manager ticks Arabic under "UI" (Settings ›
//             Website › Setup › Languages); signed out, the core article (book, preprint) page and
//             each reader page (PDF; OJS also HTML) are read in /ar and /en: <html lang/dir>, the
//             body's dir and computed direction, the header bar's boxes, the PDF.js frame's own dir.
//             Then the manager unticks "UI" and `admin` removes Arabic ("Remove" › "OK").
//
// Run (main, two runs each):
//   PROBE_FEATURE=U46 PROBE_AGENT=ccI07E PROBE_RUN=r1 PART=reader \
//     bin/app-lock.sh shared ojs,omp,ops -- node bin/probe.js all shared/playwright/checks/U46/I07E/i07e.js
//   PROBE_FEATURE=U46 PROBE_AGENT=ccI07E PROBE_RUN=r1 PART=sitename \
//     bin/app-lock.sh exclusive ojs,omp -- node bin/probe.js all shared/playwright/checks/U46/I07E/i07e.js   (ONLY=ojs,omp)
//   PROBE_FEATURE=U46 PROBE_AGENT=ccI07E PROBE_RUN=r1 PART=rtl \
//     bin/app-lock.sh exclusive ojs -- node bin/probe.js ojs shared/playwright/checks/U46/I07E/i07e.js   (then omp, ops)
//   (PROBE_RUN=r2 for the second run; r3 added the Reader's read of R3. stable-3_5_0, once: PKP_E2E_LINE=stable-3_5_0 PROBE_FEATURE=U46-3_5
//    PROBE_NOTES_FEATURE=U46 PROBE_RUN=s1 in front, R3 skipped there.)
// Outputs: .reports/U46/ccI07E/ (.reports/U46-3_5/ccI07E/ on 3.5): facts-<part>-<run>-<app>.json via
// outFile(), snapshots and PNGs by name. The one other file: shared/playwright/checks/U01/I07A/cli-request.php
// (the U01 checker's helper, run here by cliRequest()): the fleets' `php -S` keep the CLI php.ini's
// E_ALL & ~E_DEPRECATED, so a "Passing null" deprecation never reaches their log; the plugin
// sandbox, where the row was seen, reports E_ALL.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {spawnSync} = require('child_process');
const {forEachApp, launch, signIn, screen, shot, record, loc, note, idle, tag, serverLog, sql, outFile} = require('../../../probe');

const PART = process.env.PART || 'reader';
const RUN = process.env.PROBE_RUN || 'r0';
const REPO = path.resolve(__dirname, '../../../../..');
const CLI = path.resolve(__dirname, '../../U01/I07A/cli-request.php');
const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const strip = (u) => String(u || '').trim().replace(/^https?:\/\/[^/]+/, '');
const V1 = /A small HTML file/;
const V2 = /VERSION-TWO/;

forEachApp(async (app) => {
    if (!app.dataset) throw new Error('i07e.js drives a dataset fleet (.reports/U46/fleet.json)');
    if (app.line === 'stable-3_5_0' && app.name !== 'ojs') return console.log(`[i07e ${app.name}] 3.5: OJS only (the rows were seen there)`);
    const isOJS = app.name === 'ojs', isOMP = app.name === 'omp', isOPS = app.name === 'ops';
    const is35 = app.line === 'stable-3_5_0';
    const facts = {part: PART, run: RUN, app: app.name, line: app.line || 'main', started: new Date().toISOString()};
    const factFile = outFile(`facts-${PART}.json`);
    const save = () => fs.writeFileSync(factFile, JSON.stringify(facts, null, 2));
    const fact = (k, v) => {
        facts[k] = v;
        save();
        console.log(`[i07e ${app.name} ${k}]`, JSON.stringify(v).slice(0, 1500));
    };
    const fixture = (f) => f; // basenames under apps/<app>/playwright/fixtures/files/
    const PDF = isOPS ? 'preprint.pdf' : 'article.pdf';
    const HTML = isOPS ? 'preprint.html' : 'article.html';
    const pageName = isOPS ? 'preprint' : isOMP ? 'catalog' : 'article';
    const landingPath = (ctx, id, lc = 'en') => `/index.php/${ctx}/${lc}/${isOMP ? 'catalog/book' : `${pageName}/view`}/${id}`;

    // ── helpers ────────────────────────────────────────────────────────────
    /** Replay one request through index.php in the PHP CLI with E_ALL (cli-request.php): the PHP messages, the body's markers. */
    function cliRequest(p, {cookies, query = ''} = {}) {
        const [pp, qq] = p.split('?');
        const spec = {root: path.resolve(REPO, app.root), method: 'GET', path: pp.replace(/^\/index\.php/, ''), query: qq || query, cookies, host: `127.0.0.1:${app.port}`};
        const r = spawnSync('php', [CLI, JSON.stringify(spec)], {
            env: {...process.env, PKP_CONFIG_FILE: path.resolve(REPO, app.configFile), TEST_API_KEY: app.testApiKey},
            encoding: 'utf8', timeout: 120_000, maxBuffer: 64 * 1024 * 1024});
        const err = String(r.stderr || '').split('\n');
        const body = String(r.stdout || '');
        return {request: `GET /index.php${spec.path}${spec.query ? `?${spec.query}` : ''}`, signedIn: !!(cookies && Object.keys(cookies).length), at: new Date().toISOString(),
            exit: r.status, ended: err.some((l) => l.includes('-cli] end')),
            php: err.filter((l) => /^PHP /.test(l)).map((l) => l.replace(/\s+/g, ' ').trim()),
            bodyBytes: body.length, bodyV1: V1.test(body), bodyV2: V2.test(body), bodyHead: flat(body, 160)};
    }
    const cookiesOf = async (page) => Object.fromEntries((await page.context().cookies()).map((c) => [c.name, c.value]));
    function cachePath() {
        const cfg = fs.readFileSync(path.resolve(REPO, app.configFile), 'utf8');
        const m = cfg.match(/\[cache\][\s\S]*?\n\s*path\s*=\s*(.+)/);
        return m ? m[1].trim() : null;
    }
    /** The Laravel file store's entry for htmlArticleGalley-<id>: <path>/<sha1[0:2]>/<sha1[2:4]>/<sha1>. */
    function cacheEntry(galleyId) {
        const dir = cachePath();
        const key = `htmlArticleGalley-${galleyId}`;
        const h = crypto.createHash('sha1').update(key).digest('hex');
        const f = path.join(dir || '', h.slice(0, 2), h.slice(2, 4), h);
        if (!dir || !fs.existsSync(f)) return {key, exists: false};
        const body = fs.readFileSync(f, 'utf8');
        const exp = Number(body.slice(0, 10));
        return {key, exists: true, expiresAt: new Date(exp * 1000).toISOString(), secondsLeft: exp - Math.floor(Date.now() / 1000), holdsV1: V1.test(body), holdsV2: V2.test(body)};
    }
    /** The fleet's log since a mark: request lines of our context and every PHP/error line. */
    function logSpan(ctx) {
        const L = serverLog(app, {match: /./});
        const from = L.mark();
        return () => L.since(from).filter((x) => x.includes(`/${ctx}/`) || /PHP |error|exception|fatal|warning|\[5\d\d\]/i.test(x))
            .map((x) => x.replace(/\s+/g, ' ').trim().slice(0, 400)).slice(0, 60);
    }
    async function snap(page, name, extra = {}) {
        let s;
        try {
            s = await Promise.race([screen(page), sleep(25_000).then(() => null)]);
        } catch (e) {
            s = {error: flat(String(e), 200)};
        }
        if (!s) s = {url: page.url(), unsettled: true};
        record(name, {...s, ...extra});
        await shot(page, name).catch(() => {});
        return s;
    }
    const galleyLinks = (page) => page.locator('a.obj_galley_link').evaluateAll((els) => els.map((a) => ({text: a.innerText.replace(/\s+/g, ' ').trim(), href: a.getAttribute('href').replace(/^https?:\/\/[^/]+/, ''), cls: a.className})));
    const linkByLabel = (page, label) => page.locator('a.obj_galley_link').filter({hasText: new RegExp(`^\\s*${label}\\s*$`)});

    // ── seed ───────────────────────────────────────────────────────────────
    async function seed(prefix, {locales = ['en', 'fr_CA'], galleys, formats}) {
        const t = tag(prefix);
        const users = [
            {username: `${t}mg`, roles: ['manager'], givenName: 'Mia', familyName: 'Manager'},
            {username: `${t}au`, roles: ['author'], givenName: 'Ava', familyName: 'Author'},
            {username: `${t}rd`, roles: ['reader'], givenName: 'Rae', familyName: 'Reader'},
        ];
        const spec = {tag: t, context: {name: `U46 I07E ${t}`, acronym: 'ISVE', contactName: 'I07E Contact', contactEmail: `${t}c@mail.test`,
            supportedLocales: locales, supportedSubmissionLocales: locales}, users};
        if (isOJS) spec.issues = [{volume: 1, number: 1, year: 2026, published: true}];
        const ctx = await app.api.createContext(spec);
        const CTX = ctx.path || t;
        const sub = {tag: `${t}v`, context: CTX, submitter: `${t}au`, title: `I07E Quokka Reader ${t}`, published: !is35};
        if (isOJS) Object.assign(sub, {decisions: ['skipExternalReview', 'sendToProduction'], issue: {volume: 1, number: 1, year: 2026}, galleys});
        if (isOPS) sub.galleys = galleys;
        if (isOMP) Object.assign(sub, {decisions: ['skipExternalReview', 'sendToProduction'], publicationFormats: formats});
        let r;
        try {
            r = await app.api.createSubmission(sub);
        } catch (e) {
            if (!isOMP) throw e;
            delete sub.decisions;
            sub.tag = `${t}w`;
            r = await app.api.createSubmission(sub);
        }
        const S = {t, CTX, contextId: ctx.contextId, mg: `${t}mg`, au: `${t}au`, rd: `${t}rd`, id: r.submissionId, pub: r.publicationId,
            galleys: r.galleys || [], formats: r.publicationFormats || []};
        if (is35) {
            S.publish35 = await publish35(S);
            if (S.publish35.stored !== '3') S.publish35retry = await publish35(S);
        }
        return S;
    }
    /** 3.5: the seed's `published` key is a 500 there (harness.md "3.5: the main overlays"): the manager publishes on screen. */
    async function publish35(S) {
        const {page, close} = await launch(app);
        const r = {};
        try {
            await signIn(page, S.mg, {contextPath: S.CTX});
            await page.goto(app.url(`/index.php/${S.CTX}/en/dashboard/editorial?workflowSubmissionId=${S.id}&workflowMenuKey=publication_issue`));
            await idle(page).catch(() => {});
            const controls = page.locator('[data-cy="workflow-controls-right"]');
            await controls.waitFor({timeout: T}).catch(() => {});
            await sleep(1500);
            const assign = page.getByRole('button', {name: /^(Assign to Issue|Change Issue)$/}).first();
            if (await assign.isVisible().catch(() => false)) {
                await assign.click();
                const win = page.getByRole('dialog').filter({has: page.locator('select[name="issueId"]')}).last();
                const select = win.locator('select[name="issueId"]');
                await select.waitFor({state: 'visible', timeout: T});
                const value = await select.locator('option').filter({hasText: 'Vol. 1 No. 1 (2026)'}).first().getAttribute('value');
                await select.selectOption(value || '');
                const saved = page.waitForResponse((x) => /\/publications\/\d+$/.test(new URL(x.url()).pathname) && x.request().method() !== 'GET', {timeout: T}).catch(() => null);
                await win.getByRole('button', {name: /^(Save|Assign|OK)$/}).last().click();
                const sv = await saved;
                r.issueSave = sv ? sv.status() : null;
                await idle(page).catch(() => {});
                await sleep(1200);
            }
            await controls.getByRole('button', {name: /^(Publish|Schedule For Publication)$/}).first().click().catch((e) => { r.pressErr = flat(e.message, 150); });
            await idle(page).catch(() => {});
            await sleep(1500);
            const confirm = page.getByRole('dialog').filter({has: page.getByRole('button', {name: /^Publish$/})}).last();
            r.confirm = flat(await confirm.innerText().catch(() => null), 240);
            const w = page.waitForResponse((x) => /\/publications\/\d+\/publish/.test(x.url()) && x.request().method() !== 'GET', {timeout: T}).catch(() => null);
            await confirm.getByRole('button', {name: /^Publish$/}).last().click().catch((e) => { r.clickErr = flat(e.message, 150); });
            const resp = await w;
            r.status = resp ? resp.status() : null;
            await idle(page).catch(() => {});
            await sleep(1000);
            await snap(page, `seed35-published-${S.t}`);
            r.stored = sql(app, `select status from publications where publication_id = ${S.pub}`);
        } finally {
            await close();
        }
        return r;
    }

    // ── reader-page helpers ─────────────────────────────────────────────────
    /** Open a reader page with the HTML download blocked: the frame's address, without filling the store. */
    async function frameSrcBlocked(viewPath) {
        const {page, close} = await launch(app);
        try {
            await page.route(/\/download\//, (r) => r.abort());
            await page.goto(app.url(viewPath));
            await page.locator('iframe').first().waitFor({state: 'attached', timeout: T});
            await sleep(500);
            return strip(await page.locator('iframe').first().getAttribute('src'));
        } finally {
            await close();
        }
    }
    /** A reader's visit: the landing page, the label's link pressed, what the reader gets. */
    async function readerRead(S, label, who, name) {
        const {page, close} = await launch(app);
        const out = {who: who || 'signed out'};
        const span = logSpan(S.CTX);
        try {
            if (who) await signIn(page, who, {contextPath: S.CTX});
            await page.goto(app.url(landingPath(S.CTX, S.id)));
            await idle(page);
            const link = isOMP ? page.locator(`a[href*="/catalog/view/${S.id}/"]`).filter({hasText: label}).first() : linkByLabel(page, label).first();
            out.linkShown = await link.count();
            if (!out.linkShown) return out;
            out.linkHref = strip(await link.getAttribute('href'));
            const dlP = page.waitForEvent('download', {timeout: 15_000}).catch(() => null);
            await link.click();
            const dl = await dlP;
            if (dl) {
                const f = outFile(`${name}.download.html`);
                await dl.saveAs(f);
                out.download = dl.suggestedFilename();
                out.text = flat(fs.readFileSync(f, 'utf8'), 400);
            } else {
                await idle(page);
                out.url = strip(page.url());
                const fr = page.frameLocator('iframe').first();
                out.frameSrc = strip(await page.locator('iframe').first().getAttribute('src').catch(() => null));
                out.text = flat(await fr.locator('body').innerText({timeout: T}).catch((e) => `ERR ${e.message}`), 400);
                await snap(page, name, {read: out});
            }
        } catch (e) {
            out.error = flat(String(e.message || e), 600);
        } finally {
            out.version = V2.test(out.text || '') ? 'v2' : V1.test(out.text || '') ? 'v1' : 'none';
            out.log = span();
            await close();
        }
        return out;
    }

    // ═══════════════════════════════════════════════════════════════════════
    if (PART === 'reader') {
        const G = isOMP ? null : [
            {label: 'PDF', locale: 'en', file: fixture(PDF)},
            {label: 'HTML', locale: 'fr_CA', file: fixture(HTML), urlPath: 'html-fr'},
            {label: 'Remote', locale: 'en', urlRemote: 'https://example.org/u46i07e/paper'},
            {label: 'HTMLA', locale: 'en', file: fixture(HTML)},
            ...(isOJS ? [{label: 'HTMLB', locale: 'en', file: fixture(HTML)}] : []),
        ];
        const S = await seed('u46i07e', {galleys: G, formats: [{name: 'HTML', file: 'article.html'}]});
        fact('seed', S);
        const gid = (label) => (S.galleys.find((g) => g.label === label) || {}).id;

        // R1 ─ the list's order and what readers see (OJS, OPS)
        if (!isOMP) {
            if (!is35) {
                const {page, close} = await launch(app);
                try {
                    await signIn(page, S.mg, {contextPath: S.CTX});
                    const {WorkflowPage} = require('../../../pages/WorkflowPage.js');
                    const {GalleyManager} = require('../../../pages/GalleysPages.js');
                    const frame = new WorkflowPage(page, S.CTX, isOPS ? {labels: {publicationGroup: 'Preprint'}} : {});
                    const gm = new GalleyManager(page, frame);
                    await gm.open(S.id, S.pub);
                    await idle(page);
                    await snap(page, `r1-galleys-page-${RUN}`);
                    fact('R1-galleysPageLabels', await gm.labels().catch((e) => `ERR ${e.message}`));
                } finally {
                    await close();
                }
            }
            const {page, close} = await launch(app);
            try {
                const out = {};
                for (const lc of ['en', 'fr_CA']) {
                    const span = logSpan(S.CTX);
                    await page.goto(app.url(landingPath(S.CTX, S.id, lc)));
                    await idle(page);
                    out[lc] = {links: await galleyLinks(page)};
                    await snap(page, `r1-landing-${lc}-${RUN}`, {galleyLinks: out[lc].links});
                    out[lc].log = span();
                }
                await loc(page, 'Article page: a galley link by label', linkByLabel(page, 'PDF \\(anglais\\)'));
                // the Remote link followed (example.org answered by the browser itself)
                await page.goto(app.url(landingPath(S.CTX, S.id, 'en')));
                await idle(page);
                await page.route(/example\.org/, (r) => r.fulfill({status: 200, contentType: 'text/html', body: '<!DOCTYPE html><title>remote</title><p>remote page</p>'}));
                const remote = linkByLabel(page, 'Remote').first();
                out.remoteHref = strip(await remote.getAttribute('href'));
                await Promise.all([page.waitForURL(/example\.org/, {timeout: T}).catch(() => {}), remote.click()]);
                out.remoteLanded = page.url();
                fact('R1-reader', out);
            } finally {
                await close();
            }
        }

        // R2 ─ row 1: the HTML reader's download, its PHP messages, signed out and signed in
        {
            const out = {};
            let viewPath, label;
            if (isOMP) {
                const f = S.formats[0] || {};
                const {page, close} = await launch(app);
                try {
                    await page.goto(app.url(landingPath(S.CTX, S.id)));
                    await idle(page);
                    const links = await page.locator(`a[href*="/catalog/view/${S.id}/"]`).evaluateAll((els) => els.map((a) => ({text: a.innerText.replace(/\s+/g, ' ').trim(), href: a.getAttribute('href').replace(/^https?:\/\/[^/]+/, '')})));
                    out.bookLinks = links;
                    await snap(page, `r2-book-${RUN}`, {links});
                    viewPath = (links.find((l) => /HTML/.test(l.text)) || links[0] || {}).href;
                } finally {
                    await close();
                }
                label = 'HTML';
                out.format = f;
            } else {
                label = 'HTMLA';
                viewPath = `/index.php/${S.CTX}/${pageName}/view/${S.id}/${gid('HTMLA')}`;
            }
            out.viewPath = viewPath;
            if (isOPS) {
                // a preprint server's HTML galley: the reader address downloads; replay it and the download address
                out.cliView1 = cliRequest(viewPath);
                out.cliDownload1 = cliRequest(viewPath.replace('/view/', '/download/'));
                out.cliDownload2 = cliRequest(viewPath.replace('/view/', '/download/'));
            } else {
                out.frameSrc = await frameSrcBlocked(viewPath);
                if (isOJS) out.cacheBefore = cacheEntry(gid('HTMLA'));
                out.cliOut1 = cliRequest(out.frameSrc);
                if (isOJS) out.cacheAfter1 = cacheEntry(gid('HTMLA'));
                out.cliOut2 = cliRequest(out.frameSrc);
                out.cliView = cliRequest(viewPath);
            }
            out.browserOut = await readerRead(S, label, null, `r2-reader-out-${RUN}`);
            out.browserIn = await readerRead(S, label, S.mg, `r2-reader-in-mg-${RUN}`);
            // the download replayed in the manager's own session
            const {page, close} = await launch(app);
            try {
                await signIn(page, S.mg, {contextPath: S.CTX});
                await page.goto(app.url(isOPS ? landingPath(S.CTX, S.id) : viewPath));
                await idle(page).catch(() => {});
                const ck = await cookiesOf(page);
                const dl = isOPS ? viewPath.replace('/view/', '/download/') : out.frameSrc;
                out.cliIn1 = cliRequest(dl, {cookies: ck});
                out.cliIn2 = cliRequest(dl, {cookies: ck});
            } finally {
                await close();
            }
            fact('R2-row1', out);
        }

        // R3 ─ OJS3: "Change File" and the signed-out copy (OJS; OPS the control), main only
        if (!isOMP && !is35) {
            const out = {};
            const which = isOJS ? ['HTMLA', 'HTMLB'] : ['HTMLA'];
            const v2 = {};
            for (const w of which) {
                v2[w] = outFile(`v2-${w}.html`);
                fs.writeFileSync(v2[w], `<!DOCTYPE html>\n<html><head><meta charset="utf-8"><title>VERSION-TWO ${w}</title></head><body><h1>VERSION-TWO ${w}</h1><p>I07E galley body VERSION-TWO ${w}.</p></body></html>\n`);
            }
            const ed = await launch(app);
            try {
                await signIn(ed.page, S.mg, {contextPath: S.CTX});
                const {WorkflowPage} = require('../../../pages/WorkflowPage.js');
                const {GalleyManager} = require('../../../pages/GalleysPages.js');
                const frame = new WorkflowPage(ed.page, S.CTX, isOPS ? {labels: {publicationGroup: 'Preprint'}} : {});
                const gm = new GalleyManager(ed.page, frame);
                await gm.open(S.id, S.pub);
                for (const w of which) {
                    await gm.openChangeFile(w);
                    await snap(ed.page, `r3-${w}-changefile-${RUN}`);
                    await gm.uploadInWizard({file: v2[w], name: path.basename(v2[w])});
                    await idle(ed.page);
                }
                await snap(ed.page, `r3-after-change-${RUN}`);
                out.changedAt = new Date().toISOString();
                out.rowsAfter = sql(app, `select g.label || '|' || g.galley_id || '|' || g.submission_file_id || '|' || sf.file_id from publication_galleys g join submission_files sf on sf.submission_file_id = g.submission_file_id where g.publication_id = ${S.pub} and g.label like 'HTML%' order by g.label`).split('\n');
            } catch (e) {
                out.changeError = flat(String(e.stack || e), 900);
            } finally {
                await ed.close();
            }
            out.Aout1 = await readerRead(S, 'HTMLA', null, `r3-A-out-1-${RUN}`);
            out.Aout2 = await readerRead(S, 'HTMLA', null, `r3-A-out-2-${RUN}`);
            out.AinMg = await readerRead(S, 'HTMLA', S.mg, `r3-A-in-mg-${RUN}`);
            out.AinAu = await readerRead(S, 'HTMLA', S.au, `r3-A-in-au-${RUN}`);
            out.AinRd = await readerRead(S, 'HTMLA', S.rd, `r3-A-in-rd-${RUN}`);
            if (isOJS) {
                out.Bout = await readerRead(S, 'HTMLB', null, `r3-B-out-${RUN}`);
                out.cacheA = cacheEntry(gid('HTMLA'));
                out.cacheB = cacheEntry(gid('HTMLB'));
                const adm = await launch(app);
                try {
                    await signIn(adm.page, 'admin');
                    await adm.page.goto(app.url('/index.php/index/en/admin'));
                    await idle(adm.page);
                    const s = await snap(adm.page, `r3-admin-${RUN}`);
                    out.adminText = flat(s && s.text && s.text.main, 1500);
                    const btn = adm.page.getByRole('button', {name: 'Delete Data Caches', exact: true});
                    await loc(adm.page, 'Administration: Delete Data Caches', btn);
                    await Promise.all([adm.page.waitForResponse((r) => r.url().includes('clearDataCache'), {timeout: T}), btn.click()]);
                    await adm.page.waitForLoadState('load');
                    await idle(adm.page);
                    await snap(adm.page, `r3-admin-after-clear-${RUN}`);
                    out.clearedTo = strip(adm.page.url());
                } catch (e) {
                    out.clearError = flat(String(e.message || e), 500);
                } finally {
                    await adm.close();
                }
                out.cacheAafterClear = cacheEntry(gid('HTMLA'));
                out.Aout3 = await readerRead(S, 'HTMLA', null, `r3-A-out-after-clear-${RUN}`);
            }
            fact('R3-ojs3', out);
        }
    }

    // ═══════════════════════════════════════════════════════════════════════
    if (PART === 'sitename') {
        if (isOPS) return;
        const G = [{label: 'HTMLS1', locale: 'en', file: fixture(HTML)}, {label: 'HTMLS2', locale: 'en', file: fixture(HTML)}];
        const S = await seed('u46i07es', {galleys: G, formats: [{name: 'HTML', file: 'article.html'}]});
        fact('seed', S);
        const out = {before: sql(app, "select locale || '=' || coalesce(setting_value,'') from site_settings where setting_name = 'title'")};
        let views;
        if (isOMP) {
            const {page, close} = await launch(app);
            try {
                await page.goto(app.url(landingPath(S.CTX, S.id)));
                await idle(page);
                const href = strip(await page.locator(`a[href*="/catalog/view/${S.id}/"]`).first().getAttribute('href'));
                views = {S1: href};
            } finally {
                await close();
            }
        } else {
            views = Object.fromEntries(['HTMLS1', 'HTMLS2'].map((l) => [l.slice(-2), `/index.php/${S.CTX}/article/view/${S.id}/${S.galleys.find((g) => g.label === l).id}`]));
        }
        const src = {};
        for (const [k, v] of Object.entries(views)) src[k] = await frameSrcBlocked(v);
        out.src = src;
        const {page, close} = await launch(app);
        try {
            await signIn(page, S.mg, {contextPath: S.CTX});
            await page.goto(app.url(views.S1));
            await idle(page).catch(() => {});
            const ck = await cookiesOf(page);
            try {
                out.set = await app.api.setSite({title: {en: 'I07E Site Name', fr_CA: 'I07E Nom du site'}});
                out.during = sql(app, "select locale || '=' || coalesce(setting_value,'') from site_settings where setting_name = 'title'");
                out.setOutS1 = cliRequest(src.S1);
                out.setInS1 = cliRequest(src.S1, {cookies: ck});
            } finally {
                out.putBack = await app.api.setSite({title: ''}).catch((e) => `ERR ${e.message}`);
                out.after = sql(app, "select locale || '=' || coalesce(setting_value,'') from site_settings where setting_name = 'title'");
            }
            out.emptyInS1 = cliRequest(src.S1, {cookies: ck});
            if (src.S2) out.emptyOutS2 = cliRequest(src.S2);
            else out.emptyOutS1 = cliRequest(src.S1);
        } finally {
            await close();
        }
        fact('sitename', out);
    }

    // ═══════════════════════════════════════════════════════════════════════
    if (PART === 'rtl') {
        const G = [{label: 'PDF', locale: 'en', file: fixture(PDF)}, ...(isOJS ? [{label: 'HTML', locale: 'en', file: fixture(HTML)}] : [])];
        const S = await seed('u46i07er', {locales: ['en'], galleys: G, formats: [{name: 'PDF', file: 'article.pdf'}]});
        fact('seed', S);
        const siteUrl = app.url('/index.php/index/en/admin/settings');
        const installed = () => sql(app, 'select installed_locales || \' \' || supported_locales from site');
        const out = {siteBefore: installed()};
        const adm = await launch(app);
        const mg = await launch(app);
        const dialogs = [];
        adm.page.on('dialog', (d) => { dialogs.push(d.message()); d.accept().catch(() => {}); });
        async function landSite() {
            await adm.page.goto(siteUrl);
            await idle(adm.page);
            await adm.page.locator('#setup-button').first().click().catch(() => {});
            await adm.page.locator('#languages-button').filter({visible: true}).first().click().catch(() => {});
            await adm.page.locator('#languageGridContainer tr.gridRow').first().waitFor({timeout: T}).catch(() => {});
            await idle(adm.page);
            await sleep(400);
        }
        const siteRows = () => adm.page.locator('#languageGridContainer tbody tr.gridRow').evaluateAll((rs) => rs.map((r) => r.id.replace(/^.*-row-/, '') + ':' + r.innerText.replace(/\s+/g, ' ').trim()));
        async function landJournalLanguages() {
            await mg.page.goto(app.url(`/index.php/${S.CTX}/en/management/settings/website`));
            await idle(mg.page);
            const setup = mg.page.locator('#setup-button').first();
            if (await setup.count()) await setup.click().catch(() => {});
            await mg.page.locator('#languages-button').filter({visible: true}).first().click().catch(() => {});
            await mg.page.locator('#languageGridContainer tr.gridRow').first().waitFor({timeout: T}).catch(() => {});
            await idle(mg.page);
            await sleep(400);
        }
        const uiBox = () => mg.page.locator('#languageGridContainer input[id^="select-cell-ar-uiLocale"]').first();
        async function tickUi(want, name) {
            await landJournalLanguages();
            const b = uiBox();
            const o = {found: await b.count()};
            if (!o.found) {
                o.rows = await mg.page.locator('#languageGridContainer tbody tr.gridRow').evaluateAll((rs) => rs.map((r) => r.id.replace(/^.*-row-/, '')));
                return o;
            }
            o.before = await b.isChecked();
            if (o.before !== want) {
                const w = mg.page.waitForResponse((r) => r.request().method() === 'POST' && /language/i.test(r.url()), {timeout: 60_000}).catch(() => null);
                await b.click();
                const r = await w;
                o.status = r ? r.status() : null;
                await idle(mg.page);
                await sleep(1200);
            }
            await snap(mg.page, name);
            await landJournalLanguages();
            o.afterReload = await uiBox().isChecked().catch(() => null);
            return o;
        }
        /** The direction facts of a reader-facing page. */
        async function dirRead(page) {
            const main = await page.evaluate(() => {
                const box = (sel) => {
                    const e = document.querySelector(sel);
                    if (!e) return null;
                    const r = e.getBoundingClientRect();
                    return {x: Math.round(r.x), w: Math.round(r.width), text: (e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 60)};
                };
                return {
                    htmlLang: document.documentElement.getAttribute('lang'), htmlDir: document.documentElement.getAttribute('dir'),
                    bodyDir: document.body.getAttribute('dir'), bodyDirection: getComputedStyle(document.body).direction,
                    htmlDirection: getComputedStyle(document.documentElement).direction,
                    viewport: window.innerWidth,
                    headerReturn: box('.header_view .return'), headerTitle: box('.header_view .title'), headerDownload: box('.header_view .download'),
                    main: box('.pkp_structure_main'), sidebar: box('.pkp_structure_sidebar'), siteName: box('.pkp_site_name'),
                    iframes: [...document.querySelectorAll('iframe')].map((f) => f.getAttribute('src') && f.getAttribute('src').replace(/^https?:\/\/[^/]+/, '').slice(0, 160)),
                };
            });
            const inner = [];
            for (const f of page.frames()) {
                if (f === page.mainFrame()) continue;
                const v = await f.evaluate(() => ({
                    url: location.pathname.slice(-60),
                    htmlLang: document.documentElement.getAttribute('lang'), htmlDir: document.documentElement.getAttribute('dir'),
                    bodyDirection: document.body ? getComputedStyle(document.body).direction : null,
                    toolbarDirection: document.querySelector('#toolbarContainer') ? getComputedStyle(document.querySelector('#toolbarContainer')).direction : null,
                    sidebarToggleX: document.querySelector('#sidebarToggle, #sidebarToggleButton') ? Math.round(document.querySelector('#sidebarToggle, #sidebarToggleButton').getBoundingClientRect().x) : null,
                })).catch((e) => ({error: String(e.message).slice(0, 120)}));
                inner.push(v);
            }
            return {...main, frames: inner};
        }
        try {
            // Arabic installed on the site
            await signIn(adm.page, 'admin');
            await landSite();
            out.siteRowsBefore = await siteRows();
            if (!out.siteRowsBefore.some((r) => r.startsWith('ar:'))) {
                await adm.page.locator('#languageGridContainer .header a').filter({hasText: 'Install Locale'}).first().click();
                const f = adm.page.locator('form#installLanguageForm').first();
                await f.waitFor({timeout: T});
                await idle(adm.page);
                const box = f.locator('input[type=checkbox][value="ar"]').first();
                out.arOffered = await box.count();
                await box.check();
                await snap(adm.page, `rtl-install-window-${RUN}`);
                const w = adm.page.waitForResponse((r) => /save-install-locale|saveInstallLocale/.test(r.url()), {timeout: 300_000}).catch(() => null);
                await f.getByRole('button', {name: 'Save', exact: true}).first().click();
                const r = await w;
                out.installStatus = r ? r.status() : null;
                await idle(adm.page);
                const s = await snap(adm.page, `rtl-installed-${RUN}`);
                out.installNotices = s && s.notices;
                await landSite();
                out.siteRowsAfterInstall = await siteRows();
            }
            out.siteAfterInstall = installed();
            // the scratch context's manager ticks Arabic under "UI"
            await signIn(mg.page, S.mg, {contextPath: S.CTX});
            out.tickUi = await tickUi(true, `rtl-journal-languages-ar-ui-${RUN}`);
            // signed out: the core page and the reader pages, in Arabic and English
            const reads = {};
            for (const lc of ['ar', 'en']) {
                const {page, close} = await launch(app);
                try {
                    await page.goto(app.url(landingPath(S.CTX, S.id, lc)));
                    await idle(page);
                    const landing = await dirRead(page);
                    await snap(page, `rtl-landing-${lc}-${RUN}`, {dir: landing});
                    const hrefs = isOMP
                        ? await page.locator(`a[href*="/catalog/view/${S.id}/"]`).evaluateAll((els) => els.map((a) => ({text: a.innerText.replace(/\s+/g, ' ').trim(), href: a.getAttribute('href').replace(/^https?:\/\/[^/]+/, '')})))
                        : await galleyLinks(page);
                    reads[lc] = {landing, links: hrefs};
                    for (const l of hrefs) {
                        const kind = /HTML/.test(l.text) ? 'html' : 'pdf';
                        await page.goto(app.url(l.href));
                        await idle(page);
                        await sleep(2500);
                        const d = await dirRead(page);
                        await snap(page, `rtl-reader-${kind}-${lc}-${RUN}`, {dir: d});
                        reads[lc][kind] = d;
                        if (lc === 'ar' && kind === 'pdf') await loc(page, 'PDF reader page: header bar return arrow', page.locator('.header_view .return'));
                    }
                } finally {
                    await close();
                }
            }
            out.reads = reads;
        } catch (e) {
            out.error = flat(String(e.stack || e), 1200);
        } finally {
            // put back: Arabic off the context's UI, then removed from the site
            try {
                out.untickUi = await tickUi(false, `rtl-journal-languages-ar-off-${RUN}`);
            } catch (e) {
                out.untickError = flat(String(e.message), 300);
            }
            try {
                await landSite();
                const row = adm.page.locator('#languageGridContainer tr.gridRow[id$="-row-ar"]').first();
                if (await row.count()) {
                    await row.locator('a.show_extras').first().click();
                    await sleep(400);
                    await adm.page.locator('#languageGridContainer tr[id$="-row-ar-control-row"] a').filter({hasText: /^\s*Remove\s*$/}).first().click();
                    const d = adm.page.locator('[role=dialog]:visible').last();
                    await d.waitFor({timeout: 10_000});
                    out.removeQuestion = flat(await d.innerText(), 300);
                    await d.getByRole('button', {name: 'OK', exact: true}).first().click();
                    await idle(adm.page);
                    await sleep(1500);
                    const s = await snap(adm.page, `rtl-removed-${RUN}`);
                    out.removeNotices = s && s.notices;
                }
                await landSite();
                out.siteRowsAfterRemove = await siteRows();
            } catch (e) {
                out.removeError = flat(String(e.message), 400);
            }
            out.siteAfter = installed();
            out.putBackOk = !/"ar"/.test(out.siteAfter);
            out.dialogs = dialogs;
            fact('rtl', out);
            await adm.close();
            await mg.close();
        }
    }
});
