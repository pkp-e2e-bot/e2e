// Helpers of walk.js (issue report docs/issues/pkp-lib-13329-metrics-chart-no-text-alternative.md).
// Requiring this file runs nothing. Every helper drives the screens a person uses, or reads the page
// as a screen reader and the browser's accessibility tree get it.
// Copied so this folder stands alone:
//   openTab, saveForm, themeSelect, chooseTheme, GRID, openPlugins, themeRows, rowLoc, pressBox:
//     ../../U76/K1/lib.js;
//   the "Usage statistics display options" save: setBarChart of ../downloads-chart-empty-on-first-of-month/lib.js.
const {screen, shot, record, idle} = require('../../../probe');

const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (t, n = 400) => (t == null ? t : String(t).replace(/\s+/g, ' ').trim().slice(0, n));
const rel = (u) => (u ? String(u).replace(/^https?:\/\/[^/]+/, '') : u);

/** The published item each app's steps open (default dataset, `main` and `stable-3_5_0`). */
const ITEMS = {
    ojs: {id: 1, path: 'article/view/1', title: 'The Signalling Theory Dividends'},
    omp: {id: 14, path: 'catalog/book/14', title: 'From Bricks to Brains'},
    ops: {id: 2, path: 'preprint/view/2', title: 'The Facets Of Job Satisfaction'},
};

async function snap(page, name, extra = {}) {
    const s = await screen(page).catch((e) => ({url: page.url(), screenError: flat(e.message, 300)}));
    record(name, {...s, ...extra});
    await shot(page, name).catch(() => {});
    return s;
}

/** Settings › Website on a top tab and a side tab; returns the side tab's panel. */
async function openTab(page, app, topId, sideId) {
    await page.goto(app.url(`/index.php/${app.contextPath}/en/management/settings/website`));
    await idle(page);
    const top = page.locator(`#${topId}-button`).first();
    await top.waitFor({timeout: T});
    if ((await top.getAttribute('aria-selected')) !== 'true') { await top.click(); await idle(page); }
    if (sideId) {
        const side = page.locator(`#${sideId}-button`).first();
        await side.waitFor({timeout: T});
        if ((await side.getAttribute('aria-selected')) !== 'true') { await side.click(); await idle(page); }
    }
    await sleep(300);
    return page.locator(`[role="tabpanel"]#${sideId || topId}`).first();
}

