// Issue report docs/issues/pkp-lib-13246-crossref-export-fails-on-sandbox-orcid.md (from pkp/pkp-lib#13246):
// the report's Steps to reproduce, walked through the screens on PKP's default test dataset (a dataset
// fleet, harness.md "Dataset fleets"), context `publicknowledge`, as the dataset's own `dbarnes`. OJS
// (submissions 1 and 17) and OPS (preprints 2 and 17); OMP has no Crossref plugin. The kit builds
// nothing; the script empties the test install's dead `[proxy]` keys (the Preconditions: the server
// reaches crossref.org, whose schema the plugin checks each export against) and writes the one
// precondition only ORCID's sign-in creates with SQL (lib.js seedVerifiedOrcid).
//
//   1. sign in as dbarnes
//   2. Settings › Users & Roles › "ORCID": enabled, "Member Sandbox", placeholder client, "Save"
//   3-5. Settings › Website › Plugins: "Crossref Manager Plugin" ticked; "DOIs" › "Setup": prefix 10.1234,
//        "Save"; "Registration": Crossref, depositor name and email, "Save"
//   6. the SQL: Vajiheh Karbasizaed (submission / preprint 17) holds a verified sandbox iD
//   7. DOIs: tick both works, "Assign DOIs"
//   8. tick both again, "Export DOIs": the error window, or the file and its <person_name> elements
//   control: the other work alone, "Export DOIs"
//   way round: submission 17's Publication › "Contributors", as the editor sees it
//
// Argument `neighbour` (runs alone; steps 1-8 with a production-form iD, https://orcid.org/…): the file
// must hold <ORCID authenticated="true"> for Vajiheh Karbasizaed with the fix in and out.
//
// Reset first:  npm run fleet-prep -- --feature issues-lt1208c --dataset 3 --reset --apps ojs,ops
// Run (main):   bin/app-lock.sh shared ojs,ops -- env PROBE_FEATURE=issues-lt1208c PROBE_AGENT=lt1208c \
//                 node bin/probe.js all shared/playwright/checks/issues/crossref-export-fails-on-sandbox-orcid/walk.js [neighbour]
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lt1208c-3_5 PROBE_AGENT=lt1208c node bin/probe.js all <this file>
// The fix:      node bin/try-fix.js apply …/fix-ojs.diff ojs; … apply …/fix-ops.diff ops (PROBE_RUN=fix, nb-in; nb-out with the fix out)
// Facts: .reports/<feature>/lt1208c/orcid-<mode>-facts[-<run>]-<app>.json, the files orcid-<mode>-<step>[-<run>]-<n>.xml
const {forEachApp, launch, signIn, signOut, screen, shot, record, outFile} = require('../../../probe');
const L = require('./lib');

const NEIGHBOUR = process.argv.includes('neighbour');
const WORKS = {ojs: [1, 17], ops: [2, 17]};
const ORCID_WORK = 17;
const ORCID_EMAIL = 'vkarbasizaed@mailinator.com';
const IDS = {sandbox: 'https://sandbox.orcid.org/0000-0002-1825-0097', production: 'https://orcid.org/0000-0002-1825-0097'};

forEachApp(async (app) => {
    if (!['ojs', 'ops'].includes(app.name)) {
        console.log(`[lt1208c] ${app.name}: no Crossref plugin; skipped`);
        return;
    }
    if (!app.dataset) throw new Error('walk.js runs on a dataset fleet (fleet-prep --dataset n --reset)');
    const mode = NEIGHBOUR ? 'neighbour' : 'steps';
    const run = process.env.PROBE_RUN ? `-${process.env.PROBE_RUN}` : '';
    const nm = (s) => `orcid-${mode}-${s}${run}`;
    const facts = {app: app.name, line: app.line || 'main', dataset: app.dataset, mode, run: process.env.PROBE_RUN || null, steps: {}};
    facts.proxy = L.clearDeadProxy(app);
    const {page, close} = await launch(app);
    page.on('dialog', (d) => d.accept().catch(() => {}));
    const step = async (k, fn) => {
        try {
            const v = await fn();
            facts.steps[k] = v;
            console.log(`[lt1208c] ${app.name} ${k}: ${L.flat(JSON.stringify(v), 1500)}`);
            return v;
        } catch (e) {
            facts.steps[`ERROR ${k}`] = L.flat(String(e && e.stack ? e.stack : e), 1200);
            console.log(`[lt1208c] ${app.name} ERROR ${k}: ${L.flat(String(e), 400)}`);
            await shot(page, nm(`err-${k.replace(/\W+/g, '-')}`)).catch(() => {});
            return null;
        }
    };
    const fileFacts = (ex) => {
        if (!ex) return null;
        return {
            status: ex.status,
            body: ex.body,
            windows: ex.windows,
            log: ex.log,
            files: ex.files.map(({xml, ...f}) => ({...f, dois: L.doisOf(xml), personNames: L.personNamesOf(xml)})),
        };
    };
    try {
        await step('1 sign in', async () => {
            await signIn(page, 'dbarnes', {contextPath: app.contextPath});
            return {url: L.rel(page.url())};
        });
        await step('2 ORCID settings', async () => {
            const r = await L.setOrcidMember(page, app);
            record(nm('step2-orcid-settings'), await screen(page));
            return r;
        });
        await step('3-5 crossref setup', async () => L.setupCrossref(page, app));
        await step('6 SQL: verified iD', async () => L.seedVerifiedOrcid(app, ORCID_WORK, ORCID_EMAIL, NEIGHBOUR ? IDS.production : IDS.sandbox));
        const works = WORKS[app.name];
        await step('7 assign DOIs', async () => L.assignDois(page, app, works));
        await step('8 export DOIs, both works', async () => {
            const r = await L.exportDois(page, app, works, nm('step8-export'), outFile);
            record(nm('step8-dois-page'), await screen(page));
            await shot(page, nm('step8-dois-page')).catch(() => {});
            return fileFacts(r);
        });
        if (!NEIGHBOUR) {
            const other = works.find((w) => w !== ORCID_WORK);
            await step('control: export DOIs, the other work alone', async () => fileFacts(await L.exportDois(page, app, other, nm('control-export'), outFile)));
            if (!process.env.PROBE_RUN || /^r\d+$/.test(process.env.PROBE_RUN)) {
                await step('way round: contributors of 17', async () => {
                    const frame = L.workflowFrame(page, app);
                    await frame.gotoEditorial(ORCID_WORK);
                    await L.sleep(1000);
                    const entry = app.line === 'stable-3_5_0'
                        ? frame.menuLink('Contributors').last()
                        : await frame.revealPublicationEntry('Contributors');
                    await entry.click();
                    await L.sleep(1500);
                    const s = await screen(page);
                    record(nm('way-round-contributors'), s);
                    await shot(page, nm('way-round-contributors')).catch(() => {});
                    const panel = page.locator('[data-cy="workflow-primary-items"]');
                    return {
                        text: L.flat(await panel.innerText().catch(() => s.text && s.text.main), 1200),
                        buttons: await panel.getByRole('button').allInnerTexts().catch(() => []),
                    };
                });
            }
        }
        await signOut(page).catch(() => {});
    } finally {
        record(nm('facts'), facts);
        await close();
    }
});
