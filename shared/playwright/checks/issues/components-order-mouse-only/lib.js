// Helpers for the walk of docs/issues/pkp-lib-12664-components-order-mouse-only.md (Settings › Workflow ›
// "Submission" › "Components", a legacy grid ordered by OrderGridItemsFeature). Requiring this file runs
// nothing. The drag helper is adapted from the U72 A12 walk's lib.js, so this folder stands alone.
const {idle, screen, record, shot} = require('../../../probe');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const GRID = '#genresGridContainer';

async function snap(page, name) {
    const s = await screen(page);
    record(name, s);
    await shot(page, name).catch(() => {});
    return s;
}

/** Settings › Workflow › "Submission" › "Components", the grid loaded. Returns the side tab locator. */
async function openComponents(page, app) {
    await page.goto(app.url(`/index.php/${app.contextPath}/en/management/settings/workflow`));
    await idle(page);
    await page.locator('#submission-button').click();
    const side = page.getByRole('tab', {name: 'Components', exact: true});
    await side.click();
    await page.locator(`${GRID} tr.gridRow`).first().waitFor({timeout: 30_000});
    await idle(page);
    await sleep(500);
    return side;
}

/** The components, top to bottom, as the grid draws them (the name cell's text). */
function rowNames(page) {
    return page.locator(GRID).evaluate((root) => [...root.querySelectorAll('tr.gridRow')]
        .filter((tr) => !tr.classList.contains('ui-sortable-placeholder') && !tr.classList.contains('ui-sortable-helper'))
        .map((tr) => {
            const td = tr.querySelector('td').cloneNode(true);
            td.querySelectorAll('.row_actions, .order_message, a.show_extras, a.hide_extras').forEach((e) => e.remove());
            return td.innerText.replace(/\s+/g, ' ').trim();
        }));
}

/** What holds the focus: tag, classes, text, the accessible role and name, and the row it sits in. */
async function focused(page) {
    const f = await page.evaluate((grid) => {
        const e = document.activeElement;
        if (!e || e === document.body) return {tag: 'body'};
        const tr = e.closest('tr.gridRow');
        let row = null;
        if (tr) {
            const td = tr.querySelector('td').cloneNode(true);
            td.querySelectorAll('.row_actions, .order_message, a.show_extras, a.hide_extras').forEach((x) => x.remove());
            row = td.innerText.replace(/\s+/g, ' ').trim();
        }
        return {
            tag: e.tagName.toLowerCase(), cls: (e.getAttribute('class') || '').trim(),
            text: (e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 80),
            title: e.getAttribute('title'), ariaLabel: e.getAttribute('aria-label'),
            inGrid: !!e.closest(grid), row,
            moveHandle: e.classList.contains('pkp_linkaction_moveItem'),
            order: e.classList.contains('pkp_linkaction_orderItems'),
            done: e.classList.contains('saveButton'), cancel: e.classList.contains('cancelFormButton'),
        };
    }, GRID);
    f.aria = await page.locator(':focus').ariaSnapshot({timeout: 2000}).catch(() => null);
    return f;
}

/** Press Tab (or Shift+Tab) until `stop(f)` is true or n presses; returns every stop. */
async function tabUntil(page, stop, n = 60, shift = false) {
    const stops = [];
    for (let i = 0; i < n; i++) {
        await page.keyboard.press(shift ? 'Shift+Tab' : 'Tab');
        const f = await focused(page);
        stops.push(f);
        if (stop(f)) break;
    }
    return stops;
}

/** Whether the grid is in ordering mode ("Done" and "Cancel Ordering" shown). */
function ordering(page) {
    return page.locator(`${GRID} .order_finish_controls .saveButton`).isVisible();
}

/** Drag the row named `name` below the row named `belowName`, with the mouse, as a person would. */
async function dragBelow(page, name, belowName) {
    const row = (n) => page.locator(`${GRID} tr.gridRow`).filter({hasText: n}).first();
    const a = await row(name).boundingBox();
    const b = await row(belowName).boundingBox();
    if (!a || !b) return {noBox: true};
    const x = a.x + Math.min(a.width / 2, 300);
    await page.mouse.move(x, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, a.y + a.height / 2 + 5, {steps: 5});
    await page.mouse.move(x, b.y + b.height - 2, {steps: 30});
    await sleep(400);
    await page.mouse.up();
    await sleep(600);
    return {ok: true};
}

/** Press `key` with a save-sequence request awaited (the "Done" press); its status, never throws. */
async function awaitSave(page, act) {
    const saved = page.waitForResponse((r) => /save-?sequence/i.test(r.url()) && r.request().method() === 'POST', {timeout: 20_000}).catch(() => null);
    await act();
    const r = await saved;
    await idle(page).catch(() => {});
    await sleep(800);
    return {status: r ? r.status() : null, body: r ? ((await r.text().catch(() => '')) || '').slice(0, 160) : null};
}

module.exports = {GRID, sleep, snap, openComponents, rowNames, focused, tabUntil, ordering, dragBelow, awaitSave};
