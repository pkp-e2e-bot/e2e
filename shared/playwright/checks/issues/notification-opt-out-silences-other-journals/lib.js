// Helpers of walk.js (issue report docs/issues/pkp-lib-12769-notification-opt-out-silences-other-journals.md).
// Requiring this file runs nothing. Every helper drives the screens a person uses; page objects
// are required inside each function, after forEachApp has set the app's environment.
// createContext is copied from ../section-editors-not-assigned-second-journal/lib.js, the
// Announcements helpers from ../announcement-image-files-left-behind/lib.js and the Notifications
// row reader from ../notify-message-ignores-email-opt-out/lib.js, so this folder stands alone.
const {idle, screen, shot, record} = require('../../../probe');

const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const rel = (u) => (u ? String(u).replace(/^https?:\/\/[^/]+/, '') : u);

/** Per-app screen words of Administration's context list and the profile's fold. */
const WORDS = {
    ojs: {noun: 'Journal', hosted: 'Hosted Journals', table: 'Journals', create: 'Create Journal'},
    omp: {noun: 'Press', hosted: 'Hosted Presses', table: 'Presses', create: 'Create Press'},
    ops: {noun: 'Server', hosted: 'Hosted Servers', table: 'Servers', create: 'Create Server'},
};

/** The second context the steps create. */
function second(app) {
    return {name: `pllr1211g ${WORDS[app.name].noun}`, initials: 'PLLR', path: 'pllr1211g', email: 'pllr1211g@mailinator.com'};
}

/** The Notifications tab's row for new announcements, as each app words it, and its two boxes. */
const SENTENCES = {ojs: 'A new announcement has been created.', omp: 'New announcement.', ops: 'A new announcement has been created.'};
const sentence = (app) => SENTENCES[app.name];
const ALLOW = 'Enable these types of notifications.';
const NO_EMAIL = 'Do not send me an email for these types of notifications.';

/**
 * Administration › Hosted Journals (Presses, Servers) › "Create …", filled and saved as `admin`:
 * name, acronym, contact, country Canada, path, English, enabled. Returns the save's status.
 */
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

/** The context's Settings › Website › Setup › "Announcements": "Enable announcements" ticked, "Save". */
async function enableAnnouncements(app, page, contextPath) {
    await page.goto(app.url(`/index.php/${contextPath}/en/management/settings/website`));
    await idle(page).catch(() => {});
    const setupTab = page.locator('#setup-button').first();
    await setupTab.waitFor({state: 'visible', timeout: T});
    if ((await setupTab.getAttribute('aria-selected')) !== 'true') await setupTab.click();
    await page.locator('#setup').first().getByRole('tab', {name: 'Announcements', exact: true}).click();
    const panel = page.locator('#setup').first().locator('[role="tabpanel"]:visible').first();
    const box = panel.getByRole('checkbox', {name: 'Enable announcements', exact: true});
    await box.waitFor({state: 'visible', timeout: T});
    const before = await box.isChecked();
    await box.check();
    await panel.getByRole('button', {name: 'Save', exact: true}).click();
    const saved = await panel.locator('[role="status"]').filter({hasText: 'Saved'}).first()
        .waitFor({state: 'visible', timeout: T}).then(() => true, () => false);
    return {tickedBefore: before, saved};
}

/**
 * Signed in as the user: Journal of Public Knowledge › Profile › "Roles", "Register with other …",
 * "Reader" under the named context, "Save". Returns the box's state after a reload.
 */
async function registerAsReader(page, app, contextName) {
    const {ProfilePage} = require('../../../pages/ProfilePage.js');
    const profile = new ProfilePage(page, app.contextPath);
    await profile.goto('roles');
    await idle(page).catch(() => {});
    const link = profile.otherContextsLink();
    const fold = await link.count() ? flat(await profile.otherContextsLinkText().first().innerText().catch(() => null), 80) : null;
    if (fold && !(await profile.isOtherContextsOpen())) await profile.toggleOtherContexts();
    await sleep(500);
    const box = profile.contextRoleBox(contextName, 'Reader');
    if (!(await box.count())) return {fold, failed: `no "Reader" box under "${contextName}"`};
    await box.check();
    await profile.save();
    await profile.goto('roles');
    await idle(page).catch(() => {});
    return {fold, readerAfter: await profile.roleBox('Reader').isChecked().catch(() => null),
        otherReaderAfter: await profile.contextRoleBox(contextName, 'Reader').isChecked().catch(() => null)};
}

/** The Notifications tab's row under a heading sentence: its boxes, their labels and state. */
async function readRow(page, sentence) {
    return page.evaluate((s) => {
        const form = document.querySelector('form#notificationSettingsForm');
        if (!form) return null;
        const section = [...form.querySelectorAll('.section')].find((el) => {
            const label = el.querySelector(':scope > label, :scope > span.label, label');
            return label && label.textContent.replace(/\s+/g, ' ').trim() === s;
        });
        if (!section) return {found: false};
        return {
            found: true,
            boxes: [...section.querySelectorAll('input[type=checkbox]')].map((b) => ({
                id: b.id, checked: b.checked,
                label: (b.closest('label') || b.parentElement).textContent.replace(/\s+/g, ' ').trim(),
            })),
        };
    }, sentence);
}

