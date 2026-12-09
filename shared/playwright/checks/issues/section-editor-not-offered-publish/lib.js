// Helpers of walk.js (issue report docs/issues/pkp-lib-13808-section-editor-not-offered-publish.md).
// Requiring this file runs nothing. Every helper presses what a person presses, or types an address.
// openWorkflow, openStage, openEntry and setAssignmentBox are copied from
// ../change-language-offered-then-refused/lib.js; publish and unpublish from
// ../category-page-past-last-not-404/lib.js; invite, acceptLink, openAccept and acceptAndLeave from
// ../section-editor-dashboard-opens-profile/lib.js.
const {idle} = require('../../../probe');

const T = 30_000;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 400) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));

/** The workflow dialog (the workflow page is itself a dialog over the dashboard). */
const wf = (page) => page.locator('[role="dialog"]:visible').first();
const controls = (page) => page.locator('[data-cy="workflow-controls-right"]');

/** Open a submission's workflow by its address (`view`: "editorial", or "mySubmissions" for its author). */
async function openWorkflow(page, app, sid, view = 'editorial') {
    await page.goto('about:blank');
    const r = await page.goto(app.url(`/index.php/${app.contextPath}/en/dashboard/${view}?workflowSubmissionId=${sid}`)).catch(() => null);
    await idle(page).catch(() => {});
    await wf(page).waitFor({timeout: T}).catch(() => {});
    await page.waitForFunction(() => !document.body.innerText.includes('Loading'), null, {timeout: 15_000}).catch(() => {});
    await idle(page).catch(() => {});
    await pause(800);
    return r ? r.status() : null;
}

/** A stage of the side menu ("Production"), opened. */
async function openStage(page, name) {
    const link = wf(page).getByRole('link', {name, exact: true}).last();
    if (!(await link.count())) return false;
    await link.click();
    await page.getByRole('heading', {name: `Workflow: ${name}`}).first().waitFor({timeout: T}).catch(() => {});
    await idle(page).catch(() => {});
    await pause(500);
    return true;
}

/** A Publication page of the side menu ("Title & Abstract"), opened; heading "Publication: …" ("Preprint: …"). */
async function openEntry(page, name) {
    const d = wf(page);
    const entry = d.getByRole('link', {name, exact: true}).first();
    if (!(await entry.isVisible().catch(() => false))) {
        const group = d.getByRole('link', {name: /^(Publication|Preprint)$/}).first();
        if (await group.count()) { await group.click().catch(() => {}); await idle(page).catch(() => {}); }
    }
    if (!(await entry.isVisible().catch(() => false))) return false;
    await entry.click();
    await d.getByRole('heading', {name: new RegExp(`^(Publication|Preprint): ${name}$`)}).first().waitFor({timeout: T}).catch(() => {});
    await idle(page).catch(() => {});
    await pause(1200);
    return true;
}

/**
 * What the open publication page offers: its heading, the status line at the top left, the buttons
 * at the top right (and whether that region exists at all), the side menu, and whether
 * "Create New Version" is anywhere in the workflow (the menu's last item on main, a top-right
 * button of a published version on 3.5).
 */
async function readControls(page) {
    const d = wf(page);
    const right = controls(page);
    const present = (await right.count()) > 0;
    return {
        heading: flat(await d.getByRole('heading', {name: /^(Publication|Preprint|Workflow): /}).first().innerText().catch(() => null), 120),
        left: flat(await page.locator('[data-cy="workflow-controls-left"]').innerText().catch(() => null), 200),
        rightRegion: present,
        rightButtons: present ? (await right.getByRole('button').allInnerTexts().catch(() => [])).map((t) => flat(t, 60)) : [],
        createNewVersion: await d.getByText('Create New Version', {exact: true}).count().catch(() => 0),
        menu: flat(await d.locator('nav').first().innerText().catch(() => null), 700),
    };
}

/** The stage view's own buttons (the action column), as text. */
async function stageButtons(page) {
    return (await page.locator('[data-cy="workflow-action-items"] button').allInnerTexts().catch(() => [])).map((t) => flat(t, 60)).filter(Boolean);
}

/**
 * On the open "Production" stage, press its "Schedule For Publication" ("Post the preprint")
 * button. Returns the button's label, the heading the press leads to and whether a window opened.
 */
