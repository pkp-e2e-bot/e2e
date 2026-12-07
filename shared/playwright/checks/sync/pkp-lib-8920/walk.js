// pkp-lib#8920 refresh (issue reporter ir1207a, 2026-12-07): the kept walk of
// docs/issues/2026-10-22-pkp-lib-8920.md, on PKP's default test dataset (a dataset fleet), through
// the screens. metadata-changed.js beside it is the sync's first reproduction (scratch contexts,
// CLI import); this one takes the report's Steps.
//
//   EDIT (OJS, OPS): rvaca turns ORCID on (Member Sandbox, request log "All"); the contributor's
//     verified iD as the SQL of the Steps (VerifyIdentityWithOrcid::setIdentityData()); dbarnes
//     publishes submission 5 into "Vol. 1 No. 2 (2014)" (OPS: posts preprint 1); then
//     "Title & Abstract" › Title "Brindlemoor forest trees u04ir7a" › "Save"; the page loads that
//     run the background jobs; what the ORCID stand-in received after the save; the search for
//     "Brindlemoor" signed out. OMP has no ORCID deposit: not driven.
//   IMPORT (OJS, OMP, OPS): rvaca exports submission 17 (OMP book 5) on Tools › Native XML,
//     downloads the file, sets its English title to "Velmorak coliforms u04ir7a", imports it on the
//     "Import" tab; the page loads that run the jobs; the search for "Velmorak" signed out; the
//     imported item's page.
//   NEIGHBOUR=1 (alone, for the fix trial): the verified iD on the unpublished submission 5 (OPS
//     preprint 1; OMP book 4, search only), its title saved with "Quennelby …": nothing may reach
//     ORCID and the search for "Quennelby" must find nothing.
//
// ORCID is a local stand-in (orcid-stub.js): the fleet config's [proxy] lines point at it for the
// walk (put back at the end), and the fleet's server must trust its CA, so restart the dataset
// server with PHP_INI_SCAN_DIR after every reset (the reset leaves a running server as it is):
//   STUB=.reports/issues/<agent>/orcid-stub
//   node shared/playwright/checks/sync/pkp-lib-8920/orcid-stub.js --init --dir $STUB
//   npm run fleet-prep -- --feature <f> --dataset <n> --reset
//   npm run probe-servers -- --stop --dataset <n> && PHP_INI_SCAN_DIR=:$PWD/$STUB/php npm run probe-servers -- --start --dataset <n>
//   STUB_DIR=$STUB PROBE_FEATURE=<f> PROBE_AGENT=<id> node bin/probe.js <ojs|omp|ops|all> shared/playwright/checks/sync/pkp-lib-8920/walk.js
// PKP_E2E_LINE=stable-3_5_0 in front of each for 3.5 (with a PROBE_RUN). PART=edit|import narrows.
//
// Reads fixed when, on main: edit.stubAfterSave holds one PUT …/work/<put-code> with the new title
// (3.5 shows the same) and edit.searchNew.found is true; import.searchAfter.found is true. At the
// main tips: edit.stubAfterSave empty, edit.searchNew.found false, import.searchAfter.found false.
// Facts: walk-<line>[-neighbour]-<app>.json and one screen record per step in the agent folder.
const fs = require('fs');
const path = require('path');
const {forEachApp, launch, signIn, signOut, screen, record, idle, sql, serverLog, outFile} = require('../../../probe');
const L = require('./lib');

const REPO = path.resolve(__dirname, '../../../../..');
const STUB_DIR = path.resolve(REPO, process.env.STUB_DIR || '.reports/issues/ir1207a/orcid-stub');
const PART = (process.env.PART || 'all').toLowerCase();
const NEIGHBOUR = process.env.NEIGHBOUR === '1';
const EDIT_TITLE = 'Brindlemoor forest trees u04ir7a';
const NB_TITLE = 'Quennelby forest trees u04ir7a';
const IMPORT_TITLE = 'Velmorak coliforms u04ir7a';
const PORTS = {main: {ojs: 8771, ops: 8772, omp: 8773}, 'stable-3_5_0': {ojs: 8774, ops: 8775, omp: 8776}};

