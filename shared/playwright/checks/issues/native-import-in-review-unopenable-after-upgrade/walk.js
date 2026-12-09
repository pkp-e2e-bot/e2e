// pkp/pkp-lib#13728: a submission the Native XML plugin imported into a review stage on 3.4
// has no review round, an upgrade leaves it that way, and its workflow then fails to open.
// The report's Steps, on PKP's default datasets (OJS and OMP; a preprint server has no review stage).
//
// Steps 1 to 4, on a 3.4 install (a stable-3_4_0 dataset fleet); keeps the install for the upgrade:
//   PKP_E2E_LINE=stable-3_4_0 PROBE_FEATURE=<3.4 dataset fleet feature> PROBE_AGENT=<id> node bin/probe.js ojs,omp shared/playwright/checks/issues/native-import-in-review-unopenable-after-upgrade/walk.js import34
// What 3.4 itself shows for the copies (alone, on the 3.4 fleet the import34 run left): their workflow
// pages, and what each stage tab offers the editor there.
//   PKP_E2E_LINE=stable-3_4_0 ... node bin/probe.js ojs,omp shared/playwright/checks/issues/native-import-in-review-unopenable-after-upgrade/walk.js look34
// Steps 5 to 7, on a dataset fleet of the version under test (main, or stable-3_5_0 with
// PKP_E2E_LINE=stable-3_5_0 in front): loads the kept 3.4 install into the fleet, runs
// `php tools/upgrade.php upgrade`, then opens the imported submissions from the Dashboard:
//   PROBE_FEATURE=<dataset fleet feature> PROBE_AGENT=<id> node bin/probe.js ojs,omp shared/playwright/checks/issues/native-import-in-review-unopenable-after-upgrade/walk.js
// Neighbour (alone): after the same upgrade (UPGRADED=1 in front reads a fleet the walk has just
// upgraded), the review rounds of every other submission, and the workflows of the submission an
// import was exported from and of the copy imported past review, which never had a round.
//   ... node bin/probe.js ojs,omp shared/playwright/checks/issues/native-import-in-review-unopenable-after-upgrade/walk.js nb
const {forEachApp, launch, signIn, signOut, record, screen, shot, idle, sql, serverLog} = require('../../../probe');
const L = require('./lib');

const MODE = ['import34', 'look34', 'nb'].includes(process.argv[2]) ? process.argv[2] : 'walk';

// The submissions exported and imported on 3.4, by ID in the stable-3_4_0 dataset.
const PLAN = {
    // 9 "Enabling Openness…" (Internal Review), 15 "Expansive Discourses…" (External Review), 1 "The ABCs of Human Survival…" (Copyediting)
    omp: {export: [9, 15, 1], review: [9, 15], past: 1},
    // 7 "Developing efficacy beliefs in the classroom" (Review), 3 "The Facets Of Job Satisfaction…" (Copyediting)
    ojs: {export: [7, 3], review: [7], past: 3},
};

