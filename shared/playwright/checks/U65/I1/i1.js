// U65 housekeeping chunk I1: the live region around "Editorial Activity"'s
// "Trends" table (incidentals row of 2026-12-08). On Statistics ›
// "Editorial Activity" it reads every element carrying aria-live (role,
// aria-live/atomic/relevant/busy, accessible name, what Chromium's
// accessibility tree makes of the region node, what it wraps: headings,
// buttons, the "Description for …" icons, rows, the date range control,
// "Filters"), the region's aria snapshot, and then, inside a
// MutationObserver on the region, changes the date range ("Last year",
// then "Last 90 days" back), opens "Filters", chooses the first name,
// drops it, closes "Filters", and hovers the first "Description for …"
// icon, recording what the DOM did inside the region each time (additions,
// removals, text changes; whether the old rows are the same nodes). No
// screen reader is driven: this is the DOM a screen reader would read.
//
// Run (one app per process, about 1 min each):
//   PROBE_RUN=r1 PROBE_FEATURE=U65 PROBE_AGENT=ccI1 PROBE_NOTES_FEATURE=U65 node bin/probe.js all shared/playwright/checks/U65/I1/i1.js
//   then PROBE_RUN=r2 for the second run. No other script or env part is
//   needed: each run seeds its own scratch context (tag u65i1…) with a
//   manager, a section editor and an author, two sections (OJS, OPS) or
//   two series (OMP) and four received submissions, and also signs in as
//   the roster's manager.maya and sectioneditor.ana on publicknowledge,
//   where it only reads and changes the page's own view (nothing is saved).
// Outputs (.reports/U65/ccI1/): facts-<run>-<app>.json (everything the
// report reads), snapshots <level>-<step>-<run>-<app>.json, PNGs.
const {forEachApp, launch, signIn, signOut, screen, shot, record, loc, idle, tag, axExposure, note} = require('../../../probe');

const RUN = process.env.PROBE_RUN || 'r1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const REGION = 'main .pkpStats__table[aria-live]';

async function seed(app) {
    const T = tag('u65i1');
    const body = {
        tag: T,
        context: {name: {en: `I1 Context ${T}`}},
        users: [
            {username: `${T}mgr`, givenName: 'Mia', familyName: 'Manager', roles: ['manager']},
            {username: `${T}se`, givenName: 'Sam', familyName: 'Sectioned', roles: ['sectionEditor']},
            {username: `${T}au`, givenName: 'Ada', familyName: 'Quill', roles: ['author']},
        ],
    };
    let place;
    if (app.name === 'omp') {
        body.series = [{path: 's1', title: 'Series One'}, {path: 's2', title: 'Series Two'}];
        place = (i) => ({series: i % 2 ? 's2' : 's1'});
    } else {
        body.sections = app.name === 'ojs'
            ? [{abbrev: 'ART', title: 'Articles'}, {abbrev: 'REV', title: 'Reviews'}]
            : [{abbrev: 'PRE', title: 'Preprints'}, {abbrev: 'SEC2', path: 'sec2', title: 'Second Section'}];
        const [a, b] = body.sections.map((s) => s.abbrev);
        place = (i) => ({section: i % 2 ? b : a});
    }
    const ctx = await app.api.createContext(body);
    const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
    // received 10 and 20 days ago (in Last 90 days), 400 days ago (last year), across both groups
    const subs = [['a10', 10, 0], ['b20', 20, 1], ['a400', 400, 0], ['b10', 10, 1]];
    for (const [k, n, i] of subs) {
        await app.api.createSubmission({tag: `${T}${k}`, context: T, submitter: `${T}au`, title: `I1 received ${n} days ago ${k}`, dateSubmitted: day(n), ...place(i)});
    }
    return {T, path: ctx.path || T, contextId: ctx.contextId};
}

