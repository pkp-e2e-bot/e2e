// Issue walk for pkp/pkp-lib#13986 (docs/issues/pkp-lib-13986-alternate-language-links-add-index.md):
// on a context with two interface languages, the "alternate" language links of a page reached at an
// address without an operation (the "Home" item's `…/en/index`, "About the Journal", "Login", OMP's
// "Catalog", OPS's "Archives") name `…/<page>/index`, not the page's own address.
//
// Takes the report's Steps through the screens on an install freshly loaded from PKP's default test
// dataset (`publicknowledge`, English and French), as a signed-out visitor, on OJS, OMP and OPS.
// For each page it reads the `<link rel="alternate" hreflang>` tags in <head> and compares each with
// the page's own address in that language (the address with `/en/` swapped for the language, and no
// language at all for x-default, the query string dropped).
//
// Modes (first argument):
//   (none)      Steps 1-7 and the Control (an item's own page: OJS article, OMP book, OPS preprint).
//   neighbour   the fix's neighbour check, alone: pages whose address carries an operation, with or
//               without arguments, and the bare home page; each must keep its alternates as they are
//               (OJS "Archives", an issue, an article; OMP a book, a category; OPS a preprint, a
//               category; a search for "the" on each app).
// Every step records what it finds and goes on, so the same script reads the pages with a fix in.
//
// Run (the dataset fleet reset first; PKP_E2E_LINE=stable-3_5_0 in front for 3.5):
//   PROBE_FEATURE=<dataset fleet's feature> PROBE_AGENT=<run folder> node bin/probe.js all \
//     shared/playwright/checks/issues/alternate-language-links-add-index/walk.js [neighbour]
// Records: hreflang-<mode>-facts-<app>.json (record()), screens hreflang-<mode>-<step>.
const {forEachApp, launch, screen, shot, record, idle} = require('../../../probe');
const L = require('./lib.js');

const MODE = process.argv[2] || 'steps';

forEachApp(async (app) => {
    const label = `hreflang-${MODE}`;
    const o = {app: app.name, line: app.line, mode: MODE, pages: {}};
    const {page, close} = await launch(app);
    const step = async (at, fn) => {
        const s = {};
        o.pages[at] = s;
        try {
            await fn(s);
            Object.assign(s, await L.readAlternates(page, app.contextPath));
            record(`${label}-${at}`, await screen(page));
            await shot(page, `${label}-${at}`).catch(() => {});
        } catch (e) {
            s.threw = L.flat(e.message, 400);
        }
    };
    try {
        if (MODE === 'steps') {
            // 1-2. The site's address lands on the journal's home page.
            await step('1-home', async () => { await page.goto(app.url('/index.php')); await idle(page); });
            // 3. The journal's (press's, server's) name in the header; on main the menu's "Home" has
            // the same address, 3.5's menu has no "Home".
            await step('3-home-link', async (s) => {
                const name = page.locator('.pkp_site_name a').first();
                s.href = await name.getAttribute('href');
                s.menuHome = await L.menuLink(page, 'Home').getAttribute('href', {timeout: 2000}).catch(() => null);
                await name.click();
                await idle(page);
            });
            // 4. "About" › "About the Journal" (Press, Server).
            let about = null;
            await step('4-about', async (s) => {
                await L.openAboutContext(page);
                about = page.url();
                s.href = about;
            });
            // 5. "Login".
            await step('5-login', async () => {
                await page.locator('#navigationUser').getByRole('link', {name: 'Login', exact: true}).click();
                await idle(page);
            });
            // 6. OMP "Catalog", OPS "Archives" (OJS: "Archives", whose address carries an operation).
            await step('6-list', async (s) => {
                const name = app.name === 'omp' ? 'Catalog' : 'Archives';
                s.item = name;
                await L.menuLink(page, name).click();
                await idle(page);
            });
            // 7. The French alternate of the About page, typed.
            await step('7-about-fr', async (s) => {
                await page.goto(about);
                await idle(page);
                const fr = (await L.readAlternates(page, app.contextPath)).alternates.find((a) => a.hreflang === 'fr-CA');
                s.typed = fr && fr.href;
                const resp = await page.goto(fr.href);
                await idle(page);
                s.status = resp ? resp.status() : null;
                s.heading = L.flat(await page.locator('main h1, .page h1, h1').first().innerText().catch(() => null), 120);
                s.htmlLang = await page.locator('html').getAttribute('lang');
            });
            // Control: an item's own page.
            await step('control-item', async (s) => {
                s.item = await L.openFirstItem(page, app);
            });
        } else {
            await step('nb-home', async () => { await page.goto(app.url('/index.php')); await idle(page); });
            await step('nb-item', async (s) => { s.item = await L.openFirstItem(page, app); });
            if (app.name === 'ojs') {
                await step('nb-archive', async () => { await L.menuLink(page, 'Archives').click(); await idle(page); });
                await step('nb-issue', async (s) => {
                    await page.goto(app.url(`/index.php/${app.contextPath}/en/issue/archive`));
                    const link = page.locator('.obj_issue_summary a.title').first();
                    s.item = L.flat(await link.innerText(), 120);
                    await link.click();
                    await idle(page);
                });
            } else {
                await step('nb-category', async (s) => {
                    await page.goto(app.url(`/index.php/${app.contextPath}/en`));
                    await idle(page);
                    const link = page.locator('a[href*="/category/"]').first();
                    s.item = L.flat(await link.innerText().catch(() => null), 120);
                    if (!s.item) { s.note = 'no category link on the home page'; return; }
                    await link.click();
                    await idle(page);
                });
            }
            await step('nb-search', async () => { await L.search(page, 'the'); });
        }
    } finally {
        record(`${label}-facts`, o);
        await close();
    }
});
