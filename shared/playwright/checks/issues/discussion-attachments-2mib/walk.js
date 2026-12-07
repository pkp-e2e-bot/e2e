// Issue report docs/issues/pkp-lib-13945-discussion-attachments-2mib.md (pkp/pkp-lib#13945): the
// report's Steps to reproduce, walked through the screens on PKP's default test dataset (a dataset
// fleet, harness.md "Dataset fleets"). The kit builds nothing.
//
// Precondition the script cannot set: the fleet's PHP server takes uploads above 2 MB. Restart the
// dataset fleet's server with an extra ini dir holding `upload_max_filesize = 5M` (post_max_size 8M):
//   mkdir -p /tmp/ini && printf 'upload_max_filesize = 5M\npost_max_size = 8M\n' > /tmp/ini/zz-upload.ini
//   npm run probe-servers -- --stop --dataset 1 && PHP_INI_SCAN_DIR=:/tmp/ini npm run probe-servers -- --start --dataset 1
// (a fleet-prep --reset keeps a running server, so the limit stays). Each record carries the page's
// `pkp.const.UPLOAD_MAX_FILESIZE`, the server's limit as the page knows it.
//
// Modes:
//   walk       main: steps 1–5 as dbarnes (Production stage, "Add", "Attach Files", "Upload File",
//              a 3 MiB PDF), then the control on OJS and OMP (steps 6–7: the same file through
//              "Production Ready Files" › "Upload", then "Attach Workflow Files"). 3.5: "Add discussion"
//              in the stage's discussions grid, its "Upload File" wizard with the same file.
//   neighbour  (the fix's) main: steps 1–5 with a 6 MiB PDF (over the server's 5 MB: still refused in the
//              browser) and a 1 MiB PDF (uploads).
//
// Reset first:  npm run fleet-prep -- --feature issues-lt1207a --dataset 1 --reset
// Run (main):   PROBE_FEATURE=issues-lt1207a PROBE_AGENT=lt1207a node bin/probe.js all shared/playwright/checks/issues/discussion-attachments-2mib/walk.js [walk|neighbour]
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 npm run fleet-prep -- --feature issues-lt1207a-3_5 --dataset 1 --reset
//               PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lt1207a-3_5 PROBE_AGENT=lt1207a node bin/probe.js all …/walk.js
// A fix trial: PROBE_RUN=fix (walk), nb-in / nb-out (neighbour).
// Facts: .reports/<feature>/lt1207a/d2m-<mode>[-<run>]-<app>.json
const {forEachApp, launch, signIn, record, screen, serverLog} = require('../../../probe');
const L = require('./lib');

const MODE = process.argv[2] || 'walk';
/** Per app, on the default dataset: a submission in Production that dbarnes can open. */
const SUB = {ojs: 5, omp: 4, ops: 1};
const PANEL = 'Production Tasks & Discussions';

