// Helpers of walk.js here (issue report
// docs/issues/pkp-lib-13906-invitation-email-role-dates-ignore-date-format.md). Requiring this file
// runs nothing. Every helper drives the screens as a person does: Settings > Website > "Setup" >
// "Date & Time", the manager's Settings > Users & Roles "Invite to a role" wizard, the invitation
// email, its accept link, the Users list. invite(), invitationEmail() and accept() are copied from
// shared/playwright/checks/issues/invitation-promises-masthead-for-unlisted-roles/lib.js (with the
// roles table's rows and the email's "Starting from" lines added), so this folder stands alone.
const {idle, screen} = require('../../../probe');

const T = 30_000;
const flat = (s, n = 3000) => (s || '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Per app, on PKP's default test dataset (docs/process/dataset.md). */
const CASES = {
    ojs: {invitee: {name: 'Carlo Corino', email: 'ccorino@mailinator.com'}, role: 'Section editor'},
    omp: {invitee: {name: 'Arthur Clark', email: 'aclark@mailinator.com'}, role: 'Series editor'},
    ops: {invitee: {name: 'Carlo Corino', email: 'ccorino@mailinator.com'}, role: 'Moderator'},
};
const INVITER = 'rvaca';
const FORMAT = 'd.m.Y';
/** The app's short name on the accept page's "Accept And Continue to …" button. */
const ACR = {ojs: 'OJS', omp: 'OMP', ops: 'OPS'};

/** Today as the date box takes it, YYYY-MM-DD. */
function today() {
    return new Intl.DateTimeFormat('en-CA', {year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
}

/** A YYYY-MM-DD date written in d.m.Y. */
function dmy(iso) {
    const [y, m, d] = iso.split('-');
    return `${d}.${m}.${y}`;
}

/**
 * Settings > Website > "Setup" > "Date & Time": choose `format` under "Date (Short)" (English) and
 * "Save". Returns the choices before, the chosen one after the save, and whether "Saved" showed.
 * Requires the suite page object inside the call (PKP_APP_ROOT is set by forEachApp).
 */
async function setShortDateFormat(page, app, format = FORMAT) {
    const {WebsiteSettings} = require('../../../pages/AppearancePages.js');
    const site = new WebsiteSettings(page, app.contextPath);
    await site.goto();
    const form = await site.open('dateTime');
    const out = {legend: await form.legend('dateFormatShort').catch(() => null)};
    out.choices = await form.choices('dateFormatShort').catch(() => null);
    out.before = await form.chosen('dateFormatShort').catch(() => null);
    // the choice's label is today in that format; picked by value and language (3.5 draws the
    // French choices in the same group)
    const radio = form.form.locator(`input[type="radio"][name="dateFormatShort-en"][value="${format}"]`);
    out.choiceLabel = await radio.evaluate((r) => (r.closest('label') || r.parentElement).textContent.replace(/\s+/g, ' ').trim()).catch(() => null);
    await radio.check({force: true});
    await form.saveButton.click();
    out.saved = await form.savedStatus.waitFor({timeout: T}).then(() => true).catch(() => false);
    out.after = await form.chosen('dateFormatShort').catch(() => null);
    return out;
}

/**
 * Settings > Users & Roles > "Invite to a role": search `email`, read the roles table; in the new
 * role row pick `role`, today and `masthead`; "Save And Continue"; read the compose step; "Invite user to the
 * role". Returns what each step showed. Never throws on what the screens show after the send.
 */
async function invite(page, app, {email, role, masthead = 'Appear on the masthead'}) {
    const out = {email, role, masthead, dateStart: today()};
    await page.goto(app.url(`/index.php/${app.contextPath}/en/management/settings/access`));
    await page.getByRole('heading', {name: 'Users & Roles'}).first().waitFor({timeout: T});
    await idle(page);
    await page.getByRole('button', {name: 'Invite to a role'}).click();
    await page.getByLabel(/Search for a user by email address/).fill(email);
    await page.getByRole('button', {name: 'Search User', exact: true}).click();
    const newRow = page.getByRole('row').filter({has: page.getByLabel(/^Select a new role/)}).last();
    await newRow.waitFor({timeout: T});
    await idle(page);
    out.details = await screen(page);
    const table = page.getByRole('table').first();
    out.rolesTableRows = (await table.locator('tbody tr').allInnerTexts().catch(() => [])).map((r) => flat(r, 200));
    out.rolesTableHead = flat(await table.locator('thead').innerText().catch(() => ''), 300);
    await newRow.getByLabel(/^Select a new role/).selectOption({label: role});
    await newRow.getByRole('textbox').fill(out.dateStart);
    await newRow.getByRole('combobox').last().selectOption({label: masthead});
    await page.getByRole('button', {name: 'Save And Continue'}).click();
    await page.locator('input[name="subject"]').waitFor({timeout: T});
    await page.locator('.composer__loadingTemplateMask').waitFor({state: 'detached', timeout: T}).catch(() => {});
    await idle(page);
    out.compose = await screen(page);
    await page.getByRole('button', {name: 'Invite user to the role'}).click();
    const sent = page.getByRole('dialog').filter({hasText: 'Invitation Sent'});
    await sent.waitFor({timeout: T}).catch(() => {});
    out.sentText = (await sent.count()) ? flat(await sent.innerText(), 400) : null;
    if (out.sentText) {
        await sent.getByRole('button', {name: 'View All Users'}).click();
        await idle(page);
    }
    return out;
}

/**
 * The invitation email to `to` since `since` whose links point at this install (every fleet of the
 * slot mails the one mail catcher): subject, its text, the role sections (heading and "Starting
 * from …" / "Ending at …" lines), the accept link.
 */
async function invitationEmail(app, to, since) {
    const host = new URL(app.baseURL).host;
    const deadline = Date.now() + T;
    for (;;) {
        const found = await app.mail._search({to, since});
        for (const m of found.messages || []) {
            const full = await app.mail.fullMessage(m.ID);
            const html = full.HTML || '';
            if (!html.includes(host) || !/\/invitation\/accept\?/.test(html)) continue;
            const hit = html.match(/href=['"]([^'"]*\/invitation\/accept\?[^'"]+)['"]/i);
            const text = flat(full.Text || html.replace(/<[^>]+>/g, ' '), 4000);
            const sections = [...html.matchAll(/<h2>([^<]*)<\/h2>\s*<p>([^<]*)<\/p>/g)].map((s) => ({role: flat(s[1]), line: flat(s[2])}));
            return {
                subject: full.Subject,
                text,
                sections,
                dateLines: text.match(/(?:Starting from|Ending at) [^ ]+/g) || [],
                accept: hit ? hit[1].replace(/&amp;/g, '&') : null,
            };
        }
        if (Date.now() > deadline) return {subject: null, text: null, sections: [], dateLines: [], accept: null};
        await new Promise((r) => setTimeout(r, 1000));
    }
}

/** Signed out: the emailed accept link, then "Accept And Continue to <app>"; the closing dialog. */
async function accept(page, app, link) {
    await page.goto(link);
    const btn = page.getByRole('button', {name: new RegExp(`^Accept And Continue to ${ACR[app.name]}`)});
    await btn.waitFor({timeout: T});
    await idle(page);
    const before = await screen(page);
    await btn.click();
    const dialog = page.getByRole('dialog');
    await dialog.first().waitFor({timeout: T});
    await idle(page);
    const after = await screen(page);
    return {before, after, dialogText: flat(after.text.dialog)};
}

/** Settings > Users & Roles > Users: the invitee's row, searched by name: roles and start dates as shown. */
async function userRow(page, app, name) {
    const {UsersListPage} = require('../../../pages/UsersManagementPages.js');
    const list = new UsersListPage(page, app.contextPath);
    await list.goto();
    await list.search(name);
    await idle(page);
    const row = list.row(name).first();
    if (!(await row.count())) return {found: false};
    return {
        found: true,
        roles: await list.cellLines(list.rolesCell(row)),
        startDates: await list.cellLines(list.startDateCell(row)),
    };
}

module.exports = {CASES, INVITER, FORMAT, ACR, flat, today, dmy, setShortDateFormat, invite, invitationEmail, accept, userRow};
