// Kept walk of issue report docs/issues/pkp-lib-13660-datacite-remote-galley-export-deposit-fails.md
// (pkp/pkp-lib#13660): on a DataCite journal, a work with a remote galley, or a galley saved without a file, can be
// neither exported nor deposited. PKP's default test dataset (docs/process/dataset.md), OJS only (OMP and OPS
// ship no DataCite plugin). Mutates the dataset: reset the fleet before each run.
//
// WALK=steps (default)  the report's Steps 1-15 as `dbarnes` (and `admin` for "Failed Jobs"), on submission 17:
//                       1-3 DOIs Setup, the DataCite plugin, Registration; 4-6 unpublish, a remote galley
//                       "Remote lv9c" after "PDF", publish; 7-8 "Assign DOIs", "Export DOIs";
//                       9-11 "Deposit DOIs" with jobs run at page loads (the dataset's job_runner = On): the DOIs
//                       page reloaded until no deposit is queued, the row expanded, Administration › "Failed Jobs";
//                       12-15 a galley with neither a file nor a remote address: unpublish, "Remote lv9c"
//                       deleted, "Nofile lv9c" added with its upload cancelled, publish, "Assign DOIs", "Export DOIs".
//                       After each export, read.php builds the same records server-side (validation off).
// WALK=nb               the neighbour a fix must leave alone, galleys with a file: after Steps 1-4, a galley
//                       "Data lv9c" (component "Data Set", a "Description", no "Subject": a Subject is
//                       pkp/pkp-lib#13680's fault), publish, "Assign DOIs", "Export DOIs", and read.php's records
//                       (the PDF's: JournalArticle, its format and size; the data set's: Dataset, its description).
// WALK=nofile           "Deposit DOIs" for a galley with neither a file nor an address: Steps 1-4, the "Nofile lv9c"
//                       galley of step 13 (no remote galley), 6, 7, then 9-11 (the deposit, the row, "Failed Jobs").
// WALK=wayround         the way round checked for the Impact: Steps 1-4, "Remote lv9c" added with a file
//                       ("Article Text") and then made remote in its "Edit" window, publish, the reader's link,
//                       then 7-11 (assign, export, deposit, the row, "Failed Jobs").
// "Deposit DOIs" (9) records after each reload, 5 seconds apart, the job's tries and whether "Failed Jobs" has it.
// Every step records the state it finds (a control gone, a window left open) and never throws.
//
// Run (feature and dataset from the fleet file; PROBE_RUN keeps each run's records apart):
//   npm run fleet-prep -- --feature issues-lv1209c --apps ojs --dataset 2 --reset
//   PROBE_FEATURE=issues-lv1209c PROBE_AGENT=lv1209c bin/app-lock.sh shared ojs -- \
//     node bin/probe.js ojs shared/playwright/checks/issues/datacite-remote-galley-export-deposit-fails/walk.js
//   3.5: PKP_E2E_LINE=stable-3_5_0 in front of both, feature issues-lv1209c-3_5, PROBE_RUN=r35.
// No assertions: the script records, the report reads the records.
const path = require('path');
const {expect} = require('@playwright/test');
const {forEachApp, launch, signIn, screen, shot, record, loc, idle, sql, serverLog} = require('../../../probe');
const {T, sleep, flat, noticeRecorder, notices, stepper, openMenuPage, readRecords} = require('./lib');

const REPO = path.resolve(__dirname, '../../../../..');
const WALK = process.env.WALK || 'steps';
const REMOTE = 'Remote lv9c';
const REMOTE_URL = 'https://example.com/lv9c.html';
const NOFILE = 'Nofile lv9c';
const DATA = 'Data lv9c';
const DESCRIPTION = 'lv9c data set description';

