// U53 claim check, chunk I1 (housekeeping 2026-12-09): incidentals row "`…/management/editUser` with no
// user id" (ManagementHandler::editUser() calls the removed Dispatcher::handle404()), plus the spec lines it
// bears on: Rule 8 ("Edit" opens the user's roles page; adding a role invites, "Remove Role" and a masthead
// change take effect at once, A14) and footnote e.
// Spec: docs/specs/U53-users-management.md lines 208-217 (Rule 8), footnote e (lines ~1402-1415).
//
// Run per app, twice (r1, r2 may run at once: each seeds its own scratch context, tag prefix u53i1):
//   PROBE_FEATURE=U53 PROBE_AGENT=ccI1 PROBE_RUN=r1 bin/app-lock.sh shared <ojs|omp|ops> -- \
//     node bin/probe.js <ojs|omp|ops> shared/playwright/checks/U53/I1/i1.js
// PHASES=seed,addr,edit,invite (the default, in order). State: i1-state.json through outFile() (RESEED=1 starts over).
// No other script or file is read. Outputs: .reports/U53/ccI1/ (i1-facts-<run>-<app>.json, snapshots, shots).
//
// Scratch context per app and run: m (manager), t (Author + Reader: the row "Edit" is pressed on).
// Phases:
//   seed  the scratch context
//   addr  by address, as the roster's `manager.maya` on publicknowledge (read-only GETs) and as m on the scratch
//         context: `…/management/editUser`, `…/management/settings/user` (no id), `…/settings/user/` (trailing
//         slash), `…/settings/user/999999` (unknown id), `…/settings/user/abc`; status, final address, screen,
//         the server log's lines for each (raw slice kept, the exception text included)
//   edit  m: t's row "…" › "Edit" (Rule 8): the page read; the Reader row's masthead select changed › "Confirm"
//         (the dialog, an "Error" dialog, mail); the Author row's "Remove Role" › "Remove Role" (mail); reload
//         read
//   invite m: t's roles page by address, "Add Another Role" › the section-editor role, today's start date,
//         "Appear on the masthead" (both required) › "Save And Continue" › "Invite user to the role" (mail);
//         then "Add Another Role" left unsaved and the breadcrumb's "Users & Roles" pressed (the way out)
// No assertions: the script records, the reader judges.
const fs = require('fs');
const {forEachApp, launch, signIn, signOut, screen, shot, record, note, idle, tag, outFile, sql, serverLog} =
    require('../../../probe');

const T = 30_000;
const RUN = process.env.PROBE_RUN || 'r0';
const ALL = ['seed', 'addr', 'edit', 'invite'];
const PHASES = (process.env.PHASES || ALL.join(',')).split(',');
const on = (p) => PHASES.includes(p);
const T0 = Date.now();
const log = (...a) => console.log(`[u53i1 ${RUN} +${Math.round((Date.now() - T0) / 1000)}s]`, ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 1500) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const rel = (u) => (u ? String(u).replace(/^https?:\/\/[^/]+/, '') : u);

async function snap(page, name, extra = {}) {
    const s = await screen(page).catch((e) => ({url: page.url(), screenError: flat(e.message, 300)}));
    record(name, {...s, ...extra});
    await shot(page, name).catch(() => {});
    return s;
}

