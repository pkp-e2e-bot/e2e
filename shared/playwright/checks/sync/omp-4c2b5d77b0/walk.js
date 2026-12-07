// Issue report docs/issues/2026-09-25-omp-series-page-blank.md (pkp/e2e#1156; spec U17 OMP9): a press's
// series page shows no series name, description or ISSN, and ignores the series' book order. Takes the
// report's Steps on PKP's default test dataset (a dataset fleet), OMP only (series are a press's):
//   1-2  sign in as dbarnes; Settings › Press › "Series", "Psychology" › "Edit": cover PNG, Online ISSN,
//        Print ISSN, Description; "Order of monographs" left on "Title (A-Z)"; "Save"
//   3-5  book 5 "Bomb Canada…": "Unpublish"; "Catalog Entry": "Series" "Psychology", "Date Published"
//        2020-01-10, "Save"; "Publish"
//   6    signed out: /catalog/series/psy; control: book 5's page, its "Series" item
// WALK=neighbour runs alone (fix in and out), on a freshly reset fleet: what the fix must leave as it
// is: "Add Series" with the path "psy" another series holds is still refused with "The series path
// already exists. Please enter a unique path.", the same window with a new path saves, and an address
// no series has still lands on the Catalog page.
// Records the screens and the server log; asserts nothing.
//
// Reset first:  npm run fleet-prep -- --feature <feature> --dataset <n> --reset
// Run (main):   PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js omp shared/playwright/checks/sync/omp-4c2b5d77b0/walk.js
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=<3.5 feature> PROBE_AGENT=<id> node bin/probe.js omp …/walk.js
const path = require('path');
const {forEachApp, launch, signIn, signOut, screen, shot, record, idle, note, serverLog} = require('../../../probe');
const L = require('./lib.js');

const MODE = process.env.WALK || 'walk';
const REPO = path.resolve(__dirname, '../../../../..');
const PNG = path.join(REPO, 'apps/omp/playwright/fixtures/files/profile-image-400.png');

forEachApp(async (app) => {
    if (!app.dataset) throw new Error('walk.js runs on a dataset fleet (fleet-prep --dataset n --reset)');
    if (app.name !== 'omp') {
        note(`omp9 series page: ${app.name} skipped, series pages are a press's`);
        return;
    }
    const facts = {app: app.name, line: app.line || 'main', mode: MODE, steps: {}};
    const fact = (k, v) => {
        facts.steps[k] = v;
        console.log(`[fact] ${app.name} ${k}: ${JSON.stringify(v).slice(0, 2000)}`);
    };
    const log = serverLog(app);
    const {page, close} = await launch(app);
    const step = async (label, action) => {
        const from = log.mark();
        try {
            const out = await action();
            fact(label, out === undefined ? 'done' : out);
        } catch (e) {
            fact(`${label} threw`, String(e.message).split('\n')[0]);
        }
        const lines = log.since(from);
        if (lines.length) fact(`${label} server log`, lines.map((l) => L.flat(l, 300)));
    };
    const notices = async () => (await screen(page)).notices;
    try {
        await step('1 sign in as dbarnes', () => signIn(page, 'dbarnes', {contextPath: L.CTX}));
        const tab = L.seriesTab(page, app);

        if (MODE === 'walk') {
            await step('1 Series tab, Psychology › Edit', async () => {
                await tab.goto();
                const win = await tab.openEdit(L.SERIES.title);
                return {heading: L.flat(await win.heading().innerText().catch(() => null)), window: await L.readSeriesWindow(page)};
            });
            await step('2 cover, description, ISSNs; Save', async () => {
                const {SectionWindow} = require(path.join(__dirname, '..', '..', '..', 'pages', 'SectionsPages.js'));
                const win = new SectionWindow(page, {formId: 'seriesForm'});
                const upload = await L.uploadCover(page, PNG);
                // The ISSN boxes first: the description's French twin opens on focus and covers them.
                await win.type('onlineIssn', L.VALUES.onlineIssn);
                await win.type('printIssn', L.VALUES.printIssn);
                await win.typeRichText('description[en]', L.VALUES.description);
                const filled = await L.readSeriesWindow(page);
                await screen(page);
                const r = await win.save();
                await L.sleep(1500);
                return {upload, filled, saveStatus: r.status(), windowOpen: await win.form().isVisible().catch(() => false), notices: await notices()};
            });
            record('omp9-s2-after-save', await screen(page));
            await step('2 reopened window (saved values)', async () => {
                await tab.reload();
                const win = await tab.openEdit(L.SERIES.title);
                await win.richTextId('description[en]').catch(() => null); // the editor holds the saved text once initialised
                await L.sleep(500);
                const w = await L.readSeriesWindow(page);
                await page.locator('form#seriesForm').getByRole('link', {name: 'Cancel', exact: true}).click().catch(() => {});
                return w;
            });
            await step(`3 book ${L.BOMB.sid}: Unpublish`, async () => {
                await L.openWorkflow(page, app, L.BOMB.sid);
                return {status: await L.unpublish(page)};
            });
            await step('4 Catalog Entry: Series Psychology, Date Published; Save', () => L.placeInSeries(page, app, L.BOMB.sid, L.SERIES.title, L.VALUES.bombDate));
            await step('5 Publish', () => L.publish(page));
            await step('6 sign out', () => signOut(page));
            await step('6 the series page', async () => {
                const r = await L.readSeriesPage(page, app, L.SERIES.path);
                await shot(page, 'omp9-s6-series-page').catch(() => {});
                record('omp9-s6-series-page', await screen(page));
                return r;
            });
            await step('control: book 5 page, Series item', () => L.readBookSeries(page, app, L.BOMB.sid));
        } else {
            await step('nb Add Series with the path "psy": Save', async () => {
                await tab.goto();
                const win = await tab.openAdd();
                await win.type('title[en]', 'u17ir7h Copy');
                await win.type('path', L.SERIES.path);
                const r = await win.save();
                await L.sleep(1500);
                return {saveStatus: r.status(), windowOpen: await win.form().isVisible().catch(() => false), window: await L.readSeriesWindow(page), notices: await notices()};
            });
            record('omp9-nb-taken-path', await screen(page));
            await step('nb same window, path "u17ir7h-copy": Save', async () => {
                const {SectionWindow} = require(path.join(__dirname, '..', '..', '..', 'pages', 'SectionsPages.js'));
                const win = new SectionWindow(page, {formId: 'seriesForm'});
                await win.type('path', 'u17ir7h-copy');
                const r = await win.save();
                await L.sleep(1500);
                return {saveStatus: r.status(), windowOpen: await win.form().isVisible().catch(() => false), notices: await notices(), rows: (await tab.titleCells().allInnerTexts()).map((x) => L.flat(x, 80))};
            });
            await step('nb sign out', () => signOut(page));
            await step('nb an address no series has', async () => {
                const r = await L.readSeriesPage(page, app, 'u17ir7h-none');
                return {status: r.status, url: r.url, h1: r.h1, tabTitle: r.tabTitle};
            });
        }
    } finally {
        record(`omp9-${MODE}-facts`, facts);
        await close();
    }
});