// Everything on the page that carries aria-live, what it wraps, and where the page's other controls sit.
const LIVE_READ = () => {
    const txt = (e) => (e ? (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim() : null);
    const path = (e) => {
        const out = [];
        for (let n = e; n && n !== document.body && out.length < 6; n = n.parentElement) {
            out.unshift(`${n.tagName.toLowerCase()}${n.id ? '#' + n.id : ''}${n.classList.length ? '.' + [...n.classList].join('.') : ''}`);
        }
        return out.join(' > ');
    };
    const live = [...document.querySelectorAll('[aria-live]')].map((e) => {
        const btns = [...e.querySelectorAll('button, a[href]')].map((b) => `${b.tagName.toLowerCase()}:${(b.getAttribute('aria-label') || txt(b) || '').slice(0, 60)}`);
        return {
            path: path(e), tag: e.tagName.toLowerCase(), role: e.getAttribute('role'),
            ariaLive: e.getAttribute('aria-live'), ariaAtomic: e.getAttribute('aria-atomic'),
            ariaRelevant: e.getAttribute('aria-relevant'), ariaBusy: e.getAttribute('aria-busy'),
            ariaLabel: e.getAttribute('aria-label'), ariaLabelledby: e.getAttribute('aria-labelledby'),
            visible: !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length),
            inMain: !!e.closest('main'), textLength: txt(e).length, text: txt(e).slice(0, 600),
            wraps: {
                headings: [...e.querySelectorAll('h1,h2,h3')].map(txt),
                tableCaption: txt(e.querySelector('caption')),
                tableLabelledby: (e.querySelector('table') || {getAttribute: () => null}).getAttribute('aria-labelledby'),
                columns: [...e.querySelectorAll('thead th')].map(txt),
                bodyRows: e.querySelectorAll('tbody tr').length,
                rows: [...e.querySelectorAll('tbody tr')].map(txt),
                buttons: btns, buttonCount: btns.length,
                inputs: [...e.querySelectorAll('input, select')].length,
            },
        };
    });
    const main = document.querySelector('main');
    const region = document.querySelector('main .pkpStats__table[aria-live]');
    const where = (label, el) => ({label, found: !!el, inRegion: !!(el && region && region.contains(el)), inAnyLive: !!(el && el.closest('[aria-live]'))});
    const btn = (re) => [...main.querySelectorAll('button')].find((b) => re.test(txt(b)));
    const outside = [
        where('"Trends" heading', document.getElementById('editorialActivityTableLabel')),
        where('spinner', document.querySelector('#editorialActivityTableLabel .pkpSpinner')),
        where('date range control', document.querySelector('main .pkpDateRange')),
        where('"Change date range" button', btn(/Change date range/)),
        where('"Filters" button', btn(/^Filters$/)),
        where('filters sidebar', document.querySelector('main .pkpStats__sidebar')),
        where('chart', document.querySelector('main canvas')),
        where('stage list', document.querySelector('main .pkpStats--editorial__stageList')),
    ];
    const mainButtons = [...main.querySelectorAll('button, a[href]')].filter((b) => b.offsetWidth || b.offsetHeight)
        .map((b) => `${b.tagName.toLowerCase()}:${(b.getAttribute('aria-label') || txt(b) || '').slice(0, 60)}`);
    return {live, outside, mainButtons, liveCount: live.length};
};

// Chromium's own node for the region: role, name, live properties.
async function axNode(page, selector) {
    const cdp = await page.context().newCDPSession(page);
    try {
        const {root} = await cdp.send('DOM.getDocument', {depth: 0});
        const {nodeId} = await cdp.send('DOM.querySelector', {nodeId: root.nodeId, selector});
        if (!nodeId) return {found: false};
        const {nodes} = await cdp.send('Accessibility.getPartialAXTree', {nodeId, fetchRelatives: false});
        const n = nodes[0];
        if (!n) return {found: true, inTree: false};
        const props = {};
        for (const p of n.properties || []) props[p.name] = p.value && p.value.value;
        return {found: true, ignored: !!n.ignored, ignoredReasons: (n.ignoredReasons || []).map((r) => r.name), role: n.role && n.role.value, name: n.name && n.name.value, props};
    } finally {
        await cdp.detach().catch(() => {});
    }
}

