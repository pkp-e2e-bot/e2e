// U64 sync chunk S12681 (pkp/pkp-lib#12681, merged as pkp-lib#13832 and
// ojs#6096): the chart of Statistics › "Articles" ("Monographs",
// "Preprints"), "Journal" ("Press", "Server") and "Issues" {OJS}, and its
// copy for screen readers (the `table.-screenReader` in the `.sr-only` box
// beside the canvas). Per page, role, and after each switch (Abstracts/Files
// or "Catalog Entries"/Files, Views/Downloads, Daily/Monthly, the presets, a
// Custom Range): the chart's buttons (pressed, greyed), the copy's caption,
// column headers, row count, first/last row and the non-zero points; what
// Chromium's accessibility tree makes of the copy (role, name, live) and of
// the chart (ignored); every `aria-live` element of the page and whether the
// chart, the date range and the "Filters" panel sit inside one (Rule 12a);
// A22's live region rewritten by a range, page, "Total", search and filter
// (a MutationObserver); the Journal/Issues pages' fields (Fields); the
// "Download" window of `publicknowledge` (scenario 1); a Tab walk through
// the chart's controls; leaving "Articles" with a switch pressed and a
// Custom Range typed but not applied.
//
// Run (scenario fleet, `.reports/U64/fleet.json`; each run seeds its own
// scratch contexts, tag u64s1208…, so two runs never share data):
//   PROBE_RUN=r1 PROBE_FEATURE=U64 PROBE_AGENT=ccS12681 PROBE_NOTES_FEATURE=U64 \
//     node bin/probe.js all shared/playwright/checks/U64/S12681/s12681.js
//   then PROBE_RUN=r2 the same. `BLOCKS=pk,c3,c4,c11,p,w,k` runs a subset
//   (pk: publicknowledge read-only; c3, c4: scenarios 3 and 4's shapes;
//   c11 {OJS}: scenario 11's issues; p: 31 works, A22's region; w: a PDF
//   and a Word download, Rule 10's "Word files included", A17; k: the
//   information icon from the keyboard, publicknowledge). A subset
//   run takes its own PROBE_RUN (w1, w2) so it never overwrites facts-<run>.
// No other script or file is needed. The kept sync script that read PKP's
// dataset is `shared/playwright/checks/sync/pkp-lib-13832/table.js` (its
// own header). Outputs (.reports/U64/ccS12681/): `<nn>-<step>-<run>-<app>.json`
// (screen() plus `chart`), `facts-<run>-<app>.json`, run records.
// Scratch contexts only; publicknowledge and its seeded users are only read.
const {forEachApp, launch, signIn, screen, record, loc, note, idle, tag, axExposure} = require('../../../probe');

const RUN = process.env.PROBE_RUN || 'r1';
const T = 20000;
const BLOCKS = (process.env.BLOCKS || '').split(',').filter(Boolean);
const want = (b) => !BLOCKS.length || BLOCKS.includes(b);
const iso = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const flat = (s, n = 400) => (s == null ? null : String(s).replace(/\s+/g, ' ').trim().slice(0, n));

const FILES = {ojs: ['article.pdf', 'article.html'], omp: ['article.pdf', 'article.html'], ops: ['preprint.pdf', 'preprint.html']};
const reps = (app, n) => {
    const f = FILES[app.name].slice(0, n);
    if (!n) return {};
    return app.name === 'omp'
        ? {publicationFormats: f.map((file, i) => ({name: i ? 'HTML' : 'PDF', file, genre: 'Book Manuscript'}))}
        : {galleys: f.map((file, i) => ({label: i ? 'HTML' : 'PDF', file}))};
};
const users = (t) => [
    {username: `${t}mgr`, givenName: 'Mia', familyName: 'Manager', roles: ['manager']},
    {username: `${t}se`, givenName: 'Sam', familyName: 'Sectioned', roles: ['sectionEditor']},
    {username: `${t}au`, givenName: 'Ada', familyName: 'Quill', roles: ['author']},
];

// ---------------------------------------------------------------- seeding
async function seedC3(app) {
    const t = tag('u64s1208c3');
    const body = {tag: t, users: users(t)};
    if (app.name === 'ojs') {
        body.sections = [{abbrev: 'ART', title: 'Articles'}, {abbrev: 'REV', title: 'Reviews'}];
        body.issues = [{volume: 1, number: '1', year: 2024, published: true}, {volume: 1, number: '2', year: 2024, published: true}];
    }
    if (app.name === 'ops') body.sections = [{abbrev: 'ART', title: 'Articles'}, {abbrev: 'REV', path: 'rev', title: 'Reviews'}];
    await app.api.createContext(body);
    const pl = (sec, no) => (app.name === 'ojs' ? {section: sec, issue: {volume: 1, number: no, year: 2024}} : app.name === 'ops' ? {section: sec} : {});
    const works = [
        ['a', 'Axolotl limb memory', pl('ART', '1'), 2, [{daysAgo: 1, abstractViews: 10, fileViews: [4, 2]}]],
        ['q', 'Quokka survey', pl('REV', '2'), 1, [{daysAgo: 10, abstractViews: 3, fileViews: [1]}]],
        ['o', 'Okapi field notes', pl('ART', '2'), 0, [{daysAgo: 5, abstractViews: 6}]],
        ['w', 'Wombat notes', pl('ART', '1'), 0, [{daysAgo: 200, abstractViews: 7}]],
    ];
    for (const [k, title, place, nf, usage] of works) {
        await app.api.createSubmission({tag: `${t}${k}`, context: t, submitter: `${t}au`, title, published: true,
            datePublished: '2024-03-05', ...place, ...reps(app, nf), usage});
    }
    return t;
}