forEachApp(async (app) => {
    const isOPS = app.name === 'ops';
    const isOMP = app.name === 'omp';
    const SE = {ojs: 'Section editor', omp: 'Series editor', ops: 'Moderator'}[app.name];
    const statePath = outFile('i1-state.json');
    const S = fs.existsSync(statePath) && process.env.RESEED !== '1' ? JSON.parse(fs.readFileSync(statePath, 'utf8')) : {};
    const save = () => fs.writeFileSync(statePath, JSON.stringify(S, null, 1));
    const fact = (k, v) => { record('i1-facts', {[k]: v}, {merge: true}); log(`[${app.name} ${k}]`, JSON.stringify(v).slice(0, 1500)); };
    const cu = (ctx, p = '') => app.url(`/index.php/${ctx}${p}`);
    const ctxTable = isOMP ? 'presses' : isOPS ? 'servers' : 'journals';
    const ctxId = isOMP ? 'press_id' : isOPS ? 'server_id' : 'journal_id';
    const uug = (u) => { try { return sql(app, `select (select setting_value from user_group_settings s where s.user_group_id = ug.user_group_id and s.setting_name='name' and s.locale='en'), uug.date_start, uug.date_end, uug.masthead from user_user_groups uug join user_groups ug on ug.user_group_id = uug.user_group_id join users u on u.user_id = uug.user_id where u.username = '${u}' and ug.context_id = (select ${ctxId} from ${ctxTable} where path = '${S.J}') order by uug.user_group_id, uug.date_start`).split('\n').filter(Boolean); } catch (e) { return [`ERR ${flat(e.message, 150)}`]; } };
    const uid = (u) => { try { return sql(app, `select user_id from users where username = '${u}'`).trim(); } catch (e) { return null; } };
    const em = (k) => `${S.t}${k}@mail.test`;
    const slog = serverLog(app);
    const rawSince = (from) => { try { const b = fs.readFileSync(slog.file); return b.slice(from).toString('utf8').split('\n').filter((l) => /error|exception|fatal|warning|undefined| \[5\d\d\]|: 5\d\d /i.test(l)).map((l) => flat(l, 400)).slice(0, 30); } catch (e) { return [`ERR ${flat(e.message, 120)}`]; } };
    const mails = async (k, since) => { await sleep(6000); try { const r = await app.mail._search({to: em(k), since}); return (r.messages || []).map((m) => m.Subject); } catch (e) { return [`ERR ${flat(e.message, 120)}`]; } };

    const {page, close} = await launch(app);
    page.setDefaultTimeout(20_000);
    const dialogs = [];
    page.on('dialog', (d) => { dialogs.push({type: d.type(), message: flat(d.message(), 300), url: rel(page.url())}); d.accept().catch(() => {}); });
    const api = [];
    page.on('response', (r) => { if (/\/api\/v1\/(users|invitations)/.test(r.url()) && r.request().method() !== 'GET') api.push({m: r.request().method(), url: rel(r.url()).slice(0, 200), status: r.status()}); });
    const as = async (user, ctx) => { await signIn(page, user, {contextPath: ctx}); await idle(page).catch(() => {}); };
    const step = async (name, fn) => { if (!on(name)) return; log(app.name, '== phase', name); try { await fn(); } catch (e) { log(app.name, 'phase FAILED', name, flat(e.stack, 900)); fact(`${name}-error`, flat(e.stack, 900)); await snap(page, `i1-err-${name}`).catch(() => {}); } save(); };

    try {
        await step('seed', async () => {
            if (S.J) return;
            await app.api.bootstrapProbe(app.contextPath).catch(() => {});
            const t = tag('u53i1');
            S.t = t;
            const U = (k, roles) => ({username: `${t}${k}`, roles, givenName: `I1${k}`, familyName: `Fam${k}`});
            await app.api.createContext({tag: t, context: {name: `U53 I1 ${t}`, acronym: 'UI1', contactName: 'I1 Contact', contactEmail: `${t}contact@mail.test`},
                users: [U('m', ['manager']), U('t', ['author', 'reader'])]});
            S.J = t;
            S.tid = uid(`${t}t`);
            save();
            fact('seed', {J: S.J, tid: S.tid, t: uug(`${t}t`)});
        });

        // ── addr: the addresses with no / unknown id ─────────────────────────────
        await step('addr', async () => {
            const out = {};
            const paths = ['/en/management/editUser', '/en/management/settings/user', '/en/management/settings/user/', '/en/management/settings/user/999999', '/en/management/settings/user/abc'];
            const who = [['manager.maya', app.contextPath, 'roster'], [`${S.t}m`, S.J, 'scratch']];
            for (const [user, ctx, label] of who) {
                await as(user, ctx);
                for (const p of paths) {
                    const key = `${label}:${p}`;
                    const from = slog.mark();
                    const res = [];
                    const onResp = (r) => { if (r.request().isNavigationRequest()) res.push(`${r.status()} ${rel(r.url())}`); };
                    page.on('response', onResp);
                    let status = null;
                    try { const r = await page.goto(cu(ctx, p)); status = r ? r.status() : null; } catch (e) { status = `goto error ${flat(e.message, 150)}`; }
                    await idle(page).catch(() => {});
                    page.off('response', onResp);
                    const name = `i1-addr-${label}-${p.replace(/^\/en\/management\//, '').replace(/[^a-z0-9]+/gi, '_')}`;
                    const s = await snap(page, name);
                    await sleep(500);
                    out[key] = {status, finalUrl: rel(page.url()), navs: res, title: s.title, h1: flat(await page.locator('h1').first().innerText().catch(() => null), 200),
                        body: flat(await page.locator('body').innerText().catch(() => null), 600), log: slog.since(from).map((l) => flat(typeof l === 'string' ? l : JSON.stringify(l), 400)).slice(0, 12), raw: rawSince(from)};
                    log(app.name, key, status, out[key].finalUrl, out[key].h1);
                }
                await signOut(page).catch(() => {});
            }
            fact('addr', out);
        });

        // ── edit: Rule 8 driven on t's row ───────────────────────────────────────
        await step('edit', async () => {
            const o = {before: uug(`${S.t}t`)};
            await as(`${S.t}m`, S.J);
            await page.goto(cu(S.J, '/en/management/settings/access'));
            const table = page.getByRole('table', {name: /Current Users \(/});
            const row = table.locator('tbody tr').filter({hasText: em('t')}).first();
            await row.waitFor({timeout: T});
            await idle(page).catch(() => {});
            await row.locator('button').last().click();
            o.menu = await page.getByRole('menuitem').allInnerTexts().catch(() => []);
            await page.getByRole('menuitem', {name: 'Edit', exact: true}).click();
            await page.waitForURL(/management\/settings\/user\/\d+/, {timeout: T});
            await idle(page).catch(() => {}); await sleep(800);
            const s1 = await snap(page, 'i1-e01-roles-page');
            o.url = rel(page.url());
            o.h1 = await page.locator('main h1, h1').evaluateAll((hs) => hs.map((h) => h.textContent.replace(/\s+/g, ' ').trim()));
            o.breadcrumb = flat(await page.locator('nav[aria-label*="readcrumb" i], .pkpBreadcrumbs, [class*="readcrumb"]').first().innerText().catch(() => null), 200);
            o.buttons = await page.locator('main').getByRole('button').allInnerTexts().catch(() => []);
            o.rows = await page.locator('main table tr').evaluateAll((trs) => trs.map((tr) => tr.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean)).catch(() => []);
            o.mainText = flat(s1.text && s1.text.main, 1500);
            const rrow = (re) => page.locator('main tr').filter({hasText: re}).first();

            // masthead change on the Reader row
            let since = new Date();
            const sel = rrow(/Reader/).locator('select');
            if (await sel.count()) {
                const shown = await sel.evaluate((el) => el.options[el.selectedIndex]?.text);
                o.mastheadShown = shown;
                const choice = /Does not/.test(shown) ? 'Appear on the masthead' : 'Does not appear on the masthead';
                o.mastheadChoice = choice;
                await sel.selectOption({label: choice});
                await idle(page).catch(() => {});
                const s2 = await snap(page, 'i1-e02-masthead-confirm');
                o.mastheadConfirm = flat(s2.text && s2.text.dialog, 400);
                await page.getByRole('button', {name: 'Confirm', exact: true}).click();
                await idle(page).catch(() => {}); await sleep(1500);
                const s3 = await snap(page, 'i1-e03-masthead-after');
                o.mastheadAfterDialog = flat(s3.text && s3.text.dialog, 400);
                o.mastheadNotices = s3.notices;
                const err = page.getByRole('dialog').filter({hasText: /^\s*Error/});
                if (await err.count()) { o.mastheadError = flat(await err.first().innerText(), 300); await err.first().getByRole('button', {name: 'OK', exact: true}).click().catch(() => {}); await idle(page).catch(() => {}); }
                o.mastheadDb = uug(`${S.t}t`);
                o.mastheadMail = await mails('t', since);
            } else o.mastheadSelect = 'none on the Reader row';

            // Remove Role on the Author row
            since = new Date();
            await rrow(/Author/).getByRole('button', {name: 'Remove Role'}).click();
            await idle(page).catch(() => {});
            const s4 = await snap(page, 'i1-e04-remove-confirm');
            o.removeConfirm = flat(s4.text && s4.text.dialog, 400);
            await page.getByRole('dialog').getByRole('button', {name: 'Remove Role', exact: true}).click();
            await idle(page).catch(() => {}); await sleep(1500);
            const s5 = await snap(page, 'i1-e05-remove-after');
            o.removeAfterRows = await page.locator('main table tr').evaluateAll((trs) => trs.map((tr) => tr.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean)).catch(() => []);
            o.removeAfterDialog = flat(s5.text && s5.text.dialog, 300);
            o.removeDb = uug(`${S.t}t`);
            o.removeMail = await mails('t', since);
            await page.reload(); await idle(page).catch(() => {}); await sleep(800);
            await snap(page, 'i1-e06-reload');
            o.reloadRows = await page.locator('main table tr').evaluateAll((trs) => trs.map((tr) => tr.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean)).catch(() => []);
            o.reloadMasthead = await rrow(/Reader/).locator('select').evaluate((el) => el.options[el.selectedIndex]?.text).catch(() => null);

            o.api = api.slice();
            await signOut(page).catch(() => {});
            fact('edit', o);
        });

        // ── invite: "Add Another Role" sends an invitation (Rule 8), then the way out ─────
        await step('invite', async () => {
            const o = {before: uug(`${S.t}t`)};
            const a0 = api.length;
            await as(`${S.t}m`, S.J);
            await page.goto(cu(S.J, `/en/management/settings/user/${S.tid}`));
            await page.getByRole('button', {name: 'Add Another Role'}).waitFor({timeout: T});
            await idle(page).catch(() => {}); await sleep(800);
            const since = new Date();
            await page.getByRole('button', {name: 'Add Another Role'}).click();
            const newRow = page.getByRole('row').filter({has: page.getByLabel(/^Select a new role/)}).last();
            await newRow.waitFor({timeout: 10_000});
            await newRow.getByLabel(/^Select a new role/).selectOption({label: SE});
            await newRow.getByRole('textbox').fill(new Date().toISOString().slice(0, 10));
            await newRow.getByRole('combobox').last().selectOption({label: 'Appear on the masthead'});
            await snap(page, 'i1-e07-new-role');
            await page.getByRole('button', {name: 'Save And Continue'}).click();
            await page.getByLabel(/^Subject/).waitFor({timeout: T}).catch(() => {});
            await idle(page).catch(() => {}); await sleep(800);
            const s8 = await snap(page, 'i1-e08-compose');
            o.composeSteps = flat(s8.text && s8.text.main, 500);
            const send = page.getByRole('button', {name: 'Invite user to the role'});
            if (await send.count()) {
                await send.click();
                await page.getByRole('dialog').filter({hasText: 'Invitation Sent'}).waitFor({timeout: T}).catch(() => {});
                o.sent = flat((await snap(page, 'i1-e09-sent')).text.dialog, 300);
            } else o.sent = 'no "Invite user to the role" button';
            o.inviteMail = await mails('t', since);
            o.inviteDb = uug(`${S.t}t`);
            await page.keyboard.press('Escape').catch(() => {});
            await idle(page).catch(() => {});

            // way out: a new role row left unsaved, then the breadcrumb's "Users & Roles"
            await page.goto(cu(S.J, `/en/management/settings/user/${S.tid}`));
            await idle(page).catch(() => {}); await sleep(800);
            const d0 = dialogs.length;
            await page.getByRole('button', {name: 'Add Another Role'}).click();
            await sleep(500);
            const crumb = page.getByRole('link', {name: 'Users & Roles', exact: true}).first();
            o.crumbHref = rel(await crumb.getAttribute('href').catch(() => null));
            await crumb.click().catch((e) => { o.crumbClick = flat(e.message, 150); });
            await page.waitForURL(/settings\/access/, {timeout: 15_000}).catch(() => {});
            await idle(page).catch(() => {});
            await snap(page, 'i1-e10-way-out');
            o.wayOut = {url: rel(page.url()), dialogs: dialogs.slice(d0)};
            o.api = api.slice(a0);
            await signOut(page).catch(() => {});
            fact('invite', o);
        });
    } finally {
        fact('dialogs', dialogs);
        await close();
    }
    if (RUN === 'r1' && app.name === 'ojs') note(`ccI1 (2026-12-09): the roles page by address is \`{ctx}/en/management/settings/user/{id}\`; \`{ctx}/management/editUser\` is not an op of pages/management/index.php. The Reader row's masthead <select> takes the labels "Appear on the masthead" / "Does not appear on the masthead" and opens a "Confirm" dialog; "Remove Role" opens a dialog whose own "Remove Role" button confirms (scope it to getByRole('dialog')).`);
});
