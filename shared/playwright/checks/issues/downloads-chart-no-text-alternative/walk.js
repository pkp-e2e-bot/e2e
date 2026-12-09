// Walk of docs/issues/pkp-lib-13329-metrics-chart-no-text-alternative.md (pkp/pkp-lib#13329) on PKP's
// default test dataset.
//
// MODE=steps (default), every app: `dbarnes` sets the Default Theme's "Usage statistics display
// options" to the bar chart, and a visitor opens a published item's page and reads its "Downloads"
// chart as a screen reader gets it (the browser's accessibility tree) and as the markup holds it.
// On OJS `main`, where the Eidos theme ships, `dbarnes` then ticks "Eidos" on the Plugins list and
// chooses it under Appearance › Theme, and a visitor opens the article's "Metrics" tab and reads its
// chart the same way. A line without Eidos (3.5) records that it has none.
//
// MODE=nb, the neighbour check of the fix trial: nothing changed in the settings (the dataset's own
// "Do not display submission usage statistics chart for reader."), a visitor opens the same item's
// page; the fix must add nothing there.
//
//   PROBE_FEATURE=<dataset fleet feature> PROBE_AGENT=<id> [MODE=nb] node bin/probe.js all \
//     shared/playwright/checks/issues/downloads-chart-no-text-alternative/walk.js
//
// Records are named `c13329-*` (steps) and `c13329nb-*`; PROBE_RUN keeps runs apart.
const {forEachApp, launch, signIn, signOut, record, idle, outFile} = require('../../../probe');
const L = require('./lib');

const MODE = process.env.MODE === 'nb' ? 'nb' : 'steps';
process.on('unhandledRejection', (e) => console.log(`[warn] unhandled: ${String((e && e.message) || e).split('\n')[0]}`));

forEachApp(async (app) => {
    const P = MODE === 'nb' ? 'c13329nb' : 'c13329';
    const item = L.ITEMS[app.name];
    const facts = {app: app.name, line: app.line || 'main', mode: MODE, item};
    const fact = (k, v) => {
        facts[k] = v;
        record(`${P}-facts`, facts);
        console.log(`[fact] ${app.name} ${k}: ${JSON.stringify(v).slice(0, 1500)}`);
    };
    const {page, close} = await launch(app);
    const step = async (name, fn) => {
        try {
            const v = await fn();
            fact(name, v === undefined ? 'ok' : v);
            return v;
        } catch (e) {
            fact(name, {error: L.flat(e.message, 400)});
            await L.snap(page, `${P}-${name.replace(/[^a-z0-9]+/gi, '-')}-error`);
            return null;
        }
    };
    const visit = async (name) => {
        const res = await page.goto(app.url(`/index.php/${app.contextPath}/${item.path}`));
        await idle(page).catch(() => {});
        await L.sleep(1500);
        return {status: res ? res.status() : null, title: await page.title()};
    };

    try {
        if (MODE === 'nb') {
            await step('1-visitor opens the item page (chart option untouched)', async () => {
                const v = await visit();
                await L.snap(page, `${P}-item`);
                const main = await page.evaluate(() => ({
                    chartSections: document.querySelectorAll('section.downloads_chart').length,
                    canvases: document.querySelectorAll('canvas').length,
                    tables: [...document.querySelectorAll('table')].map((t) => t.className),
                    headings: [...document.querySelectorAll('h2, h3')].map((h) => h.innerText.replace(/\s+/g, ' ').trim()),
                }));
                return {...v, ...main, ax: await L.axReading(page, 'body')};
            });
            return;
        }

        // The Default Theme's "Downloads" chart.
        await step('1-2 dbarnes sets the bar chart', async () => {
            await signIn(page, 'dbarnes', {contextPath: app.contextPath});
            const out = await L.statsOption(page, app, 'Use bar type');
            await L.snap(page, `${P}-theme-saved`);
            await signOut(page);
            return out;
        });
        await step('3-4 visitor reads the Downloads chart', async () => {
            const v = await visit();
            await page.locator('section.downloads_chart').scrollIntoViewIfNeeded().catch(() => {});
            await L.sleep(500);
            await L.snap(page, `${P}-default-chart`);
            await page.locator('section.downloads_chart').screenshot({path: outFile(`${P}-default-chart-section.png`)}).catch(() => {});
            return {...v, markup: await L.chartMarkup(page, 'section.downloads_chart'),
                ax: await L.axReading(page, 'section.downloads_chart'), drawn: await L.drawnDefault(page)};
        });

        // The Eidos theme's "Metrics" tab (OJS, where it ships).
        if (app.name !== 'ojs') return;
        await signIn(page, 'dbarnes', {contextPath: app.contextPath});
        const rows = await step('5 Plugins: the Theme Plugins rows', async () => {
            await L.openPlugins(page, app);
            return L.themeRows(page);
        });
        const eidos = rows && rows.rows ? rows.rows.find((r) => /Eidos/.test(r.name || '')) : null;
        if (!eidos) {
            fact('5 Eidos', {notApplicable: 'no "Eidos" row under "Theme Plugins" on this line'});
            return;
        }
        await step('5 dbarnes ticks Eidos', async () => (eidos.checked ? {already: true} : L.pressBox(page, eidos.id)));
        await step('6 dbarnes chooses Eidos, Save', async () => {
            const panel = await L.openTab(page, app, 'appearance', 'theme');
            await panel.locator('select').first().waitFor({timeout: L.T});
            const before = await L.themeSelect(panel);
            await L.chooseTheme(panel, 'Eidos');
            const save = await L.saveForm(page, panel);
            await L.snap(page, `${P}-eidos-saved`);
            return {before, save, after: await L.themeSelect(panel)};
        });
        await signOut(page);
        await step('7-8 visitor reads the Metrics tab chart', async () => {
            const v = await visit();
            const tab = page.getByRole('tab', {name: /Metrics/});
            await tab.first().click();
            await idle(page).catch(() => {});
            await L.sleep(1500);
            await L.snap(page, `${P}-eidos-metrics`);
            await page.locator('.article-tab-metrics').screenshot({path: outFile(`${P}-eidos-metrics-chart.png`)}).catch(() => {});
            const panelSel = '[role="tabpanel"]:has(.article-tab-metrics)';
            return {...v, tabs: await page.getByRole('tab').allInnerTexts().catch(() => null),
                markup: await L.chartMarkup(page, '.article-tab-metrics'),
                ax: await L.axReading(page, panelSel), served: await L.servedEidosConfig(page)};
        });
    } finally {
        await close();
    }
});
