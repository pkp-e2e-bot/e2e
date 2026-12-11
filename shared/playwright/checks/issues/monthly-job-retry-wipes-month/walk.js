// Issue report docs/issues/pkp-lib-13000-monthly-job-retry-wipes-month.md (pkp/pkp-lib#13000):
// with "Only track monthly statistics", a month older than last month is reprocessed with
// `lib/pkp/tools/reprocessUsageStatsMonth.php`; when its monthly job fails part way and runs
// again, the month's geographical figures are gone. Takes the report's Steps on PKP's default
// test dataset, on each app:
//   admin sets "Geographical Statistics" to "Collect the visitor's country"; log files of an older
//   month (three views of one work, from Germany and Canada) go into usageStats/stage; the reprocess
//   tool and the job queue run while a database session holds the COUNTER totals table, so the
//   monthly job fails after its geographical part; admin presses "Try Again" under "Failed Jobs";
//   the queue runs; dbarnes's Statistics › a Custom Range of the month › "Download Report" ›
//   "Download Geographic" ("All dates" starts at the first publication, the dataset's build day).
// MODE=control (after its own reset) is the same without the held table and "Try Again": the job
// runs once, the file lists the three views, and the month's day-by-day rows are cleared afterwards.
// Reset the dataset fleet first; the walk changes the dataset.
// Run: PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/monthly-job-retry-wipes-month/walk.js
//      (MODE=control for the control; PROBE_RUN=<r> keeps a run's records apart)
const {forEachApp, launch, signIn, screen, record, serverLog, sql} = require('../../../probe');
const {flat, GEO_COUNTRY, php, workQueue, stageMonthLogs, holdCounterTotals, monthRows, openSiteStatistics, saveGeo,
    geoReport, tryAgainMonthly} = require('./lib');

const MODE = process.env.MODE || 'walk';
const WORKS = {
    ojs: {id: 17, path: 'article/view/17'},
    omp: {id: 5, path: 'catalog/book/5'},
    ops: {id: 2, path: 'preprint/view/2'},
};
const fact = (k, v) => console.log(`[fact] ${k}: ${JSON.stringify(v).slice(0, 2500)}`);

async function step(facts, name, fn) {
    try {
        return await fn();
    } catch (e) {
        facts[`ERR ${name}`] = flat(e && e.message, 500);
        fact(`ERR ${name}`, facts[`ERR ${name}`]);
        return null;
    }
}

/** A month older than last month: three months back. */
function olderMonth() {
    const d = new Date();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() - 3);
    return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** The month's last day, YYYY-MM-DD. */
function lastDay(month) {
    const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(4)), 0));
    return d.toISOString().slice(0, 10);
}

forEachApp(async (app) => {
    if (!app.dataset) throw new Error('walk.js runs on a dataset fleet (fleet-prep --dataset n --reset)');
    const W = WORKS[app.name];
    const month = olderMonth();
    const ym = `${month.slice(0, 4)}-${month.slice(4)}`;
    const facts = {app: app.name, line: app.line || 'main', mode: MODE, submission: W.id, month};
    const {table, id} = app.contextTables;
    const contextId = Number(sql(app, `select ${id} from ${table} where path = 'publicknowledge'`));
    const version = sql(app, "select major||'.'||minor||'.'||revision||'.'||build from versions where current = 1 and product_type = 'core'");
    const slog = serverLog(app);
    const sFrom = slog.mark();
    let hold = null;
    try {
        // Step 1: admin, Administration › Site Settings › "Statistics": "Collect the visitor's country".
        {
            const {page, close} = await launch(app);
            try {
                await signIn(page, 'admin');
                facts.siteGeo = await step(facts, 'site geo', async () => {
                    if (!(await openSiteStatistics(page, app))) return 'no Statistics tab';
                    return saveGeo(page, GEO_COUNTRY);
                });
                fact('step1 site geo', facts.siteGeo);
                record('step1-site-statistics', await screen(page));
            } finally {
                await close();
            }
        }

        // Step 2: the month's log files in usageStats/stage.
        facts.staged = stageMonthLogs(app, {contextId, submissionId: W.id, workPath: W.path, version, visits: [
            {day: `${ym}-10`, time: '08:15:00', ip: 'a'.repeat(64), country: 'DE'},
            {day: `${ym}-10`, time: '09:20:00', ip: 'b'.repeat(64), country: 'CA'},
            {day: `${ym}-11`, time: '10:05:00', ip: 'a'.repeat(64), country: 'DE'},
        ]});
        fact('step2 staged', facts.staged);

        // Step 3: the reprocess tool.
        facts.reprocess = php(app, ['lib/pkp/tools/reprocessUsageStatsMonth.php', month]);
        fact('step3 reprocess', facts.reprocess);
        // Step 4 (walk): the stand-in for a monthly job that fails part way.
        if (MODE !== 'control') {
            hold = await holdCounterTotals(app);
            facts.held = hold.held;
            fact('step4 COUNTER totals table held', facts.held);
        }

        // Step 4: the job queue.
        facts.queue1 = await workQueue(app);
        fact('step4 queue', facts.queue1);
        facts.failedJobs = sql(app, "select id, substr(payload, position('displayName' in payload) + 14, 50) from failed_jobs");
        facts.afterFirst = monthRows(app, month, W.id);
        fact('after the first runs', {failedJobs: facts.failedJobs, rows: facts.afterFirst});

        if (MODE !== 'control') {
            await hold.release();
            hold = null;
            // Step 5: admin, Administration › "View Failed Jobs" › the monthly job's "Try Again"; the queue again.
            const {page, close} = await launch(app);
            try {
                await signIn(page, 'admin');
                facts.tryAgain = await step(facts, 'try again', () => tryAgainMonthly(page));
                fact('step5 try again', facts.tryAgain);
                record('step5-failed-jobs', await screen(page));
            } finally {
                await close();
            }
            facts.queue2 = await workQueue(app);
            fact('step5 queue', facts.queue2);
        }
        facts.rows = monthRows(app, month, W.id);
        fact('month rows at the end', facts.rows);

        // Step 6: dbarnes, Statistics › a Custom Range of the month › "Download Report" › "Download Geographic".
        {
            const {page, close} = await launch(app);
            try {
                await signIn(page, 'dbarnes');
                facts.geo = await step(facts, 'geo report', () => geoReport(page, app, `${ym}-01`, lastDay(month)));
                fact('step6 geographic file', facts.geo);
                record(MODE === 'control' ? 'control-geo' : 'step6-geo', await screen(page));
            } finally {
                await close();
            }
        }
        facts.serverErrors = slog.since(sFrom).slice(0, 20);
        fact('server errors', facts.serverErrors);
    } finally {
        if (hold) await hold.release().catch(() => {});
        record(MODE === 'control' ? 'control' : 'walk', facts);
    }
});
