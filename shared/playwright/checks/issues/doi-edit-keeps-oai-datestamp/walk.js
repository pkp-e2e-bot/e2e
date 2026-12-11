// Issue report docs/issues/pkp-lib-12958-doi-edit-keeps-oai-datestamp.md (pkp/pkp-lib#12958):
// a DOI changed or removed on the DOIs page leaves a journal's OAI-PMH datestamp as it was, while
// the record itself shows the change.
//
// On PKP's default test dataset (OJS), `publicknowledge`, through the screens (the kit builds nothing):
//   1  signed out: GetRecord oai_dc of article/17 (submission 17, published, no DOI)
//   2  dbarnes: "DOIs", row 17, "Edit", "Article" box 10.1234/lr1211d.a, "Save"   (control: a DOI added)
//   3  step 1 again
//   4  "Edit", the box changed to 10.1234/lr1211d.b, "Save"
//   5  step 1 again
//   6  "Edit", the box emptied, "Save"
//   7  step 1 again
//   Beside each read: the publication's REST address typed into dbarnes's browser (lastModified),
//   and the stored dates (evidence only).
// MODE=nb (the neighbour alone, what a fix must leave as it is): a DOI added to submission 17
//   (as step 2), then "Bulk Actions" › "Mark DOIs Registered" on it, which changes nothing the record
//   shows: article/17's datestamp must stay; and article/1's datestamp must stay through the
//   whole run. Every step is recorded; none throws on a state a fix brings.
//
// Reset first:  npm run fleet-prep -- --feature issues-lr1211d --dataset 1 --reset --apps ojs
// Run (main):   PROBE_FEATURE=issues-lr1211d PROBE_AGENT=lr1211d node bin/probe.js ojs shared/playwright/checks/issues/doi-edit-keeps-oai-datestamp/walk.js
//               MODE=nb PROBE_RUN=nb-out … the same command
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 npm run fleet-prep -- --feature issues-lr1211d-3_5 --dataset 1 --reset --apps ojs
//               PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lr1211d-3_5 PROBE_AGENT=lr1211d node bin/probe.js ojs <this file>
// Facts: .reports/<feature>/lr1211d/facts[-<run>]-ojs.json
const {forEachApp, launch, signIn, screen, shot, record, idle} = require('../../../probe');
const L = require('./lib');

const NB = process.env.MODE === 'nb';
const ITEM = {id: 17, pub: 18, kind: 'article', type: 'Article'};
const SIBLING = {id: 1, kind: 'article'};

forEachApp(async (app) => {
    if (!app.dataset) throw new Error('walk.js runs on a dataset fleet (fleet-prep --dataset)');
    if (app.name !== 'ojs') { console.log(`[skip] ${app.name}: the Steps are OJS's`); return; }
    const {DoisPage} = require('../../../pages/DoisPages.js');
    const facts = {app: app.name, line: app.line || 'main', mode: NB ? 'nb' : 'steps', run: process.env.PROBE_RUN || null};
    const fact = (k, v) => {
        facts[k] = v;
        console.log(`[fact] ${app.name} ${k}: ${L.flat(JSON.stringify(v), 1600)}`);
    };
    const step = async (k, fn) => {
        try { fact(k, await fn()); } catch (e) { fact(k, {error: L.flat(e.message, 400)}); }
    };
    const {page, close} = await launch(app);
    const dois = new DoisPage(page, app.contextPath);
    const reads = async (n) => {
        await step(`${n} record`, () => L.oaiRecord(app, ITEM.kind, ITEM.id));
        await step(`${n} sibling record`, () => L.oaiRecord(app, SIBLING.kind, SIBLING.id));
        await step(`${n} publication`, () => L.apiPublication(page, app, ITEM.id, ITEM.pub));
        fact(`${n} stored (pub lm | sub lm | issue lm | doi | status)`, L.storedDates(app, ITEM.pub));
    };
    try {
        await reads('1');
        await signIn(page, 'dbarnes', {contextPath: app.contextPath});
        await step('1 publication (signed in)', () => L.apiPublication(page, app, ITEM.id, ITEM.pub));
        await L.sleep(2000); // the datestamp has seconds; keep each save in a second of its own
        await step('2 DOIs page row', () => L.openDoiRow(page, app, dois, ITEM.id));
        record('2-dois-row', await screen(page));
        await shot(page, '2-dois-row');
        await step('2 DOI added', () => L.editDoi(page, dois, ITEM.id, ITEM.type, '10.1234/lr1211d.a'));
        record('2-saved', await screen(page));
        await reads('3');
        await L.sleep(2000);
        if (NB) {
            await step('nb 4 Mark DOIs Registered', () => L.markRegistered(page, dois, ITEM.id));
            record('nb-4-registered', await screen(page));
            await shot(page, 'nb-4-registered');
            await reads('nb 5');
            return;
        }
        await step('4 DOI changed', async () => {
            await L.openDoiRow(page, app, dois, ITEM.id);
            return L.editDoi(page, dois, ITEM.id, ITEM.type, '10.1234/lr1211d.b');
        });
        record('4-saved', await screen(page));
        await shot(page, '4-saved');
        await reads('5');
        await L.sleep(2000);
        await step('6 DOI emptied', async () => {
            await L.openDoiRow(page, app, dois, ITEM.id);
            return L.editDoi(page, dois, ITEM.id, ITEM.type, '');
        });
        record('6-saved', await screen(page));
        await reads('7');
    } finally {
        record('facts', facts);
        await close();
    }
});
