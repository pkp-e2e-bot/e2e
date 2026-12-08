// U76 claim check, chunk I08C (incidentals row "U76 The Eidos theme",
// 2026-12-07): a published article's page under Eidos logs
// "Undefined variable $citation" from the compiled
// plugins/themes/eidos/templates/components/article/sidebar.blade, beside the
// known galley-link "Undefined variable $labelledBy". Spec:
// docs/specs/U76-the-eidos-theme.md Rule 29 "Download" and "Cite" (408–419),
// note k (the article page), note j's logged warnings, register A24.
// docs/process/briefs/claim-check.md; brief .reports/hk1208/brief-cc-U76.md.
//
// One process, all three apps; OJS does the drive (Eidos is OJS-only on
// main), OMP and OPS get the read-only control (`control`): a published
// work's page on `publicknowledge` signed out, and the "Theme" list as admin.
//
//   PROBE_RUN=r1 PROBE_FEATURE=U76 PROBE_AGENT=ccI08C node bin/probe.js all shared/playwright/checks/U76/I08C/i08c.js
//   PROBE_RUN=r2 …   (the second run: new scratch journals, its own files)
//   PHASES=seed,download,… re-runs named phases on the run's saved state.
//
// Other parts it needs: the OJS fixtures article.pdf, article.html,
// article.xml, and the kit. State between phases: outFile('scratch.json')
// (`scratch-<run>-ojs.json` in .reports/U76/ccI08C/), written by `seed`,
// read by every later phase. No other script.
//
// Phases (OJS, in order): seed, download, paid, cite, noplugin, style,
//   leave, toggle, issue, deftheme, defcite; (all apps) control.
// Every article page visited records the PHP log lines it added (the kit's
// serverLog(), whose filter matches warnings), each compiled t_compile file
// named by the template it was compiled from (`logs` in each fact record).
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
const log = (...a) => console.log('[i08c]', ...a);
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
const fact = (name, data) => { record(`fact-${name}`, data); log(`FACT ${name}:`, flat(J(data), 3000)); };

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
/** The log lines since `from`, each PHP message with its compiled file mapped to its template. */
function logLines(slog, from, contextPath) {
    return slog.since(from, {only: `/${contextPath}/`}).map((l) => {
        const m = /in (\S+\/cache\/t_compile\/[0-9a-f]+\.php) on line (\d+)/.exec(l);
        const msg = l.replace(/^\[[^\]]+\]\s*/, '');
        return m ? {line: flat(msg, 300), template: sourceOf(m[1]), compiledLine: Number(m[2])} : {line: flat(msg, 300)};
    });
}
const summarize = (lines) => {
    const c = {};
    for (const l of lines) {
        const k = [/Undefined variable \$\w+/, /foreach\(\) argument[^,]*/, /PHP (Warning|Notice|Fatal error|Deprecated)/, /\[5\d\d\]/].map((re) => re.exec(l.line)).find(Boolean);
        const key = `${k ? k[0] : flat(l.line, 80)}${l.template ? ` @ ${l.template.replace(/^.*templates\//, '')}` : ''}`;
        c[key] = (c[key] || 0) + 1;
    }
    return c;
};

// ------------------------------------------------------------------ Eidos's galley icons, to name an svg on the page
const norm = (h) => String(h || '').replace(/\s+/g, '').replace(/\/>/g, '>').replace(/<\/path>/g, '');
let ICONS = null;
function iconName(root, svgHtml) {
    if (!ICONS) {
        ICONS = {};
        const dir = path.join(path.resolve(root), 'plugins/themes/eidos/templates/components/icons');
        try { for (const f of fs.readdirSync(dir)) ICONS[f.replace(/\.blade$/, '')] = norm(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (e) { /* no Eidos */ }
    }
    const n = norm(svgHtml);
    const hit = Object.entries(ICONS).find(([, v]) => v === n) || Object.entries(ICONS).find(([, v]) => v.length > 40 && n.includes(v.slice(0, 600)) && v.slice(-200) === n.slice(-200));
    return hit ? hit[0] : `unmatched(${n.length})`;
}

// ------------------------------------------------------------------ the article page, read as data
async function art(page) {
    return page.evaluate(() => {
        const t = (e) => (e ? (e.innerText || '').replace(/\s+/g, ' ').trim() : null);
        const top = document.querySelector('.article-sidebar-top');
        const dl = top ? [...top.querySelectorAll('.article-download-button')] : [];
        return {
            url: location.href, title: document.title,
            h1: t(document.querySelector('.article-header h1')),
            eidos: !!document.querySelector('.article-sidebar'),
            download: dl.map((d) => ({tag: d.tagName, text: t(d), href: d.getAttribute('href'), aria: d.getAttribute('aria-label'),
                srOnly: [...d.querySelectorAll('.sr-only')].map(t), svgs: [...d.querySelectorAll('svg')].map((s) => s.outerHTML),
                html: d.outerHTML.replace(/\s+/g, ' ').slice(0, 700)})),
            galleyLinks: top ? [...top.querySelectorAll('a.galley-link')].map((a) => ({text: t(a), href: a.getAttribute('href'), aria: a.getAttribute('aria-label'), labelledBy: a.getAttribute('aria-labelledby'), cost: t(a.querySelector('.galley-link-cost')), svgs: [...a.querySelectorAll('svg')].map((s) => s.outerHTML)})) : [],
            cite: top ? [...top.querySelectorAll('.article-sidebar-cite-button')].map((b) => ({tag: b.tagName, text: t(b), aria: b.getAttribute('aria-label')})) : null,
            share: top ? !!top.querySelector('.article-sidebar-share-button') : null,
            topText: t(top),
            topButtons: top ? [...top.querySelectorAll('button, a')].map((b) => t(b) || b.getAttribute('aria-label')).filter(Boolean) : null,
            // the Default Theme's galley links and "How to Cite"
            defGalleys: [...document.querySelectorAll('.obj_galley_link, .galleys_links a')].map((a) => ({text: t(a), href: a.getAttribute('href'), cls: a.className})),
            defCite: t(document.querySelector('.item.citation')),
        };
    });
}
/** The article page as data, each svg named by its Eidos icon. */
async function artNamed(page, root) {
    const a = await art(page);
    for (const d of [...a.download, ...a.galleyLinks]) { d.icons = (d.svgs || []).map((h) => iconName(root, h)); delete d.svgs; delete d.html; }
    return a;
}
/** Press a link and watch where it leads (a download, a navigation). */
async function pressAndSee(page, link) {
    const downloads = [];
    const onDl = (d) => downloads.push({url: d.url(), file: d.suggestedFilename()});
    page.on('download', onDl);
    const responses = [];
    const onResp = (r) => { if (r.request().resourceType() === 'document' || /download|view|login|payment/.test(r.url())) responses.push({url: r.url(), status: r.status(), cd: r.headers()['content-disposition'] || null, ct: r.headers()['content-type'] || null}); };
    page.on('response', onResp);
    const href = await link.getAttribute('href').catch(() => null);
    const before = page.url();
    await link.click();
    await sleep(3500);
    await idle(page).catch(() => {});
    page.off('download', onDl); page.off('response', onResp);
    return {href, before, after: page.url(), title: await page.title().catch(() => null), downloads, responses: responses.slice(0, 8)};
}

const ISSUE = {volume: 1, number: 1, year: 2025};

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
            await page.goto(app.url(`/index.php/${app.contextPath}/en/${isOJS ? 'issue/current' : app.name === 'omp' ? 'catalog' : 'preprints'}`));
            await idle(page);
            const href = await page.locator(isOJS ? '.obj_article_summary .title a' : app.name === 'omp' ? '.obj_monograph_summary a.title, .obj_monograph_summary a' : '.obj_article_summary .title a').first().getAttribute('href').catch(() => null);
            out.listUrl = page.url(); out.href = href;
            if (!href) {
                const s0 = await snap(page, 'ctl-list-pk-visitor');
                out.list = {eidos: await page.locator('.article-sidebar, .article-sidebar-cite-button, header.header-desktop').count(), main: flat(s0.text && s0.text.main, 300)};
            } else {
                const r = await page.goto(href);
                await idle(page);
                await snap(page, 'ctl-work-pk-visitor');
                out.page = {status: r ? r.status() : null, url: page.url(),
                    eidos: await page.locator('.article-sidebar, .article-sidebar-cite-button, .article-download-button, header.header-desktop').count(),
                    howToCite: await page.getByText('How to Cite', {exact: true}).count()};
            }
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
        const mk = async (key, prefix, users, extra) => {
            const t = tag(prefix);
            const spec = {tag: t, users: users(t), ...extra, context: {name: `I08C ${key} ${t}`, acronym: `I8${key}`, ...(extra.context || {})}};
            const r = await app.api.createContext(spec);
            S[key] = {tag: t, path: r.path, id: r.contextId, issues: r.issues, users: r.users};
            log(`seeded ${key}: ${r.path} id=${r.contextId}`);
            return r;
        };
        const eidos = {theme: 'eidos'};
        const pl = (csl) => ({plugins: {eidostheme: {enabled: true}, ...(csl ? {citationstylelanguageplugin: {enabled: true}} : {})}});
        // A: the galley shapes, the citation plugin on
        await mk('A', 'u76i08ca', (t) => [{username: `${t}mgr`, roles: ['manager']}, {username: `${t}au`, roles: ['author'], givenName: 'Ada', familyName: 'Author'}, {username: `${t}rdr`, roles: ['reader']}],
            {...eidos, ...pl(true), issues: [{...ISSUE, published: true, datePublished: '2025-01-05'}]});
        // N: the citation plugin never enabled (a scratch journal's default)
        await mk('N', 'u76i08cn', (t) => [{username: `${t}mgr`, roles: ['manager']}, {username: `${t}au`, roles: ['author'], givenName: 'Nia', familyName: 'Plain'}],
            {...eidos, plugins: {eidostheme: {enabled: true}}, issues: [{...ISSUE, published: true}]});
        // S: the style settings and the plugin's off/on
        await mk('S', 'u76i08cs', (t) => [{username: `${t}mgr`, roles: ['manager']}, {username: `${t}au`, roles: ['author'], givenName: 'Sam', familyName: 'Style'}],
            {...eidos, ...pl(true), issues: [{...ISSUE, published: true}]});
        save();
    });
    // P (Eidos) and PD (the Default Theme twin): subscriptions with an article fee
    if (on('seed')) await sect('seed-paid', async () => {
        const paidSpec = (t, theme) => ({
            tag: t, context: {name: `I08C ${theme ? 'P' : 'PD'} ${t}`, acronym: theme ? 'I8P' : 'I8PD'},
            users: [{username: `${t}mgr`, roles: ['manager']}, {username: `${t}au`, roles: ['author'], givenName: 'Pia', familyName: 'Paid'},
                {username: `${t}sub`, roles: ['reader']}, {username: `${t}nosub`, roles: ['reader']}],
            ...(theme ? {theme: 'eidos', plugins: {eidostheme: {enabled: true}, citationstylelanguageplugin: {enabled: true}}} : {plugins: {citationstylelanguageplugin: {enabled: true}}}),
            publishingMode: 'subscription',
            payments: {enabled: true, currency: 'CAD', paymentPluginName: 'ManualPayment', manualInstructions: 'I08C pay by cheque.', purchaseArticleFee: 5, purchaseIssueFee: 7},
            subscriptionTypes: [{name: 'I08C Individual', cost: 10, currency: 'CAD', duration: 12}],
            subscriptions: [{user: `${t}sub`, type: 'I08C Individual'}],
            issues: [{...ISSUE, published: true, accessStatus: 'subscription'}],
        });
        for (const [key, prefix, theme] of [['P', 'u76i08cp', true], ['PD', 'u76i08cd', false]]) {
            if (S[key] && S[key].id) continue;
            const t = tag(prefix);
            const r = await app.api.createContext(paidSpec(t, theme));
            S[key] = {tag: t, path: r.path, id: r.contextId, issues: r.issues, users: r.users, subscriptions: r.subscriptions};
            log(`seeded ${key}: ${r.path} id=${r.contextId}`);
        }
        save();
    });
    if (on('seed')) await sect('seed-subs', async () => {
        const sub = async (C, key, title, extra) => {
            const r = await app.api.createSubmission({tag: `${C.tag}${key}`, context: C.path, submitter: `${C.tag}au`, title, submitted: true, published: true, issue: ISSUE, ...extra});
            C.arts = C.arts || {};
            C.arts[key] = {id: r.submissionId, pub: r.publicationId, galleys: r.galleys};
            log(`  ${C.path} ${key}: ${r.submissionId}/${r.publicationId}`);
            save();
            return r;
        };
        const PDF = {label: 'PDF', file: 'article.pdf'};
        const {A, N, S: St, P, PD} = S;
        await sub(A, 'one', 'I08C One Galley', {galleys: [PDF]});
        await sub(A, 'jatshidden', 'I08C One Galley And Unpublished JATS', {galleys: [PDF], jats: {file: 'article.xml', makePublic: false}});
        await sub(A, 'two', 'I08C Two Galleys', {galleys: [PDF, {label: 'HTML', file: 'article.html'}]});
        await sub(A, 'supp', 'I08C Supplementary', {galleys: [PDF, {label: 'Data', file: 'article.pdf', genre: 'Data Set'}]});
        await sub(A, 'jats', 'I08C Public JATS', {galleys: [PDF], jats: {file: 'article.xml', makePublic: true}});
        await sub(A, 'jatsonly', 'I08C Public JATS No Galley', {jats: {file: 'article.xml', makePublic: true}});
        await sub(A, 'none', 'I08C No Galley', {});
        await sub(N, 'one', 'I08C Plain Article', {galleys: [PDF]});
        await sub(St, 'one', 'I08C Style Article', {galleys: [PDF]});
        for (const C of [P, PD]) {
            await sub(C, 'one', 'I08C Paid One', {galleys: [PDF]});
            await sub(C, 'two', 'I08C Paid Two', {galleys: [PDF, {label: 'HTML', file: 'article.html'}]});
        }
        fact('seed', Object.fromEntries(Object.entries(S).filter(([k]) => !k.startsWith('_')).map(([k, v]) => [k, {path: v.path, id: v.id, arts: v.arts && Object.fromEntries(Object.entries(v.arts).map(([a, x]) => [a, x.id]))}])));
        note(`I08C ${process.env.PROBE_RUN || ''}: scratch journals A ${S.A.path} (Eidos, CSL on; one, jatshidden, two, supp, jats, jatsonly, none), N ${S.N.path} (Eidos, CSL never on), S ${S.S.path} (Eidos, CSL on; style + off/on), P ${S.P.path} (Eidos, subscription, fee CAD 5; sub/nosub readers), PD ${S.PD.path} (Default Theme twin of P)`);
    });

    const {A, N, P, PD} = S;
    const St = S.S;
    if (!A || !A.arts) { log('no state: run the seed phase first'); return; }
    const mgr = (C) => `${C.tag}mgr`;

    const {page, context, close} = await launch(app);
    const dialogs = [];
    page.on('dialog', async (d) => { dialogs.push({type: d.type(), message: d.message(), url: page.url(), at: Date.now()}); await d.accept().catch(() => {}); });
    const slog = serverLog(app);
    const asUser = async (u) => { await signIn(page, u); await idle(page); };
    const visitor = async () => { await signOut(page).catch(() => {}); };
    /** Open a page of a journal, settled; returns its status and the PHP log lines it added. */
    const go = async (C, p) => {
        const from = slog.mark();
        const r = await page.goto(app.url(`/index.php/${C.path}/en/${p}`));
        await idle(page); await sleep(500);
        const lines = logLines(slog, from, C.path);
        return {status: r ? r.status() : null, logs: lines, logSummary: summarize(lines)};
    };
    const article = (C, key) => go(C, `article/view/${C.arts[key].id}`);
    const openPlugins = async (C) => {
        await page.goto(app.url(`/index.php/${C.path}/en/management/settings/website`));
        await idle(page);
        await page.locator('#plugins-button').first().click(); await idle(page);
        const row = page.locator('tr.gridRow[id$="-row-citationstylelanguageplugin"]');
        await row.waitFor({timeout: T});
        return row;
    };
    const openCslSettings = async (C) => {
        const row = await openPlugins(C);
        const arrow = row.locator('a.show_extras');
        if (await arrow.count()) { await arrow.click(); await sleep(500); }
        const link = row.locator('xpath=following-sibling::tr[1]').getByRole('link', {name: 'Settings', exact: true});
        await link.click();
        const form = page.locator('form#citationStyleLanguageSettingsForm, form:has(input[name="primaryCitationStyle"])').first();
        await form.waitFor({timeout: T});
        await idle(page); await sleep(500);
        return form;
    };
    const readCslForm = (form) => form.evaluate((f) => ({
        primary: [...f.querySelectorAll('input[name="primaryCitationStyle"]')].map((i) => ({v: i.value, c: i.checked, l: (i.closest('label') || i.parentElement).innerText.trim()})),
        enabled: [...f.querySelectorAll('input[name="enabledCitationStyles[]"]')].map((i) => ({v: i.value, c: i.checked})),
        downloads: [...f.querySelectorAll('input[name="enabledCitationDownloads[]"]')].map((i) => ({v: i.value, c: i.checked})),
        headings: [...f.querySelectorAll('legend, .label, h3, label.sub_label')].map((x) => x.innerText.trim()).filter(Boolean).slice(0, 12),
    }));
    /** The "How to Cite" window as data. */
    const readCite = async (dlg) => dlg.evaluate((d) => {
        const t = (e) => (e ? (e.innerText || '').replace(/\s+/g, ' ').trim() : null);
        const sel = d.querySelector('select');
        const lab = sel && sel.id ? d.querySelector(`label[for="${sel.id}"]`) : null;
        return {
            title: t(d.querySelector('h1, h2, [class*="title"]')),
            citation: t(d.querySelector('[aria-live="polite"]')),
            selectLabel: t(lab), selectAria: sel && sel.getAttribute('aria-label'),
            selected: sel && sel.value, selectedIndex: sel ? sel.selectedIndex : null, shown: sel && sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex].textContent.trim() : null, options: sel ? [...sel.options].map((o) => `${o.value}=${o.textContent.trim()}`) : null,
            buttons: [...d.querySelectorAll('button, a')].map((b) => ({text: t(b) || b.getAttribute('aria-label'), disabled: b.disabled || false, href: b.getAttribute('href')})),
            alerts: [...d.querySelectorAll('[role="alert"]')].map(t),
            text: t(d),
        };
    });
    const citeRequests = [];
    page.on('response', (r) => { if (/citationstylelanguage\//.test(r.url())) citeRequests.push({url: r.url().replace(/^.*index\.php/, ''), status: r.status(), ct: r.headers()['content-type'] || null, at: Date.now()}); });

    try {
        // ============================================================ download: Rule 29's "Download" (A, every galley shape)
        if (on('download')) await sect('download', async () => {
            await visitor();
            const out = {};
            for (const key of ['one', 'jatshidden', 'two', 'supp', 'jats', 'jatsonly', 'none']) {
                const v = await article(A, key);
                await snap(page, `dl-${key}-article-visitor`);
                const a = await artNamed(page, app.root);
                const o = {status: v.status, logSummary: v.logSummary, logs: v.logs, download: a.download, galleyLinks: a.galleyLinks, cite: a.cite, topButtons: a.topButtons};
                const btn = page.locator('.article-sidebar-top .article-download-button').first();
                const kind = await btn.evaluate((e) => e.tagName).catch(() => null);
                o.kind = kind;
                if (key === 'one') await loc(page, 'Article page (Eidos): "Download" link (one galley)', page.locator('.article-sidebar-top a.article-download-button'));
                if (kind === 'A') {
                    o.press = await pressAndSee(page, btn);
                    await snap(page, `dl-${key}-after-press`);
                } else if (kind) {
                    await btn.click(); await sleep(800);
                    await snap(page, `dl-${key}-list-open`);
                    o.list = await page.locator('.article-download-downloads a').evaluateAll((els) => els.map((x) => ({text: (x.innerText || '').replace(/\s+/g, ' ').trim(), href: x.getAttribute('href'), aria: x.getAttribute('aria-label')})));
                    o.listAria = await page.locator('.article-download-downloads').ariaSnapshot().catch(() => null);
                    if (key === 'two') await loc(page, 'Article page (Eidos): "Download" button (two or more downloads)', page.locator('.article-sidebar-top button.article-download-button'));
                    const items = page.locator('.article-download-downloads a');
                    const n = await items.count();
                    o.presses = [];
                    for (let i = 0; i < n; i++) {
                        if (i > 0) { await article(A, key); await page.locator('.article-sidebar-top button.article-download-button').first().click(); await sleep(800); }
                        const it = page.locator('.article-download-downloads a').nth(i);
                        o.presses.push(await pressAndSee(page, it));
                        await snap(page, `dl-${key}-after-item${i}`);
                    }
                }
                out[key] = o;
            }
            // a signed-in Reader on the one-galley and two-galley articles
            await asUser(`${A.tag}rdr`);
            for (const key of ['one', 'two']) {
                const v = await article(A, key);
                await snap(page, `dl-${key}-article-reader`);
                const a = await artNamed(page, app.root);
                out[`${key}-reader`] = {status: v.status, logSummary: v.logSummary, download: a.download, cite: a.cite};
            }
            await visitor();
            fact('download', out);
        });

        // ============================================================ paid: the padlock (P, Eidos) and the Default Theme (PD)
        if (on('paid')) await sect('paid', async () => {
            const out = {};
            for (const [who, user] of [['visitor', null], ['nosub', 'nosub'], ['sub', 'sub'], ['mgr', 'mgr']]) {
                for (const C of [P, PD]) {
                    const k = C === P ? 'P' : 'PD';
                    if (user) await asUser(`${C.tag}${user}`); else await visitor();
                    for (const key of ['one', 'two']) {
                        const v = await article(C, key);
                        await snap(page, `pd-${k}-${key}-${who}`);
                        const a = await artNamed(page, app.root);
                        const o = {status: v.status, logSummary: v.logSummary, logs: v.logs, download: a.download, galleyLinks: a.galleyLinks, defGalleys: a.defGalleys};
                        if (k === 'P') {
                            o.topAria = await page.locator('.article-sidebar-top').ariaSnapshot().catch(() => null);
                            const btn = page.locator('.article-sidebar-top .article-download-button').first();
                            const kind = await btn.evaluate((e) => e.tagName).catch(() => null);
                            o.kind = kind;
                            if (kind === 'BUTTON') {
                                await btn.click(); await sleep(800);
                                await snap(page, `pd-${k}-${key}-${who}-list-open`);
                                o.list = (await page.locator('.article-download-downloads a').evaluateAll((els) => els.map((x) => ({text: (x.innerText || '').replace(/\s+/g, ' ').trim(), href: x.getAttribute('href'), cost: (x.querySelector('.galley-link-cost') || {}).innerText || null, svgs: [...x.querySelectorAll('svg')].map((s) => s.outerHTML)})))).map((x) => { x.icons = x.svgs.map((h) => iconName(app.root, h)); delete x.svgs; return x; });
                                o.listAria = await page.locator('.article-download-downloads').ariaSnapshot().catch(() => null);
                                const first = page.locator('.article-download-downloads a').first();
                                if (await first.count()) { o.press = await pressAndSee(page, first); await snap(page, `pd-${k}-${key}-${who}-after-press`); }
                            } else if (kind === 'A') {
                                if (key === 'one' && who === 'visitor') await loc(page, 'Article page (Eidos): the locked galley\'s "Download" (padlock)', btn);
                                o.press = await pressAndSee(page, btn);
                                await snap(page, `pd-${k}-${key}-${who}-after-press`);
                            }
                        } else {
                            o.galleysText = flat(await page.locator('.item.galleys, .galleys_links').first().innerText().catch(() => null), 300);
                            o.galleysAria = await page.locator('.item.galleys, .galleys_links').first().ariaSnapshot().catch(() => null);
                        }
                        out[`${k}-${key}-${who}`] = o;
                    }
                }
            }
            await visitor();
            fact('paid', out);
        });

        // ============================================================ cite: Rule 29's "Cite" (A, plugin on, defaults)
        if (on('cite')) await sect('cite', async () => {
            await visitor();
            await context.grantPermissions(['clipboard-read', 'clipboard-write'], {origin: new URL(app.url('/')).origin}).catch(() => {});
            const out = {};
            const v = await article(A, 'one');
            out.page = {status: v.status, logSummary: v.logSummary, logs: v.logs};
            const cite = page.locator('button.article-sidebar-cite-button');
            out.citeCount = await cite.count();
            out.citeName = await cite.first().evaluate((b) => ({text: b.innerText.trim(), aria: b.getAttribute('aria-label')})).catch(() => null);
            await loc(page, 'Article page (Eidos): "Cite" button', cite);
            if (out.citeCount) {
                citeRequests.length = 0;
                await cite.first().click(); await sleep(1200); await idle(page);
                const dlg = page.getByRole('dialog').last();
                await snap(page, 'ct-01-cite-window-visitor');
                out.window = await readCite(dlg);
                out.windowAria = await dlg.ariaSnapshot().catch(() => null);
                const sel = dlg.getByRole('combobox', {name: 'More Citation Formats'});
                await loc(page, 'Article page (Eidos): "How to Cite" format list ("Selected format")', sel);
                // choose Vancouver: the citation rewritten in place?
                await sel.selectOption('vancouver'); await sleep(1500); await idle(page);
                await snap(page, 'ct-02-cite-vancouver');
                out.vancouver = await readCite(dlg);
                // and another (MLA), then back to APA
                await sel.selectOption('modern-language-association'); await sleep(1500); await idle(page);
                out.mla = await readCite(dlg);
                await sel.selectOption('apa'); await sleep(1500); await idle(page);
                out.backToApa = await readCite(dlg);
                out.requests = citeRequests.slice();
                // "Copy to clipboard", pressed alone
                const copy = dlg.getByRole('button', {name: 'Copy to clipboard', exact: true});
                await loc(page, 'How to Cite: "Copy to clipboard"', copy);
                await page.evaluate(() => navigator.clipboard.writeText('I08C-BEFORE')).catch(() => {});
                await copy.click(); await sleep(250);
                out.copyApa = {window: await readCite(dlg), clipboard: await page.evaluate(() => navigator.clipboard.readText()).catch((e) => `ERR ${e.message}`)};
                await sleep(2500);
                await sel.selectOption('vancouver'); await sleep(1500); await idle(page);
                await page.evaluate(() => navigator.clipboard.writeText('I08C-BEFORE')).catch(() => {});
                await copy.click();
                await sleep(250);
                out.copyAt250 = await readCite(dlg);
                await snap(page, 'ct-03-cite-after-copy');
                out.clipboard = await page.evaluate(() => navigator.clipboard.readText()).catch((e) => `ERR ${e.message}`);
                out.copyHtml = await page.evaluate(async () => {
                    try { const items = await navigator.clipboard.read(); for (const it of items) if (it.types.includes('text/html')) return (await (await it.getType('text/html')).text()).slice(0, 600); } catch (e) { return `ERR ${e.message}`; }
                    return null;
                });
                await sleep(2500);
                out.copyAt2750 = await readCite(dlg);
                // the window's "Close"
                const closeBtn = dlg.getByRole('button', {name: /Close/});
                out.closeButtons = await closeBtn.count();
                if (out.closeButtons) { await closeBtn.first().click(); await sleep(600); }
                out.dialogAfterClose = await page.getByRole('dialog').count();
                await snap(page, 'ct-04-after-close');
                // reopened: which style does it show now?
                await cite.first().click(); await sleep(1200); await idle(page);
                out.reopened = await readCite(page.getByRole('dialog').last());
                await snap(page, 'ct-05-cite-reopened');
                out.focusBeforeEscape = await page.evaluate(() => { const a = document.activeElement; return a ? `${a.tagName} ${(a.innerText || a.getAttribute('aria-label') || '').trim().slice(0, 40)} in-dialog=${!!a.closest('[role=dialog]')}` : null; });
                await page.keyboard.press('Escape'); await sleep(1500);
                out.dialogAfterEscape = await page.getByRole('dialog').count();
                out.dialogAfterEscapeVisible = await page.getByRole('dialog').filter({hasText: 'How to Cite'}).isVisible().catch(() => null);
                await snap(page, 'ct-06-after-escape');
            }
            // the Cite window on the two-galley article (another article)
            await article(A, 'two');
            out.twoCite = await page.locator('button.article-sidebar-cite-button').count();
            fact('cite', out);
        });

        // ============================================================ noplugin: N, the plugin never on
        if (on('noplugin')) await sect('noplugin', async () => {
            await visitor();
            const out = {};
            const v = await article(N, 'one');
            await snap(page, 'np-01-N-article-visitor');
            const a = await artNamed(page, app.root);
            out.visitor = {status: v.status, logSummary: v.logSummary, logs: v.logs, cite: a.cite, topButtons: a.topButtons, howToCite: await page.getByText('How to Cite').count()};
            const v2 = await article(N, 'one');
            out.visitorAgain = {logSummary: v2.logSummary};
            // the manager's Plugins list: the premise
            await asUser(mgr(N));
            const row = await openPlugins(N);
            await snap(page, 'np-02-N-plugins-mgr');
            out.row = await row.evaluate((r) => ({name: (r.querySelector('td .label') || {}).innerText, ticked: (r.querySelector('input[type=checkbox]') || {}).checked}));
            await visitor();
            fact('noplugin', out);
        });

        // ============================================================ style: the journal's chosen style and fewer styles (S)
        if (on('style')) await sect('style', async () => {
            const out = {};
            await visitor();
            const v0 = await article(St, 'one');
            out.before = {logSummary: v0.logSummary};
            await asUser(mgr(St));
            let form = await openCslSettings(St);
            await snap(page, 'st-01-csl-settings-mgr');
            out.formBefore = await readCslForm(form);
            await loc(page, 'CSL plugin settings window: "Primary citation format" radio (MLA)', form.locator('input[name="primaryCitationStyle"][value="modern-language-association"]'));
            const readArticleCite = async (name) => {
                await visitor();
                const v = await article(St, 'one');
                const c = page.locator('button.article-sidebar-cite-button');
                const o = {status: v.status, logSummary: v.logSummary, cite: await c.count()};
                if (o.cite) {
                    await c.first().click(); await sleep(1200); await idle(page);
                    const dlg = page.getByRole('dialog').last();
                    o.window = await readCite(dlg);
                    await snap(page, name);
                    // a format chosen from the list: rewritten in place?
                    await dlg.getByRole('combobox', {name: 'More Citation Formats'}).selectOption('vancouver'); await sleep(1500); await idle(page);
                    o.afterVancouver = await readCite(dlg);
                    await page.keyboard.press('Escape'); await sleep(600);
                }
                return o;
            };
            // primary MLA, every style ticked
            await form.locator('input[name="primaryCitationStyle"][value="modern-language-association"]').check();
            for (const b of await form.locator('input[name="enabledCitationStyles[]"]').all()) await b.setChecked(true);
            const saved0 = page.waitForResponse((r) => /citationstylelanguage|manage/.test(r.url()) && r.request().method() === 'POST', {timeout: T}).catch(() => null);
            await form.getByRole('button', {name: 'OK', exact: true}).click();
            const sr0 = await saved0;
            out.save0 = {status: sr0 ? sr0.status() : null};
            await idle(page); await sleep(800);
            out.mlaAll = await readArticleCite('st-04a-cite-mla-primary-all-styles');
            await asUser(mgr(St));
            form = await openCslSettings(St);
            // primary MLA; only APA, MLA and Vancouver ticked under "Additional Citation Formats"; the window's "OK" saves
            await form.locator('input[name="primaryCitationStyle"][value="modern-language-association"]').check();
            const keep = ['apa', 'modern-language-association', 'vancouver'];
            for (const b of await form.locator('input[name="enabledCitationStyles[]"]').all()) {
                const val = await b.getAttribute('value');
                await b.setChecked(keep.includes(val));
            }
            const saved = page.waitForResponse((r) => /citationstylelanguage|manage/.test(r.url()) && r.request().method() === 'POST', {timeout: T}).catch(() => null);
            await form.getByRole('button', {name: 'OK', exact: true}).click();
            const sr = await saved;
            out.save1 = {status: sr ? sr.status() : null, url: sr ? sr.url().replace(/^.*index\.php/, '') : null};
            await idle(page); await sleep(1000);
            await snap(page, 'st-02-after-save-mgr');
            out.dialogsOpenAfterSave = await page.getByRole('dialog').count();
            await page.reload(); await idle(page);
            form = await openCslSettings(St);
            out.formAfterReload = await readCslForm(form);
            await snap(page, 'st-03-csl-settings-reopened-mgr');
            // the article page as a visitor (MLA primary, three styles ticked)
            out.mla = await readArticleCite('st-05-cite-mla-primary');
            // the primary a style that is not ticked as enabled (IEEE)
            await asUser(mgr(St));
            form = await openCslSettings(St);
            await form.locator('input[name="primaryCitationStyle"][value="ieee"]').check();
            const saved2 = page.waitForResponse((r) => /citationstylelanguage|manage/.test(r.url()) && r.request().method() === 'POST', {timeout: T}).catch(() => null);
            await form.getByRole('button', {name: 'OK', exact: true}).click();
            const sr2 = await saved2;
            out.save2 = {status: sr2 ? sr2.status() : null};
            await idle(page); await sleep(800);
            await snap(page, 'st-06-after-save-ieee-mgr');
            out.ieee = await readArticleCite('st-07-cite-ieee-primary-not-enabled');
            fact('style', out);
        });

        // ============================================================ leave: the settings window left with a change unsaved
        if (on('leave')) await sect('leave', async () => {
            const out = {};
            await asUser(mgr(St));
            let form = await openCslSettings(St);
            out.before = (await readCslForm(form)).primary.filter((p) => p.c).map((p) => p.v);
            await form.locator('input[name="primaryCitationStyle"][value="apa"]').check();
            const n0 = dialogs.length;
            const win = page.getByRole('dialog').last();
            const x = win.getByRole('button', {name: /Close/}).first();
            out.closeName = await x.evaluate((b) => b.innerText.trim() || b.getAttribute('aria-label')).catch(() => null);
            await x.click(); await sleep(1000);
            out.browserDialogs = dialogs.slice(n0);
            out.windowsAfter = await page.getByRole('dialog').count();
            await snap(page, 'lv-01-after-close-unsaved-mgr');
            form = await openCslSettings(St);
            out.after = (await readCslForm(form)).primary.filter((p) => p.c).map((p) => p.v);
            await snap(page, 'lv-02-reopened-mgr');
            await visitor();
            fact('leave', out);
        });

        // ============================================================ toggle: the plugin off, then on again (S)
        if (on('toggle')) await sect('toggle', async () => {
            const out = {};
            await asUser(mgr(St));
            let row = await openPlugins(St);
            const box = row.locator('input[type=checkbox]');
            await box.click();
            const win = page.getByRole('dialog').filter({hasText: 'Are you sure you want to disable this plugin?'});
            await win.waitFor({timeout: T});
            await snap(page, 'tg-01-disable-window-mgr');
            await win.getByRole('button', {name: 'OK', exact: true}).click();
            await idle(page); await sleep(1000);
            out.offTicked = await box.isChecked().catch(() => null);
            await visitor();
            const v1 = await article(St, 'one');
            await snap(page, 'tg-02-article-plugin-off-visitor');
            const a1 = await artNamed(page, app.root);
            out.off = {status: v1.status, logSummary: v1.logSummary, logs: v1.logs, cite: a1.cite, topButtons: a1.topButtons};
            await asUser(mgr(St));
            row = await openPlugins(St);
            await row.locator('input[type=checkbox]').click();
            await idle(page); await sleep(1500);
            out.onTicked = await row.locator('input[type=checkbox]').isChecked().catch(() => null);
            await visitor();
            const v2 = await article(St, 'one');
            await snap(page, 'tg-03-article-plugin-on-again-visitor');
            const a2 = await artNamed(page, app.root);
            out.on = {status: v2.status, logSummary: v2.logSummary, logs: v2.logs, cite: a2.cite};
            const cite = page.locator('button.article-sidebar-cite-button');
            if (await cite.count()) {
                await cite.first().click(); await sleep(1200); await idle(page);
                out.on.window = await readCite(page.getByRole('dialog').last());
                await snap(page, 'tg-04-cite-after-reenable');
                await page.keyboard.press('Escape'); await sleep(400);
            }
            fact('toggle', out);
        });

        // ============================================================ issue: note j's warnings on the issue page (A)
        if (on('issue')) await sect('issue', async () => {
            await visitor();
            const issueId = A.issues && A.issues[0] && (A.issues[0].id || A.issues[0].issueId);
            const v = await go(A, issueId ? `issue/view/${issueId}` : 'issue/current');
            await snap(page, 'is-01-issue-visitor');
            const galleyLinks = await page.locator('a.galley-link').count();
            const v2 = await go(A, '');
            fact('issue', {issueId, status: v.status, logSummary: v.logSummary, galleyLinksOnPage: galleyLinks, home: {status: v2.status, logSummary: v2.logSummary}});
        });

        // ============================================================ deftheme: the Default Theme's article page with the plugin on (PD), and the run's dialogs
        if (on('deftheme')) await sect('deftheme', async () => {
            await visitor();
            const v = await article(PD, 'one');
            await snap(page, 'dt-01-PD-article-visitor');
            const a = await artNamed(page, app.root);
            fact('deftheme', {status: v.status, logSummary: v.logSummary, defCite: flat(a.defCite, 300), defGalleys: a.defGalleys, dialogs});
        });
        // ============================================================ defcite: the Default Theme's "How to Cite" on PD (the downloadable formats Eidos's window lacks)
        if (on('defcite')) await sect('defcite', async () => {
            await visitor();
            const out = {};
            const v = await article(PD, 'one');
            out.status = v.status;
            const more = page.getByRole('button', {name: 'More Citation Formats'});
            out.moreCount = await more.count();
            await loc(page, 'Article page (Default Theme): "More Citation Formats"', more);
            if (out.moreCount) {
                await more.first().click(); await sleep(800);
                await snap(page, 'dc-01-PD-more-formats-open');
                out.list = await page.locator('.citation_formats').first().evaluate((e) => ({text: e.innerText.replace(/\s+/g, ' ').trim(),
                    links: [...e.querySelectorAll('a')].map((a) => ({text: a.innerText.replace(/\s+/g, ' ').trim(), href: (a.getAttribute('href') || '').replace(/^.*index\.php/, '')}))})).catch((e) => `ERR ${e.message}`);
                const ris = page.getByRole('link', {name: /RIS/});
                if (await ris.count()) {
                    const dl = page.waitForEvent('download', {timeout: 10_000}).catch(() => null);
                    await ris.first().click();
                    const d = await dl;
                    out.risDownload = d ? d.suggestedFilename() : null;
                }
            }
            // Eidos's window on A: any download offered?
            await article(A, 'one');
            await page.locator('button.article-sidebar-cite-button').first().click(); await sleep(1200); await idle(page);
            const dlg = page.getByRole('dialog').last();
            out.eidos = {downloadsInWindow: await dlg.getByText(/RIS|BibTeX|Download Citation/).count(), text: (await readCite(dlg)).text};
            await snap(page, 'dc-02-A-eidos-cite-window');
            fact('defcite', out);
        });
    } finally {
        await close();
    }
});
