// Issue report docs/issues/pkp-lib-13915a-pubmed-title-html-as-text.md (from pkp/pkp-lib#13915):
// the report's Steps to reproduce, walked through the screens on PKP's default test dataset
// (a dataset fleet, harness.md "Dataset fleets"), context `publicknowledge`, as the dataset's
// own `dbarnes`. OJS only (OMP and OPS have no PubMed export). The kit builds nothing; the
// script empties the test install's dead `[proxy]` keys (the Preconditions: the server
// reaches NLM's website, whose DTD the tool checks each file against).
//
//   1. sign in as dbarnes
//   2-3. submission 1 "The Signalling Theory Dividends", which opens on its unpublished
//        version; Publication › "Title & Abstract": "Title" retyped as
//        "Signalling Theory & Dividends", "Dividends" selected and Ctrl+I; "Save"
//   4. "Publish" (the version is in the published issue Vol. 1 No. 2 (2014)), confirmed
//   5-6. Tools › Import/Export › "PubMed XML Export Plugin" › "Export Articles": tick
//        submission 1, "Export Articles"
//   7. the downloaded file's <ArticleTitle>
//
// Argument `neighbour` (runs alone, no steps): on the untouched dataset, "Export Articles" of
// the dataset's two published articles, 1 (a title prefix) and 17, kept as a file, to compare
// with the fix in and out. (The dataset's one title with a bare "&", submission 9, is not
// published, and the tool refuses an unpublished article: pkp/pkp-lib#10251.)
//
// Reset first:  npm run fleet-prep -- --feature issues-lt1207b --dataset 3 --reset --apps ojs
// Run (main):   PROBE_FEATURE=issues-lt1207b PROBE_AGENT=lt1207b node bin/probe.js ojs shared/playwright/checks/issues/pubmed-title-html-as-text/walk.js [neighbour]
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lt1207b-3_5 PROBE_AGENT=lt1207b node bin/probe.js ojs <this file>
// Facts: .reports/<feature>/lt1207b/facts[-<run>]-ojs.json (neighbour: neighbour[-<run>]-ojs.json and its XML)
const {forEachApp, launch, signIn, signOut, screen, shot, record, outFile} = require('../../../probe');
const {clearDeadProxy, retypeTitle, publishShownVersion, openPubMedArticles, tickArticle, pressExport, titlesOf} = require('./lib');

const NEIGHBOUR = process.argv.includes('neighbour');
const SID = 1;
const TITLE = 'Signalling Theory & Dividends';

forEachApp(async (app) => {
    if (app.name !== 'ojs') return;
    const facts = {line: app.line, dataset: app.dataset, mode: NEIGHBOUR ? 'neighbour' : 'steps'};
    facts.proxy = clearDeadProxy(app);
    const {page, close} = await launch(app);
    try {
        await signIn(page, 'dbarnes', {contextPath: app.contextPath});
        if (NEIGHBOUR) {
            facts.published = {tool: await openPubMedArticles(page, app), ticked: []};
            for (const id of [1, 17]) facts.published.ticked.push({id, label: await tickArticle(page, id)});
            const r = await pressExport(page, app, outFile('neighbour-published.xml'));
            facts.published.export = r.out;
            facts.published.titles = titlesOf(r.xml);
            return;
        }
        // 2-3: the title retyped, its last word put in italics, saved
        facts.edit = await retypeTitle(page, app, SID, TITLE);
        record('step3-title-saved', await screen(page));
        await shot(page, 'step3-title-saved');

        // 4: publish the version
        facts.publish = await publishShownVersion(page);
        record('step4-published', await screen(page));

        // 5-6: the PubMed tool, "Export Articles"
        facts.tool = await openPubMedArticles(page, app);
        facts.ticked = await tickArticle(page, SID);
        record('step6-export-page', await screen(page));
        await shot(page, 'step6-export-page');
        const {out, xml} = await pressExport(page, app, outFile('step7-export.xml'));
        facts.export = out;
        if (!out.download) {
            record('step7-left-page', await screen(page));
            await shot(page, 'step7-left-page');
        }
        // 7: the file's title
        facts.titles = titlesOf(xml);
        facts.head = xml ? xml.slice(0, 900) : null;
        await signOut(page);
    } catch (e) {
        facts.error = String(e && e.stack ? e.stack : e).slice(0, 1500);
        await shot(page, 'error').catch(() => {});
    } finally {
        record(NEIGHBOUR ? 'neighbour' : 'facts', facts);
        console.log(JSON.stringify({app: app.name, ...facts}, null, 1));
        await close();
    }
});
