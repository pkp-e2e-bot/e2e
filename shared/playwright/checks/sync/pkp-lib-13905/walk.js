// pkp-lib#13905 regression walk (docs/issues/2026-12-04-pkp-lib-13905.md; spec U30 A13): a "Delete" on
// an author response another editor has already deleted and asked for again removes nothing, yet
// cancels the new request: the author's "Author Response" card goes.
// On PKP's default test dataset (a dataset fleet, harness.md "Dataset fleets"), journal
// `publicknowledge`. The kit builds nothing; every step is a screen. Only a journal has the table and
// the card (a press shows none, spec U30 OMP1; a preprint server has no review): OJS only. On 3.5 the
// feature does not exist: the walk records the table's absence and stops.
//
// MODE=walk (default), the Steps, submission 10 "Condensing Water Availability Models…" (author
//   jnovak, John Novak; both reviews in): 1 window 1 dbarnes and window 2 dbuskins open the review stage;
//   2 window 1 "Request Response" > "Submit Request"; 3 jnovak submits a response from the card; 4 both
//   editors reload; 5 window 1 "…" > "Delete" > "OK", then "Request Response" > "Submit Request"; 6 jnovak
//   reloads (card back); 7 window 2, not reloaded, "…" > "Delete" > "OK"; 8 jnovak reloads, then presses
//   the newest request e-mail's "Submit Author Response"; 9 both editors reload.
// MODE=nb, for a fix trial (with the fix in, then out): the Steps, then the neighbour on submission 13
//   (lkumiega): dbarnes requests; lkumiega submits; dbarnes "Delete" > "OK" removes it (200); dbarnes
//   "Request Response" > "Submit Request" is accepted again, so a delete that removes a response still
//   clears the request. (Submission 13's card shows by its status, revisions requested, either way.)
//
// Reset first:  npm run fleet-prep -- --feature <feature> --dataset <n> --reset
// Run (main):   PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js ojs shared/playwright/checks/sync/pkp-lib-13905/walk.js
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 in front, with the 3.5 fleet's feature.
// Facts: .reports/<feature>/<id>/a13-facts-<mode>[-<run>]-<app>.json
// Fixed when `s8author.submitResponse` is 1 (the card still offers "Submit Response") and `s7delete`
// is refused with a message (with fix.diff: 404, "Error" / "The requested resource was not found.");
// today `s7delete.response.status` is 200 with no dialog and the card is gone. The neighbour's
// `nbDelete` (200) and `nbRequestAgain.post` (200) read the same with the fix in and out.
const {forEachApp, launch, signIn, screen, shot, record} = require('../../../probe');
const H = require('./lib.js');

const MODE = process.env.MODE || 'walk';
const RUN = process.env.PROBE_RUN ? `-${process.env.PROBE_RUN}` : '';
const CASES = {
    ojs: {
        walk: {id: 10, author: 'jnovak', authorName: 'John Novak'},
        nb: {id: 13, author: 'lkumiega', authorName: 'Lise Kumiega'},
    },
};

