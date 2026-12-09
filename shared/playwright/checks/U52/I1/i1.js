// U52 claim check, chunk I1 (housekeeping 2026-12-09): the incidentals row
// "`…/payment/plugin/<name>` with a name no payment plugin has" (seen on OJS stable-3_5_0 de74352074),
// and the spec lines it bears on: Rules 9 and 10 (the payment page, "Send notification of payment")
// and footnote h (`PaymentHandler::plugin()` / `pay()`, `ManualPaymentPlugin::handle()`).
// Spec: docs/specs/U52-payments-and-apcs.md lines 253–289 and 1098.
//
// OJS (scratch journals, tag u52i1…):
//   J   Manual, USD, APC 50, instructions; Journal Manager, Section Editor, two Authors, Reader.
//       inc   the plugin addresses, signed out and as the Journal Manager (and the Reader): an unknown
//             name ("NoSuchPayment", "Array", "manualpayment"), none at all, the installed but unconfigured
//             "PaypalPayment", the configured "ManualPayment" with no request, and `payment/index` itself
//       req   the APC requested ("Accept and Skip Review"), the Author's email and task
//       pay   the email link signed out → Login → the payment page; "Send notification of payment" twice;
//             "Continue"; the co-author's task link
//       td7   `payment/pay/999999` per role level (Author, Reader, Journal Manager, Section Editor, visitor)
//       off   "Enable" unticked (instructions kept): the link and the button; then the instructions emptied:
//             the link (A3) and the notify address of the earlier request (the incidental's
//             "installed plugin, not configured" on the chosen method), as Author, Journal Manager, visitor
//   J3  "Paypal Fee Payment" typed on screen; a reader buys an article: the page with "Test Mode" unticked,
//       then ticked (td9)  [phase pp]
//   J4  a subscription journal (Manual; article 5, issue 7): a subscription bought, one renewed, an article
//       and an issue bought, each notified and "Continue" pressed; a visitor's purchase via Login  [phase sub]
// OMP: press P (Manual, USD), a book with a "Sale" format at 25: the plugin addresses (inc); a visitor's
//      "Purchase" → Login → Reader / Press Manager (td16); the payment page, notify, "Continue"  [phase omp]
// OPS: the read-only control on publicknowledge (no payment handler)  [phase ops]
//
// Run twice (each its own PROBE_RUN; state in outFile('i1-state'), per run and app):
//   PROBE_RUN=r1 PROBE_NOTES_FEATURE=U52 PROBE_FEATURE=U52 PROBE_AGENT=ccI1 node bin/probe.js all shared/playwright/checks/U52/I1/i1.js
//   PROBE_RUN=r2 … (the same)
//   PHASES=seed,inc,req,pay,td7,pp,sub,off,omp,ops (default all; a re-run of one phase reuses the state file)
const fs = require('fs');
const {forEachApp, launch, signIn, signOut, screen, shot, record, loc, note, idle, tag, outFile, serverLog, users} =
    require('../../../probe');
const {LoginPage} = require('../../../pages/LoginPage.js');

const ALL = ['seed', 'inc', 'req', 'pay', 'td7', 'pp', 'sub', 'off', 'omp', 'ops'];
const PHASES = process.env.PHASES ? process.env.PHASES.split(',') : ALL;
const on = (p) => PHASES.includes(p);
const log = (...a) => console.log(...a);
const flat = (s, n) => (s == null ? null : String(s).replace(/\s+/g, ' ').trim().slice(0, n || 400));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const INSTR = 'Pay by bank transfer to account 123.\nQuote your submission number.';

