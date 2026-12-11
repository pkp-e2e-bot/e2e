// pkp-lib#13979 (Laravel 13, Scout 11): the public search page and a category page,
// which list through the Scout search engine. At the PR heads both answer 500
// ("UnhandledMatchError: Unhandled match case of type int", DatabaseEngine.php:62):
// Scout 11 keeps each where() as ['field', 'operator', 'value'], Scout 10 keyed them by field.
// Read-only on publicknowledge. Run:
//   PROBE_FEATURE=sync PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/sync/pkp-lib-13979/search.js
const {forEachApp, record, sql, serverLog} = require('../../../probe');

forEachApp(async (app) => {
    const log = serverLog(app);
    const from = log.mark();
    const [table, id] = {ojs: ['journals', 'journal_id'], omp: ['presses', 'press_id'], ops: ['servers', 'server_id']}[app.name];
    // A category of any context (a scratch one when publicknowledge has none): its page lists through the engine too
    const cat = sql(app, `select x.path || '/' || c.path from categories c join ${table} x on x.${id} = c.context_id order by c.category_id limit 1`).trim();
    const paths = [
        '/index.php/publicknowledge/en/search/search?query=test',
        '/index.php/publicknowledge/en/search/search?query=&authors=Kwantes',
        '/index.php/publicknowledge/en/search/search?query=water&dateFromYear=2000&dateFromMonth=1&dateFromDay=1',
    ];
    if (cat) {
        const [ctx, path] = cat.split('/');
        paths.push(`/index.php/${ctx}/en/catalog/category/${path}`);
    }
    const out = {app: app.name, pages: []};
    for (const p of paths) {
        const r = await fetch(app.url(p), {redirect: 'manual'});
        const body = await r.text();
        out.pages.push({path: p, status: r.status, page: (body.match(/class="pkp_page_content (page_[a-z_]+)/) || body.match(/(page_search|page_catalog_category)/) || [])[1] || null});
    }
    out.serverErrors = log.since(from).map((l) => String(l.text ?? l.line ?? JSON.stringify(l)).slice(0, 300));
    record('search', out);
    console.log(JSON.stringify(out, null, 2));
});
