// The walk of docs/issues/pkp-lib-12769-notification-opt-out-silences-other-journals.md,
// from PKP's default test dataset: a second journal (press, server) created on screen, `dbuskins`
// and `minoue` registered as its Readers, `dbuskins` stopping announcement emails in Journal of
// Public Knowledge only, then an announcement with "Send an email …" in the second journal.
//
//   PROBE_FEATURE=issues-lr1211g PROBE_AGENT=lr1211g node bin/probe.js all shared/playwright/checks/issues/notification-opt-out-silences-other-journals/walk.js
//
// NB=1 runs the neighbour check alone: the same setup, but `dbuskins` stops announcement emails in
// the second journal itself, where the opt-out must keep holding (no email to him, `minoue`'s
// arrives). Each step records the state it finds and never throws on a missing control.
const {forEachApp, launch, signIn, screen, shot, record, idle, sql, note} = require('../../../probe');
const L = require('./lib.js');

const NB = process.env.NB === '1';
const RUN = process.env.PROBE_RUN || (NB ? 'nb' : 'main');
const OPTOUT = 'dbuskins';
const CONTROL = 'minoue';
const mail = (u) => `${u}@mailinator.com`;

forEachApp(async (app) => {
    const out = {app: app.name, line: app.line, run: RUN, mode: NB ? 'neighbour' : 'steps'};
    const ctx = L.second(app);
    const {page, close} = await launch(app);
    try {
        // Preconditions: the second context, announcements on in it.
        await signIn(page, 'admin');
        out.create = await L.createContext(page, app, ctx).catch((e) => ({error: String(e).slice(0, 300)}));
        out.enableAnnouncements = await L.enableAnnouncements(app, page, ctx.path).catch((e) => ({error: String(e).slice(0, 300)}));

        // Preconditions: both users register as Readers with it from their own profile.
        for (const u of [OPTOUT, CONTROL]) {
            await signIn(page, u, {contextPath: app.contextPath});
            out[`register-${u}`] = await L.registerAsReader(page, app, ctx.name).catch((e) => ({error: String(e).slice(0, 300)}));
        }

        // Steps 1-3: the opt-out, made in Journal of Public Knowledge (or, NB, in the second context).
        await signIn(page, OPTOUT, {contextPath: app.contextPath});
        const where = NB ? ctx.path : app.contextPath;
        out.optOut = await L.setAnnouncementBox(page, app, where, L.NO_EMAIL, true, `${RUN}-optout`);
        out.tabPublicKnowledge = (await L.openNotifications(page, app, app.contextPath, `${RUN}-tab-publicknowledge`)).row;
        out.tabSecond = (await L.openNotifications(page, app, ctx.path, `${RUN}-tab-second`)).row;
        out.storedRows = sql(app, `SELECT nss.setting_name, nss.setting_value, COALESCE(nss.context_id::text, 'null') FROM notification_subscription_settings nss JOIN users u ON u.user_id = nss.user_id WHERE u.username = '${OPTOUT}' ORDER BY 1, 3`).split('\n').filter(Boolean);

        // Step 4: the announcement in the second context, with the email.
        await signIn(page, 'admin');
        const since = new Date(Date.now() - 2000);
        const title = `pllr1211g news ${app.name} ${RUN}`;
        out.announcement = await L.addAnnouncementWithEmail(page, app, ctx.path, title, `${RUN}-announcement`)
            .catch((e) => ({error: String(e).slice(0, 300)}));

        // Step 5: the mailboxes.
        out.mail = await L.readMailboxes(page, app, {subject: title, since, controlTo: mail(CONTROL), addresses: [mail(OPTOUT), mail(CONTROL)]});
        out.verdict = {
            control: out.mail[mail(CONTROL)].length ? 'received' : 'nothing',
            optOutUser: out.mail[mail(OPTOUT)].length ? 'received' : 'nothing',
        };
        if (!out.mail.controlArrived) note(`${app.name} ${RUN}: the control's announcement email did not arrive within the wait`);
    } catch (e) {
        out.error = String(e && e.stack || e).slice(0, 1500);
        await shot(page, `${RUN}-error`).catch(() => {});
        record(`${RUN}-error-screen`, await screen(page).catch(() => null));
    } finally {
        record(`${RUN}-result`, out);
        console.log(JSON.stringify({app: app.name, run: RUN, create: out.create, enable: out.enableAnnouncements, register: [out[`register-${OPTOUT}`], out[`register-${CONTROL}`]], optOut: out.optOut && {status: out.optOut.saveStatus, after: out.optOut.after}, tabSecond: out.tabSecond, storedRows: out.storedRows, announcement: out.announcement && {status: out.announcement.status, sendBox: out.announcement.sendBox, sentSendEmail: out.announcement.sentSendEmail}, verdict: out.verdict, error: out.error}, null, 1));
        await close();
    }
});
