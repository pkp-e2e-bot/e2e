// QA walk of pkp/pkp-lib#13523 / #13524 / #13525 checklists (author response) on OJS, PR heads
// ui-library#1023 096437acc1, pkp-lib#13588 048e371e85, ojs#5969 f8953e5aeb.
//   PROBE_FEATURE=sync PROBE_AGENT=qa1207 [PROBE_RUN=rN] PHASES=seed,states,... node bin/probe.js ojs shared/playwright/checks/sync/pkp-lib-13523/qa.js
// State per run in outFile('qa-state.json').
const fs = require('fs');
const P = require('../../../probe');
const {forEachApp, launch, signIn, screen, shot, record, idle, tag, outFile, sql, note} = P;
const apiAs = async (page, m, path, body) => { const r = await P.apiAs(page, m, path, body); let b = null; try { b = await r.json(); } catch (e) { b = flat(await r.text().catch(() => ''), 300); } return {status: r.status(), body: b}; };
const K = require('./lib.js');
const {waitForEditorReady, editorIdOf} = require('../../../support/richtext.js');

const ALL = ['seed', 'states', 'ready', 'request', 'author', 'editor', 'assistant', 'complete', 'revert', 'delete', 'public', 'declined', 'frontend'];
const PHASES = process.env.PHASES ? process.env.PHASES.split(',') : ALL;
const on = (p) => PHASES.includes(p);
const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = K.flat;
const log = (...a) => console.log(...a);

const NAMES = {
    mgr: ['Mira', 'Manager'], sed: ['Sam', 'Sectioned'], asst: ['Asa', 'Assistant'], au: ['Ada', 'Authoress'],
    au2: ['Noel', 'Noauthor'], rv1: ['Rowan', 'ReviewerOne'], rv2: ['Riva', 'ReviewerTwo'],
};
const full = (k) => NAMES[k].join(' ');