/** Open a context's Profile › "Notifications" and read the new-announcement row. */
async function openNotifications(page, app, contextPath, name) {
    await page.goto(app.url(`/index.php/${contextPath}/user/profile/notificationSettings`));
    await idle(page).catch(() => {});
    const form = page.locator('form#notificationSettingsForm');
    await form.waitFor({timeout: T});
    const row = await readRow(page, sentence(app));
    if (name) {
        record(name, {...(await screen(page)), row});
        await shot(page, name).catch(() => {});
    }
    return {url: rel(page.url()), row};
}

/**
 * On a context's Notifications tab: the box labelled `boxLabel` in the new-announcement row set to
 * `checked`, "Save", then the tab read again after a reload.
 */
async function setAnnouncementBox(page, app, contextPath, boxLabel, checked, name) {
    const {row: before} = await openNotifications(page, app, contextPath);
    const target = before && before.boxes && before.boxes.find((b) => b.label === boxLabel);
    if (!target) return {before, failed: `no box "${boxLabel}" under "${sentence(app)}"`};
    const form = page.locator('form#notificationSettingsForm');
    const box = form.locator(`input[type=checkbox][id="${target.id}"]`);
    if (checked) await box.check(); else await box.uncheck();
    const saved = page.waitForResponse((r) => /saveNotificationSettings|save-notification-settings/i.test(r.url()) && r.request().method() === 'POST', {timeout: 20_000}).catch(() => null);
    await form.getByRole('button', {name: 'Save', exact: true}).click();
    const r = await saved;
    await sleep(1000);
    await idle(page).catch(() => {});
    const notices = (await screen(page)).notices;
    const {row: after} = await openNotifications(page, app, contextPath, name);
    return {saveStatus: r ? r.status() : null, notices, before: before.boxes, after: after && after.boxes};
}

/**
 * As `admin`: the context's Announcements page, "Add Announcement", the title, "Send an email
 * about this to all registered users." ticked, "Save". Returns the save and the list after.
 */
async function addAnnouncementWithEmail(page, app, contextPath, title, name) {
    await page.goto(app.url(`/index.php/${contextPath}/en/management/settings/announcements`));
    await idle(page).catch(() => {});
    const panel = page.locator('main .listPanel').first();
    await panel.waitFor({state: 'visible', timeout: T});
    await panel.getByRole('button', {name: 'Add Announcement', exact: true}).click();
    const dialog = page.getByRole('dialog', {name: 'Add Announcement'});
    await dialog.getByRole('button', {name: 'Save', exact: true}).waitFor({state: 'visible', timeout: T});
    await dialog.locator('input[name="title-en"]').fill(title);
    const send = dialog.getByRole('checkbox', {name: 'Send an email about this to all registered users.', exact: true});
    const sendFound = await send.count();
    if (sendFound) await send.check();
    record(`${name}-filled`, await screen(page));
    const resp = page.waitForResponse((x) => /\/api\/v1\/announcements$/.test(x.url()) && x.request().method() === 'POST', {timeout: T}).catch(() => null);
    await dialog.getByRole('button', {name: 'Save', exact: true}).click();
    const r = await resp;
    const body = r ? r.request().postDataJSON && (() => { try { return r.request().postDataJSON(); } catch (e) { return null; } })() : null;
    await dialog.waitFor({state: 'hidden', timeout: 10_000}).catch(() => {});
    await idle(page).catch(() => {});
    const rows = await panel.locator('.listPanel__itemTitle').allInnerTexts().then((a) => a.map((s) => flat(s)));
    record(name, {...(await screen(page)), rows});
    await shot(page, name).catch(() => {});
    return {sendBox: !!sendFound, status: r ? r.status() : null, sentSendEmail: body ? body.sendEmail : null, rows};
}

/**
 * Wait for the announcement email to reach `controlTo` (pages opened meanwhile, so the job runner
 * of the dataset's config sends the queued mail), then read every listed mailbox for the subject.
 * Returns per address the messages' subjects and senders.
 */
async function readMailboxes(page, app, {subject, since, controlTo, addresses, ms = 90_000}) {
    const deadline = Date.now() + ms;
    let control = null;
    while (Date.now() < deadline) {
        const r = await app.mail._search({to: controlTo, subject, since}).catch(() => ({messages: []}));
        if ((r.messages || []).length) { control = r.messages[0]; break; }
        await page.goto(app.url(`/index.php/${app.contextPath}/en/dashboard/editorial`)).catch(() => {});
        await sleep(3000);
    }
    await sleep(3000);
    const out = {controlArrived: !!control};
    for (const to of addresses) {
        const r = await app.mail._search({to, subject, since}).catch(() => ({messages: []}));
        out[to] = (r.messages || []).map((m) => ({subject: m.Subject, from: m.From && `${m.From.Name} <${m.From.Address}>`, created: m.Created}));
    }
    return out;
}

module.exports = {WORDS, SENTENCES, sentence, ALLOW, NO_EMAIL, second, createContext, enableAnnouncements, registerAsReader,
    readRow, openNotifications, setAnnouncementBox, addAnnouncementWithEmail, readMailboxes, flat, rel, sleep};
