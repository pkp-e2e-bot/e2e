// Issue report docs/issues/pkp-lib-13074-contributor-edit-keeps-last-modified.md (pkp/pkp-lib#13074):
// a contributor saved on a published version leaves the publication's "last modified" date, the
// OAI-PMH datestamp (OJS) and the item page's DC.Date.modified as they were.
//
// On PKP's default test dataset, `publicknowledge`, through the screens (the kit builds nothing):
//   1  signed out: the item's OAI-PMH GetRecord (OJS article/17; OPS preprint/6 read only, OMP none)
//   2  signed out: the item page's DC.Date.modified (OJS, OMP; OPS has no Dublin Core tags)
//   3  dbarnes: the publication's address under /api/v1 typed into the browser; "lastModified"
//   4  the submission from the editorial dashboard, "Contributors" (newest version)
//   5  "Edit" on the contributor, "Family Name" retyped, "Save"
//   6  steps 3, 2 and 1 again
//   control: "Title & Abstract", "Save" with nothing changed; steps 3 and 1 again
// Items: OJS 17 "Karbasizaed" -> "Karbasizadeh"; OMP 5 "Allan" -> "Allen"; OPS 6 "Sokoloff" -> "Sokolova".
// MODE=nb (the neighbour alone, what a fix must leave as it is): a contributor edited on another
//   publication (OJS submission 1's unpublished version 1.1; OMP book 14; OPS submission 3's
//   newest version); the edited publication's lastModified and the sibling publication's
//   (OJS: the published version 1 and its record article/1; OMP: book 5; OPS: version 1)
//   are read before and after. Every step is recorded; none throws on a state a fix brings.
//
// Reset first:  npm run fleet-prep -- --feature issues-lr1209g --dataset 5 --reset
// Run (main):   PROBE_FEATURE=issues-lr1209g PROBE_AGENT=lr1209g node bin/probe.js all shared/playwright/checks/issues/contributor-edit-keeps-last-modified/walk.js
//               MODE=nb PROBE_RUN=nb-out … the same command
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 npm run fleet-prep -- --feature issues-lr1209g-3_5 --dataset 5 --reset
//               PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lr1209g-3_5 PROBE_AGENT=lr1209g node bin/probe.js all <this file>
// Facts: .reports/<feature>/lr1209g/facts[-<run>]-<app>.json
const {forEachApp, launch, signIn, signOut, screen, shot, record} = require('../../../probe');
const L = require('./lib');

const NB = process.env.MODE === 'nb';

forEachApp(async (app) => {
    if (!app.dataset) throw new Error('walk.js runs on a dataset fleet (fleet-prep --dataset)');
    const {WorkflowPage} = require('../../../pages/WorkflowPage.js');
    const facts = {app: app.name, line: app.line || 'main', mode: NB ? 'nb' : 'steps', run: process.env.PROBE_RUN || null};
    const fact = (k, v) => {
        facts[k] = v;
        console.log(`[fact] ${app.name} ${k}: ${L.flat(JSON.stringify(v), 1600)}`);
    };
    const {page, close} = await launch(app);
    const reader = await launch(app, {record: false}); // the signed-out view
    const wf = new WorkflowPage(page, app.contextPath, {labels: {publicationGroup: app.name === 'ops' ? 'Preprint' : 'Publication'}});
    const step = async (k, fn) => {
        try { fact(k, await fn()); } catch (e) { fact(k, {error: L.flat(e.message, 400)}); }
    };
    try {
        if (NB) {
            const n = L.NEIGHBOURS[app.name];
            await step('nb 1 sibling record before', () => L.oaiRecord(app, n));
            await step('nb 2 sibling page before', () => L.itemPage(reader.page, app, n.page));
            await signIn(page, 'dbarnes', {contextPath: app.contextPath});
            await step('nb 3 sibling publication before', () => L.apiPublication(page, app, n.siblingId, n.sibling));
            await step('nb 3 edited publication before', () => L.apiPublication(page, app, n.id, n.pub));
            await L.sleep(1500);
            await step('nb 4 contributors page', () => L.openContributors(page, wf, n.id));
            await step('nb 5 edit saved', () => L.editFamilyName(page, wf, n.contributor, n.to));
            record('nb-5-saved', await screen(page));
            await step('nb 6 edited publication after', () => L.apiPublication(page, app, n.id, n.pub));
            await step('nb 6 sibling publication after', () => L.apiPublication(page, app, n.siblingId, n.sibling));
            await step('nb 6 sibling page after', () => L.itemPage(reader.page, app, n.page));
            await step('nb 6 sibling record after', () => L.oaiRecord(app, n));
            return;
        }
        const c = L.CASES[app.name];
        // steps 1-2, signed out
        await step('1 record before', () => L.oaiRecord(app, c));
        await step('2 item page before', () => L.itemPage(reader.page, app, c.page));
        // step 3
        await signIn(page, 'dbarnes', {contextPath: app.contextPath});
        await step('3 publication before', () => L.apiPublication(page, app, c.id, c.pub));
        await L.sleep(1500);
        // steps 4-5
        await step('4 contributors page', () => L.openContributors(page, wf, c.id));
        record('4-contributors', await screen(page));
        await shot(page, '4-contributors');
        await step('5 edit saved', () => L.editFamilyName(page, wf, c.contributor, c.to));
        record('5-saved', await screen(page));
        await shot(page, '5-saved');
        // step 6
        await step('6 publication after', () => L.apiPublication(page, app, c.id, c.pub));
        await step('6 item page after', () => L.itemPage(reader.page, app, c.page));
        await step('6 record after', () => L.oaiRecord(app, c));
        await shot(reader.page, '6-item-page');
        // control
        await L.sleep(1500);
        await wf.gotoEditorial(c.id).catch(() => {});
        await step('7 control title & abstract saved', () => L.saveTitleAbstract(page, wf));
        await step('7 control publication after', () => L.apiPublication(page, app, c.id, c.pub));
        await step('7 control record after', () => L.oaiRecord(app, c));
        await signOut(page).catch(() => {});
    } finally {
        record('facts', facts);
        await reader.close();
        await close();
    }
});
