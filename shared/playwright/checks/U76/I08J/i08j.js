// U76 claim check, chunk I08J (incidentals row "U76 The Eidos theme",
// 2026-12-08): under Eidos, signed out, an issue with an empty description
// still gets the description block and its "Read More" (the Default Theme
// prints none); the issue page's <meta name="description"> holds the stored
// description's HTML with apostrophes escaped twice; the PHP log gains
// "Undefined variable $description" and "$head" beside the known
// $pubIdPlugins warning. Spec: docs/specs/U76-the-eidos-theme.md Rule 5 (the
// page frame, 150–162), Rule 17 (287–298), Rule 22 (345–354), Rule 24
// (362–366), notes w, i, j and register A13, A17, A19, A20, A22, A53, A54.
// docs/process/briefs/claim-check.md; brief .reports/hk1208/brief-cc-U76b.md.
//
// One process, all three apps; OJS does the drive (Eidos is OJS-only on
// main), OMP and OPS get the read-only control (`control`): the
// `publicknowledge` home page signed out and the "Theme" list as admin.
//
//   PROBE_RUN=r1 PROBE_NOTES_FEATURE=U76 PROBE_FEATURE=U76 PROBE_AGENT=ccI08J node bin/probe.js all shared/playwright/checks/U76/I08J/i08j.js
//   PROBE_RUN=r2 …   (the second run: new scratch journals, its own files)
//   PHASES=seed,issue,… re-runs named phases on the run's saved state.
//
// Other parts it needs: the OJS fixtures article.pdf and
// profile-image-400.png, and the kit. State between phases:
// outFile('scratch.json') (`scratch-<run>-ojs.json` in .reports/U76/ccI08J/),
// written by `seed`, read by every later phase. No other script.
//
// Scratch journals (OJS, per run), every one signed out:
//   E  Eidos, blocks issue-summary + issue-toc; issue 1 (title "Tides & <Reefs>",
//      description with an apostrophe and HTML) and issue 2 (current, no
//      description); journal summary with an apostrophe; one article each.
//   D  the Default Theme twin of E (the control).
//   A  Eidos, the same blocks, "Issue Table of Contents" galleys, DOIs on, two
//      sections; one issue (current): cover, full-issue galley "PDF", a long
//      description with an apostrophe and HTML; an announcement "News & Events <2026>".
//   O  Eidos, the same blocks; the current issue's description one line.
//   Z  Eidos, the same blocks, no issue.
// Phases (OJS, in order): seed, pages, logs, frame, press; (all apps) control.
// Every public page visited records the PHP log lines it added (the kit's
// serverLog(), whose default filter matches warnings, and every request
// line of the visit, so another agent's warnings can be told apart), each
// compiled t_compile file named by the template it was compiled from.
// No assertions: every screen is recorded with screen()/shot(); the fact-*
// records carry what the report cites.
const fs = require('fs');
const path = require('path');
const {forEachApp, launch, signIn, signOut, screen, shot, record, loc, note, idle, tag, outFile, sql, serverLog} =
    require('../../../probe');

const T = 20_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ONLY = process.env.PHASES ? process.env.PHASES.split(',') : null;
const on = (p) => !ONLY || ONLY.includes(p);
const log = (...a) => console.log('[i08j]', ...a);
const flat = (s, n = 400) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
const J = (o) => JSON.stringify(o);

async function sect(name, fn) {
    try { await fn(); } catch (e) { log(`[${name} FAILED]`, flat(e.stack || e.message, 900)); record(`fail-${name}`, {error: flat(e.stack || e.message, 2000)}); }
}
async function snap(page, name, extra) {
    let s;
    try { s = await screen(page); } catch (e) { s = {url: page.url(), error: flat(e.message, 200)}; }
    if (extra) s.extra = extra;
    record(name, s);
    await shot(page, name).catch(() => {});
    return s;
}
const fact = (name, data) => { record(`fact-${name}`, data); log(`FACT ${name}:`, flat(J(data), 2500)); };

