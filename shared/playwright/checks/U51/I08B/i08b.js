// U51 claim check I08B (housekeeping 2026-12-08): incidentals row "U51 Subscriptions" — the individual
// purchase page opened with no subscription id logs a `rawurlencode(): Passing null` deprecation
// (lib/pkp/classes/core/PKPPageRouter.php:279, from purchaseIndividualSubscription.tpl:14). Spec passages:
// Rule 32 "The purchase pages need a signed-in reader" (lines 550-557), register A12 (1728-1734),
// notes f, td19, f-a12 (docs/specs/U51-subscriptions.md).
//
// One entry script, no PART. Each run seeds its own OJS scratch journals (tag prefix u51i08b):
//   P  subscriptions required, payments set up (USD, Manual Fee Payment with instructions); types
//      "I08B Individual" (10 USD, 12 months) and "I08B Institutional"; users mg (Journal Manager),
//      rd (Reader, no subscription), rs (Reader who presses "Save"), ac (Reader, an active individual subscription).
//   O  OPEN ACCESS, payments set up, both types; rd.
//   Q  subscriptions, Manual Fee Payment with NO instructions, both types; rd.
//   D  subscriptions, payments NOT ENABLED (instructions saved), both types; rd.
//   N  subscriptions, payments set up, NO type; rd.
// OJS steps: V (signed out on P: "Subscriptions", "My Subscriptions", both purchase addresses, user/payMembership;
// the purchase addresses on O, Q, D, N); R (rd on P: the two pages, "Purchase New Subscription" under each heading,
// the purchase pages' form, the server log's Deprecated lines, the same GETs replayed through index.php in the PHP
// CLI with E_ALL in rd's session; leave the individual page once with something typed); S (rs presses "Save" on the
// individual page; the page after it, "My Subscriptions" after, and after a reload); A (ac: the "Purchase" button of
// an active subscription, the address WITH an id, the axis's other end, same log and CLI reads; nothing saved);
// M (mg on P: both purchase addresses); X (rd on O, Q, D, N: both addresses; on N also the two pages).
// OMP, OPS: read-only controls on publicknowledge, signed out and as reader.rosa (the purchase and subscription
// addresses only).
//
// Run (main, two runs; `bin/app-lock.sh shared` because the CLI replay reads the checkout):
//   PROBE_FEATURE=U51 PROBE_AGENT=ccI08B PROBE_NOTES_FEATURE=U51 PROBE_RUN=r1 \
//     bin/app-lock.sh shared ojs,omp,ops -- node bin/probe.js all shared/playwright/checks/U51/I08B/i08b.js
//   (PROBE_RUN=r2 for the second run.)
// Outputs: .reports/U51/ccI08B/: facts-<run>-<app>.json via outFile(), snapshots and PNGs by step name.
// The one other file: shared/playwright/checks/U01/I07A/cli-request.php (the U01 checker's helper, run by
// cliRequest()): the fleets' `php -S` keep the CLI php.ini's E_ALL & ~E_DEPRECATED outside a Smarty render.
// Database reads (psql SELECT) are evidence only. No assertions.
const fs = require('fs');
const path = require('path');
const {spawnSync} = require('child_process');
const {forEachApp, launch, signIn, signOut, screen, shot, record, loc, note, idle, tag, serverLog, sql, outFile} = require('../../../probe');

const RUN = process.env.PROBE_RUN || 'r0';
const REPO = path.resolve(__dirname, '../../../../..');
const CLI = path.resolve(__dirname, '../../U01/I07A/cli-request.php');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));

