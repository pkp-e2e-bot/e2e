// pkp-lib#13731 row #13731b: an address whose journal, page, operation or API segment
// holds a byte that is not valid UTF-8 (%FF) answers HTTP 500 instead of what the same
// address with another refused character (*) answers. Signed out, typed addresses only.
//
//   PROBE_FEATURE=issues-lt1208g PROBE_AGENT=lt1208g node bin/probe.js all <this file>
//   PROBE_MODE=nb …   the neighbour check alone: the "*" controls and valid addresses,
//                     which a fix must leave as they are (run with the fix in and out)
const {forEachApp, launch, screen, record, note, serverLog} = require('../../../probe');

const flat = (s, n = 300) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const rel = (u) => (u == null ? u : String(u).replace(/^https?:\/\/[^/]+/, ''));

/** The Steps, in order: each address as typed. */
const STEPS = (ctx) => [
    {step: 1, what: 'journal segment, a letter and the byte', path: '/index.php/x%FF/index'},
    {step: 2, what: 'journal segment, the byte alone', path: '/index.php/%FF/index'},
    {step: 3, what: 'page segment', path: `/index.php/${ctx}/x%FF`},
    {step: 4, what: 'operation segment', path: `/index.php/${ctx}/index/x%FF`},
    {step: 5, what: 'API endpoint segment', path: `/index.php/${ctx}/api/v1/x%FF`},
];

/** The neighbours: the same addresses with "*" (a valid character the app drops), and valid ones. */
const NEIGHBOURS = (ctx) => [
    ...STEPS(ctx).map((s) => ({step: `${s.step}*`, what: `${s.what}, "*" for the byte`, path: s.path.replace('%FF', '%2A')})),
    {step: 'home', what: 'the journal home page', path: `/index.php/${ctx}/index`},
    {step: 'about', what: 'the About page', path: `/index.php/${ctx}/about`},
    {step: 'api', what: 'a public API list', path: `/index.php/${ctx}/api/v1/_submissions`},
    {step: 'nojournal', what: 'a journal that does not exist', path: '/index.php/nosuchjournal/index'},
];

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
        title: sc.title, h1: flat(await page.locator('h1').first().innerText({timeout: 1500}).catch(() => null), 120),
        body: flat(body, 160),
        log: log.since(from).map((l) => flat(l, 260)).slice(0, 4),
    };
    record(`${app.name}-step-${s.step}`, {...out, screen: sc});
    return out;
}

forEachApp(async (app) => {
    const nb = process.env.PROBE_MODE === 'nb';
    const list = nb ? NEIGHBOURS(app.contextPath) : STEPS(app.contextPath);
    const {page, close} = await launch(app);
    const rows = [];
    try {
        for (const s of list) rows.push(await visit(app, page, s));
    } finally {
        await close();
    }
    record(`${app.name}-${nb ? 'neighbours' : 'steps'}`, rows);
    for (const r of rows) note(`${app.name} ${r.step} ${r.typed} -> ${r.status} ${r.landed} ${r.h1 || ''} ${r.body.slice(0, 80)} ${r.log[0] || ''}`);
});
