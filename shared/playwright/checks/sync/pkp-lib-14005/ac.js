// PR review of pkp/dev-team#366 (pkp/pkp-lib#14005, "Revisions submitted queue not including all
// items"; app PRs pkp/ojs#6221, pkp/omp#2647, pkp/ops#1572 bump lib/pkp only). The issue's two
// acceptance criteria and the "new version of an existing revision file" path, driven on screen as
// the author, then read on both dashboards (the queue's sidebar view, its rows, and the
// `_submissions` call the view makes) and in the mail catcher.
//
//   PROBE_FEATURE=sync PROBE_AGENT=pr14005 PROBE_RUN=head ONLY=ojs,omp \
//     node bin/probe.js all shared/playwright/checks/sync/pkp-lib-14005/ac.js
//
// Run once with lib/pkp at the PR head (PROBE_RUN=head) and once at its base `fdc4d352a9`
// (PROBE_RUN=base), on the slot's sync fleet. OPS has no review stage: nothing here reaches it.
// PARTS (comma list, default all):
//   resub   "Resubmit for Review", the author's "Upload revisions": round reads "Revisions submitted.
//           A new review round needs to be created."; A/C 1 (editor's "Author revisions submitted"),
//           and the author's "Revisions submitted" view
//   req     "Request Revisions" (no new round), the author's upload: "Revisions have been submitted and
//           a decision is needed."; A/C 2 (author's "Revisions submitted") and the editor's view
//   newver  the author's first upload, a second "Request Revisions" recorded on screen, then the author
//           revises the file already listed (the wizard's revision drop-down): round, both views, and
//           the editor's "Revised Version Uploaded" email
//   back    the issue's third case (a submission walked back): accepted, sent back to Review, revisions
//           requested on screen, the author's upload: round and both views
// Each part seeds its own scratch journal or press; nothing on `publicknowledge` is touched.
// Outputs: .reports/sync/pr14005/<part>-checks-<run>-<app>.json (one row per claim) + snapshots.
const path = require('path');
const L = require('../../U26/K13b/lib');
const {forEachApp, tag, check, fact, sect, snap, flat, log, idle, statusText, lines, rowsOf, sleep} = L;

const PARTS = process.env.PARTS ? process.env.PARTS.split(',') : ['resub', 'req', 'newver', 'back'];
const REVISED = 'Revised Version Uploaded';
const RESUB_LINE = 'Revisions submitted. A new review round needs to be created.';
const REQ_LINE = 'Revisions have been submitted and a decision is needed.';

