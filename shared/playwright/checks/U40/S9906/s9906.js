// U40 claim check, chunk S9906 (upstream sync of pkp/pkp-lib#9906 "Thema subject categories", OMP): the term
// list "Subjects" on a press, with the press's "Thema Subjects" option off, at "Allow free-text subjects alongside
// Thema subject categories." and at "Only allow Thema subject categories."; OJS and OPS as read-only controls.
// Spec: docs/specs/U40-publication-metadata.md, the Fields row "Keywords, Subjects, Disciplines, Supporting
// Agencies", Rule 6, Rule 7 (7a, 7b), scenario 2's term-typing bullets, footnote e.
//
// One entry script, no other script; every phase after seed reads the state file `state.json` through outFile(),
// so a phase run alone needs the same PROBE_RUN as the seed that wrote it:
//
//   PROBE_NOTES_FEATURE=U40 PROBE_FEATURE=U40 PROBE_AGENT=ccS9906 PROBE_RUN=r1 node bin/probe.js all shared/playwright/checks/U40/S9906/s9906.js
//   PROBE_NOTES_FEATURE=U40 PROBE_FEATURE=U40 PROBE_AGENT=ccS9906 PROBE_RUN=r2 node bin/probe.js all shared/playwright/checks/U40/S9906/s9906.js
//   PHASES=seed,off,allow,only,rule6,later (default all, in this order; later: the press back at "Allow …", U published
//   in a second window while W's page stays open, and "tidal" typed again there without a reload). OJS and OPS run seed and off only (their "off"
//   is the control: no Thema option on the tab, the same reads and the wizard as the Author).
//
// Scratch contexts per app and run (tag prefix u40s1208): C (English + French, keywords and subjects at "Ask the
// author", a manager `<C>mgr` and an author `<C>au`) and X (the other context, a published "tidal bores").
// In C: P published (keywords "tidal mixing"; subjects "tidal mixing", "Adventure tales", on a press also the Thema
// category NH "History"; French subject "marée haute"), U submitted unpublished ("tidal pools"), W submitted (the
// one the manager edits on the workflow's "Metadata" page), V submitted (the full-name probes), D a draft of the
// author's with a file (the wizard). The press's Thema option is set on Settings › Workflow › "Submission" ›
// "Metadata" by the manager, on the screen. `publicknowledge` and the roster are not touched. Stored subjects are
// read from the fleet's database (controlled vocab rows) as ground truth beside the screen. No assertions.
const fs = require('fs');
const {forEachApp, launch, signIn, screen, shot, record, loc, note, idle, tag, sql, outFile} = require('../../../probe');
const {termSuggestionsApplied} = require('../../../support/term-suggestions.js');

