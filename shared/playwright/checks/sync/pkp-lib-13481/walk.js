// Kept walk of docs/issues/2026-10-09-pkp-lib-13481.md (U45 A29), beside the PR review's
// upgrade-from-3_3.js (left as it is: the daily sync re-runs it). It takes the report's Steps on
// PKP's 3.3 default dataset with the checkout's code: load the 3.3 dump and files, drop the usage
// event log, write the DOI plugin's 3.3 settings and the leftover `doiPrefix` row (the Steps' SQL),
// run `php tools/upgrade.php upgrade`, then as `dbarnes` read "DOI Prefix" under Settings ›
// Distribution › "DOIs" › "Setup" and press "Assign DOIs" on the "DOIs" page for the first item.
//
//   PKP_E2E_DATASET_BRANCH=stable-3_3_0 npm run fleet-prep -- --feature <f> --dataset <n> --reset
//   PROBE_FEATURE=<f> PROBE_AGENT=<id> node bin/probe.js all \
//     shared/playwright/checks/sync/pkp-lib-13481/walk.js
//   (PKP_E2E_LINE=stable-3_5_0 in front of both for 3.5; MODE=neighbour for the neighbour cases)
//
// MODE unset: the Steps (leftover 10.9999, the plugin's prefix 10.1234).
// MODE=neighbour: the two paths a fix must leave alone, run alone: the leftover row holding the
// plugin's own prefix, and no leftover row at all (most installs).
// Beyond the Steps, and recorded only: a DOI the journal assigned on 3.3 (`pub-id::doi`
// 10.1234/existing.1 on the first published submission's publication, as 3.3's "Identifiers" tab
// stores it), to see whether the upgrade changes DOIs assigned before it.
// Each case records the upgrade's last line, the context's DOI settings, the "DOI Prefix" box, the
// DOI "Assign DOIs" gave and screen() of both pages; it throws nothing a fix could change.
const {execFileSync, spawnSync} = require('child_process');
const fs = require('fs');
const path = require('path');
const {forEachApp, launch, signIn, idle, shot, screen, record, outFile} = require('../../../probe');
const {DoiSettings, DoisPage} = require('../../../pages/DoisPages');

process.env.PKP_E2E_DATASET_BRANCH = process.env.PKP_E2E_DATASET_BRANCH || 'stable-3_3_0';
const {datasetFleet, loadDump, dropStaleUsageLogs, campaignCredentials, contextTables, query} = require('../../../dataset');

const PLUGIN_PREFIX = '10.1234';
const LEFTOVER_PREFIX = '10.9999';
const EXISTING_DOI = `${PLUGIN_PREFIX}/existing.1`;
const CASES = process.env.MODE === 'neighbour'
    ? [{name: 'leftover-same', leftover: PLUGIN_PREFIX}, {name: 'no-leftover', leftover: null}]
    : [{name: 'leftover-different', leftover: LEFTOVER_PREFIX}];

// What 3.3's "DOI" plugin settings form saves with "Articles" ("Monographs", "Preprints") ticked,
// the prefix typed and "Use default patterns." chosen: LazyLoadPlugin::setEnabled() and
// DOISettingsForm::execute(), every field of _getFormFields() (an unticked box as 0, a pattern '').
function pluginRows(appName) {
    const kinds = {ojs: ['Issue', 'Publication', 'Representation'], omp: ['Publication', 'Chapter', 'Representation', 'SubmissionFile'], ops: ['Publication', 'Representation']}[appName];
    return [
        ['enabled', '1', 'bool'],
        ...kinds.map((kind) => [`enable${kind}Doi`, kind === 'Publication' ? '1' : '0', 'bool']),
        ...(appName === 'ops' ? [['enablePublicationDoiAutoAssign', '0', 'bool']] : []),
        ['doiPrefix', PLUGIN_PREFIX, 'string'],
        ['doiSuffix', 'default', 'string'],
        ...kinds.map((kind) => [`doi${kind}SuffixPattern`, '', 'string']),
    ];
}

