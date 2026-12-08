// pkp/pkp-lib#12955 (issue report docs/issues/pkp-lib-12955-unsubscribe-link-mangled-code-server-error.md):
// an email's "unsubscribe" link whose code has been changed answers HTTP 500 where the other broken
// unsubscribe links open "404 Not Found". On PKP's default test dataset, with `api_key_secret` set in
// the install's config file, per app:
//   MODE=walk (default)  the report's Steps: dbarnes adds a discussion with the submission's author;
//                        the author's email and its "unsubscribe" link (control); the link with the
//                        pkp issue's code, with its last part cut, with its last part changed; the
//                        link with id=999999999 (control). Each answer and the server log lines.
//   MODE=neighbour       what the fix must leave alone: the same discussion and email; the intact
//                        link opens the "Unsubscribe" page and its "Unsubscribe" button saves; the
//                        link without its code and the link with id=999999999 still open "404 Not
//                        Found". Its "Unsubscribe" switches the author's discussion emails off, so
//                        each run starts from a freshly reset dataset.
//   MODE=edges           inputs the fix leaves out: the intact link with `validate[]=<code>` in
//                        place of `validate=<code>`, and with `id=abc`.
// Set `api_key_secret` under [security] in the install's config file after each reset (the dataset
// leaves it empty, and then every unsubscribe link answers 404).
//
//   PROBE_FEATURE=issues-lt1208l PROBE_AGENT=lt1208l node bin/probe.js all \
//     shared/playwright/checks/issues/unsubscribe-link-mangled-code-server-error/walk.js
//   (MODE=neighbour in front for the neighbour; 3.5: PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35
//   PROBE_FEATURE=issues-lt1208l-3_5.)
// Each step records what it saw rather than throwing, so the same script shows the fixed code's behaviour.
const {forEachApp, launch, signIn, signOut, record, screen, shot, idle, serverLog} = require('../../../probe');
const L = require('./lib.js');

const MODE = process.env.MODE || 'walk';

forEachApp(async (app) => {
    const c = L.CASES[app.name];
    if (!c) return;
    const facts = {app: app.name, line: app.line || 'main', mode: MODE, author: c.author, submission: c.where.id};
    const step = async (name, fn) => {
        try {
            facts[name] = await fn();
        } catch (e) {
            facts[name] = {failed: String(e.stack || e).split('\n').slice(0, 4).join(' | ')};
        }
        console.log(`[${app.name}]`, name, JSON.stringify(facts[name]).slice(0, 1200));
        return facts[name];
    };
    const log = serverLog(app);
    const {page, close} = await launch(app);
    page.on('dialog', (d) => d.accept().catch(() => {}));
    const subject = `u1208l unsubscribe ${MODE}`;
    try {
        // 1-2. dbarnes adds a discussion with the author.
        const since = new Date();
        await signIn(page, 'dbarnes');
        await step('s2-discussion', () => L.addDiscussion(page, app, c.where, {
            name: subject, participant: c.author, participantName: c.authorName,
            message: 'u1208l: a discussion with the author, for the unsubscribe link of its email.', label: `${MODE}-s2`,
        }));
        await signOut(page);

        // 3. The author's email and its "unsubscribe" link, opened signed out as from a mail program.
        await step('s3-mail', async () => {
            const m = await L.unsubscribeMail(app, L.mailOf(c.author), since, subject);
            return {subject: m.mail && m.mail.subject, footer: m.mail && m.mail.footer, link: m.mail && m.mail.unsubscribe, subjects: m.subjects};
        });
        const link = facts['s3-mail'] && facts['s3-mail'].link;
        if (!link) throw new Error('no email with an unsubscribe link reached the author');
        const code = new URL(link).searchParams.get('validate');
        const parts = code.split('.');
        facts.codeParts = parts.length;
        await step('s3-intact', () => L.open(page, link, `${MODE}-s3-intact`, log));

        if (MODE === 'edges') {
            // Inputs this fix does not reach: `validate` given as a list, and an `id` that is not a number.
            const u = new URL(link);
            u.searchParams.delete('validate');
            u.searchParams.append('validate[]', code);
            await step('e-code-list', () => L.open(page, u.toString(), `${MODE}-e-code-list`, log));
            await step('e-id-text', () => L.open(page, L.withId(link, 'abc'), `${MODE}-e-id-text`, log));
            return;
        }

        if (MODE === 'neighbour') {
            // The intact link's "Unsubscribe" button (every box as the page opens).
            await step('n-press', async () => {
                const form = page.locator('form#unsubscribeNotificationForm');
                const answer = page.waitForResponse((r) => /notification\/unsubscribe/.test(r.url()) && r.request().method() === 'POST', {timeout: L.T}).catch(() => null);
                await form.getByRole('button', {name: 'Unsubscribe'}).click();
                const r = await answer;
                await page.waitForLoadState('load').catch(() => {});
                await idle(page).catch(() => {});
                const s = await screen(page);
                record(`${MODE}-n-press`, s);
                await shot(page, `${MODE}-n-press`).catch(() => {});
                return {status: r ? r.status() : null, heading: L.flat(await page.locator('h1').first().innerText().catch(() => null), 160),
                    text: L.flat(await page.locator('body').innerText().catch(() => ''), 500)};
            });
            const u = new URL(link);
            u.searchParams.delete('validate');
            await step('n-no-code', () => L.open(page, u.toString(), `${MODE}-n-no-code`, log));
            await step('n-unknown-id', () => L.open(page, L.withId(link, 999999999), `${MODE}-n-unknown-id`, log));
            return;
        }

        // 4. The code from the pkp issue's log, the email's id kept.
        await step('s4-issue-code', () => L.open(page, L.withCode(link, L.ISSUE_CODE), `${MODE}-s4-issue-code`, log));
        // 5. The email's code with its last part (from the second ".") deleted.
        await step('s5-cut', () => L.open(page, L.withCode(link, parts.slice(0, 2).join('.')), `${MODE}-s5-cut`, log));
        // 6. The email's code with the first character of its last part changed.
        const sig = parts[2];
        const changed = (sig[0] === 'A' ? 'B' : 'A') + sig.slice(1);
        await step('s6-changed', () => L.open(page, L.withCode(link, [parts[0], parts[1], changed].join('.')), `${MODE}-s6-changed`, log));
        // 7. Control: a number no notification has.
        await step('s7-unknown-id', () => L.open(page, L.withId(link, 999999999), `${MODE}-s7-unknown-id`, log));
    } finally {
        record(`facts-${MODE}`, facts);
        await close();
    }
});