async function seedC4(app) {
    const t = tag('u64s1208c4');
    const body = {tag: t, users: users(t),
        usage: [{daysAgo: 1, views: 2}, {daysAgo: 10, views: 3}, {daysAgo: 45, views: 4}, {daysAgo: 400, views: 1}]};
    if (app.name === 'ojs') {
        body.sections = [{abbrev: 'ART', title: 'Articles'}];
        body.issues = [{volume: 1, number: '1', year: 2024, published: true, datePublished: '2024-03-05'}];
    }
    await app.api.createContext(body);
    const place = app.name === 'ojs' ? {section: 'ART', issue: {volume: 1, number: '1', year: 2024}} : {};
    await app.api.createSubmission({tag: `${t}a`, context: t, submitter: `${t}au`, title: 'Axolotl limb memory', published: true,
        datePublished: '2024-03-05', ...place,
        usage: [{daysAgo: 1, abstractViews: 2}, {daysAgo: 45, abstractViews: 4}, {daysAgo: 200, abstractViews: 8}]});
    return t;
}

async function seedC11(app) {
    const t = tag('u64s1208i');
    await app.api.createContext({tag: t, users: users(t), issues: [
        {volume: 7, number: '3', year: 2020, published: true, galleys: [{label: 'PDF', file: 'article.pdf'}],
            usage: [{daysAgo: 1, views: 5, galleyDownloads: [2]}]},
        {volume: 8, number: '4', year: 2021, published: true, usage: [{daysAgo: 10, views: 3}]},
        {volume: 1, number: '1', year: 2019, published: true, usage: [{daysAgo: 200, views: 1}]},
    ]});
    return t;
}

async function seedP(app) {
    const t = tag('u64s1208p');
    const body = {tag: t, users: users(t)};
    if (app.name === 'ojs') {
        body.sections = [{abbrev: 'ART', title: 'Articles'}, {abbrev: 'REV', title: 'Reviews'}];
        body.issues = [{volume: 1, number: '1', year: 2025, published: true}];
    }
    if (app.name === 'ops') body.sections = [{abbrev: 'ART', title: 'Articles'}, {abbrev: 'REV', path: 'rev', title: 'Reviews'}];
    if (app.name === 'omp') body.series = [{path: 's1', title: 'Series One'}, {path: 's2', title: 'Series Two'}];
    await app.api.createContext(body);
    const place = (i) => (app.name === 'ojs' ? {section: i % 2 ? 'REV' : 'ART', issue: {volume: 1, number: '1', year: 2025}}
        : app.name === 'ops' ? {section: i % 2 ? 'REV' : 'ART'} : {series: i % 2 ? 's2' : 's1'});
    for (let i = 1; i <= 31; i++) {
        await app.api.createSubmission({tag: `${t}w${i}`, context: t, submitter: `${t}au`, title: `Paged work ${String(i).padStart(2, '0')}`,
            published: true, datePublished: '2025-01-10', ...place(i), usage: [{daysAgo: 1, abstractViews: i}]});
    }
    await app.api.createSubmission({tag: `${t}old`, context: t, submitter: `${t}au`, title: 'Older only work', published: true,
        datePublished: '2025-01-10', ...place(0), usage: [{daysAgo: 60, abstractViews: 100}]});
    return t;
}

