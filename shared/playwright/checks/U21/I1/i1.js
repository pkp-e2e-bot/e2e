// U21 claim check, housekeeping chunk I1 (2026-12-09): two incidentals rows (heading levels on the wizard's
// Details step and on OPS's Upload Files step) and the spec lines they bear on, Rule 7's rail, its Upload
// Files and Details bullets (spec 225-249) and the register entry OPS1 (spec 1853-1871). main only.
//
//   walk     three apps, scratch context at the install defaults (References "request"): an Author starts on
//            "Make a Submission", "Begin Submission"; every step read (screen(), the accessibility tree's
//            headings with their levels, the DOM's h1-h6 with empty ones flagged, the field labels, the rail);
//            a file uploaded on Upload Files (OJS/OMP: the panel and its file type; OPS: "Add File" › label
//            › "Save" › the upload window, its Preprint Component, the file); For the Editors / For Readers
//            (License, Relation status, the comments box); Review's panels; "Submit", the confirmation
//            window's text, "Submission complete", the Author's mail.
//   details  three apps, three more scratch contexts read on a seeded draft's Details step: `min` (keywords,
//            citations, funders off: nothing but title and abstract), `req` (citations "require") and `all`
//            (every Details item at "request"; on OJS and OMP also Reviewer Suggestions on, so the rail is read
//            with its step). On `all` a reference is typed and the page left at once by address (what asks,
//            what is kept when the wizard is opened again).
//   galley   OPS: a draft seeded with a galley, a further one added ("Add File", component, file): the window
//            and the list right after, then after a reload. A draft seeded with two galleys: "Order", a drag,
//            "Done", the list, a reload; "Order", a drag, "Cancel ordering", the list, a reload.
//   post     three apps (the exclusivity controls on OJS/OMP): a Moderator's (Section/Series editor's) start
//            form; a manager who is also an Author: the "Submit As" choice, a submission as the manager role
//            to "Submission complete" (the confirmation window's text, the complete text, the mail); an
//            Author's seeded submitted submission opened at its wizard address by the Author and the manager.
//
//   view     three apps: an Author's seeded submitted submission opened at its wizard address by the Author, a
//            manager and an unassigned Moderator (Section/Series editor), then a second one by a Moderator assigned to it:
//            which "Submission complete" text each reads.
//
//   PROBE_FEATURE=U21 PROBE_AGENT=ccI1 PROBE_RUN=r1 node bin/probe.js all shared/playwright/checks/U21/I1/i1.js
//   (PROBE_RUN=r1, then r2; one app per process is fine: `ops` instead of `all`; PHASES=walk,details,galley,post,view
//   narrows, default all five; add PROBE_NOTES_FEATURE=U21 for note()s.) No other script or file is read.
//   Every run seeds its own scratch contexts (tag prefix u21i1); publicknowledge and the roster are never touched.
//   Outputs in .reports/U21/ccI1/: <phase>-<step>-<run>-<app>.json/png (screen() + facts), facts-<phase>-<run>-<app>.json.
const path = require('path');
const {forEachApp, launch, signIn, signOut, screen, shot, record, loc, idle, tag, sql} = require('../../../probe');
const {waitForEditorReady} = require('../../../support/richtext.js');

