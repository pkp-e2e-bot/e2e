// pkp-lib#13731 row #13731e: a password holding a NUL character, pasted into the Register
// page or Profile › Password, ends in a server error (PHP 8's password_hash() throws a
// ValueError) instead of a refusal or a saved password.
//
// No key types a NUL. By default the script pastes it: it puts the text on Chromium's
// clipboard and presses Ctrl+V in each box. With PROBE_INPUT=console it sets each box's
// value as the report's console line does. Either way the form sends what its boxes hold.
//
//   PROBE_FEATURE=issues-lt1208j PROBE_AGENT=lt1208j node bin/probe.js all <this file>
//   PROBE_INPUT=console …   the NUL set into each box as a console line sets it, not pasted
//   PROBE_MODE=nb …   the neighbour check alone: an ordinary password registered, changed and
//                     signed in with, and a too-short one refused, which a fix must leave as
//                     they are (run with the fix in and out)
//
// Each part records what it met and goes on: with a fix in, registration may complete, and
// the walk then signs the new account out and in again with the same pasted password.
const {forEachApp, launch, signIn, signOut, screen, record, note, serverLog, idle, sql} =
    require('../../../probe');

const NUL_TEXT = 'abc\u0000defgh';
// How the NUL gets into a box: `paste` (clipboard and Ctrl+V, the default) or `console`
// (the box's value set as `document.getElementById('password').value = …` sets it).
const INPUT = process.env.PROBE_INPUT === 'console' ? 'console' : 'paste';
const flat = (s, n = 300) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const rel = (u) => (u == null ? u : String(u).replace(/^https?:\/\/[^/]+/, ''));
const codes = (v) => [...(v || '')].map((c) => c.charCodeAt(0));

/** Put `text` on the clipboard and paste it into `box` (Ctrl+V), as a person pastes. */
async function paste(page, box, text) {
    await page.evaluate((t) => navigator.clipboard.writeText(t), text);
    await box.click();
    await box.press('Control+V');
    return codes(await box.inputValue());
}

/** Set the box's value as a line in the browser's console does (the Steps' route). */
async function consoleSet(box, text) {
    await box.evaluate((b, t) => { b.value = t; }, text);
    return codes(await box.inputValue());
}

async function enter(page, box, password) {
    if (password === NUL_TEXT) return INPUT === 'console' ? consoleSet(box, password) : paste(page, box, password);
    await box.fill(password);
    return codes(await box.inputValue());
}

async function bodyHeading(page) {
    return flat(await page.locator('h1').first().innerText({timeout: 2000}).catch(() => null), 160);
}

/** Steps 1–4: the Register page, signed out. */
async function register(app, page, {username, password}) {
    const ctx = app.contextPath;
    await page.goto(app.url(`/index.php/${ctx}/user/register`));
    await idle(page);
    await page.locator('#givenName').fill('U1208j');
    await page.locator('#familyName').fill('Nul');
    await page.locator('#affiliation').fill('PKP');
    await page.locator('#country').selectOption('CA');
    await page.locator('#email').fill(`${username}@mail.test`);
    await page.locator('#username').fill(username);
    const typed = {
        password: await enter(page, page.locator('#password'), password),
        password2: await enter(page, page.locator('#password2'), password),
    };
    for (const box of await page.locator('input[name^="privacyConsent"]').all()) {
        if (await box.isVisible()) await box.check();
    }
    const log = serverLog(app), from = log.mark();
    const answer = page.waitForResponse((r) => r.request().method() === 'POST' && /\/user\/register/.test(r.url()), {timeout: 60_000});
    await page.getByRole('button', {name: 'Register', exact: true}).click();
    const res = await answer.catch((e) => ({status: () => null, error: e.message}));
    await page.waitForLoadState('load').catch(() => {});
    await idle(page).catch(() => {});
    const sc = await screen(page).catch((e) => ({error: e.message}));
    const errors = await page.locator('#formErrors, .pkp_form_error, .cmp_notification.warning').allInnerTexts().catch(() => []);
    const account = sql(app, `select user_id from users where username = '${username}'`).trim();
    return {
        username, typed, status: res.status(), landed: rel(page.url()), title: sc.title,
        h1: await bodyHeading(page), errors: errors.map((e) => flat(e, 300)),
        body: flat(sc.text && (sc.text.main || sc.text.body), 400),
        log: log.since(from).map((l) => flat(l, 300)).slice(0, 6),
        accountMade: account !== '', screen: sc,
    };
}