async function pressStageShortcut(page) {
    const button = page.locator('[data-cy="workflow-action-items"]').getByRole('button', {name: /^(Schedule For Publication|Post the preprint|Publish|Post)$/}).first();
    if (!(await button.count())) return {button: null};
    const out = {button: flat(await button.innerText(), 60)};
    await button.click();
    await idle(page).catch(() => {});
    await pause(1500);
    out.headingAfter = flat(await wf(page).getByRole('heading', {name: /^(Publication|Preprint|Workflow): /}).first().innerText().catch(() => null), 120);
    out.windowsOpen = await page.locator('[role="dialog"]:visible').count();
    return out;
}

/** "Publish" ("Post", "Schedule For Publication"), through "Review Publishing Details" when it opens, confirmed. */
async function publish(page) {
    const out = {};
    const button = controls(page).getByRole('button', {name: /^(Schedule For Publication|Publish|Post)$/}).first();
    await button.waitFor({state: 'visible', timeout: T});
    out.button = flat(await button.innerText(), 60);
    await button.click();
    const pnl = page.locator('[data-cy="active-modal"], [role=dialog]').filter({hasText: 'Review Publishing Details'}).last();
    const confirm = page.getByRole('dialog').filter({hasText: /Are you sure you want to/}).last();
    const opened = await Promise.race([
        pnl.getByRole('button', {name: 'Confirm', exact: true}).waitFor({state: 'visible', timeout: 15_000}).then(() => 'panel'),
        confirm.waitFor({state: 'visible', timeout: 15_000}).then(() => 'confirm'),
    ]).catch(() => null);
    out.opened = opened;
    await idle(page).catch(() => {});
    await pause(2500);
    if (opened === 'panel') {
        // A first publish: the panel asks for the version's stage and significance, and a journal
        // with issues for the issue assignment (its preselection arrives by a fetch of its own).
        const stage = pnl.locator('select[name="versionStage"]');
        if ((await stage.count()) && !(await stage.inputValue().catch(() => 'x'))) {
            const values = await stage.locator('option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean));
            await stage.selectOption(values.includes('VoR') ? 'VoR' : values[0]).catch((e) => { out.stageErr = flat(e.message, 120); });
            out.stageChosen = await stage.inputValue().catch(() => null);
        }
        const minor = pnl.locator('select[name="versionIsMinor"]');
        if ((await minor.count()) && (await minor.isEnabled().catch(() => false)) && !(await minor.inputValue().catch(() => 'x'))) {
            await minor.selectOption('false').catch((e) => { out.minorErr = flat(e.message, 120); });
        }
        const noIssue = pnl.getByRole('radio', {name: "Don't Assign To An Issue"});
        if (await noIssue.count()) { await noIssue.check().catch((e) => { out.radioErr = flat(e.message, 120); }); out.issueChoice = "Don't Assign To An Issue"; }
        await pause(800);
        out.panel = flat(await pnl.innerText().catch(() => null), 600);
        await pnl.getByRole('button', {name: 'Confirm', exact: true}).click();
        await confirm.waitFor({state: 'visible', timeout: 15_000}).catch(() => { out.noConfirmWindow = true; });
        await idle(page).catch(() => {});
        await pause(800);
        if (out.noConfirmWindow) {
            out.panelAfter = flat(await pnl.innerText().catch(() => null), 600);
            return out;
        }
    }
    if (!opened) return out;
    out.confirmText = flat(await confirm.innerText().catch(() => null), 300);
    const w = page.waitForResponse((r) => /\/publications\/\d+\/publish/.test(r.url()) && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
    await confirm.getByRole('button', {name: /^(Publish|Post|Schedule For Publication)$/}).last().click();
    const r = await w;
    out.status = r ? r.status() : null;
    await controls(page).getByRole('button', {name: /^(Unpublish|Unpost|Unschedule)$/}).first().waitFor({timeout: T}).catch(() => {});
    await idle(page).catch(() => {});
    out.after = flat(await controls(page).innerText().catch(() => null), 200);
    return out;
}

/** "Unpublish" ("Unpost"), confirmed. Returns the request's status. */
async function unpublish(page) {
    await controls(page).getByRole('button', {name: /^(Unpublish|Unpost)$/}).first().click();
    const win = page.getByRole('dialog').filter({hasText: /Are you sure you don't want this to be/}).last();
    await win.waitFor({timeout: T});
    const w = page.waitForResponse((x) => /\/unpublish/.test(x.url()) && x.request().method() !== 'GET', {timeout: T}).catch(() => null);
    await win.getByRole('button', {name: /^(Unpublish|Unpost)$/}).last().click();
    const r = await w;
    await controls(page).getByRole('button', {name: /^(Publish|Post|Schedule For Publication)$/}).first().waitFor({timeout: T}).catch(() => {});
    await idle(page).catch(() => {});
    await pause(800);
    return r ? r.status() : null;
}

/** "Create New Version" (the Publication menu's last item on main), its window confirmed. Returns the request's status. */
async function createVersion(page) {
    const out = {};
    const item = wf(page).getByText('Create New Version', {exact: true}).first();
    await item.click();
    const dialog = page.getByRole('dialog').filter({has: page.locator('select[name="versionIsMinor"]')}).last();
    await dialog.locator('select[name="versionIsMinor"]').waitFor({state: 'visible', timeout: T});
    await idle(page).catch(() => {});
    out.window = flat(await dialog.innerText().catch(() => null), 400);
    const created = page.waitForResponse((r) => /\/publications\/\d+\/version/.test(r.url()) && r.request().method() === 'POST', {timeout: T}).catch(() => null);
    await dialog.getByRole('button', {name: 'Confirm', exact: true}).click();
    const r = await created;
    out.status = r ? r.status() : null;
    await idle(page).catch(() => {});
    await pause(1500);
    return out;
}

/**
 * On a stage's Participants panel: "<name> More Actions" › "Edit", set the box `name`
 * ("recommendOnly": only allowed to recommend; "canChangeMetadata": allowed to change the
 * publication), "OK". Returns the box's label and its state before and after.
 */
async function setAssignmentBox(page, displayName, name, value) {
    await page.getByRole('button', {name: `${displayName} More Actions`}).first().click();
    await page.getByRole('menuitem', {name: 'Edit', exact: true}).click();
    const dialog = page.getByRole('dialog').filter({hasText: 'Edit Assignment'});
    const box = dialog.locator(`input[name="${name}"]`);
    await box.waitFor({state: 'visible', timeout: T});
    const label = flat(await box.evaluate((el) => (el.closest('label') || el.parentElement).innerText).catch(() => null), 240);
    const before = await box.isChecked();
    await box.setChecked(value);
    await dialog.getByRole('button', {name: 'OK', exact: true}).click();
    await box.waitFor({state: 'detached', timeout: T}).catch(() => {});
    await idle(page).catch(() => {});
    await pause(500);
    return {before, after: value, label};
}

/** The Guest editor the steps invite on OJS (names tagged u49hre; the password is the username twice). */
const GUEST = {email: 'u49hre@example.com', givenName: 'Gwen', familyName: 'Guest-u49hre', username: 'u49hre',
    password: 'u49hreu49hre', country: 'Canada', role: 'Guest editor'};
const today = () => new Intl.DateTimeFormat('en-CA', {year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());

/**
 * "Invite to a role": search `email`, the names on "Enter details", one role row (role, today,
 * "Appear on the masthead"), "Save And Continue", "Invite user to the role". Returns the sent dialog's text.
 */
async function invite(page, app, {email, givenName, familyName, role}) {
    await page.goto(app.url(`/index.php/${app.contextPath}/en/management/settings/access`));
    await page.getByRole('heading', {name: 'Users & Roles'}).first().waitFor({timeout: T});
    await idle(page);
    await page.getByRole('button', {name: 'Invite to a role'}).click();
    await page.getByLabel(/Search for a user by email address/).fill(email);
    await page.getByRole('button', {name: 'Search User', exact: true}).click();
    const newRow = page.getByRole('row').filter({has: page.getByLabel(/^Select a new role/)}).last();
    await newRow.waitFor({timeout: T});
    await idle(page);
    await page.getByLabel(/^Given Name/).first().fill(givenName);
    await page.getByLabel(/^Family Name/).first().fill(familyName);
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
    return {email, sentText};
}

/** The accept link of the newest invitation email to `email` since `since` that points at this install. */
async function acceptLink(app, email, since) {
    const origin = new URL(app.baseURL).origin;
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
        const result = await app.mail._search({to: email, since});
        for (const m of result.messages || []) {
            const full = await app.mail.fullMessage(m.ID);
            const found = (full.HTML || '').match(/href=['"]([^'"]*\/invitation\/accept\?[^'"]+)['"]/i);
            const link = found ? found[1].replace(/&amp;/g, '&') : null;
            if (link && link.startsWith(origin)) return {subject: full.Subject, accept: link};
        }
        await pause(500);
    }
    return {subject: null, accept: null};
}

/** Open the accept link; skip the ORCID step when shown. Returns the headings met. */
async function openAccept(page, link) {
    const heading = async () => {
        const h = page.getByRole('heading', {name: /^STEP \d/});
        return (await h.count()) ? (await h.first().innerText()).trim() : null;
    };
    const met = [];
    await page.goto(link);
    await page.getByRole('heading', {name: /^STEP \d/}).first().waitFor({timeout: T});
    await idle(page);
    met.push(await heading());
    const skip = page.getByRole('button', {name: 'Skip ORCID verification'});
    if (await skip.count()) {
        await skip.click();
        await idle(page);
        met.push(await heading());
    }
    return met;
}

/** "Accept And Continue to …", then the closing dialog's "View All Submissions". Never throws on the outcome. */
async function acceptAndLeave(page) {
    const out = {};
    const answers = [];
    const onResponse = (r) => {
        if (/\/invitations\/\d+\/key\/[^/]+\/finalize/.test(r.url())) answers.push(r.status());
    };
    page.on('response', onResponse);
    await page.getByRole('button', {name: /^Accept And Continue to/}).click();
    const dialog = page.getByRole('dialog').filter({hasText: /assigned a new role/});
    await dialog.waitFor({timeout: T}).catch(() => {});
    out.dialog = (await dialog.count()) ? flat(await dialog.innerText()) : null;
    out.finalize = answers.slice();
    if (out.dialog) {
        await Promise.all([
            page.waitForURL((u) => !/\/invitation\/accept/.test(String(u)), {timeout: T}).catch(() => {}),
            dialog.getByRole('button', {name: 'View All Submissions'}).click(),
        ]);
        await page.waitForLoadState('load').catch(() => {});
        await idle(page);
    }
    page.off('response', onResponse);
    return out;
}

/**
 * Steps G1-G2: as the signed-in manager, "Invite to a role" the newcomer as Guest editor; then, in a
 * browser of their own (`launch`), the email's accept link to the end. Returns what each step showed.
 */
async function guestEditorJoins(page, app, launch) {
    const since = new Date();
    const invited = await invite(page, app, GUEST);
    const link = await acceptLink(app, GUEST.email, since);
    if (!link.accept) throw new Error('no invitation email with an accept link');
    const other = await launch(app);
    try {
        const p = other.page;
        const met = await openAccept(p, link.accept);
        await p.getByLabel(/^Username/).fill(GUEST.username);
        await p.getByLabel(/^Password/).fill(GUEST.password);
        await p.getByRole('checkbox').first().check();
        await p.getByRole('button', {name: 'Save and continue'}).click();
        await p.getByRole('heading', {name: /Enter details/}).waitFor({timeout: T});
        await idle(p);
        await p.getByLabel(/^Country/).first().selectOption({label: GUEST.country});
        await p.getByRole('button', {name: 'Save and continue'}).click();
        await p.getByRole('heading', {name: /Review & create account/}).waitFor({timeout: T});
        await idle(p);
        const accepted = await acceptAndLeave(p);
        return {invited: invited.sentText, subject: link.subject, met, accepted};
    } finally {
        await other.close();
    }
}

/**
 * Step G3 on one submission: its Production stage, Participants › "Assign", role "Guest editor", the
 * Guest editor; the two boxes read and left as they arrive; "OK". Returns the boxes and the panel's rows.
 */
async function assignGuest(page, app, sid) {
    const S = require('../../../pages/StageParticipantsPages.js');
    const panel = new S.ParticipantsPanel(page, app.contextPath);
    await panel.goto(sid, {menuKey: 'workflow_5'});
    const win = await panel.openAssign();
    await win.chooseRole(GUEST.role);
    await win.search(GUEST.familyName);
    await win.choosePerson(`${GUEST.givenName} ${GUEST.familyName}`);
    const box = async (loc) => ((await loc.count()) ? {
        checked: await loc.isChecked(),
        label: flat(await loc.evaluate((el) => (el.closest('label') || el.parentElement).innerText).catch(() => null), 200),
    } : null);
    const boxes = {recommendOnly: await box(win.recommendOnlyBox()), canChangeMetadata: await box(win.metadataBox())};
    await win.ok();
    await idle(page);
    return {boxes, rows: await panel.rowLines().catch((e) => flat(String(e), 200))};
}

module.exports = {GUEST, guestEditorJoins, assignGuest, T, pause, flat, wf, controls, openWorkflow, openStage, openEntry, readControls, stageButtons, pressStageShortcut, publish, unpublish, createVersion, setAssignmentBox};
