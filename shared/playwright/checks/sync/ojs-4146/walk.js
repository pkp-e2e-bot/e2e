// Kept walk of issue report docs/issues/2026-09-26-ojs-dc-source-uri-404.md (pkp-e2e#1157,
// spec U20 OJS1): an article page's "DC.Source.URI" names {journal}/{journal}, which answers 404.
// Takes the report's Steps through the screens on a dataset fleet (PKP's default test dataset);
// nothing is created:
//
//   npm run fleet-prep -- --feature issues-ir1207k --dataset 7 --reset --apps ojs,omp
//   PROBE_FEATURE=issues-ir1207k PROBE_AGENT=ir1207k node bin/probe.js all shared/playwright/checks/sync/ojs-4146/walk.js
//   (3.5: PKP_E2E_LINE=stable-3_5_0 in front of both, the feature issues-ir1207k-3_5, PROBE_RUN=r35)
//
// MODE=walk (default): OJS: signed out, the journal's home page, "Signalling Theory Dividends"
//   (submission 1; "Current" first when the home page does not list it), the page's DC tags,
//   then the address DC.Source.URI names, then the home page as the control.
//   OMP (the control app): signed out, "Catalog", the book "Bomb Canada and Other Unkind Remarks in
//   the American Media" (submission 5), its DC.Source.URI, opened.
// MODE=nb (OJS): the neighbour, alone: the same article in French (fr_CA), every DC tag; with the
//   fix in and out every tag but DC.Source.URI must read the same, and DC.Source.URI carries no language.
// Reads fixed when facts "3-source-opened" shows status 200 and landed /index.php/publicknowledge.
// No assertions: the script records, the reader judges.
const {forEachApp, launch, screen, shot, record, idle, serverLog, note} = require('../../../probe');
const L = require('./lib');

const MODE = process.env.MODE || 'walk';
// The table of contents names submission 1 "The Signalling Theory Dividends: …" (prefix and subtitle).
const TITLE = {ojs: 'Signalling Theory Dividends', omp: 'Bomb Canada and Other Unkind Remarks in the American Media'};

forEachApp(async (app) => {
    if (!TITLE[app.name]) return; // OPS has no Dublin Core plugin
    const fact = (k, v) => { record('facts', {[k]: v}, {merge: true}); console.log(`[${app.name} ${k}]`, JSON.stringify(v).slice(0, 1500)); };
    const log = serverLog(app, {match: /\[404\]|error|exception|fatal|\[5\d\d\]/i});
    const ctx = app.contextPath;
    const {page, close} = await launch(app);
    try {
        if (MODE === 'nb') {
            if (app.name !== 'ojs') return;
            const from = log.mark();
            const opened = await L.openAddress(page, app.url(`/index.php/${ctx}/fr_CA/article/view/1`));
            fact('nb-fr-article', {...opened, dc: await L.readDc(page), log: log.since(from, {only: `/${ctx}/`})});
            return;
        }

        // 1. Signed out (a fresh browser), the home page, then the item's title.
        let from = log.mark();
        await page.goto(app.url(`/index.php/${ctx}`));
        await idle(page);
        const home = {url: L.rel(page.url()), title: await page.title()};
        let via = 'home';
        if (app.name === 'omp') {
            await page.getByRole('link', {name: 'Catalog', exact: true}).first().click();
            await idle(page);
            via = 'Catalog';
        }
        let found = await L.pressTitle(page, TITLE[app.name]);
        if (found == null && app.name === 'ojs') {
            await page.getByRole('link', {name: 'Current', exact: true}).first().click();
            await idle(page);
            via = 'Current';
            found = await L.pressTitle(page, TITLE[app.name]);
        }
        const s1 = await screen(page);
        fact('1-item-page', {home, via, found, url: L.rel(page.url()), title: await page.title(), log: log.since(from, {only: `/${ctx}/`})});
        record('1-item-screen', s1);
        await shot(page, '1-item-page');

        // 2. The page's source: the DC tags.
        const dc = await L.readDc(page);
        const src = await L.meta(page, 'DC.Source.URI');
        fact('2-dc', {sourceUri: src, sourceUriPath: L.rel(src), tags: dc.filter((t) => /^DC\.(Source|Identifier\.URI)/.test(t)), all: dc});

        // 3. The address it names.
        from = log.mark();
        const opened = src ? await L.openAddress(page, src) : {missing: true};
        opened.log = log.since(from, {only: `/${ctx}`});
        fact('3-source-opened', opened);
        await shot(page, '3-source-opened');

        // Control: the home page.
        fact('4-home-control', await L.openAddress(page, app.url(`/index.php/${ctx}`)));
    } catch (e) {
        note(`walk ${app.name} ${MODE}: ${L.flat(e.message, 300)}`);
        fact('error', L.flat(e.stack, 1200));
    } finally {
        await close();
    }
});
