// Helpers of walk.js (pkp/pkp-lib#13728). Runs nothing when required.
const fs = require('fs');
const path = require('path');
const {spawnSync, execFileSync} = require('child_process');
const {idle, sql, screen, record, shot, outFile} = require('../../../probe');

const REPO_ROOT = path.join(__dirname, '../../../../..');
/** Where the 3.4 install is kept between the 3.4 run and the runs that upgrade it. */
const STAGE_DIR = process.env.STAGE_DIR || path.join(REPO_ROOT, '.reports', 'datasets', 'pkp-lib-13728');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (t, n = 400) => (t == null ? t : String(t).replace(/\s+/g, ' ').trim().slice(0, n));
const rel = (u) => String(u).replace(/^https?:\/\/[^/]+/, '');

/** The words of the 3.4 Native XML page per app. */
const LABELS = {
    ojs: {exportTab: 'Export Articles', exportBtn: 'Export Articles'},
    omp: {exportTab: 'Export Submissions', exportBtn: 'Export Submissions'},
};

/** The fleet's files directory, from its config. */
function filesDir(app) {
    const file = path.isAbsolute(app.configFile) ? app.configFile : path.join(REPO_ROOT, app.configFile);
    const dir = (fs.readFileSync(file, 'utf8').match(/^files_dir\s*=\s*"?([^"\n]+?)"?\s*$/m) || [])[1];
    if (!dir) throw new Error(`no files_dir in ${file}`);
    return dir;
}

/** Every submission's stage, status and review rounds (`<stage>:<round>:<status>`), as the database holds them. */
function roundsState(app) {
    const rows = sql(
        app,
        `select s.submission_id, s.stage_id, s.status,
                coalesce((select string_agg(rr.stage_id || ':' || rr.round || ':' || rr.status, ',' order by rr.stage_id, rr.round)
                          from review_rounds rr where rr.submission_id = s.submission_id), '')
         from submissions s order by s.submission_id`,
    );
    return rows.split('\n').filter(Boolean).map((r) => {
        const [id, stage, status, rounds] = r.split('|');
        return {id: Number(id), stage: Number(stage), status: Number(status), rounds: rounds || ''};
    });
}

// ---------------------------------------------------------------------------
// The 3.4 screens (steps 1 to 4)
// ---------------------------------------------------------------------------

/** Step 1: Tools › "Import/Export" › "Native XML Plugin". */
async function openNativeTool(app, page) {
    await page.goto(app.url(`/index.php/${app.contextPath}/management/tools`));
    await idle(page).catch(() => {});
    await page.getByRole('link', {name: 'Native XML Plugin', exact: true}).first().click();
    await page.locator('#importExportTabs').waitFor({timeout: 20_000});
    await idle(page).catch(() => {});
}

/** Press a button of the page and wait for the results tab it adds; returns the tab's text. */
async function pressForResults(page, button) {
    const tabs = page.locator('#importExportTabs > ul > li');
    const before = await tabs.count();
    await button.click();
    for (let i = 0; i < 120 && (await tabs.count()) <= before; i++) await sleep(500);
    await idle(page).catch(() => {});
    await sleep(1000);
    const panel = page.locator('#importExportTabs [role="tabpanel"]:visible').first();
    for (let i = 0; i < 120 && !flat(await panel.innerText().catch(() => '')); i++) await sleep(500);
    return {tabs: (await tabs.allInnerTexts()).map((t) => flat(t, 60)), text: flat(await panel.innerText().catch(() => null), 1200)};
}

