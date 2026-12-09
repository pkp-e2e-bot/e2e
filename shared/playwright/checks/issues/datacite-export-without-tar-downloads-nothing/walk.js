// Kept walk of issue report docs/issues/pkp-lib-13170-datacite-export-without-tar-downloads-nothing.md
// (pkp/pkp-lib#13170): on a DataCite journal whose config.inc.php leaves `[cli] tar` empty, "Export DOIs"
// says "Items successfully exported" and downloads nothing. PKP's default test dataset
// (docs/process/dataset.md), OJS only (OMP and OPS ship no DataCite plugin). Mutates the dataset and the
// fleet's config file: reset the fleet before each run (the reset writes the config afresh).
//
// WALK=steps (default)  `[cli] tar` empty; the report's Steps 1-6 as `dbarnes`: 1-3 DOIs Setup, the DataCite
//                       plugin, Registration; 4 "Assign DOIs" on submissions 1 and 17; 5 "Export DOIs" on 17;
//                       6 "Export DOIs" on 1 and 17.
// WALK=nb               the neighbour a fix must leave alone: `[cli] tar = /bin/tar`, the same Steps 1-6; each
//                       download is saved and listed (the archive's members, names, owner).
// WALK=issue            the other caller (an issue's export): `[cli] tar` empty; Step 1 with "Issues" ticked
//                       too, 2-3, then on the "Issues" tab "Assign DOIs" and "Export DOIs" on Vol. 1 No. 2.
// Every step records what it finds (the export's response, the downloads, the notices, page errors, the
// server log) and never throws.
//
// Run (feature and dataset from the fleet file; PROBE_RUN keeps each run's records apart):
//   npm run fleet-prep -- --feature issues-lr14 --apps ojs --dataset 6 --reset
//   PROBE_FEATURE=issues-lr14 PROBE_AGENT=lr14 bin/app-lock.sh shared ojs -- \
//     node bin/probe.js ojs shared/playwright/checks/issues/datacite-export-without-tar-downloads-nothing/walk.js
//   3.5: PKP_E2E_LINE=stable-3_5_0 in front of both, feature issues-lr14-3_5, PROBE_RUN=r35.
// The test installs cannot fetch DataCite's schema, so no export finishes on screen: export.php beside this
// script runs exportAsDownload() with validation off and lists the file it returns.
// No assertions: the script records, the report reads the records.
const fs = require('fs');
const path = require('path');
const {expect} = require('@playwright/test');
const {forEachApp, launch, signIn, screen, shot, record, idle, sql, serverLog, outFile} = require('../../../probe');
const {T, sleep, flat, noticeRecorder, notices, stepper, setTar, listArchive} = require('./lib');

const WALK = process.env.WALK || 'steps';

