// Helpers for walk.js (pkp-lib#8920 refresh, issue reporter ir1207a, 2026-12-07). Requiring this
// runs nothing. The ORCID settings, verified-iD SQL, on-screen publish and orcid.log reader are
// copied from shared/playwright/checks/U04/H21/deposits.js, so this folder stays self-contained.
const fs = require('fs');
const path = require('path');
const {spawn} = require('child_process');
const {screen, shot, idle, sql} = require('../../../probe');

const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 400) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));

/** The dataset items the Steps name (dataset.md). */
const EDIT = {
    ojs: {sid: 5, title: 'Genetic transformation of forest trees', email: 'ddiouf@mailinator.com', contributor: 'Diaga Diouf'},
    ops: {sid: 1, title: 'The influence of lactation on the quantity and quality of cashmere production', email: 'ccorino@mailinator.com', contributor: 'Carlo Corino'},
    omp: {sid: 4, title: 'How Canadians Communicate: Contexts of Canadian Popular Culture'},
};
const IMPORT = {
    ojs: {sid: 17, title: 'Antimicrobial, heavy metal resistance and plasmid profile of coliforms isolated from nosocomial infections in a hospital in Isfahan, Iran'},
    ops: {sid: 17, title: 'Antimicrobial, heavy metal resistance and plasmid profile of coliforms isolated from nosocomial infections in a hospital in Isfahan, Iran'},
    omp: {sid: 5, title: 'Bomb Canada and Other Unkind Remarks in the American Media'},
};
const NATIVE = {
    ojs: {exportTab: 'Export Articles', exportButton: 'Export Articles', importResults: 'Import Results'},
    omp: {exportTab: 'Export', exportButton: 'Export Submissions', importResults: 'Results'},
    ops: {exportTab: 'Export Preprints', exportButton: 'Export Preprints', importResults: 'Import Results'},
};
const VIEW = {ojs: 'article/view', omp: 'catalog/book', ops: 'preprint/view'};

