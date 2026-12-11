// Helpers for walk.js (pkp/pkp-lib#12559). Runs nothing when required.

// The layout as numbers: the window, the page's own width, and the boxes of the header, the side menu, the main
// area, the page heading, the dashboard's table and an open dialog (each {x, w, right, h, inView}: inView when
// its left edge is inside the window and at least half of it shows).
async function geometry(page) {
    return page.evaluate(() => {
        const vw = window.innerWidth;
        const box = (el) => {
            if (!el) return null;
            const r = el.getBoundingClientRect();
            if (!r.width && !r.height) return {w: 0, h: 0, hidden: true};
            const shown = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0));
            return {x: Math.round(r.left + window.scrollX), w: Math.round(r.width), right: Math.round(r.right + window.scrollX),
                h: Math.round(r.height), inView: r.left >= 0 && r.left < vw && shown >= r.width / 2};
        };
        const vis = (sel) => [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden');
        const main = document.querySelector('#app-main');
        const h1 = main && vis('#app-main h1');
        const dialog = vis('[role="dialog"]');
        const dh = dialog && [...dialog.querySelectorAll('h1, h2')].find((e) => e.getClientRects().length);
        const mainStyle = main && getComputedStyle(main);
        const pad = mainStyle ? parseFloat(mainStyle.paddingLeft) + parseFloat(mainStyle.paddingRight) : 0;
        const lines = (el) => {
            if (!el) return null;
            const lh = parseFloat(getComputedStyle(el).lineHeight) || 20;
            return Math.round(el.getBoundingClientRect().height / lh);
        };
        return {
            url: location.pathname + location.search,
            viewport: {w: vw, h: window.innerHeight},
            docScrollWidth: document.documentElement.scrollWidth,
            scrollX: Math.round(window.scrollX),
            header: box(document.querySelector('.app__header')),
            sideNav: box(document.querySelector('#app-nav')),
            sideNavStyle: (() => {
                const e = document.querySelector('#app-nav');
                if (!e) return null;
                const s = getComputedStyle(e);
                return {position: s.position, flex: s.flex, height: s.height};
            })(),
            main: box(main),
            mainContentWidth: main ? Math.round(main.clientWidth - pad) : null,
            heading: h1 ? {text: h1.innerText.replace(/\s+/g, ' ').trim().slice(0, 80), ...box(h1), lines: lines(h1)} : null,
            table: box(main && vis('#app-main table')),
            dialog: dialog ? {...box(dialog), heading: dh ? dh.innerText.replace(/\s+/g, ' ').trim().slice(0, 100) : null,
                headingBox: box(dh), headingLines: lines(dh), scrollWidth: dialog.scrollWidth} : null,
        };
    });
}

// The few numbers a log line needs.
function brief(g) {
    return {vw: g.viewport.w, doc: g.docScrollWidth, scrollX: g.scrollX, nav: g.sideNav && g.sideNav.w,
        main: g.main && [g.main.x, g.main.w], content: g.mainContentWidth,
        h1: g.heading && [g.heading.text.slice(0, 30), g.heading.x, g.heading.w, g.heading.lines, g.heading.inView],
        table: g.table && [g.table.x, g.table.w], dialog: g.dialog && [g.dialog.x, g.dialog.w, g.dialog.heading && g.dialog.heading.slice(0, 30), g.dialog.headingLines]};
}

// Step 4: scroll the page sideways as far as it goes; returns how far it went.
async function scrollRight(page) {
    await page.mouse.move(10, 200);
    for (let i = 0; i < 20; i++) await page.mouse.wheel(200, 0);
    await page.waitForTimeout(400);
    return page.evaluate(() => ({scrollX: Math.round(window.scrollX), max: document.documentElement.scrollWidth - window.innerWidth}));
}

