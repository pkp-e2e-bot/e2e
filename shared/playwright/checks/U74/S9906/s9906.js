// U74 claim check, chunk S9906 (upstream sync of pkp/pkp-lib#9906 "Thema subject categories", OMP): the subjects
// of an exported product. Spec: docs/specs/U74-onix-metadata-export.md, Rule 24b (what a product carries, the
// keywords among it), scenario 6 "The ONIX tool, from the press's details to an export" (driven whole, its files
// read element by element), footnote o (the keywords as one `Subject`, scheme 20).
//
// One entry script, no other script or env part needed beyond the run id; every phase after seed reads the state
// file `state.json` through outFile(), so a phase run alone needs the same PROBE_RUN as the seed that wrote it:
//
//   PROBE_FEATURE=U74 PROBE_AGENT=ccS9906 PROBE_RUN=r1 node bin/probe.js omp shared/playwright/checks/U74/S9906/s9906.js
//   PROBE_FEATURE=U74 PROBE_AGENT=ccS9906 PROBE_RUN=r2 node bin/probe.js omp shared/playwright/checks/U74/S9906/s9906.js
//   PROBE_FEATURE=U74 PROBE_AGENT=ccS9906 PROBE_RUN=r1 node bin/probe.js ojs|ops …   (the read-only control)
//   PHASES=seed,s6,thema,locale (OMP; default all, in this order) · control (OJS, OPS).
//
// Scratch press per run (tag prefix u74s1208), OMP: none of the four ONIX details, "Masthead" otherwise complete
// (acronym, country), English with French as a submission language, keywords and subjects at "Do not request",
// series "coast"; a Press manager `<P>mg` and an Author `<P>au`. Books:
//   T "Tidewater Tales"  published from Production with "Paperback", in the series, keywords tides / harbours /
//                        lighthouses, subjects (free text) "Coastal lore"
//   H "Harbour Lights"   submitted, at the Submission stage, no format
//   K "Second Sounding"  (seeded in the locale phase, after scenario 6) a French-language book (title in both),
//                        published with "Ebook" and "Hardback", a keyword in English only ("english only"; r1 had
//                        none), French subjects free text "Texte libre",
//                        the Thema categories NHD and FJW, an English subject FJ (all through the seed's {thema})
// Phases:
//   s6     scenario 6 as written, as the Press manager: the reminder, the details typed on "Masthead", the Export
//          tab, "Tidewater Tales" exported (file e0: Thema never set), "Harbour Lights" validated and not (file
//          e-bare), the page-leave questions (validation unticked and left without an export; a book ticked and
//          left; the export made, then left), "Publisher Code" emptied → the reminder; the details typed again.
//   thema  the press's "Thema Subjects" ticked ("Allow free-text…") on Settings › Workflow › "Submission" ›
//          "Metadata"; "Tidewater Tales" unpublished on screen, its Metadata page left once with a chip unsaved,
//          then FJW picked by the word "adventure", NH by the code "NH", free text "Harbour myths" entered, a French
//          category picked by code (NHB), saved, read on the page and after a reload, published again; exports e1
//          (allow), e2 ("Only allow Thema subject categories.", the stored free text kept), e3 (Thema unticked, the
//          subjects kept), and the book's Metadata page read with Thema off.
//   locale Thema ticked again ("Allow…"); book K seeded; one export of T and K together (e4).
//   control (OJS, OPS) publicknowledge as manager.maya, read only: Tools › "Import/Export", the ONIX tool's address
//          typed, the "Metadata" tab with "Enable subject metadata" ticked unsaved (no Thema option), then left.
// Each downloaded file is saved through outFile() (e0.xml …) and parsed into facts (header; per product: the
// identifiers, form, title, the Subject elements in order with MainSubject, scheme, version, code, heading).
// No assertions: the script records, the reader judges.
const fs = require('fs');
const path = require('path');
const {forEachApp, launch, signIn, screen, shot, record, loc, note, idle, tag, sql, outFile} = require('../../../probe');
const {termSuggestionsApplied} = require('../../../support/term-suggestions.js');

