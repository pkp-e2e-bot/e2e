// Neighbour check for fix.diff (pkp/pkp-lib#12729), run alone, with the fix
// in and with it out: a file that keeps its <id type="internal"> elements
// must import as before, and the copy's current publication must be the same
// version as the original's. Two-version items where the dataset has them
// (OJS 1, OPS 3), OMP 5 otherwise. Steps 1–3 and 5 of walk.js, no edit.
//
// Reset first:  npm run fleet-prep -- --feature issues-lr1211i --dataset 7 --reset
// Run:          PROBE_RUN=nb-in|nb-out PROBE_FEATURE=issues-lr1211i PROBE_AGENT=lr1211i node bin/probe.js all shared/playwright/checks/issues/native-import-publication-not-current/neighbour.js
const fs = require('fs');
const {forEachApp, launch, signIn, record, sql, outFile} = require('../../../probe');
const L = require('./lib');

const ITEM = {
    ojs: {id: 1, title: 'The Signalling Theory Dividends'},
    omp: {id: 5, title: 'Bomb Canada and Other Unkind Remarks'},
    ops: {id: 3, title: 'Computer Skill Requirements for New and Existing Teachers'},
};

/** The submission's publications in id order, and the place of the current one in that order. */
function versions(app, id) {
    const pubs = sql(app, `SELECT publication_id, status, coalesce(date_published::text, '-') FROM publications WHERE submission_id = ${id} ORDER BY publication_id`).split('\n').filter(Boolean);
    const cur = sql(app, `SELECT coalesce(current_publication_id::text, 'NULL') FROM submissions WHERE submission_id = ${id}`);
    const ids = pubs.map((p) => p.split('|')[0]);
    return {pubs: pubs.map((p) => p.split('|').slice(1).join('|')), currentIndex: ids.indexOf(cur), current: cur};
}

forEachApp(async (app) => {
    const S = ITEM[app.name];
    const facts = {app: app.name, line: app.line || 'main', item: S.id};
    const {page, close} = await launch(app);
    page.setDefaultTimeout(20_000);
    const errs = L.scriptErrors(page);
    const w = L.watch(page);
    try {
        await signIn(page, 'rvaca');
        await L.openNative(app, page);
        facts.lastIdBefore = sql(app, 'SELECT max(submission_id) FROM submissions');
        facts.original = versions(app, S.id);
        const ex = await L.exportOne(app, page, S.title);
        facts.internalIds = (ex.xml.match(/<id type="internal"[^>]*>[^<]*<\/id>/g) || []).length;
        const f = outFile('unedited.xml');
        fs.writeFileSync(f, ex.xml);
        const r0 = w.seen.length;
        facts.import = await L.importFile(page, f);
        facts.importResponses = w.seen.slice(r0);
        facts.importScreen = await L.snap(page, 'nb-import-results');
        facts.newId = sql(app, 'SELECT max(submission_id) FROM submissions');
        if (facts.newId !== facts.lastIdBefore) facts.copy = versions(app, facts.newId);
        facts.sameCurrentVersion = !!facts.copy && facts.copy.currentIndex === facts.original.currentIndex && facts.copy.currentIndex >= 0;
    } catch (e) {
        facts.error = L.flat(e.stack, 900);
        await L.snap(page, 'nb-error').catch(() => {});
    } finally {
        w.stop();
        facts.scriptErrors = errs;
        record('neighbour', facts);
        console.log(`[neighbour] ${app.name}`, JSON.stringify(facts, null, 1).slice(0, 4000));
        await close();
    }
});