forEachApp(async (app) => {
    const isOJS = app.name === 'ojs';
    const facts = {run: RUN, app: app.name, line: app.line || 'main', started: new Date().toISOString()};
    const factFile = outFile('facts.json');
    const save = () => fs.writeFileSync(factFile, JSON.stringify(facts, null, 2));
    const fact = (k, v) => { facts[k] = v; save(); console.log(`[i08b ${app.name} ${k}]`, JSON.stringify(v).slice(0, 1200)); };
    const log = serverLog(app);
    const depLog = serverLog(app, {match: /Deprecated|rawurlencode|Passing null/i});

    function cliRequest(p, {cookies} = {}) {
        const [pp, qq] = p.split('?');
        const spec = {root: path.resolve(REPO, app.root), method: 'GET', path: pp.replace(/^\/index\.php/, ''), query: qq || '', cookies, host: `127.0.0.1:${app.port}`};
        const r = spawnSync('php', [CLI, JSON.stringify(spec)], {
            env: {...process.env, PKP_CONFIG_FILE: path.resolve(REPO, app.configFile), TEST_API_KEY: app.testApiKey},
            encoding: 'utf8', timeout: 120_000, maxBuffer: 64 * 1024 * 1024});
        const err = String(r.stderr || '').split('\n');
        const body = String(r.stdout || '');
        const action = (body.match(/<form[^>]*id="subscriptionForm"[^>]*action="([^"]*)"/) || [])[1] || null;
        return {request: `GET /index.php${spec.path}`, signedIn: !!(cookies && Object.keys(cookies).length), exit: r.status,
            ended: err.some((l) => l.includes('-cli] end')),
            php: err.filter((l) => /^PHP /.test(l)).map((l) => l.replace(/\s+/g, ' ').trim()),
            bodyBytes: body.length, formAction: action, bodyHead: flat(body.replace(/<[^>]+>/g, ' '), 200)};
    }
    const cookiesOf = async (page) => Object.fromEntries((await page.context().cookies()).map((c) => [c.name, c.value]));

    const {page, close} = await launch(app);
    try {
        let n = 0;
        /** What the page holds that the lines need: status, title, h1, the form, the purchase links. */
        async function facts0(resp) {
            return page.evaluate(() => {
                const t = (e) => (e ? e.innerText.replace(/\s+/g, ' ').trim() : null);
                const form = document.querySelector('form#subscriptionForm');
                return {
                    url: location.href, title: document.title, h1: t(document.querySelector('h1')),
                    bodyChars: document.body ? document.body.innerText.trim().length : 0,
                    loginForm: !!document.querySelector('form#login, input[name="username"]'),
                    homeMark: !!document.querySelector('.page_index_journal, body.pkp_page_index'),
                    bodyClass: document.body ? document.body.className : null,
                    form: form ? {action: form.getAttribute('action'),
                        selects: [...form.querySelectorAll('select')].map((s) => ({name: s.name, options: [...s.options].map((o) => ({v: o.value, t: o.text.trim(), sel: o.selected}))})),
                        inputs: [...form.querySelectorAll('input:not([type=hidden])')].map((i) => ({name: i.name, value: i.value})),
                        buttons: [...form.querySelectorAll('button, a.cancel, a')].map((b) => ({tag: b.tagName, text: t(b), href: b.getAttribute('href')}))} : null,
                    purchaseLinks: [...document.querySelectorAll('a[href*="purchaseSubscription"], a[href*="completePurchaseSubscription"], a[href*="payRenewSubscription"]')].map((a) => ({text: t(a), href: a.getAttribute('href'), cls: a.className})),
                    navLinks: [...document.querySelectorAll('nav a, .pkp_navigation_user a')].map((a) => ({text: t(a), href: a.getAttribute('href')})).filter((l) => /subscri/i.test(l.href || '') || /subscri/i.test(l.text || '')),
                };
            }).then((f) => ({status: resp ? resp.status() : null, ...f})).catch((e) => ({status: resp ? resp.status() : null, error: flat(e.message, 200)}));
        }
        /** Open an address the way a typed URL does; screen first, then the facts and the log lines since. */
        async function land(p, name) {
            const m = log.mark(), dm = depLog.mark();
            const chain = [];
            const onResp = (r) => { if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) chain.push(`${r.status()} ${r.url().replace(app.baseURL, '')}`); };
            page.on('response', onResp);
            const resp = await page.goto(app.url(p)).catch((e) => { chain.push(`goto error ${flat(e.message, 120)}`); return null; });
            await idle(page).catch(() => {});
            page.off('response', onResp);
            const nm = `${String(++n).padStart(2, '0')}-${name}`;
            record(nm, await screen(page));
            await shot(page, nm);
            const f = {...(await facts0(resp)), chain, log: log.since(m), deprecations: depLog.since(dm)};
            record(nm, {facts: f}, {merge: true});
            return f;
        }
        /** Press one control that navigates; the screen first, then the facts. */
        async function press(locator, name) {
            const m = log.mark(), dm = depLog.mark();
            const cnt = await locator.count();
            if (!cnt) return {missing: true};
            const info = await locator.first().evaluate((e) => ({text: e.innerText.replace(/\s+/g, ' ').trim(), href: e.getAttribute('href')})).catch(() => null);
            const chain = [];
            const onResp = (r) => { if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) chain.push(`${r.request().method()} ${r.status()} ${r.url().replace(app.baseURL, '')}`); };
            page.on('response', onResp);
            const navP = page.waitForNavigation({timeout: 15_000, waitUntil: 'load'}).catch(() => null);
            await locator.first().click();
            const resp = await navP;
            await idle(page).catch(() => {});
            page.off('response', onResp);
            const nm = `${String(++n).padStart(2, '0')}-${name}`;
            record(nm, await screen(page));
            await shot(page, nm);
            const f = {pressed: info, ...(await facts0(resp)), chain, log: log.since(m), deprecations: depLog.since(dm)};
            record(nm, {facts: f}, {merge: true});
            return f;
        }
        const brief = (f) => ({status: f.status, url: f.url && f.url.replace(app.baseURL, ''), chain: f.chain, title: f.title, h1: f.h1, bodyChars: f.bodyChars,
            login: f.loginForm, home: f.homeMark, form: f.form, purchaseLinks: f.purchaseLinks, log: f.log, deprecations: f.deprecations});

        if (!isOJS) {
            // Read-only controls on publicknowledge (multi-app rule 4): the addresses exist only in OJS.
            const ctx = app.contextPath;
            await signOut(page).catch(() => {});
            for (const p of ['user/purchaseSubscription/individual', 'user/purchaseSubscription/institutional', 'about/subscriptions', 'user/subscriptions']) {
                fact(`visitor ${p}`, brief(await land(`/index.php/${ctx}/${p}`, `ctl-visitor-${p.replace(/\//g, '-')}`)));
            }
            await signIn(page, 'reader.rosa', {contextPath: ctx});
            for (const p of ['user/purchaseSubscription/individual', 'user/purchaseSubscription/institutional', 'about/subscriptions', 'user/subscriptions']) {
                fact(`rosa ${p}`, brief(await land(`/index.php/${ctx}/${p}`, `ctl-rosa-${p.replace(/\//g, '-')}`)));
            }
            return;
        }

        // ------------------------------------------------------------ seed
        const t = tag('u51i08b');
        const U = (p, k, role = 'reader') => ({username: `${p}${k}`, roles: [role], givenName: k.toUpperCase(), familyName: `Ieightb${k}`});
        const base = (p, name) => ({name: `U51 I08B ${name}`, acronym: 'IEIGHTB', contactName: 'I08B Principal', contactEmail: `${p}pc@mail.test`});
        const PAY = {currency: 'USD', paymentPluginName: 'ManualPayment', manualInstructions: 'Send a cheque to the I08B desk.'};
        const CONTACT = (p) => ({subscriptionName: 'I08B Desk', subscriptionEmail: `${p}desk@mail.test`, subscriptionMailingAddress: '1 Desk Road'});
        const T_IND = {name: 'I08B Individual', cost: 10, currency: 'USD', duration: 12};
        const T_INS = {name: 'I08B Institutional', cost: 100, currency: 'USD', duration: 12, institutional: true};
        const C = {};
        const mk = async (key, spec) => {
            const p = `${t}${key.toLowerCase()}`;
            const r = await app.api.createContext({tag: p, ...spec(p)});
            C[key] = {path: r.path || p, p, contextId: r.contextId, users: r.users, subs: r.subscriptions, types: r.subscriptionTypes};
            return C[key];
        };
        await mk('P', (p) => ({context: base(p, 'buying'), publishingMode: 'subscription', payments: {...PAY}, ...CONTACT(p),
            users: [U(p, 'mg', 'manager'), U(p, 'rd'), U(p, 'rs'), U(p, 'ac')],
            subscriptionTypes: [T_IND, T_INS], subscriptions: [{user: `${p}ac`, type: 'I08B Individual'}]}));
        await mk('O', (p) => ({context: base(p, 'open'), publishingMode: 'open', payments: {...PAY}, users: [U(p, 'rd')], subscriptionTypes: [T_IND, T_INS]}));
        await mk('Q', (p) => ({context: base(p, 'no instructions'), publishingMode: 'subscription', payments: {currency: 'USD', paymentPluginName: 'ManualPayment'}, ...CONTACT(p),
            users: [U(p, 'rd')], subscriptionTypes: [T_IND, T_INS]}));
        await mk('D', (p) => ({context: base(p, 'not enabled'), publishingMode: 'subscription', payments: {...PAY, enabled: false}, ...CONTACT(p),
            users: [U(p, 'rd')], subscriptionTypes: [T_IND, T_INS]}));
        await mk('N', (p) => ({context: base(p, 'no type'), publishingMode: 'subscription', payments: {...PAY}, ...CONTACT(p), users: [U(p, 'rd')]}));
        fact('seed', C);
        const P = C.P.path;
        const u = (key, k) => `${C[key].p}${k}`;
        const paymentRows = () => sql(app, `SELECT count(*) FROM queued_payments`);

        // ------------------------------------------------------------ V: signed out
        await signOut(page).catch(() => {});
        fact('V P about/subscriptions', brief(await land(`/index.php/${P}/about/subscriptions`, 'v-P-subscriptions')));
        fact('V P user/subscriptions', brief(await land(`/index.php/${P}/user/subscriptions`, 'v-P-my-subscriptions')));
        for (const kind of ['individual', 'institutional']) {
            fact(`V P purchase ${kind}`, brief(await land(`/index.php/${P}/user/purchaseSubscription/${kind}`, `v-P-purchase-${kind}`)));
            fact(`V P purchase ${kind} cli`, cliRequest(`/index.php/${P}/user/purchaseSubscription/${kind}`));
        }
        const q0 = paymentRows();
        fact('V P payMembership', {...brief(await land(`/index.php/${P}/user/payMembership`, 'v-P-payMembership')), queuedBefore: q0, queuedAfter: paymentRows()});
        fact('V P payMembership cli', cliRequest(`/index.php/${P}/user/payMembership`));
        for (const key of ['O', 'Q', 'D', 'N']) {
            for (const kind of ['individual', 'institutional']) {
                fact(`V ${key} purchase ${kind}`, brief(await land(`/index.php/${C[key].path}/user/purchaseSubscription/${kind}`, `v-${key}-purchase-${kind}`)));
            }
        }

        // ------------------------------------------------------------ R: rd on P (no subscription)
        await signIn(page, u('P', 'rd'), {contextPath: P});
        fact('R about/subscriptions', brief(await land(`/index.php/${P}/about/subscriptions`, 'r-subscriptions')));
        await loc(page, 'Subscriptions page: individual Purchase New Subscription', page.locator('.subscriptions_individual_purchase a'));
        fact('R user/subscriptions', brief(await land(`/index.php/${P}/user/subscriptions`, 'r-my-subscriptions')));
        await loc(page, 'My Subscriptions: individual Purchase New Subscription', page.locator('.pkp_structure_main a.action[href*="purchaseSubscription/individual"]'));
        let f = await press(page.locator('.pkp_structure_main a.action[href*="purchaseSubscription/individual"]'), 'r-press-purchase-new-individual');
        fact('R press individual', brief(f));
        await loc(page, 'Purchase Individual Subscription: Save', page.locator('form#subscriptionForm button.submit'));
        fact('R individual cli', cliRequest(`/index.php/${P}/user/purchaseSubscription/individual`, {cookies: await cookiesOf(page)}));
        // the sweep: leave once with something typed and unsaved
        const dialogs = [];
        const onDlg = async (d) => { dialogs.push({type: d.type(), message: d.message()}); await d.accept().catch(() => {}); };
        page.on('dialog', onDlg);
        await page.locator('form#subscriptionForm input[name="membership"]').fill('unsaved I08B');
        await page.locator('form#subscriptionForm input[name="membership"]').blur();
        f = await press(page.locator('.pkp_site_name a').first(), 'r-leave-individual-typed');
        page.off('dialog', onDlg);
        fact('R leave typed', {url: f.url, dialogs, home: f.homeMark});
        await land(`/index.php/${P}/user/subscriptions`, 'r-my-subscriptions-2');
        f = await press(page.locator('.pkp_structure_main a.action[href*="purchaseSubscription/institutional"]'), 'r-press-purchase-new-institutional');
        fact('R press institutional', brief(f));
        fact('R institutional cli', cliRequest(`/index.php/${P}/user/purchaseSubscription/institutional`, {cookies: await cookiesOf(page)}));
        // the address typed, signed in (Rule 32's "addresses")
        fact('R typed individual', brief(await land(`/index.php/${P}/user/purchaseSubscription/individual`, 'r-typed-individual')));

        // ------------------------------------------------------------ S: rs presses "Save" on the individual page
        await signIn(page, u('P', 'rs'), {contextPath: P});
        await land(`/index.php/${P}/user/subscriptions`, 's-my-subscriptions');
        f = await press(page.locator('.pkp_structure_main a.action[href*="purchaseSubscription/individual"]'), 's-purchase-individual');
        fact('S page', brief(f));
        f = await press(page.locator('form#subscriptionForm button.submit'), 's-press-save');
        fact('S after save', brief(f));
        fact('S db', sql(app, `SELECT s.subscription_id, s.status, s.date_start, s.date_end FROM subscriptions s JOIN users u ON u.user_id = s.user_id WHERE u.username = '${u('P', 'rs')}'`));
        fact('S my subscriptions', brief(await land(`/index.php/${P}/user/subscriptions`, 's-my-subscriptions-after')));
        await page.reload(); await idle(page);
        record(`${String(++n).padStart(2, '0')}-s-my-subscriptions-reload`, await screen(page));

        // ------------------------------------------------------------ A: ac, the address with an id (the axis's other end)
        await signIn(page, u('P', 'ac'), {contextPath: P});
        f = await land(`/index.php/${P}/user/subscriptions`, 'a-my-subscriptions');
        fact('A my subscriptions', brief(f));
        f = await press(page.locator('.pkp_structure_main a.cmp_button[href*="purchaseSubscription/individual/"]'), 'a-press-purchase');
        fact('A press purchase', brief(f));
        const withId = f.url ? new URL(f.url).pathname : null;
        if (withId) fact('A purchase cli', cliRequest(withId, {cookies: await cookiesOf(page)}));

        // ------------------------------------------------------------ M: the Journal Manager
        await signIn(page, u('P', 'mg'), {contextPath: P});
        for (const kind of ['individual', 'institutional']) {
            fact(`M purchase ${kind}`, brief(await land(`/index.php/${P}/user/purchaseSubscription/${kind}`, `m-purchase-${kind}`)));
        }

        // ------------------------------------------------------------ X: rd on O, Q, D, N
        for (const key of ['O', 'Q', 'D', 'N']) {
            await signIn(page, u(key, 'rd'), {contextPath: C[key].path});
            for (const kind of ['individual', 'institutional']) {
                fact(`X ${key} purchase ${kind}`, brief(await land(`/index.php/${C[key].path}/user/purchaseSubscription/${kind}`, `x-${key}-purchase-${kind}`)));
            }
            if (key === 'N') {
                fact('X N about/subscriptions', brief(await land(`/index.php/${C.N.path}/about/subscriptions`, 'x-N-subscriptions')));
                fact('X N user/subscriptions', brief(await land(`/index.php/${C.N.path}/user/subscriptions`, 'x-N-my-subscriptions')));
                fact('X N home', brief(await land(`/index.php/${C.N.path}`, 'x-N-home')));
            }
        }
        if (RUN === 'r1') {
            const dep = (facts['R press individual'] || {}).deprecations || [];
            note(`I08B: the purchase pages: \`form#subscriptionForm\` (action, \`select[name="typeId"]\`, \`button.submit\` "Save"); "Purchase New Subscription" on My Subscriptions is \`.pkp_structure_main a.action[href*="purchaseSubscription/<kind>"]\`; the individual page's Deprecated line ${dep.length ? 'reaches' : 'does not reach'} the probe server log (read with serverLog(app, {match: /Deprecated/})), and cli-request.php (U01/I07A) replays it with E_ALL.`);
        }
    } finally {
        await close();
    }
});
