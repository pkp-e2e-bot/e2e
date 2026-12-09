// pkp/pkp-lib#12323 walk (docs/issues/2026-09-04-omp-ops-discussion-save-missing-notification-class.md):
// on a press or a preprint server as shipped, "Save" on a new discussion, a reply and an edit that
// adds a participant on Copyediting or Production shows `Class "APP\notification\Notification" not
// found`; the item is stored, nobody gets a Tasks row or an email. A journal (OJS) is the control.
//
// Runs on a dataset fleet (PKP's default test dataset, docs/process/dataset.md), main or 3.5:
//   PROBE_FEATURE=<dataset feature> PROBE_AGENT=<id> node bin/probe.js all \
//     shared/playwright/checks/sync/pkp-lib-12323/walk.js [neighbour]
// Reset the fleet first. The campaign's checkouts carry an overlay that adds the class to OMP and OPS
// (docs/tracking/app-changes.md row 12): the as-shipped walk takes it out for its length with
// `node bin/try-fix.js apply shared/playwright/checks/sync/pkp-lib-12323/shipped-<app>.diff <app>`
// (and `revert`), under `bin/app-lock.sh exclusive`. No assertions: each step is recorded with
// screen(); the `facts` record holds the answers, the server log lines, the Tasks rows and the mails.
//
// Steps (per app: lib.js WORDS):
//  1-3. dbarnes adds "Reference check u37hr" at the stage with `first` ticked ("Add discussion" on 3.5).
//  4.   dbarnes adds a message to it.
//  5.   (main) "Edit" ticks `second`.
//  6.   `first`'s and `second`'s "Tasks" windows and mailboxes.
// `neighbour` (alone, on a fresh fleet; main only): `first` unticks "Enable these types of
//  notifications." under "Discussion added."; dbarnes adds "Scope check u37hr" with `first` and
//  `second` ticked. `first` must get nothing; `second` the Tasks row and the email.
const {forEachApp, launch, signIn, signOut, screen, shot, record, idle, serverLog} = require('../../../probe');
const L = require('./lib.js');

const NEIGHBOUR = process.argv.slice(2).includes('neighbour');
const NAME = NEIGHBOUR ? 'Scope check u37hr' : 'Reference check u37hr';
const OPENING = 'Please check the references.';
const REPLY = 'One more: check the DOIs too.';

