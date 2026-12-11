// pkp/pkp-lib#12559 issue walk: at 400 % zoom (320 CSS pixels) the back office keeps its side menu at full width beside
// the content, so a page shows nothing but the menu and its content is reached only by scrolling sideways.
// Steps (docs/issues/pkp-lib-12559-backend-no-reflow-at-400-zoom.md), default dataset, a 1280 x 1024 window:
//   sign in as dbarnes on the journal's login page; zoom to 400 % (emulated: the CSS viewport 1280 / 4 = 320 x 256,
//   which is what the browser's zoom lays the page out in); read the dashboard; scroll sideways as far as it goes;
//   open Settings > Journal by its address; read it.
// Control in the same run: the dashboard at 200 % (640 x 512).
// MODE=nb (the neighbour a fix must leave alone, run alone): the dashboard and Settings > Journal at 100 % (1280 x 1024)
// and 150 % (853 x 683), where the side menu must keep its place beside the content; then at 400 % the menu must still
// be reachable: the "Site Navigation" button pressed when there is one, the menu's links read, "Active submissions"
// pressed, and Escape; before that, Tab from the top of the page, each focused control read for whether it shows.
// MODE=reach (for the Cause's reach, not the Steps): submission 1's workflow window and the dashboard's table at 400 %.
//
//   npm run fleet-prep -- --feature issues-lr1211k --dataset 7 --reset
//   PROBE_FEATURE=issues-lr1211k PROBE_AGENT=lr1211k node bin/probe.js all shared/playwright/checks/issues/backend-no-reflow-at-400-zoom/walk.js
//   (PKP_E2E_LINE=stable-3_5_0 and the line's fleet for 3.5; MODE=nb for the neighbour; PROBE_RUN=fix|nb-in|nb-out in a trial)
const {forEachApp, launch, screen, shot, record, signIn, idle} = require('../../../probe');
const L = require('./lib.js');

const MODE = process.env.MODE || 'walk';
const WINDOW = {width: 1280, height: 1024};
const at = (zoom) => ({width: Math.round(WINDOW.width / zoom), height: Math.round(WINDOW.height / zoom)});
const prefix = (app) => `/index.php/${app.contextPath}${app.line && /3_[34]/.test(app.line) ? '' : '/en'}`;

forEachApp(async (app) => {
    const o = {app: app.name, line: app.line || 'main', mode: MODE, reads: {}};
    let n = 0;
    const snap = async (page, name) => {
        const g = await L.geometry(page);
        const s = await screen(page).catch((e) => ({url: page.url(), error: String(e.message)}));
        s.geometry = g;
        const rid = `${MODE}-${String(++n).padStart(2, '0')}-${name}`;
        record(rid, s);
        await shot(page, rid).catch(() => {});
        o.reads[name] = g;
        console.log(`[lr1211k ${app.name} ${o.line}] ${name}`, JSON.stringify(L.brief(g)));
        return g;
    };
    const session = async (zoom, fn) => {
        const {page, close} = await launch(app);
        try {
            await page.setViewportSize(WINDOW);
            // Step 1 at 100 %, then step 2: the zoom.
            await signIn(page, 'dbarnes', {contextPath: app.contextPath});
            await idle(page).catch(() => {});
            await page.setViewportSize(at(zoom));
            await page.waitForTimeout(500);
            await fn(page);
        } finally {
            await close();
        }
    };
    const dashboard = async (page) => {
        if (!/\/dashboard\//.test(page.url())) await page.goto(app.url(`${prefix(app)}/dashboard/editorial`));
        await idle(page);
        await page.locator('#app-main h1, #app-main .pkpHeader').first().waitFor({timeout: 30_000}).catch(() => {});
        await idle(page);
    };

    const settings = async (page) => {
        await page.goto(app.url(`${prefix(app)}/management/settings/context`));
        await idle(page);
        await page.locator('#app-main .pkpForm').first().waitFor({timeout: 30_000}).catch(() => {});
        await idle(page);
    };

    if (MODE === 'walk') {
        await session(4, async (page) => {
            await dashboard(page);
            await page.locator('#app-main tbody tr').first().waitFor({timeout: 20_000}).catch(() => {});
            await snap(page, 'dashboard-400');                    // step 3
            o.reads.scrolled = await L.scrollRight(page);         // step 4
            await snap(page, 'dashboard-400-scrolled');
            await page.evaluate(() => window.scrollTo(0, 0));
            await settings(page);                                 // step 5
            await snap(page, 'settings-400');                     // step 6
        });
        await session(2, async (page) => {                        // control
            await dashboard(page);
            await page.locator('#app-main tbody tr').first().waitFor({timeout: 20_000}).catch(() => {});
            await snap(page, 'dashboard-200');
        });
    } else if (MODE === 'nb') {
        for (const [zoom, label] of [[1, '100'], [1.5, '150']]) {
            await session(zoom, async (page) => {
                await dashboard(page);
                await page.locator('#app-main tbody tr').first().waitFor({timeout: 20_000}).catch(() => {});
                await snap(page, `nb-dashboard-${label}`);
                await settings(page);
                await snap(page, `nb-settings-${label}`);
            });
        }
        await session(4, async (page) => {
            await dashboard(page);
            // Keyboard with the menu as the page first shows it: a control focused out of sight is a fault.
            o.reads.tab = await L.tabWalk(page, 8);
            console.log(`[lr1211k ${app.name} ${o.line}] tab`, JSON.stringify(o.reads.tab.map((t) => `${t.name}:${t.inMenu ? 'menu' : 'page'}:${t.shows ? 'shows' : 'HIDDEN'}`)));
            o.reads.toggle = await L.pressToggle(page);
            console.log(`[lr1211k ${app.name} ${o.line}] toggle`, JSON.stringify(o.reads.toggle));
            o.reads.menu400 = await L.menuLinks(page);
            console.log(`[lr1211k ${app.name} ${o.line}] menu-400`, JSON.stringify(o.reads.menu400.map((m) => `${m.name}:${m.inWindow ? 'in' : 'out'}`)));
            await snap(page, 'nb-menu-open-400');
            o.reads.press = await L.pressMenuItem(page, /^\d*\s*Active submissions/i);
            await idle(page).catch(() => {});
            console.log(`[lr1211k ${app.name} ${o.line}] press`, JSON.stringify(o.reads.press));
            await snap(page, 'nb-menu-pressed-400');
            if (o.reads.toggle.found) {
                o.reads.reopen = await L.pressToggle(page, true);
                o.reads.escape = await L.escapeCloses(page);
                console.log(`[lr1211k ${app.name} ${o.line}] escape`, JSON.stringify(o.reads.escape));
            }
        });
    } else if (MODE === 'reach') {
        await session(4, async (page) => {
            await page.goto(app.url(`${prefix(app)}/dashboard/editorial?workflowSubmissionId=1`));
            await idle(page);
            await page.getByRole('dialog').first().waitFor({timeout: 30_000}).catch(() => {});
            await idle(page);
            await page.waitForTimeout(800);
            const g = await snap(page, 'reach-workflow-400');
            o.reads.workflowWide = await L.widest(page, '[role="dialog"]');
            console.log(`[lr1211k ${app.name} ${o.line}] workflow wide`, JSON.stringify(o.reads.workflowWide), g.dialog && g.dialog.scrollWidth);
        });
    }
    record('lr1211k', o, {merge: true});
});