const ALL = ['walk', 'details', 'galley', 'post', 'view'];
const PHASES = (process.env.PHASES || ALL.join(',')).split(',');
const RUN = process.env.PROBE_RUN || 'r1';
const on = (p) => PHASES.includes(p);
const T = 30_000;
const log = (...a) => console.log(`[i1 ${RUN}]`, ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const endAnchored = (name) => new RegExp(`${esc(name)}\\s*$`);
const REPO = path.resolve(__dirname, '../../../../..');
const FIX = {
    ojs: path.join(REPO, 'apps/ojs/playwright/fixtures/files/article.pdf'),
    omp: path.join(REPO, 'apps/omp/playwright/fixtures/files/article.pdf'),
    ops: path.join(REPO, 'apps/ops/playwright/fixtures/files/preprint.pdf'),
};
const RELATION_NONE = 'This preprint has not been published elsewhere.';

async function sect(name, fn) {
    try { return await fn(); } catch (e) {
        log(`[${name} FAILED]`, String(e.stack || e).split('\n').slice(0, 5).join(' | '));
        record(`${name}-FAILED`, {error: String(e.stack || e).slice(0, 2000)});
        return null;
    }
}

// The accessibility tree's headings under the scope (the last visible dialog, else main), in tree order:
// level and accessible name, read through Chromium's own tree (CDP), so an empty heading shows as name ''.
async function axHeadings(page) {
    await page.evaluate(() => {
        document.querySelectorAll('[data-u21i1-root]').forEach((e) => e.removeAttribute('data-u21i1-root'));
        const vis = (e) => e.getClientRects().length > 0;
        const dialogs = [...document.querySelectorAll('[role="dialog"]')].filter(vis);
        const root = dialogs[dialogs.length - 1] || document.querySelector('main') || document.body;
        root.setAttribute('data-u21i1-root', '1');
    });
    const cdp = await page.context().newCDPSession(page);
    try {
        const {root} = await cdp.send('DOM.getDocument', {depth: 0});
        const {nodeId} = await cdp.send('DOM.querySelector', {nodeId: root.nodeId, selector: '[data-u21i1-root]'});
        if (!nodeId) return {found: false};
        const {node} = await cdp.send('DOM.describeNode', {nodeId});
        const {nodes} = await cdp.send('Accessibility.getFullAXTree');
        const byId = new Map(nodes.map((n) => [n.nodeId, n]));
        const top = nodes.find((n) => n.backendDOMNodeId === node.backendNodeId);
        const out = [];
        const walk = (n) => {
            for (const id of n.childIds || []) {
                const k = byId.get(id);
                if (!k) continue;
                if (!k.ignored && k.role && k.role.value === 'heading') {
                    const lvl = (k.properties || []).find((p) => p.name === 'level');
                    out.push(`h${lvl ? lvl.value.value : '?'} ${JSON.stringify(k.name ? k.name.value : '')}`);
                }
                walk(k);
            }
        };
        if (top) walk(top);
        return {found: true, scope: node.nodeName.toLowerCase(), headings: out};
    } finally {
        await cdp.detach().catch(() => {});
    }
}

// The DOM's h1-h6 under the same scope, visible ones, with tag, text and the nearest classed ancestor.
const domHeadings = (page) => page.evaluate(() => {
    const root = document.querySelector('[data-u21i1-root]') || document.body;
    const visible = (el) => {
        for (let e = el; e; e = e.parentElement) {
            const s = getComputedStyle(e);
            if (s.display === 'none' || s.visibility === 'hidden' || e.getAttribute('aria-hidden') === 'true') return false;
        }
        return true;
    };
    return [...root.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(visible).map((h) => {
        let p = h.parentElement, cls = '';
        for (let i = 0; i < 6 && p; i++, p = p.parentElement) if (p.className && typeof p.className === 'string') { cls = p.className.split(/\s+/)[0]; break; }
        const txt = h.innerText.replace(/\s+/g, ' ').trim();
        // an empty heading: the id of the form or field its section carries, to name what it heads
        let what = '';
        if (!txt) {
            const sec = h.closest('.panelSection') || h.parentElement.parentElement;
            const inner = sec && sec.querySelector('form[id], .pkpFormField [id], [id]');
            what = inner ? ` heads #${inner.id}` : '';
        }
        return `${h.tagName.toLowerCase()}${txt ? '' : ' [EMPTY]'} ${JSON.stringify(txt)} (${cls}${h.id ? ' #' + h.id : ''}${what})`;
    });
});

// The visible form labels and legends in main (what a step offers).
const fieldsRead = (page) => page.evaluate(() => {
    const m = document.querySelector('main') || document.body;
    const vis = (e) => e.getClientRects().length > 0;
    const seen = new Set();
    return [...m.querySelectorAll('label, legend')].filter(vis).map((e) => e.innerText.replace(/\s+/g, ' ').trim()).filter((x) => x && !seen.has(x) && seen.add(x));
});

forEachApp(async (app) => {
    const isOJS = app.name === 'ojs';
    const isOMP = app.name === 'omp';
    const isOPS = app.name === 'ops';
    const L = {
        edStep: isOPS ? 'For Readers' : 'For the Editors',
        mgrRole: /manager/i,
    };
    const fact = (name, data) => record(`facts-${name}`, data, {merge: true});

    const {page, close} = await launch(app);
    const errs = [];
    const dialogs = [];
    page.on('pageerror', (e) => errs.push({at: Date.now(), type: 'pageerror', text: flat(e.message, 300), url: page.url()}));
    page.on('console', (m) => { if (m.type() === 'error') errs.push({at: Date.now(), type: 'console', text: flat(m.text(), 300), url: page.url()}); });
    page.on('dialog', async (d) => {
        dialogs.push({at: Date.now(), type: d.type(), message: flat(d.message(), 300), url: page.url()});
        if (d.type() === 'beforeunload') await d.accept().catch(() => {}); else await d.dismiss().catch(() => {});
    });
    const errsSince = (t0) => errs.filter((x) => x.at >= t0);
    const dialogsSince = (t0) => dialogs.filter((x) => x.at >= t0);

    // screen() first, then the heading reads, then the PNG.
    async function snap(name, extra = {}) {
        let s;
        try { s = await screen(page); } catch (e) { s = {url: page.url(), error: flat(e.message, 300), text: {}}; }
        const ax = await axHeadings(page).catch((e) => ({error: flat(e.message, 200)}));
        const dom = await domHeadings(page).catch((e) => [`error ${flat(e.message, 200)}`]);
        s.facts = {...extra, axHeadings: ax, domHeadings: dom};
        record(name, s);
        await shot(page, name).catch(() => {});
        return s.facts;
    }
    const as = async (user, ctx) => { await signIn(page, user, {contextPath: ctx}); await idle(page).catch(() => {}); };

    // ------------------------------------------------------------------ wizard helpers (as U21 I28)
    const cur = () => page.locator('.pkpSteps__step__label--current');
    const curText = async () => flat(await cur().innerText().catch(() => ''), 80);
    const footer = () => page.locator('.submissionWizard__footer');
    const rail = async () => (await page.locator('.pkpSteps__step').allInnerTexts().catch(() => [])).map((x) => flat(x, 60));
    async function gotoWizard(ctx, id) {
        await page.goto(app.url(`/index.php/${ctx}/submission?id=${id}`));
        await page.getByRole('heading', {name: /Make a Submission/}).first().waitFor({timeout: T});
        await page.locator('.pkpSteps').waitFor({timeout: T}).catch(() => {});
        await idle(page);
    }
    async function nextStepName() {
        const labels = (await page.locator('.pkpSteps__step__label').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim());
        const c = await curText();
        const i = labels.findIndex((l) => l === c);
        return labels[i + 1].replace(/^\d+\s*/, '');
    }
    async function continueTo(label) {
        const button = footer().getByRole('button', {name: 'Continue', exact: true});
        for (let attempt = 0; ; attempt++) {
            await button.click({timeout: 10000});
            try { await cur().filter({hasText: endAnchored(label)}).waitFor({timeout: 8000}); await idle(page); return; } catch (e) { if (attempt >= 2) throw e; }
        }
    }
    async function continueToStep(label) {
        for (let i = 0; i < 8; i++) {
            if (endAnchored(label).test(await curText())) return;
            await continueTo(await nextStepName());
        }
    }
    async function typeRich(id, text) {
        await page.locator(`#${id}_ifr`).waitFor({state: 'visible', timeout: T});
        await waitForEditorReady(page, id);
        await page.frameLocator(`#${id}_ifr`).locator('body').click();
        await page.keyboard.press('Control+A');
        await page.keyboard.press('Delete');
        if (text) await page.keyboard.type(text);
    }
    const richValue = (id) => page.evaluate((i) => (window.tinymce && window.tinymce.get(i) ? window.tinymce.get(i).getContent({format: 'text'}) : null), id).catch(() => null);
    async function ensureAbstract(text) {
        const id = 'titleAbstract-abstract-control-en';
        if (!(await page.locator(`#${id}_ifr`).count())) return 'no abstract box';
        await waitForEditorReady(page, id).catch(() => {});
        if (flat(await richValue(id), 200)) return 'kept';
        await typeRich(id, text);
        return 'typed';
    }
    async function answerRelation() {
        const r = page.getByRole('radio', {name: RELATION_NONE, exact: true});
        if (!(await r.count())) return 'no radio';
        if (await r.isChecked()) return 'already';
        await r.check();
        await sleep(300);
        return 'checked';
    }
    async function uploadOJSOMP() {
        if (isOJS) {
            const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', {name: 'Add File', exact: true}).click()]);
            await chooser.setFiles(FIX.ojs);
            await page.getByRole('button', {name: 'Article Text', exact: true}).click();
            await page.locator('.listPanel__item--submissionFile').filter({hasText: 'article.pdf'}).getByText('Article Text').waitFor({timeout: T});
        } else {
            await page.locator('.submissionFilesListPanel input[type="file"]').setInputFiles(FIX.omp);
            const g = page.locator('.listPanel--submissionFiles__setGenre').getByRole('button', {name: 'Book Manuscript', exact: true});
            await g.waitFor({timeout: T});
            await g.click();
            await page.locator('.listPanel--submissionFiles__itemGenre').filter({hasText: 'Book Manuscript'}).first().waitFor({timeout: T});
        }
        await idle(page);
    }
    const fileItems = async () => (await page.locator('.listPanel__item--submissionFile').allInnerTexts().catch(() => [])).map((x) => flat(x, 160));

    // OPS "Upload Files": "Add File" › label › "Save", then the upload window (snapshots at each stage).
    const galleyForm = () => page.getByRole('dialog').filter({has: page.locator('#preprintGalleyForm')}).last();
    const uploadWin = () => page.getByRole('dialog').filter({has: page.locator('div[id^="fileUploadWizard"]')}).last();
    const galleyRowsRead = () => page.locator('[id^="component-grid-preprintgalleys"] tr.gridRow').allInnerTexts().then((x) => x.map((y) => flat(y, 120))).catch(() => []);
    const winState = async () => {
        const w = uploadWin();
        return {
            open: await w.isVisible().catch(() => false),
            tabs: (await w.getByRole('tab').allInnerTexts().catch(() => [])).map((x) => flat(x, 40)),
            component: await w.locator('select[name="genreId"]').first().isVisible().catch(() => false),
            componentOptions: (await w.locator('select[name="genreId"] option').allInnerTexts().catch(() => [])).map((x) => flat(x, 40)),
            dropArea: await w.getByText(/Drag and drop a file here/).first().isVisible().catch(() => false),
            continueDisabled: await w.getByRole('button', {name: 'Continue', exact: true}).first().isDisabled().catch(() => null),
        };
    };
    async function opsAddGalley(label, snapBase) {
        const o = {};
        const t0 = Date.now();
        for (let attempt = 0; ; attempt++) {
            await page.getByRole('link', {name: 'Add File', exact: true}).first().click();
            try { await galleyForm().locator('input[name="label"]').waitFor({timeout: 8000}); break; } catch (e) { if (attempt >= 2) throw e; }
        }
        await idle(page);
        o.labelWindow = await snap(`${snapBase}-label-window`, {fields: (await galleyForm().locator('label').allInnerTexts().catch(() => [])).map((x) => flat(x, 120))});
        await loc(page, 'OPS Upload Files: the "Add File" window\'s Galley Label box', galleyForm().locator('input[name="label"]'));
        await galleyForm().locator('input[name="label"]').fill(label);
        await galleyForm().getByRole('button', {name: 'Save', exact: true}).last().click();
        await uploadWin().waitFor({state: 'visible', timeout: T}).catch(() => {});
        await Promise.race([idle(page).catch(() => {}), sleep(10000)]);
        await uploadWin().locator('select[name="genreId"]').first().waitFor({timeout: 15000}).catch(() => {});
        await sleep(2000);
        o.windowFirst = await winState();
        await snap(`${snapBase}-upload-window`, {window: o.windowFirst});
        const w = uploadWin();
        await w.locator('select[name="genreId"]').first().selectOption({label: 'Preprint Text'}).catch((e) => { o.selectError = flat(e.message, 200); });
        await sleep(1500);
        o.windowAfterComponent = await winState();
        await w.locator('input[type="file"]').first().setInputFiles(FIX.ops).catch((e) => { o.setFilesError = flat(e.message, 200); });
        const cont = () => w.getByRole('button', {name: 'Continue', exact: true}).first();
        const pressWhenEnabled = async (btn, what) => {
            for (let i = 0; i < 40; i++) { if (await btn.isEnabled().catch(() => false)) break; await sleep(500); }
            try { await btn.click({timeout: 5000}); return true; } catch (e) { o.stuckAt = what; return false; }
        };
        const ok = await pressWhenEnabled(cont(), 'step 1 Continue')
            && await w.getByRole('tab', {name: '2. Review Details'}).waitFor({timeout: T}).then(() => true).catch(() => false)
            && await pressWhenEnabled(cont(), 'step 2 Continue')
            && await w.getByRole('tab', {name: '3. Confirm'}).waitFor({timeout: T}).then(() => true).catch(() => false)
            && await pressWhenEnabled(w.getByRole('button', {name: 'Complete', exact: true}).first(), 'Complete');
        if (ok) await w.waitFor({state: 'hidden', timeout: 15000}).catch(() => {});
        await Promise.race([idle(page).catch(() => {}), sleep(10000)]); await sleep(1000);
        o.completed = ok;
        o.windowAfter = await winState();
        o.rows = await galleyRowsRead();
        o.errors = errsSince(t0);
        await snap(`${snapBase}-after-upload`, {completed: ok, stuckAt: o.stuckAt || null, window: o.windowAfter, rows: o.rows});
        return o;
    }
    async function closeUploadWin() {
        const w = uploadWin();
        if (!(await w.isVisible().catch(() => false))) return;
        await w.getByRole('button', {name: 'Close', exact: true}).first().click().catch(() => {});
        await w.waitFor({state: 'hidden', timeout: 10000}).catch(() => {});
        await sleep(800);
    }
    async function submitNow(snapBase) {
        const o = {};
        const submit = footer().getByRole('button', {name: 'Submit', exact: true});
        o.button = {count: await submit.count(), disabled: (await submit.count()) ? await submit.isDisabled() : null};
        if (!o.button.count || o.button.disabled) return o;
        const t0 = Date.now();
        await submit.click();
        const confirm = page.getByRole('dialog').filter({has: page.getByRole('button', {name: 'Submit', exact: true})}).last();
        if (await confirm.waitFor({state: 'visible', timeout: 10000}).then(() => true).catch(() => false)) {
            await idle(page).catch(() => {});
            o.confirmText = flat(await confirm.innerText().catch(() => null), 600);
            await snap(`${snapBase}-confirm`, {confirmText: o.confirmText});
            await confirm.getByRole('button', {name: 'Submit', exact: true}).click();
        }
        o.completed = await page.getByRole('heading', {name: 'Submission complete'}).waitFor({timeout: 45000}).then(() => true).catch(() => false);
        await idle(page).catch(() => {});
        o.errors = errsSince(t0);
        o.completeText = flat(await page.locator('main').innerText().catch(() => null), 1200);
        await snap(`${snapBase}-complete`, {submit: o});
        return o;
    }
    async function startSubmission(ctx, title, role, name) {
        const out = {};
        await page.goto(app.url(`/index.php/${ctx}/submission`));
        await page.getByRole('heading', {name: /Make a Submission/}).first().waitFor({timeout: T});
        await idle(page);
        out.radios = await page.getByRole('radio').evaluateAll((els) => els.map((e) => ({name: e.name, value: e.value, label: (e.labels && e.labels[0] ? e.labels[0].innerText : '').replace(/\s+/g, ' ').trim(), checked: e.checked})));
        out.legends = (await page.locator('legend').allInnerTexts().catch(() => [])).map((x) => flat(x, 80));
        await snap(`${name}-start`, out);
        if (title == null) return out;
        await typeRich('startSubmission-title-control', title);
        for (const box of [page.getByRole('checkbox', {name: /meets all of these requirements/}), page.getByRole('checkbox', {name: /agree to have my data collected/})]) {
            if (await box.count()) await box.check();
        }
        if (role) {
            const r = out.radios.find((x) => x.name === 'userGroupId' && role.test(x.label));
            out.picked = r ? r.label : null;
            if (r) await page.locator(`input[type=radio][name="userGroupId"][value="${r.value}"]`).check();
        }
        const groups = {};
        for (const r of out.radios) (groups[r.name] ||= []).push(r);
        for (const [g, list] of Object.entries(groups)) {
            if (g !== 'userGroupId' && !list.some((r) => r.checked)) await page.locator(`input[type=radio][name="${g}"]`).first().check();
        }
        const tb = Date.now();
        await page.getByRole('button', {name: 'Begin Submission'}).click();
        const landed = await page.waitForURL(/[?&]id=\d+/, {waitUntil: 'commit', timeout: 45000}).then(() => true).catch(() => false);
        if (!landed) {
            await idle(page).catch(() => {});
            out.refused = {fieldErrors: await page.locator('.pkpFieldError:visible').allInnerTexts().catch(() => []), errors: errsSince(tb)};
            await snap(`${name}-start-refused`, out.refused);
            return out;
        }
        out.submissionId = Number(new URL(page.url()).searchParams.get('id'));
        await page.locator('.pkpSteps').waitFor({timeout: T});
        await idle(page);
        return out;
    }
    async function mailTo(to) {
        const r = await app.mail._search({to}).catch((e) => ({error: String(e.message)}));
        return (r.messages || []).map((m) => ({subject: m.Subject, from: m.From && m.From.Address, created: m.Created}));
    }
    const newContext = async (t, label, extra = {}) => {
        const body = {tag: t, context: {name: `U21 I1 ${label} ${t}`, contactName: 'I1 Contact', contactEmail: `${t}contact@mail.test`}, ...extra};
        if (isOJS) body.sections = [{abbrev: 'ART', title: 'Articles'}];
        if (isOPS) body.sections = [{abbrev: 'PRE', title: 'Preprints', path: 'preprints'}];
        const C = await app.api.createContext(body);
        return C.path || t;
    };
    const U = (t, k, roles, g, f) => ({username: `${t}${k}`, roles, givenName: g, familyName: f, email: `${t}${k}@mail.test`});

    try {
        // ============================================================== walk
        if (on('walk')) await sect('walk', async () => {
            const out = {};
            const t = tag('u21i1w');
            const ctx = await newContext(t, 'walk', {users: [U(t, 'au', ['author'], 'Ada', 'Author')]});
            out.ctx = ctx;
            await as(`${t}au`, ctx);
            const title = `I1 walk ${t}`;
            out.start = await startSubmission(ctx, title, null, 'walk-00');
            if (!out.submissionId && !out.start.submissionId) throw new Error(`start refused ${JSON.stringify(out.start.refused)}`);
            out.submissionId = out.start.submissionId;
            out.rail = await rail();
            out.files0 = await snap('walk-01-upload-files', {rail: out.rail, step: await curText()});
            await loc(page, 'wizard: the step rail entries', page.locator('.pkpSteps__step'));
            if (isOPS) {
                await loc(page, 'OPS Upload Files: the galley grid "Add File" link', page.getByRole('link', {name: 'Add File', exact: true}));
                out.galley = await opsAddGalley('PDF', 'walk-02-galley');
                out.files1 = await snap('walk-03-upload-files-after', {rows: await galleyRowsRead()});
            } else {
                await uploadOJSOMP();
                out.fileItems = await fileItems();
                out.files1 = await snap('walk-03-upload-files-after', {fileItems: out.fileItems});
            }
            await continueTo('Details');
            await page.locator('textarea[name="citationsRaw"]').first().waitFor({timeout: 10000}).catch(() => {});
            out.details = await snap('walk-04-details', {fields: await fieldsRead(page)});
            await loc(page, 'wizard Details: the References box', page.getByRole('textbox', {name: /^References/}));
            out.abstract = await ensureAbstract(`Abstract of ${title}.`);
            await continueTo('Contributors');
            out.contributors = await snap('walk-05-contributors', {fields: await fieldsRead(page)});
            await continueTo(L.edStep);
            out.editors = await snap('walk-06-editors', {fields: await fieldsRead(page), step: await curText()});
            if (isOPS) {
                out.license = await page.locator('main fieldset').filter({hasText: 'License'}).first().innerText().then((x) => flat(x, 600)).catch(() => null);
                out.relation = await answerRelation();
            }
            out.railAtEditors = await rail();
            await continueTo(await nextStepName());
            await page.locator('.submissionWizard__loadingReview').waitFor({state: 'hidden', timeout: T}).catch(() => {});
            await idle(page);
            out.reviewPanels = (await page.locator('.submissionWizard__reviewPanel h3').allInnerTexts().catch(() => [])).map((x) => flat(x, 80));
            out.reviewFilesPanel = flat(await page.locator('.submissionWizard__reviewPanel').first().innerText().catch(() => null), 400);
            out.review = await snap('walk-07-review', {panels: out.reviewPanels, filesPanel: out.reviewFilesPanel, step: await curText()});
            out.submit = await submitNow('walk-08');
            await sleep(5000);
            out.mail = await mailTo(`${t}au@mail.test`);
            fact('walk', out);
            log('walk', JSON.stringify({rail: out.rail, details: out.details.axHeadings, galley: out.galley && {completed: out.galley.completed, win: out.galley.windowFirst}, panels: out.reviewPanels, confirm: out.submit.confirmText, mail: out.mail}).slice(0, 3000));
            await signOut(page).catch(() => {});
        });

        // ============================================================== details (the axis: off / request / require / everything)
        if (on('details')) await sect('details', async () => {
            const out = {};
            const variants = [
                ['min', {keywords: 'off', citations: 'off', funders: 'off'}],
                ['req', {citations: 'require'}],
                ['all', {keywords: 'request', plainLanguageSummary: 'request', citations: 'request', dataCitations: 'request', dataAvailability: 'request', fundingStatement: 'request', funders: 'request'}],
            ];
            for (const [k, metadata] of variants) {
                const o = {metadata};
                const t = tag(`u21i1${k[0]}`);
                const extra = {users: [U(t, 'au', ['author'], 'Ada', 'Author')], metadata};
                if (k === 'all' && !isOPS) extra.review = {reviewerSuggestionEnabled: true};
                let ctx;
                try { ctx = await newContext(t, `details ${k}`, extra); } catch (e) {
                    o.contextError = flat(e.message, 600);
                    out[k] = o; fact('details', {[k]: o}); continue;
                }
                o.ctx = ctx;
                const D = await app.api.createSubmission({tag: `${t}d`, context: ctx, submitter: `${t}au`, title: `I1 details ${k} ${t}`, submitted: false});
                await as(`${t}au`, ctx);
                await gotoWizard(ctx, D.submissionId);
                o.rail = await rail();
                await continueTo('Details');
                await page.locator('.submissionWizard__stepForm').first().waitFor({timeout: 10000}).catch(() => {});
                await sleep(800);
                o.read = await snap(`details-${k}-details`, {fields: await fieldsRead(page), rail: o.rail, metadata});
                if (k === 'all') {
                    // left with something changed and unsaved: a reference typed, then another address at once
                    const box = page.getByRole('textbox', {name: /^References/});
                    if (await box.count()) {
                        const t0 = Date.now();
                        await box.fill(`u21i1 leave ref ${t}`);
                        await page.goto(app.url(`/index.php/${ctx}/dashboard/mySubmissions`));
                        await idle(page).catch(() => {});
                        o.leave = {dialogs: dialogsSince(t0), url: page.url()};
                        await snap(`details-${k}-left`, o.leave);
                        await gotoWizard(ctx, D.submissionId);
                        o.leave.reopenedOn = await curText();
                        if (!/Details\s*$/.test(o.leave.reopenedOn)) await continueToStep('Details').catch(() => {});
                        o.leave.referenceAfter = await page.getByRole('textbox', {name: /^References/}).inputValue().catch(() => null);
                        await snap(`details-${k}-reopened`, o.leave);
                    }
                }
                out[k] = o;
                fact('details', {[k]: o});
                log('details', k, JSON.stringify({rail: o.rail, ax: o.read.axHeadings, fields: o.read.fields}).slice(0, 2000));
            }
            await signOut(page).catch(() => {});
        });

        // ============================================================== galley (OPS: OPS8 and the "Order" mode)
        if (on('galley') && isOPS) await sect('galley', async () => {
            const out = {};
            const t = tag('u21i1g');
            const ctx = await newContext(t, 'galley', {users: [U(t, 'au', ['author'], 'Ada', 'Author')]});
            out.ctx = ctx;
            const G1 = await app.api.createSubmission({tag: `${t}a`, context: ctx, submitter: `${t}au`, title: `I1 galley one ${t}`, submitted: false, galleys: [{label: 'PDF', file: 'preprint.pdf'}]});
            const G2 = await app.api.createSubmission({tag: `${t}b`, context: ctx, submitter: `${t}au`, title: `I1 galley two ${t}`, submitted: false, galleys: [{label: 'PDF', file: 'preprint.pdf'}, {label: 'Poster', file: 'preprint.pdf'}]});
            await as(`${t}au`, ctx);
            // OPS8: a further galley on a draft that had one when the wizard opened
            await gotoWizard(ctx, G1.submissionId);
            await page.locator('[id^="component-grid-preprintgalleys"]').first().waitFor({timeout: T}).catch(() => {});
            out.g1Before = await snap('galley-01-g1-open', {rows: await galleyRowsRead()});
            out.g1Add = await opsAddGalley('Poster', 'galley-02-g1-add');
            await closeUploadWin();
            out.g1RowsAfterClose = await galleyRowsRead();
            await snap('galley-03-g1-closed', {rows: out.g1RowsAfterClose});
            await page.reload();
            await idle(page);
            await page.locator('[id^="component-grid-preprintgalleys"] tr.gridRow').first().waitFor({timeout: T}).catch(() => {});
            out.g1RowsAfterReload = await galleyRowsRead();
            // evidence beside the screen: which galley rows hold a file, and their seq
            try { out.g1Db = sql(app, `select g.label, g.seq, g.submission_file_id from publication_galleys g join publications p on p.publication_id = g.publication_id where p.submission_id = ${G1.submissionId} order by g.galley_id`).split('\n'); } catch (e) { out.g1Db = `error ${flat(e.message, 200)}`; }
            await snap('galley-04-g1-reloaded', {rows: out.g1RowsAfterReload, db: out.g1Db});
            // the order: Order › drag › Done; Order › drag › Cancel ordering
            const P = require(path.join(REPO, 'apps/ops/playwright/pages/SubmissionWizardPages.js'));
            await gotoWizard(ctx, G2.submissionId);
            await page.locator('[id^="component-grid-preprintgalleys"] tr.gridRow').nth(1).waitFor({timeout: T}).catch(() => {});
            out.g2Rows0 = await galleyRowsRead();
            await snap('galley-05-g2-open', {rows: out.g2Rows0});
            await loc(page, 'OPS Upload Files: the galley grid\'s "Order" link', P.galleyOrderLink(page));
            await P.startGalleyOrdering(page);
            out.ordering = {handles: await P.galleyDragHandles(page).count(), done: await P.galleyOrderDoneLink(page).isVisible(), cancel: await P.galleyCancelOrderingLink(page).isVisible()};
            await snap('galley-06-ordering', out.ordering);
            await P.dragGalley(page, 'Poster', 'PDF');
            const resp = await P.finishGalleyOrdering(page);
            out.doneStatus = resp.status();
            out.g2RowsDone = await galleyRowsRead();
            await snap('galley-07-done', {rows: out.g2RowsDone, status: out.doneStatus});
            await page.reload(); await idle(page);
            await page.locator('[id^="component-grid-preprintgalleys"] tr.gridRow').nth(1).waitFor({timeout: T}).catch(() => {});
            out.g2RowsDoneReload = await galleyRowsRead();
            await snap('galley-08-done-reloaded', {rows: out.g2RowsDoneReload});
            await P.startGalleyOrdering(page);
            await P.dragGalley(page, 'PDF', 'Poster');
            out.g2RowsDragged = await galleyRowsRead();
            await P.cancelGalleyOrdering(page);
            out.g2RowsCancel = await galleyRowsRead();
            await snap('galley-09-cancelled', {dragged: out.g2RowsDragged, rows: out.g2RowsCancel});
            await page.reload(); await idle(page);
            await page.locator('[id^="component-grid-preprintgalleys"] tr.gridRow').nth(1).waitFor({timeout: T}).catch(() => {});
            out.g2RowsCancelReload = await galleyRowsRead();
            await snap('galley-10-cancel-reloaded', {rows: out.g2RowsCancelReload});
            fact('galley', out);
            log('galley', JSON.stringify(out).slice(0, 3000));
            await signOut(page).catch(() => {});
        });

        // ============================================================== post (Submit As, the confirmation and complete texts)
        if (on('post')) await sect('post', async () => {
            const out = {};
            const t = tag('u21i1p');
            const ctx = await newContext(t, 'post', {users: [U(t, 'au', ['author'], 'Ada', 'Author'), U(t, 'ma', ['manager', 'author'], 'Mo', 'Managerauthor'), U(t, 'mo', ['sectionEditor'], 'Sid', 'Moderator')]});
            out.ctx = ctx;
            // the Moderator / Section editor / Series editor: what the start form offers (read only)
            await as(`${t}mo`, ctx);
            out.mo = await startSubmission(ctx, null, null, 'post-01-moderator');
            // the manager + Author: Submit As, then a submission as the manager role
            await as(`${t}ma`, ctx);
            const title = `I1 post mgr ${t}`;
            out.ma = await startSubmission(ctx, title, L.mgrRole, 'post-02-manager');
            if (out.ma.submissionId) {
                if (isOPS) out.ma.galley = (await opsAddGalley('PDF', 'post-03-galley')).completed;
                else await uploadOJSOMP();
                await continueTo('Details');
                out.ma.abstract = await ensureAbstract(`Abstract of ${title}.`);
                await continueToStep(L.edStep);
                if (isOPS) out.ma.relation = await answerRelation();
                await continueToStep('Review');
                await page.locator('.submissionWizard__loadingReview').waitFor({state: 'hidden', timeout: T}).catch(() => {});
                await idle(page);
                await snap('post-04-review');
                out.ma.submit = await submitNow('post-05');
                await sleep(5000);
                out.ma.mail = await mailTo(`${t}ma@mail.test`);
            }
            // an Author's submitted submission, opened at its wizard address by the Author, then by the manager
            const S = await app.api.createSubmission({tag: `${t}s`, context: ctx, submitter: `${t}au`, title: `I1 post author ${t}`, submitted: true,
                ...(isOPS ? {galleys: [{label: 'PDF', file: 'preprint.pdf'}]} : {files: [{file: 'article.pdf'}]})});
            out.authorSub = S.submissionId;
            for (const k of ['au', 'ma']) {
                await as(`${t}${k}`, ctx);
                await page.goto(app.url(`/index.php/${ctx}/submission?id=${S.submissionId}`));
                await idle(page);
                out[`view-${k}`] = flat(await page.locator('main').innerText().catch(() => null), 1000);
                await snap(`post-06-view-${k}`, {text: out[`view-${k}`]});
            }
            fact('post', out);
            log('post', JSON.stringify({mo: out.mo.radios, ma: out.ma.radios, picked: out.ma.picked, confirm: out.ma.submit && out.ma.submit.confirmText, mail: out.ma.mail}).slice(0, 3000));
            await signOut(page).catch(() => {});
        });

        // ============================================================== view (who is offered the can-post texts)
        if (on('view')) await sect('view', async () => {
            const out = {};
            const t = tag('u21i1v');
            const ctx = await newContext(t, 'view', {users: [U(t, 'au', ['author'], 'Ada', 'Author'), U(t, 'ma', ['manager'], 'Mo', 'Manager'), U(t, 'mo', ['sectionEditor'], 'Sid', 'Moderator')]});
            out.ctx = ctx;
            const S = await app.api.createSubmission({tag: `${t}s`, context: ctx, submitter: `${t}au`, title: `I1 view ${t}`, submitted: true,
                ...(isOPS ? {galleys: [{label: 'PDF', file: 'preprint.pdf'}]} : {files: [{file: 'article.pdf'}]})});
            out.submissionId = S.submissionId;
            for (const k of ['au', 'ma', 'mo']) {
                await as(`${t}${k}`, ctx);
                await page.goto(app.url(`/index.php/${ctx}/submission?id=${S.submissionId}`));
                await idle(page);
                out[k] = flat(await page.locator('main').innerText().catch(() => null), 1000);
                await snap(`view-${k}`, {text: out[k]});
            }
            // the Moderator (Section/Series editor) assigned to a second one: the text they read there
            const S2 = await app.api.createSubmission({tag: `${t}t`, context: ctx, submitter: `${t}au`, title: `I1 view assigned ${t}`, submitted: true,
                participants: [{username: `${t}mo`, role: 'sectionEditor'}],
                ...(isOPS ? {galleys: [{label: 'PDF', file: 'preprint.pdf'}]} : {files: [{file: 'article.pdf'}]})});
            await as(`${t}mo`, ctx);
            await page.goto(app.url(`/index.php/${ctx}/submission?id=${S2.submissionId}`));
            await idle(page);
            out.moAssigned = flat(await page.locator('main').innerText().catch(() => null), 1000);
            await snap('view-mo-assigned', {text: out.moAssigned, url: page.url()});
            fact('view', out);
            log('view', JSON.stringify(out).slice(0, 2500));
            await signOut(page).catch(() => {});
        });
    } finally {
        await close();
    }
});
