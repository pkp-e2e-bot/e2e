// U58 claim check, chunk S9906 (upstream sync of pkp/pkp-lib#9906 "Thema subject categories", OMP): the
// "Metadata" side tab of Settings › Workflow › "Submission", narrowed to its "Subjects" item and the press's
// "Thema Subjects" option under it. Spec: docs/specs/U58-submission-intake-configuration.md, the "Metadata"
// tab's Fields rows (90–115), Rules 10–12, scenario 3's "Enable subject metadata" lines, scenario 5, register
// OMP3, footnotes e, s, td2.
//
// One entry script, no other script or env part needed beyond the run id:
//
//   PROBE_FEATURE=U58 PROBE_AGENT=ccS9906 PROBE_RUN=r1 node bin/probe.js all shared/playwright/checks/U58/S9906/s9906.js
//   PROBE_FEATURE=U58 PROBE_AGENT=ccS9906 PROBE_RUN=r2 node bin/probe.js all shared/playwright/checks/U58/S9906/s9906.js
//   PHASES=seed,tab,s5,thema,roles,s3,lang,omp3 (default all, in this order; every phase after seed reads the state
//   file `state.json` through outFile(), so a phase run alone needs the same PROBE_RUN as the seed that wrote it)
//
// Scratch contexts per app and run (tag prefix u58s1208; the state file names their paths):
//   T  install defaults, untouched: the tab as it arrives, "Enable subject metadata" ticked unsaved (Thema shown
//      only on a press), then left.
//   S5 scenario 5 driven as written (keywords "Require", untick/re-tick, save, reload, Rule 11, the control).
//   TH {OMP} the "Thema Subjects" option driven: tick, choices, untick/re-tick, each choice saved and reloaded,
//      unticked and saved, "Enable subject metadata" unticked with Thema on (saved, reloaded, re-ticked).
//   R  {OMP} the role levels: the Editor and the Production Editor save Thema; the Series editor and the Author
//      type the address; the Site Administrator reads it.
//   S3 scenario 3's "Another tab of the page and back" with "Enable subject metadata" (and Thema on a press)
//      ticked unsaved, then the page reloaded and left.
//   FR {OMP} English + French; the tab read with the interface in French.
//   O3 {OMP} register OMP3: a press whose only series is inactive; its "Components" list, and the signed-out
//      "Submissions" page before and after "Disable Submissions" is ticked and saved on screen.
// Each context has a manager (mgr); R also an editor (ed), a production editor (pe), a series editor (se) and an
// author (au). `publicknowledge` and the roster are not touched. The stored value is read through the fleet's
// database (press_settings), as ground truth beside the screen. No assertions: the script records, the reader
// judges.
const fs = require('fs');
const {forEachApp, launch, signIn, signOut, switchLanguage, screen, rawKeys, shot, record, loc, note, idle, tag, sql, outFile} =
    require('../../../probe');

