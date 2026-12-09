// U40 claim check, chunk I1 (housekeeping 2026-12-09): incidentals row 2026-12-08, the "License Terms"
// box's caret. Spec: docs/specs/U40-publication-metadata.md — Settings bullet
// "Settings › Distribution › License" (528–537, footnote m), the IDs the row bears on: Rules 11 and 15.
//
// One scratch context per app and run, its manager signed in through the context's login page,
// Settings › Distribution › "License" tab:
//   fresh    the tab as a fresh context shows it (holder radios, License radios, License Terms, OJS year basis).
//            The axis the r1 drive found: text TYPED into the box ending in a space before the press
//            (typed-*), against text set through the editor (text-*) and typed text with no space (typed-nospace).
//   empty    the empty "License Terms" box: clicked, the toolbar's "Bold" pressed (nothing selected),
//            "Hello" typed key by key; the editor's HTML and caret read. Then "Italic" the same way.
//   text     the box holding "Existing text." with the caret at its end (End key): "Bold" pressed, "word"
//            typed; read. Again with "Italic", and with the text typed by keyboard first (typed-bold). Control: the same with no format button (plain typing),
//            and with the keyboard's Ctrl+B instead of the button.
//   slow     the "Bold" leg again, typed with 250 ms between keys (the axis: typing speed).
//   save     what the box holds saved (Save), read on the same page, then after a reload.
//   leave    a change typed, left unsaved by the side menu's "Website": dialogs recorded.
//   control  a second rich-text box on another settings screen (Settings › Website › Appearance ›
//            "Setup" › "Page Footer"), "Existing text. " typed, "Bold", "word" there, to tell a License-Terms-only fault from a general one.
//
//   PROBE_RUN=r1 PROBE_FEATURE=U40 PROBE_AGENT=ccI1 bin/app-lock.sh shared <app> -- \
//       node bin/probe.js <app> shared/playwright/checks/U40/I1/i1.js        (then PROBE_RUN=r2; app = ojs|omp|ops)
//   PART=control runs the control alone (facts-control-<run>-<app>.json); default PART=all.
//   Facts land in outFile('facts.json') (facts-<run>-<app>.json); snapshots i1-<step>-<run>-<app>.json/.png.
// No assertions: the script records, the reader judges.
const fs = require('fs');
const {forEachApp, launch, signIn, screen, shot, record, loc, idle, tag, outFile} = require('../../../probe');

const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));

