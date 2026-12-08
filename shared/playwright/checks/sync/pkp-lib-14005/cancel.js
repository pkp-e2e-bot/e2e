// rr366a S1: cancelling a new-version upload of a revision file (pkp-lib#14005).
// Scratch context; submission in review round 1 with "Request Revisions" seeded; the author
// uploads file A; the section editor records "Request Revisions" again (round back to 1); the
// author opens "Upload" above "Revisions Uploaded", picks "revision of A", attaches B (step 1),
// then presses "Cancel". Reads stored round status, A's file id, the editor's mail, the
// revisions-submitted / revisions-requested lists for editor and author, the author's Tasks.
// Run (lib/pkp at the PR head, at its base fdc4d352a9, and with ./fix.diff applied through bin/try-fix.js;
// PROBE_RUN head, base, fix):
//   PROBE_FEATURE=sync PROBE_AGENT=rr366a PROBE_RUN=<run> ONLY=ojs,omp node bin/probe.js all shared/playwright/checks/sync/pkp-lib-14005/cancel.js
// Kept from the regression read rr366a (S1, .reports/sync/rr366a/suspicions.md).
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const {forEachApp, launch, signIn, screen, shot, record, idle, tag, sql, apiAs} = require(`${ROOT}/probe`);
const A = require(`${ROOT}/checks/issues/author-revisions-upload-offered-then-refused/lib.js`);

const COMPONENT = {ojs: 'Article Text', omp: 'Book Manuscript'};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

forEachApp(async (app) => {
    if (!COMPONENT[app.name]) return;
    const R = require(path.resolve(ROOT, '../../apps/omp/playwright/pages/ReviewStagePages.js'));
    const t = tag('rr366s1');
    const users = [
        {username: `${t}se`, roles: ['sectionEditor'], givenName: 'Sela', familyName: 'Deciding'},
        {username: `${t}au`, roles: ['author'], givenName: 'Ava', familyName: 'Author'},
    ];
    await app.api.createContext({tag: t, context: {name: `RR366 ${t}`, acronym: 'RR366', contactName: 'RR Contact', contactEmail: `${t}contact@mail.test`}, users});
    const sub = await app.api.createSubmission({tag: `${t}s`, context: t, submitter: `${t}au`, title: `RR366 S1 ${t}`,
        decisions: ['sendExternalReview', 'requestRevisions'], reviewRounds: [app.name === 'omp' ? {stage: 'external', reviewers: []} : {reviewers: []}],
        participants: [{username: `${t}se`, role: 'sectionEditor'}]});
    const id = sub.submissionId;
    const appCtx = {...app, contextPath: t};
    const o = {app: app.name, tag: t, id};
    const emailOf = (u) => sql(app, `select email from users where username = '${u}'`).trim();
    const seMail = emailOf(`${t}se`);
    const files = () => sql(app, `select submission_file_id, file_id, file_stage, assoc_id, uploader_user_id, updated_at from submission_files where submission_id = ${id} order by 1`);
    const lists = async (page) => {
        const out = {};
        for (const q of ['revisionsSubmitted', 'revisionsRequested']) {
            const r = await apiAs(page, 'GET', `_submissions/reviews?${q}=true&count=50`);
            const b = await r.json().catch(() => null);
            out[q] = {status: r.status(), ids: b && b.items ? b.items.map((x) => x.id) : b};
        }
        return out;
    };
    const {page, close} = await launch(app);
    try {
        o.seed = {stored: A.storedRounds(app, id)};
        // 1 author uploads A
        await signIn(page, `${t}au`, {contextPath: t});
        await A.openWorkflow(page, appCtx, id, {author: true});
        o.uploadA = await A.uploadThrough(page, A.uploadRevisionsButton(page), COMPONENT[app.name], A.smallFile('rr366-a.txt'));
        o.afterA = {stored: A.storedRounds(app, id), files: files()};
        await sleep(1500);
        // 2 section editor requests revisions again
        await signIn(page, `${t}se`, {contextPath: t});
        await A.openWorkflow(page, appCtx, id);
        await R.requestRevisions(page, R.workflowModal(page), {newRound: false});
        await idle(page);
        o.afterSecondRequest = {stored: A.storedRounds(app, id), lists: await lists(page)};
        await sleep(1500);
        // 3 author revises A, attaches B, cancels
        await signIn(page, `${t}au`, {contextPath: t});
        o.authorBefore = {lists: null};
        await A.openWorkflow(page, appCtx, id, {author: true});
        o.authorBefore.lists = await lists(page);
        const since = new Date();
        await A.uploadButton(page).first().click();
        const wiz = page.getByRole('dialog').filter({has: page.locator('.pkp_controller_fileUpload')}).last();
        await wiz.locator('.pkp_controller_fileUpload').first().waitFor({state: 'attached', timeout: 30_000});
        await idle(page);
        const revise = wiz.locator('select[id^="revisedFileId"]');
        o.reviseOptions = await revise.locator('option').allInnerTexts();
        const optA = o.reviseOptions.find((x) => /rr366-a/.test(x));
        await revise.selectOption({label: optA});
        const B = A.smallFile('rr366-b.txt');
        const answered = page.waitForResponse((r) => /upload-file/.test(r.url()) && r.request().method() === 'POST', {timeout: 60_000});
        await wiz.locator('input[type="file"]').first().setInputFiles(B.path);
        o.uploadB = {status: (await answered).status()};
        await idle(page);
        o.afterAttach = {stored: A.storedRounds(app, id), files: files()};
        record('s1-attached', await screen(page));
        const cancelled = page.waitForResponse((r) => r.url().includes('cancel-file-upload'), {timeout: 30_000});
        await wiz.getByRole('link', {name: 'Cancel', exact: true}).click();
        const cr = await cancelled;
        o.cancel = {status: cr.status(), body: (await cr.text().catch(() => '')).slice(0, 200)};
        await idle(page);
        await sleep(1000);
        o.afterCancel = {stored: A.storedRounds(app, id), files: files(), authorLists: await lists(page)};
        o.mailToEditorSinceAttach = await app.mail.count({to: seMail, since});
        o.mailSubjects = await app.mail.find({to: seMail, since, timeoutMs: 8000}).then((m) => m.Subject).catch(() => null);
        o.authorTasks = await A.tasks(page, appCtx);
        await shot(page, 's1-author-tasks');
        // 4 editor's view
        await signIn(page, `${t}se`, {contextPath: t});
        await page.goto(app.url(`/index.php/${t}/en/dashboard/editorial`));
        await idle(page);
        o.editorLists = await lists(page);
        record('s1-editor-dashboard', await screen(page));
        await shot(page, 's1-editor-dashboard');
    } catch (e) {
        o.error = String(e.stack || e.message).slice(0, 1200);
        await shot(page, 's1-error').catch(() => {});
    } finally {
        record('s1-facts', o);
        console.log(JSON.stringify(o, null, 1).slice(0, 6000));
        await close();
    }
});
