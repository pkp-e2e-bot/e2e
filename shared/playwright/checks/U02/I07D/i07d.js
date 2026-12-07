// U02 "Registration & account validation": claim check, chunk I07D (2026-12-07).
// Incidentals row: pressing the Register form's "Register" as a new visitor adds a PHP deprecation from
// `lib/pkp/pages/user/RegistrationHandler.php` (`str_replace()` given null from `getUserVar('source')`)
// to the server log when the form posts no `source`. Spec lines owned: Rule 9 (Signed in on success, the
// interrupted destination, the header's "Register" on the Login page), Side effects "On registration",
// footnote h (the post-registration `source` branch).
//
// Runs on a dataset fleet (PKP's dataset): main, then once more on stable-3_5_0.
//   PROBE_FEATURE=U02 PROBE_NOTES_FEATURE=U02 PROBE_AGENT=ccI07D PROBE_RUN=r1 \
//     bin/app-lock.sh shared ojs,omp,ops -- node bin/probe.js all shared/playwright/checks/U02/I07D/i07d.js
//   PKP_E2E_LINE=stable-3_5_0 PROBE_FEATURE=U02-3_5 PROBE_NOTES_FEATURE=U02 PROBE_AGENT=ccI07D PROBE_RUN=s1 \
//     bin/app-lock.sh shared ojs,omp,ops -- node bin/probe.js all shared/playwright/checks/U02/I07D/i07d.js
// (r1, r2 on main; s1, s2 on 3.5; one run at a time per fleet, since the deprecation line carries no
// address and is paired with the request by time). Fleets: `npm run fleet-prep -- --feature U02 --dataset 1`
// (and `PKP_E2E_LINE=stable-3_5_0 … --feature U02-3_5 --dataset 1`).
// Helpers come from the U02 SW2 sweep's `../SW2/lib.js` (fill, press, completeFacts, openRoles,
// rolesFacts, header, W); nothing else is read or written between scripts.
//
// Each run seeds a scratch context `<tag>` (tag u02i07d…) with a manager and registers throwaway
// visitors there; `publicknowledge` and the dataset users are only read. Per app it drives:
//   none     journal-level Register page, signed out, no `source`: a refused press (passwords differ),
//            then a valid press with the notification box unticked: the server log lines between the
//            two marks, the landing (read, then reloaded), the Roles tab, the stored email opt-out,
//            the mail to the address
//   source   the Login page holding an interrupted destination (`dashboard/mySubmissions` typed while
//            signed out): its header "Register" and the form's "Register" link; the form's link pressed;
//            the hidden `source`; the reviewer offer ticked with interests (OJS, OMP) and the
//            notification box ticked; the press; the server log; the landing; the Roles tab; the mail
//   site     the site-level Register page with the scratch context's Reader ticked: the press, the log
//   cli      the fleets' `php -S` keep the CLI php.ini's `E_ALL & ~E_DEPRECATED`, so a handler's
//            "Passing null" deprecation never reaches `.server-logs/` (only Smarty renders report it).
//            This part fills each form on screen as above, then replays the browser's own POST (its
//            fields, CSRF token and session cookie, not pressed) through the app's index.php in the PHP
//            CLI with E_ALL reported, by the U01 I07A helper `../../U01/I07A/cli-request.php`: a
//            refused POST (passwords differ), a valid journal-level POST with no `source`, one carrying
//            the Login page's `source`, a site-level one, and a GET of the page as control.
// PART=browser (default: none, source, site) or PART=cli; run both. Nothing is asserted: screens go to
// screen() records, facts to `facts-<app>` (`facts-cli-<app>` for PART=cli).
const path = require('path');
const {spawnSync} = require('child_process');
const {forEachApp, launch, signOut, screen, shot, record, loc, note, idle, tag, sql, serverLog} = require('../../../probe');
const L = require('../SW2/lib.js');

const PART = process.env.PART || 'browser';
const REPO = path.resolve(__dirname, '../../../../..');
const HELPER = path.resolve(__dirname, '../../U01/I07A/cli-request.php');

