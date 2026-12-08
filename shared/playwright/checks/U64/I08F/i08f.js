// U64 housekeeping chunk I08F: the live regions around the Statistics pages'
// tables. Reads, on "Articles" ("Monographs", "Preprints"), "Journal"
// ("Press", "Server"), "Issues" {OJS} and "Editorial Activity", every element
// of the page that carries aria-live (role, aria-live/atomic/relevant/busy,
// accessible name, what Chromium's accessibility tree makes of it, and what
// it wraps: heading, buttons, search box, table rows, pagination, filters),
// then changes the date range, a filter, the search, the page and the sort
// and records what the DOM did inside the region (a MutationObserver's
// additions, removals and text changes; whether the old rows are still the
// same nodes). No screen reader is driven: this is the DOM a screen reader
// would read.
//
// Run (one app per process, each about 3 min; run the apps one after another
// on a busy VM: the OJS context seeds 31 issues and can pass the 30 s request timeout):
//   PROBE_RUN=r1 PROBE_FEATURE=U64 PROBE_AGENT=ccI08F bin/app-lock.sh shared ojs -- node bin/probe.js ojs shared/playwright/checks/U64/I08F/i08f.js
//   (then omp, ops; and PROBE_RUN=r2 for the second run). No other script or
//   env part is needed: each run seeds its own scratch context (tag u64i08f…),
//   manager and section editor. A page that fails (a crash of the browser, a
//   slow server) is recorded as `failed` in facts and the next page is tried.
// Outputs (.reports/U64/ccI08F/): facts-<run>-<app>.json (everything the
// report reads), snapshots <level>-<page>-<step>-<run>-<app>.json, PNGs.
// Scratch contexts only; publicknowledge is never touched.
const {forEachApp, launch, signIn, screen, shot, record, loc, idle, tag} = require('../../../probe');

const RUN = process.env.PROBE_RUN || 'r1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WORKS = 31;

const PAGES = (app) => [
    ['articles', 'stats/publications/publications'],
    ['journal', 'stats/context/context'],
    ...(app.name === 'ojs' ? [['issues', 'stats/issues/issues']] : []),
    ['editorial', 'stats/editorial/editorial'],
];

async function seed(app) {
    const T = tag('u64i08f');
    const body = {
        tag: T,
        context: {name: {en: `I08F Context ${T}`}},
        users: [
            {username: `${T}mgr`, givenName: 'Mia', familyName: 'Manager', roles: ['manager']},
            {username: `${T}se`, givenName: 'Sam', familyName: 'Sectioned', roles: ['sectionEditor']},
            {username: `${T}au`, givenName: 'Ada', familyName: 'Quill', roles: ['author']},
        ],
        usage: [{daysAgo: 1, views: 5}, {daysAgo: 60, views: 40}],
    };
    if (app.name === 'ojs') {
        body.sections = [{abbrev: 'ART', title: 'Articles'}, {abbrev: 'REV', title: 'Reviews'}];
        body.issues = [];
        for (let i = 1; i <= WORKS; i++) {
            body.issues.push({volume: i, number: '1', year: 2025, published: true, datePublished: '2025-01-10',
                usage: i === 1 ? [{daysAgo: 1, views: 1}, {daysAgo: 60, views: 100}] : [{daysAgo: 1, views: i}]});
        }
    }
    if (app.name === 'ops') body.sections = [{abbrev: 'PRE', title: 'Preprints'}, {abbrev: 'SEC2', path: 'sec2', title: 'Second Section'}];
    if (app.name === 'omp') body.series = [{path: 's1', title: 'Series One'}, {path: 's2', title: 'Series Two'}];
    const ctx = await app.api.createContext(body);
    const place = (i) => {
        if (app.name === 'ojs') return {section: i % 2 ? 'REV' : 'ART', issue: {volume: i % 2 ? 2 : 1, number: '1', year: 2025}};
        if (app.name === 'ops') return {section: i % 2 ? 'SEC2' : 'PRE'};
        return {series: i % 2 ? 's2' : 's1'};
    };
    const works = [];
    for (let i = 1; i <= WORKS; i++) {
        const r = await app.api.createSubmission({
            tag: `${T}w${i}`, context: T, submitter: `${T}au`, title: `Paged work ${String(i).padStart(2, '0')}`,
            published: true, datePublished: '2025-01-10', ...place(i), usage: [{daysAgo: 1, abstractViews: i}],
        });
        works.push(r.submissionId);
    }
    const old = await app.api.createSubmission({
        tag: `${T}old`, context: T, submitter: `${T}au`, title: 'Older only work', published: true,
        datePublished: '2025-01-10', ...place(0), usage: [{daysAgo: 60, abstractViews: 100}],
    });
    works.push(old.submissionId);
    // Editorial Activity: two received, unpublished submissions, 10 and 60 days ago,
    // so "Submissions Received" differs between Last 30 and Last 90 days.
    const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
    const sec = (i) => {
        const pl = place(i);
        delete pl.issue;
        return pl;
    };
    for (const [k, n] of [['r10', 10], ['r60', 60]]) {
        await app.api.createSubmission({tag: `${T}${k}`, context: T, submitter: `${T}au`, title: `Received ${n} days ago`, dateSubmitted: day(n), ...sec(0)});
    }
    return {T, path: ctx.path || T, contextId: ctx.contextId, works};
}

