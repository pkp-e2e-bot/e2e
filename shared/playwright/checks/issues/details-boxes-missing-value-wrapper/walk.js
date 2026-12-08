// Kept walk of issue report docs/issues/pkp-lib-13904-details-boxes-missing-value-wrapper.md (pkp/pkp-lib#13904).
// On PKP's default test dataset: as `dbarnes`, Settings > Workflow > "Submission" > "Metadata", the data
// availability and funding statement metadata enabled (3.5: no funding statement); the item in Production (OJS
// submission 5, OMP 4, OPS 1): Publication > "Data" (3.5: "Metadata") > "Data Availability Statement", Publication >
// "Funding" > "Funding Statement", Publication > "Permissions & Disclosure" (holder, year, CC BY URL), each saved;
// "Preview"; the page's details items read as a theme sees them (content in `.value` or not, and where each is drawn).
//
// `neighbour` as argument walks only the neighbour check instead (the fix must not change the default theme's
// look nor any other box): as `dbarnes`, Settings > Distribution > "License", "License Terms" typed and saved;
// signed out, the dataset's published item (OJS article 17, OMP book 14, OPS preprint 2) read the same way.
//
// `clearcache` as argument only deletes the template cache (Administration, as `admin`): the fix trial's step after
// applying or reverting the fix, whose LESS change the compiled style sheet holds back until then.
//
// Reset first:  npm run fleet-prep -- --feature <feature> --dataset <n> --reset
// Run (main):   PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/details-boxes-missing-value-wrapper/walk.js [neighbour]
// 3.5:          prefix both with PKP_E2E_LINE=stable-3_5_0 (a 3.5 feature), and the run with PROBE_RUN=r35
// Facts: .reports/<feature>/<id>/walk[-<run>]-<app>.json (neighbour: neighbour[-<run>]-<app>.json)
const {forEachApp, launch, signIn, signOut, record, shot, serverLog} = require('../../../probe');
const H = require('./lib.js');

const neighbour = process.argv.slice(2).includes('neighbour');
// `clearcache`: only Administration > "Delete Template Cache" as `admin` (after a fix to the theme's LESS files is
// applied or reverted, so the compiled style sheet follows it).
const clearcache = process.argv.slice(2).includes('clearcache');

forEachApp(async (app) => {
    const c = H.CASES[app.name];
    const facts = {app: app.name, line: app.line || 'main', dataset: app.dataset, neighbour, steps: {}};
    const log = serverLog(app);
    const mark = log.mark();
    const name = neighbour ? 'neighbour' : 'walk';
    const save = () => record(name, facts);
    if (clearcache) {
        const {page, close} = await launch(app, {record: false});
        try {
            await signIn(page, 'admin');
            record('clearcache', await H.clearTemplateCache(page, app));
        } finally {
            await close();
        }
        return;
    }
    const {page, close} = await launch(app);
    const writes = H.watchWrites(page);
    try {
        await signIn(page, H.USER);
        if (neighbour) {
            facts.steps.licenseTerms = await H.setLicenseTerms(page, app, H.TEXT.licenseTerms);
            save();
            await signOut(page);
            await page.goto(app.url(`/index.php/${app.contextPath}/${c.published}`));
            await page.waitForLoadState('load');
            facts.url = page.url();
        } else {
            // 2. "Metadata" settings
            facts.steps.metadata = await H.enableMetadata(page, app, ['dataAvailability', 'fundingStatement']);
            save();
            // 3-6. the item in Production
            await H.openWorkflow(app, page, c.id);
            facts.steps.dataAvailability = await H.typeStatement(page, writes, ['Data', 'Metadata'], 'dataAvailability', H.TEXT.dataAvailability);
            save();
            if (facts.steps.metadata.offered.fundingStatement) {
                facts.steps.fundingStatement = await H.typeStatement(page, writes, ['Funding'], 'fundingStatement', H.TEXT.fundingStatement);
                save();
            }
            facts.steps.permissions = await H.setPermissions(page, writes);
            save();
            // 7. "Preview"
            facts.url = await H.preview(page);
        }
        // 8. the details items
        facts.items = await H.surveyItems(page);
        facts.judged = H.judge(facts.items);
        facts.textsShown = Object.fromEntries(Object.entries(H.TEXT).map(([k, v]) => [k, facts.items.some((i) => (i.html || '').includes(v))]));
        facts.showsExpected = Object.values(facts.judged).filter((j) => j.present).every((j) => j.asDocumented);
        await shot(page, name).catch(() => {});
        save();
    } finally {
        facts.serverLog = log.since(mark);
        facts.failedWrites = writes.all.filter((w) => w.status >= 400);
        save();
        await close();
    }
});
