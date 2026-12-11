// Helpers for walk.js (issue report docs/issues/pkp-lib-13000-monthly-job-retry-wipes-month.md).
// Requiring this file runs nothing.
const fs = require('fs');
const path = require('path');
const {execFileSync, spawn} = require('child_process');
const {idle, sql} = require('../../../probe');

const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 400) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const rel = (u) => (u == null ? u : String(u).replace(/^https?:\/\/[^/]+/, ''));
const REPO = path.join(__dirname, '../../../../..');

/** An ordinary desktop browser's name: no list of robots drops it. */
const READER_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';

const GEO_COUNTRY = "Collect the visitor's country";

function configPath(app) {
    return path.isAbsolute(app.configFile) ? app.configFile : path.join(REPO, app.configFile);
}

// From ../book-file-open-download-fails/lib.js: the fleet's files_dir.
function filesDir(app) {
    const m = fs.readFileSync(configPath(app), 'utf8').match(/^files_dir\s*=\s*"?([^"\n]+)"?\s*$/m);
    return m ? m[1].trim() : null;
}

/** Run one of the app's CLI tools from its root, as the Steps do; returns its output. */
function php(app, args, timeout = 180_000) {
    try {
        return flat(execFileSync('php', args, {cwd: app.root, env: {...process.env, PKP_CONFIG_FILE: configPath(app)}, encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'pipe']}), 600);
    } catch (e) {
        return flat(`FAILED ${e.message} ${e.stdout || ''} ${e.stderr || ''}`, 900);
    }
}

/**
 * `php lib/pkp/tools/jobs.php work --stop-when-empty`, again until no job is left in the queue (a job
 * released for a retry waits out its back-off, during which the worker counts the queue as empty).
 */
async function workQueue(app, maxRuns = 12) {
    const runs = [];
    for (let i = 0; i < maxRuns; i++) {
        runs.push(php(app, ['lib/pkp/tools/jobs.php', 'work', '--stop-when-empty']));
        if (Number(sql(app, 'select count(*) from jobs')) === 0) break;
        await sleep(6000);
    }
    return {runs: runs.length, left: Number(sql(app, 'select count(*) from jobs')), failed: Number(sql(app, 'select count(*) from failed_jobs'))};
}

/**
 * Hand-made usage log files of an older month in `usageStats/stage`, one per day, in the format
 * `LogUsageEvent` writes: each line a reader's view of the work's page with a country, as an
 * install collecting the visitor's country logs it. `visits` is [{day: 'YYYY-MM-DD', time, ip, country}].
 */
function stageMonthLogs(app, {contextId, submissionId, workPath, version, visits}) {
    const stage = path.join(filesDir(app), 'usageStats', 'stage');
    fs.mkdirSync(stage, {recursive: true});
    const byDay = {};
    for (const v of visits) (byDay[v.day] = byDay[v.day] || []).push(v);
    const files = [];
    for (const [day, list] of Object.entries(byDay)) {
        const name = `usage_events_${day.replace(/-/g, '')}.log`;
        const lines = list.map((v) => JSON.stringify({
            time: `${day} ${v.time}`,
            ip: v.ip,
            userAgent: READER_UA,
            canonicalUrl: app.url(`/index.php/${app.contextPath}/${workPath}`),
            assocType: 1048585,
            contextId,
            submissionId,
            representationId: null,
            submissionFileId: null,
            fileType: null,
            country: v.country,
            region: null,
            city: null,
            institutionIds: [],
            version,
            issueId: null,
            issueGalleyId: null,
        }));
        fs.writeFileSync(path.join(stage, name), lines.join('\n') + '\n');
        files.push({name, lines: lines.length});
    }
    return files;
}

/**
 * The stand-in for a monthly job that fails part way: an open database session holds the COUNTER
 * totals table against changes (reads go on), and the app's database answers a statement that waits for a lock longer than
 * `lockTimeout` with an error. Returns release(), which ends the session and the setting.
 */
async function holdCounterTotals(app, lockTimeout = '3s') {
    sql(app, `ALTER DATABASE ${app.db} SET lock_timeout = '${lockTimeout}'`);
    const child = spawn('psql', ['-X', '-d', app.db, '-v', 'ON_ERROR_STOP=1', '-c',
        'BEGIN; LOCK TABLE metrics_counter_submission_monthly IN SHARE MODE; SELECT pg_sleep(900); COMMIT;'], {stdio: 'ignore'});
    await sleep(1500);
    const held = sql(app, "select count(*) from pg_locks l join pg_class c on c.oid = l.relation where c.relname = 'metrics_counter_submission_monthly' and l.mode = 'ShareLock' and l.granted");
    return {
        held: Number(held) > 0,
        release: async () => {
            // The session's own backend: a killed psql leaves its backend asleep with the lock.
            sql(app, "select pg_terminate_backend(pid) from pg_stat_activity where datname = current_database() and query like 'BEGIN; LOCK TABLE metrics_counter_submission_monthly%'");
            child.kill('SIGTERM');
            await sleep(1000);
            sql(app, `ALTER DATABASE ${app.db} RESET lock_timeout`);
        },
    };
}