forEachApp(async (app) => {
    const w = L.WORDS[app.name];
    const is35 = app.line === 'stable-3_5_0';
    const t0 = Date.now() - 2000;
    const facts = {app: app.name, line: app.line || 'main', mode: NEIGHBOUR ? 'neighbour' : 'walk', submission: w.id, stage: w.stage, first: w.first, second: w.second, steps: {}};
    const log = serverLog(app);
    const {page, close} = await launch(app);
    const T = require('../../../pages/TasksDiscussionsPages.js');
    const panel = is35 ? null : new T.TasksDiscussionsPanel(page, app.contextPath, {title: `${w.stage} Tasks & Discussions`});
    const open = async () => (is35 ? L.openWorkflow35(page, app, w) : panel.gotoEditorial(w.id, w.menuKey));
    // One step: run it, keep what it returns or the error, and the server's error lines since it began.
    const step = async (key, fn) => {
        const from = log.mark();
        try {
            facts.steps[key] = (await fn()) || {};
        } catch (e) {
            facts.steps[key] = {error: L.flat(e && e.message, 600)};
            record(`${key}-error`, await screen(page).catch(() => null));
        }
        facts.steps[key].log = log.since(from).map((l) => L.flat(l, 400)).slice(0, 12);
    };
    // After a "Save": the answer, the dialog the page shows, then the list as a reload shows it.
    const afterSave = async (key, answer) => {
        await L.sleep(1500);
        await idle(page);
        const seen = await screen(page);
        record(key, seen);
        await shot(page, key).catch(() => {});
        const out = {status: answer ? answer.status() : null, body: answer ? L.flat(await answer.text().catch(() => null), 400) : null, dialog: L.flat(seen.text && seen.text.dialog, 400)};
        await panel.reland();
        out.listed = (await panel.root().innerText().catch(() => '')).includes(NAME);
        record(`${key}-reloaded`, await screen(page));
        return out;
    };
    const readUser = async (username, label) => {
        await signIn(page, username);
        await page.goto(app.url(`/index.php/${app.contextPath}/en/submissions`));
        await idle(page);
        const tasks = await L.readTasks(page, NAME, `${label}-tasks`);
        await signOut(page);
        return {tasks, mail: await L.mailbox(app, username, NAME, t0)};
    };
    try {
        if (NEIGHBOUR) {
            // N1. `first` switches "Discussion added." off.
            await step('n1-added-off', async () => {
                await signIn(page, w.first);
                const row = await L.setRow(page, app, L.ADDED, {allow: false}, 'n1-added-off');
                await signOut(page);
                return row;
            });
        }

        // 1-3. dbarnes adds the discussion.
        await signIn(page, w.writer);
        await step('add', async () => {
            await open();
            if (is35) return L.addQuery35(page, {participantName: w.firstName, subject: NAME, message: OPENING});
            const add = await panel.openAdd();
            await add.nameField().fill(NAME);
            await add.tick(w.first);
            if (NEIGHBOUR) await add.tick(w.second);
            await add.typeMessage(OPENING);
            record('01-add-filled', await screen(page));
            const answered = page.waitForResponse((r) => /\/tasks$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST', {timeout: 30000});
            await add.saveButton().click({timeout: 30000});
            return afterSave('02-after-add', await answered.catch(() => null));
        });

        if (!NEIGHBOUR) {
            // 4. dbarnes adds a message.
            await step('reply', async () => {
                if (is35) return L.reply35(page, {subject: NAME, message: REPLY});
                const win = await panel.openItem(NAME);
                await win.addNewMessage();
                await win.typeReply(REPLY);
                record('03-reply-typed', await screen(page));
                const answered = page.waitForResponse((r) => /\/tasks\/\d+\/notes?$/.test(new URL(r.url()).pathname) && r.request().method() !== 'GET', {timeout: 30000});
                await win.pressSave();
                const answer = await answered.catch(() => null);
                const out = await afterSave('04-after-reply', answer);
                const again = await panel.openItem(NAME);
                out.messages = await again.messages().allInnerTexts().then((a) => a.map((t) => L.flat(t, 160))).catch(() => null);
                record('04-discussion-reopened', await screen(page));
                await again.close().catch(() => {});
                return out;
            });

            // 5. "Edit" ticks `second` (main; the 3.5 grid is not walked here).
            if (!is35) {
                await step('edit', async () => {
                    await panel.reland();
                    const win = await panel.openEdit(NAME);
                    await win.tick(w.second);
                    record('05-edit-ticked', await screen(page));
                    const answered = page.waitForResponse((r) => /\/tasks\/\d+$/.test(new URL(r.url()).pathname) && r.request().method() !== 'GET', {timeout: 30000});
                    await win.saveButton().click({timeout: 30000});
                    const out = await afterSave('06-after-edit', await answered.catch(() => null));
                    const again = await panel.openEdit(NAME);
                    out.participantsAfter = (await again.participants()).filter((p) => p.checked).map((p) => p.label.slice(0, 80));
                    await again.cancelUntouched().catch(() => {});
                    return out;
                });
            }
        }
        // Let the mail go out where it goes out (OJS; the fixed code).
        facts.firstMailWait = (await L.waitForMail(page, app, NEIGHBOUR ? w.second : w.first, NAME, 1, t0, {tries: 4})).length;
        await signOut(page);

        // 6. What each participant got.
        await step('first-got', () => readUser(w.first, '07-first'));
        await step('second-got', () => readUser(w.second, '08-second'));
    } catch (e) {
        facts.error = L.flat(e && e.message, 800);
        record('error-screen', await screen(page).catch(() => null));
        await shot(page, 'error-screen').catch(() => {});
    } finally {
        record('facts', facts);
        console.log(`[${app.name}] ${JSON.stringify(facts)}`);
        await close();
    }
});