const ALL = ['seed', 'tab', 's5', 'thema', 'roles', 's3', 'lang', 'omp3'];
const PHASES = process.env.PHASES ? process.env.PHASES.split(',') : ALL;
const on = (p) => PHASES.includes(p);
const log = (...a) => console.log('[s9906]', new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T = 30_000;
const DENIED = /does not have access to this operation/i;
const THEMA_BOX = 'Enable Thema subject categories';
const SUBJ_BOX = 'Enable subject metadata';

async function snap(page, name, extra = {}) {
    let s;
    try {
        s = await screen(page);
    } catch (e) {
        s = {url: page.url(), title: await page.title().catch(() => null), error: String(e.message).slice(0, 300)};
    }
    Object.assign(s, extra);
    record(name, s);
    await shot(page, name).catch(() => {});
    return s;
}

async function go(page, app, p) {
    const resp = await page.goto(app.url(p)).catch((e) => ({err: e.message}));
    await idle(page);
    return resp && resp.status ? resp.status() : (resp && resp.err) || null;
}

async function openMetadata(page, app, ctx) {
    const status = await go(page, app, `/index.php/${ctx}/management/settings/workflow`);
    await page.locator('[id="submission-button"]').first().click().catch(() => {});
    await idle(page);
    await sleep(500);
    await page.locator('[id="metadata-button"]').first().click().catch(() => {});
    await idle(page);
    await sleep(1200);
    return status;
}

// Every top-level field of the "Metadata" form: heading, help, its inputs (visible ones only count as shown).
async function readMeta(page) {
    return page.locator('[id="metadata"]').evaluate((p) => {
        const all = [...p.querySelectorAll('.pkpFormField')].filter((f) => !f.parentElement.closest('.pkpFormField'));
        return all.map((f) => ({
            legend: ((f.querySelector('legend .align-middle, legend, .pkpFormFieldLabel') || {}).innerText || '').replace(/\s+/g, ' ').trim(),
            help: ((f.querySelector('.pkpFormField__description') || {}).innerText || '').replace(/\s+/g, ' ').trim() || null,
            shown: !!f.offsetParent,
            inputs: [...f.querySelectorAll('input')].filter((i) => !!i.offsetParent).map((i) => ({type: i.type, value: i.value, checked: i.checked,
                label: ((i.closest('label') || {}).innerText || '').replace(/\s+/g, ' ').trim()})),
        }));
    }).catch((e) => [{error: e.message.slice(0, 200)}]);
}
const metaLine = (m) => (m || []).filter((f) => f.shown !== false).map((f) => `${f.legend}: ${(f.inputs || []).map((i) => `${i.type === 'radio' ? '(' : '['}${i.checked ? 'x' : ' '}${i.type === 'radio' ? ')' : ']'}${i.value}`).join(' ')}`).join(' | ');
const fieldOf = (page, boxLabel) => page.locator('[id="metadata"] fieldset.pkpFormField').filter({has: page.getByRole('checkbox', {name: boxLabel, exact: true})}).first();

async function itemState(page, boxLabel) {
    const box = page.locator('[id="metadata"]').getByRole('checkbox', {name: boxLabel, exact: true});
    const n = await box.count();
    if (!n) return {present: false};
    const visible = await box.first().isVisible().catch(() => false);
    const radios = await fieldOf(page, boxLabel).locator('input[type=radio]').evaluateAll((els) => els.filter((e) => !!e.offsetParent)
        .map((e) => ({value: e.value, checked: e.checked, label: ((e.closest('label') || {}).innerText || '').trim()}))).catch(() => []);
    return {present: true, visible, box: await box.first().isChecked().catch(() => null), radios};
}
const picked = (s) => (s && s.radios ? (s.radios.find((r) => r.checked) || {}).label || null : null);

async function saveMeta(page, name) {
    const form = page.locator('[id="metadata"] form').first();
    const save = form.getByRole('button', {name: 'Save', exact: true});
    const out = {bodies: [], statuses: [], notices: []};
    const onReq = (r) => {
        if (/\/api\/v1\/contexts\//.test(r.url()) && r.method() !== 'GET') out.bodies.push({method: r.method(), override: r.headers()['x-http-method-override'] || null, body: (r.postData() || '').slice(0, 3000)});
    };
    const onResp = (r) => {
        if (/\/api\/v1\/contexts\//.test(r.url()) && r.request().method() !== 'GET') out.responseStatus = r.status();
    };
    page.on('request', onReq);
    page.on('response', onResp);
    // an earlier save's "Saved" stays about five seconds: wait it out, or this save reads the old one
    for (let i = 0; i < 60 && (await page.locator('.pkpFormPage__status').filter({hasText: 'Saved'}).count().catch(() => 0)); i++) await sleep(150);
    out.saveEnabled = await save.isEnabled({timeout: 10_000}).catch(() => 'err');
    await save.click({timeout: 10_000}).catch((e) => { out.clickError = e.message.slice(0, 120); });
    const start = Date.now();
    while (Date.now() - start < 12_000) {
        for (const t of (await page.locator('[role="status"], .pkpFormPage__status').allInnerTexts().catch(() => [])).map((x) => x.trim()).filter(Boolean)) if (!out.statuses.includes(t)) out.statuses.push(t);
        if (out.statuses.includes('Saved')) break;
        await sleep(150);
    }
    out.notices = (await page.locator('.app__notifications .pkpNotification').allInnerTexts().catch(() => [])).map((t) => t.trim());
    out.fieldErrors = await form.locator('.pkpFieldError, .pkpFormField__error').allInnerTexts().catch(() => []);
    page.off('request', onReq);
    page.off('response', onResp);
    out.thema = ((out.bodies[0] || {}).body.match(/(?:^|&)thema=([^&]*)/) || [])[1] ?? null;
    out.subjects = ((out.bodies[0] || {}).body.match(/(?:^|&)subjects=([^&]*)/) || [])[1] ?? null;
    record(name, out);
    log(name, JSON.stringify({saveEnabled: out.saveEnabled, statuses: out.statuses, status: out.responseStatus, subjects: out.subjects, thema: out.thema, notices: out.notices, fieldErrors: out.fieldErrors}));
    return out;
}

function stored(app, ctxPath, names) {
    const {table, id, settings} = app.contextTables;
    const q = `select s.setting_name, coalesce(s.setting_value,'<null>') from ${settings} s join ${table} c on c.${id}=s.${id} where c.path='${ctxPath}' and s.setting_name in (${names.map((n) => `'${n}'`).join(',')}) order by 1`;
    try {
        const out = sql(app, q);
        const o = Object.fromEntries(names.map((n) => [n, '<no row>']));
        for (const line of out.split('\n').filter(Boolean)) { const [k, v] = line.split('|'); o[k] = v; }
        return o;
    } catch (e) {
        return {error: e.message.slice(0, 200)};
    }
}

async function readNavSettings(page) {
    const nav = page.getByRole('navigation', {name: 'Site Navigation'});
    if (!(await nav.count().catch(() => 0))) return {present: false};
    const text = (await nav.innerText().catch(() => '')).replace(/\s+/g, ' ');
    const hasSettings = await nav.getByRole('button', {name: 'Settings'}).count().catch(() => 0);
    return {present: true, settingsGroup: hasSettings > 0, text: text.slice(0, 400)};
}

forEachApp(async (app) => {
    const isOmp = app.name === 'omp';
    const sf = outFile('state.json');
    const st = fs.existsSync(sf) ? JSON.parse(fs.readFileSync(sf, 'utf8')) : {};
    const saveSt = () => fs.writeFileSync(sf, JSON.stringify(st, null, 2));
    const res = {};
    const done = (k, v) => { res[k] = v; record('result', {[k]: v}, {merge: true}); };

    if (on('seed')) {
        const mk = async (key, prefix, {roles = false, extra = {}} = {}) => {
            if (st[key]) return; // made by an earlier seed of this run
            const t = tag(prefix);
            const users = [{username: `${t}mgr`, roles: ['manager'], givenName: 'Mira', familyName: 'Manager'}];
            if (roles) {
                if (app.name !== 'ops') {
                    users.push({username: `${t}ed`, roles: ['editor'], givenName: 'Eda', familyName: 'Editor'});
                    users.push({username: `${t}pe`, roles: ['productionEditor'], givenName: 'Pia', familyName: 'Production'});
                }
                users.push({username: `${t}se`, roles: ['sectionEditor'], givenName: 'Sam', familyName: 'Series'});
                users.push({username: `${t}au`, roles: ['author'], givenName: 'Ava', familyName: 'Author'});
            }
            await app.api.createContext({tag: t, users, ...extra});
            st[key] = {path: t};
            saveSt();
            log('seeded', key, t);
        };
        await mk('T', 'u58s1208t');
        await mk('S5', 'u58s1208f');
        await mk('S3', 'u58s1208s');
        if (isOmp) {
            await mk('O3', 'u58s1208o', {extra: {series: [{path: 'closed', title: 'Closed Series', isInactive: true}]}});
            await mk('TH', 'u58s1208h');
            await mk('R', 'u58s1208r', {roles: true});
            await mk('FR', 'u58s1208l', {extra: {context: {supportedLocales: ['en', 'fr_CA']}}});
        }
        record('seed', st);
    }

    const {page, close} = await launch(app);
    const dialogs = [];
    page.on('dialog', async (d) => { dialogs.push({type: d.type(), message: d.message(), url: page.url()}); await d.accept().catch(() => {}); });
    try {
        // ── tab: the tab as a new context has it; "Enable subject metadata" ticked unsaved; Thema shown on a press only ──
        if (on('tab')) {
            const ctx = st.T.path;
            const o = {};
            await signIn(page, `${ctx}mgr`, {contextPath: ctx});
            await openMetadata(page, app, ctx);
            await snap(page, 'tab-01-new');
            o.fields = await readMeta(page);
            o.line = metaLine(o.fields);
            o.themaText = /Thema/.test(await page.locator('[id="metadata"]').innerText().catch(() => ''));
            o.subjects = await itemState(page, SUBJ_BOX);
            o.thema = await itemState(page, THEMA_BOX);
            o.stored = stored(app, ctx, ['subjects', 'thema']);
            const subj = page.locator('[id="metadata"]').getByRole('checkbox', {name: SUBJ_BOX, exact: true});
            await loc(page, 'Metadata: "Enable subject metadata" box', subj);
            await subj.check({timeout: T});
            await sleep(500);
            await snap(page, 'tab-02-subjects-ticked');
            o.afterTick = {fields: metaLine(await readMeta(page)), subjects: await itemState(page, SUBJ_BOX), thema: await itemState(page, THEMA_BOX),
                themaText: /Thema/.test(await page.locator('[id="metadata"]').innerText().catch(() => ''))};
            if (isOmp) {
                const tb = page.locator('[id="metadata"]').getByRole('checkbox', {name: THEMA_BOX, exact: true});
                await loc(page, 'Metadata: "Enable Thema subject categories" box (press)', tb);
                const f = (await readMeta(page)).find((x) => /Thema/.test(x.legend));
                o.themaField = f || null;
                o.themaPosition = (await readMeta(page)).filter((x) => x.shown).map((x) => x.legend);
            }
            // leave the tab with the tick unsaved
            const d0 = dialogs.length;
            await go(page, app, `/index.php/${ctx}/management/settings/context`);
            await sleep(2000);
            o.leaveDialogs = dialogs.slice(d0);
            await openMetadata(page, app, ctx);
            o.afterLeave = {subjects: await itemState(page, SUBJ_BOX), thema: await itemState(page, THEMA_BOX), stored: stored(app, ctx, ['subjects', 'thema'])};
            await snap(page, 'tab-03-after-leave');
            await signOut(page);
            done('tab', o);
            if (process.env.PROBE_RUN === 'r1') {
                note(`[${app.name}] Metadata tab: "Enable subject metadata" ticked (unsaved) ${o.afterTick.themaText ? 'shows "Thema Subjects" right under "Subjects" (box getByRole(checkbox, {name: "Enable Thema subject categories", exact}), choices getByRole(radio) "Allow free-text subjects alongside Thema subject categories." / "Only allow Thema subject categories.")' : 'shows no Thema item (control)'}; the field is unmounted, not hidden, while subjects is unticked (count 0).`);
            }
            log('tab', JSON.stringify({line: o.line, themaText: o.themaText, afterTick: o.afterTick.fields, thema: o.afterTick.thema, leave: o.leaveDialogs, afterLeave: o.afterLeave}));
        }

        // ── s5: scenario 5 as written ──
        if (on('s5')) {
            const ctx = st.S5.path;
            const o = {};
            const P = page.locator('[id="metadata"]');
            await signIn(page, `${ctx}mgr`, {contextPath: ctx});
            await openMetadata(page, app, ctx);
            await snap(page, 's5-01-tab');
            o.tab = {keywords: await itemState(page, 'Enable keyword metadata'), subjects: await itemState(page, SUBJ_BOX), type: await itemState(page, 'Enable type metadata'), thema: await itemState(page, THEMA_BOX)};
            await P.getByRole('checkbox', {name: SUBJ_BOX, exact: true}).check({timeout: T});
            await sleep(400);
            o.ticked = {subjects: await itemState(page, SUBJ_BOX), thema: await itemState(page, THEMA_BOX)};
            await snap(page, 's5-02-subjects-ticked');
            await P.getByRole('radio', {name: 'Require the author to suggest keywords before accepting their submission.', exact: true}).check({timeout: T});
            o.kwRequire = await itemState(page, 'Enable keyword metadata');
            await P.getByRole('checkbox', {name: 'Enable keyword metadata', exact: true}).uncheck({timeout: T});
            await sleep(400);
            o.kwUntick = await itemState(page, 'Enable keyword metadata');
            await P.getByRole('checkbox', {name: 'Enable keyword metadata', exact: true}).check({timeout: T});
            await sleep(400);
            o.kwRetick = await itemState(page, 'Enable keyword metadata');
            await snap(page, 's5-03-keywords-reticked');
            await P.getByRole('radio', {name: 'Require the author to suggest keywords before accepting their submission.', exact: true}).check({timeout: T});
            o.save = await saveMeta(page, 's5-04-save');
            o.samePage = {subjects: await itemState(page, SUBJ_BOX), keywords: await itemState(page, 'Enable keyword metadata'), thema: await itemState(page, THEMA_BOX)};
            await page.reload();
            await idle(page);
            await sleep(1500);
            o.afterReloadSelected = await page.locator('[role="tabpanel"]:visible [role="tab"][aria-selected="true"]').allInnerTexts().catch(() => []);
            o.afterReloadUrl = page.url();
            await snap(page, 's5-05-after-reload');
            o.afterReload = {subjects: await itemState(page, SUBJ_BOX), keywords: await itemState(page, 'Enable keyword metadata'), thema: await itemState(page, THEMA_BOX), coverage: await itemState(page, 'Enable coverage metadata')};
            // Rule 11
            o.rule11 = {};
            for (const [parent, child] of [['Enable references metadata', /references structuring and metadata lookup/], ['Enable funder metadata', /Grant ID validation/]]) {
                const pb = P.getByRole('checkbox', {name: parent, exact: true});
                const cb = P.getByRole('checkbox', {name: child});
                const r = {childBefore: await cb.count()};
                await pb.uncheck({timeout: T});
                await sleep(400);
                r.childAfterUntick = await cb.count();
                await pb.check({timeout: T});
                await sleep(400);
                r.childAfterRetick = await cb.count();
                o.rule11[parent] = r;
            }
            o.stored = stored(app, ctx, ['subjects', 'keywords', 'thema', 'coverage']);
            await signOut(page);
            done('s5', o);
            log('s5', JSON.stringify({tab: {kw: picked(o.tab.keywords), subj: o.tab.subjects, type: picked(o.tab.type), thema: o.tab.thema.present}, ticked: o.ticked, kwUntick: o.kwUntick.radios.length, kwRetick: picked(o.kwRetick), save: o.save.statuses, afterReload: {sel: o.afterReloadSelected, url: o.afterReloadUrl, subj: picked(o.afterReload.subjects), kw: picked(o.afterReload.keywords), thema: o.afterReload.thema, cov: o.afterReload.coverage.box}, rule11: o.rule11, stored: o.stored}));
        }

        // ── thema: the press's "Thema Subjects" option at both ends ──
        if (on('thema') && isOmp) {
            const ctx = st.TH.path;
            const o = {};
            const P = page.locator('[id="metadata"]');
            const subj = P.getByRole('checkbox', {name: SUBJ_BOX, exact: true});
            const tb = P.getByRole('checkbox', {name: THEMA_BOX, exact: true});
            const free = P.getByRole('radio', {name: 'Allow free-text subjects alongside Thema subject categories.', exact: true});
            const only = P.getByRole('radio', {name: 'Only allow Thema subject categories.', exact: true});
            const both = async () => ({subjects: await itemState(page, SUBJ_BOX), thema: await itemState(page, THEMA_BOX)});
            await signIn(page, `${ctx}mgr`, {contextPath: ctx});
            await openMetadata(page, app, ctx);
            o.s0 = {...(await both()), stored: stored(app, ctx, ['subjects', 'thema'])};
            await snap(page, 'th-01-default');
            await subj.check({timeout: T});
            await sleep(400);
            o.s1SubjTicked = await both();
            await snap(page, 'th-02-subjects-ticked');
            await tb.check({timeout: T});
            await sleep(400);
            o.s2ThemaTicked = await both();
            await snap(page, 'th-03-thema-ticked');
            await loc(page, 'Metadata: Thema "Only allow Thema subject categories." choice', only);
            await loc(page, 'Metadata: Thema "Allow free-text subjects…" choice', free);
            await only.check({timeout: T});
            o.s3Only = await both();
            await tb.uncheck({timeout: T});
            await sleep(400);
            o.s4ThemaUnticked = await both();
            await snap(page, 'th-04-thema-unticked');
            await tb.check({timeout: T});
            await sleep(400);
            o.s5ThemaReticked = await both();
            await snap(page, 'th-05-thema-reticked');
            // "Only allow" saved: the same page, a reload, the database
            await only.check({timeout: T});
            o.saveOnly = await saveMeta(page, 'th-06-save-only');
            o.saveOnlySame = await both();
            await page.reload(); await idle(page); await sleep(1200);
            await page.locator('[id="metadata-button"]').first().click().catch(() => {}); await idle(page); await sleep(800);
            o.saveOnlyReload = {...(await both()), stored: stored(app, ctx, ['subjects', 'thema'])};
            await snap(page, 'th-07-only-reloaded');
            // "Allow free-text" saved
            await free.check({timeout: T});
            o.saveFree = await saveMeta(page, 'th-08-save-free');
            o.saveFreeSame = await both();
            await openMetadata(page, app, ctx);
            o.saveFreeReload = {...(await both()), stored: stored(app, ctx, ['subjects', 'thema'])};
            await snap(page, 'th-09-free-reloaded');
            // Thema unticked and saved
            await tb.uncheck({timeout: T});
            await sleep(300);
            o.saveOff = await saveMeta(page, 'th-10-save-off');
            await openMetadata(page, app, ctx);
            o.saveOffReload = {...(await both()), stored: stored(app, ctx, ['subjects', 'thema'])};
            await snap(page, 'th-11-off-reloaded');
            // Thema on ("Only allow"), then "Enable subject metadata" unticked: same page, saved, reloaded, re-ticked
            await tb.check({timeout: T}); await sleep(300);
            await only.check({timeout: T});
            o.saveOnly2 = await saveMeta(page, 'th-12-save-only-again');
            await subj.uncheck({timeout: T});
            await sleep(400);
            o.subjUntickSame = await both();
            await snap(page, 'th-13-subjects-unticked');
            await subj.check({timeout: T});
            await sleep(400);
            o.subjRetickUnsaved = await both();
            await snap(page, 'th-14-subjects-reticked-unsaved');
            await subj.uncheck({timeout: T});
            await sleep(400);
            o.saveSubjOff = await saveMeta(page, 'th-15-save-subjects-off');
            o.saveSubjOffSame = await both();
            await openMetadata(page, app, ctx);
            o.subjOffReload = {...(await both()), stored: stored(app, ctx, ['subjects', 'thema']), text: /Thema/.test(await P.innerText().catch(() => ''))};
            await snap(page, 'th-16-subjects-off-reloaded');
            await subj.check({timeout: T});
            await sleep(400);
            o.subjOnAfterReload = await both();
            await snap(page, 'th-17-subjects-reticked-after-reload');
            o.saveSubjOn = await saveMeta(page, 'th-18-save-subjects-on');
            await openMetadata(page, app, ctx);
            o.subjOnReload = {...(await both()), stored: stored(app, ctx, ['subjects', 'thema'])};
            await snap(page, 'th-19-subjects-on-reloaded');
            // Thema left ticked unsaved: the page left
            await tb.uncheck({timeout: T}); await sleep(300);
            const d0 = dialogs.length;
            await go(page, app, `/index.php/${ctx}/management/settings/context`);
            await sleep(2000);
            o.leaveDialogs = dialogs.slice(d0);
            await openMetadata(page, app, ctx);
            o.afterLeave = {...(await both()), stored: stored(app, ctx, ['subjects', 'thema'])};
            await signOut(page);
            done('thema', o);
            const pk = (s) => ({subj: s.subjects && s.subjects.box, subjPick: picked(s.subjects), thema: s.thema && (s.thema.present ? (s.thema.visible ? s.thema.box : 'hidden') : 'absent'), themaPick: picked(s.thema), themaChoices: s.thema && s.thema.radios ? s.thema.radios.map((r) => r.label) : null, stored: s.stored});
            log('thema', JSON.stringify({s0: pk(o.s0), s1: pk(o.s1SubjTicked), s2: pk(o.s2ThemaTicked), s3: pk(o.s3Only), s4: pk(o.s4ThemaUnticked), s5: pk(o.s5ThemaReticked)}));
            log('thema', JSON.stringify({only: [o.saveOnly.statuses, o.saveOnly.thema, pk(o.saveOnlySame), pk(o.saveOnlyReload)], free: [o.saveFree.statuses, o.saveFree.thema, pk(o.saveFreeSame), pk(o.saveFreeReload)], off: [o.saveOff.statuses, o.saveOff.thema, pk(o.saveOffReload)]}));
            log('thema', JSON.stringify({only2: o.saveOnly2.thema, subjUntickSame: pk(o.subjUntickSame), subjRetickUnsaved: pk(o.subjRetickUnsaved), saveSubjOff: [o.saveSubjOff.statuses, o.saveSubjOff.subjects, o.saveSubjOff.thema], subjOffReload: pk(o.subjOffReload), subjOnAfterReload: pk(o.subjOnAfterReload), saveSubjOn: [o.saveSubjOn.subjects, o.saveSubjOn.thema], subjOnReload: pk(o.subjOnReload), leave: o.leaveDialogs, afterLeave: pk(o.afterLeave)}));
        }

        // ── roles: who reaches and saves the option (a press) ──
        if (on('roles') && isOmp) {
            const ctx = st.R.path;
            const o = {};
            const P = page.locator('[id="metadata"]');
            for (const [k, user] of [['editor', `${ctx}ed`], ['productionEditor', `${ctx}pe`]]) {
                const r = {};
                await signIn(page, user, {contextPath: ctx});
                await go(page, app, `/index.php/${ctx}/dashboard/editorial`);
                r.nav = await readNavSettings(page);
                r.status = await openMetadata(page, app, ctx);
                await snap(page, `ro-${k}-01-metadata`);
                r.denied = DENIED.test(await page.locator('body').innerText().catch(() => ''));
                await P.getByRole('checkbox', {name: SUBJ_BOX, exact: true}).check({timeout: T}).catch((e) => { r.err = e.message.slice(0, 120); });
                await sleep(300);
                const tb = P.getByRole('checkbox', {name: THEMA_BOX, exact: true});
                if (k === 'editor') {
                    await tb.check({timeout: T}).catch((e) => { r.err = e.message.slice(0, 120); });
                    await sleep(300);
                    await P.getByRole('radio', {name: 'Only allow Thema subject categories.', exact: true}).check({timeout: T}).catch((e) => { r.err = e.message.slice(0, 120); });
                } else {
                    await P.getByRole('radio', {name: 'Allow free-text subjects alongside Thema subject categories.', exact: true}).check({timeout: T}).catch((e) => { r.err = e.message.slice(0, 120); });
                }
                r.thema = await itemState(page, THEMA_BOX);
                r.save = await saveMeta(page, `ro-${k}-02-save`);
                await openMetadata(page, app, ctx);
                r.reload = {thema: await itemState(page, THEMA_BOX), stored: stored(app, ctx, ['subjects', 'thema'])};
                await snap(page, `ro-${k}-03-reloaded`);
                await signOut(page);
                o[k] = r;
            }
            for (const [k, user] of [['seriesEditor', `${ctx}se`], ['author', `${ctx}au`]]) {
                const r = {};
                await signIn(page, user, {contextPath: ctx});
                await go(page, app, `/index.php/${ctx}/dashboard/editorial`);
                r.nav = await readNavSettings(page);
                r.status = await go(page, app, `/index.php/${ctx}/management/settings/workflow#submission/metadata`);
                await sleep(800);
                const s = await snap(page, `ro-${k}-01-typed-address`);
                r.url = s.url;
                r.denied = DENIED.test(await page.locator('body').innerText().catch(() => ''));
                r.themaOnPage = await page.getByRole('checkbox', {name: THEMA_BOX}).count();
                await signOut(page);
                o[k] = r;
            }
            {
                const r = {};
                await signIn(page, 'admin', {contextPath: ctx});
                r.status = await openMetadata(page, app, ctx);
                await snap(page, 'ro-admin-01-metadata');
                r.thema = await itemState(page, THEMA_BOX);
                r.subjects = await itemState(page, SUBJ_BOX);
                await signOut(page);
                o.admin = r;
            }
            done('roles', o);
            log('roles', JSON.stringify(Object.fromEntries(Object.entries(o).map(([k, r]) => [k, {nav: r.nav && r.nav.settingsGroup, status: r.status, denied: r.denied, url: r.url, thema: r.thema && [r.thema.box, picked(r.thema)], save: r.save && [r.save.statuses, r.save.responseStatus, r.save.thema], reload: r.reload && [r.reload.thema.box, picked(r.reload.thema), r.reload.stored], themaOnPage: r.themaOnPage}]))));
        }

        // ── s3: scenario 3's top-tab round trip with "Enable subject metadata" (and Thema) ticked unsaved ──
        if (on('s3')) {
            const ctx = st.S3.path;
            const o = {};
            const P = page.locator('[id="metadata"]');
            await signIn(page, `${ctx}mgr`, {contextPath: ctx});
            await openMetadata(page, app, ctx);
            o.before = {subjects: await itemState(page, SUBJ_BOX), thema: await itemState(page, THEMA_BOX)};
            await P.getByRole('checkbox', {name: SUBJ_BOX, exact: true}).check({timeout: T});
            await sleep(300);
            if (isOmp) {
                await P.getByRole('checkbox', {name: THEMA_BOX, exact: true}).check({timeout: T});
                await sleep(300);
                await P.getByRole('radio', {name: 'Only allow Thema subject categories.', exact: true}).check({timeout: T});
            }
            o.ticked = {subjects: await itemState(page, SUBJ_BOX), thema: await itemState(page, THEMA_BOX)};
            const other = app.name === 'ops' ? page.locator('[id="library-button"]') : page.locator('[id="review-button"]');
            o.otherTab = await other.first().innerText().catch(() => null);
            await other.first().click({timeout: T});
            await idle(page); await sleep(800);
            o.otherUrl = page.url();
            await page.locator('[id="submission-button"]').first().click({timeout: T});
            await idle(page); await sleep(800);
            o.backUrl = page.url();
            o.backSelected = await page.locator('[role="tabpanel"]:visible [role="tab"][aria-selected="true"]').allInnerTexts().catch(() => []);
            o.back = {subjects: await itemState(page, SUBJ_BOX), thema: await itemState(page, THEMA_BOX)};
            await snap(page, 's3-01-back-on-submission');
            const d0 = dialogs.length;
            await page.reload();
            await idle(page); await sleep(1500);
            o.reloadDialogs = dialogs.slice(d0);
            o.reloadSelected = await page.locator('[role="tab"][aria-selected="true"]').allInnerTexts().catch(() => []);
            await snap(page, 's3-02-reloaded');
            await page.locator('[id="metadata-button"]').first().click({timeout: T});
            await idle(page); await sleep(800);
            o.afterReload = {subjects: await itemState(page, SUBJ_BOX), thema: await itemState(page, THEMA_BOX), stored: stored(app, ctx, ['subjects', 'thema'])};
            await snap(page, 's3-03-metadata-after-reload');
            await signOut(page);
            done('s3', o);
            const pk = (s) => ({subj: s.subjects.box, thema: s.thema.present ? (s.thema.visible ? [s.thema.box, picked(s.thema)] : 'hidden') : 'absent'});
            log('s3', JSON.stringify({before: pk(o.before), ticked: pk(o.ticked), otherTab: o.otherTab, otherUrl: o.otherUrl, backUrl: o.backUrl, backSelected: o.backSelected, back: pk(o.back), reloadDialogs: o.reloadDialogs, reloadSelected: o.reloadSelected, afterReload: pk(o.afterReload), stored: o.afterReload.stored}));
        }

        // ── lang: the option with the interface in French (a press) ──
        if (on('lang') && isOmp) {
            const ctx = st.FR.path;
            const o = {};
            await signIn(page, `${ctx}mgr`, {contextPath: ctx});
            await go(page, app, `/index.php/${ctx}/dashboard/editorial`);
            await switchLanguage(page, 'fr_CA').catch((e) => { o.switchErr = e.message.slice(0, 150); });
            await go(page, app, `/index.php/${ctx}/fr_CA/management/settings/workflow`);
            await page.locator('[id="submission-button"]').first().click().catch(() => {});
            await idle(page); await sleep(400);
            await page.locator('[id="metadata-button"]').first().click().catch(() => {});
            await idle(page); await sleep(1000);
            // the French labels differ: reach each box through its field's description id
            const box = page.locator('[id="metadata"] fieldset.pkpFormField:has([id="metadataSettings-subjects-description"]) input[type="checkbox"]');
            o.subjBoxCount = await box.count();
            await box.first().check({timeout: T}).catch((e) => { o.err = e.message.slice(0, 120); });
            await sleep(400);
            const tbx = page.locator('[id="metadata"] fieldset.pkpFormField:has([id="metadataSettings-thema-description"]) input[type="checkbox"]');
            o.themaBoxCount = await tbx.count();
            await tbx.first().check({timeout: T}).catch((e) => { o.err2 = e.message.slice(0, 120); });
            await sleep(400);
            await snap(page, 'fr-01-metadata-thema');
            const f = (await readMeta(page)).filter((x) => x.shown);
            const i = f.findIndex((x) => (x.inputs || []).some((n) => n.label && /thema/i.test(n.label)) || /thema/i.test(x.legend));
            o.fields = i < 0 ? f.slice(1, 4) : f.slice(Math.max(0, i - 1), i + 2);
            o.rawKeys = await rawKeys(page, {scope: '[id="metadata"]'}).catch((e) => ({err: e.message.slice(0, 120)}));
            o.url = page.url();
            // back to English for the account
            await go(page, app, `/index.php/${ctx}/dashboard/editorial`);
            await switchLanguage(page, 'en').catch(() => {});
            await signOut(page);
            done('lang', o);
            log('lang', JSON.stringify({url: o.url, themaBoxCount: o.themaBoxCount, err: o.err || o.err2 || o.switchErr, fields: o.fields, rawKeys: o.rawKeys}).slice(0, 3000));
        }
        // ── omp3: register OMP3 on a press: components, and the "Submissions" page's not-accepting sentence ──
        if (on('omp3') && isOmp) {
            if (!st.O3) throw new Error('omp3 needs the seed phase of a run that made O3');
            const ctx = st.O3.path;
            const o = {};
            await signIn(page, `${ctx}mgr`, {contextPath: ctx});
            await go(page, app, `/index.php/${ctx}/management/settings/workflow`);
            await page.locator('[id="submission-button"]').first().click().catch(() => {});
            await idle(page); await sleep(400);
            await page.locator('[id="components-button"]').first().click().catch(() => {});
            await idle(page); await sleep(1500);
            await snap(page, 'o3-01-components');
            const grid = page.locator('[id="components"]');
            o.title = (await grid.locator('h4, .pkp_controllers_grid .header h4, .header').first().innerText().catch(() => '')).trim();
            o.rows = (await grid.locator('tr.gridRow td:first-child').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim());
            await signOut(page);
            const sub = async (name) => {
                await go(page, app, `/index.php/${ctx}/about/submissions`);
                const s = await snap(page, name);
                const t = (s.text && s.text.main) || '';
                return {notAccepting: /This press is not accepting submissions at this time\./.test(t), seriesName: /Closed Series/.test(t), head: t.slice(0, 400)};
            };
            o.before = await sub('o3-02-submissions-open');
            await signIn(page, `${ctx}mgr`, {contextPath: ctx});
            await go(page, app, `/index.php/${ctx}/management/settings/workflow`);
            await page.locator('[id="submission-button"]').first().click().catch(() => {});
            await idle(page); await sleep(400);
            await page.locator('[id="disableSubmissions-button"]').first().click().catch(() => {});
            await idle(page); await sleep(800);
            await page.locator('[id="disableSubmissions"]').getByRole('checkbox', {name: 'Disable Submissions', exact: true}).check({timeout: T});
            const form = page.locator('[id="disableSubmissions"] form').first();
            await form.getByRole('button', {name: 'Save', exact: true}).click({timeout: T});
            await page.locator('[id="disableSubmissions"] .pkpFormPage__status').filter({hasText: 'Saved'}).first().waitFor({timeout: 15_000}).catch(() => { o.saveUnseen = true; });
            await signOut(page);
            o.after = await sub('o3-03-submissions-disabled');
            o.stored = stored(app, ctx, ['disableSubmissions', 'type', 'thema']);
            done('omp3', o);
            log('omp3', JSON.stringify(o).slice(0, 2500));
        }
        done('dialogs', dialogs);
    } finally {
        await close();
    }
});