const {flat, rel, W, T} = L;
const LOGMATCH = /Deprecated|RegistrationHandler|error|exception|fatal|warning|\[5\d\d\]|user\/register|\[harness\] begin .*register/i;

forEachApp(async (app) => {
    const w = W[app.name];
    const t = tag('u02i07d');
    const sfx = t.slice(-6);
    const u = (p) => app.url(`/index.php/${p}`);
    const facts = {app: app.name, line: app.line, dataset: app.dataset, tag: t, steps: {}};
    const errors = [];
    const log = serverLog(app, {match: LOGMATCH});
    facts.logFile = rel(log.file);
    const person = (s) => ({username: `${t}${s}`, email: `${t}${s}@mail.test`, password: `Pw9${sfx}${s}x`, given: 'Iseven', family: `D${s}${sfx}`});
    const q = (query) => {
        try {
            return sql(app, query).split('\n').filter(Boolean);
        } catch (e) {
            return [`error: ${flat(e.message, 200)}`];
        }
    };
    const rolesOf = (username) => q(`select ug.context_id, ugs.setting_value from user_user_groups uug join users u on u.user_id = uug.user_id join user_groups ug on ug.user_group_id = uug.user_group_id left join user_group_settings ugs on ugs.user_group_id = ug.user_group_id and ugs.setting_name = 'name' and ugs.locale = 'en' where u.username = '${username}' order by 1, 2`);
    const optOut = (username) => q(`select nss.setting_name, nss.setting_value, nss.context_id from notification_subscription_settings nss join users u on u.user_id = nss.user_id where u.username = '${username}' order by 1, 2`);
    const userRow = (username) => q(`select username, disabled, date_last_login is not null as signed_in from users where username = '${username}'`);
    const step = async (name, fn) => {
        try {
            await fn();
        } catch (error) {
            errors.push({step: name, error: String(error.message || error).split('\n').slice(0, 3).join(' | ')});
            console.error(`[i07d] ${app.name} ${name} FAILED: ${String(error.message || error).split('\n')[0]}`);
        }
    };
    // The log lines a press wrote: mark before, read after; the clock on both sides pairs them.
    const logged = async (fn) => {
        const from = log.mark();
        const before = new Date().toISOString();
        const out = await fn();
        await new Promise((r) => setTimeout(r, 800));
        const lines = log.since(from).map((l) => flat(l, 400));
        return {before, after: new Date().toISOString(), out, lines, deprecations: lines.filter((l) => /Deprecated/.test(l))};
    };

    const ctx = await app.api.createContext({tag: t, context: {name: `I07D ${sfx}`}, users: [{username: `${t}mg`, roles: ['manager']}]});
    facts.context = {path: t, id: ctx && (ctx.contextId || ctx.id || (ctx.context && ctx.context.id))};
    if (PART === 'cli') return cliPart(app, {t, sfx, u, facts, errors, step, person, rolesOf, userRow, optOut});

    const {page, close} = await launch(app);
    try {
        // ---- none: journal-level, no source --------------------------------------------------------
        const a = person('a');
        await step('none', async () => {
            const s = {};
            await page.goto(u(`${t}/user/register`));
            await idle(page);
            record('none-form', await screen(page));
            await shot(page, 'none-form');
            s.formUrl = rel(page.url());
            s.hiddenSource = await page.locator('form#register input[name="source"]').count();
            s.headerLinks = await L.header(page);
            s.fields = await page.locator('form#register').evaluate((f) => [...f.elements].map((e) => `${e.tagName.toLowerCase()}:${e.type || ''}:${e.name || ''}`)).catch(() => null);
            await loc(page, 'Register page: the "Register" button', page.locator('form#register button.submit'));
            await loc(page, 'Register page: hidden source field', page.locator('form#register input[name="source"]'));
            // Control: a refused press never reaches the post-sign-in branch.
            await L.fill(page, a);
            await page.locator('form#register input[name="password2"]').fill(`${a.password}no`);
            const emailBox = page.locator('form#register input[name="emailConsent"]');
            s.emailConsentPresent = await emailBox.count();
            if (s.emailConsentPresent) await emailBox.setChecked(false);
            s.refused = await logged(() => L.press(page));
            record('none-refused', await screen(page));
            // The valid press, notification box left unticked.
            await L.fill(page, a);
            if (s.emailConsentPresent) await emailBox.setChecked(false);
            s.valid = await logged(() => L.press(page));
            record('none-landing', await screen(page));
            await shot(page, 'none-landing');
            s.landing = await L.completeFacts(page);
            await page.reload();
            await idle(page);
            record('none-landing-reload', await screen(page));
            s.landingReload = await L.completeFacts(page);
            s.user = userRow(a.username);
            s.roles = rolesOf(a.username);
            s.optOut = optOut(a.username);
            await L.openRoles(page, app, t);
            record('none-roles', await screen(page));
            s.rolesTab = await L.rolesFacts(page, [`I07D ${sfx}`]);
            s.mail = await app.mail.count({to: a.email, since: new Date(Date.parse(s.valid.before) - 1000)}).catch((e) => `error: ${flat(e.message, 120)}`);
            facts.steps.none = s;
        });
        await signOut(page).catch(() => {});

        // ---- source: the Login page's interrupted destination ---------------------------------------
        const b = person('b');
        await step('source', async () => {
            const s = {};
            await page.goto(u(`${t}/en/dashboard/mySubmissions`));
            await idle(page);
            record('source-login', await screen(page));
            s.loginUrl = rel(page.url());
            s.headerRegisterHref = rel(await page.locator('#navigationUser').getByRole('link', {name: 'Register', exact: true}).getAttribute('href').catch(() => null));
            const formLink = page.locator('form#login').getByRole('link', {name: 'Register', exact: true});
            await loc(page, 'Login page: the "Register" link below the form', formLink);
            s.formRegisterHref = rel(await formLink.getAttribute('href').catch(() => null));
            await formLink.click();
            await page.waitForLoadState('load');
            await idle(page);
            record('source-form', await screen(page));
            s.formUrl = rel(page.url());
            s.hiddenSource = await page.locator('form#register input[name="source"]').getAttribute('value').catch(() => null);
            await L.fill(page, b);
            // The reviewer offer: one box on a journal and a press, none on a preprint server.
            const reviewer = page.locator('form#register #reviewerOptinGroup input[type="checkbox"]');
            s.reviewerBox = await reviewer.count();
            s.reviewerLabel = flat(await page.locator('form#register #reviewerOptinGroup').innerText().catch(() => null), 200);
            if (s.reviewerBox) {
                await loc(page, 'Register page: the reviewer offer box', reviewer.first());
                await reviewer.first().check();
                const box = page.locator('form#register').getByRole('textbox', {name: 'Reviewing interests'});
                await box.waitFor({state: 'visible', timeout: T});
                await box.pressSequentially(`glacier${sfx}`);
                await box.press('Tab'); // Enter would submit the form
            }
            const emailBox = page.locator('form#register input[name="emailConsent"]');
            if (await emailBox.count()) await emailBox.setChecked(true);
            s.valid = await logged(() => L.press(page));
            record('source-landing', await screen(page));
            await shot(page, 'source-landing');
            s.landingUrl = rel(page.url());
            s.landingHeader = await L.header(page);
            s.user = userRow(b.username);
            s.roles = rolesOf(b.username);
            s.optOut = optOut(b.username);
            s.interests = q(`select s.setting_value from user_interests ui join users u on u.user_id = ui.user_id join controlled_vocab_entry_settings s on s.controlled_vocab_entry_id = ui.controlled_vocab_entry_id and s.setting_name = 'name' where u.username = '${b.username}'`);
            await L.openRoles(page, app, t);
            record('source-roles', await screen(page));
            s.rolesTab = await L.rolesFacts(page, [`I07D ${sfx}`]);
            s.mail = await app.mail.count({to: b.email, since: new Date(Date.parse(s.valid.before) - 1000)}).catch((e) => `error: ${flat(e.message, 120)}`);
            facts.steps.source = s;
        });
        await signOut(page).catch(() => {});

        // ---- site: the site-level Register page, the same handler -----------------------------------
        const c = person('c');
        await step('site', async () => {
            const s = {};
            await page.goto(u('index/en/user/register'));
            await idle(page);
            record('site-form', await screen(page));
            s.formUrl = rel(page.url());
            s.hiddenSource = await page.locator('form#register input[name="source"]').count();
            await L.fill(page, c);
            const blk = L.block(page, `I07D ${sfx}`);
            const reader = L.roleBox(blk, 'Reader');
            s.readerBox = await reader.count();
            if (s.readerBox) await reader.check();
            // The scratch context's own consent line (shown once one of its roles is ticked).
            const consent = blk.getByRole('checkbox', {name: /agree to have my data collected/});
            s.consentBoxes = await consent.count();
            if (s.consentBoxes) await consent.check();
            s.valid = await logged(() => L.press(page));
            record('site-landing', await screen(page));
            s.landing = await L.completeFacts(page);
            s.roles = rolesOf(c.username);
            s.mail = await app.mail.count({to: c.email, since: new Date(Date.parse(s.valid.before) - 1000)}).catch((e) => `error: ${flat(e.message, 120)}`);
            facts.steps.site = s;
        });
        await signOut(page).catch(() => {});
    } finally {
        facts.errors = errors;
        record('facts', facts);
        await close();
    }
    const n = facts.steps;
    const dep = (x) => (x && x.valid ? x.valid.deprecations.length : 'n/a');
    console.log(`[i07d] ${app.name} ${app.line} deprecations: none=${dep(n.none)} refused=${n.none ? n.none.refused.deprecations.length : 'n/a'} source=${dep(n.source)} site=${dep(n.site)} errors=${errors.length}`);
    if (n.none && n.none.valid.deprecations.length) note(`${app.name} ${app.line}: a valid journal-level Register press with no source writes "${flat(n.none.valid.deprecations[0], 200)}" to the dataset fleet's server log (I07D)`);
});

