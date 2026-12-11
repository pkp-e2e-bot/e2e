// Helpers of walk.js here (issue report docs/issues/pkp-lib-12765-disabled-elsewhere-invitee-accept-server-error.md).
// Requiring this file runs nothing. Every helper drives the screens a person uses; page objects are
// required inside each function, after forEachApp has set the app's environment.
// createContext is copied from ../section-editors-not-assigned-second-journal/lib.js, disableUser from
// ../disabled-reviewer-thank-server-error/lib.js, and invite, acceptLink, stepHeading and openAccept
// from ../newcomer-not-signed-in-after-accepting/lib.js (invite taking the context's path), so this
// folder stands alone.
const {idle} = require('../../../probe');

const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 600) => (s == null ? null : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const rel = (u) => (u ? String(u).replace(/^https?:\/\/[^/]+/, '') : u);

/** Per-app screen words of Administration's context list. */
const WORDS = {
    ojs: {noun: 'Journal', hosted: 'Hosted Journals', table: 'Journals', create: 'Create Journal'},
    omp: {noun: 'Press', hosted: 'Hosted Presses', table: 'Presses', create: 'Create Press'},
    ops: {noun: 'Server', hosted: 'Hosted Servers', table: 'Servers', create: 'Create Server'},
};

/** The second context the preconditions create. */
function second(app) {
    return {name: `pllr1211h ${WORDS[app.name].noun}`, initials: 'PLLR', path: 'pllr1211h', email: 'pllr1211h@mailinator.com'};
}

/** The role the invitation offers (a role every new context has). */
const ROLE = {ojs: 'Copyeditor', omp: 'Copyeditor', ops: 'Moderator'};

/** Per app: the dataset author the steps disable and invite; the active one the neighbour invites. */
const PEOPLE = {
    ojs: {disabled: {username: 'amwandenga', name: 'Alan Mwandenga', given: 'Alan', family: 'Mwandenga'}, active: 'ccorino'},
    omp: {disabled: {username: 'aclark', name: 'Arthur Clark', given: 'Arthur', family: 'Clark'}, active: 'afinkel'},
    ops: {disabled: {username: 'ccorino', name: 'Carlo Corino', given: 'Carlo', family: 'Corino'}, active: 'ckwantes'},
};

/** The account the invitee tries to create (names tagged pllr1211h). */
const NEW_ACCOUNT = {username: 'invpllr1211h', password: 'invpllr1211hinvpllr1211h'};
/** The neighbour's newcomer. */
const NEWCOMER = {email: 'nova.pllr1211h@mailinator.com', given: 'Nova', family: 'Quill', username: 'novapllr1211h', password: 'novapllr1211hnovapllr1211h'};

const mailOf = (username) => `${username}@mailinator.com`;

function today() {
    return new Intl.DateTimeFormat('en-CA', {year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
}

/** Administration › Hosted Journals (Presses, Servers) › "Create …", filled, enabled, saved. Returns the save's status. */
async function createContext(page, app, {name, initials, path: urlPath, email}) {
    const {HostedJournalsPage} = require('../../../pages/HostedJournalsPages.js');
    const hosted = new HostedJournalsPage(page, WORDS[app.name]);
    await page.goto(app.url('/index.php/index/en/admin/contexts'));
    await hosted.expectOpen();
    const win = await hosted.openCreate();
    await win.type(win.title('en'), name);
    await win.type(win.initials('en'), initials);
    await win.type(win.contactName, name);
    await win.type(win.contactEmail, email);
    await win.country.selectOption({label: 'Canada'});
    await win.type(win.path, urlPath);
    if (await win.languageBox('en').count()) {
        await win.setBox(win.languageBox('en'), true);
        await win.setBox(win.primaryChoice('en'), true);
    }
    await win.setBox(win.enableBox, true);
    const r = await win.pressSave();
    await page.waitForURL(/\/admin\/wizard\/\d+/, {timeout: T}).catch(() => {});
    return r.status();
}

/**
 * Settings › Users & Roles › "Users": the row of `name`, its "…" menu, `label`, then "OK" in the
 * window. Returns what the window and the row showed.
 */
async function disableUser(page, contextPath, name, label = 'Disable User') {
    const {UsersListPage, DisableUserWindow, afterWindowClose} = require('../../../pages/UsersManagementPages.js');
    const list = new UsersListPage(page, contextPath);
    await list.goto();
    await list.search(name);
    const row = list.row(name).first();
    await row.waitFor({timeout: T});
    await list.chooseAction(row, label);
    const title = `Disable ${name}`;
    const win = new DisableUserWindow(page, title);
    await win.expectForm();
    const windowText = flat(await win.dialog.innerText());
    await win.ok();
    await afterWindowClose(page);
    await idle(page).catch(() => {});
    const disabledIcon = await list.disabledIcon(list.row(name).first()).count();
    return {title, windowText, disabledIcon};
}

/**
 * The context's Settings › Users & Roles › "Invite to a role": search `email`; type the names when
 * given; one role row (role, today, "Appear on the masthead"); "Save And Continue"; "Invite user to
 * the role". Returns the search answer and the sent dialog's text.
 */
async function invite(page, app, contextPath, {email, given, family, role}) {
    await page.goto(app.url(`/index.php/${contextPath}/en/management/settings/access`));
    await page.getByRole('heading', {name: 'Users & Roles'}).first().waitFor({timeout: T});
    await idle(page);
    await page.getByRole('button', {name: 'Invite to a role'}).click();
    await page.getByLabel(/Search for a user by email address/).fill(email);
    await page.getByRole('button', {name: 'Search User', exact: true}).click();
    const newRow = page.getByRole('row').filter({has: page.getByLabel(/^Select a new role/)}).last();
    await newRow.waitFor({timeout: T});
    await idle(page);
    const searchAnswer = (await page.locator('main').innerText())
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => /not found|does not have a role|already exists|found/i.test(l))
        .slice(0, 4);
    if (given) {
        await page.getByLabel(/^Given Name/).first().fill(given);
        await page.getByLabel(/^Family Name/).first().fill(family);
    }
    await newRow.getByLabel(/^Select a new role/).selectOption({label: role});
    await newRow.getByRole('textbox').fill(today());
    await newRow.getByRole('combobox').last().selectOption({label: 'Appear on the masthead'});
    await page.getByRole('button', {name: 'Save And Continue'}).click();
    await page.locator('input[name="subject"]').waitFor({timeout: T});
    await page.locator('.composer__loadingTemplateMask').waitFor({state: 'detached', timeout: T}).catch(() => {});
    await page.getByRole('button', {name: 'Invite user to the role'}).click();
    const sent = page.getByRole('dialog').filter({hasText: 'Invitation Sent'});
    await sent.waitFor({timeout: T});
    const sentText = flat(await sent.innerText());
    await sent.getByRole('button', {name: 'View All Users'}).click();
    await idle(page);
    return {email, searchAnswer, sentText};
}

/** The accept link of the newest invitation email to `email` since `since` pointing at this install. */
async function acceptLink(app, email, since) {
    const origin = new URL(app.baseURL).origin;
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
        const result = await app.mail._search({to: email, since});
        for (const m of result.messages || []) {
            const full = await app.mail.fullMessage(m.ID);
            const found = (full.HTML || '').match(/href=['"]([^'"]*\/invitation\/accept\?[^'"]+)['"]/i);
            const link = found ? found[1].replace(/&amp;/g, '&') : null;
            if (link && link.startsWith(origin)) return {subject: full.Subject, accept: link};
        }
        await sleep(1000);
    }
    return {subject: null, accept: null};
}

/** The step heading the accept wizard shows now ("STEP 1 - …"), or null. */
async function stepHeading(page) {
    const h = page.getByRole('heading', {name: /^STEP \d/});
    return (await h.count()) ? (await h.first().innerText()).trim() : null;
}

/**
 * Open the accept link; wait for the wizard's first step or any other page (an "Invitation
 * Unavailable" page with a fix in); skip the ORCID step when shown. Never throws on the outcome.
 */
async function openAccept(page, link) {
    const out = {steps: []};
    const resp = await page.goto(link);
    out.status = resp ? resp.status() : null;
    await Promise.race([
        page.getByRole('heading', {name: /^STEP \d/}).first().waitFor({timeout: T}),
        page.getByRole('heading', {name: 'Invitation Unavailable'}).first().waitFor({timeout: T}),
    ]).catch(() => {});
    await idle(page).catch(() => {});
    out.url = rel(page.url());
    out.h1 = flat(await page.locator('h1').first().innerText().catch(() => null), 120);
    out.wizard = !!(await stepHeading(page));
    if (!out.wizard) {
        out.text = flat(await page.locator('main, body').first().innerText().catch(() => null), 600);
        return out;
    }
    out.steps.push(await stepHeading(page));
    const skip = page.getByRole('button', {name: 'Skip ORCID verification'});
    if (await skip.count()) {
        await skip.click();
        await idle(page);
        out.steps.push(await stepHeading(page));
    }
    return out;
}

/** "Create … account" (username, password, consent) and "Enter details" (Canada), to the review step. */
async function newAccountSteps(page, {username, password}) {
    const met = [];
    await page.getByLabel(/^Username/).fill(username);
    await page.getByLabel(/^Password/).fill(password);
    await page.getByRole('checkbox').first().check();
    await page.getByRole('button', {name: 'Save and continue', exact: true}).click();
    await page.getByRole('heading', {name: /Enter details/}).waitFor({timeout: T});
    await idle(page);
    met.push(await stepHeading(page));
    await page.getByLabel(/^Country/).first().selectOption({label: 'Canada'});
    await page.getByRole('button', {name: 'Save and continue', exact: true}).click();
    await page.getByRole('button', {name: /^Accept And Continue to/}).waitFor({timeout: T});
    await idle(page);
    met.push(await stepHeading(page));
    return met;
}

/**
 * Press "Accept And Continue to …"; return the button's label, the finalize answer (status, body),
 * and what the page shows after: the new-role dialog, an error dialog or notice, the step.
 */
async function pressAccept(page) {
    const accept = page.getByRole('button', {name: /^Accept And Continue to/});
    const out = {label: flat(await accept.innerText().catch(() => null), 120)};
    if (!out.label) return {...out, pressed: false};
    const answer = page.waitForResponse((r) => /\/invitations\/\d+\/key\/[^/]+\/finalize/.test(r.url()), {timeout: T}).catch(() => null);
    await accept.click();
    const r = await answer;
    out.pressed = true;
    if (r) {
        out.finalize = {status: r.status(), body: flat(await r.text().catch(() => null), 1200)};
    }
    await idle(page).catch(() => {});
    await sleep(1500);
    out.dialogs = (await page.getByRole('dialog').allInnerTexts().catch(() => [])).map((t) => flat(t, 600));
    out.alerts = await page.locator('main [role="alert"], main [role="status"], .pkpNotification, .pkpFormError, .text-negative')
        .evaluateAll((l) => l.map((n) => n.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean)).catch(() => []);
    out.step = await stepHeading(page);
    out.url = rel(page.url());
    return out;
}

module.exports = {T, WORDS, ROLE, PEOPLE, NEW_ACCOUNT, NEWCOMER, second, mailOf, today, flat, rel, sleep,
    createContext, disableUser, invite, acceptLink, stepHeading, openAccept, newAccountSteps, pressAccept};