forEachApp(async (app) => {
    const id = SUB[app.name];
    const out = {app: app.name, line: app.line || 'main', mode: MODE, submission: id, steps: {}, pageErrors: []};
    const log = serverLog(app);
    const from = log.mark();
    const {page} = await launch(app);
    page.on('pageerror', (e) => out.pageErrors.push(L.flat(e.message, 300)));
    const step = async (name, fn) => {
        try {
            out.steps[name] = await fn();
        } catch (e) {
            out.steps[name] = {error: L.flat(String(e && e.message), 400)};
        }
        console.log('[d2m]', app.name, name, JSON.stringify(out.steps[name]).slice(0, 900));
    };
    const {TasksDiscussionsPanel} = require('../../../pages/TasksDiscussionsPages.js');
    const panel = new TasksDiscussionsPanel(page, app.contextPath, {title: PANEL});

    /** Steps 2–5 on main with `file`; on acceptance, "Attach Files" and the message box's list. */
    const attachUpload = async (file, label) => {
        await panel.gotoEditorial(id, 'workflow_5');
        const limit = await L.pageLimit(page);
        const win = await panel.openAdd();
        const attachWin = await win.openAttachFiles();
        record(`${label}-attach-window`, await screen(page));
        const r = await L.uploadInAttachWindow(page, attachWin, file, label);
        const res = {file: file.name, bytes: file.bytes, pageLimit: limit, result: r.result, error: r.error, uploadRequests: r.uploadRequests, attachEnabled: r.attachEnabled, dialogText: r.dialogText};
        if (r.result === 'accepted' && r.attachEnabled) {
            await r.attachBtn.click();
            await page.getByRole('dialog', {name: 'Attach Files', exact: true}).waitFor({state: 'detached', timeout: L.T}).catch(() => {});
            res.listedUnderMessage = await win.attachedFile(file.name).isVisible().catch(() => false);
            record(`${label}-attached`, await screen(page));
        }
        return res;
    };

    await step('1-signIn', async () => {
        await signIn(page, 'dbarnes', {contextPath: app.contextPath});
        return page.url();
    });

    if (L.is35(app)) {
        const file = L.makePdf('lt1207a-3mib.pdf', 3);
        await step('3-addDiscussion-35', async () => {
            const grid = await L.openGrid35(page, app, id, 'workflow_5');
            const limit = await L.pageLimit(page);
            await grid.getByText(/Add discussion/i).first().click();
            const form = page.locator('form#queryForm').last();
            await form.waitFor({timeout: L.T});
            await page.waitForTimeout(1500);
            record('d2m-35-form', await screen(page));
            const upload = form.getByRole('link', {name: /Upload File/i}).first();
            await upload.waitFor({timeout: L.T});
            return {pageLimit: limit, uploadLink: L.flat(await upload.innerText())};
        });
        await step('5-upload-35', async () => {
            await page.locator('form#queryForm').last().getByRole('link', {name: /Upload File/i}).first().click();
            return L.legacyWizardUpload(page, file, 'd2m-35');
        });
        await step('5-listed-35', async () => {
            await page.waitForTimeout(1500);
            const form = page.locator('form#queryForm').last();
            record('d2m-35-after', await screen(page));
            return {listed: await form.getByText(file.name, {exact: false}).first().isVisible().catch(() => false)};
        });
    } else if (MODE === 'neighbour') {
        const big = L.makePdf('lt1207a-6mib.pdf', 6);
        const small = L.makePdf('lt1207a-1mib.pdf', 1);
        await step('N-6mib', () => attachUpload(big, 'd2m-nb-6'));
        await step('N-1mib', () => attachUpload(small, 'd2m-nb-1'));
    } else {
        const file = L.makePdf('lt1207a-3mib.pdf', 3);
        await step('2-5-upload', () => attachUpload(file, 'd2m-walk'));
        if (app.name !== 'ops') {
            await step('6-productionReadyUpload', async () => {
                const {WorkflowPage} = require('../../../pages/WorkflowPage.js');
                const {FileList} = require('../../../pages/SubmissionFilesPages.js');
                const frame = new WorkflowPage(page, app.contextPath);
                await frame.gotoEditorial(id, {menuKey: 'workflow_5'});
                const list = new FileList(page, frame, 'Production Ready Files');
                await list.uploadButton().click();
                const w = await L.legacyWizardUpload(page, file, 'd2m-ctl');
                await page.waitForTimeout(1000);
                w.listNames = await list.names().catch((e) => `error: ${L.flat(e.message, 200)}`);
                return w;
            });
            await step('7-attachWorkflowFile', async () => {
                await panel.gotoEditorial(id, 'workflow_5');
                const win = await panel.openAdd();
                const attachWin = await win.openAttachFiles();
                await attachWin.openWorkflowFiles();
                const stages = await attachWin.stageOptions();
                const chosen = (stages.find((s) => /Production/.test(s.label)) || {}).label;
                if (chosen) {
                    await attachWin.chooseStage(chosen).catch(() => {});
                }
                record('d2m-ctl-workflow-files', await screen(page));
                await attachWin.attachWorkflowFile(file.name);
                const listed = await win.attachedFile(file.name).isVisible().catch(() => false);
                record('d2m-ctl-attached', await screen(page));
                return {stages: stages.map((s) => s.label), chosen, listedUnderMessage: listed};
            });
        }
    }
    out.serverLog = log.since(from).map((l) => L.flat(l, 400));
    record(`d2m-${MODE}`, out);
});