/** Settings › Users & Roles › "ORCID": on, "Member Sandbox", a client, request log "All", "Save". */
async function setOrcidMember(page, app, rec) {
    await page.goto(app.url(`/index.php/${app.contextPath}/management/settings/access`));
    await idle(page);
    await page.getByRole('tab', {name: 'ORCID', exact: true}).click();
    const box = page.getByRole('checkbox', {name: 'Enable ORCID functionality'});
    await box.waitFor({state: 'visible', timeout: T});
    if (!(await box.isChecked())) await box.check();
    const api = page.locator('select[name="orcidApiType"]');
    await api.waitFor({state: 'visible', timeout: T});
    await api.selectOption('memberSandbox');
    await page.locator('input[name="orcidClientId"]').fill('APP-0000000000000000');
    await page.locator('input[name="orcidClientSecret"]').fill('00000000-0000-0000-0000-000000000000');
    const level = page.locator('select[name="orcidLogLevel"]');
    const out = {};
    if (await level.isVisible().catch(() => false)) {
        out.logLevelOptions = await level.locator('option').allInnerTexts();
        await level.selectOption({label: 'All'});
    }
    rec('01-orcid-tab', await screen(page));
    const saved = page.waitForResponse((r) => /\/api\/v1\/contexts\/\d+/.test(r.url()) && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
    await page.locator('[id="orcidSettings"]').getByRole('button', {name: 'Save', exact: true}).click();
    const r = await saved;
    out.save = r ? r.status() : null;
    await sleep(1000);
    rec('01-orcid-saved', await screen(page));
    out.stored = sql(app, `select setting_name, setting_value from ${app.contextTables.settings} where setting_name in ('orcidEnabled','orcidApiType','orcidClientId','orcidLogLevel') order by 1`).split('\n');
    return out;
}

/** The SQL of the Steps' precondition: what VerifyIdentityWithOrcid::setIdentityData()/saveIdentityData() store. */
function verifiedOrcidSql(sid, email) {
    return `INSERT INTO author_settings (author_id, locale, setting_name, setting_value)
SELECT a.author_id, '', v.setting_name, v.setting_value
FROM authors a JOIN submissions s ON s.current_publication_id = a.publication_id
CROSS JOIN (
  SELECT 'orcid' AS setting_name, 'https://sandbox.orcid.org/0000-0002-1825-0097' AS setting_value
  UNION ALL SELECT 'orcidIsVerified', '1'
  UNION ALL SELECT 'orcidAccessToken', '00000000-1111-2222-3333-444444444444'
  UNION ALL SELECT 'orcidAccessScope', '/activities/update'
  UNION ALL SELECT 'orcidRefreshToken', '55555555-6666-7777-8888-999999999999'
  UNION ALL SELECT 'orcidAccessExpiresOn', '2046-10-01 00:00:00'
) v WHERE s.submission_id = ${sid} AND a.email = '${email}';`;
}
function seedVerifiedOrcid(app, sid, email) {
    sql(app, verifiedOrcidSql(sid, email));
    return orcidRows(app, sid, email);
}
function orcidRows(app, sid, email) {
    return sql(app, `select s.setting_name, s.setting_value from authors a join author_settings s on s.author_id=a.author_id where a.email='${email}' and a.publication_id=(select current_publication_id from submissions where submission_id=${sid}) and s.setting_name like 'orcid%' order by 1`).split('\n');
}

/** Publish (OJS, into "Vol. 1 No. 2 (2014)") or post (OPS) through the workflow, as the signed-in editor. */
async function publishOnScreen(page, app, sid, rec) {
    const out = {};
    const issue = /Vol\. 1 No\. 2 \(2014\)/;
    const answered = [];
    const onResp = (r) => { if (/\/publications\/\d+\/publish/.test(r.url()) && r.request().method() !== 'GET') answered.push({status: r.status(), url: r.url().replace(/^https?:\/\/[^/]+/, '')}); };
    page.on('response', onResp);
    try {
        await page.goto(app.url(`/index.php/${app.contextPath}/dashboard/editorial?workflowSubmissionId=${sid}`));
        await idle(page);
        if (app.line !== 'stable-3_5_0' && app.name === 'ojs') {
            const {PublicationScreen} = require(path.join(app.suiteDir, 'pages', 'PublicationMetadataPages.js'));
            const pub = new PublicationScreen(page, app.contextPath);
            await pub.openEntry('Title & Abstract');
            await idle(page);
            rec('02-before-publish', await screen(page));
            await pub.publish({backIssueLabel: issue});
        } else if (app.line !== 'stable-3_5_0' && app.name === 'ops') {
            const {postPreprint} = require(path.join(app.suiteDir, 'pages', 'PublicationPages.js'));
            rec('02-before-publish', await screen(page));
            await postPreprint(page);
        } else {
            const tabs = page.getByRole('link', {name: 'Title & Abstract', exact: true});
            await tabs.first().waitFor({state: 'visible', timeout: T}).catch(() => {});
            if (await tabs.first().isVisible().catch(() => false)) await tabs.first().click();
            await idle(page);
            rec('02-before-publish', await screen(page));
            const label = app.name === 'ops' ? 'Post' : 'Schedule For Publication';
            const button = page.getByRole('button', {name: label, exact: true}).first();
            await button.waitFor({state: 'visible', timeout: T});
            await button.click();
            await sleep(1500);
            await idle(page);
            const issueSelect = page.locator('select[name="issueId"]').last();
            if (await issueSelect.isVisible().catch(() => false)) {
                rec('02-select-issue', await screen(page));
                const opt = issueSelect.locator('option').filter({hasText: issue});
                await issueSelect.selectOption((await opt.first().getAttribute('value')) || '');
                const form = page.locator('form').filter({has: issueSelect}).last();
                await form.getByRole('button', {name: 'Save', exact: true}).click();
                await sleep(2000);
                await idle(page);
            }
            const confirmLabel = app.name === 'ops' ? /^Post$/ : /^Publish$/;
            const dlg = page.getByRole('dialog').filter({hasText: /Are you sure you want to/}).filter({has: page.getByRole('button', {name: confirmLabel})}).last();
            await dlg.waitFor({state: 'visible', timeout: T});
            await sleep(800);
            out.window = flat(await dlg.innerText().catch(() => null), 400);
            rec('02-confirm', await screen(page));
            await dlg.getByRole('button', {name: confirmLabel}).last().click();
            await page.getByRole('button', {name: app.name === 'ops' ? 'Unpost' : 'Unpublish', exact: true}).first().waitFor({timeout: T}).catch(() => {});
        }
    } catch (e) {
        out.error = flat(e.message, 500);
    } finally {
        page.off('response', onResp);
    }
    await idle(page).catch(() => {});
    await sleep(1000);
    out.publishAnswers = answered;
    const after = await screen(page);
    rec('03-published', after);
    out.notices = after.notices;
    return out;
}

/** Workflow › "Title & Abstract": the banner, "Title" changed, "Save"; the save's answer and the stored title. */
async function editTitle(page, app, sid, title, rec, step) {
    const out = {};
    await page.goto(app.url(`/index.php/${app.contextPath}/dashboard/editorial?workflowSubmissionId=${sid}`));
    await idle(page);
    const entry = page.getByRole('link', {name: 'Title & Abstract', exact: true}).first();
    if (!(await entry.isVisible().catch(() => false))) {
        await page.getByRole('link', {name: 'Publication', exact: true}).first().click({timeout: T}).catch(() => {});
    }
    await entry.click({timeout: T});
    await idle(page);
    const editor = 'titleAbstract-title-control-en';
    await page.waitForFunction((id) => !!window.tinymce?.get(id)?.initialized, editor, {timeout: T});
    await sleep(800);
    const before = await screen(page);
    rec(`${step}-title-abstract`, before);
    const text = (before.text && (before.text.dialog || before.text.main)) || '';
    out.banner = flat((text.match(/Warning: This version has been published[^\n]*/) || [null])[0], 200);
    out.titleBefore = await page.evaluate((id) => window.tinymce.get(id).getContent({format: 'text'}), editor);
    await page.evaluate(([id, v]) => { const e = window.tinymce.get(id); e.setContent(v); e.fire('change'); }, [editor, title]);
    const saved = page.waitForResponse((r) => /\/publications\/\d+$/.test(new URL(r.url()).pathname) && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
    await page.getByRole('button', {name: 'Save', exact: true}).last().click();
    const r = await saved;
    out.save = r ? {status: r.status(), override: r.request().headers()['x-http-method-override'] || r.request().method()} : null;
    await sleep(1500);
    await idle(page).catch(() => {});
    const after = await screen(page);
    rec(`${step}-title-saved`, after);
    out.notices = after.notices;
    out.stored = sql(app, `select ps.locale, ps.setting_value from publication_settings ps join submissions s on s.current_publication_id=ps.publication_id where s.submission_id=${sid} and ps.setting_name='title' order by 1`).split('\n');
    return out;
}

/** The install's ORCID request log (<files_dir>/orcid.log): the lines since a mark, without headers and bodies. */
function orcidLogFile(configFile) {
    const filesDir = (fs.readFileSync(configFile, 'utf8').match(/^files_dir\s*=\s*"?([^"\n]+?)"?\s*$/m) || [])[1];
    const file = path.join(filesDir || '', 'orcid.log');
    const mark = () => (fs.existsSync(file) ? fs.statSync(file).size : 0);
    const since = (from) => (fs.existsSync(file) ? fs.readFileSync(file).subarray(from).toString('utf8').split('\n') : [])
        .filter((l) => /^\d{4}-\d\d-\d\d /.test(l) && !/Header:/.test(l))
        .map((l) => flat(l.replace(/(Request body \(without put-code\): ).*/, (m, a) => `${a}<work JSON, ${m.length - a.length} chars>`), 300));
    return {file, mark, since};
}

/** The ORCID stand-in (orcid-stub.js) as its own process; its requests read from its JSON lines. */
async function startStub({dir, port, name}) {
    const jsonFile = path.join(dir, `requests-${name}.jsonl`);
    fs.rmSync(jsonFile, {force: true});
    const child = spawn(process.execPath, [path.join(__dirname, 'orcid-stub.js'), '--dir', dir, '--port', String(port), '--json', jsonFile, '--log', path.join(dir, `stub-${name}.log`)], {stdio: ['ignore', 'pipe', 'pipe']});
    await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('ORCID stand-in did not start')), 15_000);
        child.stdout.on('data', (d) => { if (/listening/.test(String(d))) { clearTimeout(timer); resolve(); } });
        child.stderr.on('data', (d) => { clearTimeout(timer); reject(new Error(String(d))); });
    });
    const requests = () => (fs.existsSync(jsonFile) ? fs.readFileSync(jsonFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
    return {proxyUrl: `http://127.0.0.1:${port}`, requests, close: async () => { child.kill(); }};
}

/** Point the fleet config's [proxy] lines at the stand-in; returns the restore function. */
function pointProxy(configFile, proxyUrl) {
    const original = fs.readFileSync(configFile, 'utf8');
    fs.writeFileSync(configFile, original.replace(/^(https?_proxy)\s*=.*$/gm, `$1 = "${proxyUrl}"`));
    const restore = () => fs.writeFileSync(configFile, original);
    process.on('exit', restore);
    return restore;
}

const maxId = (app, table) => Number(sql(app, `select coalesce(max(id),0) from ${table}`).trim()) || 0;
const marks = (app) => ({jobs: maxId(app, 'jobs'), failed: maxId(app, 'failed_jobs')});
const failedSince = (app, m) => sql(app, `select id, substring(payload from '"displayName":"([^"]+)"'), left(regexp_replace(exception, '\\s+', ' ', 'g'), 200) from failed_jobs where id > ${m.failed} order by id`).split('\n').filter(Boolean);
const queued = (app) => sql(app, `select id, substring(payload from '"displayName":"([^"]+)"') from jobs order by id`).split('\n').filter(Boolean).map((l) => l.replace(/\\\\/g, '\\'));

/**
 * The background jobs run at page loads (job_runner On): load the context's home page until the
 * queue is empty or a minute has passed. Returns the queue read before each load.
 */
async function letJobsRun(page, app) {
    const reads = [];
    const until = Date.now() + 60_000;
    for (;;) {
        const left = queued(app);
        reads.push(left);
        if (!left.length || Date.now() > until) break;
        await page.goto(app.url(`/index.php/${app.contextPath}`)).catch(() => {});
        await sleep(2500);
    }
    return reads;
}

/** Signed out, the site's search for one word: found (a link to the item) and the result line. */
async function search(page, app, word, id, rec, step) {
    await page.goto(app.url(`/index.php/${app.contextPath}/search/search?query=${encodeURIComponent(word)}`));
    await idle(page);
    const sc = await screen(page);
    rec(step, sc);
    await shot(page, `${rec.prefix}${step}`).catch(() => {});
    const links = await page.locator(`a[href*="/${VIEW[app.name]}/${id}"]`).count();
    const main = (sc.text && sc.text.main) || '';
    const i = main.search(/Search Results|No Results|Found \w+ items?|title(s)? (was|were) found|No titles/);
    return {word, found: links > 0, resultText: flat(i >= 0 ? main.slice(i) : main.slice(-300), 300)};
}

/** The search index rows of one submission (main: submissions_fulltext; 3.5: submission_search_objects). */
function indexRows(app, sid) {
    return (app.line === 'stable-3_5_0'
        ? sql(app, `select o.type, count(k.keyword_id) from submission_search_objects o left join submission_search_object_keywords k on k.object_id=o.object_id where o.submission_id=${sid} group by o.type order by o.type`)
        : sql(app, `select locale, left(title, 80) from submissions_fulltext where submission_id=${sid} order by 1`)).split('\n').filter(Boolean);
}

module.exports = {
    T, sleep, flat, EDIT, IMPORT, NATIVE, VIEW,
    setOrcidMember, verifiedOrcidSql, seedVerifiedOrcid, orcidRows, publishOnScreen, editTitle,
    orcidLogFile, startStub, pointProxy, marks, failedSince, queued, letJobsRun, search, indexRows,
};
