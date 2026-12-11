// Issue report docs/issues/pkp-lib-13000-same-second-view-counts-twice.md (pkp/pkp-lib#13000):
// a reader who reloads a work's page within the same second is counted twice on Statistics,
// although the daily processing merges two loads 1 to 29 seconds apart into one. Takes the
// report's Steps on PKP's default test dataset, on each app:
//   signed out, the issue / catalog / preprints list › the work's title; Reload at once;
//   the next day's "Usage statistics file loader task"; dbarnes's Statistics › the works' page.
// The night between the visit and the Statistics page is the one step a walk cannot take: it
// moves today's usage log one day back into the loader's stage folder and runs the app's own
// task and job queue (nextDay() in lib.js, as the Steps say).
// MODE=nb (run alone, after its own reset) is the neighbour check a fix must leave as it is: the
// same page opened, reloaded 2 s later (merged) and again 35 s after that (counted again): 2.
// Reset the dataset fleet first; the walk changes the dataset.
// Run: PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/same-second-view-counts-twice/walk.js
//      (MODE=nb for the neighbour check; PROBE_RUN=<r> keeps a run's records apart)
const {forEachApp, launch, signIn, screen, record, usageLog, serverLog, sql} = require('../../../probe');
const {sleep, flat, READER_UA, atSecondStart, slimLines, readWorksStats, nextDay} = require('./lib');

const MODE = process.env.MODE || 'walk';
const WORKS = {
    ojs: {list: 'issue/current', id: 17, href: '/article/view/17', title: 'Antimicrobial, heavy metal resistance'},
    omp: {list: 'catalog', id: 5, href: '/catalog/book/5', title: 'Bomb Canada and Other Unkind Remarks'},
    ops: {list: 'preprints', id: 2, href: '/preprint/view/2', title: 'The Facets Of Job Satisfaction'},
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

forEachApp(async (app) => {
    if (!app.dataset) throw new Error('walk.js runs on a dataset fleet (fleet-prep --dataset n --reset)');
    const W = WORKS[app.name];
    const facts = {app: app.name, line: app.line || 'main', mode: MODE, submission: W.id};
    const {table, id} = app.contextTables;
    const contextId = Number(sql(app, `select ${id} from ${table} where path = 'publicknowledge'`));
    try {
        // Steps 1-2, signed out, in an ordinary browser: the list › the work's title; Reload.
        const ulog = usageLog(app, {contextId});
        const slog = serverLog(app);
        const uFrom = ulog.mark();
        const sFrom = slog.mark();
        {
            const {page, close} = await launch(app);
            try {
                await page.context().setExtraHTTPHeaders({'User-Agent': READER_UA});
                await page.goto(app.url(`/index.php/${app.contextPath}/${W.list}`));
                const link = page.locator(`a[href*="${W.href}"]`).filter({hasText: W.title}).first();
                await link.waitFor({state: 'visible', timeout: 30_000});
                facts.link = flat(await link.innerText(), 200);
                await atSecondStart();
                const t = [Date.now()];
                await Promise.all([page.waitForURL((u) => u.pathname.includes(W.href), {waitUntil: 'domcontentloaded'}), link.click()]);
                t.push(Date.now());
                if (MODE === 'nb') await sleep(2000);
                await page.reload({waitUntil: 'domcontentloaded'});
                t.push(Date.now());
                if (MODE === 'nb') {
                    await sleep(35_000);
                    await page.reload({waitUntil: 'domcontentloaded'});
                    t.push(Date.now());
                }
                facts.clock = t.map((x) => new Date(x).toISOString().slice(11, 23));
                facts.page = {url: page.url().replace(/^https?:\/\/[^/]+/, ''), title: await page.title()};
                fact('reader', {link: facts.link, clock: facts.clock, page: facts.page});
                record('step2-work-page', await screen(page));
            } finally {
                await close();
            }
        }
        await sleep(1000);
        facts.usageLines = slimLines(ulog.since(uFrom)).filter((e) => Number(e.submissionId) === W.id);
        fact('usage lines (the work)', facts.usageLines);
        facts.serverErrors = slog.since(sFrom).slice(0, 20);
        fact('server errors', facts.serverErrors);

        // Step 3: the next day's "Usage statistics file loader task" (see the header).
        facts.nextDay = await step(facts, 'next day', () => nextDay(app));
        fact('next day', facts.nextDay);
        facts.metrics = sql(app, `select assoc_type, to_char(date, 'YYYY-MM-DD'), metric from metrics_submission
            where submission_id = ${W.id} order by date, assoc_type`);
        fact('metrics_submission (the work)', facts.metrics);
        // The COUNTER daily row (OMP's columns are named for books and chapters).
        facts.counter = await step(facts, 'counter', async () => sql(app, `select * from metrics_counter_submission_daily where submission_id = ${W.id} order by date`));
        fact('metrics_counter_submission_daily (the work, every column)', facts.counter);
        facts.failedJobs = sql(app, 'select count(*) from failed_jobs');

        // Step 4: dbarnes, Statistics › the works' page.
        {
            const {page, close} = await launch(app);
            try {
                await signIn(page, 'dbarnes');
                facts.stats = await step(facts, 'stats', () => readWorksStats(page, app, W.title, MODE === 'nb' ? 'nb-stats' : 'step4-stats'));
                fact('stats', facts.stats);
            } finally {
                await close();
            }
        }
        facts.serverErrorsAfter = slog.since(sFrom).slice(0, 20);
    } finally {
        record(MODE === 'nb' ? 'nb' : 'walk', facts);
    }
});