/** Press the form's "Save" and wait for the answer and the "Saved" status. */
async function saveForm(page, panel) {
    const resp = page.waitForResponse((r) => /^(PUT|POST)$/.test(r.request().method()) && /\/api\/v1\//.test(r.url()) && !/temporaryFiles/.test(r.url()), {timeout: T}).catch(() => null);
    await panel.getByRole('button', {name: 'Save', exact: true}).last().click();
    const r = await resp;
    const saved = await page.locator('[role="status"]').filter({hasText: /Saved/}).first().waitFor({timeout: 8000}).then(() => true).catch(() => false);
    await idle(page);
    return r ? {status: r.status(), url: rel(r.url()).slice(0, 160), saved} : {status: null, saved};
}

/** The "Theme" select of the Theme tab: its options and value. */
async function themeSelect(panel) {
    const s = panel.locator('select').first();
    return {value: await s.inputValue().catch(() => null), options: await s.locator('option').allInnerTexts().catch(() => [])};
}

async function chooseTheme(panel, label) {
    await panel.locator('select').first().selectOption({label});
    await sleep(800);
}

/**
 * Appearance › Theme: "Usage statistics display options" read, set to the option whose label starts
 * with `startsWith` when given, "Save". Returns the field before and after, and the save's answer.
 */
async function statsOption(page, app, startsWith) {
    const panel = await openTab(page, app, 'appearance', 'theme');
    await panel.getByRole('radio').first().waitFor({timeout: T});
    await sleep(400);
    const field = panel.locator('.pkpFormField').filter({hasText: /Usage statistics display options/}).first();
    const read = () => field.evaluate((f) => [...f.querySelectorAll('input[type=radio]')]
        .map((i) => ({label: (i.closest('label') || {}).innerText, checked: i.checked}))).catch((e) => ({err: String(e.message)}));
    const out = {theme: await themeSelect(panel), before: await read()};
    if (!startsWith) return out;
    await panel.getByRole('radio', {name: new RegExp('^' + startsWith)}).check();
    out.save = await saveForm(page, panel);
    await sleep(500);
    out.after = await read();
    return out;
}

// The installed-plugins grid (legacy)
const GRID = '.pkp_controllers_grid[id^="component-grid-settings-plugins-settingsplugingrid-"]:visible';

async function openPlugins(page, app) {
    const panel = await openTab(page, app, 'plugins');
    await page.locator(GRID).first().locator('tr.gridRow').first().waitFor({timeout: T}).catch(() => {});
    await sleep(400);
    return panel;
}

/** The "Theme Plugins" category of the grid: its rows with their box. */
async function themeRows(page) {
    const g = page.locator(GRID).first();
    if (!(await g.count())) return {found: false};
    return g.evaluate((grid) => {
        const txt = (el) => (el ? el.innerText.replace(/\s+/g, ' ').trim() : null);
        const out = [];
        for (const tb of grid.querySelectorAll('tbody.category_grid_body')) {
            const trs = [...tb.querySelectorAll('tr.gridRow')];
            if (!trs.length || !/Theme Plugins/.test(txt(trs[0]))) continue;
            for (const tr of trs.slice(1)) {
                const box = tr.querySelector('input[type=checkbox]');
                out.push({id: tr.id.replace(/^.*-row-/, ''), name: txt(tr.querySelector('td .label')), checked: box ? box.checked : null});
            }
        }
        return {found: true, rows: out};
    });
}

const rowLoc = (page, id) => page.locator(GRID).first().locator(`tr.gridRow[id$="-row-${id}"]`).first();

/** Press a row's box, answer any window with OK, return the box before and after. */
async function pressBox(page, id) {
    const o = {};
    const box = rowLoc(page, id).locator('input[type=checkbox]').first();
    await box.waitFor({timeout: T});
    o.before = await box.isChecked();
    await box.click({noWaitAfter: true});
    await sleep(800);
    const dlg = page.locator('[role="dialog"]:visible').last();
    if (await dlg.count()) {
        o.window = flat(await dlg.innerText().catch(() => ''), 300);
        const b = dlg.getByRole('button', {name: 'OK', exact: true}).first();
        if (await b.count()) await b.click();
    }
    await idle(page).catch(() => {});
    await sleep(800);
    o.after = await rowLoc(page, id).locator('input[type=checkbox]').first().isChecked().catch(() => null);
    return o;
}

/**
 * What the browser's accessibility tree gives a screen reader under `selector` (the chart's
 * section or tab panel), in reading order: every node that is not ignored, as "role: name"
 * (generic containers and inline text boxes left out), and the canvas's own node.
 */
async function axReading(page, selector) {
    const cdp = await page.context().newCDPSession(page);
    try {
        const {root} = await cdp.send('DOM.getDocument', {depth: -1, pierce: true});
        const {nodeId} = await cdp.send('DOM.querySelector', {nodeId: root.nodeId, selector});
        if (!nodeId) return {found: false};
        const {node} = await cdp.send('DOM.describeNode', {nodeId});
        const {nodes} = await cdp.send('Accessibility.getFullAXTree');
        const byId = new Map(nodes.map((n) => [n.nodeId, n]));
        const top = nodes.find((n) => n.backendDOMNodeId === node.backendNodeId);
        if (!top) return {found: true, inTree: false};
        const reading = [];
        const walk = (n) => {
            for (const id of n.childIds || []) {
                const k = byId.get(id);
                if (!k) continue;
                const role = k.role && k.role.value;
                const name = k.name && k.name.value;
                if (!k.ignored && role && !/^(generic|none|InlineTextBox|LineBreak)$/.test(role)) {
                    reading.push(`${role}: ${name || ''}`.trim());
                }
                walk(k);
            }
        };
        walk(top);
        // The canvas's own node, looked up by its DOM node.
        const c = await cdp.send('DOM.querySelector', {nodeId, selector: 'canvas'}).catch(() => ({nodeId: 0}));
        let canvas = null;
        if (c.nodeId) {
            const {node: cn} = await cdp.send('DOM.describeNode', {nodeId: c.nodeId});
            const an = nodes.find((n) => n.backendDOMNodeId === cn.backendNodeId);
            canvas = an ? {role: an.role && an.role.value, name: (an.name && an.name.value) || '', ignored: !!an.ignored,
                reasons: (an.ignoredReasons || []).map((r) => r.name), children: (an.childIds || []).length} : {inTree: false};
        }
        return {found: true, inTree: true, reading, canvas};
    } finally {
        await cdp.detach().catch(() => {});
    }
}

/** The chart's markup under `selector`: the canvas's attributes, a fallback, a table beside it, the text there. */
async function chartMarkup(page, selector) {
    return page.evaluate((sel) => {
        const t = (e) => (e ? e.innerText.replace(/\s+/g, ' ').trim() : null);
        const root = document.querySelector(sel);
        if (!root) return {found: false};
        const canvas = root.querySelector('canvas');
        const attrs = canvas ? Object.fromEntries([...canvas.attributes].map((a) => [a.name, a.value])) : null;
        const tables = [...root.querySelectorAll('table')].map((tb) => {
            const r = tb.getBoundingClientRect();
            return {className: tb.className, caption: t(tb.querySelector('caption')),
                rows: [...tb.querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => c.textContent.trim()).join(' | ')),
                box: {w: Math.round(r.width), h: Math.round(r.height)},
                hiddenBy: {position: getComputedStyle(tb).position, clip: getComputedStyle(tb).clip, inline: tb.getAttribute('style')},
                order: [...tb.parentNode.children].map((c) => c.tagName.toLowerCase() + (c.className ? '.' + String(c.className).split(' ')[0] : ''))};
        });
        const heading = root.querySelector('h2, h3') || (root.closest('[role="tabpanel"]') || {querySelector: () => null}).querySelector('h2, h3');
        return {found: true, heading: t(heading), canvas: !!canvas, canvasAttrs: attrs,
            canvasFallback: canvas ? canvas.innerHTML.trim().slice(0, 200) : null,
            figure: !!root.closest('figure') || !!root.querySelector('figure, figcaption'),
            describedBy: canvas && canvas.getAttribute('aria-describedby') ? t(document.getElementById(canvas.getAttribute('aria-describedby'))) : null,
            tables, visibleText: t(root)};
    }, selector).catch((e) => ({err: flat(e.message, 200)}));
}