// Everything on the page that carries aria-live, and what each wraps.
const LIVE_READ = () => {
    const txt = (e) => (e ? (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim() : null);
    const path = (e) => {
        const out = [];
        for (let n = e; n && n !== document.body && out.length < 6; n = n.parentElement) {
            out.unshift(`${n.tagName.toLowerCase()}${n.id ? '#' + n.id : ''}${n.classList.length ? '.' + [...n.classList].join('.') : ''}`);
        }
        return out.join(' > ');
    };
    return [...document.querySelectorAll('[aria-live]')].map((e) => {
        const vis = !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
        const btns = [...e.querySelectorAll('button, a[href]')].map((b) => `${b.tagName.toLowerCase()}:${(b.getAttribute('aria-label') || txt(b) || '').slice(0, 60)}`);
        return {
            path: path(e),
            tag: e.tagName.toLowerCase(),
            role: e.getAttribute('role'),
            ariaLive: e.getAttribute('aria-live'),
            ariaAtomic: e.getAttribute('aria-atomic'),
            ariaRelevant: e.getAttribute('aria-relevant'),
            ariaBusy: e.getAttribute('aria-busy'),
            ariaLabel: e.getAttribute('aria-label'),
            ariaLabelledby: e.getAttribute('aria-labelledby'),
            visible: vis,
            inMain: !!e.closest('main'),
            inChartArea: !!e.closest('.pkpStats__graph'),
            textLength: txt(e).length,
            textHead: txt(e).slice(0, 300),
            wraps: {
                headings: [...e.querySelectorAll('h1,h2,h3')].map(txt),
                buttons: btns.slice(0, 40),
                buttonCount: btns.length,
                searchboxes: [...e.querySelectorAll('input')].map((i) => `${i.type}:${i.getAttribute('aria-label') || i.placeholder || i.id}`),
                tables: e.querySelectorAll('table').length,
                bodyRows: e.querySelectorAll('tbody tr').length,
                firstRows: [...e.querySelectorAll('tbody tr')].slice(0, 3).map(txt),
                pagination: !!e.querySelector('.pkpPagination'),
                paginationText: txt(e.querySelector('.pkpPagination')),
                itemsOfTotal: txt(e.querySelector('.pkpStats__itemsOfTotal')),
                filtersSidebar: !!e.querySelector('.pkpStats__sidebar'),
                chart: !!e.querySelector('canvas'),
                downloadReport: btns.some((b) => /Download Report/.test(b)),
            },
        };
    });
};

// Chromium's view of the region node: role, name, live properties.
async function axOf(page, selector) {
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
        return {found: true, ignored: !!n.ignored, role: n.role && n.role.value, name: n.name && n.name.value, props};
    } finally {
        await cdp.detach().catch(() => {});
    }
}

