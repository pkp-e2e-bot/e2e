// Helpers for walk.js (issue report docs/issues/2026-10-27-pkp-lib-12647.md). Runs nothing when required.

const MENU = '[role="menu"]';

/** Where the focus is and whether a "…" menu is open, as data. */
function focusFacts(page, trigger) {
    return page.evaluate(
        ({sel, triggerId}) => {
            const a = document.activeElement;
            const menu = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length) || null;
            const trig = triggerId ? document.getElementById(triggerId) : null;
            const name = (el) =>
                el ? `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') || el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 50)}"` : null;
            return {
                menuOpen: !!menu,
                menuItems: menu ? [...menu.querySelectorAll('[role="menuitem"]')].map((i) => i.innerText.replace(/\s+/g, ' ').trim()) : null,
                focused: name(a),
                focusInMenu: !!(menu && menu.contains(a)),
                focusOnTrigger: !!(trig && a === trig),
                triggerExpanded: trig ? trig.getAttribute('aria-expanded') : null,
                // the focused element's row and column in the list's table, when it sits in one
                focusRow: a && a.closest('tr') ? [...a.closest('tbody, table').querySelectorAll('tr')].indexOf(a.closest('tr')) : null,
            };
        },
        {sel: MENU, triggerId: trigger},
    );
}

/**
 * Serves the page's own bundle with reka-ui's menu content letting Tab through, the one
 * change reka-ui 2.10.1 made to it for a non-modal menu (`Menu/MenuContentImpl.js`:
 * `if (event.key === "Tab" && rootContext.modal.value) event.preventDefault();`, where
 * 2.8.0 has no `modal` condition). DropdownActions is non-modal, so for it the line reads
 * as never preventing. Returns a promise of whether the bundle held the 2.8.0 line once.
 */
async function serveRekaTabChange(page) {
    let resolve;
    const patched = new Promise((r) => (resolve = r));
    await page.route('**/js/build.js*', async (route) => {
        const res = await route.fetch();
        const body = await res.text();
        const re = /(data-reka-menu-content\]`\)===(\w+)\.currentTarget[\s\S]{0,800}?)(\w+)\.key===`Tab`&&\3\.preventDefault\(\)/g;
        const hits = body.match(re) || [];
        resolve(hits.length);
        await route.fulfill({response: res, body: body.replace(re, '$1!1&&$3.preventDefault()')});
    });
    return patched;
}

/** Presses Tab from the top of the page until the focus is on `locator`; returns the presses taken. */
async function tabTo(page, locator, max = 150) {
    await page.locator('body').evaluate(() => {
        document.activeElement && document.activeElement.blur && document.activeElement.blur();
        window.scrollTo(0, 0);
    });
    const handle = await locator.elementHandle();
    for (let n = 1; n <= max; n++) {
        await page.keyboard.press('Tab');
        if (await handle.evaluate((el) => document.activeElement === el)) return n;
    }
    throw new Error(`the "…" button never took the focus in ${max} Tab presses`);
}

module.exports = {MENU, focusFacts, serveRekaTabChange, tabTo};