/** Sign in through the journal's login page, pasting or typing the password. */
async function signInWith(app, page, username, password) {
    await signOut(page).catch(() => {});
    await page.goto(app.url(`/index.php/${app.contextPath}/login`));
    await idle(page);
    await page.locator('input#username, input[name="username"]').first().fill(username);
    const typed = await enter(page, page.locator('input[name="password"]').first(), password);
    const log = serverLog(app), from = log.mark();
    const answer = page.waitForResponse((r) => r.request().method() === 'POST' && /\/login\/signIn/.test(r.url()), {timeout: 30_000});
    await page.locator('form#login button[type="submit"], form#login .submit, form:has(input[name="password"]) button[type="submit"]').first().click();
    const res = await answer.catch(() => null);
    await page.waitForLoadState('load').catch(() => {});
    const errors = await page.locator('.pkp_form_error, .cmp_notification, #formErrors').allInnerTexts().catch(() => []);
    const signedIn = !/\/login(\/|$|\?)/.test(new URL(page.url()).pathname);
    return {
        username, typed, status: res ? res.status() : null, landed: rel(page.url()), signedIn,
        errors: errors.map((e) => flat(e, 200)), log: log.since(from).map((l) => flat(l, 300)).slice(0, 4),
    };
}

/** Steps 5–7: Profile › Password, as dbarnes. */
async function changePassword(app, page, {from, to}) {
    const {ProfilePage} = require('../../../pages/ProfilePage');
    await signIn(page, 'dbarnes', {password: from, contextPath: app.contextPath});
    const profile = new ProfilePage(page, app.contextPath);
    await profile.goto('password');
    await profile.currentPassword().fill(from);
    const typed = {
        password: await enter(page, profile.newPassword(), to),
        password2: await enter(page, profile.repeatPassword(), to),
    };
    const log = serverLog(app), mark = log.mark();
    const answer = page.waitForResponse((r) => r.request().method() === 'POST' && /\/profile-tab\/save-password/.test(r.url()), {timeout: 30_000});
    await profile.saveButton().click();
    const res = await answer.catch(() => null);
    const body = res ? flat(await res.text().catch(() => ''), 400) : null;
    await page.waitForTimeout(1500);
    await idle(page).catch(() => {});
    const sc = await screen(page).catch((e) => ({error: e.message}));
    const tab = flat(await profile.form('password').innerText({timeout: 3000}).catch(() => null), 500);
    const notice = flat(await profile.passwordErrorNotice().innerText({timeout: 1000}).catch(() => null), 300);
    const toast = flat(await profile.toast.innerText({timeout: 1000}).catch(() => null), 200);
    const saveDisabled = await profile.saveButton().isDisabled().catch(() => null);
    return {
        typed, saveDisabled, status: res ? res.status() : null, response: body, tab, notice, toast, notices: sc.notices,
        log: log.since(mark).map((l) => flat(l, 300)).slice(0, 6), screen: sc,
    };
}

forEachApp(async (app) => {
    const nb = process.env.PROBE_MODE === 'nb';
    const {page, close} = await launch(app);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], {origin: new URL(app.baseURL).origin});
    const out = {};
    const keep = (k, v) => {
        out[k] = v;
        record(`${app.name}-${nb ? 'nb' : 'steps'}-${k}`, v);
        const {screen: _s, ...short} = v;
        note(`${app.name} ${nb ? 'nb' : 'steps'} ${k}: ${JSON.stringify(short).slice(0, 600)}`);
    };
    try {
        if (!nb) {
            // Registering (steps 1–4), then, when an account was made, its sign-in.
            const reg = await register(app, page, {username: 'u1208jnul', password: NUL_TEXT});
            keep('register', reg);
            if (reg.accountMade) {
                keep('register-signin-pasted', await signInWith(app, page, 'u1208jnul', NUL_TEXT));
                keep('register-signin-without-nul', await signInWith(app, page, 'u1208jnul', 'abcdefgh'));
            }
            // Changing a password (steps 5–7), then which password signs in.
            await signOut(page).catch(() => {});
            keep('change', await changePassword(app, page, {from: 'dbarnesdbarnes', to: NUL_TEXT}));
            keep('change-signin-pasted', await signInWith(app, page, 'dbarnes', NUL_TEXT));
            keep('change-signin-without-nul', await signInWith(app, page, 'dbarnes', 'abcdefgh'));
            keep('change-signin-old', await signInWith(app, page, 'dbarnes', 'dbarnesdbarnes'));
        } else {
            // Neighbours: an ordinary password and a too-short one, which no fix may change.
            const ok = await register(app, page, {username: 'u1208jok', password: 'u1208jOrdinary9'});
            keep('register-ordinary', ok);
            keep('register-ordinary-signin', await signInWith(app, page, 'u1208jok', 'u1208jOrdinary9'));
            await signOut(page).catch(() => {});
            keep('register-short', await register(app, page, {username: 'u1208jshort', password: 'abc'}));
            await signOut(page).catch(() => {});
            keep('change-ordinary', await changePassword(app, page, {from: 'dbarnesdbarnes', to: 'dbarnesNew12'}));
            keep('change-ordinary-signin', await signInWith(app, page, 'dbarnes', 'dbarnesNew12'));
            keep('dataset-signin', await signInWith(app, page, 'sberardo', 'sberardosberardo'));
        }
    } finally {
        record(`${app.name}-${nb ? 'nb' : 'steps'}`, Object.fromEntries(Object.entries(out).map(([k, v]) => {
            const {screen: _s, ...short} = v;
            return [k, short];
        })));
        await close();
    }
});