forEachApp(async (app) => {
    const sf = outFile('i1-state.json');
    const S = fs.existsSync(sf) ? JSON.parse(fs.readFileSync(sf, 'utf8')) : {};
    const save = () => fs.writeFileSync(sf, JSON.stringify(S, null, 2));
    const cUrl = (ctx, p) => app.url(`/index.php/${ctx}${p}`);
    const mailOf = (u) => `${u}@mail.test`;
    const fact = (k, v) => record('i1-facts', {[k]: v}, {merge: true});
    const slog = serverLog(app);

    const {page, close} = await launch(app);
    const dialogs = [];
    page.on('dialog', async (d) => {
        dialogs.push({type: d.type(), message: d.message(), url: page.url()});
        if (d.type() === 'beforeunload') await d.accept().catch(() => {}); else await d.dismiss().catch(() => {});
    });
    let who = 'visitor';

    async function snap(name, extra = {}) {
        let s;
        try { s = await screen(page); } catch (e) { s = {url: page.url(), screenError: flat(e.message, 300)}; }
        Object.assign(s, extra, {who});
        record(name, s);
        await shot(page, name).catch(() => {});
        return s;
    }
    async function sect(name, fn) {
        log(`--- ${name}`);
        try { return await fn(); } catch (e) {
            log(`[${name} FAILED]`, String(e.stack || e).split('\n').slice(0, 5).join(' | '));
            fact(`${name}.FAILED`, flat(e.stack || e.message, 1500));
            await snap(`zz-failed-${name}`).catch(() => {});
            return null;
        }
    }
    const as = async (user, ctx) => {
        await signIn(page, user, {contextPath: ctx}).catch((e) => log('signIn slow', user, flat(e.message, 120)));
        await idle(page).catch(() => {});
        who = user;
    };
    const visitor = async () => { await signOut(page).catch(() => {}); who = 'visitor'; };

    /** A frontend page as data (no main landmark there). */
    async function front() {
        return page.evaluate(() => {
            const t = (s) => (s || '').replace(/\s+/g, ' ').trim();
            const vis = (e) => e.getClientRects().length > 0;
            const main = document.querySelector('.pkp_structure_main') || document.querySelector('main') || document.body;
            return {
                url: location.pathname + location.search,
                title: document.title,
                hasSiteHeader: !!document.querySelector('.pkp_structure_head, header.pkp_structure_head, .pkp_site_name'),
                hasFooter: !!document.querySelector('.pkp_structure_footer_wrapper, footer'),
                bodyLength: (document.body.innerText || '').length,
                h1: [...main.querySelectorAll('h1')].filter(vis).map((e) => t(e.innerText)),
                tables: [...main.querySelectorAll('table')].filter(vis).map((tb) => [...tb.querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => t(c.innerText)))),
                links: [...main.querySelectorAll('a')].filter(vis).map((a) => ({text: t(a.innerText), href: (a.getAttribute('href') || '').replace(location.origin, '')})).filter((l) => l.text),
                loginForm: !!document.querySelector('form#login, form.cmp_form.login'),
                text: t(main.innerText).slice(0, 2500),
            };
        }).catch((e) => ({err: flat(e.message, 200)}));
    }
    async function chained(fn) {
        const chain = [];
        const onResp = (r) => { try { if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) chain.push(`${r.status()} ${r.request().method()} ${r.url().replace(app.baseURL, '')}`); } catch (e) { /* none */ } };
        page.on('response', onResp);
        try { await fn(); } finally { page.off('response', onResp); }
        return chain;
    }
    async function land(url, name, extra = {}) {
        let status = null;
        const chain = await chained(async () => {
            const r = await page.goto(url.startsWith('http') ? url : app.url(url)).catch((e) => ({err: flat(e.message, 200)}));
            status = r && r.status ? r.status() : (r && r.err) || null;
            await idle(page).catch(() => {});
        });
        await snap(name, extra);
        const f = await front();
        f.chain = chain; f.status = status;
        record(name, {front: f}, {merge: true});
        return f;
    }
    async function pressNav(locator, name, extra = {}) {
        const n = await locator.count().catch(() => 0);
        if (!n) { await snap(name, {absent: true, ...extra}); return {absent: true, url: page.url()}; }
        await loc(page, name, locator.first());
        let status = null;
        const chain = await chained(async () => {
            const [resp] = await Promise.all([
                page.waitForNavigation({timeout: 30000}).catch(() => null),
                locator.first().click(),
            ]);
            status = resp ? resp.status() : null;
            await idle(page).catch(() => {});
        });
        await snap(name, extra);
        const f = await front();
        f.chain = chain; f.status = status;
        record(name, {front: f}, {merge: true});
        return f;
    }
    /** One typed address: the first answer unfollowed (status, Location), then the browser's landing, and the server log. */
    async function typed(ctx, p, name) {
        const from = slog.mark();
        const raw = await page.request.get(cUrl(ctx, p), {maxRedirects: 0}).then((r) => ({status: r.status(), location: (r.headers().location || '').replace(app.baseURL, '')})).catch((e) => ({err: flat(e.message, 200)}));
        const f = await land(`/index.php/${ctx}${p}`, name);
        await sleep(300);
        const logLines = slog.since(from, {only: `/${ctx}/`}).map((l) => flat(l, 300)).slice(0, 12);
        const out = {address: p, who, first: raw, chain: f.chain, finalUrl: f.url, status: f.status, title: f.title, hasSiteHeader: f.hasSiteHeader, hasFooter: f.hasFooter, h1: f.h1, text: flat(f.text, 300), loginForm: f.loginForm, log: logLines};
        record(name, {typed: out}, {merge: true});
        log(`[${name}]`, who, p, '→', JSON.stringify(raw), '| chain', JSON.stringify(f.chain), '| h1', JSON.stringify(f.h1), '|', flat(f.text, 120));
        return out;
    }
    async function mailFacts(to, subject, contains, timeoutMs = 25000) {
        try {
            const m = await app.mail.find({to, subject, contains, timeoutMs});
            const full = await app.mail.fullMessage(m.ID).catch(() => null);
            const links = full ? [...(full.HTML || '').matchAll(/<a\b[^>]*href=(["'])([^"']+)\1[^>]*>([\s\S]*?)<\/a>/gi)].map((x) => ({text: x[3].replace(/<[^>]+>/g, '').trim(), href: x[2].replace(/&amp;/g, '&')})) : [];
            return {id: m.ID, from: m.From, to: (m.To || []).map((x) => `${x.Name} <${x.Address}>`), subject: m.Subject, text: full && flat(full.Text, 1500), links};
        } catch (e) { return {error: flat(e.message, 200)}; }
    }
    const mcount = (to, subject) => app.mail.count({to, subject}).catch(() => null);
    const localPath = (href) => (href || '').replace(/^https?:\/\/[^/]+/, '');

    // ------------------------------------------------------------------ workflow helpers (OJS)
    const wfUrl = (ctx, id, key) => cUrl(ctx, `/dashboard/editorial?workflowSubmissionId=${id}${key ? `&workflowMenuKey=${key}` : ''}`);
    const wfDlg = () => page.locator('[role="dialog"]:visible').first();
    async function tasks(ctx, label, {follow = false} = {}) {
        await page.goto(cUrl(ctx, '/dashboard/mySubmissions'), {waitUntil: 'domcontentloaded', timeout: 90000}); await idle(page);
        let bell = page.getByRole('button', {name: /^Tasks/}).first();
        if (!(await bell.count())) { await page.goto(cUrl(ctx, '/dashboard/editorial'), {waitUntil: 'domcontentloaded', timeout: 90000}); await idle(page); bell = page.getByRole('button', {name: /^Tasks/}).first(); }
        await bell.waitFor({timeout: 15000}).catch(() => {});
        await bell.click(); await idle(page); await sleep(800); await idle(page);
        const win = page.locator('[role="dialog"]:visible').last();
        const rows = await win.locator('tr.gridRow').allInnerTexts().then((r) => r.map((x) => flat(x, 300))).catch(() => []);
        await snap(label, {rows});
        let followed = null;
        if (follow) {
            const row = win.locator('tr.gridRow').filter({hasText: /publication fee/i}).first();
            if (await row.count()) {
                const link = row.locator('a').first();
                await loc(page, 'Tasks: the publication fee row\'s link', link);
                const href = await link.getAttribute('href').catch(() => null);
                followed = await pressNav(link, `${label}-followed`);
                followed.href = href;
            } else followed = {noRow: true};
        }
        return {rows, followed};
    }
    async function acceptSkip(ctx, id, label) {
        await page.goto(wfUrl(ctx, id, 'workflow_1'), {waitUntil: 'domcontentloaded', timeout: 90000}); await idle(page);
        await wfDlg().waitFor({timeout: 30000}).catch(() => {});
        await page.waitForFunction(() => !document.body.innerText.includes('Loading'), null, {timeout: 15000}).catch(() => {});
        await idle(page); await sleep(500);
        await snap(`${label}-wf`);
        const btn = wfDlg().getByRole('button', {name: 'Accept and Skip Review', exact: true}).first();
        if (!(await btn.count())) return {absent: true};
        await btn.click(); await idle(page);
        await page.waitForURL(/\/decision\//, {timeout: 30000}).catch(() => {});
        await page.locator('.composer__loadingTemplateMask').waitFor({state: 'hidden', timeout: 30000}).catch(() => {});
        await idle(page); await sleep(600);
        await snap(`${label}-page1`);
        const rec = page.getByRole('button', {name: 'Record Decision', exact: true});
        for (let i = 2; i < 8 && !(await rec.isVisible().catch(() => false)); i++) {
            await page.getByRole('button', {name: 'Continue', exact: true}).first().click(); await idle(page); await sleep(400);
        }
        await rec.click(); await idle(page);
        await page.locator('[role="dialog"]:visible').first().waitFor({timeout: 30000}).catch(() => {});
        await sleep(800);
        await snap(`${label}-recorded`);
        return {recorded: true};
    }
    async function paySettings(ctx, label) {
        await page.goto(cUrl(ctx, '/management/settings/distribution'), {waitUntil: 'domcontentloaded', timeout: 90000}); await idle(page);
        const tab = page.locator('#payments-button');
        if (!(await tab.count())) { await snap(label, {tab: false}); return {tab: false}; }
        await tab.click(); await idle(page); await sleep(600);
        const st = await page.locator('#payments').evaluate((p) => ({
            enabled: (p.querySelector('input[name=paymentsEnabled]') || {}).checked,
            currency: (p.querySelector('select[name=currency]') || {}).value,
            method: (p.querySelector('select[name=paymentPluginName]') || {}).value,
            instructions: (p.querySelector('textarea[name=manualInstructions]') || {}).value,
            accountName: (p.querySelector('input[name=accountName]') || {}).value,
            testMode: (p.querySelector('input[name=testMode]') || {}).checked,
        })).catch((e) => ({err: flat(e.message)}));
        await snap(label, {st});
        return st;
    }
    async function savePaySettings(label) {
        const respP = page.waitForResponse((r) => /\/_payments/.test(r.url()) && r.request().method() !== 'GET', {timeout: 15000}).then((r) => r.status()).catch(() => null);
        await page.locator('#payments').getByRole('button', {name: 'Save', exact: true}).click();
        const status = await respP;
        const saved = await page.locator('[role="status"]:has-text("Saved")').first().waitFor({timeout: 6000}).then(() => true).catch(() => false);
        await snap(label, {status, saved});
        return {status, saved};
    }
    /** The incidental's addresses on one context, as the current session. */
    async function pluginAddresses(ctx, k, extra = []) {
        const out = {};
        const list = [
            ['unknown', '/payment/plugin/NoSuchPayment'],
            ['array', '/payment/plugin/Array'],
            ['lowercase', '/payment/plugin/manualpayment'],
            ['none', '/payment/plugin'],
            ['paypalUnconfigured', '/payment/plugin/PaypalPayment'],
            ['manualNoRequest', '/payment/plugin/ManualPayment/notify/999999'],
            ['paymentIndex', '/payment/index'],
            ['paymentBare', '/payment'],
            ...extra,
        ];
        for (const [key, p] of list) out[key] = await typed(ctx, p, `inc-${k}-${key}`);
        return out;
    }

    try {
        // ================================================================== OPS: the control (read-only, publicknowledge)
        if (app.name === 'ops') {
            if (on('ops')) await sect('ops', async () => {
                await visitor();
                const out = {};
                out.unknown = await typed('publicknowledge', '/payment/plugin/NoSuchPayment', 'ops-visitor-unknown');
                out.manual = await typed('publicknowledge', '/payment/plugin/ManualPayment', 'ops-visitor-manual');
                await as('manager.maya', 'publicknowledge');
                out.mgrUnknown = await typed('publicknowledge', '/payment/plugin/NoSuchPayment', 'ops-maya-unknown');
                fact('ops', out);
            });
            return;
        }
        // ================================================================== OMP: press P
        if (app.name === 'omp') {
            if (on('omp')) await sect('omp', async () => {
                if (!S.P) {
                    const t = tag('u52i1p');
                    await app.api.createContext({tag: t, context: {name: {en: `U52 I1 press ${t}`}, contactName: 'I1 Principal', contactEmail: `${t}pc@mail.test`},
                        users: [{username: `${t}mg`, roles: ['manager'], givenName: 'Kim', familyName: 'Manager'}, {username: `${t}au`, roles: ['author'], givenName: 'Ada', familyName: 'Author'}, {username: `${t}rd`, roles: ['reader'], givenName: 'Rae', familyName: 'Reader'}],
                        payments: {enabled: true, currency: 'USD', paymentPluginName: 'ManualPayment', manualInstructions: INSTR}});
                    const r = await app.api.createSubmission({tag: `${t}b`, context: t, submitter: `${t}au`, title: `I1 book ${t}`, published: true,
                        publicationFormats: [{name: 'Sale', file: 'article.pdf', genre: 'Book Manuscript', price: '25'}]});
                    S.P = {t, book: r.submissionId}; save();
                }
                const t = S.P.t;
                const out = {};
                await visitor();
                out.visitor = await pluginAddresses(t, 'omp-visitor');
                await as(`${t}mg`, t);
                out.mgr = await pluginAddresses(t, 'omp-mgr');
                // td16: a visitor presses "Purchase", signs in on the Login page
                const bookUrl = `/index.php/${t}/catalog/book/${S.P.book}`;
                const buy = () => page.locator('a').filter({hasText: /Purchase/}).first();
                for (const [k, user] of [['rd', `${t}rd`], ['mg', `${t}mg`]]) {
                    await visitor();
                    out[`book-${k}`] = await land(bookUrl, `omp-td16-${k}-01-book-visitor`);
                    out[`purchase-${k}`] = await pressNav(buy(), `omp-td16-${k}-02-purchase-visitor`);
                    const lp = new LoginPage(page);
                    if (await lp.usernameInput.count()) {
                        const chain = await chained(async () => {
                            await lp.submitCredentials(user, users.getPassword(user));
                            await page.waitForURL((x) => !x.pathname.includes('/login'), {timeout: 20000}).catch(() => {});
                            await idle(page);
                        });
                        who = user;
                        await snap(`omp-td16-${k}-03-after-sign-in`);
                        out[`signedIn-${k}`] = await front(); out[`signedIn-${k}`].chain = chain;
                    }
                    await land(bookUrl, `omp-td16-${k}-04-book-signed-in`);
                    out[`again-${k}`] = await pressNav(buy(), `omp-td16-${k}-05-purchase-again`);
                    log('[omp td16]', k, JSON.stringify({purchase: out[`purchase-${k}`].url, signedIn: out[`signedIn-${k}`] && [out[`signedIn-${k}`].url, out[`signedIn-${k}`].chain], again: [out[`again-${k}`].url, out[`again-${k}`].h1]}));
                }
                // the Reader's notification and "Continue"
                await as(`${t}rd`, t);
                await land(bookUrl, 'omp-pay-01-rd-book');
                out.payPage = await pressNav(buy(), 'omp-pay-02-rd-payment-page');
                const c0 = await mcount(`${t}pc@mail.test`, 'Manual Payment Notification');
                out.notify = await pressNav(page.getByRole('link', {name: 'Send notification of payment'}), 'omp-pay-03-rd-notify');
                out.notifyMail = await mailFacts(`${t}pc@mail.test`, 'Manual Payment Notification', undefined, 15000);
                out.cont = await pressNav(page.getByRole('link', {name: 'Continue', exact: true}), 'omp-pay-04-rd-continue');
                await sleep(2000);
                out.mailCount = {before: c0, after: await mcount(`${t}pc@mail.test`, 'Manual Payment Notification')};
                // the notify address of that request after the instructions are emptied (the incidental's "not configured")
                const notifyHref = ((out.payPage.links || []).find((l) => l.text === 'Send notification of payment') || {}).href || null;
                out.notifyHref = notifyHref;
                await as(`${t}mg`, t);
                await paySettings(t, 'omp-off-01-mg-settings');
                await page.locator('#payments textarea[name=manualInstructions]').fill('');
                out.emptied = await savePaySettings('omp-off-02-mg-instructions-emptied');
                out.emptiedRead = await paySettings(t, 'omp-off-03-mg-settings-reloaded');
                if (notifyHref) {
                    const p = localPath(notifyHref).replace(`/index.php/${t}`, '');
                    await as(`${t}rd`, t);
                    out.unconfRd = await typed(t, p, 'omp-off-04-rd-notify-unconfigured');
                    await visitor();
                    out.unconfVisitor = await typed(t, p, 'omp-off-05-visitor-notify-unconfigured');
                }
                fact('omp', out);
            });
            return;
        }

        // ================================================================== OJS
        if (on('seed') && !S.J) await sect('seed', async () => {
            const t = tag('u52i1j');
            const U = (k, role, g, f) => ({username: `${t}${k}`, roles: [role], givenName: g, familyName: f});
            const r = await app.api.createContext({tag: t, context: {name: `U52 I1 journal ${t}`, acronym: 'IONE', contactName: 'I1 Principal', contactEmail: `${t}pc@mail.test`},
                users: [U('mgr', 'manager', 'Maya', 'Manager'), U('se', 'sectionEditor', 'Sena', 'Section'), U('au', 'author', 'Alex', 'Author'), U('au2', 'author', 'Bea', 'Coauthor'), U('rd', 'reader', 'Rosa', 'Reader')],
                payments: {currency: 'USD', paymentPluginName: 'ManualPayment', manualInstructions: INSTR, publicationFee: 50}});
            S.J = {t, contextId: r.contextId}; save();
            const s = await app.api.createSubmission({tag: `${t}a`, context: t, submitter: `${t}au`, title: `I1 A ${t}`,
                participants: [{username: `${t}se`, role: 'sectionEditor'}, {username: `${t}au2`, role: 'author'}]});
            S.J.A = s.submissionId; save();
        });
        if (!S.J) { log('not seeded'); return; }
        const t = S.J.t;
        const u = (k) => `${t}${k}`;

        if (on('inc') && !S.incDone) await sect('inc', async () => {
            const out = {};
            await visitor();
            out.visitor = await pluginAddresses(t, 'visitor');
            await as(u('mgr'), t);
            out.mgr = await pluginAddresses(t, 'mgr');
            await as(u('rd'), t);
            out.rd = await pluginAddresses(t, 'rd', []);
            S.incDone = true; save();
            fact('inc', out);
        });

        if (on('req') && !S.payLink) await sect('req', async () => {
            const out = {};
            await as(u('se'), t);
            out.accept = await acceptSkip(t, S.J.A, 'req-01-se-A-accept-skip');
            out.mailAu = await mailFacts(mailOf(u('au')), 'Payment Request Notification');
            out.mailAu2 = await mailFacts(mailOf(u('au2')), 'Payment Request Notification', undefined, 10000);
            S.payLink = ((out.mailAu.links || []).find((l) => /payment\/pay\//.test(l.href)) || {}).href || null;
            S.payId = S.payLink ? S.payLink.split('/').pop() : null;
            save();
            fact('req', out);
            log('[req]', S.payLink, JSON.stringify({au: out.mailAu.subject, au2: out.mailAu2.subject || out.mailAu2.error}));
        });

        if (on('pay') && S.payLink && !S.payDone) await sect('pay', async () => {
            const out = {link: S.payLink};
            const linkPath = localPath(S.payLink);
            await visitor();
            out.signedOut = await land(linkPath, 'pay-01-visitor-email-link');
            const lp = new LoginPage(page);
            if (await lp.usernameInput.count()) {
                const chain = await chained(async () => {
                    await lp.submitCredentials(u('au'), users.getPassword(u('au')));
                    await page.waitForURL((x) => !x.pathname.includes('/login'), {timeout: 20000}).catch(() => {});
                    await idle(page);
                });
                who = u('au');
                await snap('pay-02-au-after-sign-in');
                out.afterSignIn = await front(); out.afterSignIn.chain = chain;
            }
            const notifyLink = page.getByRole('link', {name: 'Send notification of payment'});
            out.notifyHref = await notifyLink.first().getAttribute('href').catch(() => null);
            S.notifyPath = out.notifyHref ? localPath(out.notifyHref).replace(`/index.php/${t}`, '') : null; save();
            const c0 = await mcount(`${t}pc@mail.test`, 'Manual Payment Notification');
            out.notify1 = await pressNav(notifyLink, 'pay-03-au-notify');
            out.mail1 = await mailFacts(`${t}pc@mail.test`, 'Manual Payment Notification');
            await sleep(1500);
            out.count1 = await mcount(`${t}pc@mail.test`, 'Manual Payment Notification');
            out.cont = await pressNav(page.getByRole('link', {name: 'Continue', exact: true}), 'pay-04-au-continue');
            await sleep(1500);
            await snap('pay-05-au-continue-settled');
            out.contUrl = page.url().replace(app.baseURL, '');
            out.contDialog = await page.locator('[role="dialog"]:visible').first().innerText().then((x) => flat(x, 300)).catch(() => null);
            // the task's link, then the button a second time
            out.task = await tasks(t, 'pay-06-au-tasks', {follow: true});
            out.notify2 = await pressNav(page.getByRole('link', {name: 'Send notification of payment'}), 'pay-07-au-notify-again');
            await sleep(4000);
            out.count = {before: c0, afterFirst: out.count1, afterSecond: await mcount(`${t}pc@mail.test`, 'Manual Payment Notification')};
            // the co-author's task link
            await as(u('au2'), t);
            out.au2Task = await tasks(t, 'pay-08-au2-tasks', {follow: true});
            S.payDone = true; save();
            fact('pay', out);
            log('[pay]', JSON.stringify({signedOut: out.signedOut.url, afterSignIn: out.afterSignIn && [out.afterSignIn.url, out.afterSignIn.h1], notify1: [out.notify1.h1, flat(out.notify1.text, 120)], cont: out.contUrl, count: out.count, au2: out.au2Task.followed && out.au2Task.followed.h1}));
        });

        if (on('td7')) await sect('td7', async () => {
            const out = {};
            for (const k of ['au', 'rd', 'mgr', 'se']) { await as(u(k), t); out[k] = await typed(t, '/payment/pay/999999', `td7-${k}-pay-999999`); }
            await visitor();
            out.visitor = await typed(t, '/payment/pay/999999', 'td7-visitor-pay-999999');
            fact('td7', out);
        });

        if (on('pp') && !S.ppDone) await sect('pp', async () => {
            if (!S.J3) {
                const t3 = tag('u52i1q');
                const U = (k, role, g, f) => ({username: `${t3}${k}`, roles: [role], givenName: g, familyName: f});
                await app.api.createContext({tag: t3, context: {name: `U52 I1 paypal ${t3}`, acronym: 'IPP', contactName: 'I1 Principal Three', contactEmail: `${t3}pc@mail.test`},
                    publishingMode: 'subscription',
                    users: [U('mgr', 'manager', 'Max', 'Manager'), U('au', 'author', 'Ari', 'Author'), U('rd', 'reader', 'Ray', 'Reader')],
                    payments: {currency: 'USD', paymentPluginName: 'PaypalPayment', purchaseArticleFee: 5},
                    issues: [{volume: 1, number: 1, year: 2026, published: true}]});
                const s = await app.api.createSubmission({tag: `${t3}r`, context: t3, submitter: `${t3}au`, title: `I1 PP ${t3}`, published: true, issue: {volume: 1, number: 1, year: 2026}, galleys: [{label: 'PDF', file: 'article.pdf'}]});
                S.J3 = {t: t3, R: s.submissionId}; save();
            }
            const t3 = S.J3.t;
            const out = {};
            await as(`${t3}mgr`, t3);
            out.before = await paySettings(t3, 'pp-01-mgr-settings-paypal');
            const panel = page.locator('#payments');
            await panel.locator('input[name=accountName]').fill('test');
            await panel.locator('input[name=clientId]').fill('x');
            await panel.locator('input[name=secret]').fill('x');
            out.save = await savePaySettings('pp-02-mgr-paypal-saved');
            out.after = await paySettings(t3, 'pp-03-mgr-settings-reloaded');
            out.mgrPaypalPlugin = await typed(t3, '/payment/plugin/PaypalPayment', 'pp-03b-mgr-plugin-paypal-configured');
            await as(`${t3}rd`, t3);
            await land(`/index.php/${t3}/article/view/${S.J3.R}`, 'pp-04-rd-article');
            out.testOff = await pressNav(page.locator('a.obj_galley_link').first(), 'pp-05-rd-galley-testmode-off');
            await as(`${t3}mgr`, t3);
            await paySettings(t3, 'pp-06-mgr-settings');
            await page.locator('#payments input[name=testMode]').check().catch(() => {});
            out.saveTest = await savePaySettings('pp-07-mgr-testmode-ticked-saved');
            out.afterTest = await paySettings(t3, 'pp-08-mgr-settings-reloaded');
            await as(`${t3}rd`, t3);
            await land(`/index.php/${t3}/article/view/${S.J3.R}`, 'pp-09-rd-article');
            out.testOn = await pressNav(page.locator('a.obj_galley_link').first(), 'pp-10-rd-galley-testmode-on');
            S.ppDone = true; save();
            fact('pp', out);
            log('[pp]', JSON.stringify({after: out.after, afterTest: out.afterTest, off: [out.testOff.url, out.testOff.h1, flat(out.testOff.text, 200)], on: [out.testOn.url, out.testOn.h1, flat(out.testOn.text, 200)]}));
        });

        if (on('sub') && !S.subDone) await sect('sub', async () => {
            if (!S.J4) {
                const t4 = tag('u52i1r');
                const U = (k, role, g, f) => ({username: `${t4}${k}`, roles: [role], givenName: g, familyName: f});
                const r = await app.api.createContext({tag: t4, context: {name: `U52 I1 subscriptions ${t4}`, acronym: 'ISUB', contactName: 'I1 Principal Four', contactEmail: `${t4}pc@mail.test`},
                    publishingMode: 'subscription',
                    users: [U('mgr', 'manager', 'Mo', 'Manager'), U('au', 'author', 'Abe', 'Author'), U('rd', 'reader', 'Rae', 'Buyer'), U('rn', 'reader', 'Ren', 'Renewer'), U('ra', 'reader', 'Ria', 'Articlebuyer'), U('ri', 'reader', 'Ivo', 'Issuebuyer'), U('rv', 'reader', 'Vic', 'Visitorbuyer')],
                    payments: {currency: 'USD', paymentPluginName: 'ManualPayment', manualInstructions: INSTR, purchaseArticleFee: 5, purchaseIssueFee: 7},
                    subscriptionName: 'I1 Subscriptions Desk', subscriptionEmail: `${t4}desk@mail.test`, subscriptionMailingAddress: '1 Desk Road',
                    subscriptionTypes: [{name: 'I1 Individual', cost: 10, currency: 'USD', duration: 12}],
                    subscriptions: [{user: `${t4}rn`, type: 'I1 Individual'}],
                    issues: [{volume: 1, number: 1, year: 2026, published: true, galleys: [{label: 'Full Issue PDF', file: 'article.pdf'}]}]});
                const s = await app.api.createSubmission({tag: `${t4}r`, context: t4, submitter: `${t4}au`, title: `I1 R ${t4}`, published: true, issue: {volume: 1, number: 1, year: 2026}, galleys: [{label: 'PDF', file: 'article.pdf'}]});
                S.J4 = {t: t4, R: s.submissionId, issues: r.issues}; save();
            }
            const t4 = S.J4.t;
            const out = {};
            const cont = async (label) => pressNav(page.getByRole('link', {name: 'Continue', exact: true}), label);
            // a subscription bought
            await as(`${t4}rd`, t4);
            out.buyForm = await land(`/index.php/${t4}/user/purchaseSubscription/individual`, 'sub-01-rd-purchase');
            out.buyPage = await pressNav(page.locator('form#subscriptionForm button.submit'), 'sub-02-rd-purchase-saved');
            out.buyNotify = await pressNav(page.getByRole('link', {name: 'Send notification of payment'}), 'sub-03-rd-notify');
            out.buyCont = await cont('sub-04-rd-continue');
            // renewed
            await as(`${t4}rn`, t4);
            await land(`/index.php/${t4}/user/subscriptions`, 'sub-05-rn-my-subscriptions');
            out.renewPage = await pressNav(page.getByRole('link', {name: 'Renew', exact: true}), 'sub-06-rn-renew');
            out.renewNotify = await pressNav(page.getByRole('link', {name: 'Send notification of payment'}), 'sub-07-rn-notify');
            out.renewCont = await cont('sub-08-rn-continue');
            // an article
            await as(`${t4}ra`, t4);
            await land(`/index.php/${t4}/article/view/${S.J4.R}`, 'sub-09-ra-article');
            out.artPage = await pressNav(page.locator('a.obj_galley_link').first(), 'sub-10-ra-galley');
            out.artNotify = await pressNav(page.getByRole('link', {name: 'Send notification of payment'}), 'sub-11-ra-notify');
            out.artCont = await cont('sub-12-ra-continue');
            // an issue
            await as(`${t4}ri`, t4);
            const iss = await land(`/index.php/${t4}/issue/current`, 'sub-13-ri-current-issue');
            out.issueLinks = iss.links;
            out.issPage = await pressNav(page.locator('a').filter({hasText: /Full Issue PDF/}).first(), 'sub-14-ri-issue-galley');
            out.issNotify = await pressNav(page.getByRole('link', {name: 'Send notification of payment'}), 'sub-15-ri-notify');
            out.issCont = await cont('sub-16-ri-continue');
            // a visitor's purchase: the article galley signed out, then signing in on the Login page it leads to
            await visitor();
            await land(`/index.php/${t4}/article/view/${S.J4.R}`, 'sub-17-visitor-article');
            out.visGalley = await pressNav(page.locator('a.obj_galley_link').first(), 'sub-18-visitor-galley');
            const lp = new LoginPage(page);
            if (await lp.usernameInput.count()) {
                const chain = await chained(async () => {
                    await lp.submitCredentials(`${t4}rv`, users.getPassword(`${t4}rv`));
                    await page.waitForURL((x) => !x.pathname.includes('/login'), {timeout: 20000}).catch(() => {});
                    await idle(page);
                });
                who = `${t4}rv`;
                await snap('sub-19-rv-after-sign-in');
                out.visSignedIn = await front(); out.visSignedIn.chain = chain;
            }
            await sleep(3000);
            out.contactN = (await app.mail._search({to: `${t4}pc@mail.test`}).catch(() => ({messages: []}))).messages.length;
            S.subDone = true; save();
            fact('sub', out);
            log('[sub]', JSON.stringify({buy: [out.buyPage.h1, out.buyCont.url], renew: [out.renewPage.h1, out.renewCont.url], art: [out.artPage.h1, out.artCont.url], iss: [out.issPage.h1, out.issCont.url], vis: [out.visGalley.url, out.visSignedIn && out.visSignedIn.url, out.visSignedIn && out.visSignedIn.h1], contactN: out.contactN}));
        });

        if (on('off') && S.payLink && !S.offDone) await sect('off', async () => {
            const out = {};
            const linkPath = localPath(S.payLink);
            const pc = `${t}pc@mail.test`;
            // "Enable" unticked, the instructions kept
            await as(u('mgr'), t);
            await paySettings(t, 'off-01-mgr-settings');
            await page.locator('#payments input[name=paymentsEnabled]').uncheck();
            out.saveOff = await savePaySettings('off-02-mgr-enable-unticked-saved');
            out.settingsOff = await paySettings(t, 'off-03-mgr-settings-reloaded');
            await as(u('au'), t);
            out.enableOffLink = await land(linkPath, 'off-04-au-email-link-enable-off');
            const c0 = await mcount(pc, 'Manual Payment Notification');
            out.enableOffNotify = await pressNav(page.getByRole('link', {name: 'Send notification of payment'}), 'off-05-au-notify-enable-off');
            await sleep(3000);
            out.enableOffCount = {before: c0, after: await mcount(pc, 'Manual Payment Notification')};
            // "Enable" ticked, the instructions emptied: ManualPayment installed and chosen, not configured
            await as(u('mgr'), t);
            await paySettings(t, 'off-06-mgr-settings');
            await page.locator('#payments input[name=paymentsEnabled]').check(); await sleep(300);
            await page.locator('#payments textarea[name=manualInstructions]').fill('');
            out.saveEmpty = await savePaySettings('off-07-mgr-instructions-emptied-saved');
            out.settingsEmpty = await paySettings(t, 'off-08-mgr-settings-reloaded');
            const notifyPath = S.notifyPath || `/payment/plugin/ManualPayment/notify/${S.payId}`;
            await as(u('au'), t);
            out.auLink = await typed(t, linkPath.replace(`/index.php/${t}`, ''), 'off-09-au-email-link-instructions-empty');
            out.auNotify = await typed(t, notifyPath, 'off-10-au-notify-unconfigured');
            await as(u('mgr'), t);
            out.mgrNotify = await typed(t, notifyPath, 'off-11-mgr-notify-unconfigured');
            out.mgrUnknown = await typed(t, '/payment/plugin/NoSuchPayment', 'off-12-mgr-unknown-unconfigured');
            await visitor();
            out.visitorNotify = await typed(t, notifyPath, 'off-13-visitor-notify-unconfigured');
            await sleep(3000);
            out.countAfter = await mcount(pc, 'Manual Payment Notification');
            S.offDone = true; save();
            fact('off', out);
            log('[off]', JSON.stringify({enableOff: [out.enableOffLink.status, out.enableOffLink.h1], notify: [out.enableOffNotify.h1, out.enableOffCount], empty: [out.auLink.first, out.auLink.status, out.auLink.text], countAfter: out.countAfter}));
        });
    } finally {
        record('i1-dialogs', {dialogs});
        await close();
    }
});
