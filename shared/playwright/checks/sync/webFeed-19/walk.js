// Kept walk of issue report docs/issues/2026-09-26-webfeed-rss2-empty-feed-fails.md (pkp-e2e#1160,
// spec U18 A1): the RSS 2.0 feed of a journal, press or server with nothing published fails.
// Takes the report's Steps through the screens on a dataset fleet (PKP's default test dataset):
//
//   npm run fleet-prep -- --feature issues-ir1207i --dataset 5 --reset
//   PROBE_FEATURE=issues-ir1207i PROBE_AGENT=ir1207i node bin/probe.js all shared/playwright/checks/sync/webFeed-19/walk.js
//   (3.5: PKP_E2E_LINE=stable-3_5_0 in front of both, the feature issues-ir1207i-3_5, PROBE_RUN=r35)
//
// MODE=walk (default): preconditions as admin ("Sea Letters" made under Hosted Journals, the
//   "Web Feed Plugin" box placed under "Sidebar"), then signed out: the home page's box, "RSS2 logo",
//   back, "Atom logo", back, "RSS1 logo"; the server log lines of each press.
// MODE=nb: the neighbour, alone: publicknowledge's RSS 2.0 feed (published items), as a reader
//   fetches it; its channel <pubDate> and items must be the same with the fix and without.
// Reads fixed when facts "2-rss2" shows status 200 and parsed.root "rss" with itemCount 0.
// No assertions: the script records, the reader judges.
const {forEachApp, launch, signIn, signOut, screen, shot, record, idle, serverLog, note} = require('../../../probe');
const L = require('./lib');

const MODE = process.env.MODE || 'walk';
const TAG = 'u18ir7i';
const CTX = 'sealetters';

forEachApp(async (app) => {
    const fact = (k, v) => { record('facts', {[k]: v}, {merge: true}); console.log(`[${app.name} ${k}]`, JSON.stringify(v).slice(0, 1500)); };
    const log = serverLog(app, {match: /TypeError|Fatal|exception|\[5\d\d\]/i});
    const {page, close} = await launch(app);
    try {
        if (MODE === 'nb') {
            const url = app.url(`/index.php/${app.contextPath}/gateway/plugin/WebFeedGatewayPlugin/rss2`);
            const from = log.mark();
            fact('nb-rss2', {...(await L.readFeed(page, url)), log: log.since(from, {only: `/${app.contextPath}/`})});
            return;
        }

        // Preconditions, as admin.
        await signIn(page, 'admin');
        const created = await L.createContext(page, app, {name: `Sea Letters ${TAG}`, initials: 'SL', path: CTX, email: `sealetters.${TAG}@mailinator.com`});
        fact('pre-create', {status: created, landed: L.rel(page.url())});
        const before = await L.openSidebarList(app, page, CTX);
        const feedOption = before.find((o) => /web feed/i.test(o.label));
        const placed = feedOption ? await L.placeInSidebar(page, feedOption.value) : {missing: true};
        fact('pre-sidebar', {value: feedOption && feedOption.value, offered: before.map((o) => `${o.label}${o.checked ? ' [x]' : ''}`), placed});
        await signOut(page);

        // 1. Signed out, the journal's home page.
        await page.goto(app.url(`/index.php/${CTX}`));
        await idle(page);
        const s1 = await screen(page);
        fact('1-home', {url: L.rel(page.url()), title: await page.title(), box: await L.readBox(page)});
        record('1-home-screen', s1);
        await shot(page, '1-home');

        // 2. "RSS2 logo".
        let from = log.mark();
        const rss2 = await L.pressFeed(page, 'RSS2 logo');
        rss2.log = log.since(from, {only: `/${CTX}/`});
        fact('2-rss2', rss2);
        await shot(page, '2-rss2');

        // 3. Back, "Atom logo".
        await page.goBack().catch(() => {});
        await idle(page);
        from = log.mark();
        const atom = await L.pressFeed(page, 'Atom logo');
        atom.log = log.since(from, {only: `/${CTX}/`});
        fact('3-atom', atom);

        // Control: back, "RSS1 logo".
        await page.goto(app.url(`/index.php/${CTX}`));
        await idle(page);
        from = log.mark();
        const rss1 = await L.pressFeed(page, 'RSS1 logo');
        rss1.log = log.since(from, {only: `/${CTX}/`});
        fact('4-rss1', rss1);
    } catch (e) {
        note(`walk ${app.name} ${MODE}: ${L.flat(e.message, 300)}`);
        fact('error', L.flat(e.stack, 1200));
    } finally {
        await close();
    }
});
