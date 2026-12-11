// Helpers for walk.js (issue report docs/issues/pkp-lib-13000-same-second-view-counts-twice.md).
// Requiring this file runs nothing.
const fs = require('fs');
const path = require('path');
const {execFileSync} = require('child_process');
const {screen, shot, record, idle, drainJobs, sql} = require('../../../probe');

const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 400) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const rel = (u) => (u == null ? u : String(u).replace(/^https?:\/\/[^/]+/, ''));

/** An ordinary desktop browser's name, so neither line's list of robots drops the reader's visit. */
const READER_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';

/** Wait until the clock is just past a whole second, so two quick loads land in one second. */
async function atSecondStart() {
    await sleep(1000 - (Date.now() % 1000) + 20);
}

/** The usage lines, slimmed. */
function slimLines(lines) {
    return lines.map((e) => ({time: e.time, assocType: e.assocType, submissionId: e.submissionId, url: rel(e.canonicalUrl), ua: flat(e.userAgent, 40)}));
}

/**
 * Statistics › the works' page (`stats/publications/publications`) as the editor sees it: the
 * page's heading, the range, the table's columns and the row whose cells hold `title`.
 */
async function readWorksStats(page, app, title, name) {
    const R = {};
    const got = page.waitForResponse((r) => /\/api\/v1\/stats\/publications\?/.test(r.url()), {timeout: T}).catch(() => null);
    await page.goto(app.url(`/index.php/${app.contextPath}/stats/publications/publications`));
    const r = await got;
    await idle(page).catch(() => {});
    await sleep(1000);
    R.request = r ? {url: decodeURIComponent(rel(r.url())).slice(0, 300), status: r.status()} : null;
    R.heading = flat(await page.locator('h1').first().innerText().catch(() => null), 80);
    R.menu = flat(await page.locator('nav a[aria-current="page"], .app__navItem--isCurrent, [aria-current="page"]').first().innerText().catch(() => null), 80);
    R.range = flat(await page.locator('.pkpDateRange__current').first().innerText().catch(() => null), 80);
    const table = await page.locator('.pkpStats__panel table').first().evaluate((tbl) => ({
        head: [...tbl.querySelectorAll('thead th')].map((th) => th.innerText.replace(/\s+/g, ' ').trim()),
        rows: [...tbl.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td,th')].map((td) => td.innerText.replace(/\s+/g, ' ').trim())),
    })).catch((e) => ({err: flat(e.message, 120)}));
    R.head = table.head;
    R.row = (table.rows || []).find((cells) => cells.some((c) => c.includes(title))) || null;
    R.rowCount = (table.rows || []).length;
    record(name, await screen(page));
    await shot(page, name).catch(() => {});
    return R;
}

// ---------------------------------------------------------------------------
// Copied from other reports' kept scripts, so this folder stands alone.

// From ../book-file-open-download-fails/lib.js: the fleet's files_dir.
function filesDir(app) {
    const repo = path.join(__dirname, '../../../../..');
    const config = path.isAbsolute(app.configFile) ? app.configFile : path.join(repo, app.configFile);
    const m = fs.readFileSync(config, 'utf8').match(/^files_dir\s*=\s*"?([^"\n]+)"?\s*$/m);
    return m ? m[1].trim() : null;
}

// From ../download-issues-stops-at-30/lib.js.
/**
 * Run the fleet's queued jobs to the end. main: the kit's `drainJobs()`. A stable line: the
 * app's `jobs.php run` until the `jobs` table is empty, because 3.5's `jobs.php work` does not
 * take the kit's `--stop-when-empty` and never ends.
 */
async function runJobs(app, config) {
    if (app.line === 'main') return drainJobs(app).then((r) => ({passes: r.passes, counts: r.counts}));
    let runs = 0;
    for (; runs < 60 && Number(sql(app, 'select count(*) from jobs')) > 0; runs++) {
        execFileSync('php', ['lib/pkp/tools/jobs.php', 'run'], {cwd: app.root, env: {...process.env, PKP_CONFIG_FILE: config}, encoding: 'utf8', timeout: 120_000});
    }
    return {runs, left: sql(app, 'select count(*) from jobs'), failed: sql(app, 'select count(*) from failed_jobs')};
}

