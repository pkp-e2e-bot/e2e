// Issue report docs/issues/U13-A7-abnt-citation-runs-text-together.md (U13 A7):
// the report's Steps to reproduce, walked through the screens on PKP's default
// test dataset (a dataset fleet, harness.md "Dataset fleets"), context
// `publicknowledge`, as the dataset's own users. The kit builds nothing.
//
//   precondition: `rvaca` ticks "Citation Style Language" (Settings › Website
//      › Plugins), then signs out
//   steps 1-4 (signed out): open the published item's page (OPS preprint 2,
//      OJS article 17; OMP book 5 as the control), "More Citation Formats" ›
//      "ABNT"; the citation's text and markup are recorded
//   steps 5-7: `rvaca` opens the plugin's "Settings", types "London, U.K."
//      into "Publisher Location", "OK"; on the preprint server opens
//      submission 1 (in Production, never posted) and presses "Post", "Post";
//      signed out, preprint 1's "ABNT". Controls read after step 5: preprint
//      2's, article 17's and book 5's "ABNT" again.
//   `nb` as the script's argument (the fix's neighbour, run alone on a fresh
//      reset, with the fix in and out): the same setup (plugin, place, the
//      post), then signed out every format the list offers but "ABNT" on
//      preprints 2 and 1 and article 17, and every format of book 5,
//      "ABNT" included; the fix must leave them as they are.
//
// Reset first:  npm run fleet-prep -- --feature issues-ir1207d --dataset 5 --reset
// Run (main):   bin/app-lock.sh shared ojs,omp,ops -- env PROBE_FEATURE=issues-ir1207d PROBE_AGENT=ir1207d node bin/probe.js all shared/playwright/checks/issues/abnt-citation-runs-text-together/walk.js
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 npm run fleet-prep -- --feature issues-ir1207d-3_5 --dataset 5 --reset
//               PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-ir1207d-3_5 PROBE_AGENT=ir1207d node bin/probe.js all shared/playwright/checks/issues/abnt-citation-runs-text-together/walk.js
// Facts: .reports/<feature>/<agent>/facts[-<run>]-<app>.json (`facts-nb` for the neighbour)
const {forEachApp, launch, signIn, signOut, screen, shot, record, idle} = require('../../../probe');
const L = require('./lib');

const NB = process.argv.includes('nb');
const PLACE = 'London, U.K.';
const POST_ID = 1; // OPS submission 1, in Production in the dataset

// The published item the steps open, per app.
const ITEM = {
    ojs: {path: 'article/view/17', what: 'article 17'},
    ops: {path: 'preprint/view/2', what: 'preprint 2'},
    omp: {path: 'catalog/book/5', what: 'book 5 (control)'},
};

forEachApp(async (app) => {
    const item = ITEM[app.name];
    const isOPS = app.name === 'ops';
    const {page, close} = await launch(app);
    const facts = {line: app.line, dataset: app.dataset, mode: NB ? 'nb' : 'steps'};
    const fact = (k, v) => {
        facts[k] = v;
        const abnt = v && v.formats && v.formats.ABNT;
        console.log(`[fact] ${app.name} ${k}: ${abnt ? `ABNT ${abnt.status} | ${abnt.text}\n    html: ${abnt.html}` : L.flat(JSON.stringify(v)).slice(0, 600)}`);
    };
    const open = async (path, label) => {
        const r = await page.goto(app.url(`/index.php/${app.contextPath}/${path}`));
        await idle(page);
        return {label, status: r ? r.status() : null};
    };
    const abnt = (path, label, shotName) => async () => {
        const opened = await open(path, label);
        const read = await L.readFormats(page, ['ABNT'], async () => {
            record(`${shotName}-screen`, await screen(page));
            await shot(page, shotName).catch(() => {});
        });
        return {...opened, ...read};
    };
    const others = async (path, label, keepAbnt) => {
        const opened = await open(path, label);
        const output = page.locator('#citationOutput');
        await output.waitFor({state: 'visible', timeout: L.T});
        const names = (await page.locator('#cslCitationFormats a[data-json-href]').allTextContents()).map(L.flat);
        return {...opened, ...(await L.readFormats(page, keepAbnt ? names : names.filter((n) => n !== 'ABNT')))};
    };
    try {
        // Precondition: the manager ticks the plugin, signs out.
        await signIn(page, 'rvaca');
        fact('0 plugin', await L.enablePlugin(page, app));
        if (!NB) {
            await signOut(page);
            // Steps 1-2 (OPS), 3-4 (OJS); the book on OMP.
            fact('1-4 abnt', await abnt(item.path, item.what, 'abnt')());
            await signIn(page, 'rvaca');
        }
        // Step 5: "Publisher Location".
        fact('5 place', await L.setPlace(page, app, PLACE));
        // Step 6: post submission 1 (the preprint server).
        if (isOPS) {
            await L.openPublication(page, app, POST_ID);
            record('6-before-post', await screen(page));
            fact('6 post', await L.post(page));
        }
        await signOut(page);
        if (!NB) {
            if (isOPS) fact('7 abnt', await abnt(`preprint/view/${POST_ID}`, `preprint ${POST_ID}`, 'abnt-7')());
            // Controls after step 5: the item of steps 1-4 again.
            fact('control after 5', await abnt(item.path, item.what, 'abnt-control')());
        } else {
            fact('nb item', await others(item.path, item.what, app.name === 'omp'));
            if (isOPS) fact('nb posted', await others(`preprint/view/${POST_ID}`, `preprint ${POST_ID}`, false));
        }
    } catch (e) {
        facts.error = L.flat(e.stack || String(e)).slice(0, 1500);
        console.log(`[error] ${app.name}: ${facts.error}`);
        record(NB ? 'error-nb' : 'error', await screen(page).catch(() => null));
    } finally {
        record(NB ? 'facts-nb' : 'facts', facts);
        await close();
    }
});