/** The month's rows: geo totals and day-by-day rows, COUNTER totals and day-by-day rows. */
function monthRows(app, month, submissionId) {
    const y = `${month.slice(0, 4)}-${month.slice(4)}`;
    const q = (t) => sql(app, t);
    return {
        geoMonthly: q(`select country, metric, metric_unique from metrics_submission_geo_monthly where month = ${month} and submission_id = ${submissionId} order by country`),
        geoDaily: q(`select count(*), coalesce(sum(metric), 0) from metrics_submission_geo_daily where to_char(date, 'YYYY-MM') = '${y}'`),
        counterMonthly: q(`select count(*) from metrics_counter_submission_monthly where month = ${month} and submission_id = ${submissionId}`),
        counterDaily: q(`select count(*) from metrics_counter_submission_daily where to_char(date, 'YYYY-MM') = '${y}'`),
    };
}

// From ../journal-geographical-data-opt-out-not-kept/lib.js.
/** Press a settings page's "Statistics" tab and wait for its form. False when the page has no such tab. */
async function showStatistics(page) {
    const button = page.locator('#statistics-button');
    if (!(await button.count())) return false;
    await button.click();
    await page.locator('#statistics').getByRole('button', {name: 'Save', exact: true}).waitFor({timeout: T});
    await idle(page);
    return true;
}

/** Administration › Site Settings › "Site Setup" › "Statistics", freshly loaded. */
async function openSiteStatistics(page, app) {
    await page.goto(app.url('/index.php/index/en/admin/settings'));
    await idle(page);
    await page.locator('#setup-button').first().click().catch(() => {});
    return showStatistics(page);
}

/** Choose a "Geographical Statistics" option on the open tab and press "Save": the request's answer and "Saved". */
async function saveGeo(page, label) {
    const panel = page.locator('#statistics');
    await panel.getByLabel(label, {exact: true}).check();
    const answer = page.waitForResponse((r) => /\/site$|\/contexts\/\d+$/.test(new URL(r.url()).pathname) && r.request().method() !== 'GET', {timeout: T});
    await panel.getByRole('button', {name: 'Save', exact: true}).click();
    const r = await answer;
    const saved = await panel.locator('[role="status"]').filter({hasText: 'Saved'}).first().waitFor({timeout: 8000}).then(() => true, () => false);
    return {chose: label, status: r.status(), saved};
}

/**
 * Statistics › the works' page › the date range's "All dates", then "Download Report" ›
 * "Download Geographic": the buttons the window offers and the file's lines.
 */
/**
 * dbarnes's Statistics › "Articles" (OMP "Monographs", OPS "Preprints"), a Custom Range of `start`–`end`
 * ("All dates" starts at the context's first publication, which on the dataset is the day pkp's CI built it),
 * "Download Report" › "Download Geographic": the file's lines.
 */
async function geoReport(page, app, start, end) {
    const {StatsPage} = require('../../../pages/UsageStatsPages.js');
    const stats = new StatsPage(page, app.contextPath, 'articles');
    await stats.goto();
    await stats.applyCustomRange(start, end);
    await idle(page).catch(() => {});
    await sleep(1000);
    const range = flat(await page.locator('.pkpDateRange__current').first().innerText().catch(() => null), 80);
    await page.getByRole('button', {name: 'Download Report', exact: true}).click();
    const win = page.getByRole('dialog').filter({has: page.locator('.pkpStats__reportAction')}).last();
    await win.waitFor({state: 'visible', timeout: T});
    await idle(page);
    const buttons = (await win.locator('.pkpStats__reportAction button').allInnerTexts()).map((s) => s.trim());
    const geo = win.getByRole('button', {name: 'Download Geographic', exact: true});
    const out = {range, buttons, lines: null};
    if (await geo.count()) {
        const got = page.waitForEvent('download', {timeout: T}).catch(() => null);
        await geo.click();
        const dl = await got;
        const p = dl ? await dl.path().catch(() => null) : null;
        if (p) out.lines = fs.readFileSync(p, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
    }
    return out;
}

/**
 * Administration › "View Failed Jobs": the rows, then the row of `CompileMonthlyMetrics` › "Try Again".
 * Returns the rows before, the action's answer, and the rows after.
 */
async function tryAgainMonthly(page) {
    const {FailedJobsPage, AdministrationPage} = require('../../../pages/AdminPages.js');
    const admin = new AdministrationPage(page);
    await admin.goto();
    const failed = new FailedJobsPage(page);
    await failed.openFromAdministration();
    const rows = await failed.allRows();
    const row = rows.find((r) => /CompileMonthlyMetrics/.test(JSON.stringify(r)));
    const out = {rows: rows.map((r) => ({id: r.id, name: flat(r.displayName, 80), queue: r.queue})), tried: null};
    if (row) out.tried = await failed.pressAction(row.id, 'Try Again');
    return out;
}

module.exports = {T, sleep, flat, rel, READER_UA, GEO_COUNTRY, configPath, filesDir, php, workQueue, stageMonthLogs,
    holdCounterTotals, monthRows, showStatistics, openSiteStatistics, saveGeo, geoReport, tryAgainMonthly};
