// Helpers of walk.js (issue report docs/issues/pkp-lib-13415-doi-export-invalid-xml-no-message.md).
// Requiring this file runs nothing. clearDeadProxy, workflowFrame, setupCrossref, unpostShown and
// publishShownVersion are copied from ../crossref-abstract-paragraphs-merged/lib.js; openPage,
// openContributorEdit and saveContributor (cut to the name) from ../affiliations-print-out-of-order/lib.js;
// assignDois and exportDois from ../crossref-export-fails-on-sandbox-orcid/lib.js, so this folder
// stays self-contained. Every step drives the screens a person uses.
const fs = require('fs');
const path = require('path');
const {idle, serverLog} = require('../../../probe');

const T = 30_000;
const REPO = path.resolve(__dirname, '../../../../..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 400) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const rel = (u) => (u == null ? u : String(u).replace(/^https?:\/\/[^/]+/, ''));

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
 * prefix; "Save"; "Registration": Crossref and the depositor; "Save".
 */
async function setupCrossref(page, app, {prefix = '10.1234'} = {}) {
    const {DoiSettings} = require('../../../pages/DoisPages.js');
    const settings = new DoiSettings(page, app.contextPath);
    const out = {};
    await settings.gotoPlugins('crossrefplugin');
    out.pluginWasOn = await settings.pluginBox('crossrefplugin').isChecked();
    if (!out.pluginWasOn) await settings.setPluginEnabled('crossrefplugin', true);
    await settings.goto('Setup');
    await settings.prefixBox().fill(prefix);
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

/** Step 5: "Unpublish" ("Unpost") on the open workflow and its confirmation. */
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

/** A workflow menu entry of the newest version (main has version nodes, 3.5 none), pressed. */
async function openPage(wf, page, sub, label) {
    await wf.gotoEditorial(sub);
    await idle(page);
    await wf.expandLatestVersionNode().catch(() => {});
    const links = wf.menuLink(label);
    const n = await links.count();
    for (let i = n - 1; i >= 0; i--) {
        if (await links.nth(i).isVisible().catch(() => false)) {
            await links.nth(i).click();
            await idle(page);
            await sleep(500);
            return true;
        }
    }
    return false;
}

/**
 * Step 6: Publication › "Contributors", "Edit" on the contributor, the English "Family Name" set to
 * `family`, "Save". Returns the field before, what the save sent and answered, and the list after.
 */
async function renameContributor(page, app, sub, name, family) {
    const wf = workflowFrame(page, app);
    const out = {opened: await openPage(wf, page, sub, 'Contributors')};
    const item = wf.dialog().locator('li.listPanel__item, tr').filter({hasText: name}).first();
    await item.waitFor({timeout: T});
    await item.getByRole('button', {name: /^Edit/}).first().click();
    const dlg = page.getByRole('dialog', {name: 'Edit', exact: true});
    await dlg.waitFor({timeout: T});
    await idle(page);
    const box = dlg.locator('input[name^="familyName"]').first();
    await box.waitFor({timeout: T});
    out.field = await box.getAttribute('name');
    out.before = await box.inputValue();
    await box.fill(family);
    out.typedLength = (await box.inputValue()).length;
    const answer = page
        .waitForResponse((r) => /\/contributors\/\d+/.test(r.url()) && r.request().method() === 'POST', {timeout: T})
        .catch(() => null);
    await dlg.getByRole('button', {name: 'Save', exact: true}).click();
    const r = await answer;
    out.save = r ? r.status() : null;
    if (r) {
        const j = await r.json().catch(() => null);
        out.storedFamilyName = j && j.familyName ? j.familyName.en : null;
    }
    await dlg.waitFor({state: 'hidden', timeout: T}).catch(() => {});
    await idle(page);
    out.list = flat(await wf.dialog().locator('li.listPanel__item, tbody tr').filter({hasText: 'Karbasizaed'}).first().innerText().catch(() => null), 300);
    return out;
}

/**
 * Step 7: publish the version the open workflow shows: the header's "Publish" / "Post", then
 * whatever confirms it ("Confirm" in "Review Publishing Details", "Publish" / "Post" in the window
 * that follows), until the publish call answers.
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
    await idle(page);
    await sleep(1000);
    out.head = flat(await page.locator('[data-cy="workflow-controls-right"]').innerText().catch(() => ''), 200);
    return out;
}

/** Step 8: DOIs page, the works ticked, "Assign DOIs" confirmed; returns the answer's status. */
async function assignDois(page, app, ids) {
    const {DoisPage} = require('../../../pages/DoisPages.js');
    const dois = new DoisPage(page, app.contextPath);
    ids = [].concat(ids);
    await dois.goto();
    for (const i of ids) await dois.row(i).waitFor({timeout: T});
    const r = await dois.runBulk('Assign DOIs', ids);
    await sleep(600);
    return {status: r.status()};
}

/**
 * Steps 9-10: DOIs page, the work ticked, "Export DOIs" in "Bulk Actions", the window's "Export DOIs".
 * Returns the window's words, the export answer, the windows open after it (and whether the
 * confirmation is still among them), every file the browser downloaded (saved as `<label>-<n>.xml`),
 * the notices, and the server log's error lines. Leaves an "Error" window open for the caller's
 * screen(); closeErrorWindow() presses its "OK".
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
    const text = await r.text().catch(() => '');
    const out = {question, request: `${r.request().method()} ${rel(r.url())}`, status: r.status(), body: flat(text, 1500)};
    let want = 0;
    try { want = (JSON.parse(text).temporaryFileIds || []).length; } catch (e) { want = 0; }
    for (let i = 0; i < 30 && downloads.length < want; i++) await sleep(500);
    await sleep(2000);
    page.off('download', onDl);
    out.files = [];
    for (const [i, d] of downloads.entries()) {
        const to = outFile(`${label}-${i + 1}.xml`);
        await d.saveAs(to);
        const xml = fs.readFileSync(to, 'utf8');
        out.files.push({name: d.suggestedFilename(), saved: path.relative(REPO, to), bytes: xml.length, surnames: (xml.match(/<surname>[^<]*<\/surname>/g) || [])});
    }
    out.windows = await page.getByRole('dialog').allInnerTexts().then((a) => a.map((x) => flat(x, 1200))).catch(() => []);
    out.confirmationStillOpen = out.windows.some((w) => /You are about to export/i.test(w));
    out.log = log.since(from);
    return out;
}

/** The "Error" window's "OK", when one is open. */
async function closeErrorWindow(page, app) {
    const {DoisPage} = require('../../../pages/DoisPages.js');
    const dois = new DoisPage(page, app.contextPath);
    const ok = dois.errorDialog().getByRole('button', {name: 'OK', exact: true});
    if (!(await ok.count())) return {closed: false};
    await ok.click({timeout: 3000}).catch(() => {});
    await sleep(600);
    return {closed: true, windowsAfter: await page.getByRole('dialog').count()};
}

module.exports = {T, REPO, sleep, flat, rel, clearDeadProxy, workflowFrame, setupCrossref, unpostShown, openPage, renameContributor, publishShownVersion, assignDois, exportDois, closeErrorWindow};