const ALL = ['seed', 'off', 'allow', 'only', 'rule6', 'later'];
const PHASES = process.env.PHASES ? process.env.PHASES.split(',') : ALL;
const on = (p) => PHASES.includes(p);
const log = (...a) => console.log('[u40s9906]', new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T = 30_000;
const THEMA_BOX = 'Enable Thema subject categories';
const SUBJ_BOX = 'Enable subject metadata';
const ALLOW = 'Allow free-text subjects alongside Thema subject categories.';
const ONLY = 'Only allow Thema subject categories.';

const wf = (page) => page.locator('[role="dialog"]:visible').first();
const fieldOf = (box) => box.locator('xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " pkpFormField ")][1]');
const flat = (s) => String(s || '').replace(/\s+/g, ' ').trim();

async function snap(page, name, extra = {}) {
    let s;
    try {
        s = await screen(page);
    } catch (e) {
        s = {url: page.url(), error: String(e.message).slice(0, 300)};
    }
    Object.assign(s, extra);
    record(name, s);
    await shot(page, name).catch(() => {});
    return s;
}

/** Every vocabs answer the page receives, with its body (the run record keeps no bodies). */
function captureVocabs(page) {
    const calls = [];
    page.on('response', async (r) => {
        if (!/\/vocabs(\?|$)/.test(r.url())) return;
        let body = null;
        try { body = await r.text(); } catch (e) { body = null; }
        let n = null;
        try { n = JSON.parse(body).length; } catch (e) { /* not JSON */ }
        calls.push({url: r.url().replace(/^.*\/api\/v1\//, ''), status: r.status(), count: n, head: body ? body.slice(0, 600) : null});
    });
    return calls;
}

function storedSubjects(app, pubId, symbolic = 'submissionSubject') {
    try {
        const out = sql(app, `select e.controlled_vocab_entry_id, e.seq, s.locale, s.setting_name, s.setting_value from controlled_vocabs v join controlled_vocab_entries e on e.controlled_vocab_id=v.controlled_vocab_id join controlled_vocab_entry_settings s on s.controlled_vocab_entry_id=e.controlled_vocab_entry_id where v.symbolic='${symbolic}' and v.assoc_id=${Number(pubId)} and v.assoc_type=1048588 order by e.seq, e.controlled_vocab_entry_id, s.setting_name`);
        const entries = [];
        let cur = null;
        for (const line of out.split('\n').filter(Boolean)) {
            const [eid, seq, locale, k, v] = line.split('|');
            if (!cur || cur.eid !== eid) { cur = {eid, seq}; entries.push(cur); }
            cur[k] = k === 'name' ? `${locale}:${v}` : v;
        }
        return entries.map((e) => [`#${e.seq}`, e.name, e.identifier, e.source].filter(Boolean).join(' | '));
    } catch (e) {
        return {error: e.message.slice(0, 200)};
    }
}

function contextSetting(app, ctxPath, names) {
    const {table, id, settings} = app.contextTables;
    try {
        const out = sql(app, `select s.setting_name, coalesce(s.setting_value,'<null>') from ${settings} s join ${table} c on c.${id}=s.${id} where c.path='${ctxPath}' and s.setting_name in (${names.map((n) => `'${n}'`).join(',')}) order by 1`);
        const o = Object.fromEntries(names.map((n) => [n, '<no row>']));
        for (const line of out.split('\n').filter(Boolean)) { const [k, v] = line.split('|'); o[k] = v; }
        return o;
    } catch (e) {
        return {error: e.message.slice(0, 200)};
    }
}

async function go(page, app, p) {
    const resp = await page.goto(app.url(p)).catch((e) => ({err: e.message}));
    await idle(page);
    return resp && resp.status ? resp.status() : (resp && resp.err) || null;
}

// ---------------------------------------------------------------- the settings tab (the Given; U58 owns its claims)

async function openTab(page, app, ctx) {
    await go(page, app, `/index.php/${ctx}/management/settings/workflow`);
    await page.locator('[id="submission-button"]').first().click().catch(() => {});
    await idle(page);
    await sleep(400);
    await page.locator('[id="metadata-button"]').first().click().catch(() => {});
    await idle(page);
    await sleep(1000);
    return page.locator('[id="metadata"]');
}

async function tabState(page) {
    const P = page.locator('[id="metadata"]');
    const state = async (label) => {
        const box = P.getByRole('checkbox', {name: label, exact: true});
        if (!(await box.count())) return 'absent';
        return (await box.first().isChecked().catch(() => null)) ? 'ticked' : 'unticked';
    };
    const radio = async (label) => {
        const r = P.getByRole('radio', {name: label, exact: true});
        if (!(await r.count())) return 'absent';
        return (await r.first().isChecked().catch(() => null)) ? 'chosen' : 'not chosen';
    };
    return {subjects: await state(SUBJ_BOX), keywords: await state('Enable keyword metadata'), thema: await state(THEMA_BOX),
        allow: await radio(ALLOW), only: await radio(ONLY), themaText: /Thema Subjects/.test(await P.innerText().catch(() => ''))};
}

async function saveTab(page) {
    const P = page.locator('[id="metadata"]');
    for (let i = 0; i < 60 && (await page.locator('.pkpFormPage__status').filter({hasText: 'Saved'}).count().catch(() => 0)); i++) await sleep(150);
    const resp = page.waitForResponse((r) => /\/api\/v1\/contexts\/\d+/.test(r.url()) && r.request().method() !== 'GET', {timeout: 15_000}).catch(() => null);
    let body = null;
    const onReq = (r) => { if (/\/api\/v1\/contexts\/\d+/.test(r.url()) && r.method() !== 'GET') body = r.postData(); };
    page.on('request', onReq);
    await P.locator('form').first().getByRole('button', {name: 'Save', exact: true}).click({timeout: 10_000}).catch(() => {});
    const r = await resp;
    await page.locator('.pkpFormPage__status').filter({hasText: 'Saved'}).first().waitFor({state: 'visible', timeout: 8_000}).catch(() => {});
    page.off('request', onReq);
    const thema = ((body || '').match(/(?:^|&)thema=([^&]*)/) || [])[1] ?? null;
    const subjects = ((body || '').match(/(?:^|&)subjects=([^&]*)/) || [])[1] ?? null;
    return {status: r ? r.status() : null, posted: {thema, subjects}};
}

/** Set the press's Thema option on the tab as the manager would, then reload and read it back. */
async function setThema(page, app, ctx, mode, name) {
    const P = await openTab(page, app, ctx);
    const before = await tabState(page);
    if (mode === 'allow' || mode === 'only') {
        const tb = P.getByRole('checkbox', {name: THEMA_BOX, exact: true});
        if (!(await tb.isChecked().catch(() => false))) await tb.check({timeout: T});
        await sleep(300);
        const freshTick = await tabState(page);
        if (mode === 'only') await P.getByRole('radio', {name: ONLY, exact: true}).check({timeout: T});
        else await P.getByRole('radio', {name: ALLOW, exact: true}).check({timeout: T});
        const saved = await saveTab(page);
        await openTab(page, app, ctx);
        const after = await snap(page, name, {before, freshTick, saved, reloaded: await tabState(page), stored: contextSetting(app, ctx, ['subjects', 'thema'])});
        log(name, JSON.stringify({before, freshTick, saved, reloaded: after.reloaded, stored: after.stored}));
        return after;
    }
    return null;
}

// ---------------------------------------------------------------- the term field

async function openMetadataPage(page, app, ctx, sub) {
    await go(page, app, `/index.php/${ctx}/dashboard/editorial?workflowSubmissionId=${sub.submissionId}&workflowMenuKey=publication_${sub.publicationId}_metadata`);
    const heading = wf(page).getByRole('heading', {name: /^(Publication|Preprint): Metadata$/i}).first();
    await heading.waitFor({state: 'visible', timeout: 15_000}).catch(() => {});
    const start = Date.now();
    while (Date.now() - start < 20_000 && !(await wf(page).getByRole('button', {name: 'Save', exact: true}).count())) await sleep(250);
    await idle(page);
    await sleep(500);
}

/** The Subjects (or another item's) input for a locale; opens the form's language column when hidden. */
async function termBox(page, form, locale, item = 'subjects') {
    let input = page.locator(`[id="${form}-${item}-control-${locale}"]`);
    if (!(await input.count())) input = page.locator(`[id$="-${item}-control-${locale}"]`).first();
    if (!(await input.isVisible().catch(() => false)) && locale !== 'en') {
        const toggle = page.getByRole('button', {name: /^French|Français/}).first();
        if (await toggle.count()) { await toggle.click().catch(() => {}); await sleep(500); }
    }
    return input;
}

async function chipsOf(box) {
    return fieldOf(box).locator('.pkpAutosuggest__selection').evaluateAll((els) => els.map((e) => {
        const c = e.cloneNode(true);
        c.querySelectorAll('button').forEach((b) => b.remove());
        return c.textContent.replace(/\s+/g, ' ').trim();
    })).catch(() => null);
}

async function optionsOnPage(page) {
    return page.locator('[role="option"]').evaluateAll((els) => els.filter((e) => e.offsetParent !== null).map((e) => e.innerText.trim().split(/\n+/).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' | '))).catch(() => []);
}

/** Type `text` into the box with one input event, wait for the field's own lookup and for the page to apply it. */
async function typeAndSettle(page, box, text) {
    const fetched = page.waitForResponse((r) => {
        try { const u = new URL(r.url()); return u.pathname.endsWith('/vocabs') && u.searchParams.get('term') === text; } catch (e) { return false; }
    }, {timeout: 12_000}).catch(() => null);
    await box.click();
    await box.fill(text);
    const r = await fetched;
    await termSuggestionsApplied(page).catch(() => {});
    await sleep(150);
    return r ? {status: r.status(), url: r.url().replace(/^.*\/api\/v1\//, '')} : null;
}

async function clearBox(page, box) {
    await box.fill('');
    let n = -1;
    for (let i = 0; i < 20; i++) { n = (await optionsOnPage(page)).length; if (!n) break; await sleep(200); }
    return n;
}

/** One read: type, record the list and the screen, then empty the box (nothing added). */
async function readList(page, calls, box, text, name) {
    const from = calls.length;
    const lookup = await typeAndSettle(page, box, text);
    const options = await optionsOnPage(page);
    const s = await snap(page, name, {typed: text, lookup, options, vocabs: calls.slice(from), chips: await chipsOf(box)});
    const left = await clearBox(page, box);
    log(name, JSON.stringify(text), '->', JSON.stringify(options).slice(0, 700), '| answers', JSON.stringify(calls.slice(from).map((c) => c.count)), '| open after clear', left);
    return {options, notices: s.notices, openAfterClear: left};
}

async function enterTerm(page, calls, box, text, name) {
    const from = calls.length;
    await typeAndSettle(page, box, text);
    const options = await optionsOnPage(page);
    const before = await chipsOf(box);
    await box.press('Enter');
    await sleep(600);
    const s = await snap(page, name, {typed: text, options, chipsBefore: before, chipsAfter: await chipsOf(box), inputAfter: await box.inputValue().catch(() => null), vocabs: calls.slice(from)});
    log(name, 'Enter on', JSON.stringify(text), 'options', JSON.stringify(options).slice(0, 300), 'chips', JSON.stringify(s.chipsAfter), 'input', JSON.stringify(s.inputAfter));
    await clearBox(page, box);
    return s;
}

async function pickTerm(page, calls, box, text, optionRe, name) {
    const from = calls.length;
    await typeAndSettle(page, box, text);
    const options = await optionsOnPage(page);
    const opt = page.getByRole('option').filter({hasText: optionRe}).first();
    const found = await opt.isVisible().catch(() => false);
    if (found) await opt.click();
    await sleep(600);
    const s = await snap(page, name, {typed: text, optionRe: String(optionRe), found, options, chipsAfter: await chipsOf(box), inputAfter: await box.inputValue().catch(() => null), vocabs: calls.slice(from)});
    log(name, 'pick', String(optionRe), 'found', found, 'chips', JSON.stringify(s.chipsAfter));
    if (s.inputAfter) await clearBox(page, box);
    return s;
}

async function removeChip(page, box, label, name) {
    const btn = fieldOf(box).getByRole('button', {name: `Remove ${label}`, exact: true}).first();
    const had = await btn.count();
    if (had) await btn.click();
    await sleep(400);
    const chips = await chipsOf(box);
    log(name, 'remove', JSON.stringify(label), 'had', had, 'chips', JSON.stringify(chips));
    return {had, chips};
}

async function saveForm(page, name, app, pubId) {
    const out = {};
    for (let i = 0; i < 60 && (await wf(page).locator('[role="status"]').filter({hasText: 'Saved'}).count().catch(() => 0)); i++) await sleep(150);
    // an earlier save's page notice stays about five seconds (pitfall 19): wait it out, or this save reads the old one
    for (let i = 0; i < 60 && (await page.locator('.app__notifications .pkpNotification').count().catch(() => 0)); i++) await sleep(150);
    const save = wf(page).getByRole('button', {name: 'Save', exact: true}).first();
    out.saveEnabled = await save.isEnabled().catch(() => null);
    const resp = page.waitForResponse((r) => /\/publications\/\d+(\?|$)/.test(r.url()) && r.request().method() !== 'GET', {timeout: 15_000}).catch(() => null);
    await save.click({timeout: 10_000}).catch((e) => { out.clickError = e.message.slice(0, 120); });
    const r = await resp;
    out.status = r ? r.status() : null;
    try { out.body = r ? (await r.text()).slice(0, 800) : null; } catch (e) { out.body = null; }
    const start = Date.now();
    out.statuses = [];
    out.notices = [];
    while (Date.now() - start < 5_000) {
        for (const t of (await wf(page).locator('[role="status"]').allInnerTexts().catch(() => [])).map(flat).filter(Boolean)) if (!out.statuses.includes(t)) out.statuses.push(t);
        for (const t of (await page.locator('.app__notifications .pkpNotification').allInnerTexts().catch(() => [])).map(flat).filter(Boolean)) if (!out.notices.includes(t)) out.notices.push(t);
        if (out.statuses.includes('Saved') || out.notices.length) break;
        await sleep(150);
    }
    await sleep(300);
    out.fieldErrors = (await wf(page).locator('.pkpFieldError').allInnerTexts().catch(() => [])).map(flat);
    out.stored = storedSubjects(app, pubId);
    const s = await snap(page, name, out);
    log(name, JSON.stringify({status: out.status, statuses: out.statuses, notices: out.notices, pageNotices: s.notices, fieldErrors: out.fieldErrors, stored: out.stored}));
    return out;
}

/** The field's heading, help and description, as shown. */
async function fieldText(box) {
    return flat(await fieldOf(box).innerText().catch(() => ''));
}

// ---------------------------------------------------------------- the wizard (the Author)

const EDITORS_STEP = (app) => (app.name === 'ops' ? 'For Readers' : 'For the Editors');
const current = (page) => page.locator('.pkpSteps__step__label--current').first();

async function wizardTo(page, label) {
    const re = new RegExp(`${label}\\s*$`);
    for (let i = 0; i < 8; i++) {
        const cur = flat(await current(page).innerText().catch(() => ''));
        if (re.test(cur)) return cur;
        const rail = page.locator('.pkpSteps__buttons button.pkpSteps__step__label').filter({hasText: re}).first();
        if (await rail.count()) {
            if (await page.locator('.pkpSteps--collapsed').count()) await page.locator('.pkpSteps__controls button').first().click().catch(() => {});
            await rail.click().catch(() => {});
        } else {
            await page.locator('.submissionWizard__footer').getByRole('button', {name: 'Continue', exact: true}).click().catch(() => {});
        }
        await idle(page);
        await sleep(1200);
    }
    return flat(await current(page).innerText().catch(() => ''));
}

async function reviewRead(page, name) {
    await sleep(1500);
    await idle(page);
    const submit = page.locator('.submissionWizard__footer').getByRole('button', {name: 'Submit', exact: true});
    const s = await snap(page, name, {
        problems: (await page.locator('.submissionWizard__review_errors').allInnerTexts().catch(() => [])).map(flat),
        subjectLines: ((await page.locator('main').innerText().catch(() => '')).split('\n').filter((l) => /Subject|Thema|free-text|parent categor/i.test(l))).map(flat).slice(0, 12),
        submit: {count: await submit.count(), enabled: await submit.isEnabled().catch(() => null)},
    });
    log(name, JSON.stringify({problems: s.problems, subjectLines: s.subjectLines, submit: s.submit}));
    return s;
}

async function submitWizard(page, name) {
    const submit = page.locator('.submissionWizard__footer').getByRole('button', {name: 'Submit', exact: true});
    const o = {enabled: await submit.isEnabled().catch(() => null)};
    if (o.enabled) {
        await submit.click().catch(() => {});
        const dlg = page.getByRole('dialog').filter({hasText: /Are you sure/});
        o.dialog = await dlg.waitFor({state: 'visible', timeout: 10_000}).then(() => true).catch(() => false);
        if (o.dialog) {
            const resp = page.waitForResponse((r) => /\/submit(\?|$)/.test(r.url()) && r.request().method() !== 'GET', {timeout: 20_000}).catch(() => null);
            await dlg.getByRole('button', {name: 'Submit', exact: true}).click().catch(() => {});
            const r = await resp;
            o.status = r ? r.status() : null;
            try { o.body = r ? (await r.text()).slice(0, 800) : null; } catch (e) { o.body = null; }
            o.complete = await page.getByRole('heading', {name: 'Submission complete'}).waitFor({state: 'visible', timeout: 20_000}).then(() => true).catch(() => false);
        }
    }
    const s = await snap(page, name, o);
    log(name, JSON.stringify({...o, notices: s.notices}));
    return o;
}

// ---------------------------------------------------------------- the reads of one mode

async function reads(page, calls, app, S, mode, form = 'metadata') {
    const out = {};
    const en = await termBox(page, form, 'en');
    out.fieldText = await fieldText(en);
    out.chips = await chipsOf(en);
    const pre = `${mode}-${form}`;
    // the empty field: focus only
    const from = calls.length;
    await en.click().catch(() => {});
    await sleep(1200);
    out.empty = {options: await optionsOnPage(page), lookups: calls.slice(from).length};
    await snap(page, `${pre}-empty`, out.empty);
    for (const [k, text] of [['code', 'FJH'], ['lower', 'fjh'], ['word', 'adventure'], ['stem', 'tidal'], ['full', 'tidal mixing'], ['fullthema', 'History'], ['free', 'Nothing like a code'], ['qualifier', '1KBC']]) {
        out[k] = await readList(page, calls, en, text, `${pre}-read-${k}`);
    }
    if (form === 'metadata') {
        const fr = await termBox(page, form, 'fr_CA');
        out.frVisible = await fr.isVisible().catch(() => false);
        if (out.frVisible) {
            out.frFieldText = await fieldText(fr);
            out.frCode = await readList(page, calls, fr, 'FJH', `${pre}-read-fr-code`);
            out.frWord = await readList(page, calls, fr, 'aventure', `${pre}-read-fr-word`);
            out.frStem = await readList(page, calls, fr, 'marée', `${pre}-read-fr-stem`);
        }
        // Keywords beside it (scenario 2's keyword bullet; Thema is Subjects only)
        const kw = await termBox(page, form, 'en', 'keywords');
        if (await kw.isVisible().catch(() => false)) {
            out.kwStem = await readList(page, calls, kw, 'tidal', `${pre}-kw-stem`);
            out.kwFull = await readList(page, calls, kw, 'tidal mixing', `${pre}-kw-full`);
            out.kwCode = await readList(page, calls, kw, 'FJH', `${pre}-kw-code`);
        }
    }
    record(`${pre}-reads`, out);
    return out;
}

// ---------------------------------------------------------------- main

forEachApp(async (app) => {
    const isOMP = app.name === 'omp';
    const stateFile = outFile('state.json');
    let S = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : null;
    const saveState = () => fs.writeFileSync(stateFile, JSON.stringify(S, null, 2));

    if (on('seed')) {
        const t = tag('u40s1208');
        const C = `${t}c`;
        const X = `${t}x`;
        const locales = ['en', 'fr_CA'];
        const c = await app.api.createContext({
            tag: C,
            context: {name: `U40 S9906 ${C}`, supportedLocales: locales, supportedSubmissionLocales: locales, supportedFormLocales: locales},
            metadata: {keywords: 'request', subjects: 'request'},
            users: [
                {username: `${C}mgr`, roles: ['manager'], givenName: 'Mona', familyName: 'Manager'},
                {username: `${C}au`, roles: ['author'], givenName: 'Ada', familyName: 'Author'},
            ],
        });
        const x = await app.api.createContext({
            tag: X,
            context: {name: `U40 S9906 ${X}`},
            metadata: {keywords: 'request', subjects: 'request'},
            users: [{username: `${X}au`, roles: ['author'], givenName: 'Olga', familyName: 'Other'}],
        });
        const mk = (key, extra = {}, ctx = C) => app.api.createSubmission({tag: `${ctx}${key}`, context: ctx, submitter: `${ctx}au`, title: `S9906 ${key} ${ctx}`, abstract: 'An abstract.', ...extra});
        const files = app.name === 'ops' ? {} : {files: [{file: 'article.pdf'}]};
        const pSubjects = {en: ['tidal mixing', 'Adventure tales', ...(isOMP ? [{thema: 'NH'}] : [])], fr_CA: ['marée haute']};
        S = {C, X, cId: c.contextId, subs: {}};
        const keys = {
            P: {published: true, keywords: {en: ['tidal mixing']}, subjects: pSubjects},
            U: {keywords: {en: ['tidal pools']}, subjects: {en: ['tidal pools']}},
            W: {},
            V: {},
            D: {submitted: false, ...files},
        };
        for (const [k, extra] of Object.entries(keys)) {
            try {
                const r = await mk(k.toLowerCase(), extra);
                S.subs[k] = {submissionId: r.submissionId, publicationId: r.publicationId};
            } catch (e) {
                S.subs[k] = {error: String(e.message).slice(0, 600)};
            }
        }
        try {
            const r = await mk('xp', {published: true, keywords: {en: ['tidal bores']}, subjects: {en: ['tidal bores']}}, X);
            S.subs.XP = {submissionId: r.submissionId, publicationId: r.publicationId};
        } catch (e) {
            S.subs.XP = {error: String(e.message).slice(0, 600)};
        }
        S.storedP = storedSubjects(app, S.subs.P.publicationId);
        S.contextRows = contextSetting(app, C, ['subjects', 'keywords', 'thema']);
        saveState();
        log('seeded', JSON.stringify(S));
    }
    if (!S) throw new Error('no state: run the seed phase first (same PROBE_RUN)');
    const {C, subs} = S;
    const mgr = `${C}mgr`;
    const au = `${C}au`;

    // ---------------- off: Thema off on a press (no row); OJS and OPS: the control
    if (on('off')) {
        const {page, close} = await launch(app);
        const calls = captureVocabs(page);
        try {
            await signIn(page, mgr);
            const P = await openTab(page, app, C);
            const tab = await snap(page, 'off-tab', {tab: await tabState(page), stored: contextSetting(app, C, ['subjects', 'thema'])});
            log('off-tab', JSON.stringify(tab.tab), JSON.stringify(tab.stored));
            await loc(page, 'Settings › Workflow › Submission › Metadata: "Enable subject metadata" box', P.getByRole('checkbox', {name: SUBJ_BOX, exact: true}));
            await loc(page, 'Settings › Workflow › Submission › Metadata: "Enable Thema subject categories" box', P.getByRole('checkbox', {name: THEMA_BOX, exact: true}));

            await openMetadataPage(page, app, C, subs.W);
            await snap(page, 'off-W-landing', {stored: storedSubjects(app, subs.W.publicationId)});
            await loc(page, 'Publication › Metadata: Subjects input (en)', page.locator('[id="metadata-subjects-control-en"]'));
            await reads(page, calls, app, S, 'off');
            const en = await termBox(page, 'metadata', 'en');
            await enterTerm(page, calls, en, 'FJH', 'off-enter-code');
            await pickTerm(page, calls, en, 'hist', /^History/, 'off-pick-published');
            // leave the page with a chip added and unsaved: the side menu's "Title & Abstract"
            await enterTerm(page, calls, en, 'Unsaved leave', 'off-enter-unsaved');
            const dialogs = [];
            const onDlg = (d) => { dialogs.push({type: d.type(), message: d.message()}); d.dismiss().catch(() => {}); };
            page.on('dialog', onDlg);
            await wf(page).getByRole('link', {name: 'Title & Abstract', exact: true}).first().click().catch(() => {});
            await idle(page);
            await sleep(2000);
            const left = await snap(page, 'off-left-unsaved', {dialogs});
            page.off('dialog', onDlg);
            await wf(page).getByRole('link', {name: 'Metadata', exact: true}).first().click().catch(() => {});
            await idle(page);
            await sleep(1500);
            const back = await snap(page, 'off-back-unsaved', {chips: await chipsOf(await termBox(page, 'metadata', 'en'))});
            log('off-leave', JSON.stringify({dialogs, leftHeading: (left.text.dialog || '').split('\n').slice(0, 3), backChips: back.chips}));
            const en2 = await termBox(page, 'metadata', 'en');
            if ((back.chips || []).includes('Unsaved leave')) await removeChip(page, en2, 'Unsaved leave', 'off-remove-unsaved');
            if (!(back.chips || []).includes('FJH')) await enterTerm(page, calls, en2, 'FJH', 'off-enter-code-again');
            if (!(back.chips || []).some((x) => /^History/.test(x))) await pickTerm(page, calls, en2, 'hist', /^History/, 'off-pick-published-again');
            await saveForm(page, 'off-save', app, subs.W.publicationId);
            await openMetadataPage(page, app, C, subs.W);
            await snap(page, 'off-reload', {chips: await chipsOf(await termBox(page, 'metadata', 'en')), stored: storedSubjects(app, subs.W.publicationId)});
        } catch (e) {
            log('off phase error', e.message.slice(0, 400));
        } finally {
            await close();
        }
        // the wizard as the Author
        const w = await launch(app);
        const callsW = captureVocabs(w.page);
        try {
            await signIn(w.page, au);
            await go(w.page, app, `/index.php/${C}/submission?id=${subs.D.submissionId}`);
            const step = await wizardTo(w.page, EDITORS_STEP(app));
            await snap(w.page, 'off-wizard-editors', {step, ids: await w.page.locator('[id$="-subjects-control-en"]').evaluateAll((els) => els.map((e) => e.id))});
            const box = await termBox(w.page, 'forTheEditors', 'en');
            const wr = {fieldText: await fieldText(box), visible: await box.isVisible().catch(() => false)};
            if (wr.visible) {
                wr.code = await readList(w.page, callsW, box, 'FJH', 'off-wizard-read-code');
                wr.word = await readList(w.page, callsW, box, 'adventure', 'off-wizard-read-word');
                wr.stem = await readList(w.page, callsW, box, 'tidal', 'off-wizard-read-stem');
                await enterTerm(w.page, callsW, box, 'FJH', 'off-wizard-enter-code');
                if (isOMP) await pickTerm(w.page, callsW, box, 'hist', /^History/, 'off-wizard-pick-published');
            }
            record('off-wizard', wr);
            if (!isOMP) {
                // OJS and OPS: the control ends here, with the Review step and the submit
                const rv = await wizardTo(w.page, 'Review');
                await reviewRead(w.page, 'off-wizard-review');
                if (/Review/.test(rv)) await submitWizard(w.page, 'off-wizard-submit');
                log('stored D', JSON.stringify(storedSubjects(app, subs.D.publicationId)));
            } else {
                // leave the draft for the later modes: Continue saves the step
                await w.page.locator('.submissionWizard__footer').getByRole('button', {name: 'Continue', exact: true}).click().catch(() => {});
                await idle(w.page);
                await sleep(1500);
                await snap(w.page, 'off-wizard-after-continue', {stored: storedSubjects(app, subs.D.publicationId)});
            }
        } catch (e) {
            log('off wizard error', e.message.slice(0, 400));
        } finally {
            await w.close();
        }
    }

    if (!isOMP) return;

    // ---------------- allow: "Allow free-text subjects alongside Thema subject categories."
    if (on('allow')) {
        const {page, close} = await launch(app);
        const calls = captureVocabs(page);
        try {
            await signIn(page, mgr);
            // the tab: Thema appears only while "Enable subject metadata" is ticked; ticked here (seeded "request")
            await setThema(page, app, C, 'allow', 'allow-tab');
            await openMetadataPage(page, app, C, subs.W);
            await snap(page, 'allow-W-landing', {stored: storedSubjects(app, subs.W.publicationId)});
            await reads(page, calls, app, S, 'allow');
            const en = await termBox(page, 'metadata', 'en');
            // Enter alone on a code: what is kept
            await enterTerm(page, calls, en, 'FJM', 'allow-enter-code');
            await removeChip(page, en, 'FJM', 'allow-remove-fjm');
            await removeChip(page, en, 'FJH', 'allow-remove-free-fjh');
            await pickTerm(page, calls, en, 'FJH', /Historical adventure fiction/, 'allow-pick-code');
            await enterTerm(page, calls, en, 'Typed free text', 'allow-enter-free');
            await pickTerm(page, calls, en, 'adventure', /Adventure \/ action fiction/, 'allow-pick-parent');
            await saveForm(page, 'allow-save-parent', app, subs.W.publicationId);
            await removeChip(page, en, 'Adventure / action fiction', 'allow-remove-parent');
            // the same category picked twice
            await pickTerm(page, calls, en, 'FJH', /Historical adventure fiction/, 'allow-pick-dup');
            await saveForm(page, 'allow-save', app, subs.W.publicationId);
            await openMetadataPage(page, app, C, subs.W);
            await snap(page, 'allow-reload', {chips: await chipsOf(await termBox(page, 'metadata', 'en')), stored: storedSubjects(app, subs.W.publicationId)});
            // V: a Thema category's name typed in full, then Enter
            await openMetadataPage(page, app, C, subs.V);
            const ev = await termBox(page, 'metadata', 'en');
            await enterTerm(page, calls, ev, 'History', 'allow-V-enter-fullname');
            await pickTerm(page, calls, ev, 'NH', /^History/, 'allow-V-pick-nh');
            await pickTerm(page, calls, ev, 'FJH', /Historical adventure fiction/, 'allow-V-pick-fjh');
            // French column: pick a category there
            const fr = await termBox(page, 'metadata', 'fr_CA');
            if (await fr.isVisible().catch(() => false)) await pickTerm(page, calls, fr, 'FJH', /aventures historiques/, 'allow-V-pick-fr');
            await saveForm(page, 'allow-V-save', app, subs.V.publicationId);
            await openMetadataPage(page, app, C, subs.V);
            await snap(page, 'allow-V-reload', {chips: await chipsOf(await termBox(page, 'metadata', 'en')), frChips: await chipsOf(await termBox(page, 'metadata', 'fr_CA')), stored: storedSubjects(app, subs.V.publicationId)});
        } catch (e) {
            log('allow phase error', e.message.slice(0, 400));
        } finally {
            await close();
        }
        const w = await launch(app);
        const callsW = captureVocabs(w.page);
        try {
            await signIn(w.page, au);
            await go(w.page, app, `/index.php/${C}/submission?id=${subs.D.submissionId}`);
            const step = await wizardTo(w.page, 'For the Editors');
            await snap(w.page, 'allow-wizard-editors', {step, stored: storedSubjects(app, subs.D.publicationId)});
            const box = await termBox(w.page, 'forTheEditors', 'en');
            const wr = {fieldText: await fieldText(box), chips: await chipsOf(box)};
            wr.code = await readList(w.page, callsW, box, 'FJH', 'allow-wizard-read-code');
            wr.word = await readList(w.page, callsW, box, 'adventure', 'allow-wizard-read-word');
            for (const c of wr.chips || []) await removeChip(w.page, box, c, 'allow-wizard-remove');
            await pickTerm(w.page, callsW, box, 'FJH', /Historical adventure fiction/, 'allow-wizard-pick-code');
            await enterTerm(w.page, callsW, box, 'Wizard free text', 'allow-wizard-enter-free');
            await pickTerm(w.page, callsW, box, 'adventure', /Adventure \/ action fiction/, 'allow-wizard-pick-parent');
            record('allow-wizard', wr);
            await wizardTo(w.page, 'Review');
            await reviewRead(w.page, 'allow-wizard-review');
            log('stored D', JSON.stringify(storedSubjects(app, subs.D.publicationId)));
            // back: the parent removed, Review again (the draft stays for "only")
            await wizardTo(w.page, 'For the Editors');
            await removeChip(w.page, await termBox(w.page, 'forTheEditors', 'en'), 'Adventure / action fiction', 'allow-wizard-remove-parent');
            await wizardTo(w.page, 'Review');
            await reviewRead(w.page, 'allow-wizard-review-2');
            log('stored D', JSON.stringify(storedSubjects(app, subs.D.publicationId)));
        } catch (e) {
            log('allow wizard error', e.message.slice(0, 400));
        } finally {
            await w.close();
        }
    }

    // ---------------- only: "Only allow Thema subject categories."
    if (on('only')) {
        const {page, close} = await launch(app);
        const calls = captureVocabs(page);
        try {
            await signIn(page, mgr);
            await setThema(page, app, C, 'only', 'only-tab');
            await openMetadataPage(page, app, C, subs.W);
            await snap(page, 'only-W-landing', {stored: storedSubjects(app, subs.W.publicationId)});
            await reads(page, calls, app, S, 'only');
            const en = await termBox(page, 'metadata', 'en');
            await enterTerm(page, calls, en, 'Nothing like a code', 'only-enter-free');
            await enterTerm(page, calls, en, 'adventure', 'only-enter-word');
            await enterTerm(page, calls, en, 'FJM', 'only-enter-code');
            const chips = await chipsOf(en);
            // the stored free text ("Typed free text") is still a chip: Save with it
            await saveForm(page, 'only-save-free', app, subs.W.publicationId);
            for (const c of chips || []) if (!['History', 'Historical adventure fiction'].includes(c)) await removeChip(page, en, c, 'only-remove');
            await saveForm(page, 'only-save', app, subs.W.publicationId);
            await openMetadataPage(page, app, C, subs.W);
            await snap(page, 'only-reload', {chips: await chipsOf(await termBox(page, 'metadata', 'en')), stored: storedSubjects(app, subs.W.publicationId)});
            // V: the full name of a category with no typed-text entry
            await openMetadataPage(page, app, C, subs.V);
            const ev = await termBox(page, 'metadata', 'en');
            await enterTerm(page, calls, ev, 'History', 'only-V-enter-fullname');
            await enterTerm(page, calls, ev, 'Historical adventure fiction', 'only-V-enter-fullname-fjh');
        } catch (e) {
            log('only phase error', e.message.slice(0, 400));
        } finally {
            await close();
        }
        const w = await launch(app);
        const callsW = captureVocabs(w.page);
        try {
            await signIn(w.page, au);
            await go(w.page, app, `/index.php/${C}/submission?id=${subs.D.submissionId}`);
            const step = await wizardTo(w.page, 'For the Editors');
            await snap(w.page, 'only-wizard-editors', {step, stored: storedSubjects(app, subs.D.publicationId)});
            const box = await termBox(w.page, 'forTheEditors', 'en');
            const wr = {fieldText: await fieldText(box), chips: await chipsOf(box)};
            wr.free = await readList(w.page, callsW, box, 'Another free text', 'only-wizard-read-free');
            wr.code = await readList(w.page, callsW, box, 'FJM', 'only-wizard-read-code');
            await enterTerm(w.page, callsW, box, 'Another free text', 'only-wizard-enter-free');
            record('only-wizard', wr);
            await wizardTo(w.page, 'Review');
            await reviewRead(w.page, 'only-wizard-review');
            await submitWizard(w.page, 'only-wizard-submit-refused');
            await wizardTo(w.page, 'For the Editors');
            const box2 = await termBox(w.page, 'forTheEditors', 'en');
            for (const c of (await chipsOf(box2)) || []) if (c !== 'Historical adventure fiction') await removeChip(w.page, box2, c, 'only-wizard-remove');
            await wizardTo(w.page, 'Review');
            await reviewRead(w.page, 'only-wizard-review-2');
            await submitWizard(w.page, 'only-wizard-submit');
            log('stored D', JSON.stringify(storedSubjects(app, subs.D.publicationId)));
        } catch (e) {
            log('only wizard error', e.message.slice(0, 400));
        } finally {
            await w.close();
        }
    }

    // ---------------- rule6: subjects switched off with Thema on, then nothing enabled, then back on
    if (on('rule6')) {
        const {page, close} = await launch(app);
        try {
            await signIn(page, mgr);
            const P = await openTab(page, app, C);
            const s0 = await tabState(page);
            await P.getByRole('checkbox', {name: SUBJ_BOX, exact: true}).uncheck({timeout: T});
            await sleep(400);
            await snap(page, 'rule6-tab-unticked', {before: s0, after: await tabState(page)});
            const sv = await saveTab(page);
            const sameAfterSave = await tabState(page);
            await openTab(page, app, C);
            log('rule6 subjects unticked', JSON.stringify({before: s0, saved: sv, sameAfterSave, reloaded: await tabState(page), stored: contextSetting(app, C, ['subjects', 'thema'])}));
            await snap(page, 'rule6-tab-saved', {saved: sv, reloaded: await tabState(page), stored: contextSetting(app, C, ['subjects', 'thema'])});
            await openMetadataPage(page, app, C, subs.W);
            await snap(page, 'rule6-W-subjects-off', {subjectsBox: await page.locator('[id="metadata-subjects-control-en"]').count()});
            // keywords off too: nothing on the page
            const P2 = await openTab(page, app, C);
            await P2.getByRole('checkbox', {name: 'Enable keyword metadata', exact: true}).uncheck({timeout: T});
            const typeBox = P2.getByRole('checkbox', {name: 'Enable type metadata', exact: true});
            const typeWas = await typeBox.isChecked().catch(() => null);
            if (typeWas) await typeBox.uncheck({timeout: T});
            log('rule6 nothing: type was', typeWas, JSON.stringify(await saveTab(page)));
            await openMetadataPage(page, app, C, subs.W);
            const nothing = await snap(page, 'rule6-W-nothing', {save: await wf(page).getByRole('button', {name: 'Save', exact: true}).count(), stored: contextSetting(app, C, ['subjects', 'keywords', 'type', 'thema'])});
            log('rule6-W-nothing', JSON.stringify({save: nothing.save, stored: nothing.stored, noFields: /No metadata fields are currently enabled\./.test(nothing.text.dialog || '')}));
            // back on
            const P3 = await openTab(page, app, C);
            await P3.getByRole('checkbox', {name: 'Enable keyword metadata', exact: true}).check({timeout: T});
            await P3.getByRole('checkbox', {name: 'Enable type metadata', exact: true}).check({timeout: T}).catch(() => {});
            await P3.getByRole('checkbox', {name: SUBJ_BOX, exact: true}).check({timeout: T});
            await sleep(400);
            await snap(page, 'rule6-tab-reticked', {state: await tabState(page)});
            await saveTab(page);
            await openTab(page, app, C);
            await snap(page, 'rule6-tab-back', {state: await tabState(page), stored: contextSetting(app, C, ['subjects', 'keywords', 'thema'])});
            await openMetadataPage(page, app, C, subs.W);
            const box = await termBox(page, 'metadata', 'en');
            const back = await snap(page, 'rule6-W-back', {chips: await chipsOf(box), fieldText: await fieldText(box), stored: storedSubjects(app, subs.W.publicationId)});
            log('rule6-W-back', JSON.stringify({chips: back.chips, stored: back.stored}));
        } catch (e) {
            log('rule6 phase error', e.message.slice(0, 400));
        } finally {
            await close();
        }
        note(`[omp] S9906: Subjects input is [id="metadata-subjects-control-<locale>"] on Publication › Metadata and [id="forTheEditors-subjects-control-<locale>"] in the wizard; the list's entries are page-wide getByRole('option') (a Thema entry's innerText is "<heading>\\n<code>\\nthema"); type with fill() and wait for the vocabs response with term=<text> plus termSuggestionsApplied() before reading; chips are .pkpAutosuggest__selection, removed by getByRole('button', {name: 'Remove <label>', exact: true}). The Thema option is set on the tab by getByRole('checkbox', {name: 'Enable Thema subject categories', exact: true}) and the radios "${ALLOW}" / "${ONLY}".`);
    }
    // ---------------- later: a term offered on another book as soon as its version is published, no reload
    if (on('later')) {
        const {publishShownVersion} = require('../../../../../apps/omp/playwright/pages/PublicationPages.js');
        const a = await launch(app);
        const b = await launch(app);
        const calls = captureVocabs(a.page);
        try {
            await signIn(a.page, mgr);
            await setThema(a.page, app, C, 'allow', 'later-tab');
            await openMetadataPage(a.page, app, C, subs.W);
            const box = await termBox(a.page, 'metadata', 'en');
            const before = await readList(a.page, calls, box, 'tidal', 'later-before');
            await signIn(b.page, mgr);
            await go(b.page, app, `/index.php/${C}/dashboard/editorial?workflowSubmissionId=${subs.U.submissionId}&workflowMenuKey=publication_${subs.U.publicationId}_titleAbstract`);
            let published = 'ok';
            await publishShownVersion(b.page).catch((e) => { published = e.message.slice(0, 200); });
            await snap(b.page, 'later-U-published', {published});
            const after = await readList(a.page, calls, box, 'tidal', 'later-after');
            log('later', JSON.stringify({published, before: before.options, after: after.options, url: a.page.url().slice(-80)}));
        } catch (e) {
            log('later phase error', e.message.slice(0, 400));
        } finally {
            await a.close();
            await b.close();
        }
    }
});