// ---------------------------------------------------------------- reads
const READ = () => {
    const txt = (e) => (e ? e.textContent.replace(/\s+/g, ' ').trim() : null);
    const q = (s, r = document) => r.querySelector(s);
    const qa = (s, r = document) => [...r.querySelectorAll(s)];
    const g = q('.pkpStats__graph');
    const t = q('.pkpStats__graph table.-screenReader');
    const rows = t ? qa('tbody tr', t).map((tr) => [txt(q('th', tr)), txt(q('td', tr))]) : [];
    const liveUp = (e) => {
        const out = [];
        for (let n = e; n; n = n.parentElement) if (n.hasAttribute && n.hasAttribute('aria-live')) out.push(`${n.tagName.toLowerCase()}.${n.className} role=${n.getAttribute('role')} live=${n.getAttribute('aria-live')}`);
        return out;
    };
    const chart = q('.pkpStats__graph .chartjs-render-monitor');
    const panel = q('.pkpStats__panel');
    return {
        heading: txt(q('main h1')),
        range: txt(q('.pkpDateRange__current')),
        buttons: qa('.pkpStats__graphSelectors button').map((b) => ({label: txt(b), pressed: b.getAttribute('aria-pressed'), disabled: b.disabled,
            describedBy: txt(document.getElementById(b.getAttribute('aria-describedby') || '-'))})),
        chartShown: !!g,
        srBox: t ? {parentClass: t.parentElement.className, attrs: Object.fromEntries([...t.attributes].map((a) => [a.name, a.value])),
            parentAttrs: Object.fromEntries([...t.parentElement.attributes].map((a) => [a.name, a.value]))} : null,
        srTables: qa('table.-screenReader').length,
        captions: t ? qa('caption', t).map(txt) : [],
        headers: t ? qa('thead th', t).map((th) => ({text: txt(th), scope: th.getAttribute('scope')})) : [],
        rowHeaderScope: t && q('tbody th', t) ? q('tbody th', t).getAttribute('scope') : null,
        rowCount: rows.length, first: rows[0] || null, last: rows[rows.length - 1] || null,
        sum: rows.reduce((a, [, v]) => a + (parseInt(v, 10) || 0), 0),
        nonZero: rows.filter(([, v]) => v !== '0').slice(0, 40),
        labels: rows.length <= 40 ? rows.map(([l]) => l) : [...rows.slice(0, 3), ...rows.slice(-3)].map(([l]) => l),
        srLive: t ? liveUp(t) : null,
        chartHidden: chart ? {own: chart.getAttribute('aria-hidden'), closest: chart.closest('[aria-hidden]') ? chart.closest('[aria-hidden]').getAttribute('aria-hidden') : null, canvas: !!q('canvas', chart)} : null,
        chartLive: g ? liveUp(g) : null,
        rangeLive: q('.pkpDateRange') ? liveUp(q('.pkpDateRange')) : null,
        filtersLive: q('.pkpStats__sidebar') ? liveUp(q('.pkpStats__sidebar')) : 'no filters panel',
        filtersButtonLive: (() => { const b = qa('button').find((x) => txt(x) === 'Filters'); return b ? liveUp(b) : 'no Filters button'; })(),
        live: qa('[aria-live]').map((e) => ({tag: e.tagName.toLowerCase(), cls: e.className, role: e.getAttribute('role'), live: e.getAttribute('aria-live'),
            atomic: e.getAttribute('aria-atomic'), relevant: e.getAttribute('aria-relevant'),
            holdsChart: !!q('.pkpStats__graph', e), holdsSrTable: !!q('table.-screenReader', e), holdsRange: !!q('.pkpDateRange', e),
            holdsFilters: !!q('.pkpStats__sidebar', e), titles: qa('h2', e).map(txt), count: txt(q('.pkpStats__itemsOfTotal', e)),
            buttons: qa('button', e).map((b) => txt(b) || b.getAttribute('aria-label')).slice(0, 12), searchbox: !!q('input[type=search]', e),
            tableRows: qa('table:not(.-screenReader) tbody tr', e).length, pagination: !!q('.pkpPagination', e)})),
        panel: panel ? {role: panel.getAttribute('role'), live: panel.getAttribute('aria-live')} : null,
        tableTitle: panel ? txt(q('h2', panel)) : null,
        count: panel ? txt(q('.pkpStats__itemsOfTotal', panel)) : null,
        cols: panel ? qa('table thead th', panel).map((th) => { const c = th.cloneNode(true); c.querySelectorAll('.pkpSearch, .-screenReader, .sr-only, svg').forEach((x) => x.remove()); return txt(c); }) : [],
        search: panel && q('input[type=search]', panel) ? {placeholder: q('input[type=search]', panel).getAttribute('placeholder'), label: q('input[type=search]', panel).getAttribute('aria-label')} : null,
        itemRows: panel ? qa('table tbody tr', panel).map((tr) => qa('td', tr).map(txt)).slice(0, 5) : [],
        links: panel ? qa('a.pkpStats__itemLink', panel).slice(0, 4).map((a) => ({text: txt(a), href: a.getAttribute('href'), target: a.getAttribute('target')})) : [],
        downloadReport: panel ? !!qa('button', panel).find((b) => txt(b) === 'Download Report') : false,
        infoIcon: panel && q('h2 .tooltipButton', panel) ? txt(q('h2 .tooltipButton', panel)) || q('h2 .tooltipButton', panel).getAttribute('aria-label') : null,
        loading: !!q('.pkpStats__loadingCover'),
    };
};

// One node's own entry in Chromium's accessibility tree: role, name, live properties.
async function axNode(page, selector) {
    const cdp = await page.context().newCDPSession(page);
    try {
        const {root} = await cdp.send('DOM.getDocument', {depth: 0});
        const {nodeId} = await cdp.send('DOM.querySelector', {nodeId: root.nodeId, selector});
        if (!nodeId) return {found: false};
        const {nodes} = await cdp.send('Accessibility.getPartialAXTree', {nodeId, fetchRelatives: false});
        const n = nodes[0];
        if (!n) return {found: true, inTree: false};
        const props = Object.fromEntries((n.properties || []).map((p) => [p.name, p.value && p.value.value]));
        return {found: true, role: n.role && n.role.value, name: n.name && n.name.value, ignored: !!n.ignored,
            reasons: (n.ignoredReasons || []).map((r) => r.name), live: props.live || null, atomic: props.atomic, relevant: props.relevant, busy: props.busy};
    } finally {
        await cdp.detach().catch(() => {});
    }
}