forEachApp(async (app) => {
    if (app.name !== 'ojs') return;
    const sf = outFile('qa-state.json');
    const st = fs.existsSync(sf) ? JSON.parse(fs.readFileSync(sf, 'utf8')) : {};
    const save = () => fs.writeFileSync(sf, JSON.stringify(st, null, 2));
    const facts = {};
    const done = (k, v) => { facts[k] = v; record(`qa-${k}`, v); log(`[${k}]`, JSON.stringify(v).slice(0, 1500)); };

    // ---------------------------------------------------------------- helpers
    const wfUrl = (ctx, id, author) => app.url(`/index.php/${ctx}/en/dashboard/${author ? 'mySubmissions' : 'editorial'}?workflowSubmissionId=${id}`);
    const wf = (page) => page.getByRole('dialog').first();
    const table = (page) => page.getByRole('table', {name: 'Author Response'});
    async function openWf(page, ctx, id, {author = false} = {}) {
        await page.goto('about:blank');
        await page.goto(wfUrl(ctx, id, author));
        if (author) {
            await wf(page).getByRole('heading', {name: 'Author Response', exact: true}).waitFor({timeout: T}).catch(() => {});
        } else {
            await table(page).waitFor({timeout: T}).catch(() => {});
            for (let i = 0; i < 40; i++) {
                const t = flat(await table(page).locator('tbody').innerText().catch(() => ''));
                if (t && !/No Items/i.test(t)) break;
                await sleep(500);
            }
        }
        await idle(page);
        await sleep(800);
    }
    async function roundStatus(page) {
        const box = wf(page).locator('div.border.border-light.p-4').filter({has: page.locator('h3', {hasText: /Round \d+ Status|^Status$/})}).first();
        if (!(await box.count())) return {present: false};
        return {
            present: true,
            text: (await box.innerText()).trim(),
            heading: flat(await box.locator('h3').innerText().catch(() => null)),
            bullets: await box.locator('ul > li').allInnerTexts(),
            paragraph: (await box.locator(':scope > p').count()) ? flat(await box.locator(':scope > p').innerText()) : null,
            hasUl: (await box.locator('ul').count()) > 0,
        };
    }
    async function tableFacts(page) {
        const t = table(page);
        if (!(await t.count())) return {table: 'absent'};
        const rows = [];
        for (const r of await t.locator('tbody tr').all()) rows.push((await r.innerText().catch(() => '')).trim());
        const btn = page.getByRole('button', {name: 'Request Response', exact: true});
        return {
            rows,
            statusCells: await t.locator('tbody tr td:nth-child(2)').allInnerTexts(),
            headers: await t.locator('thead th').allInnerTexts(),
            requestButton: (await btn.count()) ? ((await btn.isDisabled()) ? 'disabled' : 'enabled') : 'absent',
            moreActions: await t.getByRole('button', {name: 'More Actions'}).count(),
        };
    }
    async function card(page) {
        const h = wf(page).getByRole('heading', {name: 'Author Response', exact: true});
        if (!(await h.count())) return {card: 'absent'};
        return {
            text: (await h.locator('xpath=ancestor::div[2]').innerText().catch(() => '')).trim(),
            submit: await wf(page).getByRole('button', {name: 'Submit Response', exact: true}).count(),
            view: await wf(page).getByRole('button', {name: 'View Submitted Response', exact: true}).count(),
        };
    }
    async function menuItems(page, authorName) {
        const row = table(page).locator('tbody tr').filter({has: page.locator('td:first-child').filter({hasText: authorName})});
        await row.getByRole('button', {name: 'More Actions'}).click();
        const menu = page.locator('[data-reka-menu-content][role="menu"]');
        await menu.waitFor({timeout: T});
        const items = [];
        for (const it of await menu.getByRole('menuitem').all()) {
            items.push({text: flat(await it.innerText()), disabled: (await it.getAttribute('aria-disabled')) === 'true' || (await it.getAttribute('data-disabled')) !== null});
        }
        return {items, menu};
    }
    async function pickMenu(page, authorName, item) {
        const {menu} = await menuItems(page, authorName);
        await menu.getByRole('menuitem', {name: item, exact: true}).click();
    }
    async function closeMenu(page) {
        const menu = page.locator('[data-reka-menu-content][role="menu"]');
        if (await menu.count()) await menu.press('Escape');
        await sleep(400);
    }
    const viewModal = (page) => page.getByRole('dialog', {name: 'Author Response to Reviews'});
    const editModal = (page) => page.getByRole('dialog', {name: 'Modify Author Response'});
    async function modalFacts(modal) {
        const btns = [];
        for (const b of await modal.getByRole('button').all()) {
            const t = flat(await b.innerText().catch(() => ''));
            if (t) btns.push({text: t, disabled: await b.isDisabled().catch(() => null)});
        }
        return {
            text: (await modal.innerText().catch(() => '')).trim(),
            title: flat(await modal.locator('h1, h2').first().innerText().catch(() => null)),
            buttons: btns,
            locales: await modal.locator('.pkpFormLocales__locale').allInnerTexts(),
            iframes: await modal.locator('iframe').count(),
        };
    }
    async function openView(page, authorName) {
        await pickMenu(page, authorName, 'View');
        await viewModal(page).waitFor({timeout: T});
        await idle(page);
        await sleep(800);
        return viewModal(page);
    }
    async function closeView(page) {
        const m = viewModal(page);
        await m.getByRole('button', {name: 'Cancel', exact: true}).click();
        await m.waitFor({state: 'hidden', timeout: T}).catch(() => {});
        await idle(page);
        await sleep(1500);
    }
    async function dialogByTitle(page, title) {
        const d = page.getByRole('dialog', {name: title});
        await d.waitFor({timeout: T});
        await sleep(300);
        return {d, text: (await d.innerText()).trim(), buttons: (await d.getByRole('button').allInnerTexts()).map((x) => flat(x))};
    }
    async function waitStatus(page, re, ms = 30_000) {
        for (let i = 0; i < ms / 500; i++) {
            const t = (await table(page).locator('tbody tr td:nth-child(2)').first().innerText().catch(() => '')) || '';
            if (re.test(t)) return t.trim();
            await sleep(500);
        }
        return null;
    }
    async function fillRich(page, frame, text) {
        await frame.waitFor({state: 'attached', timeout: T});
        await waitForEditorReady(page, await editorIdOf(frame));
        const body = frame.contentFrame().locator('body');
        await body.click();
        await page.keyboard.press('ControlOrMeta+A');
        await page.keyboard.press('Delete');
        await body.pressSequentially(text);
    }
    async function dashRow(page, ctx, view, title) {
        await page.goto('about:blank');
        await page.goto(app.url(`/index.php/${ctx}/en/dashboard/editorial${view ? `?currentViewId=${view}` : ''}`));
        await idle(page);
        const row = page.locator('tbody tr').filter({hasText: title});
        await row.first().waitFor({timeout: 20_000}).catch(() => {});
        await idle(page);
        const headers = await page.locator('thead th').allInnerTexts();
        const cells = (await row.count()) ? await row.first().locator('td').allInnerTexts() : null;
        return {url: page.url().replace(/^https?:\/\/[^/]+/, ''), headers: headers.map((h) => flat(h)), rowFound: await row.count(), cells: cells && cells.map((c) => c.trim())};
    }
    const as = async (who, fn) => {
        const {page, close} = await launch(app);
        try {
            await signIn(page, st.users[who] || who, {contextPath: st.ctxOf?.[who]});
            return await fn(page);
        } finally {
            await close();
        }
    };
    const step = async (k, fn) => {
        try {
            done(k, await fn());
        } catch (e) {
            done(k, {error: flat(e.message, 500)});
        }
    };

    // ---------------------------------------------------------------- seed
    if (on('seed') && !st.A) {
        const mkUsers = (t, keys) => keys.map(([k, role]) => ({username: `${t}${k}`, roles: [role], givenName: NAMES[k][0], familyName: NAMES[k][1]}));
        // CONFIRMED=1 (the authorcancel lead, 2026-12-11): since pkp/pkp-lib#13831 "Request Response" needs a
        // confirmed review, so the seeded completed reviews are confirmed too.
        const rvDone = (u, n) => ({username: u, status: 'completed', recommendation: 'pendingRevisions', comments: `Reviewer ${n} comments: please add a control group.`, ...(process.env.CONFIRMED ? {confirmed: true} : {})});
        // A: bilingual forms, unassigned Journal Manager, assigned section editor, assigned funding coordinator
        const A = tag('qa1207a');
        st.users = {};
        const ua = mkUsers(A, [['mgr', 'manager'], ['sed', 'sectionEditor'], ['asst', 'funding'], ['au', 'author'], ['au2', 'author'], ['rv1', 'externalReviewer'], ['rv2', 'externalReviewer']]);
        const ca = await app.api.createContext({
            tag: A,
            context: {name: `QA1207 A ${A}`, primaryLocale: 'en', supportedLocales: ['en', 'fr_CA'], supportedFormLocales: ['en', 'fr_CA'], supportedSubmissionLocales: ['en', 'fr_CA']},
            users: ua,
        });
        const sub = async (ctx, key, spec) => {
            const r = await app.api.createSubmission({tag: `${ctx}${key.toLowerCase()}`, context: ctx, title: `QA1207 ${key} ${ctx}`, decisions: ['sendExternalReview'], ...spec});
            return {id: r.submissionId, round: r.reviewRounds?.[0]?.id, title: `QA1207 ${key} ${ctx}`, pub: r.publicationId};
        };
        st.A = {path: A, contextId: ca.contextId};
        st.A.S1 = await sub(A, 'S1', {submitter: `${A}au`, participants: [{username: `${A}sed`, role: 'sectionEditor'}, {username: `${A}asst`, role: 'funding'}],
            reviewRounds: [{reviewers: [rvDone(`${A}rv1`, 1), rvDone(`${A}rv2`, 2)]}]});
        st.A.S0 = await sub(A, 'S0', {submitter: `${A}au`, participants: [{username: `${A}sed`, role: 'sectionEditor'}],
            reviewRounds: [{reviewers: [rvDone(`${A}rv1`, 1), {username: `${A}rv2`, status: 'accepted'}]}]});
        st.A.SN = await sub(A, 'SN', {submitter: `${A}au2`, participants: [{username: `${A}sed`, role: 'sectionEditor'}],
            reviewRounds: [{reviewers: [rvDone(`${A}rv1`, 1)]}]});
        st.A.SD = await sub(A, 'SD', {submitter: `${A}au`, participants: [{username: `${A}sed`, role: 'sectionEditor'}, {username: `${A}asst`, role: 'funding'}],
            reviewRounds: [{reviewers: [rvDone(`${A}rv1`, 1)]}]});
        // SN: its only author's account disabled (the participants list leaves disabled users out)
        sql(app, `update users set disabled = 1, disabled_reason = 'qa1207 no active author' where username = '${A}au2'`);
        // B: public reviews (default review public visibility on), open review mode
        const B = tag('qa1207b');
        const cb = await app.api.createContext({
            tag: B, context: {name: `QA1207 B ${B}`},
            users: mkUsers(B, [['mgr', 'manager'], ['sed', 'sectionEditor'], ['au', 'author'], ['rv1', 'externalReviewer']]),
            review: {defaultReviewMode: 'open', defaultReviewPublicVisibility: true},
        });
        st.B = {path: B, contextId: cb.contextId};
        st.B.S1 = await sub(B, 'P1', {submitter: `${B}au`, participants: [{username: `${B}sed`, role: 'sectionEditor'}],
            reviewRounds: [{reviewers: [rvDone(`${B}rv1`, 1)]}]});
        try {
            st.B.SP = await sub(B, 'PUB', {submitter: `${B}au`, decisions: ['sendExternalReview', 'accept', 'sendToProduction'], published: true,
                reviewRounds: [{reviewers: [rvDone(`${B}rv1`, 1)]}]});
        } catch (e) {
            st.B.SPerror = flat(e.message, 400);
        }
        // C: Minimum Confirmed Reviews Required = 1
        const C = tag('qa1207c');
        const cc = await app.api.createContext({
            tag: C, context: {name: `QA1207 C ${C}`},
            users: mkUsers(C, [['mgr', 'manager'], ['au', 'author'], ['rv1', 'externalReviewer'], ['rv2', 'externalReviewer']]),
            review: {numReviewsPerSubmission: 1},
        });
        st.C = {path: C, contextId: cc.contextId};
        st.C.C1 = await sub(C, 'C1', {submitter: `${C}au`, reviewRounds: [{reviewers: [rvDone(`${C}rv1`, 1), {username: `${C}rv2`, status: 'accepted'}]}]});
        st.C.C2 = await sub(C, 'C2', {submitter: `${C}au`, reviewRounds: [{reviewers: [{username: `${C}rv1`, status: 'accepted'}, {username: `${C}rv2`, status: 'accepted'}]}]});
        st.users = {};
        st.ctxOf = {};
        for (const [p, keys] of [['A', ['mgr', 'sed', 'asst', 'au']], ['B', ['mgr', 'sed', 'au']], ['C', ['mgr', 'au']]]) {
            for (const k of keys) { st.users[`${p}.${k}`] = `${st[p].path}${k}`; st.ctxOf[`${p}.${k}`] = st[p].path; }
        }
        save();
        done('seed', st);
    }
    const A = st.A, B = st.B, C = st.C;

    // ---------------------------------------------------------------- states
    if (on('states')) {
        await as('A.sed', async (page) => {
            await step('states-A-S0-awaiting', async () => {
                await openWf(page, A.path, A.S0.id);
                const r = {table: await tableFacts(page), status: await roundStatus(page)};
                await shot(page, 'states-A-S0-awaiting');
                return r;
            });
            await step('states-A-SN-noauthors', async () => {
                await openWf(page, A.path, A.SN.id);
                await sleep(2000);
                const r = {table: await tableFacts(page), tableText: (await table(page).innerText().catch(() => '')).trim(), status: await roundStatus(page)};
                await shot(page, 'states-A-SN-noauthors');
                return r;
            });
        });
        await as('C.mgr', async (page) => {
            for (const k of ['C1', 'C2']) {
                await step(`states-C-${k}`, async () => {
                    await openWf(page, C.path, C[k].id);
                    const r = {table: await tableFacts(page), status: await roundStatus(page)};
                    await shot(page, `states-C-${k}`);
                    return r;
                });
            }
        });
    }
    // C1: the one completed review confirmed by the manager (the review's "Mark as Complete", its API PUT confirmReview)
    if (on('minconfirm')) {
        await as('C.mgr', async (page) => {
            await step('minconfirm-C1', async () => {
                await openWf(page, C.path, C.C1.id);
                const sub = await apiAs(page, 'GET', `submissions/${C.C1.id}`);
                const out = {assignments: (sub.body?.reviewAssignments || []).map((a) => ({id: a.id, statusId: a.statusId, status: a.status}))};
                const done1 = (sub.body?.reviewAssignments || []).find((a) => a.statusId === 9 || /complete|submitted/i.test(a.status || '')) || (sub.body?.reviewAssignments || [])[0];
                out.put = await apiAs(page, 'PUT', `submissions/${C.C1.id}/reviewAssignments/${done1.id}/consider`, {considered: 3});
                await openWf(page, C.path, C.C1.id);
                out.table = await tableFacts(page);
                out.status = await roundStatus(page);
                await shot(page, 'minconfirm-C1');
                return out;
            });
        });
    }

    // ---------------------------------------------------------------- ready
    if (on('ready')) {
        await as('A.sed', async (page) => step('ready-sed', async () => {
            await openWf(page, A.path, A.S1.id);
            const r = {table: await tableFacts(page), status: await roundStatus(page), screen: await screen(page)};
            await shot(page, 'ready-sed');
            return r;
        }));
        await as('A.mgr', async (page) => step('ready-mgr', async () => {
            await openWf(page, A.path, A.S1.id);
            const r = {table: await tableFacts(page), status: await roundStatus(page)};
            await shot(page, 'ready-mgr');
            return r;
        }));
        await as('A.asst', async (page) => step('ready-asst', async () => {
            await openWf(page, A.path, A.S1.id);
            const r = {table: await tableFacts(page), status: await roundStatus(page)};
            await shot(page, 'ready-asst');
            return r;
        }));
        await as('A.au', async (page) => step('ready-author', async () => {
            await openWf(page, A.path, A.S1.id, {author: true});
            const r = {card: await card(page), status: await roundStatus(page)};
            await shot(page, 'ready-author');
            return r;
        }));
    }

    // ---------------------------------------------------------------- request
    if (on('request')) {
        await as('A.sed', async (page) => {
            await openWf(page, A.path, A.S1.id);
            await step('request-send', () => K.sendRequest(page, {...app, contextPath: A.path}, A.S1.id, 'qa-request-send-page'));
            await step('request-after', async () => {
                await openWf(page, A.path, A.S1.id);
                const r = {table: await tableFacts(page), status: await roundStatus(page)};
                await shot(page, 'request-after-sed');
                return r;
            });
        });
    }

    // ---------------------------------------------------------- authorcancel
    // Not in ALL (run it by name, after seed and request): the upstream lead of
    // 2026-12-10, U30 Rule 8. The author types into "Submit Your Response to
    // Reviewer Feedback" and presses "Cancel": does a "Warning" ask first (as
    // "Modify Author Response" does, Rule 10c), and what does each answer do?
    if (on('authorcancel')) {
        await as('A.au', async (page) => {
            const dlg = () => page.getByRole('dialog', {name: 'Submit Your Response to Reviewer Feedback'});
            const warning = () => page.getByRole('dialog', {name: 'Warning'});
            const open = async () => {
                await openWf(page, A.path, A.S1.id, {author: true});
                await wf(page).getByRole('button', {name: 'Submit Response', exact: true}).click();
                await dlg().waitFor({timeout: T});
                await idle(page);
            };
            const pressCancel = async () => {
                await dlg().getByRole('button', {name: 'Cancel', exact: true}).click();
                await sleep(1500);
                return {
                    warning: await warning().isVisible().catch(() => false),
                    warningText: (await warning().count()) ? flat(await warning().innerText().catch(() => '')) : null,
                    windowOpen: await dlg().isVisible().catch(() => false),
                };
            };
            await step('authorcancel-untouched', async () => {
                await open();
                const r = await pressCancel();
                if (r.warning) await warning().getByRole('button', {name: 'Yes'}).click().catch(() => {});
                await sleep(800);
                return r;
            });
            await step('authorcancel-typed-no', async () => {
                await open();
                await fillRich(page, dlg().locator('iframe').first(), 'Draft text the author abandons.');
                await sleep(500);
                const r = await pressCancel();
                await shot(page, 'authorcancel-typed');
                if (r.warning) {
                    const no = warning().getByRole('button', {name: 'No'});
                    r.warningButtons = await warning().getByRole('button').allInnerTexts();
                    if (await no.count()) await no.click();
                    await sleep(800);
                    r.afterNo = {windowOpen: await dlg().isVisible().catch(() => false), warning: await warning().isVisible().catch(() => false)};
                }
                return r;
            });
            await step('authorcancel-typed-yes', async () => {
                if (!(await dlg().isVisible().catch(() => false))) await open();
                const r = await pressCancel();
                if (r.warning) {
                    await warning().getByRole('button', {name: 'Yes'}).click();
                    await sleep(1000);
                    r.afterYes = {windowOpen: await dlg().isVisible().catch(() => false)};
                }
                await open();
                r.reopenedText = flat(await dlg().locator('iframe').first().contentFrame().locator('body').innerText().catch(() => null));
                r.card = await card(page);
                return r;
            });
        });
    }

    // ---------------------------------------------------------------- author
    if (on('author')) {
        await as('A.au', async (page) => {
            await step('author-requested', async () => {
                await openWf(page, A.path, A.S1.id, {author: true});
                const r = {card: await card(page), status: await roundStatus(page)};
                await shot(page, 'author-requested');
                return r;
            });
            await step('author-submit', async () => {
                await wf(page).getByRole('button', {name: 'Submit Response', exact: true}).click();
                const m = page.getByRole('dialog', {name: 'Submit Your Response to Reviewer Feedback'});
                await m.waitFor({timeout: T});
                await idle(page);
                await fillRich(page, m.locator('iframe').first(), 'English response: we added the control group.');
                const fr = m.locator('button.pkpFormLocales__locale').first();
                const out = {formLocales: await m.locator('.pkpFormLocales__locale').allInnerTexts()};
                if (await fr.count()) {
                    await fr.click();
                    await sleep(800);
                    out.iframesAfterToggle = await m.locator('iframe').count();
                    if (out.iframesAfterToggle > 1) await fillRich(page, m.locator('iframe').nth(1), 'Reponse francaise : groupe temoin ajoute.');
                }
                await m.getByRole('checkbox', {name: full('au')}).check();
                await shot(page, 'author-submit-form');
                const posted = page.waitForResponse((r) => /\/authorResponse\/?$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST', {timeout: T}).catch(() => null);
                await m.getByRole('button', {name: 'Submit Response', exact: true}).click();
                const resp = await posted;
                out.post = resp ? resp.status() : null;
                await m.waitFor({state: 'hidden', timeout: T}).catch(() => {});
                await idle(page);
                await sleep(1500);
                out.cardNoReload = await card(page);
                out.statusNoReload = await roundStatus(page);
                return out;
            });
            await step('author-after', async () => {
                await openWf(page, A.path, A.S1.id, {author: true});
                const r = {card: await card(page), status: await roundStatus(page)};
                await shot(page, 'author-after');
                await wf(page).getByRole('button', {name: 'View Submitted Response', exact: true}).click();
                const m = page.getByRole('dialog', {name: 'Submit Your Response to Reviewer Feedback'});
                await m.waitFor({timeout: T});
                await idle(page);
                await sleep(1000);
                r.view = await modalFacts(m);
                r.viewEditable = {contenteditable: await m.locator('[contenteditable="true"]').count(), textboxes: await m.getByRole('textbox').count(), checkboxes: await m.getByRole('checkbox').count()};
                r.screen = await screen(page);
                await shot(page, 'author-view-submitted');
                return r;
            });
        });
    }

    // ---------------------------------------------------------------- editor
    if (on('editor')) {
        await as('A.sed', async (page) => {
            await step('editor-table', async () => {
                await openWf(page, A.path, A.S1.id);
                const r = {table: await tableFacts(page), status: await roundStatus(page)};
                const mi = await menuItems(page, full('au'));
                r.menu = mi.items;
                await shot(page, 'editor-table-menu');
                await closeMenu(page);
                return r;
            });
            await step('editor-view', async () => {
                const m = await openView(page, full('au'));
                const r = {view: await modalFacts(m), screen: await screen(page)};
                await shot(page, 'editor-view');
                const fr = m.locator('button.pkpFormLocales__locale').first();
                if (await fr.count()) {
                    await fr.click();
                    await sleep(1000);
                    r.afterToggle = await modalFacts(m);
                    r.fieldBoxes = await m.evaluate((root) => [...root.querySelectorAll('.pkpFormField--richTextarea, [class*="multilingual"], .pkpFormField__localeLabel, [lang]')].slice(0, 20).map((e) => ({cls: e.className, lang: e.getAttribute('lang'), text: (e.innerText || '').slice(0, 120), x: Math.round(e.getBoundingClientRect().x), w: Math.round(e.getBoundingClientRect().width)})));
                    await shot(page, 'editor-view-fr');
                }
                return r;
            });
            await step('editor-modify-cancel', async () => {
                const m = viewModal(page);
                await m.getByRole('button', {name: 'Modify Response', exact: true}).click();
                const d = await dialogByTitle(page, 'Modify this author response?');
                await shot(page, 'editor-modify-confirm');
                await d.d.getByRole('button', {name: 'Cancel', exact: true}).click();
                await d.d.waitFor({state: 'hidden', timeout: T}).catch(() => {});
                await sleep(500);
                return {dialog: d.text, buttons: d.buttons, editModalAfterCancel: await editModal(page).count(), viewStillOpen: await viewModal(page).count()};
            });
            await step('editor-modify-save', async () => {
                const m = viewModal(page);
                await m.getByRole('button', {name: 'Modify Response', exact: true}).click();
                const d = await dialogByTitle(page, 'Modify this author response?');
                await d.d.getByRole('button', {name: 'Modify Author Response', exact: true}).click();
                const e = editModal(page);
                await e.waitFor({timeout: T});
                await idle(page);
                await sleep(800);
                const r = {edit: await modalFacts(e), viewBehind: await viewModal(page).count()};
                await shot(page, 'editor-edit-modal');
                await fillRich(page, e.locator('iframe').first(), 'English response, edited by the section editor.');
                const saved = page.waitForResponse((x) => /\/authorResponse\/\d+$/.test(new URL(x.url()).pathname) && x.request().method() !== 'GET', {timeout: T}).catch(() => null);
                await e.getByRole('button', {name: 'Save Changes', exact: true}).click();
                const resp = await saved;
                r.put = resp ? {status: resp.status(), method: resp.request().method(), override: resp.request().headers()['x-http-method-override'] || null} : null;
                r.toast = await page.getByText('Your changes have been saved.').first().waitFor({timeout: 10_000}).then(() => true).catch(() => false);
                await e.waitFor({state: 'hidden', timeout: T}).catch(() => {});
                await idle(page);
                await sleep(1500);
                r.editModalOpen = await editModal(page).count();
                r.viewAfter = await modalFacts(viewModal(page));
                r.screen = await screen(page);
                await shot(page, 'editor-view-after-modify');
                await closeView(page);
                await waitStatus(page, /Last modified/i, 15_000);
                r.tableAfterClose = await tableFacts(page);
                await shot(page, 'editor-table-after-modify');
                return r;
            });
            await step('editor-dashboard', async () => {
                const r = await dashRow(page, A.path, null, A.S1.title);
                await shot(page, 'editor-dashboard');
                return r;
            });
            await step('editor-status-reload', async () => {
                await openWf(page, A.path, A.S1.id);
                const r = {table: await tableFacts(page), status: await roundStatus(page)};
                await shot(page, 'editor-status-reload');
                return r;
            });
        });
        await as('A.mgr', async (page) => step('editor-mgr-dashboard', async () => {
            const r = await dashRow(page, A.path, null, A.S1.title);
            await shot(page, 'editor-mgr-dashboard');
            await openWf(page, A.path, A.S1.id);
            r.status = await roundStatus(page);
            r.table = await tableFacts(page);
            return r;
        }));
    }

    if (on('mgrdash')) {
        await as('A.mgr', async (page) => step(`mgrdash-${process.env.TAGSUF || 'x'}`, async () => {
            const r = await dashRow(page, A.path, 'active', A.S1.title);
            await shot(page, `mgrdash-${process.env.TAGSUF || 'x'}`);
            return r;
        }));
    }

    // ---------------------------------------------------------------- assistant
    if (on('assistant')) {
        await as('A.asst', async (page) => {
            await step('asst-workflow', async () => {
                await openWf(page, A.path, A.S1.id);
                const r = {table: await tableFacts(page), status: await roundStatus(page)};
                await shot(page, 'asst-workflow');
                const mi = await menuItems(page, full('au'));
                r.menu = mi.items;
                await shot(page, 'asst-menu');
                await closeMenu(page);
                const m = await openView(page, full('au'));
                r.view = await modalFacts(m);
                await shot(page, 'asst-view');
                return r;
            });
            await step('asst-dashboard', async () => {
                const r = await dashRow(page, A.path, null, A.S1.title);
                await shot(page, 'asst-dashboard');
                return r;
            });
        });
    }

    // ---------------------------------------------------------------- complete
    if (on('complete')) {
        await as('A.sed', async (page) => {
            await openWf(page, A.path, A.S1.id);
            await step('complete-dialog-cancel', async () => {
                const m = await openView(page, full('au'));
                await m.getByRole('button', {name: 'Mark as Complete', exact: true}).click();
                const d = await dialogByTitle(page, 'Mark this author response as complete?');
                await shot(page, 'complete-confirm-nonpublic');
                await d.d.getByRole('button', {name: 'Cancel', exact: true}).click();
                await d.d.waitFor({state: 'hidden', timeout: T}).catch(() => {});
                await sleep(800);
                return {dialog: d.text, buttons: d.buttons, viewAfterCancel: await modalFacts(m)};
            });
            await step('complete-confirm', async () => {
                const m = viewModal(page);
                await m.getByRole('button', {name: 'Mark as Complete', exact: true}).click();
                const d = await dialogByTitle(page, 'Mark this author response as complete?');
                const put = page.waitForResponse((x) => /\/confirmation$/.test(new URL(x.url()).pathname), {timeout: T}).catch(() => null);
                await d.d.getByRole('button', {name: 'Mark as Complete', exact: true}).click();
                const resp = await put;
                const toast = await page.getByText('The author response has been marked as complete.').first().waitFor({timeout: 10_000}).then(() => true).catch(() => false);
                await idle(page);
                await sleep(1500);
                const r = {put: resp && resp.status(), toast, view: await modalFacts(m), screen: await screen(page)};
                await shot(page, 'complete-view-after');
                return r;
            });
            await step('complete-modify-after', async () => {
                const m = viewModal(page);
                await m.getByRole('button', {name: 'Modify Response', exact: true}).click();
                const d = await dialogByTitle(page, 'Modify this author response?');
                await d.d.getByRole('button', {name: 'Modify Author Response', exact: true}).click();
                const e = editModal(page);
                await e.waitFor({timeout: T});
                await idle(page);
                await fillRich(page, e.locator('iframe').first(), 'English response, edited again after completion.');
                const saved = page.waitForResponse((x) => /\/authorResponse\/\d+$/.test(new URL(x.url()).pathname) && x.request().method() !== 'GET', {timeout: T}).catch(() => null);
                await e.getByRole('button', {name: 'Save Changes', exact: true}).click();
                const extra = await page.getByRole('dialog', {name: 'Save changes to this author response?'}).waitFor({timeout: 4000}).then(() => true).catch(() => false);
                const resp = await saved;
                const toast = await page.getByText('Your changes have been saved.').first().waitFor({timeout: 10_000}).then(() => true).catch(() => false);
                await e.waitFor({state: 'hidden', timeout: T}).catch(() => {});
                await sleep(1200);
                const r = {extraDialog: extra, save: resp && resp.status(), toast, view: await modalFacts(m)};
                await shot(page, 'complete-view-after-modify');
                await closeView(page);
                await waitStatus(page, /completed by/i, 15_000);
                r.table = await tableFacts(page);
                r.status = await roundStatus(page);
                await shot(page, 'complete-table');
                const mi = await menuItems(page, full('au'));
                r.menu = mi.items;
                await shot(page, 'complete-menu');
                await closeMenu(page);
                return r;
            });
            await step('complete-reload', async () => {
                await openWf(page, A.path, A.S1.id);
                const r = {table: await tableFacts(page), status: await roundStatus(page)};
                await shot(page, 'complete-reload');
                return r;
            });
            await step('complete-dashboard', async () => {
                const r = await dashRow(page, A.path, null, A.S1.title);
                await shot(page, 'complete-dashboard');
                return r;
            });
        });
        await as('A.asst', async (page) => step('complete-asst-menu', async () => {
            await openWf(page, A.path, A.S1.id);
            const mi = await menuItems(page, full('au'));
            await shot(page, 'complete-asst-menu');
            await closeMenu(page);
            return {menu: mi.items, table: await tableFacts(page)};
        }));
        await as('A.au', async (page) => step('complete-author', async () => {
            await openWf(page, A.path, A.S1.id, {author: true});
            const r = {card: await card(page), status: await roundStatus(page)};
            await shot(page, 'complete-author');
            return r;
        }));
    }

    // ---------------------------------------------------------------- revert
    if (on('revert')) {
        await as('A.sed', async (page) => {
            await openWf(page, A.path, A.S1.id);
            await step('revert', async () => {
                await pickMenu(page, full('au'), 'Revert Decision');
                const d = await dialogByTitle(page, 'Revert this decision?');
                await shot(page, 'revert-confirm');
                const put = page.waitForResponse((x) => /\/confirmation$/.test(new URL(x.url()).pathname), {timeout: T}).catch(() => null);
                await d.d.getByRole('button', {name: 'Revert Decision', exact: true}).click();
                const resp = await put;
                await idle(page);
                const settledText = await waitStatus(page, /submitted on/i, 20_000);
                const r = {dialog: d.text, buttons: d.buttons, put: resp && resp.status(), settledText, table: await tableFacts(page), status: await roundStatus(page)};
                await shot(page, 'revert-table');
                const mi = await menuItems(page, full('au'));
                r.menu = mi.items;
                await closeMenu(page);
                const m = await openView(page, full('au'));
                r.view = await modalFacts(m);
                await shot(page, 'revert-view');
                await closeView(page);
                return r;
            });
        });
    }

    // ---------------------------------------------------------------- delete
    if (on('delete')) {
        await as('A.sed', async (page) => {
            await openWf(page, A.path, A.S1.id);
            await step('delete', async () => {
                await pickMenu(page, full('au'), 'Delete');
                const d = page.getByRole('dialog', {name: 'Delete', exact: true});
                await d.waitFor({timeout: T});
                const text = (await d.innerText()).trim();
                await shot(page, 'delete-confirm');
                const del = page.waitForResponse((x) => x.request().method() === 'DELETE' || x.request().headers()['x-http-method-override'] === 'DELETE', {timeout: T}).catch(() => null);
                await d.getByRole('button', {name: 'OK', exact: true}).click();
                const resp = await del;
                const settledText = await waitStatus(page, /ready to invite/i, 20_000);
                const r = {dialog: text, del: resp && resp.status(), settledText, table: await tableFacts(page), status: await roundStatus(page)};
                await shot(page, 'delete-after');
                await openWf(page, A.path, A.S1.id);
                r.reload = {table: await tableFacts(page), status: await roundStatus(page)};
                await shot(page, 'delete-after-reload');
                return r;
            });
        });
        await as('A.au', async (page) => step('delete-author', async () => {
            await openWf(page, A.path, A.S1.id, {author: true});
            const r = {card: await card(page), status: await roundStatus(page)};
            await shot(page, 'delete-author');
            return r;
        }));
    }

    // ---------------------------------------------------------------- public
    if (on('public')) {
        await as('B.sed', async (page) => {
            await openWf(page, B.path, B.S1.id);
            await step('public-request', () => K.sendRequest(page, {...app, contextPath: B.path}, B.S1.id, 'qa-public-request-page'));
        });
        await as('B.au', async (page) => {
            await openWf(page, B.path, B.S1.id, {author: true});
            await step('public-author-submit', async () => {
                const r = await K.submitResponse(page, full('au'), 'Public round response: we added the control group.');
                return r;
            });
        });
        await as('B.sed', async (page) => {
            await openWf(page, B.path, B.S1.id);
            await step('public-complete', async () => {
                const m = await openView(page, full('au'));
                const r = {viewBefore: await modalFacts(m)};
                await m.getByRole('button', {name: 'Mark as Complete', exact: true}).click();
                const d = await dialogByTitle(page, 'Mark this author response as complete?');
                await shot(page, 'public-complete-confirm');
                r.dialog = d.text;
                r.buttons = d.buttons;
                await d.d.getByRole('button', {name: 'Mark as Complete', exact: true}).click();
                await page.getByText('The author response has been marked as complete.').first().waitFor({timeout: 10_000}).catch(() => {});
                await sleep(1500);
                r.viewAfter = await modalFacts(m);
                return r;
            });
            await step('public-save-dialog', async () => {
                const m = viewModal(page);
                await m.getByRole('button', {name: 'Modify Response', exact: true}).click();
                const d = await dialogByTitle(page, 'Modify this author response?');
                await d.d.getByRole('button', {name: 'Modify Author Response', exact: true}).click();
                const e = editModal(page);
                await e.waitFor({timeout: T});
                await idle(page);
                await fillRich(page, e.locator('iframe').first(), 'Public response, edited after completion.');
                const puts = [];
                const lis = (x) => { if (/\/authorResponse\/\d+$/.test(new URL(x.url()).pathname) && x.method() !== 'GET') puts.push(x.method()); };
                page.on('request', lis);
                await e.getByRole('button', {name: 'Save Changes', exact: true}).click();
                const sd = await dialogByTitle(page, 'Save changes to this author response?');
                await shot(page, 'public-save-confirm');
                await sd.d.getByRole('button', {name: 'Cancel', exact: true}).click();
                await sd.d.waitFor({state: 'hidden', timeout: T}).catch(() => {});
                await sleep(1500);
                const r = {dialog: sd.text, buttons: sd.buttons, afterCancel: {editOpen: await editModal(page).count(), requests: [...puts], saveDisabled: await e.getByRole('button', {name: 'Save Changes', exact: true}).isDisabled().catch(() => null)}};
                await shot(page, 'public-save-cancelled');
                // the save button again: does it still respond after a cancelled confirm?
                const btn = e.getByRole('button', {name: 'Save Changes', exact: true});
                await btn.click({timeout: 5000}).catch((err) => { r.secondClickError = flat(err.message, 200); });
                const sd2 = await page.getByRole('dialog', {name: 'Save changes to this author response?'}).waitFor({timeout: 5000}).then(() => true).catch(() => false);
                r.secondDialog = sd2;
                if (sd2) {
                    const dd = page.getByRole('dialog', {name: 'Save changes to this author response?'});
                    await dd.getByRole('button', {name: 'Save Changes', exact: true}).click();
                    r.toast = await page.getByText('Your changes have been saved.').first().waitFor({timeout: 10_000}).then(() => true).catch(() => false);
                    await sleep(1500);
                }
                page.off('request', lis);
                r.requests = puts;
                r.editOpenAtEnd = await editModal(page).count();
                r.view = await modalFacts(m);
                await shot(page, 'public-after-save');
                return r;
            });
        });
    }

    // ---------------------------------------------------------------- declined (dashboard)
    if (on('declined')) {
        // SD: request, response and decline through the app's own API, each in its role's session
        await as('A.sed', async (page) => step('declined-request', async () => {
            await openWf(page, A.path, A.SD.id);
            return K.sendRequest(page, {...app, contextPath: A.path}, A.SD.id, 'qa-declined-request-page');
        }));
        await as('A.au', async (page) => step('declined-author', async () => {
            await openWf(page, A.path, A.SD.id, {author: true});
            return K.submitResponse(page, full('au'), 'Response on a submission that is then declined.');
        }));
        await as('A.sed', async (page) => {
            await step('declined-before', async () => {
                const r = await dashRow(page, A.path, null, A.SD.title);
                await shot(page, 'declined-dashboard-before');
                return r;
            });
            await step('declined-decision', async () => {
                await openWf(page, A.path, A.SD.id);
                return apiAs(page, 'POST', `submissions/${A.SD.id}/decisions`, {decision: 6, stageId: 3, reviewRoundId: A.SD.round, actions: []});
            });
            await step('declined-after', async () => {
                const r = await dashRow(page, A.path, 'declined', A.SD.title);
                await shot(page, 'declined-dashboard-after');
                return r;
            });
        });
        await as('A.asst', async (page) => step('declined-asst-active', async () => {
            const r = await dashRow(page, A.path, null, A.SD.title);
            return r;
        }));
    }

    // ---------------------------------------------------------------- frontend (pending item)
    const bounded = (p, ms, what) => Promise.race([p, sleep(ms).then(() => { throw new Error(`timeout: ${what}`); })]);
    if (on('frontend')) {
        const SP = B.SP;
        const r = {};
        log('frontend: author');
        await as('B.au', async (page) => {
            await page.goto(app.url(`/index.php/${B.path}/en/dashboard/mySubmissions`));
            await sleep(3000);
            const pub = await bounded(apiAs(page, 'GET', `submissions/${SP.id}/publications/${SP.pub}`), 20000, 'get pub');
            r.authors = (pub.body?.authors || []).map((a) => a.id);
            r.pubStatus = pub.status;
            r.post = await bounded(apiAs(page, 'POST', `reviews/${SP.id}/${SP.round}/authorResponse`, {authorResponse: {en: 'Frontend check response: control group added.'}, associatedAuthorIds: r.authors}), 20000, 'post');
        });
        log('frontend: editor', JSON.stringify(r).slice(0, 400));
        await as('B.mgr', async (page) => {
            await page.goto(app.url(`/index.php/${B.path}/en/dashboard/editorial`));
            await sleep(3000);
            const sub = await bounded(apiAs(page, 'GET', `submissions/${SP.id}`), 20000, 'get sub');
            const round = (sub.body?.reviewRounds || []).find((x) => x.id === SP.round);
            r.response = round?.authorResponse ? {id: round.authorResponse.id, isPublic: round.authorResponse.isPublic} : null;
            r.considered = [];
            for (const ra of sub.body?.reviewAssignments || []) {
                r.considered.push((await bounded(apiAs(page, 'PUT', `submissions/${SP.id}/reviewAssignments/${ra.id}/consider`, {considered: 3}), 20000, 'consider')).status);
            }
            if (r.response) r.confirm = (await bounded(apiAs(page, 'PUT', `reviews/${SP.id}/${SP.round}/authorResponse/${r.response.id}/confirmation`, {markAs: 'confirmed'}), 20000, 'confirm')).status;
            r.subStatus = sub.body?.status;
            r.urlPublished = sub.body?.urlPublished;
        });
        log('frontend: visitor', JSON.stringify(r).slice(0, 600));
        const {page, close} = await launch(app);
        try {
            await page.goto(r.urlPublished || app.url(`/index.php/${B.path}/article/view/${SP.id}`));
            await page.waitForLoadState('load');
            await sleep(4000);
            r.page = await bounded(screen(page), 30000, 'screen');
            r.hasResponseText = (await page.content()).includes('Frontend check response');
            r.reviewWords = (await page.locator('body').innerText()).match(/.{0,80}(Review|Author Response|response).{0,80}/gi)?.slice(0, 12);
            await shot(page, 'frontend-article');
        } finally {
            await close();
        }
        done('frontend', r);
    }
    if (on('frontrevert')) {
        const SP = B.SP;
        await as('B.mgr', async (page) => step('frontrevert', async () => {
            await page.goto(app.url(`/index.php/${B.path}/en/dashboard/editorial`));
            await sleep(3000);
            const sub = await apiAs(page, 'GET', `submissions/${SP.id}`);
            const resp = (sub.body?.reviewRounds || []).find((x) => x.id === SP.round)?.authorResponse;
            const put = await apiAs(page, 'PUT', `reviews/${SP.id}/${SP.round}/authorResponse/${resp.id}/confirmation`, {markAs: 'reverted'});
            const anon = await (await fetch(app.url(`/index.php/${B.path}/api/v1/peerReviews/open/submissions/${SP.id}`))).json();
            return {put: put.status, authorResponseAfterRevert: anon.reviewRounds?.[0]?.authorResponse ?? null};
        }));
    }
    if (on('retry')) {
        // fresh scratch context D: request, response, modify, complete, revert, complete again; the assistant's table and view; the Activity Log
        if (!st.D) {
            const D = tag('qa1207d');
            await app.api.createContext({tag: D, context: {name: `QA1207 D ${D}`},
                users: [['mgr', 'manager'], ['sed', 'sectionEditor'], ['asst', 'funding'], ['au', 'author'], ['rv1', 'externalReviewer']].map(([k, role]) => ({username: `${D}${k}`, roles: [role], givenName: NAMES[k][0], familyName: NAMES[k][1]}))});
            const r = await app.api.createSubmission({tag: `${D}s`, context: D, submitter: `${D}au`, title: `QA1207 D1 ${D}`, decisions: ['sendExternalReview'],
                participants: [{username: `${D}sed`, role: 'sectionEditor'}, {username: `${D}asst`, role: 'funding'}],
                reviewRounds: [{reviewers: [{username: `${D}rv1`, status: 'completed', recommendation: 'pendingRevisions', comments: 'Reviewer comments D.'}]}]});
            st.D = {path: D, S: {id: r.submissionId, round: r.reviewRounds[0].id, title: `QA1207 D1 ${D}`}};
            for (const k of ['sed', 'asst', 'au', 'mgr']) { st.users[`D.${k}`] = `${D}${k}`; st.ctxOf[`D.${k}`] = D; }
            save();
        }
        const D = st.D;
        await as('D.sed', async (page) => { await openWf(page, D.path, D.S.id); await step('retry-request', () => K.sendRequest(page, {...app, contextPath: D.path}, D.S.id)); });
        await as('D.au', async (page) => { await openWf(page, D.path, D.S.id, {author: true}); await step('retry-author', () => K.submitResponse(page, full('au'), 'Retry response D.')); });
        await as('D.sed', async (page) => step('retry-complete', async () => {
            await openWf(page, D.path, D.S.id);
            const m = await openView(page, full('au'));
            await m.getByRole('button', {name: 'Modify Response', exact: true}).click();
            const d0 = await dialogByTitle(page, 'Modify this author response?');
            await d0.d.getByRole('button', {name: 'Modify Author Response', exact: true}).click();
            const e = editModal(page);
            await e.waitFor({timeout: T});
            await idle(page);
            await fillRich(page, e.locator('iframe').first(), 'Retry response D, modified.');
            await e.getByRole('button', {name: 'Save Changes', exact: true}).click();
            await e.waitFor({state: 'hidden', timeout: T}).catch(() => {});
            await sleep(1200);
            for (const step2 of ['complete', 'revert', 'complete']) {
                if (step2 === 'complete') {
                    const mm = (await viewModal(page).count()) ? viewModal(page) : await openView(page, full('au'));
                    await mm.getByRole('button', {name: 'Mark as Complete', exact: true}).click();
                    const d = await dialogByTitle(page, 'Mark this author response as complete?');
                    await d.d.getByRole('button', {name: 'Mark as Complete', exact: true}).click();
                    await sleep(2000);
                    await closeView(page);
                    await waitStatus(page, /completed by/i, 15000);
                } else {
                    await pickMenu(page, full('au'), 'Revert Decision');
                    const d = await dialogByTitle(page, 'Revert this decision?');
                    await d.d.getByRole('button', {name: 'Revert Decision', exact: true}).click();
                    await waitStatus(page, /submitted on/i, 15000);
                }
            }
            const r = {table: await tableFacts(page)};
            const AL = require('../../../../../apps/omp/playwright/pages/ReviewerAssignmentPages.js');
            const log = await AL.openActivityLog(page);
            await idle(page);
            await sleep(1000);
            r.activityLog = (await log.getByRole('row').allInnerTexts()).map((x) => flat(x, 300));
            await shot(page, 'retry-activity-log');
            return r;
        }));
        await as('D.asst', async (page) => step('retry-asst', async () => {
            await openWf(page, D.path, D.S.id);
            const r = {table: await tableFacts(page), status: await roundStatus(page)};
            await shot(page, 'retry-asst-table');
            const m = await openView(page, full('au'));
            r.view = await modalFacts(m);
            await shot(page, 'retry-asst-view');
            return r;
        }));
    }
    if (on('declined2')) {
        await as('A.mgr', async (page) => {
            for (const v of ['declined', 'active']) {
                await step(`declined2-mgr-${v}`, async () => {
                    const x = await dashRow(page, A.path, v, A.SD.title);
                    await shot(page, `declined2-mgr-${v}`);
                    return x;
                });
            }
        });
    }
});
