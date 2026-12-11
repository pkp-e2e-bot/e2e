// Kept walk of issue report docs/issues/pkp-lib-12765-disabled-elsewhere-invitee-accept-server-error.md
// (pkp/pkp-lib#12765). On PKP's default test dataset: `admin` creates a second journal (press,
// server) "pllr1211h …"; `rvaca` disables a dataset author in Journal of Public Knowledge; `admin`
// invites that author's address to a role in the second journal; signed out, the author opens the
// email's link, creates an account and presses "Accept And Continue to …". Records each screen, the
// accept request's answer, the server log, and (read-only) how many accounts hold the address and
// the invitation's status afterwards. With a fix in, the link may open another page: the script
// records it instead of throwing.
//
// `neighbour` as argument walks only the paths a fix must leave alone: from the second context,
// `admin` invites an active dataset user with no role there, and a newcomer; the active user,
// signed in, accepts; the newcomer creates an account and accepts.
//
// Reset first:  npm run fleet-prep -- --feature issues-lr1211h --dataset 6 --reset
// Run (main):   bin/app-lock.sh shared <app> -- env PROBE_FEATURE=issues-lr1211h PROBE_AGENT=lr1211h \
//                   node bin/probe.js <app> shared/playwright/checks/issues/disabled-elsewhere-invitee-accept-server-error/walk.js [neighbour]
// 3.5:          PKP_E2E_LINE=stable-3_5_0 in front of both (feature issues-lr1211h-3_5), PROBE_RUN=r35
const {forEachApp, launch, signIn, signOut, screen, shot, record, idle, serverLog, sql} = require('../../../probe');
const H = require('./lib.js');

const neighbour = process.argv.slice(2).includes('neighbour');
const name = neighbour ? 'neighbour' : 'walk';

forEachApp(async (app) => {
    const ctx = H.second(app);
    const people = H.PEOPLE[app.name];
    const role = H.ROLE[app.name];
    const facts = {app: app.name, line: app.line || 'main', dataset: app.dataset, role, steps: {}};
    const log = serverLog(app);
    const from = log.mark();
    const admin = await launch(app);
    const open = [];
    const browser = async () => {
        const b = await launch(app);
        open.push(b);
        return b;
    };
    const count = (q) => sql(app, q).trim();
    try {
        // Precondition: the second context, as admin.
        await signIn(admin.page, 'admin');
        facts.steps.create = await H.createContext(admin.page, app, ctx);
        record('00-second-context', await screen(admin.page));

        if (!neighbour) {
            // Steps 1-2: rvaca disables the author in publicknowledge.
            const mgr = (await browser()).page;
            await signIn(mgr, 'rvaca', {contextPath: app.contextPath});
            facts.steps.disable = await H.disableUser(mgr, app.contextPath, people.disabled.name);
            record('01-disabled', await screen(mgr));
            await shot(mgr, '01-disabled');

            // Steps 3-5: admin invites the address from the second context.
            const since = new Date();
            const email = H.mailOf(people.disabled.username);
            facts.steps.invite = await H.invite(admin.page, app, ctx.path, {email, given: people.disabled.given, family: people.disabled.family, role});
            record('02-invited', await screen(admin.page));
            const mail = await H.acceptLink(app, email, since);
            facts.steps.mail = mail.subject;

            // Steps 6-9: signed out, the author follows the link, creates an account, accepts.
            const inv = (await browser()).page;
            facts.steps.open = await H.openAccept(inv, mail.accept);
            record('03-link-opened', await screen(inv));
            await shot(inv, '03-link-opened');
            if (facts.steps.open.wizard) {
                facts.steps.account = await H.newAccountSteps(inv, H.NEW_ACCOUNT);
                record('04-review', await screen(inv));
                facts.steps.accept = await H.pressAccept(inv);
                record('05-after-accept', await screen(inv));
                await shot(inv, '05-after-accept');
            }
            facts.after = {
                accountsWithAddress: count(`select count(*) from users where lower(email) = lower('${email}')`),
                newUsername: count(`select count(*) from users where username = '${H.NEW_ACCOUNT.username}'`),
                invitation: count(`select status from invitations where lower(email) = lower('${email}') or user_id = (select user_id from users where username = '${people.disabled.username}') order by invitation_id desc limit 1`),
            };
        } else {
            const since = new Date();
            const activeEmail = H.mailOf(people.active);
            facts.inviteActive = await H.invite(admin.page, app, ctx.path, {email: activeEmail, role});
            facts.inviteNewcomer = await H.invite(admin.page, app, ctx.path, {email: H.NEWCOMER.email, given: H.NEWCOMER.given, family: H.NEWCOMER.family, role});
            const activeMail = await H.acceptLink(app, activeEmail, since);
            const newMail = await H.acceptLink(app, H.NEWCOMER.email, since);

            // The active user, signed in, accepts.
            const ap = (await browser()).page;
            await signIn(ap, people.active, {contextPath: app.contextPath});
            await idle(ap);
            facts.active = {user: people.active, open: await H.openAccept(ap, activeMail.accept)};
            if (facts.active.open.wizard) facts.active.accept = await H.pressAccept(ap);
            record('11-nb-active-accepted', await screen(ap));

            // The newcomer creates an account and accepts.
            const np = (await browser()).page;
            facts.newcomer = {open: await H.openAccept(np, newMail.accept)};
            if (facts.newcomer.open.wizard) {
                facts.newcomer.account = await H.newAccountSteps(np, H.NEWCOMER);
                facts.newcomer.accept = await H.pressAccept(np);
            }
            record('12-nb-newcomer-accepted', await screen(np));
            facts.after = {
                activeRoleInSecond: count(`select count(*) from user_user_groups uug join user_groups ug on ug.user_group_id = uug.user_group_id join users u on u.user_id = uug.user_id where u.username = '${people.active}' and ug.context_id = (select ${app.contextTables.id} from ${app.contextTables.table} where path = '${ctx.path}')`),
                newcomerAccounts: count(`select count(*) from users where lower(email) = lower('${H.NEWCOMER.email}')`),
            };
        }
        facts.serverLog = log.since(from);
        record(name, facts);
    } catch (error) {
        facts.error = String(error.stack || error).slice(0, 1500);
        facts.serverLog = log.since(from);
        record(name, facts);
        throw error;
    } finally {
        for (const b of open) await b.close().catch(() => {});
        await signOut(admin.page).catch(() => {});
        await admin.close();
    }
});