/** What the Default Theme's chart drew (Chart.js on the page): its type, months and figures. */
async function drawnDefault(page) {
    return page.evaluate(() => {
        const canvas = document.querySelector('canvas.usageStatsGraph');
        if (!canvas || typeof Chart === 'undefined' || !Chart.getChart) return null;
        const c = Chart.getChart(canvas);
        return c ? {type: c.config.type, labels: c.data.labels, data: c.data.datasets.map((d) => ({label: d.label, data: d.data}))} : null;
    }).catch(() => null);
}

/** What the page's HTML hands Eidos's chart (the `pkp-usage-chart` element's bound config), read from the page as served. */
async function servedEidosConfig(page) {
    const r = await page.request.get(page.url()).catch(() => null);
    if (!r) return null;
    const html = await r.text();
    const m = html.match(/<pkp-usage-chart v-bind='([^']*)'/);
    if (!m) return {found: false};
    try { return JSON.parse(m[1].replace(/\{ \{/g, '{{').replace(/\} \}/g, '}}')); } catch (e) { return {raw: m[1].slice(0, 400)}; }
}

module.exports = {T, sleep, flat, rel, ITEMS, snap, openTab, saveForm, themeSelect, chooseTheme, statsOption,
    GRID, openPlugins, themeRows, rowLoc, pressBox, axReading, chartMarkup, drawnDefault, servedEidosConfig};
