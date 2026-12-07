// Issue report docs/issues/pkp-lib-13887-native-export-blank-affiliation.md (pkp/pkp-lib#13887):
// the report's Steps to reproduce, walked through the screens on PKP's default test dataset (a
// dataset fleet, harness.md "Dataset fleets"), as the dataset's `admin`. The kit builds nothing.
//
//   1. sign in as admin
//   2. publicknowledge › Tools › Import/Export › "Native XML Plugin"
//   3. export tab: tick the submission (OJS 8, OMP 2, OPS 1), export, "Download Exported File"
//      (also the control: the dataset's own submission exports)
//   4. in the file, empty every <name> of the first <affiliation>
//   5. "Import" tab: upload the file, "Import"; the results name the copy
//   6. export tab: tick the copy, export
// WAYROUND=1 (alone, after a walk whose step 6 failed, on the same fleet without a reset; the way
// round, not a step): the copy the walk made (walk-<app>.json) › workflow › "Contributors" › the
// first contributor's "Edit": the Affiliations rows as drawn; "Remove institution" on the nameless
// row, "Yes", "Save"; then the copy's export again.
// Besides the screens it reads the copy's stored affiliation rows and the server log's lines.
//
// NEIGHBOUR=1 (the fix's neighbour check, alone): steps 1 to 3 only; records every affiliation
// element of the dataset submission's export and the file without its dates, so the runs with the
// fix in (PROBE_RUN=nb-in) and out (PROBE_RUN=nb-out) can be compared: the fix must leave a named
// affiliation as it is.
//
// Reset first:  npm run fleet-prep -- --feature issues-lt1207i --dataset 9 --reset
// Run (main):   PROBE_FEATURE=issues-lt1207i PROBE_AGENT=lt1207i node bin/probe.js all shared/playwright/checks/issues/native-export-blank-affiliation/walk.js
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 npm run fleet-prep -- --feature issues-lt1207i-3_5 --dataset 9 --reset
//               PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lt1207i-3_5 PROBE_AGENT=lt1207i node bin/probe.js all shared/playwright/checks/issues/native-export-blank-affiliation/walk.js
// Facts: .reports/<feature>/lt1207i/walk[-<run>]-<app>.json (neighbour-<run>-<app>.json)
const fs = require('fs');
const crypto = require('crypto');
const {forEachApp, launch, signIn, record, sql, outFile, serverLog} = require('../../../probe');
const L = require('./lib');

const logLines = (lines) => lines.filter((l) => /affiliation|parse authors|exportFailed|\[5\d\d\]/i.test(l)).map((l) => L.flat(l.replace(/^\[[^\]]*\]\s*/, ''), 300)).slice(0, 12);

