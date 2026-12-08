// pkp-lib#13731 row #13731c: a workflow address whose stage part is not a stage of the
// app (7, 0, missing, "abc"; and 6, the Done stage, which main's policy accepts) answers
// HTTP 500 instead of the refusal the stage policy gives. Signed in as the dataset's editor
// dbarnes, typed addresses only. Steps 1-3 and 5 need a server with zend.assertions = 1
// (PKP_E2E_PHP=<a php wrapper passing -d zend.assertions=1> npm run probe-servers -- --start
// --dataset <n>); step 4 shows on main whatever the setting.
//
//   PROBE_FEATURE=issues-lt1208h PROBE_AGENT=lt1208h node bin/probe.js all <this file>
//   PROBE_MODE=nb …   the neighbour check alone: the valid stage addresses, the stageId
//                     query form and the old stage paths, which a fix must leave as they are
//                     (run with the fix in and out)
const {forEachApp, launch, signIn, screen, record, note, serverLog} = require('../../../probe');

const flat = (s, n = 300) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const rel = (u) => (u == null ? u : String(u).replace(/^https?:\/\/[^/]+/, ''));

// Submission 1 of each app's default dataset; dbarnes can open it in all three.
const SUB = 1;
// The workflow stages each app has (Application::getApplicationStages()).
const VALID = {ojs: [1, 3, 4, 5], omp: [1, 2, 3, 4, 5], ops: [5]};

/** The Steps, in order: the control, then each address as typed. */
const STEPS = (app) => {
    const ctx = app.contextPath, first = VALID[app.name][0];
    return [
    {step: 'control', what: `stage ${first}, the app's first`, path: `/index.php/${ctx}/workflow/index/${SUB}/${first}`},
    {step: 1, what: 'stage 7, none such', path: `/index.php/${ctx}/workflow/index/${SUB}/7`},
    {step: 2, what: 'stage 0', path: `/index.php/${ctx}/workflow/index/${SUB}/0`},
    {step: 3, what: 'no stage part', path: `/index.php/${ctx}/workflow/index/${SUB}`},
    {step: 4, what: 'a stage part that is not a number', path: `/index.php/${ctx}/workflow/index/${SUB}/abc`},
    {step: 5, what: 'stage 6 (Done on main, none such on 3.5)', path: `/index.php/${ctx}/workflow/index/${SUB}/6`},
    ];
};

/** The neighbours: addresses that work today and must keep working, and a known refusal. */
const NEIGHBOURS = (app) => {
    const ctx = app.contextPath;
    const list = VALID[app.name].map((st) => ({step: `stage${st}`, what: `valid stage ${st}`, path: `/index.php/${ctx}/workflow/index/${SUB}/${st}`}));
    list.push({step: 'query', what: 'the stageId query form', path: `/index.php/${ctx}/workflow/index/${SUB}?stageId=1`});
    list.push({step: 'oldpath', what: 'an old stage path', path: `/index.php/${ctx}/workflow/submission/${SUB}`});
    list.push({step: 'access', what: 'the access operation', path: `/index.php/${ctx}/workflow/access/${SUB}`});
    if (app.name === 'ops') {
        // Stages that exist in pkp-lib but not in OPS: refused by the stage policy today.
        list.push({step: 'stage1', what: 'stage 1, not an OPS stage', path: `/index.php/${ctx}/workflow/index/${SUB}/1`});
        list.push({step: 'stage3', what: 'stage 3, not an OPS stage', path: `/index.php/${ctx}/workflow/index/${SUB}/3`});
    }
    return list;
};

async function visit(app, page, s) {
    const log = serverLog(app), from = log.mark();
    let res = null, error = null;
    try {
        res = await page.goto(app.url(s.path), {waitUntil: 'load'});
    } catch (e) {
        error = flat(e.message, 200);
    }
    const body = res ? await res.text().catch(() => '') : '';
    const sc = await screen(page).catch((e) => ({error: e.message}));
    const out = {
        step: s.step, what: s.what, typed: s.path,
        status: res ? res.status() : null, landed: rel(page.url()), error,
        title: sc.title, message: flat(sc.text && sc.text.main ? sc.text.main.split('\n').slice(-1)[0] : null, 160), h1: flat(await page.locator('h1').first().innerText({timeout: 1500}).catch(() => null), 120),
        body: flat(body.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, ' '), 200),
        log: log.since(from).map((l) => flat(l, 400)).slice(0, 4),
    };
    record(`${app.name}-step-${s.step}`, {...out, screen: sc});
    return out;
}

forEachApp(async (app) => {
    const nb = process.env.PROBE_MODE === 'nb';
    const list = nb ? NEIGHBOURS(app) : STEPS(app);
    const {page, close} = await launch(app);
    const rows = [];
    try {
        await signIn(page, 'dbarnes');
        for (const s of list) rows.push(await visit(app, page, s));
    } finally {
        await close();
    }
    record(`${app.name}-${nb ? 'neighbours' : 'steps'}`, rows);
    for (const r of rows) note(`${app.name} ${r.step} ${r.typed} -> ${r.status} ${r.landed} | ${r.title || ''} | ${r.message || ''} | ${r.body.slice(0, 90)} | ${r.log[0] || ''}`);
});