// From ../html-galley-missing-file-counts-view/lib.js, changed to add today's lines to yesterday's log.
/**
 * The night between the visits and the Statistics page. The app's daily task
 * (`APP\tasks\UsageStatsLoader`) turns a day's log into figures the day after, and the Statistics
 * pages end their ranges at yesterday. A walk cannot wait, so this moves the lines the app itself
 * logged today one day back (each line's `time`, nothing else) and adds them to the end of
 * yesterday's log (`usage_events_<yesterday>.log`, which the dataset's own visits may have started),
 * as if the visits had come yesterday, then runs the app's own task, which stages yesterday's log,
 * and the job queue:
 *   php lib/pkp/tools/scheduler.php test --name=APP\tasks\UsageStatsLoader
 *   php lib/pkp/tools/jobs.php work --stop-when-empty   (a stable line: `jobs.php run` until the queue is empty)
 * One file per day keeps the load's date and its lines' date the same: the compile jobs replace
 * a day's figures by the file's date, so a second file holding the same day would replace them.
 */
async function nextDay(app) {
    const dir = path.join(filesDir(app), 'usageStats');
    const logs = path.join(dir, 'usageEventLogs');
    const back = (t) => new Date(new Date(`${t.replace(' ', 'T')}Z`).getTime() - 86_400_000).toISOString().slice(0, 19).replace('T', ' ');
    const ymd = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    const today = `usage_events_${ymd(new Date())}.log`;
    const yesterday = `usage_events_${ymd(new Date(Date.now() - 86_400_000))}.log`;
    const out = {today, yesterday, lines: 0, yesterdayLinesBefore: 0};
    if (fs.existsSync(path.join(logs, yesterday))) out.yesterdayLinesBefore = fs.readFileSync(path.join(logs, yesterday), 'utf8').split('\n').filter(Boolean).length;
    if (fs.existsSync(path.join(logs, today))) {
        const lines = fs.readFileSync(path.join(logs, today), 'utf8').split('\n').filter(Boolean);
        const moved = lines.map((l) => l.replace(/"time":"(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)"/, (_, t) => `"time":"${back(t)}"`));
        const y = path.join(logs, yesterday);
        const lead = fs.existsSync(y) && !/\n$/.test(fs.readFileSync(y, 'utf8')) && fs.statSync(y).size ? '\n' : '';
        fs.appendFileSync(y, lead + moved.join('\n') + '\n');
        fs.unlinkSync(path.join(logs, today));
        out.lines = lines.length;
    }
    const repo = path.join(__dirname, '../../../../..');
    const config = path.isAbsolute(app.configFile) ? app.configFile : path.join(repo, app.configFile);
    try {
        out.loader = flat(execFileSync('php', ['lib/pkp/tools/scheduler.php', 'test', '--name=APP\\tasks\\UsageStatsLoader'], {
            cwd: app.root, env: {...process.env, PKP_CONFIG_FILE: config}, encoding: 'utf8', timeout: 120_000,
        }), 200);
    } catch (e) {
        out.loaderError = flat(`${e.message} ${e.stdout || ''} ${e.stderr || ''}`, 500);
    }
    out.jobs = await runJobs(app, config).catch((e) => ({error: flat(e.message, 300)}));
    out.left = Object.fromEntries(['stage', 'processing', 'reject', 'archive'].map((x) => [x, fs.existsSync(path.join(dir, x)) ? fs.readdirSync(path.join(dir, x)) : null]));
    return out;
}

module.exports = {T, sleep, flat, rel, READER_UA, atSecondStart, slimLines, readWorksStats, filesDir, runJobs, nextDay};