// The side menu's links and buttons, each with its box and whether it shows in the window.
async function menuLinks(page) {
    return page.evaluate(() => {
        const vw = window.innerWidth, vh = window.innerHeight;
        return [...document.querySelectorAll('#app-nav a, #app-nav button')].filter((e) => e.getClientRects().length).map((e) => {
            const r = e.getBoundingClientRect();
            return {name: e.innerText.replace(/\s+/g, ' ').trim().slice(0, 40), x: Math.round(r.left), w: Math.round(r.width),
                y: Math.round(r.top), inWindow: r.left >= 0 && r.right <= vw + 1 && r.top < vh};
        });
    });
}

// Presses a side-menu item by name; returns where the page went.
async function pressMenuItem(page, name) {
    const item = page.locator('#app-nav').getByRole('link', {name}).or(page.locator('#app-nav').getByRole('button', {name})).first();
    const out = {count: await item.count()};
    if (!out.count) return out;
    const before = page.url();
    try {
        await item.click({timeout: 5000});
        await page.waitForTimeout(1500);
        out.ok = true;
    } catch (e) {
        out.ok = false;
        out.error = String(e.message).split('\n')[0].slice(0, 200);
    }
    out.from = before.replace(/^https?:\/\/[^/]+/, '');
    out.to = page.url().replace(/^https?:\/\/[^/]+/, '');
    return out;
}

module.exports = {geometry, brief, scrollRight, menuLinks, pressMenuItem};

// The "Site Navigation" button a narrow window may show in the header: presses it when it shows (with want, only when
// its aria-expanded is not already that); returns what it saw.
async function pressToggle(page, want = null) {
    const t = page.locator('header').getByRole('button', {name: 'Site Navigation'});
    const out = {found: await t.count() > 0};
    if (!out.found) return out;
    out.visible = await t.isVisible();
    if (!out.visible) return out;
    out.before = await t.getAttribute('aria-expanded');
    if (want !== null && out.before === String(want)) return {...out, after: out.before, pressed: false};
    await t.click({timeout: 5000});
    await page.waitForTimeout(500);
    out.after = await t.getAttribute('aria-expanded');
    return out;
}

// Escape with the menu open: the menu goes back out of the window and the button says so.
async function escapeCloses(page) {
    const nav = () => page.evaluate(() => { const r = document.querySelector('#app-nav').getBoundingClientRect(); return Math.round(r.right); });
    const before = await nav();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    return {navRightBefore: before, navRightAfter: await nav(),
        expanded: await page.locator('header').getByRole('button', {name: 'Site Navigation'}).getAttribute('aria-expanded').catch(() => null)};
}

// The elements under a root that run past the window's right edge (the first few, outermost first).
async function widest(page, root) {
    return page.evaluate((root) => {
        const vw = window.innerWidth;
        return [...document.querySelectorAll(`${root} *`)].filter((e) => e.getBoundingClientRect().right > vw + 2)
            .slice(0, 8).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).replace(/\s+/g, '.').slice(0, 60)} right=${Math.round(e.getBoundingClientRect().right)}`);
    }, root);
}

module.exports = {...module.exports, pressToggle, escapeCloses, widest};

// Keyboard from the top of the page: presses Tab n times and records where focus lands each time (inside the side
// menu or not, and whether the focused control shows in the window).
async function tabWalk(page, n = 8) {
    await page.evaluate(() => { window.scrollTo(0, 0); document.activeElement && document.activeElement.blur(); });
    await page.locator('body').focus().catch(() => {});
    const out = [];
    for (let i = 0; i < n; i++) {
        await page.keyboard.press('Tab');
        out.push(await page.evaluate(() => {
            const e = document.activeElement;
            if (!e || e === document.body) return {name: null};
            const r = e.getBoundingClientRect();
            return {name: (e.innerText || e.getAttribute('aria-label') || e.placeholder || e.tagName).replace(/\s+/g, ' ').trim().slice(0, 30),
                inMenu: !!e.closest('#app-nav'), shows: r.right > 0 && r.left < window.innerWidth && r.width > 0};
        }));
    }
    return out;
}

module.exports = {...module.exports, tabWalk};