forEachApp(async (app) => {
    if (app.name !== 'ojs') {
        console.log(`${app.name}: no DataCite plugin, nothing to walk`);
        return;
    }
    const name = `walk-${WALK}`;
    const out = {app: app.name, line: app.line || 'main', walk: WALK, steps: {}};
    out.tar = setTar(app, WALK === 'nb' ? '/bin/tar' : '');
    const {DoiSettings, DoisPage} = require('../../../pages/DoisPages.js');
    const {page, close} = await launch(app);
    await noticeRecorder(page);
    const {step} = stepper(app, page, name, out);
    const downloads = [];
    page.on('download', (d) => downloads.push(d));
    const dois = (type) => sql(app, type === 'issue'
        ? "select i.issue_id || ':' || coalesce(d.doi, '-') || '|status:' || coalesce(d.status::text, '-') from issues i left join dois d on d.doi_id = i.doi_id where i.published = 1 order by 1"
        : "select s.submission_id || ':' || coalesce(d.doi, '-') || '|status:' || coalesce(d.status::text, '-') from submissions s join publications p on p.publication_id = s.current_publication_id left join dois d on d.doi_id = p.doi_id where p.status = 3 order by 1").split('\n').filter(Boolean);
    const tempFiles = () => sql(app, "select coalesce(string_agg(file_id || ':' || original_file_name, '; ' order by file_id), '(none)') from temporary_files where original_file_name like 'datacite-%'");
    try {
        await signIn(page, 'dbarnes');
        const settings = new DoiSettings(page, app.contextPath);
        const list = new DoisPage(page, app.contextPath);

        // 1-3: DOIs Setup, the DataCite plugin, Registration
        await step('1-setup', async () => {
            await settings.goto('Setup');
            await idle(page);
            const kinds = await settings.kinds();
            await settings.prefixBox().fill('10.1234');
            if (WALK === 'issue') {
                const issueKind = kinds.find((k) => /^issues/i.test(k.label));
                if (issueKind && !issueKind.checked) await settings.kindBox(issueKind.label).check();
            }
            const r = await settings.pressSave(settings.setup);
            await idle(page);
            return {kinds, save: r.status(),
                stored: sql(app, "select string_agg(setting_name || '=' || setting_value, '; ') from journal_settings where setting_name in ('doiPrefix', 'enabledDoiTypes', 'enableDois')")};
        });
        await step('2-plugin', async () => {
            await settings.gotoPlugins('dataciteplugin');
            const was = await settings.pluginBox('dataciteplugin').isChecked();
            if (!was) await settings.setPluginEnabled('dataciteplugin', true);
            return {was, now: await settings.pluginBox('dataciteplugin').isChecked()};
        });
        await step('3-registration', async () => {
            await settings.goto('Registration');
            await idle(page);
            await settings.chooseAgency('DataCite');
            await idle(page);
            await settings.field('username').fill('lr14x.user');
            await settings.field('password').fill('lr14x-pass');
            await settings.testingBox('Use the DataCite test system').check();
            await settings.field('testUsername').fill('lr14x.test');
            await settings.field('testPassword').fill('lr14x-testpass');
            await settings.field('testDOIPrefix').fill('10.5072');
            const r = await settings.pressSave(settings.registration);
            await idle(page);
            return {save: r.status(),
                stored: sql(app, "select string_agg(setting_name || '=' || setting_value, '; ') from journal_settings where setting_name = 'registrationAgency'")};
        });

        const type = WALK === 'issue' ? 'issue' : 'submission';
        const bulk = async (ids, label) => {
            await list.goto();
            await idle(page);
            if (type === 'issue') await list.openTab('Issues');
            for (const id of ids) await expect(list.row(id, type)).toBeVisible({timeout: T});
            await list.tick(ids, type);
            const dlg = await list.chooseBulkAction(label);
            return {dlg, question: flat(await dlg.innerText())};
        };
        const assign = (id, ids) => step(id, async () => {
            const {dlg, question} = await bulk(ids, 'Assign DOIs');
            const acted = page.waitForResponse((r) => /\/api\/v1\/dois\//.test(r.url()) && r.request().method() !== 'GET', {timeout: T});
            await dlg.getByRole('button', {name: 'Assign DOIs', exact: true}).click();
            const r = await acted;
            await sleep(1500);
            await idle(page);
            return {question, status: r.status(), body: flat(await r.text().catch(() => ''), 300), notices: await notices(page), dois: dois(type)};
        });
        const exportDois = (id, ids) => step(id, async () => {
            const {dlg, question} = await bulk(ids, 'Export DOIs');
            const l0 = serverLog(app).mark();
            const d0 = downloads.length;
            const fetches = [];
            const onResp = (r) => { if (/\/api\/v1\/dois\/exports\//.test(r.url())) fetches.push({url: r.url().replace(/^https?:\/\/[^/]+/, ''), status: r.status()}); };
            const onReq = (r) => { if (/\/api\/v1\/dois\/exports\//.test(r.url())) fetches.push({requested: r.url().replace(/^https?:\/\/[^/]+/, '')}); };
            page.on('response', onResp);
            page.on('request', onReq);
            const acted = page.waitForResponse((r) => /\/api\/v1\/dois\/(submissions|issues)\/export/.test(r.url()), {timeout: T});
            await dlg.getByRole('button', {name: 'Export DOIs', exact: true}).click();
            const r = await acted;
            const body = flat(await r.text().catch(() => ''), 500);
            await sleep(4000);
            await idle(page);
            page.off('response', onResp);
            page.off('request', onReq);
            const got = [];
            for (const d of downloads.slice(d0)) {
                const e = {suggested: d.suggestedFilename(), url: d.url().replace(/^https?:\/\/[^/]+/, ''), failure: await d.failure().catch((x) => flat(x.message))};
                if (!e.failure) {
                    const f = outFile(`${name}-${id}-${d.suggestedFilename()}`);
                    await d.saveAs(f).catch(() => {});
                    if (fs.existsSync(f)) { e.saved = path.basename(f); e.bytes = fs.statSync(f).size; e.members = listArchive(f); }
                }
                got.push(e);
            }
            const after = await screen(page);
            await shot(page, `${name}-${id}`);
            return {question, status: r.status(), body, downloads: got, exportFetches: fetches,
                dialogAfter: after.text ? flat(after.text.dialog, 300) : null, notices: await notices(page),
                serverLogExport: serverLog(app).since(l0).slice(0, 8), temporaryFiles: tempFiles()};
        });

        if (WALK === 'issue') {
            await assign('4i-assign-issue', [1]);
            await exportDois('5i-export-issue', [1]);
            return;
        }
        // 4: DOIs for the two published articles
        await assign('4-assign', [1, 17]);
        // 5: one article
        await exportDois('5-export-one', [17]);
        // 6: two articles
        await exportDois('6-export-two', [1, 17]);
    } finally {
        record(name, out);
        await close();
    }
});