// ------------------------------------------------------------------ the PHP log, per page
const compiledSource = {};
function sourceOf(file) {
    if (compiledSource[file] !== undefined) return compiledSource[file];
    let src = null;
    try {
        const m = /\/\*\*PATH (\S+?) ENDPATH\*\*\//.exec(fs.readFileSync(file, 'utf8'));
        if (m) src = m[1].replace(/^.*?\/checkouts\/[^/]+\//, '');
    } catch (e) { src = null; }
    compiledSource[file] = src;
    return src;
}
const ALL = /./;
/** The log since `from`: warnings mapped to their templates, and the raw lines (requests too) for attribution. */
function logRead(app, from, contextPath) {
    const raw = serverLog(app, {match: ALL}).since(from);
    const mine = raw.filter((l) => !/\/index\.php\//.test(l) || l.includes(`/${contextPath}/`));
    const warn = serverLog(app).since(from, {only: `/${contextPath}/`}).map((l) => {
        const m = /in (\S+\/cache\/t_compile\/[0-9a-f]+\.php) on line (\d+)/.exec(l);
        const msg = l.replace(/^\[[^\]]+\]\s*/, '');
        return m ? {line: flat(msg, 300), template: sourceOf(m[1]), compiledLine: Number(m[2])} : {line: flat(msg, 300)};
    });
    const foreign = raw.filter((l) => /\/index\.php\//.test(l) && !l.includes(`/${contextPath}/`)).length;
    return {warnings: warn, summary: summarize(warn), foreignRequests: foreign, raw: mine.slice(0, 40).map((l) => flat(l, 260))};
}
function summarize(lines) {
    const c = {};
    for (const l of lines) {
        const k = [/Undefined variable \$\w+/, /foreach\(\) argument[^,]*/, /failed to handle the hook \S+/, /PHP (Warning|Notice|Fatal error|Deprecated)/, /\[5\d\d\]/].map((re) => re.exec(l.line)).find(Boolean);
        const key = `${k ? k[0] : flat(l.line, 80)}${l.template ? ` @ ${l.template.replace(/^.*templates\//, '')}` : ''}`;
        c[key] = (c[key] || 0) + 1;
    }
    return c;
}

// ------------------------------------------------------------------ readers
/** The page's head and frame: title, meta description (as the DOM reads it and as the server sent it), header/main/footer, skip links. */
async function frame(page) {
    return page.evaluate(() => {
        const t = (e) => (e ? (e.innerText || '').replace(/\s+/g, ' ').trim() : null);
        const md = document.querySelector('meta[name="description"]');
        return {
            url: location.href, title: document.title,
            metaDescription: md ? md.getAttribute('content') : null, metaCount: document.querySelectorAll('meta[name="description"]').length,
            header: !!document.querySelector('header.header-desktop, header.header-mobile'),
            main: !!document.querySelector('main, #skip-to-main'),
            footer: !!document.querySelector('footer.footer, footer'),
            h1: [...document.querySelectorAll('h1')].map(t).filter(Boolean),
            skipLinks: [...document.querySelectorAll('.skip-links a, a.skip-link, a[class*="skip"]')].map((a) => ({text: (a.textContent || '').replace(/\s+/g, ' ').trim(), href: a.getAttribute('href')})),
            eidos: !!document.querySelector('header.header-desktop'),
        };
    });
}
/** The raw <meta name="description"> as the server sent it (the attribute's source text). */
async function rawMeta(page) {
    const r = await page.request.get(page.url()).catch(() => null);
    if (!r) return null;
    const html = await r.text();
    const m = /<meta name="description"[^>]*>/i.exec(html);
    return {status: r.status(), tag: m ? m[0].slice(0, 1200) : null};
}
async function issueData(page, scope = 'body') {
    return page.evaluate((sel) => {
        const t = (e) => (e ? (e.innerText || '').replace(/\s+/g, ' ').trim() : null);
        const vis = (e) => !!(e && e.getClientRects().length && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden');
        const host = document.querySelector(sel);
        const root = host && host.querySelector('.issue-toc');
        if (!root) return {noToc: true};
        const desc = root.querySelector('.issue-toc-description');
        return {
            cover: [...root.querySelectorAll('.issue-toc-cover img')].map((i) => ({src: (i.getAttribute('src') || '').replace(/^.*\//, ''), alt: i.getAttribute('alt')})),
            headingTag: (root.querySelector('.issue-toc-identification') || {}).tagName,
            vol: t(root.querySelector('.issue-toc-vol')), year: t(root.querySelector('.issue-toc-year')), title: t(root.querySelector('.issue-toc-title')),
            galleys: [...root.querySelectorAll('.issue-toc-galleys a')].map((a) => ({text: t(a), href: a.getAttribute('href'), aria: a.getAttribute('aria-label'), tag: a.tagName, cls: a.className})),
            metadata: [...root.querySelectorAll('.issue-toc-metadata')].map(t),
            description: desc ? {
                present: true, visible: vis(desc), text: t(desc).slice(0, 400), html: desc.innerHTML.replace(/\s+/g, ' ').trim().slice(0, 600),
                inner: (desc.querySelector('.html-text') || {}).innerHTML, open: desc.dataset.open, maxHeight: desc.style.maxHeight,
                height: Math.round(desc.getBoundingClientRect().height), cls: desc.className.replace(/\s+/g, ' ').trim(),
                buttons: [...desc.querySelectorAll('button')].map((b) => ({text: (b.textContent || '').replace(/\s+/g, ' ').trim(), visible: vis(b), box: (() => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })(), expanded: b.getAttribute('aria-expanded')})),
            } : {present: false},
            order: [...root.querySelectorAll('.issue-toc-header > *')].map((e) => e.className.replace(/\s+/g, ' ').trim().slice(0, 50)),
            sections: [...root.querySelectorAll('.issue-toc-section')].map((s) => ({
                name: t(s.querySelector('.issue-toc-section-name')),
                articles: [...s.querySelectorAll('.article-summary')].map((a) => ({
                    section: t(a.querySelector('.article-summary-section')), title: t(a.querySelector('.article-summary-title')), authors: t(a.querySelector('.article-summary-authors')),
                    galleyRoot: a.querySelector('.article-summary-galley-root') ? t(a.querySelector('.article-summary-galley-root')) : null,
                    imgs: a.querySelectorAll('img').length, text: t(a).slice(0, 200),
                })),
            })),
            hasDOI: /DOI/.test(t(root)),
            text: t(root).slice(0, 1500),
            after: root.parentElement ? [...root.parentElement.children].filter((c) => c !== root).map((c) => t(c).slice(0, 200)) : [],
        };
    }, scope);
}
async function homeData(page) {
    return page.evaluate(() => {
        const t = (e) => (e ? (e.innerText || '').replace(/\s+/g, ' ').trim() : null);
        const vis = (e) => !!(e && e.getClientRects().length && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden');
        const blocks = [...document.querySelectorAll('.homepage-blocks > section, section[class*="homepage-block-"]')].map((b) => (b.className.match(/homepage-block-[\w-]+/) || [b.className])[0]);
        const sb = document.querySelector('section.homepage-block-issue-summary');
        let summary = null;
        if (sb) {
            const d = sb.querySelector('.issue-summary-description');
            const after = d ? getComputedStyle(d, '::after') : null;
            const r = d ? d.getBoundingClientRect() : null;
            summary = {
                cover: [...sb.querySelectorAll('.issue-summary-cover img')].map((i) => (i.getAttribute('src') || '').replace(/^.*\//, '')),
                placeholder: sb.querySelector('.issue-summary-cover svg, .issue-summary-cover [class*="placeholder"]') ? (sb.querySelector('.issue-summary-cover').innerHTML.replace(/\s+/g, ' ').slice(0, 160)) : null,
                vol: t(sb.querySelector('.issue-summary-vol')), year: t(sb.querySelector('.issue-summary-year')), title: t(sb.querySelector('.issue-summary-title')),
                description: d ? {text: t(d).slice(0, 400), html: d.innerHTML.replace(/\s+/g, ' ').trim().slice(0, 400), box: [Math.round(r.width), Math.round(r.height)], scrollH: d.scrollHeight,
                    lineHeight: getComputedStyle(d).lineHeight, after: {content: after.content, top: after.top, height: after.height, bg: after.backgroundImage.slice(0, 120)}} : null,
                actions: [...sb.querySelectorAll('.issue-summary-actions a, .issue-summary-actions button')].map((a) => ({text: t(a), href: a.getAttribute('href'), tag: a.tagName})),
                text: t(sb).slice(0, 800),
            };
        }
        const tb = document.querySelector('section.homepage-block-issue-toc');
        return {blocks, summary, tocBlock: tb ? {text: t(tb).slice(0, 1000), links: [...tb.querySelectorAll('a')].map((a) => t(a)).filter(Boolean).slice(0, 20), viewAll: [...tb.querySelectorAll('a')].filter((a) => /View All Issues/.test(a.innerText)).length,
            srHeading: t(tb.querySelector('h2'))} : null,
        afterToc: tb ? [...tb.parentElement.children].slice([...tb.parentElement.children].indexOf(tb) + 1).map((x) => x.className.slice(0, 60)) : null,
        viewAllAnywhere: [...document.querySelectorAll('a')].filter((a) => /View All Issues/.test(a.innerText) && vis(a)).map((a) => a.getAttribute('href'))};
    });
}
/** The Default Theme's issue table of contents (issue_toc.tpl): its description block, if any. */
async function defIssueData(page) {
    return page.evaluate(() => {
        const t = (e) => (e ? (e.innerText || '').replace(/\s+/g, ' ').trim() : null);
        const root = document.querySelector('.obj_issue_toc') || document.body;
        const desc = root.querySelector('.description');
        return {
            heading: t(document.querySelector('.page_issue h1, h1')),
            description: desc ? {text: t(desc), html: desc.innerHTML.replace(/\s+/g, ' ').trim().slice(0, 300)} : null,
            readMore: [...document.querySelectorAll('a, button')].filter((a) => /Read More/i.test(a.innerText)).map((a) => t(a)),
            heading2: [...root.querySelectorAll('.heading, .sections h2')].map(t).slice(0, 8),
            text: t(root).slice(0, 1200),
        };
    });
}
/** Tab from the top of the page: where each of the first five presses lands. */
async function tabs(page, n = 5) {
    await page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); window.scrollTo(0, 0); });
    const out = [];
    for (let i = 0; i < n; i++) {
        await page.keyboard.press('Tab'); await sleep(150);
        out.push(await page.evaluate(() => {
            const a = document.activeElement; const r = a.getBoundingClientRect();
            return {text: (a.innerText || a.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 60), href: a.getAttribute('href'), onScreen: r.width > 2 && r.height > 2 && r.top >= 0, el: (a.outerHTML || '').replace(/\s+/g, ' ').slice(0, 140)};
        }));
    }
    return out;
}
/** Press a link and record what follows: a download (Content-Disposition) or the page landed on. */
async function pressAndSee(page, link) {
    const downloads = [];
    const onDl = (d) => downloads.push({url: d.url(), file: d.suggestedFilename()});
    page.on('download', onDl);
    const responses = [];
    const onResp = (r) => { if (r.request().resourceType() === 'document' || /download|view/.test(r.url())) responses.push({url: r.url(), status: r.status(), cd: r.headers()['content-disposition'] || null, ct: r.headers()['content-type'] || null}); };
    page.on('response', onResp);
    const href = await link.getAttribute('href').catch(() => null);
    const before = page.url();
    await link.click();
    await sleep(5000);
    await idle(page).catch(() => {});
    page.off('download', onDl); page.off('response', onResp);
    return {href, before, after: page.url(), title: await page.title().catch(() => null), downloads, responses: responses.slice(0, 10), iframes: await page.locator('iframe').count()};
}

const APOS_DESC = '<p>The editors\' <strong>choice</strong> for spring &amp; "notes" from the field.</p>';
const LONG_DESC = '<p>The editors\' <strong>choice</strong> of this issue. ' + 'Its pages gather work on tides, reefs and the long coastlines of the north. '.repeat(16) + '</p><p>Last words: I08J END.</p>';
const ONE_DESC = '<p>A one-line description of the issue.</p>';
const JOURNAL_DESC = '<p>The journal\'s <strong>summary</strong>.</p>';
const BLOCKS = ['homepage-blocks.issue-summary', 'homepage-blocks.issue-toc'];

forEachApp(async (app) => {
    const isOJS = app.name === 'ojs';
    const STATE = outFile('scratch.json');
    const S = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : {};
    const save = () => fs.writeFileSync(STATE, JSON.stringify(S, null, 2));

    // ================================================================ control (all apps, read only)
    if (on('control')) await sect('control', async () => {
        const {page, close} = await launch(app);
        try {
            const out = {};
            const r = await page.goto(app.url(`/index.php/${app.contextPath}/en`));
            await idle(page);
            await snap(page, 'ctl-home-pk-visitor');
            out.home = {status: r ? r.status() : null, ...(await frame(page)), issueBlocks: await page.locator('section.homepage-block-issue-summary, section.homepage-block-issue-toc, .issue-toc').count(),
                readMore: await page.getByRole('button', {name: 'Read More'}).count()};
            await signIn(page, 'admin');
            await page.goto(app.url(`/index.php/${app.contextPath}/en/management/settings/website`));
            await idle(page);
            await page.locator('#appearance-button').first().click(); await idle(page);
            await page.locator('#theme-button').first().click(); await idle(page);
            const sel = page.locator('[role="tabpanel"]#theme select').first();
            await sel.waitFor({timeout: T});
            await snap(page, 'ctl-theme-tab-admin');
            out.themeOptions = await sel.evaluate((s) => [...s.options].map((o) => `${o.value}=${o.textContent.trim()}`));
            out.eidosDir = fs.existsSync(path.join(path.resolve(app.root), 'plugins/themes/eidos'));
            await signOut(page).catch(() => {});
            fact('control', out);
        } finally { await close(); }
    });
    if (!isOJS) return;

    // ================================================================ seed
    if (on('seed')) await sect('seed', async () => {
        for (const k of Object.keys(S)) delete S[k];
        const users = (t) => [{username: `${t}mgr`, roles: ['manager']}, {username: `${t}au`, roles: ['author'], givenName: 'Ada', familyName: 'Author'}];
        const eidos = (extra = {}) => ({theme: 'eidos', plugins: {eidostheme: {enabled: true}}, themeOptions: {homepageBlocks: BLOCKS, ...extra}});
        const mk = async (key, prefix, extra) => {
            const t = tag(prefix);
            const spec = {tag: t, users: users(t), ...extra, context: {name: `I08J ${key} ${t}`, acronym: `I8J${key}`, ...(extra.context || {})}};
            const r = await app.api.createContext(spec);
            S[key] = {tag: t, path: r.path, id: r.contextId, issues: r.issues, announcements: r.announcements};
            log(`seeded ${key}: ${r.path} id=${r.contextId} issues=${J(r.issues)}`);
            save();
            return r;
        };
        const EIssues = [
            {volume: 1, number: 1, year: 2025, published: true, datePublished: '2025-03-01', description: APOS_DESC},
            {volume: 1, number: 2, year: 2025, published: true, datePublished: '2025-09-01'},
        ];
        await mk('E', 'u76i08je', {...eidos(), context: {description: {en: JOURNAL_DESC}}, issues: EIssues});
        await mk('D', 'u76i08jd', {context: {description: {en: JOURNAL_DESC}}, issues: EIssues});
        await mk('A', 'u76i08ja', {...eidos({issueToc: 'galleys'}),
            enableDois: true, doiPrefix: '10.1234', enabledDoiTypes: ['publication', 'issue'], doiCreationTime: 'publication',
            sections: [{title: 'Articles', abbrev: 'ART'}, {title: 'Reviews', abbrev: 'REV'}],
            enableAnnouncements: true,
            announcements: [{title: {en: 'News & Events <2026>'}, descriptionShort: {en: '<p>Short text.</p>'}, description: {en: '<p>Full text.</p>'}}],
            issues: [{volume: 2, number: 2, year: 2025, published: true, datePublished: '2025-06-01', description: LONG_DESC,
                coverImage: {file: 'profile-image-400.png', altText: 'I08J issue cover'}, galleys: [{label: 'PDF', file: 'article.pdf'}]}]});
        await mk('O', 'u76i08jo', {...eidos(), issues: [{volume: 3, number: 1, year: 2025, published: true, datePublished: '2025-02-01', description: ONE_DESC}]});
        await mk('Z', 'u76i08jz', {...eidos()});

        const sub = async (C, key, title, extra) => {
            const r = await app.api.createSubmission({tag: `${C.tag}${key}`, context: C.path, submitter: `${C.tag}au`, title, submitted: true, published: true, ...extra});
            C.arts = C.arts || {};
            C.arts[key] = {id: r.submissionId, pub: r.publicationId};
            save();
            return r;
        };
        for (const C of [S.E, S.D]) {
            await sub(C, 'n1', 'I08J Networks & species', {issue: {volume: 1, number: 1, year: 2025}, galleys: [{label: 'PDF', file: 'article.pdf'}]});
            await sub(C, 'n2', 'I08J Empty Issue Article', {issue: {volume: 1, number: 2, year: 2025}, galleys: [{label: 'PDF', file: 'article.pdf'}]});
        }
        await sub(S.A, 'a1', 'I08J Tides Article', {issue: {volume: 2, number: 2, year: 2025}, section: 'ART', galleys: [{label: 'PDF', file: 'article.pdf'}]});
        await sub(S.A, 'a2', 'I08J Reefs Article', {issue: {volume: 2, number: 2, year: 2025}, section: 'ART', galleys: [{label: 'PDF', file: 'article.pdf'}]});
        await sub(S.A, 'r1', 'I08J Coastline Review', {issue: {volume: 2, number: 2, year: 2025}, section: 'REV', galleys: [{label: 'PDF', file: 'article.pdf'}]});
        await sub(S.O, 'o1', 'I08J One Line Article', {issue: {volume: 3, number: 1, year: 2025}});

        // what no key sets: the issue's title (E/D issue 1 "Tides & <Reefs>", A "Coasts Issue")
        const setTitle = (iss, title) => {
            sql(app, `DELETE FROM issue_settings WHERE issue_id = ${iss} AND locale = 'en' AND setting_name = 'title'`);
            sql(app, `INSERT INTO issue_settings (issue_id, locale, setting_name, setting_value) VALUES (${iss}, 'en', 'title', '${title}')`);
            sql(app, `UPDATE issues SET show_title = 1 WHERE issue_id = ${iss}`);
        };
        for (const C of [S.E, S.D]) {
            C.i1 = C.issues.find((x) => String(x.number) === '1').id;
            C.i2 = C.issues.find((x) => String(x.number) === '2').id;
            setTitle(C.i1, 'Tides & <Reefs>');
        }
        S.A.i = S.A.issues[0].id; S.O.i = S.O.issues[0].id;
        setTitle(S.A.i, 'Coasts Issue');
        S.A.ann = S.A.announcements && S.A.announcements[0] && S.A.announcements[0].id;
        S.stored = {};
        for (const [k, iss] of [['E1', S.E.i1], ['E2', S.E.i2], ['A', S.A.i], ['O', S.O.i]]) {
            S.stored[k] = sql(app, `SELECT locale || '|' || setting_name || '|' || setting_value FROM issue_settings WHERE issue_id = ${iss} AND setting_name IN ('description', 'title') ORDER BY setting_name, locale`);
        }
        S.stored.Edesc = sql(app, `SELECT locale || '|' || setting_value FROM journal_settings WHERE journal_id = ${S.E.id} AND setting_name = 'description'`);
        S.stored.Adoi = sql(app, `SELECT d.doi FROM issues i LEFT JOIN dois d ON d.doi_id = i.doi_id WHERE i.issue_id = ${S.A.i}`);
        S.stored.themes = sql(app, `SELECT j.path || '|' || s.setting_value FROM journals j JOIN journal_settings s ON s.journal_id = j.journal_id AND s.setting_name = 'themePluginPath' WHERE j.journal_id IN (${['E', 'D', 'A', 'O', 'Z'].map((k) => S[k].id).join(',')})`);
        save();
        fact('seed', {paths: Object.fromEntries(['E', 'D', 'A', 'O', 'Z'].map((k) => [k, S[k].path])), stored: S.stored, arts: Object.fromEntries(['E', 'D', 'A', 'O'].map((k) => [k, S[k].arts]))});
        note(`I08J ${process.env.PROBE_RUN || ''}: scratch journals E ${S.E.path} (Eidos; issue 1 "Tides & <Reefs>" with an apostrophe+HTML description, issue 2 current with none), D ${S.D.path} (Default Theme twin of E), A ${S.A.path} (Eidos; issueToc galleys, DOIs, cover, full-issue PDF, long description, announcement), O ${S.O.path} (one-line current description), Z ${S.Z.path} (no issue); blocks issue-summary + issue-toc`);
    });

    const {E, D, A, O, Z} = S;
    if (!E || !E.arts) { log('no state: run the seed phase first'); return; }

    const {page, close} = await launch(app);
    const dialogs = [];
    page.on('dialog', async (d) => { dialogs.push({type: d.type(), message: d.message(), url: page.url(), at: Date.now()}); await d.accept().catch(() => {}); });
    const slog = serverLog(app);
    /** Open a page of a journal signed out, settled; returns status, frame and the PHP log it added. */
    const go = async (C, p, name) => {
        const from = slog.mark();
        const r = await page.goto(app.url(`/index.php/${C.path}${p}`));
        await idle(page); await sleep(700);
        const s = await snap(page, name);
        const f = await frame(page);
        const lg = logRead(app, from, C.path);
        return {status: r ? r.status() : null, title: s.title, frame: f, log: lg};
    };
    try {
        await signOut(page).catch(() => {});

        // ============================================================ pages: the issue and home pages, both themes, the incidental's three claims
        if (on('pages')) await sect('pages', async () => {
            const out = {};
            // E: the empty current issue on its page, at issue/current and on the home page
            out.E_issue2 = await go(E, `/en/issue/view/${E.i2}`, 'pg-01-E-issue2-empty-eidos');
            out.E_issue2.data = await issueData(page);
            out.E_issue2.rawMeta = await rawMeta(page);
            await loc(page, 'Issue page (Eidos): the description block', page.locator('.issue-toc-description'));
            await loc(page, 'Issue page (Eidos): "Read More" of the description', page.locator('.issue-toc-description').getByRole('button', {name: 'Read More'}));
            out.E_current = await go(E, '/en/issue/current', 'pg-02-E-current-empty-eidos');
            out.E_current.data = await issueData(page);
            out.E_home = await go(E, '/en', 'pg-03-E-home-empty-eidos');
            out.E_home.home = await homeData(page);
            out.E_home.toc = await issueData(page, 'section.homepage-block-issue-toc');
            out.E_home.rawMeta = await rawMeta(page);
            await loc(page, 'Home (Eidos): the "Current Issue (Table of Contents)" block\'s description', page.locator('section.homepage-block-issue-toc .issue-toc-description'));
            await loc(page, 'Home (Eidos): the "Current Issue (Summary)" block\'s description', page.locator('section.homepage-block-issue-summary .issue-summary-description'));
            // E issue 1: the apostrophe and HTML description, the meta tag
            out.E_issue1 = await go(E, `/en/issue/view/${E.i1}`, 'pg-04-E-issue1-apos-eidos');
            out.E_issue1.data = await issueData(page);
            out.E_issue1.rawMeta = await rawMeta(page);
            // D: the Default Theme twin
            out.D_issue2 = await go(D, `/en/issue/view/${D.i2}`, 'pg-05-D-issue2-empty-default');
            out.D_issue2.data = await defIssueData(page);
            out.D_issue2.rawMeta = await rawMeta(page);
            out.D_home = await go(D, '/en', 'pg-06-D-home-empty-default');
            out.D_home.data = await defIssueData(page);
            out.D_home.rawMeta = await rawMeta(page);
            out.D_issue1 = await go(D, `/en/issue/view/${D.i1}`, 'pg-07-D-issue1-apos-default');
            out.D_issue1.data = await defIssueData(page);
            out.D_issue1.rawMeta = await rawMeta(page);
            // A: the long description, cover, galley, DOI, sections; its home blocks with "Issue Table of Contents" galleys
            out.A_issue = await go(A, `/en/issue/view/${A.i}`, 'pg-08-A-issue-long-eidos');
            out.A_issue.data = await issueData(page);
            out.A_issue.rawMeta = await rawMeta(page);
            out.A_home = await go(A, '/en', 'pg-09-A-home-eidos');
            out.A_home.home = await homeData(page);
            out.A_home.toc = await issueData(page, 'section.homepage-block-issue-toc');
            // O: the one-line description
            out.O_issue = await go(O, `/en/issue/view/${O.i}`, 'pg-10-O-issue-oneline-eidos');
            out.O_issue.data = await issueData(page);
            out.O_home = await go(O, '/en', 'pg-11-O-home-eidos');
            out.O_home.home = await homeData(page);
            out.O_home.toc = await issueData(page, 'section.homepage-block-issue-toc');
            // Z: no issue
            out.Z_home = await go(Z, '/en', 'pg-12-Z-home-noissue-eidos');
            out.Z_home.home = await homeData(page);
            out.Z_current = await go(Z, '/en/issue/current', 'pg-13-Z-current-noissue-eidos');
            out.Z_current.notice = await page.evaluate(() => [...document.querySelectorAll('main .notice, main [class*="notice"]')].map((n) => ({text: n.innerText.replace(/\s+/g, ' ').trim(), cls: n.className, role: n.getAttribute('role')})));
            for (const k of Object.keys(out)) log('page', k, out[k].status, out[k].title, J(out[k].log.summary), 'meta=', flat(out[k].frame.metaDescription, 160));
            fact('pages', out);
        });

        // ============================================================ logs: where "$description" and "$head" come from (pages beside the issue and home pages)
        if (on('logs')) await sect('logs', async () => {
            const out = {};
            const gid = sql(app, `SELECT g.galley_id FROM publication_galleys g WHERE g.publication_id = ${A.arts.a1.pub} ORDER BY g.galley_id LIMIT 1`).trim();
            for (const [k, C, p] of [['E_login', E, '/en/login'], ['A_archive', A, '/en/issue/archive'], ['A_galleyViewer', A, `/en/article/view/${A.arts.a1.id}/${gid}`],
                ['E_issue1', E, `/en/issue/view/${E.i1}`], ['E_home', E, '/en'], ['Z_current', Z, '/en/issue/current']]) {
                const v = await go(C, p, `lg-${k}`);
                out[k] = {status: v.status, title: v.title, url: v.frame.url, summary: v.log.summary, warnings: v.log.warnings, foreignRequests: v.log.foreignRequests};
                log('logs', k, v.status, J(v.log.summary));
            }
            fact('logs', out);
        });

        // ============================================================ frame: Rule 5 (skip links, tab title, A53, A54, A13) on the pages Eidos draws
        if (on('frame')) await sect('frame', async () => {
            const out = {};
            const visits = [
                ['home', A, '/en'], ['homeIndex', A, '/en/index'], ['issue', A, `/en/issue/view/${A.i}`], ['article', A, `/en/article/view/${A.arts.a1.id}`],
                ['about', A, '/en/about'], ['announcement', A, `/en/announcement/view/${A.ann}`], ['announcements', A, '/en/announcement'], ['archive', A, '/en/issue/archive'],
                ['E_issue1', E, `/en/issue/view/${E.i1}`], ['E_article_amp', E, `/en/article/view/${E.arts.n1.id}`], ['Z_current', Z, '/en/issue/current'],
                ['D_home', D, '/en'], ['D_issue1', D, `/en/issue/view/${D.i1}`],
            ];
            for (const [k, C, p] of visits) {
                const v = await go(C, p, `fr-${k}`);
                v.tabs = await tabs(page);
                v.rawTitle = await page.request.get(page.url()).then(async (r) => (/<title>([\s\S]*?)<\/title>/.exec(await r.text()) || [])[1]).catch(() => null);
                out[k] = v;
                log('frame', k, v.status, J(v.title), 'raw', J(v.rawTitle), 'tabs', J(v.tabs.map((x) => x.text)));
            }
            await loc(page, 'Eidos page: the skip links', page.locator('.skip-links a'));
            // the home page reached through the header's logo (and "Home" if the menu has it)
            await page.goto(app.url(`/index.php/${A.path}/en/issue/view/${A.i}`)); await idle(page);
            const logo = page.locator('.header-desktop-context a').first();
            await loc(page, 'Eidos header: the logo / journal-name link', logo);
            out.viaLogo = {href: await logo.getAttribute('href').catch(() => null)};
            await logo.click(); await page.waitForLoadState('load'); await idle(page);
            out.viaLogo.url = page.url(); out.viaLogo.title = await page.title();
            await snap(page, 'fr-home-via-logo');
            out.menu = await page.evaluate(() => [...document.querySelectorAll('header.header-desktop nav a')].map((a) => ({text: a.innerText.trim(), href: a.getAttribute('href')})));
            fact('frame', out);
        });

        // ============================================================ press: the controls the claims name, each pressed alone
        if (on('press')) await sect('press', async () => {
            const out = {};
            // "Read More" on A's issue page (long) and on E's empty issue page
            for (const [k, C, p] of [['A_issue', A, `/en/issue/view/${A.i}`], ['E_issue2', E, `/en/issue/view/${E.i2}`], ['A_homeToc', A, '/en'], ['E_homeToc', E, '/en']]) {
                await page.goto(app.url(`/index.php/${C.path}${p}`)); await idle(page); await sleep(500);
                const scope = k.endsWith('homeToc') ? 'section.homepage-block-issue-toc ' : '';
                const rm = page.locator(`${scope}.issue-toc-description`).getByRole('button', {name: 'Read More'}).first();
                const r = {count: await rm.count(), visible: await rm.isVisible().catch(() => false)};
                r.before = await issueData(page, k.endsWith('homeToc') ? 'section.homepage-block-issue-toc' : 'body').then((d) => d.description);
                if (r.visible) {
                    await rm.click(); await sleep(800);
                    r.after = await issueData(page, k.endsWith('homeToc') ? 'section.homepage-block-issue-toc' : 'body').then((d) => d.description);
                    r.visibleAfter = await rm.isVisible().catch(() => false);
                    await snap(page, `pr-readmore-${k}`);
                }
                out[`readMore_${k}`] = r;
            }
            // "View Latest Issue" and "View All Issues" in E's summary block
            for (const name of ['View Latest Issue', 'View All Issues']) {
                await page.goto(app.url(`/index.php/${E.path}/en`)); await idle(page);
                const l = page.locator('section.homepage-block-issue-summary').getByRole('link', {name, exact: true});
                const r = {count: await l.count()};
                if (r.count) {
                    await l.first().click(); await page.waitForLoadState('load'); await idle(page);
                    r.url = page.url(); r.title = await page.title();
                    await snap(page, `pr-summary-${name.replace(/\s+/g, '-').toLowerCase()}`);
                }
                out[`summary_${name}`] = r;
            }
            // "Current" in the menu: E (the empty current issue) and Z (none)
            for (const [k, C] of [['E', E], ['Z', Z]]) {
                await page.goto(app.url(`/index.php/${C.path}/en`)); await idle(page);
                const l = page.locator('header.header-desktop nav').getByRole('link', {name: 'Current', exact: true}).first();
                const r = {count: await l.count()};
                if (r.count) {
                    const from = slog.mark();
                    r.href = await l.getAttribute('href');
                    await l.click(); await page.waitForLoadState('load'); await idle(page); await sleep(500);
                    r.url = page.url(); r.title = await page.title();
                    r.h1 = await page.locator('h1').allInnerTexts();
                    r.notice = await page.locator('main .notice, main [class*="notice"]').allInnerTexts().catch(() => []);
                    r.log = logRead(app, from, C.path);
                    await snap(page, `pr-current-${k}`);
                }
                out[`current_${k}`] = r;
            }
            // the full-issue galley "PDF" on A's issue page
            await page.goto(app.url(`/index.php/${A.path}/en/issue/view/${A.i}`)); await idle(page);
            const gl = page.locator('.issue-toc-galleys a.issue-galley').first();
            await loc(page, 'Issue page (Eidos): the full-issue galley button', gl);
            if (await gl.count()) {
                const from = slog.mark();
                out.fullIssue = await pressAndSee(page, gl);
                out.fullIssue.log = logRead(app, from, A.path);
                await snap(page, 'pr-full-issue-pressed');
            }
            out.dialogs = dialogs;
            fact('press', out);
        });
    } finally { await close(); }
});
