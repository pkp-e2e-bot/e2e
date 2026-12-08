// Kept walk of issue report docs/issues/pkp-lib-13906-invitation-email-role-dates-ignore-date-format.md
// (pkp/pkp-lib#13906). On PKP's default test dataset: as `rvaca`, Settings > Website > "Setup" >
// "Date & Time", "Date (Short)" set to d.m.Y and saved; Settings > Users & Roles, "Invite to a role"
// for Carlo Corino (OMP: Arthur Clark), whose roles table is read, offering "Section editor" (OMP
// "Series editor", OPS "Moderator") from today; "Invite user to the role"; the email read: its
// "Starting from …" lines against the chosen format.
//
// `neighbour` as argument walks only the neighbour check instead (the fix must stay in the email):
// the same format and invitation, then, signed out, the emailed accept link and "Accept And
// Continue to …"; as `rvaca`, Settings > Users & Roles > Users: the invitee's roles and start
// dates as stored and shown.
//
// Reset first:  npm run fleet-prep -- --feature <feature> --dataset <n> --reset
// Run (main):   PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/invitation-email-role-dates-ignore-date-format/walk.js [neighbour]
// 3.5:          prefix both with PKP_E2E_LINE=stable-3_5_0 (a 3.5 feature), and the run with PROBE_RUN=r35
// Facts: .reports/<feature>/<id>/walk[-<run>]-<app>.json (neighbour: neighbour[-<run>]-<app>.json)
const {forEachApp, launch, signIn, signOut, record, serverLog} = require('../../../probe');
const H = require('./lib.js');

const neighbour = process.argv.slice(2).includes('neighbour');

forEachApp(async (app) => {
    const c = H.CASES[app.name];
    const facts = {app: app.name, line: app.line || 'main', dataset: app.dataset, neighbour, format: H.FORMAT};
    const log = serverLog(app);
    const mark = log.mark();
    const name = neighbour ? 'neighbour' : 'walk';
    const save = () => record(name, facts);
    const {page, close} = await launch(app);
    try {
        // 1-2. rvaca chooses d.m.Y under "Date (Short)"
        await signIn(page, H.INVITER);
        facts.dateFormat = await H.setShortDateFormat(page, app);
        save();
        // 3-6. "Invite to a role"
        const since = new Date(Date.now() - 2000);
        const inv = await H.invite(page, app, {email: c.invitee.email, role: c.role});
        record(`${name}-01-invite`, {details: inv.details, compose: inv.compose});
        delete inv.details;
        delete inv.compose;
        facts.invite = inv;
        save();
        // 7. the email
        facts.email = await H.invitationEmail(app, c.invitee.email, since);
        const want = H.dmy(inv.dateStart);
        facts.expected = `Starting from ${want}`;
        facts.newRoleLine = (facts.email.sections.find((s) => s.role === c.role) || {}).line || null;
        facts.showsExpected = facts.newRoleLine === facts.expected;
        save();
        if (!neighbour) return;
        // neighbour: accept, then the Users list
        await signOut(page);
        if (facts.email.accept) {
            const acc = await H.accept(page, app, facts.email.accept);
            record('neighbour-02-accept', {before: acc.before, after: acc.after});
            facts.accepted = acc.dialogText;
            save();
        }
        await signIn(page, H.INVITER);
        facts.userRow = await H.userRow(page, app, c.invitee.name);
        const i = (facts.userRow.roles || []).indexOf(c.role);
        facts.newRoleStartShown = i >= 0 ? (facts.userRow.startDates || [])[i] || null : null;
        facts.newRoleStartAsExpected = facts.newRoleStartShown === want;
        save();
    } finally {
        facts.serverLog = log.since(mark);
        save();
        await close();
    }
});
