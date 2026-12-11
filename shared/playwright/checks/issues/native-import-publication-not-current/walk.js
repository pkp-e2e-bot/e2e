// Issue report docs/issues/pkp-lib-12729-native-import-breaks-public-pages.md
// (pkp/pkp-lib#12729): the report's Steps to reproduce, walked through the
// screens on PKP's default test dataset (a dataset fleet, harness.md
// "Dataset fleets"), as the dataset's `rvaca`, on `publicknowledge`, in all
// three apps.
//
//   1. sign in as rvaca
//   2. Tools › Import/Export › "Native XML Plugin"
//   3. export one published item (OJS 17, OMP 5, OPS 2), "Download Exported File"
//   4. delete the <id type="internal"> line that follows <publication …>
//      (the text editor's step)
//   5. "Import": upload the edited file, "Import"
//   6. OJS: the public home page and Archives › the issue, then Issues ›
//      "Back Issues" › Vol. 1 No. 2 (2014) › "Table of Contents";
//      OMP: the public "Catalog"; OPS: "Archives" (and the home page, which
//      fails on PostgreSQL only: it sorts the empty publication date first)
//   7. the Native XML Plugin's export tab again
// Besides the screens it reads the new submission's rows in the database
// (current_publication_id, its publications) after step 5.
//
// Reset first:  npm run fleet-prep -- --feature issues-lr1211i --dataset 7 --reset
// Run (main):   PROBE_FEATURE=issues-lr1211i PROBE_AGENT=lr1211i node bin/probe.js all shared/playwright/checks/issues/native-import-publication-not-current/walk.js
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 npm run fleet-prep -- --feature issues-lr1211i-3_5 --dataset 7 --reset
//               PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lr1211i-3_5 PROBE_AGENT=lr1211i node bin/probe.js all shared/playwright/checks/issues/native-import-publication-not-current/walk.js
// Facts: .reports/<feature>/lr1211i/facts[-<run>]-<app>.json
const fs = require('fs');
const {forEachApp, launch, signIn, record, sql, outFile} = require('../../../probe');
const L = require('./lib');

const ITEM = {
    ojs: {id: 17, title: 'Antimicrobial, heavy metal resistance and plasmid profile'},
    omp: {id: 5, title: 'Bomb Canada and Other Unkind Remarks'},
    ops: {id: 2, title: 'The Facets Of Job Satisfaction'},
};

forEachApp(async (app) => {
    const S = ITEM[app.name];
    const facts = {app: app.name, line: app.line || 'main'};
    const {page, close} = await launch(app);
    page.setDefaultTimeout(20_000);
    const errs = L.scriptErrors(page);
    const w = L.watch(page);
    const step = async (name, fn) => {
        const e0 = errs.length; const r0 = w.seen.length;
        try { facts[name] = await fn(); } catch (e) { facts[name] = {error: L.flat(e.message, 400)}; }
        facts[`${name}Errors`] = errs.slice(e0);
        facts[`${name}Responses`] = w.seen.slice(r0);
    };
    try {
        // 1–2
        await signIn(page, 'rvaca');
        await L.openNative(app, page);
        facts.lastIdBefore = sql(app, 'SELECT max(submission_id) FROM submissions');
        facts.original = L.dbRead(app, S.id);
        // 3
        const ex = await L.exportOne(app, page, S.title);
        facts.export = {file: ex.file, results: ex.res, publications: (ex.xml.match(/<publication\b[^>]*>/g) || []).map((t) => L.flat(t, 300))};
        // 4
        const ed = L.dropPublicationInternalIds(ex.xml);
        facts.edit = {removedInternalIds: ed.removed, internalIdsLeft: (ed.xml.match(/<id type="internal"[^>]*>[^<]*<\/id>/g) || [])};
        const f = outFile('edited.xml');
        fs.writeFileSync(f, ed.xml);
        // 5
        await step('import', () => L.importFile(page, f));
        facts.importScreen = await L.snap(page, 'step5-import-results');
        const newId = sql(app, 'SELECT max(submission_id) FROM submissions');
        facts.newId = newId;
        if (newId !== facts.lastIdBefore) facts.db = L.dbRead(app, newId);
        // 6 (the OJS back-office table of contents is read first here)
        if (app.name === 'ojs') {
            await step('toc', () => L.openToc(page, app));
            facts.tocScreen = await L.snap(page, 'step7-toc');
            await step('home', () => L.readPublic(page, app, 'en', '.obj_article_summary .title'));
            facts.homeScreen = await L.snap(page, 'step7-home');
            await step('issuePage', () => L.readIssueFromArchive(page, app));
            facts.issueScreen = await L.snap(page, 'step7-issue');
        } else if (app.name === 'omp') {
            await step('catalog', () => L.readPublic(page, app, 'en/catalog', '.obj_monograph_summary .title'));
            facts.catalogScreen = await L.snap(page, 'step7-catalog');
        } else {
            await step('home', () => L.readPublic(page, app, 'en', '.obj_preprint_summary .title'));
            facts.homeScreen = await L.snap(page, 'step7-home');
            await step('archive', () => L.readPublic(page, app, 'en/preprints', '.obj_preprint_summary .title'));
            facts.archiveScreen = await L.snap(page, 'step7-archive');
        }
        // 7
        await step('exportListAfter', async () => {
            await L.openNative(app, page);
            await L.openExportTab(app, page);
            return L.readExportList(page);
        });
        facts.exportScreen = await L.snap(page, 'step8-export-tab');
        if (newId !== facts.lastIdBefore) facts.dbEnd = L.dbRead(app, newId);
    } catch (e) {
        facts.error = L.flat(e.stack, 900);
        await L.snap(page, 'error').catch(() => {});
    } finally {
        w.stop();
        facts.scriptErrors = errs;
        record('facts', facts);
        console.log(`[walk] ${app.name}`, JSON.stringify(facts, null, 1).slice(0, 7000));
        await close();
    }
});
