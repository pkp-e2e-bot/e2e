// Issue report pkp-lib-13436 (docs/issues/pkp-lib-13436-upgrade-funders-wrong-organisation.md): the
// upgrade to 3.6 (`main`) moves the Funding plugin's funders to ROR records as if each Funder Registry
// ID had one ROR and each ROR one Funder Registry ID. A funder whose ID has two RORs gets whichever row
// the read stopped at, and two funders of one organisation become two copies of it. The Steps, per app:
//   precondition: the stable-3_5_0 default dataset install (the 3.5 dataset fleet), the Funding plugin
//     enabled for publicknowledge, three funders on OJS submission 5 / OMP 4 / OPS 1 (lib.js FUNDERS.walk)
//     and none elsewhere. The test install reaches neither the Plugin Gallery nor Crossref, so this is
//     written as the plugin writes it (lib.js plantFundingPlugin), in a scratch copy of the 3.5 database;
//   1. the code replaced with the line's checkout (main), the 3.5 install's config.inc.php kept (a config
//      of the walk's own: the 3.5 one pointed at the scratch copy). On PostgreSQL the step needs the
//      one-argument fix of pkp-e2e#1187 (upgrade-funding-plugin-postgresql-fails/fix.diff) applied,
//      or it stops before writing a funder: the walk records whether the checkout has it;
//   2. php tools/upgrade.php upgrade;
//   3. the site opened and dbarnes signed in on a server of the walk's own; the submission's
//      Publication › "Funding", its "Funders" list.
// IR_MODE=alone is the control: the Indonesian funder alone, the same upgrade (the read stops at the
// file's first row for it). IR_MODE=nb is the fix trial's neighbour, which runs alone: two funders with
// one ROR each, which must migrate to those RORs with their grants, fix in and out.
//
// Before each run reset the 3.5 fleet (its database is the copy's template; this script only reads it):
//   PKP_E2E_LINE=stable-3_5_0 npm run fleet-prep -- --feature issues-lr1209d-3_5 --dataset 6 --reset
// The walk on main needs the code changed (the pkp-e2e#1187 fix), so it runs under the exclusive lock:
//   bin/app-lock.sh exclusive ojs,omp,ops -- bash -c 'node bin/try-fix.js apply \
//     shared/playwright/checks/issues/upgrade-funding-plugin-postgresql-fails/fix.diff ojs omp ops && \
//     PROBE_FEATURE=issues-lr1209d PROBE_AGENT=lr1209d node bin/probe.js all \
//     shared/playwright/checks/issues/upgrade-funders-wrong-organisation/walk.js; node bin/try-fix.js revert …'
// The fix trial: this folder's fix.diff (it carries the same argument) with PROBE_RUN=fix (walk) and
// nb-in (IR_MODE=nb); nb-out is IR_MODE=nb with the pkp-e2e#1187 fix alone. harness.md "Trying a fix".
// On the 3.5 line (PKP_E2E_LINE=stable-3_5_0 PROBE_FEATURE=issues-lr1209d-3_5 PROBE_RUN=r35) step 2
// runs the 3.5 code's own upgrade tool on the 3.5 database: there is no 3.6 step to reach.
// Records: <mode>[-<run>]-<app>, screens and the upgrade logs in the agent folder.
const fs = require('fs');
const path = require('path');
const {forEachApp, launch, signIn, idle, screen, shot, record, outFile} = require('../../../probe');
const L = require('./lib');

const MODE = ['alone', 'nb'].includes(process.env.IR_MODE) ? process.env.IR_MODE : 'walk';
const RUN = process.env.PROBE_RUN || 'main';
const MIGRATION = 'lib/pkp/classes/migration/upgrade/v3_6_0/I12392_Funders.php';
const CONTEXT = {
    ojs: {settingsTable: 'journal_settings', settingsKey: 'journal_id', table: 'journals', heading: 'Publication: Funding'},
    omp: {settingsTable: 'press_settings', settingsKey: 'press_id', table: 'presses', heading: 'Publication: Funding'},
    ops: {settingsTable: 'server_settings', settingsKey: 'server_id', table: 'servers', heading: 'Preprint: Funding'},
};
const log = (...a) => console.log('[lr1209d]', new Date().toISOString().slice(11, 19), ...a);

/** What the checkout's migration holds: the pkp-e2e#1187 argument, the pkp-lib#13917 change. */
function codeState(root) {
    const file = path.join(root, MIGRATION);
    if (!fs.existsSync(file)) return {migrationPresent: false};
    const text = fs.readFileSync(file, 'utf8');
    return {migrationPresent: true, insertGetIdKeyed: /\],\s*'funder_id'\)/.test(text), manyToManyHandled: /rorCandidates/.test(text)};
}

