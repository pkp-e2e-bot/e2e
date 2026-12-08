// Issue report docs/issues/pkp-lib-13866-theme-off-in-one-journal-others-lose-theme-templates.md
// (pkp/pkp-lib#13866): the report's Steps to reproduce, walked through the screens on PKP's default test
// dataset (a dataset fleet, harness.md "Dataset fleets"). The theme package is built by ./lib.js
// (product `lv8btheme`, "lv8b Theme": "Default Theme" with a skip links template of its own).
//   (default)  as `admin`: a second journal created; the theme uploaded on `publicknowledge`, ticked and
//              chosen in both journals; the theme's template given an older date than the application's
//              (step 6, the one step off screen); both home pages read signed out; the theme unticked in
//              the second journal; the second journal's home page and About read, then `publicknowledge`'s
//              home page, About, the home page again and a published item (step 10); the theme ticked
//              again and both home pages read (step 11); Administration › "Delete Template Cache" and both
//              read once more (step 12).
//   neighbour  (the fix's check, runs alone, without step 6): steps 1-5; both home pages; "Default Theme"
//              saved on `publicknowledge` and both read; "lv8b Theme" saved again and read; the theme
//              unticked in the second journal, then `publicknowledge`, the second journal and
//              `publicknowledge` again read.
//   reverse    (the Reach item that ends in a server error, runs alone, without step 6): steps 1-5 with the
//              variant of the theme whose skip links template includes a template only the theme has; both
//              home pages; the theme unticked in the second journal, then `publicknowledge`, the second
//              journal (unpatched 3.5: a server error) and `publicknowledge` again read.
// Every mode ends by removing the folder plugins/themes/lv8btheme from the checkout (not a step).
//
// Run (3.5, where the fault shows), one app a call, the checkout's files being changed:
//   PKP_E2E_LINE=stable-3_5_0 npm run fleet-prep -- --feature issues-lv1208b-3_5 --dataset 2 --reset   (before each walk)
//   PKP_E2E_LINE=stable-3_5_0 bin/app-lock.sh exclusive ojs -- env PROBE_FEATURE=issues-lv1208b-3_5 PROBE_AGENT=lv1208b PROBE_RUN=r35 \
//       node bin/probe.js ojs shared/playwright/checks/issues/theme-off-in-one-journal-others-lose-theme-templates/walk.js [neighbour]
// main (the control): the same without PKP_E2E_LINE and PROBE_RUN, feature issues-lv1208b.
// Facts: .reports/<feature>/lv1208b/t-facts[-<run>]-<app>.json; screens t-*.
const {forEachApp, launch, signIn, record, outDir, serverLog, sql} = require('../../../probe');
const L = require('./lib');

const MODE = process.argv[2] || 'steps';
const FIRST = 'publicknowledge';

