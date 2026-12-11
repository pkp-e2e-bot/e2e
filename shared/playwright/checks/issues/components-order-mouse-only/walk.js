// Issue report docs/issues/pkp-lib-12664-components-order-mouse-only.md (pkp/pkp-lib#12664): its Steps, on
// PKP's default test dataset (a dataset fleet, harness.md "Dataset fleets"), as `dbarnes`, OJS, OMP and OPS:
//
//   steps      (default) Settings › Workflow › "Submission" › "Components"; keyboard only from here: Tab to
//              "Order", Enter; Tab stop by stop to "Done", recording each stop's role and name; back to the
//              first component's control that moves it down ("Decrease position of …") and Enter, or, where
//              no such control exists, to the first row's move handle and ArrowDown, Space, Enter; Tab to
//              "Done", Enter; reload and read the order.
//   neighbour  what the fix must leave alone: (a) before "Order" is pressed, Tab reaches no ordering
//              control in the rows; (b) a mouse drag in ordering mode, then "Cancel Ordering", puts the
//              order back and leaves no ordering control behind; (c) a mouse drag, then "Done", saves the
//              new order.
//
// Reset first:  npm run fleet-prep -- --feature issues-lr1211j --dataset 6 --reset
// Run:          PROBE_FEATURE=issues-lr1211j PROBE_AGENT=lr1211j node bin/probe.js all shared/playwright/checks/issues/components-order-mouse-only/walk.js [neighbour]
// 3.5:          PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lr1211j-3_5 … (same command)
// Facts: .reports/<feature>/lr1211j/{steps,neighbour}[-<run>]-<app>.json, with screens and shots.
const {forEachApp, launch, signIn, signOut, record} = require('../../../probe');
const L = require('./lib');

const MODE = process.argv.slice(2).includes('neighbour') ? 'neighbour' : 'steps';
const short = (s) => ({tag: s.tag, cls: s.cls, text: s.text, aria: s.aria, row: s.row, inGrid: s.inGrid});
const orderControl = (s) => s.moveHandle || /position of/i.test(s.aria || '') || /position of/i.test(s.text || '');

async function steps(app, page, f) {
    await signIn(page, 'dbarnes', {contextPath: app.contextPath});
    // 2
    await L.openComponents(page, app);
    f.before = await L.rowNames(page);
    f.screenBefore = (await L.snap(page, 'steps-2-components')).aria;
    // 3: the focus sits on the "Components" side tab just pressed
    const toOrder = await L.tabUntil(page, (s) => s.order, 40);
    f.step3 = {stopsToOrder: toOrder.length, reachedOrder: !!toOrder.length && toOrder[toOrder.length - 1].order};
    if (!f.step3.reachedOrder) throw new Error('Tab never reached "Order"');
    await page.keyboard.press('Enter');
    await L.sleep(800);
    f.step3.ordering = await L.ordering(page);
    f.step3.finishControls = await page.locator(`${L.GRID} .order_finish_controls`).innerText().then((t) => t.replace(/\s+/g, ' ').trim()).catch(() => null);
    await L.snap(page, 'steps-3-ordering');
    // 4
    const stops = await L.tabUntil(page, (s) => s.done, 80);
    f.step4 = {stops: stops.map(short), reachedDone: !!stops.length && stops[stops.length - 1].done};
    f.step4.orderControls = stops.filter(orderControl).map(short);
    // 5
    const first = f.before[0];
    let idx = stops.findIndex((s) => /decrease position of/i.test(s.aria || '') && s.row === first);
    let kind = 'moveDown';
    if (idx < 0) {
        idx = stops.findIndex((s) => s.moveHandle && s.row === first);
        kind = 'handle';
    }
    f.step5 = {control: kind, reached: idx >= 0};
    if (idx >= 0) {
        for (let i = 0; i < stops.length - 1 - idx; i++) await page.keyboard.press('Shift+Tab');
        f.step5.focus = short(await L.focused(page));
        const keys = kind === 'moveDown' ? ['Enter'] : ['ArrowDown', 'Space', 'Enter'];
        f.step5.presses = [];
        for (const k of keys) {
            await page.keyboard.press(k);
            await L.sleep(600);
            f.step5.presses.push({key: k, order: await L.rowNames(page), focus: short(await L.focused(page)), ordering: await L.ordering(page), url: page.url()});
        }
    }
    f.step5.orderAfter = await L.rowNames(page);
    await L.snap(page, 'steps-5-after-keys');
    // 6
    if (await L.ordering(page)) {
        const toDone = await L.tabUntil(page, (s) => s.done, 80);
        f.step6 = {reachedDone: !!toDone.length && toDone[toDone.length - 1].done};
        f.step6.save = await L.awaitSave(page, () => page.keyboard.press('Enter'));
    } else {
        f.step6 = {notOrdering: true};
    }
    await L.openComponents(page, app);
    f.after = await L.rowNames(page);
    await L.snap(page, 'steps-6-reloaded');
    f.firstMovedDown = f.after[1] === first;
    f.unchanged = JSON.stringify(f.after) === JSON.stringify(f.before);
}

