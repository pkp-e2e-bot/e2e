// Kept check for pkp/ojs#6197 (pkp/pkp-lib#12853): the default theme's article page shows
// "Data availability" (statement + data citations) and "Funding" (statement + funders and
// grants) in the main column, after References, in place of the three sidebar blocks.
//
// Runs on the OJS dataset fleet as `dbarnes`. Seeds published submission 17 (publication 18):
// the Data Availability and Funding statements (SQL, since the publication is published), the
// seven data-citation field combinations of the issue's 2026-12-05 table plus four edges (a
// URI identifier that is a URL, a creator with a given name only, a DOI given as a URL, a title
// with markup), and four funders (ROR + two grants, no ROR with a name-only and a DOI-only
// grant, a second ROR, a name with no grants; a ROR funder's name comes from the local ROR cache) through the REST API; enables the
// Publication Facts Label plugin. Then reads the anonymous reader's article page: the main
// column's sections in order, each citation's and grant's text and links, what is left in the
// sidebar, and whether each PFL link's #hash names an element on the page.
//
// Reset first:  npm run fleet-prep -- --feature pr-ojs-6197 --apps ojs --dataset --reset
// Run:          PROBE_FEATURE=pr-ojs-6197 PROBE_AGENT=r1 PROBE_RUN=<pr|main> node bin/probe.js ojs shared/playwright/checks/sync/ojs-6197/walk.js [seed|read]
//               seed once, then read at the PR head (PROBE_RUN=pr) and at the base (PROBE_RUN=main,
//               the three files put back from upstream/main).
// Facts: .reports/pr-ojs-6197/r1/facts-<run>.json, screenshots beside them.
const fs = require('fs');
const path = require('path');
const {forEachApp, launch, signIn, signOut, apiAs, sql, shot, outDir} = require('../../../probe');

const mode = process.argv[2] || 'read';
const SID = 17;

const DATA_CITATIONS = [
    {relationshipType: 'non-analyzed', title: 'Edwards Aquifer recharge zone flowpaths'},
    {
        relationshipType: 'generated',
        authors: [
            {familyName: 'Kumiega', givenName: 'Lise'},
            {familyName: 'Fritz', givenName: 'Maria'},
            {familyName: 'Hudson', givenName: 'Paul'},
        ],
        year: 2026,
        title: 'Dye tracing and water-level time series, Edwards Aquifer',
        repository: 'Texas Water Data Repository',
        identifierType: 'DOI',
        identifier: '10.18738/T8/DEMO001',
        url: 'https://dataverse.tdl.org/dataset.xhtml?persistentId=doi:10.18738/T8/DEMO001',
    },
    {relationshipType: 'analyzed', title: 'National Water Information System', year: 2023, repository: 'U.S. Geological Survey'},
    {
        relationshipType: 'supporting',
        authors: [{familyName: 'Johnson', givenName: 'Sam'}, {familyName: 'Veni', givenName: 'George'}],
        title: 'Recharge zone tracer results',
    },
    {relationshipType: 'analyzed', title: 'USGS National Water Information System', url: 'https://waterdata.usgs.gov/nwis'},
    {
        relationshipType: 'analyzed',
        title: 'Groundwater microbiome sequencing',
        repository: 'NCBI GEO',
        identifierType: 'Accession',
        identifier: 'GSE123456',
        url: 'https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=GSE123456',
    },
    {relationshipType: 'generated', title: 'Water-level correlation notebooks', identifierType: 'Handle', identifier: '10138/12345', url: 'https://hdl.handle.net/10138/12345'},
    // Edges beyond the issue's table.
    {relationshipType: 'analyzed', title: 'Edge URI identifier', identifierType: 'URI', identifier: 'https://example.org/datasets/uri-1'},
    {relationshipType: 'analyzed', title: 'Edge given name only', authors: [{givenName: 'Consortium'}], year: 2024},
    {relationshipType: 'analyzed', title: 'Edge DOI given as URL', identifierType: 'DOI', identifier: 'https://doi.org/10.5061/dryad.edge1'},
    {relationshipType: 'analyzed', title: 'Edge <b>markup</b> & ampersand', identifierType: 'ISBN', identifier: '978-3-16-148410-0'},
];

const FUNDERS = [
    {
        funder: {ror: 'https://ror.org/0526kmt93'},
        grants: [
            {grantName: 'Grant name 1', grantNumber: '12345', grantDoi: '10.1000/182'},
            {grantNumber: '67890'},
        ],
    },
    {funder: {name: {en: 'Edge Foundation Without ROR'}}, grants: [{grantName: 'Doctoral fellowship'}, {grantDoi: '10.3030/101001234'}]},
    {funder: {ror: 'https://ror.org/01h531d29'}, grants: [{grantNumber: '357001', grantDoi: '10.5555/rcf.357001'}]},
    {funder: {name: {en: 'Edge Funder No Grants'}}},
];

