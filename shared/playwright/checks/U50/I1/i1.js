// U50 claim check, chunk I1 (incidentals row "U50 Issues", 2026-12-08): an
// issue titled `Tides & <Reefs>` keeps the angle-bracket part in its page's
// heading but loses it in the browser tab. Spec: docs/specs/U50-issues.md,
// the issue page's Fields row "Heading" (line 140) and Rule 2 (170–180),
// notes h, v, w. Brief .reports/hk-1209/brief-cc-U50.md.
//
// OJS only (OMP and OPS have no issues). One scratch journal per run, with
// English and French (UI and forms); every issue is made on screen as its
// manager through Issues › "Create Issue", then published through the row's
// "Publish Issue"; the reads are signed out.
//
//   PROBE_RUN=r1 PROBE_NOTES_FEATURE=U50 PROBE_FEATURE=U50 PROBE_AGENT=ccI1 node bin/probe.js ojs shared/playwright/checks/U50/I1/i1.js
//   PROBE_RUN=r2 …   (the second run: a new scratch journal, its own files)
//   PHASES=seed,create,window,publish,edit,article,reader,mail re-runs named phases on the run's saved state.
//
// No other script; the kit's fixtures only (none uploaded). State between
// phases: outFile('state.json') (`state-<run>-ojs.json` in .reports/U50/ccI1/),
// written by `seed`, read and extended by every later phase.
//
// Issues (keys, box ticks, values):
//   A  all four: Vol 1 No 1 2025, title "Tides & <Reefs>"  -> published last, email ticked (current)
//   B  Volume + Year: Vol 2 (No 3 typed, unticked) 2026, no title
//   C  Title alone: "Solo Title" (Vol 3 No 1 2027 typed, unticked)
//   D  all four: Vol 4 No 1 2028, title in French only "Numéro spécial I1"
//   E  Year + Title: 2029, "Year First" (Vol 5 No 1 typed, unticked)
//   G  all four: Vol 6 No 1 2030, title "Ebb < Flow" (a lone "<")
//   P  all four: Vol 7 No 1 2031, title "Plain Tides" (the control with no "<")
// An article ("U50I1 Reef Survey") is seeded published into A after A's publish.
// No assertions: every screen is recorded with screen()/shot(); fact-* records
// carry what the report cites.
const fs = require('fs');
const {forEachApp, launch, signIn, signOut, screen, shot, record, loc, note, idle, tag, outFile, sql, drainJobs} =
    require('../../../probe');

const T = 20_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ONLY = process.env.PHASES ? process.env.PHASES.split(',') : null;
const on = (p) => !ONLY || ONLY.includes(p);
const log = (...a) => console.log('[u50i1]', ...a);
const flat = (s, n = 400) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
const J = (o) => JSON.stringify(o);
const fact = (name, data) => { record(`fact-${name}`, data); log(`FACT ${name}:`, flat(J(data), 3000)); };

const ISSUES = {
    A: {v: 1, n: 1, y: 2025, title: 'Tides & <Reefs>', boxes: {Volume: true, Number: true, Year: true, Title: true}, find: 'Vol. 1 No. 1 (2025)'},
    B: {v: 2, n: 3, y: 2026, boxes: {Volume: true, Number: false, Year: true, Title: false}, find: 'Vol. 2 (2026)'},
    C: {v: 3, n: 1, y: 2027, title: 'Solo Title', boxes: {Volume: false, Number: false, Year: false, Title: true}, find: 'Solo Title'},
    D: {v: 4, n: 1, y: 2028, titleFr: 'Numéro spécial I1', boxes: {Volume: true, Number: true, Year: true, Title: true}, find: 'Vol. 4 No. 1 (2028)'},
    E: {v: 5, n: 1, y: 2029, title: 'Year First', boxes: {Volume: false, Number: false, Year: true, Title: true}, find: 'Year First'},
    G: {v: 6, n: 1, y: 2030, title: 'Ebb < Flow', boxes: {Volume: true, Number: true, Year: true, Title: true}, find: 'Vol. 6 No. 1 (2030)'},
    P: {v: 7, n: 1, y: 2031, title: 'Plain Tides', boxes: {Volume: true, Number: true, Year: true, Title: true}, find: 'Vol. 7 No. 1 (2031)'},
};
const ORDER = ['A', 'B', 'C', 'D', 'E', 'G', 'P'];

