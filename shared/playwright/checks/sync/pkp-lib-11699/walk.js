/**
 * @file shared/playwright/checks/sync/pkp-lib-11699/walk.js
 *
 * The screen half of walk.sh's neighbour check (docs/issues/2026-11-09-pkp-lib-11699.md): on a
 * dataset fleet just upgraded from the stable-3_5_0 dataset, `dbarnes` opens the submission that
 * holds a discussion and the page is recorded, with whether the discussion's subject shows.
 * Run by walk.sh (mode nb); alone:
 *   PROBE_FEATURE=<feature> PROBE_AGENT=<agent> node bin/probe.js <app> shared/playwright/checks/sync/pkp-lib-11699/walk.js
 */
const {forEachApp, launch, signIn, screen, record, shot, idle, sql} = require('../../../probe');

forEachApp(async (app) => {
    if (!app.dataset) {
        throw new Error(`${app.name}: not a dataset fleet`);
    }
    const ctx = app.contextPath;
    const row = sql(app, "SELECT assoc_id, stage_id, coalesce(title, '') FROM edit_tasks WHERE assoc_type = 1048585 ORDER BY edit_task_id LIMIT 1");
    if (!row) {
        record('discussion', {note: 'no discussion in this dataset'});
        return;
    }
    const [id, stage, title] = row.split('|');
    const {page, close} = await launch(app);
    try {
        await signIn(page, 'dbarnes', {contextPath: ctx});
        await page.goto(app.url(`/index.php/${ctx}/en/dashboard/editorial?workflowSubmissionId=${id}`));
        await idle(page);
        let shown = false;
        try {
            await page.getByText(title, {exact: false}).first().waitFor({timeout: 20_000});
            shown = true;
        } catch {
            shown = false;
        }
        const s = await screen(page);
        record('discussion', {submissionId: Number(id), stage: Number(stage), title, shown, screen: s});
        await shot(page, 'discussion');
    } finally {
        await close();
    }
});