forEachApp(async (app) => {
    if (!app.dataset) throw new Error('walk.js runs on a dataset fleet only (fleet-prep --dataset n)');
    const neighbour = !!process.env.NEIGHBOUR;
    const wayround = !!process.env.WAYROUND;
    const C = L.CASES[app.name];
    const f = {app: app.name, line: app.line || 'main', mode: neighbour ? 'neighbour' : wayround ? 'wayround' : 'steps', submission: C.id};
    const {page, close} = await launch(app);
    page.setDefaultTimeout(L.T);
    const errs = L.scriptErrors(page);
    const w = L.watch(page);
    const log = serverLog(app, {match: /./});
    try {
        // 1
        await signIn(page, 'admin');
        if (wayround) {
            const prev = JSON.parse(fs.readFileSync(require('path').join(require('../../../probe').outDir(), `walk${process.env.PROBE_RUN ? '-' + process.env.PROBE_RUN : ''}-${app.name}.json`), 'utf8'));
            f.copy = prev.copy;
            const wr = (f.wayRound = {});
            const {WorkflowPage} = require('../../../pages/WorkflowPage.js');
            const wf = new WorkflowPage(page, app.contextPath, {labels: {publicationGroup: app.name === 'ops' ? 'Preprint' : 'Publication'}});
            wr.contributorsOpened = await L.openPage(wf, page, f.copy, 'Contributors');
            const dlg = await L.openContributorEdit(page, wf, C.contributor);
            wr.rowsBefore = await L.affiliationRows(dlg);
            const idx = wr.rowsBefore.findIndex((r) => /required/.test(r));
            wr.deleteConfirm = await L.deleteRow(page, dlg, idx < 0 ? 0 : idx);
            wr.rowsAfter = await L.affiliationRows(dlg);
            wr.save = await L.saveContributor(page, dlg);
            wr.storedAfter = sql(app, `SELECT count(*) FROM submissions su JOIN authors a ON a.publication_id = su.current_publication_id JOIN author_affiliations aa ON aa.author_id = a.author_id WHERE su.submission_id = ${f.copy} AND a.seq = 0`);
            await L.openNative(app, page);
            const again = await L.exportById(app, page, f.copy, C.title);
            wr.exportAgain = {tabs: again.res.tabs, panel: L.flat(again.res.panel, 400), downloaded: !!again.xml, affiliations: L.affiliationsInFile(again.xml)};
            console.log(`[wayround] ${app.name}: rows ${JSON.stringify(wr.rowsBefore)}; confirm ${wr.deleteConfirm}; save ${JSON.stringify(wr.save)}; first contributor's rows now ${wr.storedAfter}; export again downloaded ${!!again.xml}`);
            return;
        }
        // 2
        await L.openNative(app, page);
        // 3 (and the control)
        let from = log.mark();
        const orig = await L.exportById(app, page, C.id, C.title);
        f.step3 = {listed: orig.listed, tabs: orig.res.tabs, panel: orig.res.panel, downloaded: !!orig.xml, affiliations: L.affiliationsInFile(orig.xml), log: logLines(log.since(from))};
        if (neighbour) {
            const s = L.stable(orig.xml);
            f.neighbour = {sha1: s ? crypto.createHash('sha1').update(s).digest('hex') : null, bytes: orig.xml ? orig.xml.length : null};
            if (orig.xml) fs.writeFileSync(outFile(`neighbour-sub${C.id}.xml`), orig.xml);
            console.log(`[neighbour] ${app.name} ${f.line}: downloaded ${!!orig.xml}; sha1 ${f.neighbour.sha1}; ${JSON.stringify(f.step3.affiliations)}`);
            return;
        }
        if (!orig.xml) throw new Error('step 3: no file offered for the dataset submission');
        // 4
        const b = L.blankFirstAffiliation(orig.xml);
        f.step4 = {before: b.before, after: b.after};
        const file = outFile(`blank-affiliation-sub${C.id}.xml`);
        fs.writeFileSync(file, b.xml);
        // 5
        from = log.mark();
        const imp = await L.importFile(page, file);
        f.step5 = {uploaded: imp.uploaded, tabs: imp.tabs, panel: imp.panel, log: logLines(log.since(from))};
        f.step5screen = await L.snap(page, 'import-results');
        const m = /"(\d+)" - "/.exec(imp.panel || '') || /\b(\d+)\b[^\n]*?Traditions|ID[: ]+(\d+)/.exec(imp.panel || '');
        f.copy = m ? Number(m[1] || m[2]) : null;
        if (!f.copy) {
            const ids = sql(app, `SELECT max(submission_id) FROM submissions`);
            f.copy = Number(ids) > C.id ? Number(ids) : null;
            f.copyFrom = 'the highest submission id (the results named none)';
        }
        if (!f.copy) throw new Error('step 5: no copy');
        f.storedAffiliations = sql(app, `SELECT a.seq || ' ' || COALESCE(aa.ror, 'no ROR') || ' [' || COALESCE((SELECT string_agg(s.locale || '=' || quote_literal(s.setting_value), ', ' ORDER BY s.locale) FROM author_affiliation_settings s WHERE s.author_affiliation_id = aa.author_affiliation_id), 'no name rows') || ']' FROM submissions su JOIN authors a ON a.publication_id = su.current_publication_id JOIN author_affiliations aa ON aa.author_id = a.author_id WHERE su.submission_id = ${f.copy} ORDER BY a.seq, aa.author_affiliation_id`).split('\n').filter(Boolean);
        // 6
        await L.openNative(app, page);
        from = log.mark();
        const ex = await L.exportById(app, page, f.copy, C.title);
        f.step6 = {listed: ex.listed, tabs: ex.res.tabs, panel: ex.res.panel, downloaded: !!ex.xml, affiliations: L.affiliationsInFile(ex.xml), log: logLines(log.since(from))};
        f.step6screen = await L.snap(page, 'export-copy');
        if (ex.xml) fs.writeFileSync(outFile(`copy-sub${f.copy}.xml`), ex.xml);
        console.log(`[walk] ${app.name} ${f.line}: copy ${f.copy}; stored ${JSON.stringify(f.storedAffiliations.slice(0, 2))}; export downloaded ${!!ex.xml}; panel ${L.flat(ex.res.panel, 200)}`);
    } catch (e) {
        f.error = L.flat(e.message, 400);
        console.log(`[walk] ${app.name} ERROR ${f.error}`);
    } finally {
        f.responses = w.seen;
        f.scriptErrors = errs;
        record(neighbour ? 'neighbour' : wayround ? 'wayround' : 'walk', f);
        await close();
    }
});