forEachApp(async (app) => {
    const facts = {};
    const PART = process.env.PART || 'all';
    const file = outFile(PART === 'all' ? 'facts.json' : `facts-${PART}.json`);
    const fact = (k, v) => { facts[k] = v; fs.writeFileSync(file, JSON.stringify(facts, null, 1)); console.log(`[${app.name}] ${k}`, JSON.stringify(v).slice(0, 900)); };
    const cu = (ctx, p = '') => app.url(`/index.php/${ctx}${p}`);

    const {page} = await launch(app);
    const dialogs = [];
    page.on('dialog', async (d) => {
        dialogs.push({at: Date.now(), type: d.type(), message: flat(d.message(), 200)});
        if (d.type() === 'beforeunload') await d.accept().catch(() => {}); else await d.dismiss().catch(() => {});
    });
    async function snap(name, extra) {
        let s;
        try { s = await screen(page); } catch (e) { s = {url: page.url(), screenError: flat(e.message, 300)}; }
        if (extra) s.facts = extra;
        record(`i1-${name}`, s);
        await shot(page, `i1-${name}`).catch(() => {});
        return `i1-${name}`;
    }

    const t = tag('u40i1');
    const C = await app.api.createContext({tag: t, users: [{username: `${t}mg`, roles: ['manager'], givenName: 'Mona', familyName: 'Manager'}]});
    fact('context', {path: C.path});
    await signIn(page, `${t}mg`, {contextPath: C.path});

    // the field's wrapper and its editor
    const field = (label) => page.locator('.pkpFormField').filter({has: page.locator('label, .pkpFormFieldLabel, legend').filter({hasText: label})}).first();
    async function editorOf(label) {
        const w = field(label);
        await w.waitFor({state: 'visible', timeout: T});
        const id = await w.evaluate((el) => {
            const ed = (window.tinymce ? window.tinymce.get() : []).find((e) => el.contains(e.getContainer()) || el.contains(e.getElement()));
            return ed ? ed.id : null;
        });
        return {w, id};
    }
    const read = (id) => page.evaluate((i) => {
        const ed = window.tinymce && window.tinymce.get(i);
        if (!ed) return null;
        const rng = ed.selection.getRng();
        const node = rng.startContainer;
        // the caret's place: characters of the body's text before it
        let before = null;
        try { const r = ed.getDoc().createRange(); r.selectNodeContents(ed.getBody()); r.setEnd(rng.startContainer, rng.startOffset); before = r.toString().length; } catch (e) { before = String(e); }
        return {html: ed.getContent(), text: ed.getBody().textContent, caretAt: before, textLength: ed.getBody().textContent.length,
            caretNode: node.nodeName + (node.nodeType === 3 ? `"${node.textContent}"` : ''), bold: ed.queryCommandState('Bold'), italic: ed.queryCommandState('Italic')};
    }, id);
    const setContent = (id, html) => page.evaluate(([i, h]) => { const ed = window.tinymce.get(i); ed.setContent(h); ed.fire('change'); }, [id, html]);
    async function focusEnd(id) {
        const frame = page.frameLocator(`#${id}_ifr`);
        await frame.locator('body').click();
        await page.keyboard.press('Control+End');
        await sleep(200);
    }

    async function openLicense() {
        await page.goto(cu(C.path, '/management/settings/distribution'));
        await idle(page);
        await page.getByRole('tab', {name: 'License', exact: true}).click();
        await idle(page);
        await sleep(800);
    }

    if (PART === 'all') {
    // fresh
    await openLicense();
    const fresh = await page.evaluate(() => [...document.querySelectorAll('input[type=radio]')].filter((r) => r.offsetParent)
        .map((r) => ({name: r.name, value: r.value, checked: r.checked, label: (r.closest('label') || {}).innerText})));
    const otherUrl = await page.locator('input[name="licenseUrl"][type="text"], input[type="url"]').first().inputValue().catch(() => null);
    fact('fresh', {radios: fresh, otherUrl});
    await snap(`fresh-license-tab`, {radios: fresh});

    const {w, id} = await editorOf('License Terms');
    fact('editor', {id, toolbar: await w.getByRole('button').allInnerTexts().catch(() => null),
        buttons: await w.locator('[role="button"], button').evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label') || b.title || b.innerText).filter(Boolean))});
    await loc(page, 'License tab: "License Terms" field wrapper', w);
    await loc(page, 'License Terms: toolbar "Bold"', w.getByRole('button', {name: 'Bold', exact: true}));
    const button = (name) => w.getByRole('button', {name, exact: true});

    async function leg(name, {start, fmt, keys, delay = 60, prefix}) {
        await setContent(id, start);
        await focusEnd(id);
        if (prefix) { await page.keyboard.type(prefix, {delay: 60}); await sleep(400); }
        const pre = await read(id);
        if (fmt === 'button-bold') await button('Bold').click();
        if (fmt === 'button-italic') await button('Italic').click();
        if (fmt === 'ctrl-b') await page.keyboard.press('Control+b');
        await sleep(200);
        const afterPress = await read(id);
        const steps = [];
        for (const ch of keys) {
            await page.keyboard.type(ch, {delay: 0});
            await sleep(delay);
            const r = await read(id);
            steps.push({typed: ch, text: r.text, caretAt: r.caretAt});
        }
        await sleep(500);
        const out = {start, prefix, fmt, keys, delay, pre, afterPress, steps, final: await read(id)};
        fact(`leg.${name}`, out);
        await snap(`leg-${name}`, {final: out.final});
        return out;
    }

    await leg('empty-bold', {start: '', fmt: 'button-bold', keys: 'Hello'});
    await leg('empty-italic', {start: '', fmt: 'button-italic', keys: 'Hello'});
    await leg('text-bold', {start: '<p>Existing text.</p>', fmt: 'button-bold', keys: 'word'});
    await leg('text-italic', {start: '<p>Existing text.</p>', fmt: 'button-italic', keys: 'word'});
    await leg('typed-bold', {start: '', prefix: 'Existing text. ', fmt: 'button-bold', keys: 'word'});
    await leg('typed-italic', {start: '', prefix: 'Existing text. ', fmt: 'button-italic', keys: 'word'});
    await leg('typed-nospace-bold', {start: '', prefix: 'Existing text.', fmt: 'button-bold', keys: 'word'});
    await leg('typed-plain-space', {start: '', prefix: 'Existing text. ', fmt: null, keys: 'word'});
    await leg('typed-ctrlb', {start: '', prefix: 'Existing text. ', fmt: 'ctrl-b', keys: 'word'});
    await leg('typed-bold-slow', {start: '', prefix: 'Existing text. ', fmt: 'button-bold', keys: 'word', delay: 250});
    await leg('text-plain', {start: '<p>Existing text.</p>', fmt: null, keys: 'word'});
    await leg('text-ctrlb', {start: '<p>Existing text.</p>', fmt: 'ctrl-b', keys: 'word'});
    await leg('text-bold-slow', {start: '<p>Existing text.</p>', fmt: 'button-bold', keys: 'word', delay: 250});
    await leg('empty-bold-slow', {start: '', fmt: 'button-bold', keys: 'Hello', delay: 250});

    // save: what the last leg left, saved, read at once and after a reload
    const form = page.locator('form').filter({has: w}).first();
    const t0 = Date.now();
    const resp = page.waitForResponse((r) => /\/api\/v1\/contexts\/\d+$/.test(r.url()) && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
    await form.getByRole('button', {name: 'Save', exact: true}).click();
    const r = await resp;
    await idle(page);
    const savedSame = await read(id);
    fact('save', {status: r ? r.status() : 'no request', samePage: savedSame});
    await snap('save-same-page', {samePage: savedSame});
    await openLicense();
    const ed2 = await editorOf('License Terms');
    const reloaded = await read(ed2.id);
    fact('save.reload', reloaded);
    await snap('save-reloaded', {reloaded});

    // leave: a change unsaved, the side menu's "Website"
    await focusEnd(ed2.id);
    await page.keyboard.type(' unsaved', {delay: 40});
    await sleep(300);
    const t1 = Date.now();
    await page.locator('nav, .app__nav, [role="navigation"]').getByRole('link', {name: 'Website', exact: true}).first().click().catch((e) => fact('leave.clickErr', flat(e.message, 200)));
    await sleep(1500);
    await idle(page).catch(() => {});
    fact('leave', {url: page.url(), dialogs: dialogs.filter((d) => d.at >= t1).map(({at, ...x}) => x)});
    await snap('leave-website');
    await openLicense();
    const ed3 = await editorOf('License Terms');
    fact('leave.back', await read(ed3.id));
    }

    // control: another rich-text box, Website › Appearance › "Page footer"
    try {
        await page.goto(cu(C.path, '/management/settings/website'));
        await idle(page);
        await page.getByRole('tab', {name: 'Appearance', exact: true}).click();
        await idle(page); await sleep(800);
        // two visible "Setup" tabs: the page's own and Appearance's sub-tab, which comes later in the DOM
        const setup = page.getByRole('tab', {name: 'Setup', exact: true});
        if (await setup.count()) { await setup.last().click(); await idle(page); await sleep(800); }
        const cw = page.locator('.pkpFormField--richTextarea:visible').filter({hasText: 'Page Footer'}).first();
        await cw.waitFor({state: 'visible', timeout: T});
        await snap('control-page-footer-before');
        const cid = await cw.evaluate((el) => { const ed = window.tinymce.get().find((e) => el.contains(e.getContainer())); return ed ? ed.id : null; });
        await setContent(cid, '');
        await focusEnd(cid);
        await page.keyboard.type('Existing text. ', {delay: 60});
        await sleep(400);
        await cw.getByRole('button', {name: 'Bold', exact: true}).click();
        await sleep(200);
        const steps = [];
        for (const ch of 'word') { await page.keyboard.type(ch); await sleep(60); const x = await read(cid); steps.push({typed: ch, text: x.text, caretAt: x.caretAt}); }
        fact('control.footer', {id: cid, steps, final: await read(cid)});
        await snap('control-page-footer');
    } catch (e) {
        fact('control.footer.err', flat(e.message, 300));
    }
});