forEachApp(async (app) => {
    const cs = CASES[app.name];
    if (!cs) {
        console.log(`[a13 ${app.name}] no "Author Response" table on this app: not walked`);
        return;
    }
    let c = cs.walk;
    const o = {app: app.name, line: app.line || 'main', mode: MODE, submissionId: c.id};
    const facts = `a13-facts-${MODE}${RUN}`;
    const w1 = await launch(app);
    const w2 = await launch(app);
    const w3 = await launch(app);
    let n = 0;
    const step = async (key, page, fn) => {
        try {
            o[key] = await fn();
        } catch (e) {
            o[key] = {threw: H.flat(e.message, 600)};
        }
        console.log(`[a13 ${app.name} ${MODE}] ${key}`, JSON.stringify(o[key]).slice(0, 1500));
        const label = `a13-${MODE}${RUN}-${String(++n).padStart(2, '0')}-${key}`;
        record(label, await screen(page).catch(() => ({url: page.url()})));
        await shot(page, label).catch(() => {});
        record(facts, o);
        return o[key];
    };
    const as = (page, username) => signIn(page, username, {contextPath: app.contextPath});
    const editorReads = async (page) => {
        const shown = await H.openStage(page, app, c.id);
        return {shown, ...(await H.readTable(page))};
    };
    const authorEmail = H.flat(require('../../../probe').sql(app, `select email from users where username = '${cs.walk.author}'`));
    const since = new Date();
    const neighbour = async () => {
        c = cs.nb;
        await as(w1.page, 'dbarnes');
        await as(w3.page, c.author);
        const t = await step('nbTable', w1.page, () => editorReads(w1.page));
        await step('nbRequest', w1.page, () => H.sendRequest(w1.page, app, c.id));
        await step('nbAuthorSubmits', w3.page, async () => {
            await H.openStage(w3.page, app, c.id, {author: true});
            return H.authorSubmits(w3.page, 'u30ir7p neighbour response');
        });
        await step('nbBefore', w1.page, () => editorReads(w1.page));
        await step('nbDelete', w1.page, () => H.deleteResponse(w1.page, c.authorName));
        await step('nbAfter', w1.page, () => editorReads(w1.page));
        await step('nbAuthor', w3.page, () => H.authorView(w3.page, app, c.id));
        o.nbDb = H.roundRow(app, c.id);
        await step('nbRequestAgain', w1.page, async () => {
            await H.openStage(w1.page, app, c.id);
            return H.sendRequest(w1.page, app, c.id);
        });
        return;
    };
    try {
        await as(w1.page, 'dbarnes');
        await as(w2.page, 'dbuskins');
        await as(w3.page, c.author);
        const t1 = await step('s1w1', w1.page, () => editorReads(w1.page));                       // 1
        await step('s1w2', w2.page, () => editorReads(w2.page));
        if (!t1.table) {
            console.log(`[a13 ${app.name}] no "Author Response" table on ${o.line}: the steps stop here`);
            return;
        }
        await step('s2request', w1.page, () => H.sendRequest(w1.page, app, c.id));                 // 2
        o.s2db = H.roundRow(app, c.id);
        await step('s3author', w3.page, () => H.authorView(w3.page, app, c.id));                   // 3
        await step('s3submit', w3.page, () => H.authorSubmits(w3.page, 'u30ir7p response to the reviews'));
        await step('s4w1', w1.page, () => editorReads(w1.page));                                   // 4
        await step('s4w2', w2.page, () => editorReads(w2.page));
        await step('s5delete', w1.page, () => H.deleteResponse(w1.page, c.authorName));            // 5
        await step('s5request', w1.page, async () => {
            await H.openStage(w1.page, app, c.id);
            return H.sendRequest(w1.page, app, c.id);
        });
        o.s5db = H.roundRow(app, c.id);
        await step('s6author', w3.page, () => H.authorView(w3.page, app, c.id));                   // 6
        await step('s7stale', w2.page, () => H.readTable(w2.page));                               // 7 (window 2 as it stands)
        await step('s7delete', w2.page, () => H.deleteResponse(w2.page, c.authorName));
        o.s7db = H.roundRow(app, c.id);
        await step('s8author', w3.page, () => H.authorView(w3.page, app, c.id));                   // 8
        await step('s8mail', w3.page, () => H.mailButton(app, authorEmail, since));
        if (o.s8mail && o.s8mail.button) {
            await step('s8button', w3.page, () => H.pressButton(w3.page, o.s8mail.button));
        }
        await step('s9w1', w1.page, () => editorReads(w1.page));                                   // 9
        await step('s9w2', w2.page, () => editorReads(w2.page));
        if (MODE === 'nb') await neighbour();
    } finally {
        record(facts, o);
        console.log(JSON.stringify(o, null, 1).slice(0, 6000));
        await w1.close();
        await w2.close();
        await w3.close();
    }
});