forEachApp(async (app) => {
    const fact = (k, v) => {
        record('t-facts', {[k]: v}, {merge: true});
        console.log('[t]', app.name, app.line || 'main', k, JSON.stringify(v).slice(0, 900));
    };
    const started = Date.now();
    const pkg = L.buildPackage(outDir(), {ownInclude: MODE === 'reverse'});
    const S = L.second(app);
    const home = (ctx) => `/index.php/${ctx}`;
    const item = sql(app, 'SELECT submission_id FROM submissions WHERE status=3 ORDER BY submission_id LIMIT 1');
    const itemPath = item ? `${home(FIRST)}${{ojs: '/article/view/', omp: '/catalog/book/', ops: '/preprint/view/'}[app.name]}${item}` : null;
    fact('mode', MODE);
    fact('before', {...L.state(app), gitPlugins: L.gitPlugins(app)});
    const log = serverLog(app);
    const logFrom = log.mark();
    const {page, close} = await launch(app);
    try {
        // 1: sign in as admin. 2: the second journal.
        await signIn(page, 'admin');
        fact('s2.second', await L.createSecond(page, app));
        // 3: Settings › Website › "Plugins" of publicknowledge, "Upload A New Plugin".
        let w = await L.openWebsitePlugins(page, FIRST);
        fact('s3.upload', await L.sendPackage(page, w.list, pkg));
        // 4: tick the row; "Appearance" › "Theme": the theme, "Save".
        fact('s4.tick', await L.tickRow(page, w.list));
        await L.snap(page, 't-04-first-plugins');
        fact('s4.theme', await L.saveTheme(page, app, FIRST, L.DISPLAY));
        // 5: the same in the second journal.
        w = await L.openWebsitePlugins(page, S.path);
        fact('s5.tick', await L.tickRow(page, w.list));
        fact('s5.theme', await L.saveTheme(page, app, S.path, L.DISPLAY));
        fact('s5.state', L.state(app));

        if (MODE === 'reverse') {
            // Both home pages, the theme ticked and chosen in both.
            fact('r1.read', await L.readerRead(launch, app, [['first', home(FIRST)], ['second', home(S.path)]], 'r1'));
            // The theme unticked in the second journal.
            w = await L.openWebsitePlugins(page, S.path);
            fact('r2.untick', await L.untickRow(page, w.list));
            fact('r2.state', L.state(app));
            const from = log.mark();
            fact('r3.read', await L.readerRead(launch, app, [['first', home(FIRST)], ['second', home(S.path)], ['secondAbout', `${home(S.path)}/about`], ['firstAgain', home(FIRST)]], 'r3'));
            fact('r3.serverLog', log.since(from).filter((l) => !/cURL error|latest version info/.test(l)).slice(0, 10));
            fact('r3.compiled', L.compiledSkipLinks(app, started));
        } else if (MODE === 'neighbour') {
            // N2: both home pages.
            fact('n2.read', await L.readerRead(launch, app, [['first', home(FIRST)], ['second', home(S.path)]], 'n2'));
            // N3: "Default Theme" on publicknowledge.
            fact('n3.theme', await L.saveTheme(page, app, FIRST, 'Default Theme'));
            fact('n3.read', await L.readerRead(launch, app, [['first', home(FIRST)], ['second', home(S.path)]], 'n3'));
            // N4: the theme again.
            fact('n4.theme', await L.saveTheme(page, app, FIRST, L.DISPLAY));
            fact('n4.read', await L.readerRead(launch, app, [['first', home(FIRST)]], 'n4'));
            // N5: the theme unticked in the second journal.
            w = await L.openWebsitePlugins(page, S.path);
            fact('n5.untick', await L.untickRow(page, w.list));
            fact('n5.state', L.state(app));
            fact('n5.read', await L.readerRead(launch, app, [['first', home(FIRST)], ['second', home(S.path)], ['firstAgain', home(FIRST)]], 'n5'));
            fact('n5.compiled', L.compiledSkipLinks(app, started));
        } else {
            // 6: the theme's template older than the application's own.
            fact('s6.dates', L.makeThemeTemplateOlder(app));
            // 7: both home pages, signed out.
            fact('s7.read', await L.readerRead(launch, app, [['first', home(FIRST)], ['second', home(S.path)]], '07'));
            fact('s7.compiled', L.compiledSkipLinks(app, started));
            // 8: the theme unticked in the second journal.
            w = await L.openWebsitePlugins(page, S.path);
            fact('s8.untick', await L.untickRow(page, w.list));
            await L.snap(page, 't-08-second-plugins');
            fact('s8.state', L.state(app));
            // 9: the second journal's home page and About; 10: publicknowledge's, in the same window.
            const pages = [['secondHome', home(S.path)], ['secondAbout', `${home(S.path)}/about`], ['firstHome', home(FIRST)], ['firstAbout', `${home(FIRST)}/about`], ['firstHomeReload', home(FIRST)]];
            if (itemPath) pages.push(['firstItem', itemPath]);
            fact('s10.read', await L.readerRead(launch, app, pages, '10'));
            fact('s10.compiled', L.compiledSkipLinks(app, started));
            // 11: the theme ticked again in the second journal; both home pages.
            w = await L.openWebsitePlugins(page, S.path);
            fact('s11.tick', await L.tickRow(page, w.list));
            fact('s11.state', L.state(app));
            fact('s11.read', await L.readerRead(launch, app, [['first', home(FIRST)], ['second', home(S.path)]], '11'));
            // 12: Administration › "Delete Template Cache"; both home pages.
            fact('s12.delete', await L.deleteTemplateCache(page));
            fact('s12.read', await L.readerRead(launch, app, [['first', home(FIRST)], ['second', home(S.path)]], '12'));
            fact('s12.compiled', L.compiledSkipLinks(app, started));
        }
    } catch (e) {
        fact('error', L.flat(e.stack, 1200));
    } finally {
        await close().catch(() => {});
        fact('serverLog', log.since(logFrom).slice(0, 30));
        fact('cleanup', L.cleanup(app));
    }
});