forEachApp(async (app) => {
    if (app.name !== 'ojs') { log(`${app.name}: no issues on this app; nothing to drive`); return; }
    const STATE = outFile('state.json');
    const S = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : {};
    const save = () => fs.writeFileSync(STATE, JSON.stringify(S, null, 2));

    // ================================================================ seed (API: the scratch journal and its accounts)
    if (on('seed')) {
        for (const k of Object.keys(S)) delete S[k];
        const t = tag('u50i1');
        const r = await app.api.createContext({
            tag: t,
            context: {name: {en: `U50 I1 Journal ${t}`, fr_CA: `Revue U50 I1 ${t}`}, acronym: 'UI1',
                supportedLocales: ['en', 'fr_CA'], supportedFormLocales: ['en', 'fr_CA'], supportedSubmissionLocales: ['en', 'fr_CA']},
            users: [{username: `${t}mg`, roles: ['manager']}, {username: `${t}rd`, roles: ['reader']}, {username: `${t}au`, roles: ['author'], givenName: 'Ada', familyName: 'Author'}],
        });
        Object.assign(S, {tag: t, path: r.path, id: r.contextId, issues: {}});
        save();
        log(`seeded ${r.path} id=${r.contextId}`);
        note(`I1 ${process.env.PROBE_RUN || ''}: scratch journal ${r.path} (en + fr_CA UI and forms), manager ${t}mg, reader ${t}rd`);
    }
    if (!S.path) { log('no state: run the seed phase first'); return; }
    const ctx = S.path;
    const cUrl = (p) => app.url(`/index.php/${ctx}${p}`);

    const {page, close} = await launch(app);
    const dialogs = [];
    page.on('dialog', async (d) => { dialogs.push({type: d.type(), message: d.message(), url: page.url().replace(app.baseURL, '')}); log('dialog', d.type(), d.message()); await d.accept().catch(() => {}); });
    let who = 'visitor';
    async function snap(name, extra = {}) {
        let s;
        try { s = await screen(page); } catch (e) { s = {url: page.url(), error: flat(e.message, 200)}; }
        Object.assign(s, extra, {who});
        record(name, s);
        await shot(page, name).catch(() => {});
        return s;
    }
    async function sect(name, fn) {
        try { return await fn(); } catch (e) {
            log(`[${name} FAILED]`, flat(e.stack || e.message, 900));
            record(`fail-${name}`, {error: flat(e.stack || e.message, 2000)});
            await snap(`zz-failed-${name}`).catch(() => {});
            return null;
        }
    }
    const as = async (user) => { await signIn(page, user, {contextPath: ctx}); await idle(page); who = user; };
    const visitor = async () => { await signOut(page).catch(() => {}); who = 'visitor'; };
    const W = () => page.locator('[role="dialog"]:visible').last();
    /** page.goto with up to two retries: the shared probe server stalls under the other agents' load. */
    async function go(url) {
        for (let i = 0; ; i++) {
            try { return await page.goto(url, {timeout: 60_000}); } catch (e) {
                if (i >= 2) throw e;
                log(`goto retry ${i + 1}: ${url.replace(app.baseURL, '')}: ${flat(e.message, 80)}`);
                await sleep(3000);
            }
        }
    }

    // ---- legacy grid helpers (as U50 K1)
    async function issuesPage(tab = 'Future Issues') {
        await go(cUrl('/manageIssues')); await idle(page);
        if (tab !== 'Future Issues') { await page.getByRole('tab', {name: tab, exact: true}).click(); await idle(page); }
        const panel = page.getByRole('tabpanel', {name: tab});
        await panel.locator('table').first().waitFor({timeout: T}).catch(() => {});
        await idle(page); await sleep(300);
        return panel;
    }
    async function listRows(panel) {
        return panel.evaluate((root) => [...root.querySelectorAll('tbody tr.gridRow')].filter((tr) => tr.getClientRects().length).map((tr) => ({
            text: tr.innerText.replace(/\s+/g, ' ').trim(),
            link: (tr.querySelector('a.pkp_linkaction_editIssue, td a:not(.show_extras)') || {}).innerText || null,
            linkHTML: (tr.querySelector('td a:not(.show_extras)') || {}).innerHTML || null,
        }))).catch((e) => [{err: flat(e.message, 200)}]);
    }
    const rowOf = (panel, k) => panel.locator('tr.gridRow').filter({hasText: ISSUES[k].find}).first();
    async function rowActions(row) {
        const id = await row.getAttribute('id');
        await row.locator('a.show_extras').first().click(); await sleep(400);
        const ctl = page.locator(`[id="${id}-control-row"]`);
        const links = await ctl.locator('a').evaluateAll((els) => els.filter((e) => e.getClientRects().length).map((e) => e.innerText.trim())).catch(() => []);
        return {id, links, ctl};
    }
    async function winInfo() {
        const w = W();
        return {
            h1: flat(await w.locator('h1, .pkp_modal_panel > .header, [class*="header"] h1, h2').first().innerText().catch(() => null), 200),
            ariaName: await w.getAttribute('aria-label').catch(() => null),
            labelledBy: await w.evaluate((d) => { const id = d.getAttribute('aria-labelledby'); const e = id && document.getElementById(id); return e ? e.innerText.replace(/\s+/g, ' ').trim() : null; }).catch(() => null),
            tabs: (await w.getByRole('tab').allInnerTexts().catch(() => [])).map((x) => x.trim()),
        };
    }
    const issueForm = () => page.locator('form#issueForm:visible').last();
    async function closeWindow() {
        const w = W();
        const c = w.getByRole('button', {name: 'Close', exact: true});
        if (await c.count()) await c.first().click().catch(() => {});
        await idle(page); await sleep(900);
    }

    try {
        // ============================================================ create: every issue through "Create Issue"
        if (on('create')) await sect('create', async () => {
            await as(`${S.tag}mg`);
            const out = {};
            for (const k of ORDER) {
                const I = ISSUES[k];
                const panel = await issuesPage();
                await panel.getByRole('link', {name: 'Create Issue', exact: true}).click();
                const f = issueForm();
                await f.locator('input[name=volume]').waitFor({timeout: T});
                await idle(page); await sleep(300);
                if (k === 'A') {
                    await snap('cr-00-create-window-empty');
                    await loc(page, 'Create Issue: "Title" box (English)', f.locator('input[name="title[en]"]'));
                    await loc(page, 'Create Issue: "Title" box (French twin)', f.locator('input[name="title[fr_CA]"]'));
                }
                await f.locator('input[name=volume]').fill(String(I.v));
                await f.locator('input[name=number]').fill(String(I.n));
                await f.locator('input[name=year]').fill(String(I.y));
                if (I.title) await f.locator('input[name="title[en]"]').fill(I.title);
                if (I.titleFr) {
                    await f.locator('input[name="title[en]"]').click();
                    await sleep(300);
                    const fr = f.locator('input[name="title[fr_CA]"]');
                    out[`${k}frVisible`] = await fr.isVisible();
                    await fr.fill(I.titleFr);
                    await snap(`cr-${k}-fr-twin-open`);
                }
                for (const [nm, want] of Object.entries(I.boxes)) {
                    const b = f.getByRole('checkbox', {name: nm, exact: true});
                    if ((await b.isChecked()) !== want) await b.click();
                }
                const resp = page.waitForResponse((r) => r.request().method() === 'POST' && /update-issue|updateIssue/.test(r.url()), {timeout: T}).catch(() => null);
                await f.getByRole('button', {name: 'Save', exact: true}).click();
                const r = await resp;
                await idle(page); await sleep(900);
                let body = null; try { body = r ? JSON.parse(await r.text()) : null; } catch (e) { body = null; }
                const s = await snap(`cr-${k}-after-save`);
                const p2 = page.getByRole('tabpanel', {name: 'Future Issues'});
                out[k] = {status: r ? r.status() : null, jsonStatus: body ? body.status : null, windowOpen: await f.isVisible().catch(() => false), rowsSamePage: await listRows(p2), notices: s.notices};
            }
            // the list again after a reload
            const panel = await issuesPage();
            out.afterReload = await listRows(panel);
            await snap('cr-90-future-after-reload', {rows: out.afterReload});
            await loc(page, 'Future Issues: issue A\'s name link', rowOf(panel, 'A').locator('td a:not(.show_extras)').first());
            // what is stored
            const ids = sql(app, `SELECT issue_id || '|' || volume || '|' || number || '|' || year || '|' || show_volume || show_number || show_year || show_title FROM issues WHERE journal_id = ${S.id} ORDER BY issue_id`).split('\n').filter(Boolean);
            for (const line of ids) {
                const [id, v] = line.split('|');
                const k = ORDER.find((x) => String(ISSUES[x].v) === v);
                if (k) S.issues[k] = Number(id);
            }
            out.stored = {issues: ids, titles: sql(app, `SELECT issue_id || '|' || locale || '|' || setting_value FROM issue_settings WHERE setting_name = 'title' AND issue_id IN (SELECT issue_id FROM issues WHERE journal_id = ${S.id}) ORDER BY issue_id, locale`).split('\n').filter(Boolean)};
            save();
            fact('create', out);
        });

        // ============================================================ window: each issue's "Issue Management" window title; A's Issue Data read back; a tab left unsaved
        if (on('window')) await sect('window', async () => {
            await as(`${S.tag}mg`);
            const out = {};
            for (const k of ORDER) {
                const panel = await issuesPage();
                await rowOf(panel, k).locator('td a:not(.show_extras)').first().click();
                await page.waitForFunction(() => { const d = [...document.querySelectorAll('[role=dialog]')].filter((e) => e.getClientRects().length).pop(); return d && d.querySelector('[role=tab]'); }, null, {timeout: T}).catch(() => {});
                await idle(page); await sleep(500);
                const s = await snap(`wn-${k}-window`);
                out[k] = {...(await winInfo()), dialogText: flat(s.text && s.text.dialog, 300)};
                if (k === 'A' || k === 'D') {
                    const w = W();
                    await w.getByRole('tab', {name: 'Issue Data', exact: true}).click();
                    await issueForm().locator('input[name=volume]').waitFor({timeout: T});
                    await idle(page); await sleep(500);
                    await snap(`wn-${k}-issue-data`);
                    const f = issueForm();
                    out[k].titleBoxes = {en: await f.locator('input[name="title[en]"]').inputValue(), fr: await f.locator('input[name="title[fr_CA]"]').inputValue()};
                    if (k === 'A') {
                        // the tab left once with something changed and unsaved: "Volume" typed, then the window's "Close"
                        await f.locator('input[name=volume]').fill('11');
                        await f.locator('input[name=volume]').blur();
                        const before = dialogs.length;
                        await closeWindow();
                        out.A.leave = {dialogs: dialogs.slice(before), windowStillOpen: await W().isVisible().catch(() => false)};
                        await snap('wn-A-after-close-unsaved');
                        const p3 = await issuesPage();
                        out.A.rowsAfterLeave = await listRows(p3);
                        continue;
                    }
                }
                await closeWindow();
            }
            fact('window', out);
        });

        // ============================================================ publish: every issue but A unticked, then A with the email box ticked
        if (on('publish')) await sect('publish', async () => {
            await as(`${S.tag}mg`);
            const out = {};
            for (const k of [...ORDER.filter((x) => x !== 'A'), 'A']) {
                const panel = await issuesPage();
                const ra = await rowActions(rowOf(panel, k));
                await ra.ctl.getByRole('link', {name: 'Publish Issue', exact: true}).click();
                const w = page.locator('[role="dialog"]:visible').filter({has: page.getByRole('heading', {name: 'Publish Issue'})}).last();
                const box = w.locator('input[name=sendIssueNotification]');
                await box.waitFor({timeout: T});
                await idle(page); await sleep(300);
                if (k === 'A') { await snap('pb-A-publish-window'); S.mailSince = new Date().toISOString(); save(); }
                if (k !== 'A' && (await box.isChecked())) await box.click();
                const posted = page.waitForResponse((r) => r.request().method() === 'POST' && /publish-issue|publishIssue/.test(r.url()), {timeout: T}).catch(() => null);
                await w.getByRole('button', {name: 'OK', exact: true}).click();
                const rp = await posted;
                await idle(page); await sleep(900);
                out[k] = {status: rp ? rp.status() : null, email: k === 'A'};
            }
            const back = await issuesPage('Back Issues');
            out.back = await listRows(back);
            await snap('pb-90-back-issues', {rows: out.back});
            await page.reload(); await idle(page);
            const back2 = await issuesPage('Back Issues');
            out.backAfterReload = await listRows(back2);
            fact('publish', out);
        });

        // ============================================================ edit: the "Issue Management" window from the row's arrow › "Edit" (Back Issues), A, G and P
        if (on('edit')) await sect('edit', async () => {
            await as(`${S.tag}mg`);
            const out = {};
            for (const k of ['A', 'G', 'P']) {
                const panel = await issuesPage('Back Issues');
                const ra = await rowActions(rowOf(panel, k));
                out[`${k}links`] = ra.links;
                await ra.ctl.getByRole('link', {name: 'Edit', exact: true}).click();
                await page.waitForFunction(() => { const d = [...document.querySelectorAll('[role=dialog]')].filter((e) => e.getClientRects().length).pop(); return d && d.querySelector('[role=tab]'); }, null, {timeout: T}).catch(() => {});
                await idle(page); await sleep(500);
                await snap(`ed-${k}-window-from-edit`);
                out[k] = await winInfo();
                await closeWindow();
            }
            fact('edit', out);
        });

        // ============================================================ article: one article seeded published into A
        if (on('article')) await sect('article', async () => {
            const r = await app.api.createSubmission({tag: `${S.tag}a1`, context: ctx, submitter: `${S.tag}au`, title: 'U50I1 Reef Survey', submitted: true, published: true,
                issue: {volume: 1, number: 1, year: 2025}});
            S.article = {id: r.submissionId, pub: r.publicationId};
            save();
            fact('article', S.article);
        });

        // ============================================================ reader: signed out, the issue pages, the archive, the article, in English and French
        if (on('reader')) await sect('reader', async () => {
            await visitor();
            const out = {};
            const readIssue = async (name) => page.evaluate(() => {
                const t = (e) => (e ? (e.innerText || '').replace(/\s+/g, ' ').trim() : null);
                const h1 = document.querySelector('.page_issue h1, h1');
                return {title: document.title, h1: t(h1), h1HTML: h1 ? h1.innerHTML.trim() : null,
                    breadcrumb: t(document.querySelector('.cmp_breadcrumbs')), breadcrumbCurrent: t(document.querySelector('.cmp_breadcrumbs .current')),
                    rawTitleSource: null};
            });
            const raw = async () => {
                const r = await page.request.get(page.url()).catch(() => null);
                if (!r) return null;
                const html = await r.text();
                const m = /<title>([\s\S]*?)<\/title>/i.exec(html);
                const h = /<h1>([\s\S]*?)<\/h1>/i.exec(html);
                return {status: r.status(), title: m ? m[1].replace(/\s+/g, ' ').trim() : null, h1: h ? h[1].replace(/\s+/g, ' ').trim() : null};
            };
            for (const lc of ['en', 'fr_CA']) {
                for (const k of ORDER) {
                    const resp = await go(cUrl(`/${lc}/issue/view/${S.issues[k]}`));
                    await idle(page);
                    await snap(`rd-${lc}-${k}-issue`);
                    out[`${lc}-${k}`] = {status: resp ? resp.status() : null, ...(await readIssue()), raw: await raw()};
                }
                const resp = await go(cUrl(`/${lc}/issue/archive`));
                await idle(page);
                await snap(`rd-${lc}-archive`);
                out[`${lc}-archive`] = {status: resp ? resp.status() : null, title: await page.title(), summaries: await page.evaluate(() => [...document.querySelectorAll('.obj_issue_summary')].map((s) => ({
                    title: (s.querySelector('a.title') || {}).innerText, series: (s.querySelector('.series') || {}).innerText || null,
                    titleHTML: (s.querySelector('a.title') || {}).innerHTML ? s.querySelector('a.title').innerHTML.trim() : null}))) };
                const rc = await go(cUrl(`/${lc}/issue/current`));
                await idle(page);
                await snap(`rd-${lc}-current`);
                out[`${lc}-current`] = {status: rc ? rc.status() : null, url: page.url().replace(app.baseURL, ''), ...(await readIssue())};
                if (S.article) {
                    const ra = await go(cUrl(`/${lc}/article/view/${S.article.id}`));
                    await idle(page);
                    await snap(`rd-${lc}-article`);
                    out[`${lc}-article`] = {status: ra ? ra.status() : null, ...(await page.evaluate(() => {
                        const t = (e) => (e ? (e.innerText || '').replace(/\s+/g, ' ').trim() : null);
                        const issueItem = [...document.querySelectorAll('.item.issue .sub_item, .item.issue')].map(t);
                        return {title: document.title, breadcrumb: t(document.querySelector('.cmp_breadcrumbs')), issueBlock: issueItem.slice(0, 3),
                            issueLink: t(document.querySelector('.item.issue a.title, .item.issue a'))};
                    }))};
                    if (lc === 'en') await loc(page, 'Article page: the "Issue" block\'s issue link', page.locator('.item.issue a.title'));
                }
                if (lc === 'en') {
                    await go(cUrl(`/en/issue/view/${S.issues.A}`)); await idle(page);
                    await loc(page, 'Issue page: heading', page.locator('.page_issue h1'));
                    await loc(page, 'Issue page: breadcrumb current item', page.locator('.cmp_breadcrumbs .current'));
                }
            }
            fact('reader', out);
        });

        // ============================================================ mail: A's "Publish Issue" email to the journal's reader and manager
        if (on('mail')) await sect('mail', async () => {
            const out = {};
            try { const d = await drainJobs(app); out.jobs = {passes: d.passes, counts: d.counts}; } catch (e) { out.jobs = flat(e.message, 200); }
            for (const u of ['rd', 'mg']) {
                try {
                    const m = await app.mail.find({to: `${S.tag}${u}@mail.test`, since: S.mailSince, timeoutMs: 20000});
                    const full = await app.mail.fullMessage(m.ID);
                    const html = full.HTML || '';
                    out[u] = {subject: full.Subject, textStart: flat(full.Text, 700), htmlIssueBits: (html.match(/[^>]{0,60}(Tides|Reefs)[^<]{0,60}(<[^>]{0,40}>)?/g) || []).slice(0, 6)};
                } catch (e) { out[u] = {none: flat(e.message, 200)}; }
            }
            fact('mail', out);
        });
    } finally {
        record('dialogs', dialogs);
        await close();
    }
});
