// Kept walk of issue report docs/issues/2026-09-26-webfeed-ops-publisher-array.md (pkp-e2e#1159,
// spec U18 OPS1): a preprint server's RSS 1.0 feed names its publisher "Array".
// Takes the report's Steps through the screens on a dataset fleet (PKP's default test dataset):
//
//   npm run fleet-prep -- --feature issues-ir1207j --dataset 6 --reset
//   PROBE_FEATURE=issues-ir1207j PROBE_AGENT=ir1207j node bin/probe.js all shared/playwright/checks/sync/webFeed-14/walk.js
//   (3.5: PKP_E2E_LINE=stable-3_5_0 in front of both, the feature issues-ir1207j-3_5, PROBE_RUN=r35)
//
// MODE=walk (default):
//   OPS: preconditions as dbarnes ("Web Feed Plugin" and "Language Toggle Block" ticked under
//   Settings › Website › "Appearance" › "Setup" › "Sidebar", saved), then signed out: the home page,
//   "RSS1 logo" (the download read); then "Language" › French, "Logo RSS1" (read again).
//   OJS, OMP: the control, the RSS 1.0 feed read by its address as a feed reader reads it.
// MODE=nb: the neighbour, alone: OJS and OMP RSS 1.0 feeds by address (publisher and title), and OPS's
//   Atom feed; the same with the fix in and out.
// Reads fixed when facts "3-rss1-en" and "5-rss1-fr" show the server's name in that language as
//   parsed.publisher. No assertions: the script records, the reader judges.
const {forEachApp, launch, signIn, signOut, screen, shot, record, idle, serverLog, note} = require('../../../probe');
const L = require('./lib');

const MODE = process.env.MODE || 'walk';

forEachApp(async (app) => {
    const fact = (k, v) => { record('facts', {[k]: v}, {merge: true}); console.log(`[${app.name} ${k}]`, JSON.stringify(v).slice(0, 1500)); };
    const ctx = app.contextPath;
    const log = serverLog(app, {match: /TypeError|Fatal|exception|Array to string|Warning|\[5\d\d\]/i});
    const {page, close} = await launch(app);
    try {
        if (MODE === 'nb' || app.name !== 'ops') {
            const type = app.name === 'ops' ? 'atom' : 'rss';
            const from = log.mark();
            const r = await L.readFeed(page, app.url(`/index.php/${ctx}/gateway/plugin/WebFeedGatewayPlugin/${type}`));
            r.log = log.since(from, {only: `/${ctx}/`});
            fact(MODE === 'nb' ? `nb-${type}` : 'control-rss1', r);
            return;
        }

        // Preconditions, as dbarnes.
        await signIn(page, 'dbarnes', {contextPath: ctx});
        const before = await L.openSidebarList(app, page, ctx);
        const placed = await L.placeInSidebar(page, before, ['Web Feed Plugin', 'Language Toggle Block']);
        fact('pre-sidebar', {offered: before.map((o) => `${o.label}${o.checked ? ' [x]' : ''}`), placed});
        await signOut(page);

        // 1. Signed out, the server's home page.
        await page.goto(app.url(`/index.php/${ctx}`));
        await idle(page);
        record('1-home-screen', await screen(page));
        await shot(page, '1-home');
        fact('1-home', {url: L.rel(page.url()), title: await page.title(), feedBox: await L.readBlock(page, 'block_web_feed'), langBox: await L.readBlock(page, 'block_language')});

        // 2-3. "RSS1 logo", the downloaded file read.
        let from = log.mark();
        const en = await L.pressFeed(page, 'rss');
        en.log = log.since(from, {only: `/${ctx}/`});
        fact('3-rss1-en', en);

        // 4. "Language" › French.
        await page.goto(app.url(`/index.php/${ctx}`));
        await idle(page);
        const fr = page.locator('.block_language li.locale_fr_CA a').first();
        const frText = (await fr.innerText().catch(() => null));
        await fr.click();
        await page.waitForLoadState('load').catch(() => {});
        await idle(page);
        fact('4-french', {pressed: frText, url: L.rel(page.url()), lang: await page.locator('html').getAttribute('lang'), feedBox: await L.readBlock(page, 'block_web_feed')});
        await shot(page, '4-french');

        // 5. "Logo RSS1", the downloaded file read.
        from = log.mark();
        const frFeed = await L.pressFeed(page, 'rss');
        frFeed.log = log.since(from, {only: `/${ctx}/`});
        fact('5-rss1-fr', frFeed);
    } catch (e) {
        note(`walk ${app.name} ${MODE}: ${L.flat(e.message, 300)}`);
        fact('error', L.flat(e.stack, 1200));
    } finally {
        await close();
    }
});