const WATCH = (sel) => {
    const region = document.querySelector(sel);
    const t = (n) => (n.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    window.__i1 = {region, oldRows: region ? [...region.querySelectorAll('tbody tr')] : [], oldHead: region ? [...region.querySelectorAll('thead th')] : [], muts: [], beforeText: region ? region.innerText : ''};
    for (const r of window.__i1.oldRows) r.__i1Text = (r.innerText || '').replace(/\s+/g, ' ').trim();
    if (!region) return false;
    const area = (n) => {
        const e = n.nodeType === 1 ? n : n.parentElement;
        if (!e) return 'detached';
        if (e.closest('tbody')) return 'tbody';
        if (e.closest('thead')) return 'thead';
        return 'other';
    };
    window.__i1.obs = new MutationObserver((list) => {
        for (const m of list) {
            if (window.__i1.muts.length > 400) return;
            if (m.type === 'childList') {
                m.addedNodes.forEach((n) => window.__i1.muts.push({k: 'add', area: area(m.target), node: n.nodeName, text: t(n)}));
                m.removedNodes.forEach((n) => window.__i1.muts.push({k: 'remove', area: area(m.target), node: n.nodeName, text: t(n)}));
            } else if (m.type === 'characterData') {
                window.__i1.muts.push({k: 'text', area: area(m.target), from: (m.oldValue || '').trim().slice(0, 60), to: t(m.target)});
            } else if (m.type === 'attributes') {
                window.__i1.muts.push({k: 'attr', area: area(m.target), attr: m.attributeName, node: m.target.nodeName});
            }
        }
    });
    window.__i1.obs.observe(region, {subtree: true, childList: true, characterData: true, characterDataOldValue: true, attributes: true, attributeFilter: ['aria-busy', 'aria-live', 'hidden', 'aria-hidden']});
    return true;
};

const WATCHED = (sel) => {
    const w = window.__i1;
    if (!w) return null;
    w.obs && w.obs.disconnect();
    const now = document.querySelector(sel);
    const txt = (e) => (e.innerText || '').replace(/\s+/g, ' ').trim();
    const rowsNow = now ? [...now.querySelectorAll('tbody tr')] : [];
    const meaningful = w.muts.filter((m) => m.k !== 'attr' && (m.text || m.to || m.from));
    const byArea = {};
    for (const m of meaningful) byArea[`${m.k}:${m.area}`] = (byArea[`${m.k}:${m.area}`] || 0) + 1;
    const rowsChanged = rowsNow.filter((r, i) => w.oldRows[i] && w.oldRows[i].__i1Text !== txt(r)).length;
    return {
        sameRegionNode: now === w.region,
        oldRowCount: w.oldRows.length,
        oldRowsStillInRegion: w.oldRows.filter((r) => now && now.contains(r)).length,
        newRowCount: rowsNow.length,
        rowsWhoseTextChanged: rowsChanged,
        headBefore: w.oldHead.map((h) => h.__t || null),
        columnsAfter: now ? [...now.querySelectorAll('thead th')].map(txt) : [],
        rowsBefore: w.oldRows.map((r) => r.__i1Text),
        rowsAfter: rowsNow.map(txt),
        regionTextChanged: now ? now.innerText !== w.beforeText : null,
        mutationCount: w.muts.length,
        meaningfulCount: meaningful.length,
        byArea,
        sample: meaningful.slice(0, 30),
        attrs: w.muts.filter((m) => m.k === 'attr').slice(0, 10),
    };
};

forEachApp(async (app) => {
    const s = await seed(app);
    const facts = {run: RUN, app: app.name, context: s.path, contextId: s.contextId, levels: {}};
    const {page, close} = await launch(app);
    page.on('dialog', async (d) => {
        (facts.dialogs = facts.dialogs || []).push({type: d.type(), message: d.message(), url: page.url()});
        await d.accept().catch(() => {});
    });
    const snap = async (name) => {
        record(name, await screen(page));
        return name;
    };
    const act = async (name, fn) => {
        await page.evaluate(WATCH, REGION);
        let error = null;
        try {
            await fn();
        } catch (e) {
            error = String(e.message || e).split('\n')[0];
        }
        await idle(page);
        await sleep(800);
        const out = await page.evaluate(WATCHED, REGION);
        const sn = await snap(name);
        return {snap: sn, error, ...out, range: await page.locator('main .pkpDateRange__current').first().innerText().catch(() => null)};
    };
    const preset = async (label) => {
        await page.getByRole('button', {name: 'Change date range'}).click();
        await page.locator('.pkpDateRange__option').filter({hasText: label}).first().click();
    };

    const LEVELS = [
        ['mgr', `${s.T}mgr`, s.path],
        ['se', `${s.T}se`, s.path],
        ['maya', 'manager.maya', app.contextPath],
        ['ana', 'sectioneditor.ana', app.contextPath],
    ];
    try {
        for (const [lv, user, P] of LEVELS) {
            const f = {user, context: P};
            facts.levels[lv] = f;
            try {
                await signIn(page, user, {contextPath: P});
                const resp = await page.goto(app.url(`/index.php/${P}/en/stats/editorial/editorial`), {timeout: 90_000});
                await idle(page);
                await sleep(500);
                f.status = resp && resp.status();
                f.snap = await snap(`${lv}-01-arrive`);
                if (lv === 'mgr' || lv === 'maya') await shot(page, `${lv}-01-arrive`);
                f.read = await page.evaluate(LIVE_READ);
                f.axNode = await axNode(page, REGION);
                f.axExposure = await axExposure(page, REGION);
                f.regionAria = await page.locator(REGION).ariaSnapshot().catch((e) => `ERR ${e.message}`);
                f.landmarks = await page.evaluate(() => [...document.querySelectorAll('[role="region"], section[aria-label], section[aria-labelledby]')].map((e) => `${e.tagName}.${e.className}|${e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || ''}`));
                if (lv === 'mgr') await loc(page, 'Editorial Activity: the live region around "Trends"', page.locator(REGION));

                // the date range, both ways
                f.rangeLastYear = await act(`${lv}-02-range-last-year`, () => preset('Last year'));
                f.rangeBack90 = await act(`${lv}-03-range-90`, () => preset('Last 90 days'));

                // Filters: open, choose the first name, drop it, close
                const fb = page.getByRole('button', {name: 'Filters', exact: true});
                f.filtersButtonCount = await fb.count();
                if (lv === 'mgr') await loc(page, 'Editorial Activity: "Filters"', fb);
                if (f.filtersButtonCount) {
                    f.filtersOpen = await act(`${lv}-04-filters-open`, () => fb.click());
                    f.sidebar = await page.evaluate(() => {
                        const sb = document.querySelector('main .pkpStats__sidebar');
                        return sb ? {visible: !!(sb.offsetWidth || sb.offsetHeight), insideLive: !!sb.closest('[aria-live]'), text: (sb.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 300)} : null;
                    });
                    const first = page.locator('main .pkpStats__sidebar .pkpFilter__label').first();
                    f.filterName = await first.innerText().catch(() => null);
                    if (lv === 'mgr') await loc(page, 'Editorial Activity: the first filter name', first);
                    f.filterChoose = await act(`${lv}-05-filter-choose`, () => first.click({timeout: 5000}));
                    const remove = page.locator('main .pkpStats__sidebar .pkpFilter__remove').first();
                    f.filterRemoveCount = await remove.count();
                    f.filterDrop = await act(`${lv}-06-filter-drop`, () => remove.click({timeout: 5000}));
                    // choose again, then close "Filters" (Rule 4c: drops every chosen name)
                    f.filterChoose2 = await act(`${lv}-07-filter-choose-again`, () => first.click({timeout: 5000}));
                    f.filtersClose = await act(`${lv}-08-filters-close`, () => fb.click());
                }

                // the first "Description for …" icon: hover; where does its text land?
                const icon = page.locator(REGION).getByRole('button', {name: /^Description for/}).first();
                f.iconCount = await page.locator(REGION).getByRole('button', {name: /^Description for/}).count();
                if (lv === 'mgr') await loc(page, 'Editorial Activity: the first "Description for …" icon', icon);
                if (f.iconCount) {
                    f.iconHover = await act(`${lv}-09-icon-hover`, () => icon.hover({timeout: 5000}));
                    f.tooltipWhere = await page.evaluate(() => {
                        const tips = [...document.querySelectorAll('[role="tooltip"], .tooltip, [data-tippy-root], [data-popper-placement]')].filter((e) => e.offsetWidth || e.offsetHeight);
                        const region = document.querySelector('main .pkpStats__table[aria-live]');
                        return tips.map((e) => ({text: (e.innerText || '').trim().slice(0, 120), inRegion: !!(region && region.contains(e)), inLive: !!e.closest('[aria-live]')}));
                    });
                    await page.mouse.move(5, 5);
                }
                f.readAfter = await page.evaluate(LIVE_READ);
                await signOut(page).catch(() => {});
            } catch (e) {
                f.failed = String(e.message || e).split('\n')[0];
            }
        }
        if (RUN === 'r1' && app.name === 'ojs') {
            note('ccI1 [all]: I1: the "Trends" live region is `main .pkpStats__table[aria-live]`; a MutationObserver on it (installed with page.evaluate before the press) shows what a date range or filter change rewrites; a preset is chosen by "Change date range" then `.pkpDateRange__option` filtered by its label.');
        }
    } finally {
        record('facts', facts);
        await close();
    }
});
