// Issue report docs/issues/2026-10-27-pkp-lib-12647.md (U53 A22): Tab in an open "…" ("More Actions")
// menu does nothing, the menu stays open. Takes the report's Steps on PKP's default test dataset
// (a dataset fleet, harness.md "Dataset fleets"), as `admin`. The kit builds nothing.
//
//   1. sign in as admin, open Settings › Users & Roles
//   2. Tab until the first row's "…" button has the focus, Enter: the menu, the focus
//   3. Tab: the menu open or closed, where the focus is
//   4. the menu opened again the same way, Shift+Tab: the same read
//   control: the menu opened again, Escape: the menu closed, the focus on the "…" button
//
// `lib` as an argument serves the page's bundle with reka-ui 2.10.1's change to the menu's Tab
// handling (lib.js serveRekaTabChange): the team's route, pkp/pkp-lib#13634, emulated in the browser.
// `neighbour` (run alone, with `lib` and without): what the change must leave alone, on the same menu:
//   ArrowDown moves the highlight to "Email"; Enter on it opens the Email window and closes the menu;
//   a reopened menu's Escape returns the focus to the "…" button.
//
// Reset first:  npm run fleet-prep -- --feature issues-hr1209f --dataset 8 --reset
// Run (main):   bin/app-lock.sh shared ojs,omp,ops -- env PROBE_FEATURE=issues-hr1209f PROBE_AGENT=hr1209f \
//                 node bin/probe.js all shared/playwright/checks/sync/ui-library-1006/walk.js [lib] [neighbour]
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-hr1209f-3_5 PROBE_AGENT=hr1209f \
//                 node bin/probe.js all shared/playwright/checks/sync/ui-library-1006/walk.js
// Facts: .reports/<feature>/hr1209f/facts[-neighbour][-<run>]-<app>.json
const {forEachApp, launch, signIn, screen, shot, record, idle} = require('../../../probe');
const {MENU, focusFacts, serveRekaTabChange, tabTo} = require('./lib');

const lib = process.argv.includes('lib');
const neighbour = process.argv.includes('neighbour');
const ACCESS = '/index.php/publicknowledge/en/management/settings/access';

forEachApp(async (app) => {
    if (!app.dataset) throw new Error('walk.js runs on a dataset fleet');
    const facts = {app: app.name, line: app.line || 'main', mode: neighbour ? 'neighbour' : 'steps', lib};
    const fact = (k, v) => {
        facts[k] = v;
        console.log(`[fact] ${k}: ${JSON.stringify(v).slice(0, 1500)}`);
    };
    const step = async (key, fn) => {
        try {
            fact(key, await fn());
        } catch (e) {
            fact(`${key} error`, String(e).slice(0, 500));
        }
    };

    const {page, close} = await launch(app);
    try {
        const patched = lib ? serveRekaTabChange(page) : null;
        // 1
        await signIn(page, 'admin', {contextPath: 'publicknowledge'});
        await page.goto(app.url(ACCESS));
        await idle(page);
        if (patched) fact('bundle lines changed', await patched);
        const trigger = page.locator('main table tbody').getByRole('button', {name: /Options|More Actions|management\.options/}).first();
        await trigger.waitFor({timeout: 60_000});
        let triggerId = await trigger.evaluate((b) => b.id || (b.id = 'hr1209f-trigger'));
        fact('1 first row', await trigger.evaluate((b) => b.closest('tr').innerText.replace(/\s+/g, ' ').trim().slice(0, 80)));
        record(neighbour ? '1-users-roles-neighbour' : '1-users-roles', await screen(page));

        const open = async () => {
            if ((await focusFacts(page, triggerId)).menuOpen) await page.keyboard.press('Escape');
            const presses = await tabTo(page, trigger);
            await page.keyboard.press('Enter');
            await page.locator(MENU).first().waitFor({timeout: 10_000}).catch(() => {});
            await page.waitForTimeout(300);
            return {presses, ...(await focusFacts(page, triggerId))};
        };
        const after = async (key) => {
            await page.keyboard.press(key);
            await page.waitForTimeout(500);
            return focusFacts(page, triggerId);
        };

        if (!neighbour) {
            // 2
            await step('2 Tab to the "…" button, Enter', open);
            await shot(page, '2-menu-open').catch(() => {});
            // 3
            await step('3 Tab', () => after('Tab'));
            await shot(page, '3-after-tab').catch(() => {});
            // 4
            await step('4 reopened', open);
            await step('4 Shift+Tab', () => after('Shift+Tab'));
            await shot(page, '4-after-shift-tab').catch(() => {});
            // control
            await step('control reopened', open);
            await step('control Escape', () => after('Escape'));
        } else {
            await step('n1 Tab to the "…" button, Enter', open);
            await step('n2 ArrowDown', async () => ({
                ...(await after('ArrowDown')),
                highlighted: await page.evaluate((sel) => document.querySelector(`${sel} [role="menuitem"][data-highlighted]`)?.innerText.trim() || null, MENU),
            }));
            await step('n3 Enter on the highlighted item', async () => {
                const f = await after('Enter');
                await page.waitForTimeout(1500);
                return {
                    ...f,
                    dialogs: await page.evaluate(() =>
                        [...document.querySelectorAll('[role="dialog"]')].filter((d) => d.getClientRects().length).map((d) => d.innerText.replace(/\s+/g, ' ').trim().slice(0, 60)),
                    ),
                };
            });
            await shot(page, 'n3-email-window').catch(() => {});
            await page.goto(app.url(ACCESS));
            await idle(page);
            await trigger.waitFor({timeout: 60_000});
            triggerId = await trigger.evaluate((b) => b.id || (b.id = 'hr1209f-trigger'));
            await step('n4 reopened', open);
            await step('n4 Escape', () => after('Escape'));
        }
    } finally {
        record(neighbour ? 'facts-neighbour' : 'facts', facts);
        await close();
    }
});