/** A request through the app's index.php in the PHP CLI, E_ALL reported: the PHP messages it raised. */
function cliRequest(app, {method = 'GET', path: p, query = '', post, cookies}) {
    const spec = {root: path.resolve(REPO, app.root), method, path: p, query, post, cookies, host: `127.0.0.1:${app.port}`};
    const r = spawnSync('php', [HELPER, JSON.stringify(spec)], {
        env: {...process.env, PKP_CONFIG_FILE: path.resolve(REPO, app.configFile), TEST_API_KEY: app.testApiKey},
        encoding: 'utf8', timeout: 120_000, maxBuffer: 64 * 1024 * 1024});
    const err = String(r.stderr || '').split('\n');
    return {request: `${method} /index.php${p}${query ? `?${query}` : ''}`, exit: r.status, ended: err.includes('[i07a-cli] end'),
        bodyBytes: String(r.stdout || '').length,
        bodyTitle: (String(r.stdout || '').match(/<title>([\s\S]*?)<\/title>/) || [])[1]?.replace(/\s+/g, ' ').trim() || null,
        php: err.filter((l) => /^PHP /.test(l)).map((l) => l.replace(/\s+/g, ' ').trim())};
}

/** The form as the browser would post it: its action path and its fields, parsed as PHP parses a body. */
async function formPost(page) {
    const {action, body} = await page.locator('form#register').evaluate((f) => ({action: f.action, body: new URLSearchParams(new FormData(f)).toString()}));
    const parsed = spawnSync('php', ['-r', 'parse_str($argv[1], $o); echo json_encode($o);', body], {encoding: 'utf8'});
    const url = new URL(action);
    return {path: url.pathname.replace(/^\/index\.php/, ''), query: url.search.replace(/^\?/, ''), post: JSON.parse(parsed.stdout || '{}'),
        fieldNames: [...new URLSearchParams(body).keys()]};
}

