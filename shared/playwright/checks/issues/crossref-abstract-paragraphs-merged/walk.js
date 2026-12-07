// Issue report docs/issues/pkp-lib-13912-crossref-abstract-paragraphs-merged.md (from pkp/pkp-lib#13912):
// the report's Steps to reproduce, walked through the screens on PKP's default test dataset (a dataset
// fleet, harness.md "Dataset fleets"), context `publicknowledge`, as the dataset's own `dbarnes`. OJS
// (submission 1) and OPS (preprint 2); OMP has no Crossref plugin. The kit builds nothing; the script
// empties the test install's dead `[proxy]` keys (the Preconditions: the server reaches crossref.org,
// whose schema the plugin checks each file against).
//
//   1. sign in as dbarnes
//   2-4. Settings › Website › Plugins: "Crossref Manager Plugin" ticked; Settings › Distribution › "DOIs" › "Setup": prefix 10.1234,
//        "Save"; "Registration": Crossref, depositor name and email, "Save"
//   OJS 5-6. submission 1, which opens on its unpublished version 1.1: Publication › "Title & Abstract",
//        "Abstract" retyped as two paragraphs (Enter), the second with a line break (Shift+Enter), an
//        italic word (selected, Ctrl+I); "Save"
//   OJS 7. "Publish" (the version is in the published issue Vol. 1 No. 2 (2014)), confirmed
//   OPS 5. preprint 2: "Unpost", confirmed; 6. "Title & Abstract" as OJS 6; 7. "Post", confirmed
//   8. DOIs: tick the work, "Assign DOIs"
//   9-10. tick it again, "Export DOIs": the downloaded file's <jats:abstract>
//
// Argument `neighbour` (runs alone; steps 1-4, then 8-9 on a work whose abstract the steps do not touch:
// OJS submission 17, a plain-text abstract, OPS preprint 2 as loaded): the file is kept, to compare
// with the fix in and out (comparable(): batch id and timestamp blanked).
//
// Reset first:  npm run fleet-prep -- --feature issues-lt1207f --dataset 6 --reset --apps ojs,ops
// Run (main):   bin/app-lock.sh shared ojs,ops -- env PROBE_FEATURE=issues-lt1207f PROBE_AGENT=lt1207f \
//                 node bin/probe.js all shared/playwright/checks/issues/crossref-abstract-paragraphs-merged/walk.js [neighbour]
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lt1207f-3_5 PROBE_AGENT=lt1207f node bin/probe.js all <this file>
// The fix:      node bin/try-fix.js apply …/fix-ojs.diff ojs; … apply …/fix-ops.diff ops (PROBE_RUN=fix, nb-in; nb-out with the fix out)
// Facts: .reports/<feature>/lt1207f/abstract-<mode>[-<run>]-<app>.json, the files abstract-<mode>-<step>[-<run>]-<n>.xml
const {forEachApp, launch, signIn, signOut, screen, shot, record, outFile} = require('../../../probe');
const L = require('./lib');

const NEIGHBOUR = process.argv.includes('neighbour');
const WORK = {ojs: 1, ops: 2};
const NB_WORK = {ojs: 17, ops: 2};
const PARTS = ['First paragraph with an ', 'italic', ' word.', 'Second paragraph.', 'Third line.'];

forEachApp(async (app) => {
    if (!['ojs', 'ops'].includes(app.name)) {
        console.log(`[lt1207f] ${app.name}: no Crossref plugin; skipped`);
        return;
    }
    if (!app.dataset) throw new Error('walk.js runs on a dataset fleet (fleet-prep --dataset n --reset)');
    const mode = NEIGHBOUR ? 'neighbour' : 'steps';
    const run = process.env.PROBE_RUN ? `-${process.env.PROBE_RUN}` : '';
    const nm = (s) => `abstract-${mode}-${s}${run}`;
    const facts = {app: app.name, line: app.line || 'main', dataset: app.dataset, mode, run: process.env.PROBE_RUN || null, steps: {}};
    facts.proxy = L.clearDeadProxy(app);
    const {page, close} = await launch(app);
    page.on('dialog', (d) => d.accept().catch(() => {}));
    const step = async (k, fn) => {
        try {
            const v = await fn();
            facts.steps[k] = v;
            console.log(`[lt1207f] ${app.name} ${k}: ${L.flat(JSON.stringify(v), 1500)}`);
            return v;
        } catch (e) {
            facts.steps[`ERROR ${k}`] = L.flat(String(e && e.stack ? e.stack : e), 1200);
            console.log(`[lt1207f] ${app.name} ERROR ${k}: ${L.flat(String(e), 400)}`);
            await shot(page, nm(`err-${k.replace(/\W+/g, '-')}`)).catch(() => {});
            return null;
        }
    };
    try {
        await step('1 sign in', async () => {
            await signIn(page, 'dbarnes', {contextPath: app.contextPath});
            return {url: L.rel(page.url())};
        });
        await step('2-4 crossref setup', async () => L.setupCrossref(page, app));
        const id = NEIGHBOUR ? NB_WORK[app.name] : WORK[app.name];
        if (!NEIGHBOUR) {
            if (app.name === 'ops') {
                await step('5 unpost', async () => {
                    const frame = L.workflowFrame(page, app);
                    await frame.gotoEditorial(id);
                    await page.waitForTimeout(1000);
                    const r = await L.unpostShown(page);
                    record(nm('step5-unposted'), await screen(page));
                    return r;
                });
            }
            await step('6 abstract retyped', async () => {
                const r = await L.retypeAbstract(page, app, id, PARTS);
                record(nm('step6-abstract-saved'), await screen(page));
                await shot(page, nm('step6-abstract-saved'));
                return r;
            });
            await step('7 publish', async () => {
                const r = await L.publishShownVersion(page);
                record(nm('step7-published'), await screen(page));
                return r;
            });
        }
        await step('8 assign DOIs', async () => L.assignDois(page, app, id));
        const ex = await step('9 export DOIs', async () => {
            const r = await L.exportDois(page, app, id, nm('step9-export'), outFile);
            record(nm('step9-dois-page'), await screen(page));
            await shot(page, nm('step9-dois-page')).catch(() => {});
            return {...r, files: r.files.map(({xml, ...f}) => f)};
        });
        await step('10 the file', async () => {
            if (!ex || !ex.files.length) return {file: null};
            const fs = require('fs');
            const xml = fs.readFileSync(require('path').join(L.REPO, ex.files[0].saved), 'utf8');
            return {abstracts: L.abstractsOf(xml), titles: L.titlesOf(xml), head: xml.slice(0, 600)};
        });
        await signOut(page).catch(() => {});
    } finally {
        record(nm('facts'), facts);
        await close();
    }
});