// Start watching one region; returns nothing (state lives in the page).
const WATCH = (sel) => {
    const region = document.querySelector(sel);
    window.__i08f = {region, oldRows: region ? [...region.querySelectorAll('tbody tr')] : [], muts: [], beforeText: region ? region.innerText : ''};
    if (!region) return false;
    const area = (n) => {
        const e = n.nodeType === 1 ? n : n.parentElement;
        if (!e) return 'detached';
        if (e.closest('tbody')) return 'tbody';
        if (e.closest('thead')) return 'thead';
        if (e.closest('.pkpPagination')) return 'pagination';
        if (e.closest('.pkpHeader, header')) return 'header';
        return 'other';
    };
    const t = (n) => (n.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    window.__i08f.obs = new MutationObserver((list) => {
        for (const m of list) {
            if (window.__i08f.muts.length > 400) return;
            if (m.type === 'childList') {
                m.addedNodes.forEach((n) => window.__i08f.muts.push({k: 'add', area: area(m.target), node: n.nodeName, text: t(n)}));
                m.removedNodes.forEach((n) => window.__i08f.muts.push({k: 'remove', area: area(m.target), node: n.nodeName, text: t(n)}));
            } else if (m.type === 'characterData') {
                window.__i08f.muts.push({k: 'text', area: area(m.target), from: (m.oldValue || '').trim().slice(0, 60), to: t(m.target)});
            } else if (m.type === 'attributes') {
                window.__i08f.muts.push({k: 'attr', area: area(m.target), attr: m.attributeName, node: m.target.nodeName});
            }
        }
    });
    window.__i08f.obs.observe(region, {subtree: true, childList: true, characterData: true, characterDataOldValue: true, attributes: true, attributeFilter: ['aria-busy', 'aria-live', 'hidden']});
    return true;
};

const WATCHED = (sel) => {
    const w = window.__i08f;
    if (!w) return null;
    w.obs && w.obs.disconnect();
    const now = document.querySelector(sel);
    const txt = (e) => (e.innerText || '').replace(/\s+/g, ' ').trim();
    const rowsNow = now ? [...now.querySelectorAll('tbody tr')] : [];
    const meaningful = w.muts.filter((m) => m.k !== 'attr' && (m.text || m.to || m.from));
    const byArea = {};
    for (const m of meaningful) {
        const key = `${m.k}:${m.area}`;
        byArea[key] = (byArea[key] || 0) + 1;
    }
    return {
        sameRegionNode: now === w.region,
        oldRowCount: w.oldRows.length,
        oldRowsStillInRegion: w.oldRows.filter((r) => now && now.contains(r)).length,
        newRowCount: rowsNow.length,
        rowsBefore: w.oldRows.slice(0, 3).map((r) => r.__i08fText || null),
        rowsAfter: rowsNow.slice(0, 3).map(txt),
        regionTextChanged: now ? now.innerText !== w.beforeText : null,
        mutationCount: w.muts.length,
        meaningfulCount: meaningful.length,
        byArea,
        sample: meaningful.slice(0, 25),
        attrs: w.muts.filter((m) => m.k === 'attr').slice(0, 10),
    };
};

forEachApp(async (app) => {
    const s = await seed(app);
    const P = s.path;
    const facts = {run: RUN, app: app.name, context: P, contextId: s.contextId, pages: {}};
    const {page, close} = await launch(app);
    page.on('dialog', async (d) => {
        (facts.dialogs = facts.dialogs || []).push({type: d.type(), message: d.message(), url: page.url()});
        await d.accept().catch(() => {});
    });
    const snap = async (name) => {
        const sc = await screen(page);
        record(name, sc);
        return name;
    };
    const regionSel = (key) => (key === 'editorial' ? 'main .pkpStats__table[aria-live]' : 'main .pkpStats__panel[aria-live]');

    // one action inside the watched region
    const act = async (key, name, fn) => {
        const sel = regionSel(key);
        await page.evaluate(WATCH, sel);
        await page.evaluate(() => {
            for (const r of window.__i08f.oldRows) r.__i08fText = (r.innerText || '').replace(/\s+/g, ' ').trim();
        });
        let error = null;
        try {
            await fn();
        } catch (e) {
            error = String(e.message || e).split('\n')[0];
        }
        await idle(page);
        await sleep(800);
        const out = await page.evaluate(WATCHED, sel);
        const sn = await snap(name);
        return {snap: sn, error, ...out, range: await page.locator('.pkpDateRange__current').first().innerText().catch(() => null)};
    };
    const preset = async (label) => {
        await page.getByRole('button', {name: 'Change date range'}).click();
        await page.locator('.pkpDateRange__option').filter({hasText: label}).first().click();
    };

    try {
        for (const who of ['mgr', 'se']) {
            await signIn(page, `${s.T}${who}`, {contextPath: P});
            for (const [key, pth] of PAGES(app)) {
                const n = `${who}-${key}`;
                const f = {};
                facts.pages[n] = f;
                try {
                const resp = await page.goto(app.url(`/index.php/${P}/en/${pth}`), {timeout: 90_000});
                await idle(page);
                await sleep(500);
                f.status = resp && resp.status();
                f.snap = await snap(`${n}-01-arrive`);
                if (who === 'mgr') await shot(page, `${n}-01-arrive`);
                f.live = await page.evaluate(LIVE_READ);
                f.ax = await axOf(page, regionSel(key));
                if (who === 'mgr') {
                    await loc(page, `${key}: the live region around the table`, page.locator(regionSel(key)));
                    // the date range
                    // "Editorial Activity" opens on Last 90 days (U65), so it takes "Last year" instead
                    const other = key === 'editorial' ? 'Last year' : 'Last 90 days';
                    f.dateRange = await act(key, `${n}-02-range-${key === 'editorial' ? 'last-year' : '90'}`, () => preset(other));
                    if (key === 'articles' || key === 'issues') {
                        // back to Last 30 days for the rest
                        f.dateRangeBack = await act(key, `${n}-03-range-30`, () => preset('Last 30 days'));
                        // pagination: page 2
                        const pg2 = page.locator('.pkpPagination').getByRole('button', {name: 'Go to Page 2', exact: true});
                        await loc(page, `${key}: pagination "Go to Page 2"`, pg2);
                        f.page2 = await act(key, `${n}-04-page-2`, () => pg2.click({timeout: 5000}));
                        // sort by Total (the heading's sort button)
                        const sortBtn = page.locator(regionSel(key)).locator('thead').getByRole('button', {name: /Total/});
                        await loc(page, `${key}: "Total" sort button`, sortBtn);
                        f.sort = await act(key, `${n}-05-sort-total`, () => sortBtn.first().click({timeout: 5000}));
                        // search
                        const box = page.locator(regionSel(key)).getByRole('searchbox');
                        await loc(page, `${key}: the search box`, box);
                        f.searchBoxName = await box.first().getAttribute('aria-label').catch(() => null);
                        const phrase = key === 'issues' ? 'Vol. 7' : 'Paged work 07';
                        f.search = await act(key, `${n}-06-search`, async () => {
                            await box.first().fill(phrase);
                            await box.first().press('Enter');
                        });
                        f.searchFocusAfter = await page.evaluate(() => document.activeElement && `${document.activeElement.tagName}:${document.activeElement.getAttribute('aria-label') || ''}`);
                        const clear = page.locator(regionSel(key)).getByRole('button', {name: 'Clear search phrase'});
                        f.searchClear = await act(key, `${n}-07-search-clear`, () => clear.first().click({timeout: 5000}));
                    }
                    if (key === 'articles' || key === 'editorial') {
                        // a filter: the page's filter button, then the first name in the side panel
                        const fb = page.getByRole('button', {name: key === 'editorial' ? /^Filters?$/ : 'Filters', exact: key !== 'editorial'});
                        f.filterButtonCount = await fb.count();
                        await loc(page, `${key}: the filter button`, fb);
                        if (f.filterButtonCount) {
                            await fb.first().click();
                            await idle(page);
                            await sleep(500);
                            f.filtersPanel = await page.evaluate(() => {
                                const sb = document.querySelector('.pkpStats__sidebar');
                                return sb ? {visible: !!(sb.offsetWidth || sb.offsetHeight), insideRegion: !!sb.closest('[aria-live]'), text: (sb.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 300)} : null;
                            });
                            const first = page.locator('.pkpStats__sidebar .pkpFilter__label').first();
                            f.filterName = await first.innerText().catch(() => null);
                            f.filter = await act(key, `${n}-08-filter`, () => first.click({timeout: 5000}));
                        }
                    }
                    f.liveAfter = await page.evaluate(LIVE_READ);
                }
                } catch (e) {
                    // a busy VM (page crash, slow server) is recorded, and the next page is tried
                    f.failed = String(e.message || e).split('\n')[0];
                }
            }
        }
    } finally {
        record("facts", facts);
        await close();
    }
});