forEachApp(async (app) => {
    if (app.name !== 'ojs') {
        console.log(`${app.name}: no DataCite plugin, nothing to walk`);
        return;
    }
    const is35 = app.line === 'stable-3_5_0';
    const SUB = 17;
    const name = `walk-${WALK}`;
    const pub = Number(sql(app, `select current_publication_id from submissions where submission_id = ${SUB}`));
    const out = {app: app.name, line: app.line || 'main', walk: WALK, submission: SUB, publication: pub, steps: {}};
    const fx = path.join(REPO, 'apps/ojs/playwright/fixtures/files/notes.md');
    const {DoiSettings, DoisPage} = require('../../../pages/DoisPages.js');
    const {WorkflowPage} = require('../../../pages/WorkflowPage.js');
    const {GalleyManager, GALLEY_UPLOAD_TITLE} = require('../../../pages/GalleysPages.js');
    const {UploadWizard, WIZARD_STEPS} = require('../../../pages/SubmissionFilesPages.js');
    const {FailedJobDetailsPage} = require('../../../pages/AdminPages.js');
    const {page, close} = await launch(app);
    await noticeRecorder(page);
    const {step} = stepper(app, page, name, out);
    const pubStatus = () => sql(app, `select status from publications where publication_id = ${pub}`);
    const galleys = () => sql(app, `select g.label || '|seq:' || g.seq || '|file:' || coalesce(g.submission_file_id::text, '-') || '|remote:' || coalesce(g.remote_url, '-') || '|genre:' || coalesce(sf.genre_id::text, '-') || '|doi:' || coalesce(d.doi, '-') || '|status:' || coalesce(d.status::text, '-') || '|msg:' || coalesce((select left(ds.setting_value, 160) from doi_settings ds where ds.doi_id = d.doi_id and ds.setting_name like '%ailedMsg' and ds.setting_value <> '' limit 1), '-') from publication_galleys g left join submission_files sf on sf.submission_file_id = g.submission_file_id left join dois d on d.doi_id = g.doi_id where g.publication_id = ${pub} order by g.seq, g.galley_id`).split('\n').filter(Boolean);
    const fileSettings = (fid) => sql(app, `select coalesce(string_agg(setting_name || '[' || locale || ']=' || left(setting_value, 60), '; '), '(none)') from submission_file_settings where submission_file_id = ${fid} and setting_name in ('subject', 'description')`);
    const articleDoi = () => sql(app, `select coalesce(d.doi, '-') || '|status:' || coalesce(d.status::text, '-') || '|msg:' || coalesce((select left(ds.setting_value, 160) from doi_settings ds where ds.doi_id = d.doi_id and ds.setting_name like '%ailedMsg' and ds.setting_value <> '' limit 1), '-') from publications p left join dois d on d.doi_id = p.doi_id where p.publication_id = ${pub}`);
    const records = () => { try { return readRecords(app, SUB); } catch (e) { return {error: flat(e.message, 600)}; } };
    try {
        await signIn(page, 'dbarnes');
        const settings = new DoiSettings(page, app.contextPath);
        const dois = new DoisPage(page, app.contextPath);
        const frame = new WorkflowPage(page, app.contextPath);
        const g = new GalleyManager(page, frame);

        // 1-3: DOIs Setup, the DataCite plugin, Registration
        await step('1-setup', async () => {
            await settings.goto('Setup');
            await idle(page);
            const kinds = await settings.kinds();
            await settings.prefixBox().fill('10.1234');
            const galleyKind = kinds.find((k) => /galleys/i.test(k.label));
            if (galleyKind && !galleyKind.checked) await settings.kindBox(galleyKind.label).check();
            const r = await settings.pressSave(settings.setup);
            await idle(page);
            return {kinds, save: r.status(), after: await screen(page),
                stored: sql(app, `select string_agg(setting_name || '=' || setting_value, '; ') from journal_settings where setting_name in ('doiPrefix', 'enabledDoiTypes', 'enableDois')`)};
        });
        await step('2-plugin', async () => {
            await settings.gotoPlugins('dataciteplugin');
            const was = await settings.pluginBox('dataciteplugin').isChecked();
            if (!was) await settings.setPluginEnabled('dataciteplugin', true);
            return {was, now: await settings.pluginBox('dataciteplugin').isChecked()};
        });
        await step('3-registration', async () => {
            await settings.goto('Registration');
            await idle(page);
            await settings.chooseAgency('DataCite');
            await idle(page);
            await settings.field('username').fill('lv9c.user');
            await settings.field('password').fill('lv9c-pass');
            await settings.testingBox('Use the DataCite test system').check();
            await settings.field('testUsername').fill('lv9c.test');
            await settings.field('testPassword').fill('lv9c-testpass');
            await settings.field('testDOIPrefix').fill('10.5072');
            const r = await settings.pressSave(settings.registration);
            await idle(page);
            await shot(page, `${name}-registration`);
            return {save: r.status(), after: await screen(page),
                stored: sql(app, `select string_agg(setting_name || '=' || setting_value, '; ') from journal_settings where setting_name = 'registrationAgency'`)};
        });

        const openPublicationPage = async () => {
            if (!is35) {
                await page.goto(`/index.php/${app.contextPath}/en/dashboard/editorial?workflowSubmissionId=${SUB}&workflowMenuKey=publication_${pub}_titleAbstract`);
                await idle(page);
            } else {
                await openMenuPage(page, frame, SUB, 'Title & Abstract');
            }
            await expect(page.getByRole('button', {name: /^(Unpublish|Publish|Schedule For Publication)$/}).first()).toBeVisible({timeout: T});
        };
        const unpublish = (id) => step(id, async () => {
            await openPublicationPage();
            await page.getByRole('button', {name: 'Unpublish', exact: true}).first().click();
            const dlg = page.getByRole('dialog').filter({has: page.getByRole('button', {name: 'Unpublish', exact: true})}).last();
            await expect(dlg).toBeVisible({timeout: T});
            const question = flat(await dlg.innerText());
            const done = page.waitForResponse((r) => /\/unpublish/.test(r.url()), {timeout: T});
            await dlg.getByRole('button', {name: 'Unpublish', exact: true}).click();
            const r = await done;
            await idle(page);
            return {question, status: r.status(), publicationStatus: pubStatus()};
        });
        const publish = (id) => step(id, async () => {
            await openPublicationPage();
            const btn = page.getByRole('button', {name: /^(Publish|Schedule For Publication)$/}).first();
            const label = flat(await btn.innerText());
            await btn.click();
            await sleep(1500);
            await idle(page);
            const first = await screen(page);
            // main: the "Review Publishing Details" panel, then the confirmation window; 3.5: the window alone
            const confirm = page.getByRole('button', {name: 'Confirm', exact: true});
            if (await confirm.isVisible().catch(() => false)) {
                const stage = page.locator('select[name="versionStage"]');
                if (await stage.isVisible().catch(() => false)) {
                    await stage.selectOption('VoR').catch(() => {});
                    await page.locator('select[name="versionIsMinor"]').selectOption('false').catch(() => {});
                }
                const back = page.getByRole('radio', {name: 'Assign To Current/Back Issue'});
                if (await back.isVisible().catch(() => false)) {
                    await sleep(1500);
                    if (!(await page.locator('input[name="assignment"]:checked').count())) await back.check();
                    const sel = page.locator('select[name="issueId"]');
                    if (await sel.isVisible().catch(() => false) && !(await sel.inputValue())) {
                        const opt = sel.locator('option').filter({hasText: /Vol\. 1 No\. 2/});
                        await sel.selectOption((await opt.first().getAttribute('value')) || '');
                    }
                }
                await confirm.click();
                await sleep(1000);
            }
            const dlg = page.getByRole('dialog').filter({has: page.getByRole('button', {name: /^(Publish|Schedule For Publication)$/})}).last();
            await expect(dlg).toBeVisible({timeout: T});
            const window = flat(await dlg.innerText(), 500);
            const done = page.waitForResponse((r) => /\/publish(\?|$)/.test(r.url()) && r.request().method() !== 'GET', {timeout: T});
            await dlg.getByRole('button', {name: /^(Publish|Schedule For Publication)$/}).last().click();
            const r = await done;
            await idle(page);
            await sleep(1000);
            return {button: label, first: flat(first.text && (first.text.dialog || first.text.main), 500), window, status: r.status(), publicationStatus: pubStatus()};
        });
        const openGalleys = async () => {
            if (!is35) {
                await page.goto(`/index.php/${app.contextPath}/en/dashboard/editorial?workflowSubmissionId=${SUB}&workflowMenuKey=publication_${pub}_galleys`);
                await frame.expectOpen(SUB);
            } else {
                await openMenuPage(page, frame, SUB, 'Galleys');
            }
            await g.expectLoaded();
            await idle(page);
        };
        const bulk = async (label) => {
            await dois.goto();
            await idle(page);
            await expect(dois.row(SUB)).toBeVisible({timeout: T});
            await dois.tick([SUB]);
            const dlg = await dois.chooseBulkAction(label);
            return {dlg, question: flat(await dlg.innerText())};
        };
        const assign = (id) => step(id, async () => {
            const {dlg, question} = await bulk('Assign DOIs');
            const acted = page.waitForResponse((r) => /\/api\/v1\/dois\//.test(r.url()) && r.request().method() !== 'GET', {timeout: T});
            await dlg.getByRole('button', {name: 'Assign DOIs', exact: true}).click();
            const r = await acted;
            await sleep(2000);
            await idle(page);
            return {question, status: r.status(), body: flat(await r.text().catch(() => ''), 300), notices: await notices(page), galleys: galleys(), articleDoi: articleDoi()};
        });
        const exportDois = (id) => step(id, async () => {
            const {dlg, question} = await bulk('Export DOIs');
            const l0 = serverLog(app).mark();
            const acted = page.waitForResponse((r) => /\/api\/v1\/dois\/submissions\/export/.test(r.url()), {timeout: T});
            const download = page.waitForEvent('download', {timeout: 15_000}).catch(() => null);
            await dlg.getByRole('button', {name: 'Export DOIs', exact: true}).click();
            const r = await acted;
            const body = flat(await r.text().catch(() => ''), 500);
            const dl = await download;
            await sleep(2500);
            await idle(page);
            const after = await screen(page);
            await shot(page, `${name}-${id}`);
            return {question, status: r.status(), body, download: dl ? dl.suggestedFilename() : null,
                errorWindow: after.text ? after.text.dialog : null, notices: await notices(page),
                serverLogExport: serverLog(app).since(l0).filter((l) => !/schemaValidate|LibXMLError|XML validation failed|Filter output validation/.test(l)).slice(0, 8),
                galleys: galleys(), articleDoi: articleDoi(), records: records()};
        });
        const depositQueued = () => Number(sql(app, "select count(*) from jobs where payload like '%DepositSubmission%'") || 0);
        const deposit = (id) => step(id, async () => {
            const {dlg, question} = await bulk('Deposit DOIs');
            const acted = page.waitForResponse((r) => /\/api\/v1\/dois\/submissions\/deposit/.test(r.url()), {timeout: T});
            await dlg.getByRole('button', {name: 'Deposit DOIs', exact: true}).click();
            const r = await acted;
            const body = flat(await r.text().catch(() => ''), 300);
            await sleep(1500);
            const ns = await notices(page);
            const queued = sql(app, `select substring(payload from 'displayName":"([^"]+)') from jobs order by id`).split('\n').filter(Boolean);
            const atOnce = {galleys: galleys(), articleDoi: articleDoi()};
            // job_runner = On: the queue runs at the end of web requests; reload until no deposit is queued,
            // recording after each load the job's tries and whether it has reached "Failed Jobs"
            const tries = () => sql(app, "select coalesce(max(attempts)::text, '-') from jobs where payload like '%DepositSubmission%'");
            const failedNow = () => Number(sql(app, `select count(*) from failed_jobs where id > ${out.failedBefore || 0}`) || 0);
            const trace = [{load: 0, tries: tries(), queued: depositQueued(), failed: failedNow()}];
            let loads = 0;
            for (; loads < 30; loads++) {
                await sleep(5000);
                await dois.reload();
                await idle(page);
                trace.push({load: loads + 1, tries: tries(), queued: depositQueued(), failed: failedNow()});
                if (loads >= 2 && depositQueued() === 0) break;
            }
            return {question, status: r.status(), body, notices: ns, queuedAtOnce: queued, atOnce, reloads: loads + 1, trace,
                jobsLeft: sql(app, 'select count(*) from jobs'), galleys: galleys(), articleDoi: articleDoi()};
        });
        const rowAfter = (id) => step(id, async () => {
            await dois.reload();
            const row = dois.row(SUB);
            await expect(row).toBeVisible({timeout: T});
            const badge = flat(await dois.rowBadge(row).innerText().catch(() => null));
            await dois.expand(row, SUB).catch(() => {});
            await idle(page);
            await shot(page, `${name}-${id}`);
            return {badge, table: flat(await dois.expanded(row).locator('table').innerText().catch(() => null), 500),
                row: flat(await row.innerText().catch(() => null), 600), galleys: galleys(), articleDoi: articleDoi()};
        });
        const failedJobs = (id, since) => step(id, async () => {
            const failed = sql(app, `select id || ' | ' || substring(payload from 'displayName":"([^"]+)') || ' | ' || split_part(exception, E'\\n', 1) from failed_jobs where id > ${since} order by id`).split('\n').filter(Boolean).map((l) => flat(l, 500));
            await signIn(page, 'admin');
            await page.goto(app.url('/index.php/index/admin/failedJobs'));
            await idle(page);
            await sleep(1000);
            const list = await screen(page);
            await shot(page, `${name}-${id}`);
            const details = [];
            for (const line of failed) {
                const fid = Number(line.split(' | ')[0]);
                const d = new FailedJobDetailsPage(page);
                await d.goto(fid).catch(() => {});
                await idle(page);
                details.push({id: fid, exception: flat(await d.attributeRow('Exception').innerText().catch(() => null), 500)});
                await shot(page, `${name}-${id}-job-${fid}`);
            }
            await signIn(page, 'dbarnes');
            return {failedJobsDb: failed, list: flat(list.text && list.text.main, 1200), details};
        });
        const maxFailed = () => Number(sql(app, 'select coalesce(max(id), 0) from failed_jobs'));

        const addGalleyWindow = async (label) => {
            await openGalleys();
            const win = await g.openCreate();
            await win.type(win.labelBox(), label);
            return win;
        };

        if (WALK === 'nb') {
            // the neighbour: galleys with a file keep their records
            await unpublish('nb-4-unpublish');
            await step('nb-5-add-data-galley', async () => {
                const win = await addGalleyWindow(DATA);
                await win.save();
                const wizard = new UploadWizard(page, GALLEY_UPLOAD_TITLE);
                await wizard.expectOpen();
                await wizard.chooseComponent('Data Set');
                await wizard.attach(fx, 'notes.md');
                await wizard.continueTo(WIZARD_STEPS[1]);
                const fields = await wizard.fieldLabels();
                const desc = wizard.reviewDetailsPanel().getByRole('textbox', {name: /^Description/}).first();
                const shown = await desc.isVisible().catch(() => false);
                if (shown) { await desc.fill(DESCRIPTION); await desc.blur(); }
                await shot(page, `${name}-wizard-review-details`);
                await wizard.continueTo(WIZARD_STEPS[2]);
                await wizard.complete();
                await idle(page);
                await sleep(1000);
                const fid = Number(sql(app, `select submission_file_id from publication_galleys where publication_id = ${pub} and label = '${DATA}'`));
                await openGalleys();
                return {fields, descriptionBoxShown: shown, labelsOnScreen: await g.labels().catch(() => null), galleys: galleys(), fileSettings: fileSettings(fid)};
            });
            await publish('nb-6-publish');
            await assign('nb-7-assign');
            await exportDois('nb-8-export');
            return;
        }

        if (WALK === 'nofile') {
            // the deposit of a galley with neither a file nor an address (Steps 1-4, 13's galley, 6, 7, 9-11)
            await unpublish('nf-4-unpublish');
            await step('nf-13-nofile-galley', async () => {
                const win = await addGalleyWindow(NOFILE);
                const r = await win.save();
                const wizard = new UploadWizard(page, GALLEY_UPLOAD_TITLE);
                await wizard.expectOpen();
                await g.cancelWizard();
                await idle(page);
                await sleep(1000);
                await openGalleys();
                return {save: r.status(), labelsOnScreen: await g.labels().catch(() => null), galleys: galleys()};
            });
            await publish('nf-6-publish');
            await assign('nf-7-assign');
            const f0 = maxFailed();
            out.failedBefore = f0;
            await deposit('nf-9-deposit');
            await rowAfter('nf-10-row-after-deposit');
            await failedJobs('nf-11-failed-jobs', f0);
            return;
        }

        if (WALK === 'wayround') {
            // a way round on screen? "Remote lv9c" added with a file first, then made remote in its "Edit" window
            await unpublish('wr-4-unpublish');
            await step('wr-5-file-then-remote', async () => {
                await openGalleys();
                await g.addGalley({label: REMOTE, component: 'Article Text', file: fx, name: 'notes.md'});
                await idle(page);
                await sleep(1000);
                await openGalleys();
                const withFile = galleys();
                const win = await g.openEdit(REMOTE);
                await win.setRemote(true);
                await win.type(win.remoteUrlBox(), REMOTE_URL);
                const form = flat(await win.form().innerText().catch(() => null), 500);
                const r = await win.save();
                await idle(page);
                await sleep(1000);
                await openGalleys();
                await shot(page, `${name}-wr-galleys`);
                return {withFile, form, save: r.status(), labelsOnScreen: await g.labels().catch(() => null), galleys: galleys()};
            });
            await publish('wr-6-publish');
            await step('wr-reader-link', async () => {
                await page.goto(`/index.php/${app.contextPath}/article/view/${SUB}`);
                await idle(page);
                const link = page.getByRole('link', {name: REMOTE}).first();
                const href = await link.getAttribute('href').catch(() => null);
                let lands = null;
                if (href) {
                    const resp = await page.request.get(href, {maxRedirects: 0}).catch(() => null);
                    lands = resp ? {status: resp.status(), location: resp.headers().location || null} : null;
                }
                return {href, lands};
            });
            await assign('wr-7-assign');
            await exportDois('wr-8-export');
            const f0 = maxFailed();
            out.failedBefore = f0;
            await deposit('wr-9-deposit');
            await rowAfter('wr-10-row-after-deposit');
            await failedJobs('wr-11-failed-jobs', f0);
            return;
        }

        // 4-6: a remote galley, in its own order after "PDF", published again
        await unpublish('4-unpublish');
        await step('5-add-remote-galley', async () => {
            const win = await addGalleyWindow(REMOTE);
            await loc(page, 'Galley window: the remote box', win.remoteBox());
            await win.setRemote(true);
            await loc(page, 'Galley window: "URL of remotely-hosted content"', win.remoteUrlBox());
            await win.type(win.remoteUrlBox(), REMOTE_URL);
            const form = flat(await win.form().innerText().catch(() => null), 500);
            await shot(page, `${name}-remote-galley-window`);
            const r = await win.save();
            await idle(page);
            await sleep(1000);
            await openGalleys();
            return {form, save: r.status(), labelsOnScreen: await g.labels().catch(() => null), galleys: galleys()};
        });
        await publish('6-publish');

        // 7-8: assign and export
        await assign('7-assign');
        await exportDois('8-export');

        // 9-11: deposit, jobs at page loads (the dataset's job_runner = On)
        const f0 = maxFailed();
        out.failedBefore = f0;
        await deposit('9-deposit');
        await rowAfter('10-row-after-deposit');
        await failedJobs('11-failed-jobs', f0);

        // 12-15: a galley with neither a file nor a remote address
        await unpublish('12-unpublish');
        await step('13-nofile-galley', async () => {
            await openGalleys();
            await g.openDelete(REMOTE);
            const del = await g.confirmDelete();
            await idle(page);
            const afterDelete = galleys();
            const win = await addGalleyWindow(NOFILE);
            const r = await win.save();
            const wizard = new UploadWizard(page, GALLEY_UPLOAD_TITLE);
            await wizard.expectOpen();
            const wizardText = flat(await wizard.dialog().innerText().catch(() => null), 300);
            await g.cancelWizard();
            await idle(page);
            await sleep(1000);
            await openGalleys();
            await shot(page, `${name}-13-galleys`);
            return {delete: del.status(), afterDelete, save: r.status(), wizardText, labelsOnScreen: await g.labels().catch(() => null), galleys: galleys()};
        });
        await publish('14-publish');
        await assign('15a-assign');
        await exportDois('15b-export-nofile');
    } finally {
        record(name, out);
        await close();
    }
});
