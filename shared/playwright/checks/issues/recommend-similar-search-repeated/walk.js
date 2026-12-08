// Issue report docs/issues/pkp-lib-13557-similar-articles-search-repeated.md
// (pkp/pkp-lib#13557): the report's Steps to reproduce, walked through the
// screens on PKP's default test dataset (a dataset fleet, harness.md
// "Dataset fleets"), journal `publicknowledge`, as the dataset's own users.
//
// The kit builds nothing. The one setting outside the screens is the
// Steps' precondition `[database] debug = On` (the fleet's config file,
// set at the start and put back at the end), which makes the app log
// each SQL statement so the runs of the similarity search can be counted.
//   1. rvaca ticks "Recommend Similar Articles" (Settings › Website › Plugins)
//   2-4. dbarnes gives submission 5 "Genetic transformation of forest trees"
//      (Production) the keywords of published article 1 ("Professional
//      Development", "Social Transformation") and publishes it in
//      "Vol. 1 No. 2 (2014)"
//   5. signed out: article 1's page; the statements its request logged
//   control: article 17's page (no keywords: no search)
// Neighbour (`neighbour` as the argument; walked with the fix in and out,
// alone, never after the plain walk): steps 1-4, then submission 15 "Yam
// diseases and its management in Nigeria" (Production) gets only "Social
// Transformation" and is published in the same issue; signed out, the
// pages of articles 1, 5, 15 and 17, each with its list (items, order,
// "1-n of n" line, the advanced-search line) and its search runs, so the
// fix is seen to keep what the list shows.
//
// Reset first:  npm run fleet-prep -- --feature issues-lt1208b --dataset 2 --reset
// Run (main):   PROBE_FEATURE=issues-lt1208b PROBE_AGENT=lt1208b node bin/probe.js ojs shared/playwright/checks/issues/recommend-similar-search-repeated/walk.js [neighbour]
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 npm run fleet-prep -- --feature issues-lt1208b-3_5 --dataset 2 --reset
//               PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lt1208b-3_5 PROBE_AGENT=lt1208b node bin/probe.js ojs shared/playwright/checks/issues/recommend-similar-search-repeated/walk.js
// Facts: .reports/<feature>/lt1208b/facts[-<run>]-ojs.json (neighbour[-<run>]-ojs.json)
const {forEachApp, launch, signIn, signOut, shot, record} = require('../../../probe');
const {flat, setDbDebug, enablePlugin, addKeywords, publish, readArticle} = require('./lib');

const NEIGHBOUR = process.argv.includes('neighbour');
const KEYWORDS = ['Professional Development', 'Social Transformation'];
const ISSUE = /Vol\. 1 No\. 2 \(2014\)/;

forEachApp(async (app) => {
    if (app.name !== 'ojs') return; // the plugin ships with OJS alone
    const {page, close} = await launch(app);
    const facts = {line: app.line, dataset: app.dataset, neighbour: NEIGHBOUR, run: process.env.PROBE_RUN || null, steps: [], articles: []};
    try {
        facts.config = setDbDebug(app, true);
        // Step 1.
        await signIn(page, 'rvaca');
        facts.steps.push({step: 1, ...(await enablePlugin(page, app, 'recommendbysimilarityplugin'))});
        await signOut(page);
        // Steps 2-4.
        await signIn(page, 'dbarnes');
        facts.steps.push({step: 3, ...(await addKeywords(page, app, 5, KEYWORDS))});
        facts.steps.push({step: 4, ...(await publish(page, app, 5, ISSUE))});
        if (NEIGHBOUR) {
            facts.steps.push({step: 'n1', ...(await addKeywords(page, app, 15, [KEYWORDS[1]]))});
            facts.steps.push({step: 'n2', ...(await publish(page, app, 15, ISSUE))});
        }
        await signOut(page);
        // Step 5 and the control (each page read twice: the first view of
        // an article may also run the queued jobs the publish left).
        for (const id of NEIGHBOUR ? [1, 5, 15, 17] : [1, 17]) {
            await readArticle(page, app, id);
            const r = await readArticle(page, app, id);
            facts.articles.push(r);
            await shot(page, `article-${id}${NEIGHBOUR ? '-neighbour' : ''}`).catch(() => {});
        }
    } finally {
        try {
            facts.configAfter = setDbDebug(app, false);
        } catch (e) {
            facts.configAfter = String(e);
        }
        record(NEIGHBOUR ? 'neighbour' : 'facts', facts);
        for (const s of facts.steps) console.log(`step ${s.step}`, flat(JSON.stringify(s), 300));
        for (const a of facts.articles) {
            console.log(`article ${a.articleId} ${a.status} ${a.ms}ms list=${a.sectionCount} searchRuns=${a.searchRuns} ${JSON.stringify(a.byKind)} issueRuns=${a.issueRuns} of ${a.statementsLogged} statements; errors ${a.errors.length}`);
            if (a.items) console.log('   items:', JSON.stringify(a.items), '|', a.pages, '|', a.search);
            for (const s of a.statements) console.log(`   #${s.n} ${s.kind} ${s.words.join(' ')} :: ${s.sqlStart.slice(0, 90)}`);
            for (const e of a.errors.slice(0, 5)) console.log('   ERR', e);
        }
        await close();
    }
});
