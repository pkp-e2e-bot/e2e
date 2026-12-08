// The kept walk of docs/issues/2026-09-17-pkp-lib-13181.md (U03 A28), on a dataset fleet (PKP's default test dataset):
// an email-change "reject" link in the shape mailed before pkp/pkp-lib#13181 (4d9ec3cbd0; on 3.5 ac6b031624), opened
// for a one-language journal on a two-language site. The email-change link checks of the 2026-09-17 sync stay in
// emailchange-links.js beside this file (the sync re-runs that one; it builds scratch journals, this one does not).
//
//   IR_MODE=steps (default)  the report's Steps: rvaca unticks French "UI"; the author (amwandenga, aclark, ccorino) requests a change; the mailed
//                            "reject" link with `index` replaced by `publicknowledge` is opened and confirmed;
//                            Profile › Contact read; then the control (the mailed link as it is).
//   IR_MODE=wayround         the Steps, then "Cancel" beside the pending notice on Contact instead of the control.
//   IR_MODE=confirmafter     the Steps, then the same message's "confirm" link instead of the control.
//   IR_MODE=nb               the neighbour for the fix trial, alone: the same precondition and request, the mailed
//                            "reject" link opened as mailed (served at the site) and confirmed; Contact read.
// Fixed when `old.after.url` ends on …/user/profile/contact (or #contact) with `contact.pendingNotice` 0.
// Records only, never throws on the state a fix brings. Records: old-reject-link[-<PROBE_RUN>]-<app>.json.
//   npm run fleet-prep -- --feature <feature> --dataset <n> --reset
//   PROBE_FEATURE=<feature> PROBE_AGENT=<agent> node bin/probe.js all shared/playwright/checks/sync/pkp-lib-13181/old-reject-link.js
'use strict';
const {forEachApp, launch, signIn, signOut, screen, shot, record, serverLog} = require('../../../probe');
const L = require('./lib.js');

const MODE = process.env.IR_MODE || 'steps';
const CONTEXT = 'publicknowledge';
// An Author, Reader account of the default dataset, with a role in `publicknowledge` only (docs/process/dataset.md).
const AUTHOR = {ojs: 'amwandenga', omp: 'aclark', ops: 'ccorino'};

forEachApp(async (app) => {
    const {ProfilePage} = require('../../../pages/ProfilePage.js');
    const USER = AUTHOR[app.name];
    const OLD = `${USER}@mailinator.com`;
    const out = {mode: MODE, line: app.line || 'main', dataset: app.dataset, baseURL: app.baseURL};
    const {page, close} = await launch(app);
    const chain = L.trackChain(page, app);
    const failures = L.trackFailures(page, app);
    const log = serverLog(app);
    const kit = {screen, shot, chain, failures, log};
    try {
        // Precondition: the journal's interface in English alone (the site keeps English and French).
        await signIn(page, 'rvaca', {contextPath: CONTEXT});
        out.precondition = await L.untickInterfaceLanguage(page, CONTEXT, 'fr_CA');
        out.precondition.failures = failures.take();
        await signOut(page);

        // 1-2. The author asks for a new address on the journal's Contact tab.
        await signIn(page, USER, {contextPath: CONTEXT});
        const profile = new ProfilePage(page, CONTEXT);
        const newEmail = `${USER}.u03ir1208a@mailinator.com`;
        const since = new Date();
        out.request = await L.requestEmailChange(profile, newEmail);
        out.request.url = L.mask(page.url().replace(app.baseURL, ''));

        // 3. The message to the old address, and its "reject" link.
        const mailed = await L.mailedLinks(app.fleetMail, {to: OLD, contains: newEmail, since});
        out.mail = {subject: mailed.subject, anchors: mailed.anchors, reject: L.mask(mailed.reject)};

        if (MODE === 'nb') {
            // Neighbour: the link as mailed, opened at the site address.
            out.mailedAsIs = await L.declineThrough(page, app, mailed.reject, {...kit, label: 'nb'});
            out.contact = await L.contactState(profile);
        } else {
            // 3. The address a message mailed before the upgrade carries: the journal's path where `index` stands.
            const oldShape = mailed.reject.replace(/\/index\.php\/index\/(?:[a-z]{2}(?:_[A-Za-z]+)?\/)?invitation\//, `/index.php/${CONTEXT}/invitation/`);
            // 4. Open it and press "Confirm Decline Invitation".
            out.old = await L.declineThrough(page, app, oldShape, {...kit, label: 'old'});
            // 5. Profile › Contact.
            out.contact = await L.contactState(profile);
            await shot(page, 'contact-after');
            if (MODE === 'wayround' && out.contact.pendingNotice) {
                // The way round: "Cancel" beside the pending notice on the Contact tab.
                const saved = profile.waitForSave();
                await profile.cancelPendingEmailButton().click();
                await saved.catch(() => {});
                await page.waitForTimeout(1000);
                out.cancel = {inTab: L.flat(await profile.inTabNotice('contact').innerText().catch(() => null)), pendingNow: await profile.pendingEmailNotice().count()};
                out.cancelContact = await L.contactState(profile);
            } else if (MODE === 'confirmafter' && out.contact.pendingNotice) {
                // After the failed reject: the same message's "confirm" link still changes the address.
                chain.take();
                await page.goto(mailed.confirm);
                await page.waitForLoadState('load').catch(() => {});
                out.confirmAfter = {chain: chain.take(), url: L.mask(page.url().replace(app.baseURL, ''))};
                out.confirmContact = await L.contactState(profile);
            } else if (out.contact.pendingNotice) {
                // Control: the same request's link as mailed, when the request is still pending.
                out.control = await L.declineThrough(page, app, mailed.reject, {...kit, label: 'control'});
                out.controlContact = await L.contactState(profile);
            }
        }
    } catch (e) {
        out.error = String((e && e.stack) || e);
        await shot(page, 'error').catch(() => {});
    } finally {
        record('old-reject-link', out);
        await close();
    }
    console.log(JSON.stringify(out, null, 1));
});