forEachApp(async (app) => {
    if (app.name === 'ops') { log('ops: no review stage, nothing to drive'); return; }
    const isOMP = app.name === 'omp';
    const P = require(path.join(L.REPO, 'apps/ojs/playwright/pages/ReviewStagePages.js'));
    const SEND = isOMP ? ['skipInternalReview'] : ['sendExternalReview'];
    const R = (o = {}) => (isOMP ? {stage: 'external', ...o} : o);
    const GENRE = isOMP ? 'Book Manuscript' : 'Article Text';
    const EDITOR_VIEW = 'Author revisions submitted';
    const AUTHOR_VIEW = 'Revisions submitted';
    await app.api.bootstrapProbe(app.contextPath);

    async function journal(prefix) {
        const J = tag(`pr14005${prefix}`);
        const u = {ed: `${J}ed`, au: `${J}au`, rv: `${J}rv`};
        await app.api.createContext({tag: J, context: {contactName: `Contact ${J}`, contactEmail: `${J}c@mail.test`}, users: [
            {username: u.ed, givenName: 'Edda', familyName: 'Editorly', roles: ['editor']},
            {username: u.au, givenName: 'Avery', familyName: 'Authorly', roles: ['author']},
            {username: u.rv, givenName: 'Rhea', familyName: 'Revone', roles: ['externalReviewer']},
        ]});
        fact(`journal-${prefix}`, J);
        return {J, u};
    }
    async function seed(j, suffix, decision) {
        const t = `${j.J}${suffix}`;
        const r = await app.api.createSubmission({tag: t, context: j.J, submitter: j.u.au, title: `Submission ${t}`,
            decisions: [...SEND, decision], participants: [{username: j.u.ed, role: 'editor'}],
            reviewRounds: [R({reviewers: [{username: j.u.rv, status: 'completed'}]})]});
        fact(`seed-${suffix}`, {id: r.submissionId, rounds: r.reviewRounds});
        return {id: r.submissionId, title: `Submission ${t}`, tag: t};
    }

    /** A dashboard view in the side navigation: its label with count, its rows, the `_submissions` query it made. */
    async function readView(a, dashboard, view, label) {
        const calls = [];
        const h = (r) => { const u = r.url(); if (/\/api\/v1\/_submissions\b/.test(u) && !/viewsCount/.test(u)) calls.push(u.replace(/^https?:\/\/[^/]+/, '')); };
        a.page.on('response', h);
        await a.page.goto(`/index.php/${a.ctx}/dashboard/${dashboard}`);
        await idle(a.page);
        await a.page.locator('#app-nav').waitFor({timeout: 30000}).catch(() => {});
        const nav = await a.page.locator('#app-nav a').evaluateAll((ls) => ls.map((l) => l.innerText.replace(/\s+/g, ' ').trim()));
        const link = a.page.locator('#app-nav a').filter({has: a.page.getByText(view, {exact: true})}).first();
        let clicked = false;
        if (await link.isVisible().catch(() => false)) { await link.click(); clicked = true; }
        await idle(a.page);
        await a.page.waitForFunction(() => ![...document.querySelectorAll('main table tbody tr')].some((tr) => /^\s*Loading/.test(tr.innerText)), null, {timeout: 15000}).catch(() => {});
        await sleep(800);
        const rows = await a.page.locator('main table tbody tr').evaluateAll((trs) => trs.map((tr) => tr.innerText.replace(/\s+/g, ' ').trim().slice(0, 300)));
        await snap(a.page, label);
        a.page.off('response', h);
        const navEntry = nav.find((x) => x.startsWith(view)) || null;
        return {clicked, navEntry, rows, calls: calls.slice(-2)};
    }
    const listed = (v, title) => v.rows.some((r) => r.includes(title));

    async function authorUploadNew(au, s, file, label) {
        await L.openAuthor(au, s.id, `${label}-before`);
        await au.page.getByRole('button', {name: 'Upload revisions', exact: true}).first().click();
        await P.uploadViaWizard(au.page, {genre: GENRE, file});
        return L.reread(au, `${label}-after`);
    }
    async function authorUploadVersion(au, s, revise, file, label) {
        await L.openAuthor(au, s.id, `${label}-before`);
        await au.page.getByRole('button', {name: 'Upload revisions', exact: true}).first().click();
        const dlg = P.uploadWizardDialog(au.page);
        await dlg.locator('input[type="file"]').waitFor({state: 'attached', timeout: 30000});
        const sel = dlg.locator('select[id^="revisedFileId"]');
        const options = await sel.locator('option').allInnerTexts().catch(() => []);
        fact(`${label}-revise-options`, options);
        await sel.selectOption({label: options.find((o) => o.includes(revise)) || revise});
        await dlg.locator('input[type="file"]').setInputFiles(file);
        await dlg.getByRole('button', {name: 'Continue', exact: true}).and(au.page.locator(':enabled')).waitFor({timeout: 30000});
        await idle(au.page);
        await dlg.getByRole('button', {name: 'Continue', exact: true}).click();
        await dlg.getByRole('tab', {name: '2. Review Details'}).and(au.page.locator('[aria-selected=true]')).waitFor({timeout: 30000});
        await dlg.getByRole('button', {name: 'Continue', exact: true}).click();
        await dlg.getByRole('tab', {name: '3. Confirm'}).and(au.page.locator('[aria-selected=true]')).waitFor({timeout: 30000});
        await dlg.getByRole('button', {name: 'Complete', exact: true}).click();
        await dlg.first().waitFor({state: 'hidden', timeout: 30000}).catch(() => {});
        return L.reread(au, `${label}-after`);
    }
    async function requestRevisionsOnScreen(ed, s, label) {
        await L.openEditorial(ed, s.id, `${label}-before`);
        const c = await L.openChoice(ed, `${label}-choice`);
        await c.modal.getByRole('radio', {name: /will not be subject/}).check();
        await c.modal.getByRole('button', {name: 'Next', exact: true}).click();
        return L.finishDecision(P, ed, label);
    }
    async function bothViews(ed, au, s, label) {
        const e = await readView(ed, 'editorial', EDITOR_VIEW, `${label}-ed-view`);
        const a = await readView(au, 'mySubmissions', AUTHOR_VIEW, `${label}-au-view`);
        const rq = await readView(au, 'mySubmissions', 'Revisions requested', `${label}-au-requested`);
        fact(`${label}-views`, {editor: e, author: a, authorRequested: rq});
        return {e, a, rq};
    }

    const parts = {};

    parts.resub = async () => {
        const j = await journal('rs');
        const s = await seed(j, 'x', 'resubmit');
        const ed = await L.actor(app, j.u.ed, j.J);
        const au = await L.actor(app, j.u.au, j.J);
        await sect('resub', async () => {
            await authorUploadNew(au, s, L.txtNamed(`${s.tag}-rev.txt`), 'resub-au');
            const wf = await L.openEditorial(ed, s.id, 'resub-ed-round');
            const v = await bothViews(ed, au, s, 'resub');
            fact('resub', {round: statusText(wf)});
            check('resub.round', `the round reads "${RESUB_LINE}"`, lines(wf), (lines(wf) || []).includes(RESUB_LINE));
            check('resub.ac1', `A/C 1: listed under the editor's "${EDITOR_VIEW}"`, v.e, listed(v.e, s.title));
            check('resub.author', `listed under the author's "${AUTHOR_VIEW}"`, v.a, listed(v.a, s.title));
            check('resub.notRequested', 'no longer under the author\'s "Revisions requested"', v.rq, !listed(v.rq, s.title));
        });
    };

    parts.req = async () => {
        const j = await journal('rq');
        const s = await seed(j, 'x', 'requestRevisions');
        const ed = await L.actor(app, j.u.ed, j.J);
        const au = await L.actor(app, j.u.au, j.J);
        await sect('req', async () => {
            await authorUploadNew(au, s, L.txtNamed(`${s.tag}-rev.txt`), 'req-au');
            const wf = await L.openEditorial(ed, s.id, 'req-ed-round');
            const v = await bothViews(ed, au, s, 'req');
            fact('req', {round: statusText(wf)});
            check('req.round', `the round reads "${REQ_LINE}"`, lines(wf), (lines(wf) || []).includes(REQ_LINE));
            check('req.ac2', `A/C 2: listed under the author's "${AUTHOR_VIEW}"`, v.a, listed(v.a, s.title));
            check('req.editor', `listed under the editor's "${EDITOR_VIEW}"`, v.e, listed(v.e, s.title));
            check('req.notRequested', 'no longer under the author\'s "Revisions requested"', v.rq, !listed(v.rq, s.title));
        });
    };

    parts.newver = async () => {
        const j = await journal('nv');
        const s = await seed(j, 'x', 'requestRevisions');
        const au = await L.actor(app, j.u.au, j.J);
        await sect('newver', async () => {
            const first = L.txtNamed(`${s.tag}-first.txt`);
            await authorUploadNew(au, s, first, 'nv-au-first');
            // The editor signs in only now, after the first upload's notice, so the daily
            // "Revised Version Uploaded" throttle (U26 Side effects) lets the next one through.
            await sleep(1500);
            const ed = await L.actor(app, j.u.ed, j.J);
            const steps = await requestRevisionsOnScreen(ed, s, 'nv-ed-second-request');
            const mid = await L.openEditorial(ed, s.id, 'nv-ed-after-second-request');
            const since = new Date(Date.now() - 2000);
            await authorUploadVersion(au, s, first.name, L.txtNamed(`${s.tag}-second.txt`), 'nv-au-version');
            const wf = await L.openEditorial(ed, s.id, 'nv-ed-round');
            const v = await bothViews(ed, au, s, 'nv');
            const m = await app.mail.find({to: `${j.u.ed}@mail.test`, subject: REVISED, since, timeoutMs: 20000}).catch(() => null);
            const files = L.sql(app, `select submission_file_id, file_id, uploader_user_id, updated_at from submission_files where submission_id = ${s.id} and file_stage in (15, 19) order by 1`);
            const rs = L.sql(app, `select round, stage_id, status from review_rounds where submission_id = ${s.id} order by round`);
            fact('newver', {steps, afterSecondRequest: statusText(mid), round: statusText(wf), revisionsUploaded: rowsOf(wf, 'Revisions Uploaded'), mail: m && {subject: m.Subject, to: m.To}, files, rounds: rs});
            check('nv.requestedAgain', 'after the second "Request Revisions" the round reads "Revisions have been requested."', lines(mid), (lines(mid) || []).includes('Revisions have been requested.'));
            check('nv.round', `the author's new version of the listed file turns the round to "${REQ_LINE}"`, lines(wf), (lines(wf) || []).includes(REQ_LINE));
            check('nv.author', `listed under the author's "${AUTHOR_VIEW}"`, v.a, listed(v.a, s.title));
            check('nv.editor', `listed under the editor's "${EDITOR_VIEW}"`, v.e, listed(v.e, s.title));
            check('nv.mail', `the assigned editor gets "${REVISED}"`, m && m.Subject, !!m);
        });
    };

    parts.back = async () => {
        const j = await journal('bk');
        const s = await seed(j, 'x', 'accept');
        const ed = await L.actor(app, j.u.ed, j.J);
        const au = await L.actor(app, j.u.au, j.J);
        await sect('back', async () => {
            await L.openEditorial(ed, s.id, 'bk-ed-copyediting');
            await L.decide(P, ed, /^(Cancel Copyediting|Move to Review|Send back to Review)$/, 'bk-ed-back');
            const returned = await L.openEditorial(ed, s.id, 'bk-ed-returned');
            await requestRevisionsOnScreen(ed, s, 'bk-ed-request');
            const requested = await L.openEditorial(ed, s.id, 'bk-ed-requested');
            await authorUploadNew(au, s, L.txtNamed(`${s.tag}-rev.txt`), 'bk-au');
            const wf = await L.openEditorial(ed, s.id, 'bk-ed-round');
            const v = await bothViews(ed, au, s, 'bk');
            fact('back', {returned: statusText(returned), requested: statusText(requested), round: statusText(wf),
                rounds: L.sql(app, `select round, stage_id, status from review_rounds where submission_id = ${s.id} order by round`)});
            check('bk.round', `returned to review, revisions requested, the author's upload: the round reads "${REQ_LINE}"`, lines(wf), (lines(wf) || []).includes(REQ_LINE));
            check('bk.author', `listed under the author's "${AUTHOR_VIEW}"`, v.a, listed(v.a, s.title));
            check('bk.editor', `listed under the editor's "${EDITOR_VIEW}"`, v.e, listed(v.e, s.title));
        });
    };

    for (const p of PARTS) {
        if (!parts[p]) continue;
        L.startPart(p);
        try { await parts[p](); } catch (e) { fact('FAILED', flat(String(e.stack || e), 800)); }
        await L.closeActors();
        L.endPart();
    }
});