forEachApp(async (app) => {
    const run = process.env.PROBE_RUN || 'pr';
    const facts = {app: app.name, mode, run};
    const fact = (k, v) => {
        facts[k] = v;
        console.log(`[fact] ${k}: ${JSON.stringify(v).slice(0, 1500)}`);
    };
    const pubId = Number(sql(app, `select current_publication_id from submissions where submission_id = ${SID}`));
    const ctxPath = 'publicknowledge';
    const {page, close} = await launch(app);
    try {
        if (mode === 'seed') {
            const ctxId = sql(app, `select journal_id from journals where path = '${ctxPath}'`);
            sql(app, `delete from publication_settings where publication_id = ${pubId} and setting_name in ('dataAvailability','fundingStatement')`);
            sql(app, `insert into publication_settings (publication_id, locale, setting_name, setting_value) values
                (${pubId}, 'en', 'dataAvailability', '<p>All data are deposited in the Texas Water Data Repository.</p>'),
                (${pubId}, 'en', 'fundingStatement', '<p>This work was funded by the agencies listed below.</p>')`);
            // The metadata toggles the PFL reads, and the PFL plugin itself.
            for (const [name, value] of [['funders', 'enable'], ['dataAvailability', 'enable'], ['dataCitations', 'enable']]) {
                sql(app, `delete from journal_settings where journal_id = ${ctxId} and setting_name = '${name}'`);
                sql(app, `insert into journal_settings (journal_id, locale, setting_name, setting_value) values (${ctxId}, '', '${name}', '${value}')`);
            }
            sql(app, `delete from plugin_settings where plugin_name = 'pflplugin' and context_id = ${ctxId}`);
            sql(app, `insert into plugin_settings (plugin_name, context_id, setting_name, setting_value, setting_type) values ('pflplugin', ${ctxId}, 'enabled', '1', 'bool')`);
            await signIn(page, 'dbarnes');
            await page.goto(`${app.baseURL}/index.php/${ctxPath}/dashboard/editorial?workflowSubmissionId=${SID}`);
            await page.waitForLoadState('networkidle');
            const base = `submissions/${SID}/publications/${pubId}`;
            const haveCitations = Number(sql(app, `select count(*) from data_citations where publication_id = ${pubId}`)) > 0;
            for (const dc of haveCitations ? [] : DATA_CITATIONS) {
                const r = await apiAs(page, 'POST', `${base}/dataCitations`, dc);
                fact(`seed dataCitation ${dc.title}`, {status: r.status(), body: (await r.text()).slice(0, 300)});
            }
            sql(app, `delete from funder_settings where funder_id in (select funder_id from funders where submission_id = ${SID})`);
            sql(app, `delete from funders where submission_id = ${SID}`);
            for (const f of FUNDERS) {
                const r = await apiAs(page, 'POST', `${base}/funders`, f);
                fact(`seed funder ${f.funder.name ? f.funder.name.en : f.funder.ror}`, {status: r.status(), body: (await r.text()).slice(0, 300)});
            }
            await signOut(page).catch(() => {});
        } else {
            const resp = await page.goto(`${app.baseURL}/index.php/${ctxPath}/article/view/${SID}`);
            fact('status', resp.status());
            await page.waitForLoadState('networkidle');
            fact('main column sections, in order', await page.locator('.main_entry > section.item, .main_entry > .item').evaluateAll((els) =>
                els.map((e) => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}.${[...e.classList].join('.')} :: ${(e.querySelector('h2, .label') || {}).textContent?.trim()}`)));
            fact('sidebar items', await page.locator('.entry_details > .item, .entry_details > section').evaluateAll((els) =>
                els.map((e) => `${e.id ? '#' + e.id : ''}.${[...e.classList].join('.')} :: ${(e.querySelector('h2, .label') || {}).textContent?.trim().slice(0, 40)}`)));
            const da = page.locator('section.data_availability');
            if (await da.count()) {
                fact('data availability html', (await da.innerHTML()).replace(/\s+/g, ' ').slice(0, 6000));
                fact('data citations', await da.locator('p.data_citation').evaluateAll((ps) => ps.map((p) => ({
                    label: p.querySelector('.relationship')?.textContent.trim() ?? null,
                    text: p.querySelector('.citation')?.textContent.replace(/\s+/g, ' ').trim(),
                    links: [...p.querySelectorAll('a')].map((a) => a.getAttribute('href')),
                }))));
            }
            const fu = page.locator('section.funding');
            if (await fu.count()) {
                fact('funders', await fu.locator('li.funder').evaluateAll((lis) => lis.map((li) => ({
                    name: li.querySelector('.name')?.textContent.replace(/\s+/g, ' ').trim(),
                    nameLink: li.querySelector('.name a')?.getAttribute('href') ?? null,
                    grants: [...li.querySelectorAll('.grant')].map((g) => g.textContent.replace(/\s+/g, ' ').trim()),
                }))));
            }
            // Old sidebar blocks, by their old anchors and classes.
            fact('old anchors present', await page.evaluate(() =>
                ['data-availability-statement', 'funding-statement', 'funding-data', 'data-availability', 'funding'].map((id) => `${id}: ${!!document.getElementById(id)}`)));
            // The Publication Facts Label: every in-page link it renders, and whether the hash resolves.
            fact('pfl links', await page.evaluate(() => {
                const pfl = document.querySelector('.pfl-container, #pfl, [class*="pfl"]');
                if (!pfl) return 'no PFL on the page';
                return [...document.querySelectorAll('[class*="pfl"] a, .pfl a')].map((a) => {
                    const href = a.getAttribute('href') || '';
                    const hash = href.includes('#') ? href.split('#')[1] : null;
                    return {text: a.textContent.trim().slice(0, 30), href, resolves: hash ? !!document.getElementById(hash) : null};
                });
            }));
            const dir = outDir();
            await da.count() && await da.screenshot({path: path.join(dir, `data-availability-${run}.png`)});
            await fu.count() && await fu.screenshot({path: path.join(dir, `funding-${run}.png`)});
            await page.screenshot({path: path.join(dir, `page-${run}.png`), fullPage: true});
        }
    } finally {
        fs.writeFileSync(path.join(outDir(), `facts-${mode}-${run}.json`), JSON.stringify(facts, null, 2));
        await close();
    }
});
