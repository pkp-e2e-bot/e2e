// rr13979a S1: a password change through Profile › Password and through the
// "Forgot your password?" link, at the PR heads (Laravel 13). A scratch context
// and two scratch readers; nothing seeded is touched.
// Run: PROBE_FEATURE=sync PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/sync/pkp-lib-13979/password.js
const {forEachApp, launch, signIn, signOut, screen, shot, record, idle, tag, serverLog, sql} =
    require('../../../probe');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 800) => (s || '').replace(/\s+/g, ' ').trim().slice(0, n);

forEachApp(async (app) => {
    const t = tag('rr79');
    const pw = `${t}pw`, rs = `${t}rs`;
    const C = await app.api.createContext({
        tag: t,
        context: {name: `RR13979 ${t}`},
        users: [{username: pw, roles: ['reader']}, {username: rs, roles: ['reader']}],
    });
    const out = {context: {path: t, id: C.contextId}};
    const hashOf = (u) => sql(app, `select password from users where username = '${u}'`).trim();
    const log = serverLog(app);

    const {page, close} = await launch(app);
    const fiveHundreds = [];
    page.on('response', (r) => { if (r.status() >= 500) fiveHundreds.push(`${r.status()} ${r.request().method()} ${r.url().replace(/^https?:\/\/[^/]+/, '')}`); });
    try {
        // ── Profile › Password ───────────────────────────────────────────
        if (!process.env.ONLY_RESET) {
        const newPw = `${pw}-new-Pass-1`;
        const before = hashOf(pw);
        await signIn(page, pw, {password: `${pw}${pw}`, contextPath: t});
        await page.goto(app.url(`/index.php/${t}/en/user/profile/changePassword`));
        await idle(page);
        const form = page.locator('#changePasswordForm');
        await form.waitFor({timeout: 30_000});
        await form.locator('input').evaluateAll((els) => els.forEach((e) => e.removeAttribute('maxlength')));
        await form.locator('input[name="oldPassword"]').fill(`${pw}${pw}`);
        await form.locator('input[name="password"]').fill(newPw);
        await form.locator('input[name="password2"]').fill(newPw);
        const from = log.mark();
        const resp = page.waitForResponse((r) => /save-password|savePassword/i.test(r.url()) && r.request().method() === 'POST', {timeout: 30_000}).catch(() => null);
        await form.getByRole('button', {name: 'Save'}).click();
        const r = await resp;
        await sleep(1500);
        out.profile = {
            request: r ? r.url().replace(/^https?:\/\/[^/]+/, '') : null,
            status: r ? r.status() : null,
            body: r ? flat(await r.text().catch(() => ''), 1500) : null,
            savedToast: await page.locator('[role="status"]').filter({hasText: 'saved'}).count(),
            hashChanged: hashOf(pw) !== before,
            serverLog: log.since(from).slice(0, 12),
        };
        record('s1-profile-after-save', await screen(page));
        await shot(page, 's1-profile-after-save');
        // Is the new password the one that signs in now?
        await signOut(page).catch(() => {});
        await signIn(page, pw, {password: newPw, contextPath: t}).catch((e) => { out.profile.signInNew = `ERR ${String(e.message).slice(0, 200)}`; });
        await idle(page);
        out.profile.afterSignInNewUrl = page.url().replace(/^https?:\/\/[^/]+/, '');
        await signOut(page).catch(() => {});
        }

        // ── "Forgot your password?" link ────────────────────────────────
        const email = `${rs}@mail.test`;
        const since = new Date(Date.now() - 2000);
        await page.goto(app.url(`/index.php/${t}/en/login/lostPassword`));
        await idle(page);
        await page.locator('input#email, input[name="email"]').first().fill(email);
        await page.locator('form#lostPasswordForm button[type="submit"], form#lostPasswordForm [type="submit"]').first().click();
        await page.waitForLoadState('load').catch(() => {});
        let msg = null;
        for (let i = 0; i < 40 && !msg; i++) {
            msg = await app.mail.find({to: email, since}).catch(() => null);
            if (!msg) await sleep(500);
        }
        const full = msg && msg.ID ? await app.mail.fullMessage(msg.ID).catch(() => null) : null;
        const text = full ? `${full.Text || ''} ${full.HTML || ''}` : (msg ? JSON.stringify(msg) : '');
        const link = ((text.match(/https?:\/\/[^\s"'<>]*login\/resetPassword\/[^\s"'<>]+/) || [null])[0] || '').replace(/&amp;/g, '&') || null;
        out.reset = {mailFound: !!msg, link: link ? link.replace(/^https?:\/\/[^/]+/, '') : null};
        if (link) {
            const beforeRs = hashOf(rs);
            const path = link.replace(/^https?:\/\/[^/]+/, '').replace(/[)>\].,]+$/, '');
            await page.goto(app.url(path));
            await idle(page);
            record('s1-reset-form', await screen(page));
            const newRs = `${rs}-new-Pass-2`;
            await page.locator('input[name="password"]').evaluateAll((els) => els.forEach((e) => e.removeAttribute('maxlength')));
            await page.locator('input[name="password2"]').evaluateAll((els) => els.forEach((e) => e.removeAttribute('maxlength')));
            await page.locator('input[name="password"]').fill(newRs);
            await page.locator('input[name="password2"]').fill(newRs);
            const from2 = log.mark();
            const resp2 = page.waitForResponse((x) => /updatePassword/i.test(x.url()) && x.request().method() === 'POST', {timeout: 30_000}).catch(() => null);
            await page.locator('form [type="submit"]').first().click();
            const r2 = await resp2;
            await page.waitForLoadState('load').catch(() => {});
            await sleep(1000);
            const s = await screen(page);
            record('s1-reset-after-submit', s);
            await shot(page, 's1-reset-after-submit');
            out.reset.status = r2 ? r2.status() : null;
            out.reset.pageText = flat((s.text && (s.text.main || s.text.body)) || '', 800);
            out.reset.title = await page.title();
            out.reset.hashChanged = hashOf(rs) !== beforeRs;
            out.reset.serverLog = log.since(from2).slice(0, 12);
        }
        out.fiveHundreds = fiveHundreds;
    } finally {
        record('s1-result', out);
        console.log(JSON.stringify(out, null, 2));
        await close();
    }
});
