// pkp/pkp-lib#13287 walk (issue report docs/issues/pkp-lib-13287-assign-participant-template-no-name-error.md).
// On PKP's default test dataset (stable-3_5_0 shows the fault; main is the control):
//   steps 1–7  admin installs Italian on the site and makes it the journal's only website language;
//   step 8     dbarnes signs in;
//   step 9     opens the submission (OJS 4, OMP 3, OPS 1) at its current stage;
//   step 10    presses "Participants" › "Assign": the window's request, its answer and what the window shows;
//   step 11    reopens the submission and presses the stage's "Add discussion" the same way.
// WALK_MODE=neighbour instead walks the untouched dataset (English, French) as dbarnes: steps 9–11 only,
// recording the predefined-message lists, so a fix trial shows the names an English journal sees stay as
// they were (run with the fix in and out).
//   PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/assign-participant-template-no-name-error/walk.js
const {forEachApp, launch, signIn, signOut, record, serverLog} = require('../../../probe');
const H = require('./lib.js');

const MODE = process.env.WALK_MODE || 'steps';
const LANG = 'it';

forEachApp(async (app) => {
    const c = H.CASES[app.name];
    const facts = {app: app.name, line: app.line || 'main', mode: MODE, submissionId: c.id};
    const log = serverLog(app);
    const {page, close} = await launch(app);
    const queries = () => {
        try {
            return H.storedQueries(app, c.id);
        } catch (e) {
            return `not read: ${String(e.message).slice(0, 120)}`;
        }
    };
    try {
        let locale = 'en';
        if (MODE === 'steps') {
            await signIn(page, 'admin');
            facts.languages = await H.makeOnlyWebsiteLanguage(page, app, LANG);
            await signOut(page);
            locale = LANG;
        }
        await signIn(page, 'dbarnes');
        facts.queriesBefore = queries();

        await H.openWorkflow(page, app, c.id, locale);
        facts.assignLabel = (await H.assignButton(page).innerText()).trim();
        let from = log.mark();
        facts.assign = await H.pressAndRead(page, H.assignButton(page), 'add-participant', '11-assign').catch((e) => ({error: String(e.message).slice(0, 300)}));
        facts.assignLog = log.since(from).slice(0, 12);

        await H.openWorkflow(page, app, c.id, locale);
        const add = H.addDiscussionLink(page);
        await add.waitFor({timeout: 20_000}).catch(() => {});
        if (await add.count()) {
            facts.addDiscussionLabel = (await add.innerText().catch(() => '')).trim();
            from = log.mark();
            facts.addDiscussion = await H.pressAndRead(page, add, 'add-query', '12-add-discussion').catch((e) => ({error: String(e.message).slice(0, 300)}));
            facts.addDiscussionLog = log.since(from).slice(0, 12);
        } else {
            // main lists "Tasks & Discussions" instead, with no legacy "Add discussion" window
            facts.addDiscussion = 'no legacy "Add discussion" link on this line';
        }
        facts.queriesAfter = queries();
        await signOut(page);
    } finally {
        record('facts', facts);
        console.log(JSON.stringify(facts, null, 1));
        await close();
    }
});
