// Helpers of walk.js (issue report docs/issues/pkp-lib-13246-crossref-export-fails-on-sandbox-orcid.md).
// Requiring this file runs nothing. clearDeadProxy, workflowFrame, setupCrossref, assignDois and
// exportDois are copied from ../crossref-abstract-paragraphs-merged/lib.js; setOrcidMember and the
// verified-iD SQL from ../publish-without-issue-orcid-contributor-error/lib.js, so this folder stays
// self-contained.
const fs = require('fs');
const path = require('path');
const {idle, screen, shot, sql, serverLog} = require('../../../probe');

const T = 30_000;
const REPO = path.resolve(__dirname, '../../../../..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 400) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const rel = (u) => (u == null ? u : String(u).replace(/^https?:\/\/[^/]+/, ''));

/**
 * Settings › Users & Roles › "ORCID": tick "Enable ORCID functionality", "ORCID API"
 * "Member Sandbox", a Client ID and Secret, "Save". Returns what the tab showed and the save.
 */
async function setOrcidMember(page, app, {apiType = 'memberSandbox'} = {}) {
    await page.goto(app.url(`/index.php/${app.contextPath}/management/settings/access`));
    await idle(page);
    const tab = page.getByRole('tab', {name: 'ORCID', exact: true});
    await tab.click();
    const box = page.getByRole('checkbox', {name: 'Enable ORCID functionality'});
    await box.waitFor({state: 'visible', timeout: T});
    if (!(await box.isChecked())) await box.check();
    const api = page.locator('select[name="orcidApiType"]');
    await api.waitFor({state: 'visible', timeout: T});
    await api.selectOption(apiType);
    await page.locator('input[name="orcidClientId"]').fill('APP-0000000000000000');
    await page.locator('input[name="orcidClientSecret"]').fill('00000000-0000-0000-0000-000000000000');
    const out = {apiChoice: flat(await api.locator('option:checked').innerText().catch(() => null), 60)};
    const saved = page.waitForResponse((r) => /\/api\/v1\/contexts\/\d+/.test(r.url()) && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
    await page.locator('[id="orcidSettings"]').getByRole('button', {name: 'Save', exact: true}).click();
    const r = await saved;
    out.save = r ? r.status() : null;
    out.savedStatus = await page.locator('[role="status"]:has-text("Saved")').first().waitFor({timeout: 10_000}).then(() => true).catch(() => false);
    out.stored = sql(app, `select setting_name, setting_value from ${app.contextTables.settings} where setting_name in ('orcidEnabled','orcidApiType','orcidClientId') order by 1`);
    return out;
}

/**
 * The precondition only ORCID's sign-in creates: the contributor's verified iD and access token,
 * written as PKP\orcid\actions\VerifyIdentityWithOrcid::setIdentityData() and saveIdentityData()
 * store them (author_settings, locale '', the token's expiry as Carbon::toDateTimeString()).
 * `orcid` is the iD URI as OrcidManager::getOrcidUrl() . <iD> builds it. Returns the SQL and the rows.
 */
function seedVerifiedOrcid(app, submissionId, email, orcid) {
    const statement = `INSERT INTO author_settings (author_id, locale, setting_name, setting_value)
SELECT a.author_id, '', v.setting_name, v.setting_value
FROM authors a
JOIN submissions s ON s.current_publication_id = a.publication_id
CROSS JOIN (
  SELECT 'orcid' AS setting_name, '${orcid}' AS setting_value
  UNION ALL SELECT 'orcidIsVerified', '1'
  UNION ALL SELECT 'orcidAccessToken', '00000000-1111-2222-3333-444444444444'
  UNION ALL SELECT 'orcidAccessScope', '/activities/update'
  UNION ALL SELECT 'orcidRefreshToken', '55555555-6666-7777-8888-999999999999'
  UNION ALL SELECT 'orcidAccessExpiresOn', '2046-10-01 00:00:00'
) v
WHERE s.submission_id = ${submissionId}
  AND a.email = '${email}';`;
    const result = sql(app, statement);
    const rows = sql(app, `select a.author_id, s.setting_name, s.setting_value from authors a join author_settings s on s.author_id=a.author_id where a.email='${email}' and a.publication_id=(select current_publication_id from submissions where submission_id=${submissionId}) and s.setting_name like 'orcid%' order by 2`);
    return {statement, result, rows: rows.split('\n')};
}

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

/** DOIs page, the works ticked (one id or several), "Assign DOIs" confirmed; returns the answer's status. */
async function assignDois(page, app, id) {
    const {DoisPage} = require('../../../pages/DoisPages.js');
    const dois = new DoisPage(page, app.contextPath);
    const ids = [].concat(id);
    await dois.goto();
    for (const i of ids) await dois.row(i).waitFor({timeout: T});
    const r = await dois.runBulk('Assign DOIs', ids);
    await sleep(600);
    return {status: r.status()};
}

/**
 * DOIs page, the works ticked (one id or several), "Export DOIs" in "Bulk Actions", the window's "Export DOIs".
 * Returns the window's words, the export answer, every file the browser downloaded (saved as
 * `<label>-<n>.xml` in the run folder, with its text) and the server log's error lines.
 */
async function exportDois(page, app, id, label, outFile) {
    const {DoisPage} = require('../../../pages/DoisPages.js');
    const dois = new DoisPage(page, app.contextPath);
    const log = serverLog(app);
    const from = log.mark();
    const ids = [].concat(id);
    await dois.goto();
    for (const i of ids) await dois.row(i).waitFor({timeout: T});
    await dois.tick(ids);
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

/** Every `<person_name>` element of a Crossref file, verbatim. */
function personNamesOf(xml) {
    if (!xml) return [];
    return xml.match(/<person_name\b[\s\S]*?<\/person_name>/g) || [];
}

/** The DOIs of the works a Crossref file holds. */
function doisOf(xml) {
    if (!xml) return [];
    return (xml.match(/<doi>[^<]*<\/doi>/g) || []).map((d) => d.replace(/<\/?doi>/g, ''));
}

module.exports = {T, REPO, sleep, flat, rel, setOrcidMember, seedVerifiedOrcid, clearDeadProxy, workflowFrame, setupCrossref, assignDois, exportDois, personNamesOf, doisOf};
