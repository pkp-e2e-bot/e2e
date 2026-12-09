// Issue report docs/issues/pkp-lib-13144-oai-listsets-500-section-without-abbreviation.md
// (pkp/pkp-lib#13144): the report's Steps to reproduce, walked through the screens on PKP's default
// test dataset (a dataset fleet, harness.md "Dataset fleets"), as the dataset's manager `rvaca`, on
// `publicknowledge`. OJS and OPS (a press's OAI sets are its series, which have no abbreviation).
//
// Default mode, the Steps:
//   "0" path (OJS, OPS): Settings › Sections › "Create Section" "Brief Notes lr15x", abbreviation "0",
//     "Save"; the journal's and the site's ListSets opened; ListRecords as the control.
//   Way round (OJS): the section's "Edit", abbreviation "BN", "Save"; ListSets opened again.
//   Import path (OJS): Tools › "Native XML Plugin" › "Import" field-notes-issue.xml (a section with a
//     title and no abbreviation); the section's "Edit" read; ListSets opened.
// MODE=records, a published item in such a section (OJS submission 17, OPS 19): "Create Section"
//   "Brief Notes lr15x" abbreviated "0"; the item's "Unpublish" ("Unpost"); its "Section" set to the
//   new one, "Save"; "Schedule For Publication"/"Publish" ("Post"); then ListRecords, ListIdentifiers,
//   GetRecord for the item, ListRecords for another section's set, and ListSets.
// MODE=nb, the neighbour check of the fix trial: on a fresh reset, no new section; ListSets and
//   ListRecords for the dataset's first section set, recorded for comparison with the fix in and out.
//
// Reset first:  npm run fleet-prep -- --feature issues-lr15 --dataset 7 --reset
// Run (main):   PROBE_FEATURE=issues-lr15 PROBE_AGENT=lr15 node bin/probe.js all shared/playwright/checks/issues/oai-listsets-500-section-without-abbreviation/walk.js
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 npm run fleet-prep -- --feature issues-lr15-3_5 --dataset 7 --reset
//               PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lr15-3_5 PROBE_AGENT=lr15 node bin/probe.js all shared/playwright/checks/issues/oai-listsets-500-section-without-abbreviation/walk.js
// Facts: .reports/<feature>/lr15/issue-walk[-<run>]-<app>.json (neighbour: nb-walk…)
const path = require('path');
const {forEachApp, launch, signIn, record, serverLog} = require('../../../probe');
const L = require('./lib');

const MODE = process.env.MODE || 'steps';
const FILE = path.join(__dirname, 'field-notes-issue.xml');
const CTX = 'publicknowledge';
const SETS = 'verb=ListSets';
const RECORDS = 'verb=ListRecords&metadataPrefix=oai_dc';

forEachApp(async (app) => {
    if (app.name === 'omp') return;
    if (!app.dataset) throw new Error('walk.js runs on a dataset fleet only (fleet-prep --dataset n)');
    const log = serverLog(app);
    const f = {app: app.name, line: app.line || 'main', mode: MODE, steps: []};
    const {page, close} = await launch(app);
    page.setDefaultTimeout(30_000);
    const errs = L.scriptErrors(page);
    const bad = L.watch(page);
    const step = async (name, fn) => {
        try {
            const r = await fn();
            f.steps.push({name, ...r});
            return r;
        } catch (e) {
            f.steps.push({name, error: L.flat(e.message, 300)});
            console.log(`[walk] ${app.name} ${name} ERROR ${L.flat(e.message, 200)}`);
            return null;
        }
    };
    try {
        if (MODE === 'nb') {
            const first = app.name === 'ojs' ? 'ART' : 'PRE';
            await step('nb ListSets', () => L.ask(page, app, log, 'nb-listsets', CTX, SETS));
            await step('nb ListRecords set', () => L.ask(page, app, log, 'nb-listrecords-set', CTX, `${RECORDS}&set=${CTX}:${first}`));
            await step('nb site ListSets', () => L.ask(page, app, log, 'nb-site-listsets', 'index', SETS));
            return;
        }
        if (MODE === 'records') {
            const R = {ojs: {id: 17, kind: 'article', other: 'REV'}, ops: {id: 19, kind: 'preprint', other: 'PRE'}}[app.name];
            const ids = await step('before ListIdentifiers', () => L.ask(page, app, log, 'rec-before-listidentifiers', CTX, 'verb=ListIdentifiers&metadataPrefix=oai_dc'));
            const ident = ((ids && ids.headers) || []).map((h) => h.split(' ')[0]).find((h) => h.endsWith(`:${R.kind}/${R.id}`));
            f.identifier = ident;
            await signIn(page, 'rvaca');
            await step('create section abbreviation 0', () => L.createSection(page, app, {title: 'Brief Notes lr15x', abbrev: '0', path: 'lr15x-brief'}));
            await step('unpublish', () => L.unpublish(page, app, CTX, R.id));
            await step('set section', () => L.setSection(page, app, R.id, 'Brief Notes lr15x'));
            await step('publish', () => L.publish(page, app));
            await step('ListRecords', () => L.ask(page, app, log, 'rec-listrecords', CTX, RECORDS));
            await step('ListIdentifiers', () => L.ask(page, app, log, 'rec-listidentifiers', CTX, 'verb=ListIdentifiers&metadataPrefix=oai_dc'));
            if (ident) await step('GetRecord', () => L.ask(page, app, log, 'rec-getrecord', CTX, `verb=GetRecord&metadataPrefix=oai_dc&identifier=${encodeURIComponent(ident)}`));
            await step('ListRecords other set', () => L.ask(page, app, log, 'rec-listrecords-other-set', CTX, `${RECORDS}&set=${CTX}:${R.other}`));
            await step('ListRecords journal set', () => L.ask(page, app, log, 'rec-listrecords-journal-set', CTX, `${RECORDS}&set=${CTX}`));
            await step('site ListRecords', () => L.ask(page, app, log, 'rec-site-listrecords', 'index', RECORDS));
            return;
        }
        await step('before ListSets', () => L.ask(page, app, log, 'before-listsets', CTX, SETS));
        await signIn(page, 'rvaca');
        // "0" path
        await step('create section abbreviation 0', () => L.createSection(page, app, {title: 'Brief Notes lr15x', abbrev: '0', path: 'lr15x-brief'}));
        await step('ListSets after "0"', () => L.ask(page, app, log, 'zero-listsets', CTX, SETS));
        await step('site ListSets after "0"', () => L.ask(page, app, log, 'zero-site-listsets', 'index', SETS));
        await step('control ListRecords after "0"', () => L.ask(page, app, log, 'zero-listrecords', CTX, RECORDS));
        if (app.name !== 'ojs') return;
        // way round
        await step('abbreviation BN', () => L.abbreviation(page, 'Brief Notes lr15x', 'BN'));
        await step('ListSets after BN', () => L.ask(page, app, log, 'bn-listsets', CTX, SETS));
        // import path
        await step('import issue', () => L.importIssue(app, page, FILE));
        await step('edit imported section (read)', () => L.abbreviation(page, 'Field Notes lr15x'));
        await step('ListSets after import', () => L.ask(page, app, log, 'import-listsets', CTX, SETS));
    } catch (e) {
        f.error = L.flat(e.message, 400);
        console.log(`[walk] ERROR ${f.error}`);
    } finally {
        f.responses = bad;
        f.scriptErrors = errs;
        record(MODE === 'nb' ? 'nb-walk' : MODE === 'records' ? 'records-walk' : 'issue-walk', f);
        await close();
    }
});