async function readChart(page) {
    await page.locator('.pkpStats__loadingCover').waitFor({state: 'detached', timeout: T}).catch(() => {});
    const dom = await page.evaluate(READ);
    const cap = dom.captions[0];
    const ax = {
        srTable: await axNode(page, '.pkpStats__graph table.-screenReader').catch((e) => ({err: flat(e.message)})),
        srBox: await axNode(page, '.pkpStats__graph .sr-only').catch((e) => ({err: flat(e.message)})),
        chart: await axNode(page, '.pkpStats__graph .chartjs-render-monitor').catch((e) => ({err: flat(e.message)})),
        chartSubtree: await axExposure(page, '.pkpStats__graph .chartjs-render-monitor').catch((e) => ({err: flat(e.message)})),
        panel: await axNode(page, '.pkpStats__panel').catch((e) => ({err: flat(e.message)})),
        byRoleTable: cap ? await page.getByRole('table', {name: cap, exact: true}).count() : null,
        byRoleRegionNamedByCaption: cap ? await page.getByRole('region', {name: cap}).count() : null,
        regions: await page.getByRole('region').evaluateAll((es) => es.map((e) => e.className)),
        srTree: await page.locator('.pkpStats__graph .sr-only').first().ariaSnapshot().then((s) => s.split('\n').slice(0, 7).join(' | ')).catch(() => null),
    };
    return {...dom, ax};
}