forEachApp(async (app) => {
    const line = app.line || 'main';
    const name = `walk-${line}${NEIGHBOUR ? '-neighbour' : ''}`;
    const facts = {app: app.name, line, dataset: app.dataset, run: process.env.PROBE_RUN || null, phpIniScanDir: process.env.PHP_INI_SCAN_DIR || null};
    const fact = (k, v) => { facts[k] = v; record(name, facts); console.log(`[8920 ${line} ${app.name}] ${k}:`, JSON.stringify(v).slice(0, 1200)); };
    const rec = (n, data) => record(`${name}-${n}`, data);
    rec.prefix = `${name}-`;
    const configFile = path.isAbsolute(app.configFile) ? app.configFile : path.join(REPO, app.configFile);
    const orcidCapable = app.name !== 'omp';
    const stub = await L.startStub({dir: STUB_DIR, port: PORTS[line][app.name], name: `${process.env.PROBE_RUN || 'r'}-${name}-${app.name}`});
    const restore = L.pointProxy(configFile, stub.proxyUrl);
    const orcidLog = L.orcidLogFile(configFile);
    const errLog = serverLog(app);
    const fromErr = errLog.mark();
    const {page, close} = await launch(app);
    const since = (n) => stub.requests().slice(n).filter((r) => r.method !== 'CONNECT');
    try {
        const doEdit = (PART === 'all' || PART === 'edit') && (orcidCapable || NEIGHBOUR);
        if (doEdit) {
            const s = L.EDIT[app.name];
            const out = {sid: s.sid, title: s.title};
            if (orcidCapable) {
                await signIn(page, 'rvaca', {contextPath: app.contextPath});
                out.settings = await L.setOrcidMember(page, app, rec);
                out.verifiedOrcid = L.seedVerifiedOrcid(app, s.sid, s.email);
            }
            await signIn(page, 'dbarnes', {contextPath: app.contextPath});
            if (!NEIGHBOUR) {
                const n0 = stub.requests().length;
                out.publish = await L.publishOnScreen(page, app, s.sid, rec);
                out.publication = sql(app, `select publication_id, status from publications where submission_id=${s.sid} order by 1`).split('\n');
                out.jobsAfterPublish = await L.letJobsRun(page, app);
                out.stubAfterPublish = since(n0);
                if (orcidCapable) out.orcidAfterPublish = L.orcidRows(app, s.sid, s.email).filter((l) => /PutCode/i.test(l));
                fact('edit', out);
            }
            const n1 = stub.requests().length;
            const m1 = L.marks(app);
            const fromOrcid = orcidLog.mark();
            out.save = await L.editTitle(page, app, s.sid, NEIGHBOUR ? NB_TITLE : EDIT_TITLE, rec, NEIGHBOUR ? '04nb' : '04');
            out.jobsAfterSave = await L.letJobsRun(page, app);
            out.stubAfterSave = since(n1);
            out.orcidLogAfterSave = orcidLog.since(fromOrcid);
            out.failedJobsAfterSave = L.failedSince(app, m1);
            out.indexAfterSave = L.indexRows(app, s.sid);
            await signOut(page).catch(() => {});
            const word = (NEIGHBOUR ? NB_TITLE : EDIT_TITLE).split(' ')[0];
            out.searchNew = await L.search(page, app, word, s.sid, rec, NEIGHBOUR ? '05nb-search' : '05-search');
            fact(NEIGHBOUR ? 'neighbour' : 'edit', out);
        }

        if (!NEIGHBOUR && (PART === 'all' || PART === 'import')) {
            const s = L.IMPORT[app.name];
            const out = {sid: s.sid, title: s.title};
            const {NativeXmlPage} = require(path.join(REPO, 'shared/playwright/pages/ImportExportPages.js'));
            await signIn(page, 'rvaca', {contextPath: app.contextPath});
            const native = new NativeXmlPage(page, app.contextPath, L.NATIVE[app.name]);
            await native.goto();
            await native.openExportTab();
            rec('06-export-tab', await screen(page));
            await native.list.box(s.title).check();
            const panel = await native.list.pressExport(native);
            await panel.getByText(/completed successfully|process failed/).first().waitFor({timeout: 60_000}).catch(() => {});
            rec('06-exported', await screen(page));
            out.exportResult = L.flat(await panel.innerText().catch(() => ''), 300);
            const file = await native.download(panel);
            out.exportFile = file.name;
            const xml = file.text.replace(/(<title locale="en">)[^<]*(<\/title>)/g, `$1${IMPORT_TITLE}$2`);
            out.titlesInFile = (xml.match(/<title locale="[^"]+">[^<]*<\/title>/g) || []).slice(0, 4);
            const importFile = outFile(`import-${line}.xml`);
            fs.writeFileSync(importFile, xml);
            const maxSub = Number(sql(app, 'select coalesce(max(submission_id),0) from submissions').trim());
            await native.openTab('Import');
            await native.upload(path.resolve(importFile));
            rec('07-import-tab', await screen(page));
            const results = await native.pressImport();
            out.importResult = L.flat(await results.innerText().catch(() => ''), 400);
            rec('07-imported', await screen(page));
            const newId = Number(sql(app, `select coalesce(max(submission_id),0) from submissions where submission_id > ${maxSub}`).trim());
            out.imported = {submissionId: newId, publication: sql(app, `select publication_id, status, date_published from publications where submission_id=${newId}`)};
            out.jobsAfterImport = await L.letJobsRun(page, app);
            out.indexAfterImport = L.indexRows(app, newId);
            await signOut(page).catch(() => {});
            out.searchAfter = await L.search(page, app, IMPORT_TITLE.split(' ')[0], newId, rec, '08-search');
            const view = await page.goto(app.url(`/index.php/${app.contextPath}/${L.VIEW[app.name]}/${newId}`));
            await idle(page);
            out.importedPage = {status: view ? view.status() : null, title: await page.title()};
            rec('08-imported-page', await screen(page));
            fact('import', out);
        }
        fact('serverErrors', errLog.since(fromErr).map((l) => L.flat(l, 300)));
    } catch (e) {
        fact('error', L.flat(e.stack || e.message, 900));
    } finally {
        restore();
        fact('configRestored', true);
        await stub.close().catch(() => {});
        await close();
    }
});