const ALL = ['seed', 's6', 'thema', 'locale', 'control'];
const PHASES = process.env.PHASES ? process.env.PHASES.split(',') : ALL;
const on = (p) => PHASES.includes(p);
const log = (...a) => console.log('[u74s9906]', new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T = 30_000;
const flat = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const THEMA_BOX = 'Enable Thema subject categories';
const SUBJ_BOX = 'Enable subject metadata';
const ALLOW = 'Allow free-text subjects alongside Thema subject categories.';
const ONLY = 'Only allow Thema subject categories.';
const TT = 'Tidewater Tales';
const HL = 'Harbour Lights';
const KS = 'Second Sounding';
const VALIDATION = 'Validate XML before the export and registration.';

const wf = (page) => page.locator('[role="dialog"]:visible').first();
const fieldOf = (box) => box.locator('xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " pkpFormField ")][1]');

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

async function go(page, app, p) {
    const resp = await page.goto(app.url(p)).catch((e) => ({err: e.message}));
    await idle(page);
    return resp && resp.status ? resp.status() : (resp && resp.err) || null;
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

// ---------------------------------------------------------------- the ONIX file, read element by element

function parseOnix(xml) {
    const out = {bytes: xml.length};
    const tagText = (s, t) => { const m = s.match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`)); return m ? flat(m[1]) : null; };
    const root = xml.match(/<ONIXMessage[^>]*>/);
    out.root = root ? root[0] : null;
    const header = xml.match(/<Header>([\s\S]*?)<\/Header>/);
    if (header) {
        const h = header[1];
        out.header = {
            senderIDType: tagText(h, 'SenderIDType'), idValue: tagText(h, 'IDValue'), senderName: tagText(h, 'SenderName'),
            contactName: tagText(h, 'ContactName'), email: tagText(h, 'EmailAddress'), sent: tagText(h, 'SentDateTime'),
            elements: [...h.matchAll(/<([A-Za-z]+)[ >]/g)].map((m) => m[1]),
        };
    }
    out.products = [...xml.matchAll(/<Product>([\s\S]*?)<\/Product>/g)].map(([, p]) => {
        const dd = (p.match(/<DescriptiveDetail>([\s\S]*?)<\/DescriptiveDetail>/) || [])[1] || '';
        // the DescriptiveDetail's direct children, in order (a child's own children are skipped)
        const kids = [];
        let depth = 0;
        for (const m of dd.matchAll(/<(\/?)([A-Za-z]+)(\s[^>]*)?(\/?)>/g)) {
            const [, close, name, , self] = m;
            if (close) { depth--; continue; }
            if (depth === 0) kids.push(name);
            if (!self) depth++;
        }
        const subjects = [...dd.matchAll(/<Subject>([\s\S]*?)<\/Subject>/g)].map(([, s]) => ({
            main: /<MainSubject\s*\/>|<MainSubject><\/MainSubject>/.test(s),
            scheme: tagText(s, 'SubjectSchemeIdentifier'), version: tagText(s, 'SubjectSchemeVersion'),
            code: tagText(s, 'SubjectCode'), heading: tagText(s, 'SubjectHeadingText'),
            children: [...s.matchAll(/<([A-Za-z]+)\s*\/?>/g)].map((m) => m[1]),
        }));
        return {
            record: tagText(p, 'RecordReference'),
            identifiers: [...p.matchAll(/<ProductIdentifier>([\s\S]*?)<\/ProductIdentifier>/g)].map(([, x]) => `${tagText(x, 'ProductIDType')}:${tagText(x, 'IDValue')}`),
            form: tagText(p, 'ProductForm'),
            title: (() => { const m = p.match(/<TitleElementLevel>01<\/TitleElementLevel>[\s\S]*?<TitleWithoutPrefix>([\s\S]*?)<\/TitleWithoutPrefix>/); return m ? flat(m[1]) : null; })(),
            collection: /<Collection>/.test(p) ? flat((p.match(/<Collection>([\s\S]*?)<\/Collection>/) || [])[1]).slice(0, 300) : null,
            contributors: [...p.matchAll(/<Contributor>([\s\S]*?)<\/Contributor>/g)].map(([, c]) => `${tagText(c, 'ContributorRole')}:${tagText(c, 'PersonName') || tagText(c, 'NamesBeforeKey')}`),
            language: (p.match(/<Language>([\s\S]*?)<\/Language>/) || [])[1] ? flat(p.match(/<Language>([\s\S]*?)<\/Language>/)[1]) : null,
            abstract: /<TextContent>/.test(p) ? flat((p.match(/<TextContent>([\s\S]*?)<\/TextContent>/) || [])[1]).slice(0, 200) : null,
            license: /<EpubLicense>/.test(p),
            funding: /<Funding>|<PublishingDetail>[\s\S]*<Publisher>[\s\S]*<PublishingRole>16</.test(p),
            cover: /<SupportingResource>/.test(p),
            descriptiveDetailChildren: kids,
            subjects,
        };
    });
    return out;
}

// ---------------------------------------------------------------- the settings tab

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

/** Set the press's Thema option on the tab as the manager would ('allow' | 'only' | 'off'), then reload and read it. */
async function setThema(page, app, ctx, mode, name) {
    const P = await openTab(page, app, ctx);
    const before = await tabState(page);
    const tb = P.getByRole('checkbox', {name: THEMA_BOX, exact: true});
    if (mode === 'off') {
        if (await tb.isChecked().catch(() => false)) await tb.uncheck({timeout: T});
    } else {
        if (!(await tb.isChecked().catch(() => false))) await tb.check({timeout: T});
        await sleep(300);
        await P.getByRole('radio', {name: mode === 'only' ? ONLY : ALLOW, exact: true}).check({timeout: T});
    }
    await sleep(300);
    const ticked = await tabState(page);
    const saved = await saveTab(page);
    await openTab(page, app, ctx);
    const after = await snap(page, name, {before, ticked, saved, reloaded: await tabState(page), stored: contextSetting(app, ctx, ['subjects', 'keywords', 'thema'])});
    log(name, JSON.stringify({before, saved, reloaded: after.reloaded, stored: after.stored}));
    return after;
}

// ---------------------------------------------------------------- the workflow's publication pages

async function openPubPage(page, app, ctx, sub, key = 'metadata') {
    await go(page, app, `/index.php/${ctx}/dashboard/editorial?workflowSubmissionId=${sub.submissionId}&workflowMenuKey=publication_${sub.publicationId}_${key}`);
    const start = Date.now();
    while (Date.now() - start < 20_000 && !(await wf(page).getByRole('button', {name: 'Save', exact: true}).count())) await sleep(250);
    await idle(page);
    await sleep(500);
}

async function termBox(page, locale, item = 'subjects') {
    const input = page.locator(`[id="metadata-${item}-control-${locale}"]`);
    if (!(await input.isVisible().catch(() => false)) && locale !== 'en') {
        const toggle = wf(page).getByRole('button', {name: /^(French|Français)/}).first();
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
    return page.locator('[role="option"]').evaluateAll((els) => els.filter((e) => e.offsetParent !== null).map((e) => e.innerText.trim().split(/\n+/).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean))).catch(() => []);
}

async function typeAndSettle(page, box, text) {
    const fetched = page.waitForResponse((r) => {
        try { const u = new URL(r.url()); return u.pathname.endsWith('/vocabs') && u.searchParams.get('term') === text; } catch (e) { return false; }
    }, {timeout: 12_000}).catch(() => null);
    await box.click();
    await box.fill(text);
    const r = await fetched;
    await termSuggestionsApplied(page).catch(() => {});
    await sleep(200);
    return r ? r.status() : null;
}

async function clearBox(page, box) {
    await box.fill('').catch(() => {});
    for (let i = 0; i < 20; i++) { if (!(await optionsOnPage(page)).length) break; await sleep(200); }
}

/** Type `text`, then press the option whose first two lines are `name` and `code`. */
async function pickThema(page, box, text, name, code, snapName) {
    const lookup = await typeAndSettle(page, box, text);
    const options = await optionsOnPage(page);
    const idx = options.findIndex((o) => (name === null || o[0] === name) && o[1] === code);
    if (idx >= 0) await page.locator('[role="option"]').filter({visible: true}).nth(idx).click();
    await sleep(600);
    const s = await snap(page, snapName, {typed: text, lookup, wanted: `${name} | ${code}`, found: idx >= 0, options: options.slice(0, 12).map((o) => o.join(' | ')), chipsAfter: await chipsOf(box)});
    log(snapName, 'pick', code, 'found', idx >= 0, 'chips', JSON.stringify(s.chipsAfter));
    if (await box.inputValue().catch(() => '')) await clearBox(page, box);
    return s;
}

async function enterFree(page, box, text, snapName) {
    await typeAndSettle(page, box, text);
    const options = await optionsOnPage(page);
    await box.press('Enter');
    await sleep(600);
    const s = await snap(page, snapName, {typed: text, options: options.slice(0, 8).map((o) => o.join(' | ')), chipsAfter: await chipsOf(box)});
    if (await box.inputValue().catch(() => '')) await clearBox(page, box);
    return s;
}

async function saveForm(page, name, app, pubId) {
    const out = {};
    for (let i = 0; i < 60 && (await wf(page).locator('[role="status"]').filter({hasText: 'Saved'}).count().catch(() => 0)); i++) await sleep(150);
    const save = wf(page).getByRole('button', {name: 'Save', exact: true}).first();
    out.saveEnabled = await save.isEnabled().catch(() => null);
    let posted = null;
    const onReq = (r) => { if (/\/publications\/\d+(\?|$)/.test(r.url()) && r.method() !== 'GET') posted = r.postData(); };
    page.on('request', onReq);
    const resp = page.waitForResponse((r) => /\/publications\/\d+(\?|$)/.test(r.url()) && r.request().method() !== 'GET', {timeout: 15_000}).catch(() => null);
    await save.click({timeout: 10_000}).catch((e) => { out.clickError = e.message.slice(0, 120); });
    const r = await resp;
    page.off('request', onReq);
    out.status = r ? r.status() : null;
    out.posted = posted ? decodeURIComponent(posted).replace(/\+/g, ' ').slice(0, 1500) : null;
    try { out.body = r && r.status() >= 400 ? (await r.text()).slice(0, 800) : null; } catch (e) { out.body = null; }
    const start = Date.now();
    out.statuses = [];
    while (Date.now() - start < 5_000) {
        for (const t of (await wf(page).locator('[role="status"]').allInnerTexts().catch(() => [])).map(flat).filter(Boolean)) if (!out.statuses.includes(t)) out.statuses.push(t);
        if (out.statuses.includes('Saved')) break;
        await sleep(150);
    }
    out.fieldErrors = (await wf(page).locator('.pkpFieldError').allInnerTexts().catch(() => [])).map(flat);
    out.stored = storedSubjects(app, pubId);
    await snap(page, name, out);
    log(name, JSON.stringify({status: out.status, statuses: out.statuses, fieldErrors: out.fieldErrors, stored: out.stored}));
    return out;
}

const controlsRight = (page) => page.locator('[data-cy="workflow-controls-right"]');

async function unpublish(page, name) {
    const out = {};
    await controlsRight(page).getByRole('button', {name: 'Unpublish', exact: true}).click({timeout: T});
    const dialog = page.getByRole('dialog', {name: 'Unpublish', exact: true});
    await dialog.waitFor({state: 'visible', timeout: T});
    out.dialog = flat(await dialog.innerText().catch(() => ''));
    const done = page.waitForResponse((r) => /\/publications\/\d+\/unpublish/.test(r.url()), {timeout: T}).catch(() => null);
    await dialog.getByRole('button', {name: 'Unpublish', exact: true}).click();
    const r = await done;
    out.status = r ? r.status() : null;
    await dialog.waitFor({state: 'detached', timeout: T}).catch(() => {});
    await idle(page);
    out.controls = flat(await controlsRight(page).innerText().catch(() => ''));
    await snap(page, name, out);
    return out;
}

async function publish(page, name) {
    const out = {};
    await controlsRight(page).getByRole('button', {name: 'Publish', exact: true}).click({timeout: T});
    const dialog = page.getByRole('dialog', {name: 'Schedule For Publication', exact: true});
    await dialog.waitFor({state: 'visible', timeout: T});
    await idle(page);
    out.dialog = flat(await dialog.innerText().catch(() => '')).slice(0, 600);
    const done = page.waitForResponse((r) => /\/publications\/\d+\/publish/.test(r.url()), {timeout: T}).catch(() => null);
    await dialog.getByRole('button', {name: 'Publish', exact: true}).click();
    const r = await done;
    out.status = r ? r.status() : null;
    await dialog.waitFor({state: 'detached', timeout: T}).catch(() => {});
    await idle(page);
    out.controls = flat(await controlsRight(page).innerText().catch(() => ''));
    await snap(page, name, out);
    return out;
}

// ---------------------------------------------------------------- the ONIX tool

function onixPages(app, page, ctx) {
    const {OnixToolPage} = require(path.join(app.suiteDir, 'pages', 'OnixPages.js'));
    const {ToolsPage, downloadFrom} = require('../../../pages/ImportExportPages.js');
    return {onix: new OnixToolPage(page, ctx), tools: new ToolsPage(page, ctx), downloadFrom};
}

/** Open the tool from Tools › "Import/Export" and wait for its heading; returns what the content shows. */
async function openOnixFromTools(page, app, ctx, name) {
    const {onix, tools} = onixPages(app, page, ctx);
    await tools.goto();
    await idle(page);
    const toolLines = await tools.lineTexts().catch((e) => [`ERR ${e.message.slice(0, 100)}`]);
    await tools.openTool('ONIX 3.0 Monograph Export Plugin').catch((e) => log(name, 'openTool', e.message.slice(0, 160)));
    await idle(page);
    await sleep(800);
    const content = onix.contentPanel();
    const s = await snap(page, name, {
        toolLines,
        heading: flat(await onix.heading().innerText().catch(() => null)),
        content: flat(await content.innerText().catch(() => '')).slice(0, 1500),
        tabs: (await content.locator('[role="tab"]').allInnerTexts().catch(() => [])).map(flat),
        lists: await content.locator('.listPanel').count().catch(() => null),
        pressSettingsLink: await onix.pressSettingsLink().count().catch(() => null),
    });
    return {onix, s};
}

/** The export list as shown (titles, ticks, View links), the validation box and the buttons. */
async function readExportTab(page, onix) {
    const list = onix.list;
    await list.items().first().waitFor({state: 'visible', timeout: T}).catch(() => {});
    await idle(page);
    const items = await list.items().evaluateAll((lines) => lines.map((li) => ({
        text: (li.innerText || '').replace(/\s+/g, ' ').trim(),
        box: (li.querySelector('input[type=checkbox]') || {}).checked ?? null,
        view: !!Array.from(li.querySelectorAll('a')).find((a) => a.innerText.trim() === 'View'),
    }))).catch(() => []);
    return {
        title: flat(await list.title().innerText().catch(() => null)),
        search: await list.searchBox().count().catch(() => null),
        filters: await list.filtersButton().count().catch(() => null),
        items,
        validation: await onix.validationBox().isChecked().catch(() => null),
        validationLabel: flat(await onix.validationLabel().innerText().catch(() => null)),
        selectButton: flat(await list.selectButton().innerText().catch(() => null)),
        exportButton: await list.exportButton().count().catch(() => null),
        tabs: (await onix.contentPanel().locator('[role="tab"]').allInnerTexts().catch(() => [])).map(flat),
    };
}

async function tickTitle(onix, re) {
    const item = onix.list.items().filter({hasText: re}).first();
    await item.locator('input[type=checkbox]').check({timeout: T});
}

/** Press "Export Submissions"; read the results tab; press "Download Exported File" when it is there and save the file. */
async function exportAndRead(page, app, onix, downloadFrom, name) {
    const out = {};
    const answered = page.waitForResponse((r) => /\/exportSubmissions\?/.test(r.url()), {timeout: 90_000}).catch(() => null);
    await onix.list.exportButton().click({timeout: T});
    const r = await answered;
    out.exportStatus = r ? r.status() : null;
    await idle(page);
    await sleep(800);
    const panel = page.locator('.app__contentPanel [role="tabpanel"]:visible').last();
    out.tabs = (await onix.contentPanel().locator('[role="tab"]').evaluateAll((ts) => ts.map((t) => `${(t.innerText || '').replace(/\s+/g, ' ').trim()}${t.getAttribute('aria-selected') === 'true' ? ' [selected]' : ''}`)).catch(() => []));
    out.results = flat(await panel.innerText().catch(() => '')).slice(0, 2000);
    out.headings = (await panel.getByRole('heading').allInnerTexts().catch(() => [])).map(flat);
    out.lines = (await panel.getByRole('listitem').allInnerTexts().catch(() => [])).map(flat);
    const btn = panel.getByRole('button', {name: 'Download Exported File', exact: true});
    out.downloadButtons = await btn.count().catch(() => 0);
    await snap(page, name, out);
    if (out.downloadButtons) {
        try {
            const file = await downloadFrom(page, () => btn.first().click());
            out.file = {name: file.name, saved: path.basename(outFile(`${name}.xml`))};
            fs.writeFileSync(outFile(`${name}.xml`), file.text);
            out.onix = parseOnix(file.text);
        } catch (e) {
            out.downloadError = e.message.slice(0, 200);
        }
    }
    record(`${name}-file`, out);
    log(name, JSON.stringify({status: out.exportStatus, results: out.results.slice(0, 200), file: out.file, header: out.onix && out.onix.header,
        products: out.onix && out.onix.products.map((p) => ({title: p.title, form: p.form, subjects: p.subjects}))}).slice(0, 3000));
    return out;
}

/** Navigate away by address and keep every browser dialog that asks on the way. */
async function leaveTo(page, app, dialogs, p) {
    const from = dialogs.length;
    const status = await go(page, app, p);
    await sleep(500);
    return {status, url: page.url(), dialogs: dialogs.slice(from)};
}

forEachApp(async (app) => {
    const isOMP = app.name === 'omp';
    const sf = outFile('state.json');
    let S = fs.existsSync(sf) ? JSON.parse(fs.readFileSync(sf, 'utf8')) : null;
    const saveState = () => fs.writeFileSync(sf, JSON.stringify(S, null, 2));
    const fact = (k, v) => { record('facts', {[k]: v}, {merge: true}); log(`[fact] ${k}:`, JSON.stringify(v).slice(0, 2500)); };

    // ---------------- control (OJS, OPS): read only, on publicknowledge
    if (!isOMP) {
        if (!on('control')) return;
        const {page, close} = await launch(app);
        const dialogs = [];
        page.on('dialog', async (d) => { dialogs.push({type: d.type(), message: d.message()}); await d.accept().catch(() => {}); });
        try {
            await signIn(page, 'manager.maya');
            const ctx = 'publicknowledge';
            const {ToolsPage} = require('../../../pages/ImportExportPages.js');
            const tp = new ToolsPage(page, ctx);
            await tp.goto();
            await page.locator('.pkp_page_importexport_plugins li').first().waitFor({state: 'visible', timeout: T}).catch(() => {});
            await idle(page);
            const tools = await tp.lineTexts().catch(() => []);
            await snap(page, 'c-01-tools', {tools});
            const status = await go(page, app, `/index.php/${ctx}/management/importexport/plugin/Onix30ExportPlugin`);
            await snap(page, 'c-02-onix-typed', {status});
            const P = await openTab(page, app, ctx);
            const before = await tabState(page);
            const box = P.getByRole('checkbox', {name: SUBJ_BOX, exact: true});
            if (!(await box.isChecked().catch(() => true))) await box.check({timeout: T}).catch(() => {});
            await sleep(500);
            const ticked = await tabState(page);
            await snap(page, 'c-03-metadata-subjects-ticked-unsaved', {before, ticked});
            const left = await leaveTo(page, app, dialogs, `/index.php/${ctx}/management/settings/context`);
            const back = await openTab(page, app, ctx).then(() => tabState(page));
            fact('control', {tools, onixTyped: status, before, ticked, left, back});
        } finally {
            await close();
        }
        return;
    }

    // ---------------- seed (OMP)
    if (on('seed') && !S) {
        const t = tag('u74s1208');
        const P = `${t}p`;
        const locales = ['en', 'fr_CA'];
        const mg = {username: `${P}mg`, givenName: 'Mona', familyName: 'Manager', email: `${P}mg@mail.test`, roles: ['manager']};
        const au = {username: `${P}au`, givenName: 'Ava', familyName: 'Author', email: `${P}au@mail.test`, roles: ['author']};
        const c = await app.api.createContext({
            tag: P,
            context: {name: `Press ${P}`, acronym: 'TWP', country: 'CA', supportedLocales: locales, supportedSubmissionLocales: locales},
            metadata: {keywords: 'enable', subjects: 'enable'},
            series: [{path: 'coast', title: 'Coastal Series'}],
            users: [mg, au],
        });
        const prod = {submitted: true, decisions: ['skipExternalReview', 'sendToProduction']};
        const tb = await app.api.createSubmission({
            tag: `${P}t`, context: P, submitter: au.username, title: TT, abstract: 'Tales of the tide.', ...prod, published: true, series: 'coast',
            publicationFormats: [{name: 'Paperback'}], keywords: {en: ['tides', 'harbours', 'lighthouses']}, subjects: {en: ['Coastal lore']},
        });
        const hb = await app.api.createSubmission({tag: `${P}h`, context: P, submitter: au.username, title: HL, submitted: true});
        S = {P, contextId: c.contextId, mg: mg.username, au: au.username,
            T: {submissionId: tb.submissionId, publicationId: tb.publicationId, formats: tb.publicationFormats},
            H: {submissionId: hb.submissionId, publicationId: hb.publicationId}};
        S.storedT = storedSubjects(app, S.T.publicationId);
        S.keywordsT = storedSubjects(app, S.T.publicationId, 'submissionKeyword');
        S.rows = contextSetting(app, P, ['subjects', 'keywords', 'thema', 'publisher', 'location', 'codeType', 'codeValue']);
        saveState();
        log('seeded', JSON.stringify(S));
    }
    if (!S) throw new Error('no state: run the seed phase first (same PROBE_RUN)');
    const {P} = S;

    const {page, close} = await launch(app);
    const dialogs = [];
    page.on('dialog', async (d) => { dialogs.push({type: d.type(), message: d.message(), url: page.url(), at: new Date().toISOString()}); await d.accept().catch(() => {}); });
    try {
        await signIn(page, S.mg);
        const {downloadFrom} = onixPages(app, page, P);

        // ---------------- s6: scenario 6 as written
        if (on('s6')) {
            const r = {};
            // The details missing
            let {onix, s} = await openOnixFromTools(page, app, P, 's6-01-details-missing');
            r.missing = {heading: s.heading, content: s.content, tabs: s.tabs, lists: s.lists, link: s.pressSettingsLink, url: s.url};
            await loc(page, 'ONIX tool: "Press Settings" link in the reminder', onix.pressSettingsLink());
            // The details filled: press "Press Settings"
            await onix.pressSettingsLink().click({timeout: T}).catch((e) => { r.linkError = e.message.slice(0, 120); });
            await page.waitForURL(/management\/settings\/context/, {timeout: T}).catch(() => {});
            await idle(page);
            await page.locator('[name="publisher"]').first().waitFor({state: 'visible', timeout: T}).catch(() => {});
            const selTab = await page.locator('[role="tab"][aria-selected="true"]').allInnerTexts().catch(() => []);
            s = await snap(page, 's6-02-press-settings', {selectedTabs: selTab.map(flat)});
            r.pressSettings = {url: page.url(), selectedTabs: selTab.map(flat)};
            const form = page.locator('form').filter({has: page.locator('[name="publisher"]')}).first();
            r.publisherIdentity = flat(await form.innerText().catch(() => '')).match(/Publisher Identity[\s\S]{0,400}/)?.[0] || null;
            await form.locator('[name="publisher"]').fill('Tidewater Press');
            await form.locator('[name="location"]').fill('Halifax');
            await form.locator('select[name="codeType"]').selectOption({label: 'ARK (35)'});
            await form.locator('[name="codeValue"]').fill('TWP-01');
            const saved = page.waitForResponse((x) => /\/api\/v1\/contexts\/\d+/.test(x.url()) && x.request().method() !== 'GET', {timeout: T}).catch(() => null);
            await form.getByRole('button', {name: 'Save', exact: true}).click();
            const sr = await saved;
            await page.locator('.pkpFormPage__status').filter({hasText: 'Saved'}).first().waitFor({state: 'visible', timeout: 8_000}).catch(() => {});
            r.mastheadSave = {status: sr ? sr.status() : null, rows: contextSetting(app, P, ['publisher', 'location', 'codeType', 'codeValue'])};
            await snap(page, 's6-03-masthead-saved', r.mastheadSave);
            // The "Export" tab
            ({onix, s} = await openOnixFromTools(page, app, P, 's6-04-export-tab'));
            r.exportTab = await readExportTab(page, onix);
            await snap(page, 's6-04b-export-tab-read', r.exportTab);
            // Exporting "Tidewater Tales" (validation on)
            await tickTitle(onix, new RegExp(TT));
            r.e0 = await exportAndRead(page, app, onix, downloadFrom, 'e0');
            // No format among the ticked books, validated
            ({onix} = await openOnixFromTools(page, app, P, 's6-05-reopened'));
            r.reopened = await readExportTab(page, onix);
            await tickTitle(onix, new RegExp(HL));
            r.hValidated = await exportAndRead(page, app, onix, downloadFrom, 'e-h-validated');
            // Sweep: the page left with the validation box unticked and no export; with a book ticked alone
            ({onix} = await openOnixFromTools(page, app, P, 's6-06-leave-a'));
            await onix.validationBox().uncheck({timeout: T});
            r.leaveValidationUnticked = await leaveTo(page, app, dialogs, `/index.php/${P}/management/settings/context`);
            ({onix} = await openOnixFromTools(page, app, P, 's6-06-leave-b'));
            r.afterLeaveValidation = await onix.validationBox().isChecked().catch(() => null);
            await tickTitle(onix, new RegExp(HL));
            r.leaveTicked = await leaveTo(page, app, dialogs, `/index.php/${P}/management/settings/context`);
            // No format among the ticked books, not validated
            ({onix} = await openOnixFromTools(page, app, P, 's6-07-reopened'));
            r.reopened2 = await readExportTab(page, onix);
            await tickTitle(onix, new RegExp(HL));
            await onix.validationBox().uncheck({timeout: T});
            r.validationAfterUntick = await onix.validationBox().isChecked().catch(() => null);
            r.hBare = await exportAndRead(page, app, onix, downloadFrom, 'e-h-bare');
            // Control: Masthead (by the side menu's "Settings" › "Press"? by address, as typed), the question asked?
            r.leaveAfterExport = await leaveTo(page, app, dialogs, `/index.php/${P}/management/settings/context`);
            await page.locator('[name="codeValue"]').first().waitFor({state: 'visible', timeout: T}).catch(() => {});
            await snap(page, 's6-08-masthead', r.leaveAfterExport);
            const form2 = page.locator('form').filter({has: page.locator('[name="publisher"]')}).first();
            await form2.locator('[name="codeValue"]').fill('');
            const saved2 = page.waitForResponse((x) => /\/api\/v1\/contexts\/\d+/.test(x.url()) && x.request().method() !== 'GET', {timeout: T}).catch(() => null);
            await form2.getByRole('button', {name: 'Save', exact: true}).click();
            const sr2 = await saved2;
            await page.locator('.pkpFormPage__status').filter({hasText: 'Saved'}).first().waitFor({state: 'visible', timeout: 8_000}).catch(() => {});
            r.codeEmptied = {status: sr2 ? sr2.status() : null, rows: contextSetting(app, P, ['publisher', 'location', 'codeType', 'codeValue'])};
            ({s} = await openOnixFromTools(page, app, P, 's6-09-reminder-again'));
            r.reminderAgain = {content: s.content, tabs: s.tabs, lists: s.lists};
            // the details typed again for the next phases
            await go(page, app, `/index.php/${P}/management/settings/context`);
            await page.locator('[name="codeValue"]').first().waitFor({state: 'visible', timeout: T});
            const form3 = page.locator('form').filter({has: page.locator('[name="publisher"]')}).first();
            await form3.locator('[name="codeValue"]').fill('TWP-01');
            const saved3 = page.waitForResponse((x) => /\/api\/v1\/contexts\/\d+/.test(x.url()) && x.request().method() !== 'GET', {timeout: T}).catch(() => null);
            await form3.getByRole('button', {name: 'Save', exact: true}).click();
            await saved3;
            r.dialogsAll = dialogs.slice();
            fact('s6', r);
        }

        // ---------------- thema: the option on, subjects picked on screen, exports at allow / only / off again
        if (on('thema')) {
            const r = {};
            r.tabAllow = (await setThema(page, app, P, 'allow', 'th-01-tab-allow')).reloaded;
            // the published book's Metadata page
            await openPubPage(page, app, P, S.T);
            let box = await termBox(page, 'en');
            r.publishedPage = {editable: await box.isEditable().catch(() => null), chips: await chipsOf(box),
                save: await wf(page).getByRole('button', {name: 'Save', exact: true}).first().isEnabled().catch(() => null)};
            await snap(page, 'th-02-published-metadata', r.publishedPage);
            r.unpublish = await unpublish(page, 'th-03-unpublished');
            await openPubPage(page, app, P, S.T);
            box = await termBox(page, 'en');
            r.fieldBefore = {chips: await chipsOf(box), text: flat(await fieldOf(box).innerText().catch(() => ''))};
            await snap(page, 'th-04-metadata-unpublished', r.fieldBefore);
            await loc(page, 'Workflow Metadata: Subjects input (en)', box);
            // Sweep: a chip picked and left unsaved by the side menu's "Title & Abstract"
            r.unsavedPick = await pickThema(page, box, 'FJH', 'Historical adventure fiction', 'FJH', 'th-05-unsaved-pick');
            const from = dialogs.length;
            await wf(page).getByRole('link', {name: 'Title & Abstract', exact: true}).first().click({timeout: T}).catch((e) => { r.leaveClickError = e.message.slice(0, 120); });
            await idle(page);
            await sleep(800);
            r.leftUnsaved = {dialogs: dialogs.slice(from), url: page.url()};
            await snap(page, 'th-06-left-unsaved', r.leftUnsaved);
            await openPubPage(page, app, P, S.T);
            box = await termBox(page, 'en');
            r.backAfterLeave = {chips: await chipsOf(box), stored: storedSubjects(app, S.T.publicationId)};
            await snap(page, 'th-07-back', r.backAfterLeave);
            // the picks: FJW by word, NH by code, free text, a French category by code
            r.pickWord = await pickThema(page, box, 'adventure', 'Adventure fiction: Westerns', 'FJW', 'th-08-pick-word');
            r.pickCode = await pickThema(page, box, 'NH', 'History', 'NH', 'th-09-pick-code');
            r.free = await enterFree(page, box, 'Harbour myths', 'th-10-free-text');
            const fr = await termBox(page, 'fr_CA');
            r.frVisible = await fr.isVisible().catch(() => null);
            if (r.frVisible) r.pickFr = await pickThema(page, fr, 'NHB', null, 'NHB', 'th-11-pick-fr');
            r.save = await saveForm(page, 'th-12-saved', app, S.T.publicationId);
            box = await termBox(page, 'en');
            r.samePage = {chips: await chipsOf(box)};
            await openPubPage(page, app, P, S.T);
            box = await termBox(page, 'en');
            const frBox = await termBox(page, 'fr_CA');
            r.reloaded = {chips: await chipsOf(box), frChips: await chipsOf(frBox)};
            await snap(page, 'th-13-reloaded', r.reloaded);
            r.publish = await publish(page, 'th-14-published');
            r.storedAfter = storedSubjects(app, S.T.publicationId);
            // exports
            const exportT = async (name) => {
                const {onix} = await openOnixFromTools(page, app, P, `${name}-tool`);
                await tickTitle(onix, new RegExp(TT));
                return exportAndRead(page, app, onix, downloadFrom, name);
            };
            r.e1 = await exportT('e1-allow');
            r.tabOnly = (await setThema(page, app, P, 'only', 'th-15-tab-only')).reloaded;
            r.e2 = await exportT('e2-only');
            r.tabOff = (await setThema(page, app, P, 'off', 'th-16-tab-off')).reloaded;
            r.e3 = await exportT('e3-off-again');
            await openPubPage(page, app, P, S.T);
            box = await termBox(page, 'en');
            r.offPage = {chips: await chipsOf(box), text: flat(await fieldOf(box).innerText().catch(() => '')), stored: storedSubjects(app, S.T.publicationId)};
            await snap(page, 'th-17-metadata-thema-off', r.offPage);
            fact('thema', r);
        }

        // ---------------- locale: a French-language book with two formats, exported beside "Tidewater Tales"
        if (on('locale')) {
            const r = {};
            r.tabAllow = (await setThema(page, app, P, 'allow', 'lo-01-tab-allow')).reloaded;
            if (!S.K) {
                const kb = await app.api.createSubmission({
                    tag: `${P}k`, context: P, submitter: S.au, locale: 'fr_CA', title: {fr_CA: 'Deuxième sondage', en: KS}, abstract: {fr_CA: 'Un résumé.'},
                    submitted: true, decisions: ['skipExternalReview', 'sendToProduction'], published: true,
                    publicationFormats: [{name: 'Ebook'}, {name: 'Hardback'}],
                    subjects: {fr_CA: ['Texte libre', {thema: 'NHD'}, {thema: 'FJW'}], en: [{thema: 'FJ'}]}, keywords: {en: ['english only']},
                });
                S.K = {submissionId: kb.submissionId, publicationId: kb.publicationId, formats: kb.publicationFormats};
                saveState();
            }
            r.storedK = storedSubjects(app, S.K.publicationId);
            r.keywordsK = storedSubjects(app, S.K.publicationId, "submissionKeyword");
            const {onix} = await openOnixFromTools(page, app, P, 'lo-02-tool');
            r.list = await readExportTab(page, onix);
            await tickTitle(onix, new RegExp(TT));
            await tickTitle(onix, /Second Sounding|Deuxième sondage/);
            r.e4 = await exportAndRead(page, app, onix, downloadFrom, 'e4-two-books');
            fact('locale', r);
        }
    } finally {
        await close();
    }
});