forEachApp(async (app) => {
    if (!app.dataset) throw new Error('this walk drives a dataset fleet: fleet-prep --dataset (see the header)');
    const fleet = datasetFleet(app.name, app.dataset);
    const root = path.resolve(fleet.root);
    const sha = execFileSync('git', ['-C', path.join(root, 'lib/pkp'), 'rev-parse', '--short=10', 'HEAD'], {encoding: 'utf8'}).trim();
    const migration = fs.readFileSync(path.join(root, 'lib/pkp/classes/migration/upgrade/v3_4_0/PKPI7014_DoiMigration.php'), 'utf8');
    const call = (migration.match(/prepareSuffixPatternsForInsert\(\$data, \$insertData\);[\s\S]{0,300}?DB::table\(\$this->getContextSettingsTable\(\)\)->(\w+)\(/) || [])[1] || '?';
    const R = {app: app.name, pkpLib: sha, call, mode: process.env.MODE || 'steps', dataset: fleet.source.replace(/^.*checkouts\//, 'checkouts/'), cases: []};

    for (const c of CASES) {
        const facts = {case: c.name, pluginPrefix: PLUGIN_PREFIX, leftoverPrefix: c.leftover};
        // Step 1: the 3.3 dataset's database and files, the usage event log removed
        loadDump(fleet, campaignCredentials(fleet));
        fs.rmSync(fleet.filesDir, {recursive: true, force: true});
        fs.cpSync(path.join(fleet.source, 'files'), fleet.filesDir, {recursive: true});
        dropStaleUsageLogs(fleet);
        fs.rmSync(fleet.cacheDir, {recursive: true, force: true});
        fs.mkdirSync(fleet.cacheDir, {recursive: true});
        const before = contextTables(fleet);
        const contextId = query(fleet, `SELECT ${before.id} FROM ${before.table} ORDER BY 1 LIMIT 1`)[0][0];
        facts.versionLoaded = query(fleet, "SELECT major || '.' || minor || '.' || revision || '.' || build FROM versions WHERE current = 1 AND product_type = 'core'")[0][0];
        // Step 2: the plugin's 3.3 settings and the leftover row
        for (const [name, value, type] of pluginRows(app.name)) {
            query(fleet, `INSERT INTO plugin_settings (plugin_name, context_id, setting_name, setting_value, setting_type) VALUES ('doipubidplugin', ${contextId}, '${name}', '${value}', '${type}')`);
        }
        if (c.leftover) {
            query(fleet, `INSERT INTO ${before.settings} (${before.id}, locale, setting_name, setting_value, setting_type) VALUES (${contextId}, '', 'doiPrefix', '${c.leftover}', 'string')`);
        }
        // beyond the Steps: a DOI assigned on 3.3
        const [existingSubmission, existingPublication] = query(fleet, 'SELECT s.submission_id, p.publication_id FROM submissions s JOIN publications p ON p.publication_id = s.current_publication_id WHERE s.status = 3 ORDER BY s.submission_id LIMIT 1')[0];
        query(fleet, `INSERT INTO publication_settings (publication_id, locale, setting_name, setting_value) VALUES (${existingPublication}, '', 'pub-id::doi', '${EXISTING_DOI}')`);

        // Step 3: the upgrade
        const run = spawnSync('php', ['tools/upgrade.php', 'upgrade'], {
            cwd: root,
            env: {...process.env, PKP_CONFIG_FILE: path.resolve(fleet.configFile)},
            encoding: 'utf8',
            maxBuffer: 64 * 1024 * 1024,
        });
        const output = `${run.stdout || ''}${run.stderr || ''}`;
        fs.writeFileSync(outFile(`upgrade-${sha}-${c.name}.log`), output);
        facts.exit = run.status;
        facts.said = ((output.match(/^(ERROR: Upgrade failed: .*|Successfully upgraded to version .*)$/m) || [])[1] || output.trim().split('\n').pop() || '').slice(0, 260);
        facts.versionAfter = query(fleet, "SELECT major || '.' || minor || '.' || revision || '.' || build FROM versions WHERE current = 1 AND product_type = 'core'")[0][0];

        if (run.status === 0) {
            const after = contextTables(fleet);
            facts.contextSettings = Object.fromEntries(
                query(fleet, `SELECT setting_name, setting_value FROM ${after.settings} WHERE ${after.id} = ${contextId} AND (setting_name LIKE 'doi%' OR setting_name IN ('enableDois', 'enabledDoiTypes', 'useDefaultDoiSuffix')) ORDER BY 1`),
            );
            facts.existingDoi = {before: EXISTING_DOI, after: (query(fleet, `SELECT d.doi FROM publications p JOIN dois d ON d.doi_id = p.doi_id WHERE p.publication_id = ${existingPublication}`)[0] || [null])[0]};
            const {page, close} = await launch(app);
            try {
                // Step 4: dbarnes, Settings › Distribution › "DOIs" › "Setup", "DOI Prefix"
                await signIn(page, 'dbarnes', {contextPath: app.contextPath});
                const settings = new DoiSettings(page, app.contextPath);
                await settings.goto('Setup');
                await idle(page);
                facts.prefixBox = await settings.prefixBox().inputValue();
                facts.enableBox = await settings.enableBox().isChecked();
                await settings.prefixBox().scrollIntoViewIfNeeded();
                facts.setupScreen = await screen(page);
                await shot(page, `doi-setup-${c.name}`);
                // Step 5: "DOIs", the first item without a DOI, "Bulk Actions" › "Assign DOIs"
                const dois = new DoisPage(page, app.contextPath);
                await dois.goto();
                const ids = await dois.rows().evaluateAll((rows) => rows.map((row) => (row.id || '').replace(/^list-item-submission-/, '')));
                const id = ids.find((x) => x && x !== String(existingSubmission));
                const response = await dois.runBulk('Assign DOIs', [id]);
                facts.assign = {submissionId: id, status: response.status()};
                facts.assign.doi = (query(fleet, `SELECT d.doi FROM dois d JOIN publications p ON p.doi_id = d.doi_id WHERE p.submission_id = ${Number(id)} ORDER BY d.doi_id DESC LIMIT 1`)[0] || [null])[0];
                await idle(page);
                facts.doisScreen = await screen(page);
                await shot(page, `dois-page-${c.name}`);
            } catch (error) {
                facts.pageError = String(error.message).split('\n')[0];
            } finally {
                await close();
            }
        }
        console.log(`[${app.name}] pkp-lib ${sha} (${call}) ${c.name}: exit ${facts.exit} · ${facts.said}${facts.contextSettings ? ` · doiPrefix=${facts.contextSettings.doiPrefix} · box "${facts.prefixBox}" · 3.3 DOI now ${facts.existingDoi.after} · assigned ${facts.assign ? facts.assign.doi : facts.pageError}` : ''}`);
        R.cases.push(facts);
    }
    record(`walk-${R.mode}`, R);
});