/** Steps 2 and 3: tick the submissions by ID on the export tab, export, download; returns the file. */
async function exportSubmissions(app, page, ids) {
    await page.locator('#importExportTabs a[href="#exportSubmissions-tab"]').click();
    const tab = page.locator('#exportSubmissions-tab');
    await tab.locator('input[name="selectedSubmissions[]"]').first().waitFor({timeout: 20_000});
    const tabName = flat(await page.locator('#importExportTabs a[href="#exportSubmissions-tab"]').innerText(), 60);
    const ticked = [];
    for (const id of ids) {
        const box = tab.locator(`input[name="selectedSubmissions[]"][value="${id}"]`);
        await box.check();
        ticked.push({id, line: flat(await box.locator('xpath=ancestor::label').innerText().catch(() => null), 160)});
    }
    const res = await pressForResults(page, tab.getByRole('button', {name: LABELS[app.name].exportBtn, exact: true}));
    const dl = page.waitForEvent('download', {timeout: 30_000});
    await page.locator('#importExportTabs [role="tabpanel"]:visible').first().getByRole('button', {name: 'Download Exported File'}).click();
    const d = await dl;
    const file = outFile(`export-${d.suggestedFilename()}`);
    await d.saveAs(file);
    const xml = fs.readFileSync(file, 'utf8');
    return {tabName, ticked, results: res, file, name: d.suggestedFilename(), stages: [...xml.matchAll(/<(?:article|monograph)\b[^>]*\bstage="([^"]+)"/g)].map((m) => m[1])};
}

/** Step 4: upload the file on the "Import" tab and press "Import"; returns the results tab's text. */
async function importFile(page, file) {
    await page.locator('#importExportTabs a[href="#import-tab"]').click();
    await idle(page).catch(() => {});
    const up = page.waitForResponse((r) => r.url().includes('uploadImportXML'), {timeout: 30_000});
    await page.locator('#importXmlForm input[type=file]').first().setInputFiles(file);
    const u = await up;
    await idle(page).catch(() => {});
    await sleep(500);
    const res = await pressForResults(page, page.locator('#importXmlForm').getByRole('button', {name: 'Import', exact: true}));
    return {uploadStatus: u.status(), ...res};
}

// ---------------------------------------------------------------------------
// Step 5: the upgrade
// ---------------------------------------------------------------------------

/** Keep the 3.4 install (database and files) and what the import made, for the runs that upgrade it. */
function saveInstall(app, imported) {
    const dir = path.join(STAGE_DIR, app.name);
    fs.rmSync(dir, {recursive: true, force: true});
    fs.mkdirSync(dir, {recursive: true});
    execFileSync('pg_dump', ['-Fc', '--no-owner', '--no-privileges', '-f', path.join(dir, 'database.dump'), app.db]);
    fs.cpSync(filesDir(app), path.join(dir, 'files'), {recursive: true});
    fs.writeFileSync(path.join(dir, 'imported.json'), JSON.stringify(imported, null, 2));
    return path.relative(REPO_ROOT, dir);
}

/** What the 3.4 run imported: [{id, stage, source}] (source: the ID of the submission it was exported from). */
function savedImport(app) {
    const file = path.join(STAGE_DIR, app.name, 'imported.json');
    if (!fs.existsSync(file)) throw new Error(`no saved 3.4 install for ${app.name} at ${path.dirname(file)}: run the import34 mode on the stable-3_4_0 fleet first`);
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/**
 * Put the kept 3.4 install into this fleet (its database and files) and run the app's own
 * upgrade on it, as an administrator does: `php tools/upgrade.php upgrade`.
 */
function loadAndUpgrade(app, name = 'upgrade') {
    const dir = path.join(STAGE_DIR, app.name);
    spawnSync('dropdb', ['--force', '--if-exists', app.db], {encoding: 'utf8'});
    execFileSync('createdb', [app.db]);
    const restore = spawnSync('pg_restore', ['--no-owner', '--no-privileges', '-d', app.db, path.join(dir, 'database.dump')], {encoding: 'utf8'});
    if (restore.status !== 0) throw new Error(`pg_restore: ${flat(restore.stderr, 600)}`);
    const files = filesDir(app);
    fs.rmSync(files, {recursive: true, force: true});
    fs.cpSync(path.join(dir, 'files'), files, {recursive: true});
    const before = roundsState(app);
    const versionBefore = sql(app, "select major || '.' || minor || '.' || revision || '.' || build from versions where current = 1 and product_type = 'core'");
    const r = spawnSync('php', ['tools/upgrade.php', 'upgrade'], {
        cwd: app.root,
        env: {...process.env, PKP_CONFIG_FILE: path.isAbsolute(app.configFile) ? app.configFile : path.join(REPO_ROOT, app.configFile)},
        encoding: 'utf8',
        timeout: 900_000,
        maxBuffer: 64 * 1024 * 1024,
    });
    const output = `${r.stdout || ''}${r.stderr || ''}`;
    fs.writeFileSync(outFile(`${name}.log`), output);
    const lines = output.split('\n');
    return {
        exit: r.status,
        versionBefore,
        versionAfter: sql(app, "select major || '.' || minor || '.' || revision || '.' || build from versions where current = 1 and product_type = 'core'"),
        result: lines.filter((l) => /Successfully upgraded|Upgrade failed|ERROR/.test(l)).map((l) => flat(l, 200)),
        warnings: lines.filter((l) => /PHP (Warning|Fatal)|Exception/.test(l)).map((l) => flat(l, 300)).slice(0, 10),
        roundsBefore: before,
        roundsAfter: roundsState(app),
    };
}

// ---------------------------------------------------------------------------
// The upgraded install's screens (steps 6 and 7)
// ---------------------------------------------------------------------------

/** Step 6: the Dashboard's "Active submissions" view; the row of a submission ID. */
async function dashboardRow(app, page, id) {
    await page.goto(app.url(`/index.php/${app.contextPath}/en/dashboard/editorial?currentViewId=active`));
    await idle(page).catch(() => {});
    await page.locator('main table tbody tr').first().waitFor({timeout: 30_000}).catch(() => {});
    await sleep(800);
    const rows = page.locator('main table tbody tr');
    const ids = await rows.evaluateAll((rs) => rs.map((r) => (r.querySelector('td, th') || r).innerText.trim()));
    const i = ids.indexOf(String(id));
    const row = rows.nth(Math.max(i, 0));
    return {
        row,
        found: i >= 0 ? 1 : 0,
        heading: flat(await page.locator('main h1, main h2').first().innerText().catch(() => null), 80),
        ids,
        columns: (await page.locator('main table thead th').allInnerTexts().catch(() => [])).map((x) => flat(x, 60)),
        cells: i >= 0 ? (await row.locator('td, th').allInnerTexts()).map((x) => flat(x, 160)) : [],
    };
}

/**
 * Step 7: press "View" on the row and read what opens: the window's text, the answers of the
 * submission's own API requests, and the server log's lines since the press.
 */
async function pressView(app, page, row, id, name, serverLog) {
    const answers = [];
    const onResponse = async (r) => {
        const u = rel(r.url());
        if (!new RegExp(`/submissions/${id}(\\b|/|\\?|$)`).test(u) && r.status() < 400) return;
        if (!/\/api\/v1\//.test(u)) return;
        answers.push({method: r.request().method(), url: u.slice(0, 160), status: r.status(), body: r.status() >= 400 ? flat(await r.text().catch(() => ''), 500) : undefined});
    };
    page.on('response', onResponse);
    const log = serverLog(app);
    const from = log.mark();
    await row.first().getByRole('button', {name: 'View', exact: true}).or(row.first().getByRole('link', {name: 'View', exact: true})).first().click();
    await page.getByRole('dialog').first().waitFor({timeout: 15_000}).catch(() => {});
    await sleep(3000);
    await idle(page).catch(() => {});
    await sleep(1000);
    page.off('response', onResponse);
    const s = await screen(page);
    record(name, s);
    await shot(page, name);
    const dialogs = await page.evaluate(() => [...document.querySelectorAll('[role="dialog"]')]
        .filter((e) => e.offsetWidth || e.offsetHeight)
        .map((d) => d.innerText.replace(/\s+/g, ' ').trim().slice(0, 900))).catch(() => []);
    return {
        url: rel(page.url()),
        dialogs,
        notices: s.notices,
        answers,
        log: log.since(from).map((l) => flat(l, 600)).slice(0, 12),
    };
}

/** Close the workflow window, back to the list. */
async function closeWorkflow(page) {
    await page.keyboard.press('Escape').catch(() => {});
    await sleep(800);
    if (await page.getByRole('dialog').first().isVisible().catch(() => false)) {
        await page.getByRole('button', {name: /^Close/}).first().click().catch(() => {});
        await sleep(800);
    }
}

module.exports = {
    STAGE_DIR, LABELS, sleep, flat, rel, filesDir, roundsState,
    openNativeTool, pressForResults, exportSubmissions, importFile,
    saveInstall, savedImport, loadAndUpgrade,
    dashboardRow, pressView, closeWorkflow,
};