/** Step 3: the site opened, dbarnes signed in, the submission's workflow and its "Funding" entry. */
async function step3(app, scratch, submissionId, label) {
    const out = {};
    const b = await launch(app);
    const page = b.page;
    try {
        const resp = await page.goto(`${scratch.baseURL}/index.php/${app.contextPath}`).catch((e) => ({error: e.message}));
        await idle(page).catch(() => {});
        out.home = {status: resp && typeof resp.status === 'function' ? resp.status() : resp && resp.error, url: page.url(), title: await page.title()};
        try {
            await signIn(page, 'dbarnes', {origin: scratch.baseURL, contextPath: app.contextPath});
            await idle(page).catch(() => {});
            out.signedIn = {url: page.url(), title: await page.title()};
        } catch (e) {
            out.signedIn = {error: L.flat(e.message, 300), url: page.url(), body: L.flat(await page.locator('body').innerText().catch(() => ''), 400)};
            record(`${label}-signin`, await screen(page).catch((err) => ({error: err.message})));
            await shot(page, `${label}-signin`);
            return out;
        }
        const wf = await page.goto(`${scratch.baseURL}/index.php/${app.contextPath}/en/dashboard/editorial?workflowSubmissionId=${submissionId}`).catch((e) => ({error: e.message}));
        out.workflowStatus = wf && typeof wf.status === 'function' ? wf.status() : wf && wf.error;
        await page.getByRole('link', {name: 'Publication', exact: true}).first().waitFor({timeout: 30_000}).catch(() => {});
        await idle(page).catch(() => {});
        const funding = page.getByRole('link', {name: 'Funding', exact: true});
        out.fundingEntry = await funding.count();
        if (out.fundingEntry === 0) {
            const pubLink = page.getByRole('link', {name: 'Publication', exact: true}).first();
            if (await pubLink.count()) {
                await pubLink.click().catch(() => {});
                await idle(page).catch(() => {});
                out.fundingEntry = await funding.count();
            }
        }
        if (out.fundingEntry > 0) {
            await funding.first().click();
            await page.getByRole('heading', {name: CONTEXT[app.name].heading}).waitFor({timeout: 30_000}).catch(() => {});
            await idle(page).catch(() => {});
            const table = page.getByRole('table', {name: 'Funders', exact: true});
            await table.locator('tbody tr').first().waitFor({timeout: 15_000}).catch(() => {});
            if (await table.count()) {
                out.fundersTable = L.flat(await table.innerText(), 1200);
                out.fundersRows = (await table.locator('tbody tr').allInnerTexts()).map((t) => L.flat(t, 300));
            } else {
                out.fundersTable = null;
            }
        }
        record(`${label}-workflow`, await screen(page).catch((e) => ({error: e.message})));
        await shot(page, `${label}-workflow`);
        return out;
    } finally {
        await b.close();
    }
}

forEachApp(async (app) => {
    const root = path.resolve(L.REPO, app.root);
    const line = app.line || 'main';
    const src = L.source35(app.name);
    const port = Number(new URL(app.baseURL).port) + 33;
    const dir = outFile(`scratch-${MODE}`);
    const scratch = {
        db: `${src.db}_lr1209d`,
        dir,
        filesDir: path.join(dir, 'files'),
        cacheDir: path.join(dir, 'cache'),
        configFile: path.join(dir, 'config.inc.php'),
        serverLog: path.join(dir, 'server.log'),
        port,
        baseURL: `http://127.0.0.1:${port}`,
    };
    const ctx = CONTEXT[app.name];
    const submissionId = L.SUBMISSION[app.name];
    const result = {
        app: app.name,
        mode: MODE,
        run: RUN,
        line,
        code: {root: app.root, ...codeState(root)},
        source: {db: src.db, version: src.version},
        scratch: {db: scratch.db, baseURL: scratch.baseURL, config: path.relative(L.REPO, scratch.configFile)},
        funders: L.FUNDERS[MODE],
    };
    log(app.name, MODE, RUN, 'copy', src.db, '→', scratch.db);
    L.scratchCopy(src, scratch);
    const contextId = Number(L.psql(src, scratch.db, `SELECT ${ctx.settingsKey} FROM ${ctx.table} WHERE path = '${app.contextPath}'`)[0][0]);
    result.submission = {id: submissionId, title: (L.psql(src, scratch.db, `SELECT setting_value FROM publication_settings ps JOIN submissions s ON s.current_publication_id = ps.publication_id WHERE s.submission_id = ${submissionId} AND ps.setting_name = 'title' AND ps.locale = 'en'`)[0] || [])[0]};
    const state = {settingsTable: ctx.settingsTable, settingsKey: ctx.settingsKey, contextId, submissionId};
    L.plantFundingPlugin(src, scratch.db, {contextId, submissionId, funders: L.FUNDERS[MODE]});
    result.before = L.dbState(src, scratch.db, state);
    L.writeConfig(src, scratch, {line});

    // Step 2
    result.upgrade = L.upgrade(root, scratch, 'upgrade');
    log(app.name, 'upgrade exit', result.upgrade.exit, result.upgrade.errorLine || result.upgrade.successLine || '');
    result.after = L.dbState(src, scratch.db, state);
    // The ROR records the moved funders point at, as the install's own registry names them.
    const rors = (result.after.funders || []).map((r) => r[2]).filter(Boolean);
    result.rorNames = rors.length
        ? L.psql(src, scratch.db, `SELECT r.ror, s.locale, s.setting_value FROM rors r JOIN ror_settings s ON s.ror_id = r.ror_id AND s.setting_name = 'name' WHERE r.ror IN (${[...new Set(rors)].map((r) => `'${r}'`).join(',')}) ORDER BY 1, 2`)
        : [];

    // Step 3, on a server of the walk's own
    const server = await L.startServer(root, scratch);
    try {
        result.screens = await step3(app, scratch, submissionId, MODE);
    } finally {
        server.kill('SIGTERM');
    }
    result.serverErrors = L.serverErrors(scratch);
    record(MODE, result);
    L.dropScratch(src, scratch);
    log(app.name, 'done', JSON.stringify(result.screens && result.screens.fundersRows));
});
