// Helpers of walk.js (issue report docs/issues/pkp-lib-13912-crossref-abstract-paragraphs-merged.md).
// Requiring this file runs nothing. clearDeadProxy, workflowFrame and publishShownVersion are copied
// from ../pubmed-title-html-as-text/lib.js, the Crossref setup and "Export DOIs" from
// ../journal-crossref-file-doi-twice/walk.js and ../cancelled-review-doi-still-deposited/walk.js,
// so this folder stays self-contained.
const fs = require('fs');
const path = require('path');
const {idle, serverLog} = require('../../../probe');

const T = 30_000;
const REPO = path.resolve(__dirname, '../../../../..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 400) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const rel = (u) => (u == null ? u : String(u).replace(/^https?:\/\/[^/]+/, ''));
const ABSTRACT = 'titleAbstract-abstract-control-en';

/**
 * The Preconditions' "the server reaches crossref.org": the test install's config points `[proxy]`
 * at a dead port, which makes every Crossref export fail its schema check. Empty the two keys in the
 * fleet's own config, as a team install has them. Returns the lines before and after.
 */
function clearDeadProxy(app) {
    const file = app.configFile;
    const before = fs.readFileSync(file, 'utf8');
    const after = before
        .replace(/^http_proxy = .*$/m, 'http_proxy = ""')
        .replace(/^https_proxy = .*$/m, 'https_proxy = ""');
    if (after !== before) fs.writeFileSync(file, after);
    const keys = (s) => s.split('\n').filter((l) => /^https?_proxy =/.test(l));
    return {file: path.relative(REPO, file), before: keys(before), after: keys(after)};
}

/** The workflow frame, with the publication group's label per app ("Preprint" on a server). */
function workflowFrame(page, app) {
    const {WorkflowPage} = require('../../../pages/WorkflowPage.js');
    return new WorkflowPage(page, app.contextPath, {labels: {publicationGroup: app.name === 'ops' ? 'Preprint' : 'Publication'}});
}

/**
 * Steps 2-4: Settings › Website › "Plugins": "Crossref Manager Plugin" ticked; DOIs › "Setup":
 * prefix (and the kinds in `kinds`, by label, when offered); "Save"; "Registration": Crossref and
 * the depositor; "Save". Returns what each screen showed and answered.
 */
async function setupCrossref(page, app, {prefix = '10.1234', kinds = []} = {}) {
    const {DoiSettings} = require('../../../pages/DoisPages.js');
    const settings = new DoiSettings(page, app.contextPath);
    const out = {};
    await settings.gotoPlugins('crossrefplugin');
    out.pluginRow = flat(await settings.pluginRow('crossrefplugin').innerText().catch(() => null), 200);
    out.pluginWasOn = await settings.pluginBox('crossrefplugin').isChecked();
    if (!out.pluginWasOn) await settings.setPluginEnabled('crossrefplugin', true);
    await settings.goto('Setup');
    await settings.prefixBox().fill(prefix);
    out.kindsOffered = await settings.kinds().catch(() => null);
    out.kindsTicked = [];
    for (const k of kinds) {
        const box = settings.kindsGroup().getByRole('checkbox', {name: k});
        if (await box.count()) {
            await box.first().check();
            out.kindsTicked.push(String(k));
        }
    }
    const r = await settings.save(settings.setup);
    out.setupSave = r.status();
    await settings.goto('Registration');
    await settings.chooseAgency('Crossref');
    await settings.field('depositorName').fill('Public Knowledge Project');
    await settings.field('depositorEmail').fill('dbarnes@mailinator.com');
    const r2 = await settings.save(settings.registration);
    out.registrationSave = r2.status();
    return out;
}

/**
 * Step 5 (OPS): "Unpost" on the open workflow and its confirmation; returns the answer and the
 * header after it. Also takes "Unpublish".
 */
async function unpostShown(page) {
    const header = page.locator('[data-cy="workflow-controls-right"]').getByRole('button', {name: /^(Unpost|Unpublish)$/});
    await header.first().waitFor({state: 'visible', timeout: T});
    const out = {button: flat(await header.first().innerText())};
    const done = page.waitForResponse((r) => /\/unpublish$/.test(new URL(r.url()).pathname), {timeout: T}).catch(() => null);
    await header.first().click();
    const dlg = page.getByRole('dialog').last();
    await dlg.getByRole('button', {name: /^(Unpost|Unpublish)$/}).last().waitFor({state: 'visible', timeout: T});
    out.window = flat(await dlg.innerText().catch(() => null), 300);
    await dlg.getByRole('button', {name: /^(Unpost|Unpublish)$/}).last().click();
    const r = await done;
    out.status = r ? r.status() : null;
    await idle(page);
    await sleep(800);
    out.head = flat(await page.locator('[data-cy="workflow-controls-right"]').innerText().catch(() => ''), 200);
    return out;
}

/**
 * Steps 5-6: open the submission's workflow on Publication › "Title & Abstract" (the version the
 * workflow opens on), click into "Abstract", select all (Ctrl+A) and type the two paragraphs at a
 * person's pace, Enter between them and Shift+Enter (a line break) before the second's last line;
 * then the italic word selected (Shift+arrows) and Ctrl+I; "Save".
 * Returns the box's HTML before and after, the save's address and status, the "Saved" note and the
 * abstract the save stored (the answer's `abstract.en`).
 */
async function retypeAbstract(page, app, submissionId, parts) {
    const frame = workflowFrame(page, app);
    await frame.gotoEditorial(submissionId);
    await idle(page);
    const entry = app.line === 'stable-3_5_0'
        ? frame.menuLink('Title & Abstract').last()
        : await frame.revealPublicationEntry('Title & Abstract');
    await entry.click();
    await idle(page);
    await page.waitForFunction((id) => !!window.tinymce?.get(id)?.initialized, ABSTRACT, {timeout: T});
    const read = () => page.evaluate((id) => window.tinymce.get(id).getContent(), ABSTRACT);
    const before = await read();
    const inline = await page.evaluate((id) => !!window.tinymce.get(id).inline, ABSTRACT);
    const box = inline ? page.locator(`#${ABSTRACT}`) : page.frameLocator(`#${ABSTRACT}_ifr`).locator('body');
    // The two paragraphs typed plain at a person's pace, then the word selected with the keyboard
    // and put in italics. Typing straight after Ctrl+I lost the caret (the box's first character
    // in italics sent it to the paragraph's start, a first walk on main), so the text goes in
    // first; a try whose box does not read as intended is cleared and typed again (three at most).
    const [before1, italic, after1, second, third] = parts;
    const want = `<p>${before1}<em>${italic}</em>${after1}</p>\n<p>${second}${third ? `<br>${third}` : ''}</p>`;
    const tries = [];
    let after = null;
    for (let i = 0; i < 3; i++) {
        await box.click();
        await sleep(300);
        await page.keyboard.press('Control+A');
        await page.keyboard.press('Delete');
        await sleep(500);
        await page.keyboard.type(before1 + italic + after1, {delay: 80});
        await sleep(800);
        await page.keyboard.press('Enter');
        await sleep(500);
        await page.keyboard.type(second, {delay: 80});
        if (third) {
            await sleep(500);
            await page.keyboard.press('Shift+Enter');
            await sleep(500);
            await page.keyboard.type(third, {delay: 80});
        }
        await sleep(1000);
        await page.keyboard.press('Control+Home');
        await sleep(300);
        for (let k = 0; k < before1.length; k++) await page.keyboard.press('ArrowRight');
        for (let k = 0; k < italic.length; k++) await page.keyboard.press('Shift+ArrowRight');
        await sleep(300);
        await page.keyboard.press('Control+I');
        await sleep(1200);
        after = await read();
        tries.push(after);
        if (after === want) break;
    }
    const saved = page
        .waitForResponse((r) => /\/submissions\/\d+\/publications\/\d+$/.test(new URL(r.url()).pathname) && r.request().method() !== 'GET', {timeout: T})
        .catch(() => null);
    const primary = page.locator('[data-cy="workflow-primary-items"]');
    const save = (await primary.count()) ? primary.getByRole('button', {name: 'Save', exact: true}) : page.locator('form').filter({has: page.locator(`#${ABSTRACT}`)}).getByRole('button', {name: 'Save', exact: true});
    await save.first().click();
    const r = await saved;
    const shown = await page.locator('.pkpFormPage__status', {hasText: 'Saved'}).first().waitFor({state: 'visible', timeout: T}).then(() => 'Saved').catch(() => null);
    await idle(page);
    let stored = null;
    if (r) {
        const body = await r.json().catch(() => null);
        stored = body && body.abstract ? body.abstract.en : null;
    }
    return {before: flat(before, 200), after, tries: tries.length, asIntended: after === want, saveUrl: r ? rel(r.url()) : null, save: r ? r.status() : null, shown, stored};
}

/**
 * Step 7: publish the version the open workflow shows: the header's "Publish" / "Post", then
 * whatever confirms it ("Confirm" in "Review Publishing Details", "Publish" / "Post" in the window
 * that follows), until the publish call answers. Copied from ../pubmed-title-html-as-text/lib.js.
 */
async function publishShownVersion(page) {
    const published = page.waitForResponse(
        (r) => /\/publish$/.test(new URL(r.url()).pathname) && r.request().method() !== 'GET',
        {timeout: 60_000}
    );
    let done = false;
    published.then(() => { done = true; }).catch(() => { done = true; });
    const header = page.locator('[data-cy="workflow-controls-right"]').getByRole('button', {name: /^(Publish|Post|Schedule For Publication)$/});
    await header.first().waitFor({state: 'visible', timeout: T});
    const out = {button: flat(await header.first().innerText()), windows: []};
    await header.first().click();
    for (let i = 0; i < 4 && !done; i++) {
        const btn = page.getByRole('dialog').last().getByRole('button', {name: /^(Confirm|Publish|Post)$/}).last();
        const shown = await btn.waitFor({state: 'visible', timeout: 15_000}).then(() => true).catch(() => false);
        if (done) break;
        if (!shown) continue;
        await sleep(600);
        out.windows.push(flat(await page.getByRole('dialog').last().innerText().catch(() => null), 500));
        await btn.click();
        await sleep(1200);
    }
    const r = await published.catch(() => null);
    out.publish = r ? r.status() : null;
    out.publishUrl = r ? rel(r.url()) : null;
    await idle(page);
    await sleep(1000);
    return out;
}

/** Step 8: DOIs page, the work ticked, "Assign DOIs" confirmed; returns the answer's status. */
async function assignDois(page, app, id) {
    const {DoisPage} = require('../../../pages/DoisPages.js');
    const dois = new DoisPage(page, app.contextPath);
    await dois.goto();
    await dois.row(id).waitFor({timeout: T});
    const r = await dois.runBulk('Assign DOIs', [id]);
    await sleep(600);
    return {status: r.status()};
}

/**
 * Step 9: DOIs page, the work ticked, "Export DOIs" in "Bulk Actions", the window's "Export DOIs".
 * Returns the window's words, the export answer, every file the browser downloaded (saved as
 * `<label>-<n>.xml` in the run folder, with its text) and the server log's error lines.
 */
async function exportDois(page, app, id, label, outFile) {
    const {DoisPage} = require('../../../pages/DoisPages.js');
    const dois = new DoisPage(page, app.contextPath);
    const log = serverLog(app);
    const from = log.mark();
    await dois.goto();
    await dois.row(id).waitFor({timeout: T});
    await dois.tick([id]);
    const dialog = await dois.chooseBulkAction('Export DOIs');
    const question = flat(await dialog.innerText(), 400);
    const downloads = [];
    const onDl = (d) => downloads.push(d);
    page.on('download', onDl);
    const answered = page.waitForResponse((r) => /\/api\/v1\/dois\/submissions\/export/.test(r.url()) && r.request().method() !== 'GET', {timeout: 120_000});
    await dialog.getByRole('button', {name: 'Export DOIs', exact: true}).click();
    const r = await answered;
    const out = {question, request: `${r.request().method()} ${rel(r.url())}`, status: r.status(), body: flat(await r.text().catch(() => ''), 900)};
    let want = 0;
    try { want = (JSON.parse(await r.text()).temporaryFileIds || []).length; } catch (e) { want = 0; }
    for (let i = 0; i < 30 && downloads.length < want; i++) await sleep(500);
    await sleep(1500);
    page.off('download', onDl);
    out.files = [];
    for (const [i, d] of downloads.entries()) {
        const to = outFile(`${label}-${i + 1}.xml`);
        await d.saveAs(to);
        const xml = fs.readFileSync(to, 'utf8');
        out.files.push({name: d.suggestedFilename(), url: rel(d.url()), saved: path.relative(REPO, to), bytes: xml.length, xml});
    }
    out.windows = await page.getByRole('dialog').allInnerTexts().then((a) => a.map((x) => flat(x, 600))).catch(() => []);
    await dois.errorDialog().getByRole('button', {name: 'OK', exact: true}).click({timeout: 2000}).catch(() => {});
    out.log = log.since(from);
    return out;
}

/** Every `<jats:abstract>` element of a Crossref file, verbatim. */
function abstractsOf(xml) {
    if (!xml) return [];
    return xml.match(/<jats:abstract\b[\s\S]*?<\/jats:abstract>/g) || [];
}

/** Every `<titles>` element of a Crossref file, verbatim. */
function titlesOf(xml) {
    if (!xml) return [];
    return xml.match(/<titles>[\s\S]*?<\/titles>/g) || [];
}

/** A Crossref file with its batch id and timestamp blanked, for a comparison of two exports. */
function comparable(xml) {
    return (xml || '')
        .replace(/<doi_batch_id>[^<]*<\/doi_batch_id>/, '<doi_batch_id/>')
        .replace(/<timestamp>[^<]*<\/timestamp>/, '<timestamp/>');
}

module.exports = {T, REPO, sleep, flat, rel, clearDeadProxy, workflowFrame, setupCrossref, unpostShown, retypeAbstract, publishShownVersion, assignDois, exportDois, abstractsOf, titlesOf, comparable};