forEachApp(async (app) => {
    const plan = PLAN[app.name];
    if (!plan) return; // OPS: no review stage
    const facts = {app: app.name, line: app.line || 'main', mode: MODE};
    const {page, close} = await launch(app);
    try {
        if (MODE === 'import34') {
            const before = L.roundsState(app);
            const maxBefore = Math.max(...before.map((s) => s.id));
            await signIn(page, 'dbarnes', {contextPath: app.contextPath});
            await L.openNativeTool(app, page);
            facts.export = await L.exportSubmissions(app, page, plan.export);
            facts.import = await L.importFile(page, facts.export.file);
            await signOut(page).catch(() => {});
            const after = L.roundsState(app);
            const stageOf = (id) => before.find((s) => s.id === id).stage;
            facts.imported = after.filter((s) => s.id > maxBefore).map((s) => ({
                id: s.id,
                stage: s.stage,
                status: s.status,
                rounds: s.rounds,
                source: plan.export.find((id) => stageOf(id) === s.stage),
                stageAssignments: Number(sql(app, `select count(*) from stage_assignments where submission_id = ${s.id}`)),
            }));
            facts.sources = before.filter((s) => plan.export.includes(s.id));
            facts.kept = L.saveInstall(app, facts.imported);
            return;
        }

        if (MODE === 'look34') {
            await signIn(page, 'dbarnes', {contextPath: app.contextPath});
            facts.looks = [];
            for (const copy of L.savedImport(app).filter((c) => plan.review.includes(c.source))) {
                const failed = [];
                const onResponse = (r) => { if (r.status() >= 400) failed.push({url: L.rel(r.url()).slice(0, 140), status: r.status()}); };
                page.on('response', onResponse);
                await page.goto(app.url(`/index.php/${app.contextPath}/workflow/access/${copy.id}`));
                await idle(page).catch(() => {});
                await L.sleep(3000);
                await idle(page).catch(() => {});
                page.off('response', onResponse);
                const s = await screen(page);
                record(`look34-${copy.id}`, s);
                await shot(page, `look34-${copy.id}`);
                // What each stage tab offers the editor: its text and its controls.
                const tabs = [];
                const links = page.locator('#stageTabs > ul > li > a');
                for (let i = 0; i < (await links.count()); i++) {
                    const name = L.flat(await links.nth(i).innerText(), 60);
                    await links.nth(i).click();
                    await idle(page).catch(() => {});
                    await L.sleep(2500);
                    await idle(page).catch(() => {});
                    const panel = page.locator('#stageTabs > div[aria-hidden="false"]').first();
                    tabs.push({
                        name,
                        text: L.flat(await panel.innerText().catch(() => null), 700),
                        controls: [...new Set((await panel.locator('button:visible, a.pkp_linkaction:visible, a.pkp_button:visible').allInnerTexts().catch(() => [])).map((t) => L.flat(t, 50)).filter(Boolean))],
                    });
                }
                facts.looks.push({id: copy.id, stage: copy.stage, url: L.rel(page.url()), failed, text: L.flat(s.text && s.text.main, 1500), tabs});
            }
            return;
        }

        const imported = L.savedImport(app);
        const copyOf = (source) => imported.find((s) => s.source === source);
        facts.imported = imported;
        if (!(MODE === 'nb' && process.env.UPGRADED === '1')) {
            // Step 5
            facts.upgrade = L.loadAndUpgrade(app, MODE === 'nb' ? 'nb-upgrade' : 'upgrade');
        }
        const state = L.roundsState(app);
        const importedIds = imported.map((s) => s.id);
        facts.importedNow = state.filter((s) => importedIds.includes(s.id));
        await signIn(page, 'dbarnes', {contextPath: app.contextPath});

        const view = async (id, name) => {
            const d = await L.dashboardRow(app, page, id);
            const out = {id, listed: d.found, heading: d.heading, columns: d.columns, cells: d.cells};
            if (!d.found) return {...out, ids: d.ids};
            Object.assign(out, await L.pressView(app, page, d.row, id, name, serverLog));
            out.own = out.answers.filter((a) => new RegExp(`/submissions/${id}$`).test(a.url) && a.method === 'GET').map((a) => a.status);
            await L.closeWorkflow(page);
            return out;
        };

        if (MODE === 'nb') {
            // Every submission the fault does not touch keeps its rounds.
            facts.others = state.filter((s) => !plan.review.map((id) => copyOf(id).id).includes(s.id)).map((s) => `${s.id}/${s.stage}/${s.rounds}`).join(' ');
            facts.pastCopy = await view(copyOf(plan.past).id, `nb-past-copy-${copyOf(plan.past).id}`);
            facts.source = await view(plan.review[0], `nb-source-${plan.review[0]}`);
            return;
        }

        // Steps 6 and 7
        facts.views = [];
        for (const source of plan.review) {
            const copy = copyOf(source);
            facts.views.push({source, stage: copy.stage, ...(await view(copy.id, `workflow-${copy.id}`))});
        }
        // Control: the submission the first copy was exported from, which has its round.
        facts.control = await view(plan.review[0], `control-${plan.review[0]}`);
        await signOut(page).catch(() => {});
    } catch (e) {
        facts.error = L.flat(e.stack || e.message, 800);
        throw e;
    } finally {
        record(`facts-${MODE}`, facts);
        console.log(JSON.stringify(facts, null, 1));
        await close();
    }
});