async function neighbour(app, page, f) {
    await signIn(page, 'dbarnes', {contextPath: app.contextPath});
    await L.openComponents(page, app);
    f.before = await L.rowNames(page);
    const [one, two] = f.before;
    // a
    const toOrder = await L.tabUntil(page, (s) => s.order, 40);
    const rows = await L.tabUntil(page, (s) => !s.inGrid, 60);
    f.a = {orderControlsBeforeOrder: [...toOrder, ...rows].filter(orderControl).map(short)};
    // b
    await page.locator(`${L.GRID} a.pkp_linkaction_orderItems`).click();
    await L.sleep(800);
    f.b = {ordering: await L.ordering(page), drag: await L.dragBelow(page, one, two)};
    f.b.afterDrag = await L.rowNames(page);
    await page.locator(`${L.GRID} .order_finish_controls .cancelFormButton`).click();
    await L.sleep(1000);
    f.b.afterCancel = await L.rowNames(page);
    f.b.orderingAfterCancel = await L.ordering(page);
    f.b.visibleOrderControlsAfterCancel = await page.locator(`${L.GRID} tr.gridRow`).locator('a.pkp_linkaction_moveItem:visible, button:visible').count();
    f.b.restored = JSON.stringify(f.b.afterCancel) === JSON.stringify(f.before);
    await L.snap(page, 'neighbour-b-cancelled');
    // c
    await page.locator(`${L.GRID} a.pkp_linkaction_orderItems`).click();
    await L.sleep(800);
    f.c = {drag: await L.dragBelow(page, one, two)};
    f.c.afterDrag = await L.rowNames(page);
    f.c.save = await L.awaitSave(page, () => page.locator(`${L.GRID} .order_finish_controls .saveButton`).click());
    await L.openComponents(page, app);
    f.c.afterReload = await L.rowNames(page);
    f.c.saved = f.c.afterReload[0] === two && f.c.afterReload[1] === one;
    await L.snap(page, 'neighbour-c-saved');
}

forEachApp(async (app) => {
    const f = {app: app.name, line: app.line || 'main', mode: MODE};
    const {page, close} = await launch(app);
    page.setDefaultTimeout(30_000);
    try {
        await (MODE === 'neighbour' ? neighbour : steps)(app, page, f);
        await signOut(page).catch(() => {});
    } catch (e) {
        f.error = String(e.stack || e).slice(0, 900);
        await L.snap(page, `${MODE}-error`).catch(() => {});
    } finally {
        record(MODE, f);
        console.log(`[${MODE}]`, JSON.stringify(f, (k, v) => (k === 'screenBefore' ? undefined : v), 1).slice(0, 6000));
        await close();
    }
});