// ---------------------------------------------------------------- drive
forEachApp(async (app) => {
    const F = {app: app.name, run: RUN, started: new Date().toISOString(), yesterday: iso(1), steps: {}};
    const isOJS = app.name === 'ojs';
    const {page, close} = await launch(app);
    const dialogs = [];
    page.on('dialog', async (d) => {
        dialogs.push({type: d.type(), message: d.message(), at: page.url()});
        if (d.type() === 'beforeunload') await d.accept().catch(() => {}); else await d.dismiss().catch(() => {});
    });
    let n = 0;
    const snap = async (name, extra = {}) => {
        n += 1;
        const nm = `${String(n).padStart(2, '0')}-${name}`;
        await idle(page);
        const s = await screen(page);
        const chart = await readChart(page).catch((e) => ({err: flat(e.message, 300)}));
        record(nm, {...s, chart, ...extra});
        F.steps[nm] = {url: s.url, notices: s.notices, ...pick(chart), ...extra};
        return chart;
    };
    const pick = (c) => (c.err ? c : {heading: c.heading, range: c.range, buttons: c.buttons.map((b) => `${b.label}${b.pressed === 'true' ? '*' : ''}${b.disabled ? '(grey)' : ''}`).join(' '),
        caption: c.captions.join('|'), headers: c.headers.map((h) => h.text).join('|'), rowCount: c.rowCount, first: c.first, last: c.last, sum: c.sum, nonZero: c.nonZero,
        srAttrs: c.srBox && c.srBox.attrs, srParent: c.srBox && c.srBox.parentAttrs, srLive: c.srLive, chartHidden: c.chartHidden, chartLive: c.chartLive, rangeLive: c.rangeLive,
        filtersLive: c.filtersLive, filtersButtonLive: c.filtersButtonLive,
        live: c.live.map((l) => `${l.cls}|${l.role}|${l.live}|chart:${l.holdsChart}|sr:${l.holdsSrTable}|range:${l.holdsRange}|filters:${l.holdsFilters}|titles:${l.titles.join('/')}|count:${l.count}|search:${l.searchbox}|rows:${l.tableRows}|pages:${l.pagination}|btns:${l.buttons.join('/')}`),
        axSrTable: c.ax.srTable, axSrBox: c.ax.srBox, axChart: c.ax.chart, axChartSubtree: c.ax.chartSubtree, axPanel: c.ax.panel, byRoleTable: c.ax.byRoleTable,
        byRoleRegionNamedByCaption: c.ax.byRoleRegionNamedByCaption, regions: c.ax.regions, srTree: c.ax.srTree,
        tableTitle: c.tableTitle, count: c.count, cols: c.cols, search: c.search, itemRows: c.itemRows, links: c.links, downloadReport: c.downloadReport, infoIcon: c.infoIcon});
    const url = (ctx, kind) => app.url(`/index.php/${ctx}/stats/${{articles: 'publications/publications', journal: 'context/context', issues: 'issues/issues'}[kind]}`);
    const isList = (r) => /\/api\/v1\/stats\/(publications|contexts\/\d+|issues)(\?|$)/.test(r.url()) && r.request().method() === 'GET';
    const isTimeline = (r) => /\/api\/v1\/stats\/.+\/timeline(\?|$)/.test(r.url()) && r.request().method() === 'GET';
    const open = async (ctx, kind) => {
        const listed = page.waitForResponse(isList, {timeout: T}).catch(() => null);
        const r = await page.goto(url(ctx, kind));
        await listed;
        await page.locator('.pkpStats').first().waitFor({timeout: T}).catch(() => {});
        return r && r.status();
    };
    const btn = (label) => page.locator('.pkpStats__graphSelectors button').filter({hasText: new RegExp(`^\\s*${label}\\s*$`)});
    const press = async (label) => {
        const b = btn(label);
        if (await b.isDisabled()) return 'disabled';
        const drawn = page.waitForResponse(isTimeline, {timeout: T}).catch(() => null);
        await b.click();
        await drawn;
        return 'pressed';
    };
    const openList = async () => {
        if (!(await page.locator('.pkpDateRange__options').isVisible())) await page.locator('.pkpDateRange__button').first().click();
        await page.locator('.pkpDateRange__options').waitFor({timeout: T});
    };
    const preset = async (label) => {
        await openList();
        const drawn = page.waitForResponse(isTimeline, {timeout: T}).catch(() => null);
        await page.locator('.pkpDateRange__option').filter({hasText: new RegExp(`^\\s*${label}\\s*$`)}).click();
        await drawn;
    };
    const custom = async (start, end) => {
        await openList();
        await page.locator('.pkpDateRange__input--start').fill(start);
        await page.locator('.pkpDateRange__input--end').fill(end);
        const drawn = page.waitForResponse(isTimeline, {timeout: T}).catch(() => null);
        await page.locator('.pkpDateRange__form').getByRole('button', {name: 'Apply', exact: true}).click();
        await drawn;
    };
    const step = async (name, fn) => {
        try {
            const r = await fn();
            return r;
        } catch (e) {
            F.steps[`ERR-${name}`] = flat(e.stack || e.message, 600);
            console.log(`[s12681] ${app.name} ${RUN} ${name} failed: ${flat(e.message, 200)}`);
            return null;
        }
    };
    const kindLabel = {articles: 'art', journal: 'jrn', issues: 'iss'};
    const first = app.name === 'omp' ? 'Catalog Entries' : 'Abstracts';

    // The chart drive of one page as one role: arrival, the type switch, Monthly via the presets, the Rule 10 axis ends.
    async function chartDrive(ctx, kind, who, {full}) {
        const p = `${who}-${kindLabel[kind]}`;
        const st = await open(ctx, kind);
        const a = await snap(`${p}-arrive`, {status: st});
        if (a.err) return;
        if (kind !== 'journal') {
            const other = kind === 'issues' ? 'Downloads' : 'Files';
            const back = kind === 'issues' ? 'Views' : first;
            await step(`${p}-other`, async () => { await press(other); await snap(`${p}-${other.toLowerCase()}`); });
            await step(`${p}-back`, async () => { await press(back); await snap(`${p}-back`); });
        }
        await step(`${p}-l90`, async () => { await preset('Last 90 days'); await snap(`${p}-l90`); });
        await step(`${p}-l90m`, async () => { const r = await press('Monthly'); await snap(`${p}-l90-monthly`, {press: r}); });
        if (kind !== 'journal') {
            const other = kind === 'issues' ? 'Downloads' : 'Files';
            await step(`${p}-l90mo`, async () => { await press(other); await snap(`${p}-l90-monthly-${other.toLowerCase()}`); });
            await step(`${p}-l90mb`, async () => { await press(kind === 'issues' ? 'Views' : first); });
        }
        await step(`${p}-l30`, async () => { await preset('Last 30 days'); await snap(`${p}-l30-after-monthly`); });
        await step(`${p}-l12`, async () => { await preset('Last 12 months'); await snap(`${p}-l12`); });
        await step(`${p}-all`, async () => { await preset('All dates'); await snap(`${p}-all`); });
        if (!full) return;
        await step(`${p}-c5040`, async () => { await custom(iso(50), iso(40)); await snap(`${p}-custom-50-40`); });
        await step(`${p}-span90`, async () => { await custom(iso(91), iso(1)); await snap(`${p}-custom-91ago-yday-diff90`); });
        await step(`${p}-span91`, async () => { await custom(iso(92), iso(1)); await snap(`${p}-custom-92ago-yday-diff91`); });
        await step(`${p}-start31`, async () => { await custom(iso(32), iso(1)); await snap(`${p}-custom-start31-before-yday`); });
        await step(`${p}-start32`, async () => { await custom(iso(33), iso(1)); await snap(`${p}-custom-start32-before-yday`); });
        await step(`${p}-old`, async () => { await custom('2025-01-01', '2025-01-20'); await snap(`${p}-custom-2025-01-01-20`); });
    }

    try {
        // ---------------- pk: publicknowledge, read-only (scenario 1)
        if (want('pk')) {
            for (const [who, u] of [['jm', 'manager.maya'], ['se', 'sectioneditor.ana']]) {
                await signIn(page, u, {contextPath: app.contextPath});
                await step(`pk-${who}-art`, async () => {
                    await open(app.contextPath, 'articles');
                    await snap(`pk-${who}-art-arrive`);
                    if (who === 'jm') {
                        await page.locator('.pkpStats__panel').getByRole('button', {name: 'Download Report', exact: true}).click();
                        const dlg = page.getByRole('dialog').filter({hasText: 'Download a CSV'});
                        await dlg.waitFor({timeout: T});
                        await snap('pk-jm-art-download-window', {panels: await dlg.locator('.pkpStats__reportAction').evaluateAll((es) => es.map((e) => ({h: (e.querySelector('h2') || {}).textContent && e.querySelector('h2').textContent.replace(/\s+/g, ' ').trim(), b: [...e.querySelectorAll('button')].map((b) => b.textContent.replace(/\s+/g, ' ').trim())})))});
                        await dlg.getByRole('button', {name: 'Close', exact: true}).first().click();
                        await page.waitForTimeout(600);
                    }
                });
                await step(`pk-${who}-jrn`, async () => {
                    await open(app.contextPath, 'journal');
                    const c = await snap(`pk-${who}-jrn-arrive`);
                    const icon = page.locator('.pkpStats__panel h2 .tooltipButton').first();
                    await icon.hover();
                    const tip = page.locator('.v-popper__popper--shown .v-popper__inner').last();
                    await tip.waitFor({timeout: 5000}).catch(() => {});
                    F.steps[`pk-${who}-jrn-tooltip`] = flat(await tip.innerText().catch(() => null));
                    await page.mouse.move(0, 0);
                    await page.waitForTimeout(800);
                    F.steps[`pk-${who}-jrn-tooltip-after-leave`] = await page.locator('.v-popper__popper--shown').count();
                    return c;
                });
                if (isOJS) {
                    await step(`pk-${who}-iss`, async () => {
                        await open(app.contextPath, 'issues');
                        await snap(`pk-${who}-iss-arrive`);
                        const icon = page.locator('.pkpStats__panel h2 .tooltipButton').first();
                        await icon.hover();
                        const tip = page.locator('.v-popper__popper--shown .v-popper__inner').last();
                        await tip.waitFor({timeout: 5000}).catch(() => {});
                        F.steps[`pk-${who}-iss-tooltip`] = flat(await tip.innerText().catch(() => null));
                        await page.mouse.move(0, 0);
                    });
                }
            }
        }

        // ---------------- c3: scenario 3's figures, the type switch
        if (want('c3')) {
            const c3 = await seedC3(app);
            F.c3 = c3;
            for (const who of ['mgr', 'se']) {
                await signIn(page, `${c3}${who}`, {contextPath: c3});
                await step(`c3-${who}`, async () => {
                    await open(c3, 'articles');
                    await snap(`c3-${who}-art-arrive`);
                    await press('Files');
                    await snap(`c3-${who}-art-files`);
                    if (who === 'mgr') {
                        // reload with Files pressed: what the page comes back with
                        const listed = page.waitForResponse(isList, {timeout: T}).catch(() => null);
                        await page.reload();
                        await listed;
                        await snap('c3-mgr-art-files-reloaded');
                        await press('Files');
                    }
                    await press(first);
                    await snap(`c3-${who}-art-back`);
                    // search narrows the chart (Rule 13; the chart's copy follows)
                    const box = page.locator('.pkpStats__panel').getByRole('searchbox');
                    await box.fill('Quokka');
                    const drawn = page.waitForResponse(isTimeline, {timeout: T}).catch(() => null);
                    await box.press('Enter');
                    await drawn;
                    await snap(`c3-${who}-art-search-quokka`);
                    const d2 = page.waitForResponse(isTimeline, {timeout: T}).catch(() => null);
                    await page.locator('.pkpStats__panel').getByRole('button', {name: 'Clear search phrase', exact: true}).click();
                    await d2;
                });
                if (who === 'mgr') {
                    // The Tab walk from the first chart button: where does the keyboard go next?
                    await step('c3-tab', async () => {
                        await open(c3, 'articles');
                        await btn(first).focus();
                        const seq = [];
                        for (let i = 0; i < 6; i++) {
                            seq.push(await page.evaluate(() => {
                                const e = document.activeElement;
                                return `${e.tagName.toLowerCase()}.${(e.className || '').toString().slice(0, 40)} "${(e.textContent || e.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 40)}" inGraph=${!!e.closest('.pkpStats__graph')} inSr=${!!e.closest('.sr-only')}`;
                            }));
                            await page.keyboard.press('Tab');
                        }
                        F.steps['c3-mgr-tabwalk'] = seq;
                    });
                    // Leave with Files and Monthly pressed and a Custom Range typed, not applied.
                    await step('c3-leave', async () => {
                        await open(c3, 'articles');
                        await preset('Last 90 days');
                        await press('Files');
                        await press('Monthly');
                        await openList();
                        await page.locator('.pkpDateRange__input--start').fill(iso(20));
                        await page.locator('.pkpDateRange__input--end').fill(iso(10));
                        await snap('c3-mgr-art-before-leave');
                        const before = dialogs.length;
                        const side = page.getByRole('link', {name: app.name === 'omp' ? 'Press' : app.name === 'ops' ? 'Server' : 'Journal', exact: true});
                        F.steps['c3-mgr-leave-sidelink'] = await side.count();
                        if (await side.count()) await side.first().click(); else await page.goto(url(c3, 'journal'));
                        await page.waitForURL(/stats\/context/, {timeout: T}).catch(() => {});
                        await page.waitForTimeout(2500);
                        await snap('c3-mgr-left-to-journal', {dialogsOnLeave: dialogs.slice(before)});
                        await page.goBack();
                        await page.waitForTimeout(1500);
                        await snap('c3-mgr-back-to-articles');
                    });
                }
            }
        }

        // ---------------- c4: scenario 4's ranges, Journal page, Rule 10's ends
        if (want('c4')) {
            const c4 = await seedC4(app);
            F.c4 = c4;
            for (const who of ['mgr', 'se']) {
                await signIn(page, `${c4}${who}`, {contextPath: c4});
                await step(`c4-${who}-list`, async () => {
                    await open(c4, 'articles');
                    await openList();
                    await snap(`c4-${who}-art-rangelist`, {list: flat(await page.locator('.pkpDateRange__options').innerText(), 300)});
                    await page.locator('.pkpDateRange__button').first().click();
                });
                await chartDrive(c4, 'articles', `c4${who}`, {full: true});
                await chartDrive(c4, 'journal', `c4${who}`, {full: who === 'mgr'});
                await step(`c4-${who}-jrn-fields`, async () => {
                    await open(c4, 'journal');
                    const icon = page.locator('.pkpStats__panel h2 .tooltipButton').first();
                    await icon.hover();
                    const tip = page.locator('.v-popper__popper--shown .v-popper__inner').last();
                    await tip.waitFor({timeout: 5000}).catch(() => {});
                    F.steps[`c4-${who}-jrn-tooltip`] = flat(await tip.innerText().catch(() => null));
                    await page.mouse.move(0, 0);
                });
            }
        }

        // ---------------- c11 {OJS}: scenario 11's issues
        if (want('c11') && isOJS) {
            const ci = await seedC11(app);
            F.c11 = ci;
            for (const who of ['mgr', 'se']) {
                await signIn(page, `${ci}${who}`, {contextPath: ci});
                await chartDrive(ci, 'issues', `c11${who}`, {full: false});
                await step(`c11-${who}-fields`, async () => {
                    await open(ci, 'issues');
                    const icon = page.locator('.pkpStats__panel h2 .tooltipButton').first();
                    await icon.hover();
                    const tip = page.locator('.v-popper__popper--shown .v-popper__inner').last();
                    await tip.waitFor({timeout: 5000}).catch(() => {});
                    F.steps[`c11-${who}-iss-tooltip`] = flat(await tip.innerText().catch(() => null));
                    await page.mouse.move(0, 0);
                });
            }
        }

        // ---------------- p: A22's live region rewritten
        if (want('p')) {
            const pc = await seedP(app);
            F.p = pc;
            const OBS = () => {
                const el = document.querySelector('.pkpStats__panel');
                window.__mut = {added: 0, removed: 0, text: 0, rowsAdded: 0, rowsRemoved: 0, same: el};
                window.__obs = new MutationObserver((ms) => {
                    for (const m of ms) {
                        if (m.type === 'characterData') window.__mut.text++;
                        m.addedNodes.forEach((x) => { window.__mut.added++; if (x.nodeName === 'TR') window.__mut.rowsAdded++; });
                        m.removedNodes.forEach((x) => { window.__mut.removed++; if (x.nodeName === 'TR') window.__mut.rowsRemoved++; });
                    }
                });
                window.__obs.observe(el, {subtree: true, childList: true, characterData: true});
            };
            const OBS_END = () => {
                window.__obs.disconnect();
                const el = document.querySelector('.pkpStats__panel');
                const f = document.activeElement;
                return {...window.__mut, same: window.__mut.same === el, focusInPanel: !!(f && f.closest('.pkpStats__panel')), focus: f ? f.tagName.toLowerCase() + (f.type ? `[${f.type}]` : '') : null};
            };
            const observe = async (name, fn) => step(name, async () => {
                await page.evaluate(OBS);
                await fn();
                await idle(page);
                await page.waitForTimeout(400);
                const m = await page.evaluate(OBS_END);
                await snap(name, {mutations: m});
            });
            for (const who of ['mgr', 'se']) {
                await signIn(page, `${pc}${who}`, {contextPath: pc});
                await open(pc, 'articles');
                await snap(`p-${who}-art-arrive`);
                await observe(`p-${who}-art-l90`, async () => preset('Last 90 days'));
                await observe(`p-${who}-art-page2`, async () => { const l = page.waitForResponse(isList, {timeout: T}).catch(() => null); await page.locator('.pkpPagination__page').filter({hasText: /^\s*2\s*$/}).click(); await l; });
                await observe(`p-${who}-art-total`, async () => { const l = page.waitForResponse(isList, {timeout: T}).catch(() => null); await page.locator('.pkpStats__panel table thead th').getByRole('button', {name: /^Total/}).click(); await l; });
                await observe(`p-${who}-art-search`, async () => {
                    const box = page.locator('.pkpStats__panel').getByRole('searchbox');
                    await box.fill('Older only'); // letters only: a digit phrase can match the scratch tag in every work's text
                    const l = page.waitForResponse(isList, {timeout: T}).catch(() => null);
                    await box.press('Enter');
                    await l;
                });
                await step(`p-${who}-clear`, async () => { const l = page.waitForResponse(isList, {timeout: T}).catch(() => null); await page.locator('.pkpStats__panel').getByRole('button', {name: 'Clear search phrase', exact: true}).click(); await l; await idle(page); });
                await observe(`p-${who}-art-filter`, async () => {
                    await page.locator('.pkpStats .pkpHeader').first().getByRole('button', {name: 'Filters', exact: true}).click();
                    await page.locator('.pkpStats__sidebar.-isVisible').waitFor({timeout: T});
                    const l = page.waitForResponse(isList, {timeout: T}).catch(() => null);
                    await page.locator('.pkpStats__sidebar .pkpFilter__label').first().click();
                    await l;
                });
                await open(pc, 'journal');
                await snap(`p-${who}-jrn-arrive`);
                await observe(`p-${who}-jrn-l90`, async () => preset('Last 90 days'));
            }
        }

        // ---------------- w: Rule 10's "Word files included" (A17): a PDF and a Word download yesterday
        if (want('w')) {
            const t = tag('u64s1208w');
            await app.api.createContext({tag: t, users: users(t), ...(isOJS ? {sections: [{abbrev: 'ART', title: 'Articles'}], issues: [{volume: 1, number: '1', year: 2025, published: true}]} : {})});
            const word = {ojs: 'article.docx', omp: 'article.docx', ops: 'preprint.docx'}[app.name];
            const pdf = FILES[app.name][0];
            const files = app.name === 'omp'
                ? {publicationFormats: [{name: 'PDF', file: pdf, genre: 'Book Manuscript'}, {name: 'Word', file: word, genre: 'Book Manuscript'}]}
                : {galleys: [{label: 'PDF', file: pdf}, {label: 'Word', file: word}]};
            await app.api.createSubmission({tag: `${t}a`, context: t, submitter: `${t}au`, title: 'Word and PDF work', published: true, datePublished: '2025-01-10',
                ...(isOJS ? {section: 'ART', issue: {volume: 1, number: '1', year: 2025}} : {}), ...files,
                usage: [{daysAgo: 1, abstractViews: 1, fileViews: [1, 1]}]});
            F.w = t;
            await signIn(page, `${t}mgr`, {contextPath: t});
            await open(t, 'articles');
            await snap('w-mgr-art-arrive');
            await press('Files');
            await snap('w-mgr-art-files');
        }

        // ---------------- k: the information icon from the keyboard (publicknowledge, read-only):
        // Tab from the last chart button onward, and the icon focused directly; does its text show?
        if (want('k')) {
            await signIn(page, 'manager.maya', {contextPath: app.contextPath});
            for (const kind of isOJS ? ['journal', 'issues'] : ['journal']) {
                await step(`k-${kind}`, async () => {
                    await open(app.contextPath, kind);
                    await snap(`k-${kind}-arrive`);
                    const icon = page.locator('.pkpStats__panel h2 .tooltipButton').first();
                    const shown = () => page.locator('.v-popper__popper--shown').count();
                    const textInDom = () => page.evaluate(() => document.body.innerText.includes('Number of'));
                    F.steps[`k-${kind}-icon`] = await icon.evaluate((e) => ({tag: e.tagName.toLowerCase(), tabindex: e.getAttribute('tabindex'), role: e.getAttribute('role'),
                        label: e.getAttribute('aria-label') || e.textContent.replace(/\s+/g, ' ').trim()}));
                    F.steps[`k-${kind}-textBeforeHover`] = await textInDom();
                    await page.locator('.pkpStats__graphSelectors button:not([disabled])').last().focus(); // a disabled button takes no focus
                    const seq = [];
                    for (let i = 0; i < 5; i++) {
                        await page.keyboard.press('Tab');
                        seq.push(await page.evaluate(() => { const e = document.activeElement; return `${e.tagName.toLowerCase()}.${String(e.className).slice(0, 30)} "${(e.getAttribute('aria-label') || e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40)}"`; }));
                        seq.push(`tooltip shown: ${await shown()}`);
                    }
                    F.steps[`k-${kind}-tab`] = seq;
                    await icon.focus();
                    await page.waitForTimeout(800);
                    F.steps[`k-${kind}-iconFocused`] = {active: await page.evaluate(() => document.activeElement.className), shown: await shown(), textInDom: await textInDom()};
                });
            }
        }

        // locators for the test author
        await step('loc', async () => {
            const ctx = F.c3 || app.contextPath;
            if (F.c3) await signIn(page, `${F.c3}mgr`, {contextPath: F.c3});
            await open(ctx, 'articles');
            await loc(page, 'chart copy for screen readers, by role and caption', page.getByRole('table', {name: 'Total abstract views by date', exact: true}).or(page.getByRole('table', {name: 'Total catalog views by date', exact: true})));
            await loc(page, 'chart copy (CSS)', page.locator('.pkpStats__graph .sr-only table.-screenReader'));
            await loc(page, 'chart drawing (aria-hidden)', page.locator('.pkpStats__graph .chartjs-render-monitor[aria-hidden="true"]'));
            await loc(page, 'chart "Monthly" button', btn('Monthly'));
        });
    } finally {
        F.dialogs = dialogs;
        F.ended = new Date().toISOString();
        record('facts', F);
        await close();
    }
});