async function cliPart(app, {t, sfx, u, facts, errors, step, person, rolesOf, userRow, optOut}) {
    const cookiesOf = async (page) => Object.fromEntries((await page.context().cookies()).map((c) => [c.name, c.value]));
    const line129 = (r) => r.php.filter((l) => /RegistrationHandler\.php/.test(l));
    const {page, close} = await launch(app);
    facts.part = 'cli';
    try {
        await step('cli.get', async () => {
            facts.steps.get = cliRequest(app, {path: `/${t}/user/register`});
        });
        const d = person('d');
        await step('cli.refused', async () => {
            await page.goto(u(`${t}/user/register`));
            await idle(page);
            record('cli-form', await screen(page));
            await L.fill(page, d);
            await page.locator('form#register input[name="password2"]').fill(`${d.password}no`);
            const f = await formPost(page);
            const r = cliRequest(app, {method: 'POST', path: f.path, query: f.query, post: f.post, cookies: await cookiesOf(page)});
            facts.steps.refused = {fields: f.fieldNames, ...r, registrationHandler: line129(r), user: userRow(d.username)};
        });
        await step('cli.none', async () => {
            await page.goto(u(`${t}/user/register`));
            await idle(page);
            await L.fill(page, d);
            const box = page.locator('form#register input[name="emailConsent"]');
            if (await box.count()) await box.setChecked(false);
            const f = await formPost(page);
            const r = cliRequest(app, {method: 'POST', path: f.path, query: f.query, post: f.post, cookies: await cookiesOf(page)});
            facts.steps.none = {fields: f.fieldNames, sourcePosted: 'source' in f.post, ...r, registrationHandler: line129(r),
                user: userRow(d.username), roles: rolesOf(d.username), optOut: optOut(d.username)};
            // The replay's sign-in regenerates the session in the CLI; the browser never gets the new
            // cookie, so this read shows the signed-out form again (an artefact of the replay).
            await page.goto(u(`${t}/user/register`));
            await idle(page);
            record('cli-none-after', await screen(page));
            facts.steps.none.browserAfter = await L.completeFacts(page);
        });
        await signOut(page).catch(() => {});
        const e = person('e');
        await step('cli.source', async () => {
            await page.goto(u(`${t}/en/dashboard/mySubmissions`));
            await idle(page);
            await page.locator('form#login').getByRole('link', {name: 'Register', exact: true}).click();
            await page.waitForLoadState('load');
            await idle(page);
            record('cli-source-form', await screen(page));
            await L.fill(page, e);
            const f = await formPost(page);
            const r = cliRequest(app, {method: 'POST', path: f.path, query: f.query, post: f.post, cookies: await cookiesOf(page)});
            facts.steps.source = {fields: f.fieldNames, source: f.post.source, ...r, registrationHandler: line129(r), user: userRow(e.username), roles: rolesOf(e.username)};
        });
        await signOut(page).catch(() => {});
        const g = person('g');
        await step('cli.site', async () => {
            await page.goto(u('index/en/user/register'));
            await idle(page);
            record('cli-site-form', await screen(page));
            await L.fill(page, g);
            const blk = L.block(page, `I07D ${sfx}`);
            await L.roleBox(blk, 'Reader').check();
            const consent = blk.getByRole('checkbox', {name: /agree to have my data collected/});
            if (await consent.count()) await consent.check();
            const f = await formPost(page);
            const r = cliRequest(app, {method: 'POST', path: f.path, query: f.query, post: f.post, cookies: await cookiesOf(page)});
            facts.steps.site = {fields: f.fieldNames, sourcePosted: 'source' in f.post, ...r, registrationHandler: line129(r), user: userRow(g.username), roles: rolesOf(g.username)};
        });
        await signOut(page).catch(() => {});
    } finally {
        facts.errors = errors;
        record('facts-cli', facts);
        await close();
    }
    const n = facts.steps;
    const c = (x) => (x ? `${line129(x).length}/${x.php.length}` : 'n/a');
    console.log(`[i07d-cli] ${app.name} ${app.line} RegistrationHandler/all PHP lines: get=${c(n.get)} refused=${c(n.refused)} none=${c(n.none)} source=${c(n.source)} site=${c(n.site)} errors=${errors.length}`);
    if (n.none && n.none.registrationHandler.length) note(`${app.name} ${app.line}: a journal-level Register POST with no source, replayed through index.php in the PHP CLI with E_ALL (U01 I07A helper), raises "${n.none.registrationHandler[0].slice(0, 220)}"; the fleet's php -S log never shows it (CLI php.ini drops E_DEPRECATED) (I07D)`);
}
