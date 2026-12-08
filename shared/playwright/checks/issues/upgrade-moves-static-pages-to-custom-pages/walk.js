// pkp/pkp-lib#13708: an upgrade moves every static page of the Static Pages
// plugin into a Custom Page navigation item and deletes it from Static Pages.
// The report's Steps, on the default dataset.
//
// Run (the steps):
//   PROBE_FEATURE=<dataset fleet feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/upgrade-moves-static-pages-to-custom-pages/walk.js
// Neighbour (alone; after a fleet reset with PKP_E2E_DATASET_BRANCH=stable-3_3_0, which
// runs the upgrade from 3.3): the oldest supported upgrade still completes and leaves the
// default navigation menus in place.
//   ... node bin/probe.js ojs,omp shared/playwright/checks/issues/upgrade-moves-static-pages-to-custom-pages/walk.js nb
// Reach (alone, on a fresh reset): a page made while the plugin was on is moved by an
// upgrade run after the manager turned the plugin off; then, with a page of the same
// path made again in Static Pages with other text, which of the two the address shows.
//   ... node bin/probe.js ojs,omp shared/playwright/checks/issues/upgrade-moves-static-pages-to-custom-pages/walk.js reach
const {forEachApp, launch, signIn, signOut, record, shot} = require('../../../probe');
const L = require('./lib');

const MODE = ['nb', 'reach'].includes(process.argv[2]) ? process.argv[2] : 'walk';
const PAGE = {path: 'lt8a-about', title: 'About lt8a', content: 'Our story, kept in Static Pages.'};

forEachApp(async (app) => {
    const {page, close} = await launch(app);
    const facts = {app: app.name, line: app.line || 'main', mode: MODE};
    const asManager = async (fn) => {
        await signIn(page, 'rvaca', {contextPath: app.contextPath});
        try { return await fn(); } finally { await signOut(page).catch(() => {}); }
    };
    try {
        if (MODE === 'nb') {
            facts.resetUpgrade = L.resetUpgradeLog(app);
            facts.navigation = await asManager(() => L.readNavigation(app, page, 'nb-navigation'));
            return;
        }
        if (MODE === 'reach') {
            if (!L.hasStaticPages(app)) return;
            const OFF = {path: 'lt8a-off', title: 'Off lt8a', content: 'Made while the plugin was on.'};
            await asManager(async () => {
                facts.on = await L.enableStaticPages(app, page);
                facts.add = await L.addStaticPage(app, page, OFF).catch((e) => ({error: L.flat(e.message)}));
                facts.off = await L.disableStaticPages(app, page);
            });
            facts.db0 = L.dbState(app, OFF.path);
            facts.upgrade = L.runUpgrade(app, 'reach-upgrade');
            facts.db1 = L.dbState(app, OFF.path);
            await asManager(async () => {
                facts.onAgain = await L.enableStaticPages(app, page);
                facts.list = await L.readStaticPages(app, page, 'reach-static-pages');
                facts.nav = await L.readNavigation(app, page, 'reach-navigation');
                facts.addAgain = await L.addStaticPage(app, page, {...OFF, content: 'Made again in Static Pages.'}).catch((e) => ({error: L.flat(e.message)}));
                facts.listAgain = await L.readStaticPages(app, page, 'reach-static-pages-again');
            });
            facts.db2 = L.dbState(app, OFF.path);
            facts.address = await L.openAddress(app, page, `/${OFF.path}`, 'reach-address');
            return;
        }
        if (!L.hasStaticPages(app)) {
            facts.noSurface = await asManager(() => L.staticPagesRowListed(app, page));
            return;
        }

        // Steps 1-3: the manager turns the plugin on and makes a static page.
        await asManager(async () => {
            facts.step2 = await L.enableStaticPages(app, page);
            facts.step3 = await L.addStaticPage(app, page, PAGE).catch((e) => ({error: L.flat(e.message)}));
            facts.step3list = await L.readStaticPages(app, page, 'step3-static-pages');
            await shot(page, 'step3-static-pages').catch(() => {});
        });
        // Step 4: the page's address.
        facts.step4 = await L.openAddress(app, page, `/${PAGE.path}`, 'step4-address');
        facts.db0 = L.dbState(app, PAGE.path);

        // Step 5: the administrator upgrades.
        facts.step5 = L.runUpgrade(app, 'step5-upgrade');
        facts.db1 = L.dbState(app, PAGE.path);

        // Steps 6-8: Static Pages, Navigation, the address.
        await asManager(async () => {
            facts.step6 = await L.readStaticPages(app, page, 'step6-static-pages');
            await shot(page, 'step6-static-pages').catch(() => {});
            facts.step7 = await L.readNavigation(app, page, 'step7-navigation');
            await shot(page, 'step7-navigation').catch(() => {});
        });
        facts.step8 = await L.openAddress(app, page, `/${PAGE.path}`, 'step8-address');

        // Steps 9-11: the manager makes the page again where they made it; another upgrade.
        await asManager(async () => {
            const listed = (facts.step6.rows || []).some((r) => r[1] === PAGE.path || r[0] === PAGE.title);
            facts.step9 = listed
                ? {skipped: 'the page is still listed in Static Pages'}
                : await L.addStaticPage(app, page, {...PAGE, content: 'Made again in Static Pages.'}).catch((e) => ({error: L.flat(e.message)}));
        });
        // Step 10: which text the address shows.
        facts.step10 = await L.openAddress(app, page, `/${PAGE.path}`, 'step10-address');
        // Step 11: another upgrade, then Static Pages and Navigation.
        facts.step11upgrade = L.runUpgrade(app, 'step11-upgrade');
        facts.db2 = L.dbState(app, PAGE.path);
        await asManager(async () => {
            facts.step11list = await L.readStaticPages(app, page, 'step11-static-pages');
            facts.step11nav = await L.readNavigation(app, page, 'step11-navigation');
        });
        facts.step11address = await L.openAddress(app, page, `/${PAGE.path}`, 'step11-address');
    } catch (e) {
        facts.error = L.flat(e.stack || e.message, 800);
    } finally {
        record('facts', facts);
        console.log(JSON.stringify(facts, null, 1));
        await close();
    }
});
