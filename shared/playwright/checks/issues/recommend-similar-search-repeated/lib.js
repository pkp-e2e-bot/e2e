// Helpers for walk.js (pkp/pkp-lib#13557). Requiring this file runs nothing.
// enablePlugin, publish, publish35 and addKeywords are copied from the
// U13 OJS4 / OJS10 report folders, so this folder stays self-contained.
const fs = require('fs');
const path = require('path');
const {shot, idle, loc} = require('../../../probe');

const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 400) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));

/**
 * `[database] debug` in the fleet's config (the team's `config.inc.php`):
 * On makes the app write every SQL statement into the PHP error log,
 * numbered. The reset writes the config afresh, so a walk sets it.
 */
function setDbDebug(app, on) {
    const file = path.isAbsolute(app.configFile) ? app.configFile : path.join(process.cwd(), app.configFile);
    const text = fs.readFileSync(file, 'utf8');
    const m = text.match(/^\[database\][\s\S]*?(?=^\[)/m);
    if (!m) throw new Error(`no [database] section in ${file}`);
    const section = m[0].replace(/^debug\s*=.*$/m, `debug = ${on ? 'On' : 'Off'}`);
    if (!/^debug\s*=/m.test(section)) throw new Error(`no debug key in [database] of ${file}`);
    fs.writeFileSync(file, text.replace(m[0], section));
    return {configFile: path.relative(process.cwd(), file), debug: on ? 'On' : 'Off'};
}

/** Settings › Website › "Plugins": tick a plugin's "Enabled" box. */
async function enablePlugin(page, app, pluginId) {
    const {CitationStyleSettings} = require('../../../pages/ArticleLandingPages');
    const settings = new CitationStyleSettings(page, app.contextPath);
    settings.pluginId = pluginId;
    await settings.openPlugins();
    const was = await settings.enabledBox().isChecked();
    if (!was) await settings.setEnabled(true);
    const out = {pluginId, wasEnabled: was, enabled: await settings.enabledBox().isChecked(), row: flat(await settings.row().innerText())};
    await shot(page, `plugin-${pluginId}`).catch(() => {});
    return out;
}

/** Publication › "Metadata": type each keyword (Enter commits it), "Save". */
async function addKeywords(page, app, submissionId, keywords) {
    const {PublicationScreen} = require(path.join(app.suiteDir, 'pages', 'PublicationMetadataPages.js'));
    const pub = new PublicationScreen(page, app.contextPath);
    await pub.gotoWorkflow(submissionId);
    await pub.openEntry('Metadata');
    const input = page.locator('input[id$="-keywords-control-en"]').first();
    await input.waitFor({state: 'visible', timeout: T});
    await loc(page, 'Publication › Metadata: the Keywords box (en)', input);
    for (const k of keywords) {
        await input.click();
        await input.pressSequentially(k, {delay: 15});
        await input.press('Enter');
        await page.getByRole('button', {name: `Remove ${k}`}).first().waitFor({state: 'visible', timeout: T});
    }
    const response = await pub.save();
    await idle(page);
    const chips = await page.getByRole('button', {name: /^Remove /}).evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label') || b.innerText));
    await shot(page, `keywords-${submissionId}`).catch(() => {});
    return {submissionId, saved: response ? response.status() : null, chips: chips.map((c) => flat(c, 80))};
}

/** "Schedule For Publication" › "Assign To Current/Back Issue" (main), or 3.5's flow. */
async function publish(page, app, submissionId, issueLabel) {
    const {PublicationScreen} = require(path.join(app.suiteDir, 'pages', 'PublicationMetadataPages.js'));
    const pub = new PublicationScreen(page, app.contextPath);
    await pub.gotoWorkflow(submissionId);
    if (app.line === 'stable-3_5_0') return publish35(page, pub, submissionId, issueLabel);
    await pub.openEntry('Title & Abstract');
    if (issueLabel) await pub.publish({backIssueLabel: issueLabel});
    else await pub.publish();
    await idle(page);
    return {submissionId, status: flat(await pub.leftControls().innerText().catch(() => ''), 200)};
}

/** 3.5: Publication › "Issue" › "Assign to Issue", "Save"; then "Publish". */
async function publish35(page, pub, submissionId, issueLabel) {
    const out = {submissionId, line35: true};
    await pub.openEntry('Issue');
    await page.getByRole('button', {name: 'Assign to Issue', exact: true}).click();
    const assign = page.getByRole('dialog').filter({has: page.locator('select[name="issueId"]')}).last();
    await assign.waitFor({state: 'visible', timeout: T});
    await pub.selectIssueOption(assign, issueLabel);
    const saved = page.waitForResponse((r) => /\/publications\/\d+/.test(r.url()) && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
    await assign.getByRole('button', {name: 'Save', exact: true}).click();
    const s1 = await saved;
    out.issueSave = s1 ? s1.status() : null;
    await idle(page);
    await sleep(1500);
    const button = pub.publishButton();
    await button.waitFor({state: 'visible', timeout: T});
    out.button = flat(await button.innerText());
    await button.click();
    const panelPublish = page.getByRole('dialog').getByRole('button', {name: 'Publish', exact: true}).last();
    await panelPublish.waitFor({state: 'visible', timeout: T});
    await sleep(800);
    const published = page.waitForResponse((r) => r.url().includes('/publish') && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
    await panelPublish.click();
    const s2 = await published;
    out.publish = s2 ? s2.status() : null;
    await idle(page);
    await sleep(1500);
    out.status = flat(await pub.leftControls().innerText().catch(() => ''), 200) || flat(await page.locator('body').innerText(), 300);
    return out;
}

/** The fleet server's log (stderr of `php -S`, where error_log() writes). */
function serverLogPath(app) {
    return path.join(app.suiteDir, '.server-logs', `server-${app.port}-ds${app.dataset}.log`);
}
function logMark(app) {
    const p = serverLogPath(app);
    return fs.existsSync(p) ? fs.statSync(p).size : 0;
}
function logText(app, mark) {
    const p = serverLogPath(app);
    if (!fs.existsSync(p)) return '';
    return fs.readFileSync(p).subarray(mark).toString('utf8');
}

/** The words the search matches: the binding right after the "title" (3.5) or "abstract" (main) setting name, one clause per word. */
function searchWords(bindings) {
    let list;
    try {
        list = JSON.parse(bindings);
    } catch (e) {
        return [];
    }
    if (!Array.isArray(list)) return [];
    return list
        .filter((v, i) => i > 0 && (list[i - 1] === 'abstract' || (list[i - 1] === 'title' && v !== 'abstract')))
        .filter((w, i, a) => a.indexOf(w) === i);
}

/**
 * The statements `[database] debug` logged since `mark`, kept to those
 * of the similarity search: the collector's `searchPhrase()` matches
 * titles and abstracts with `LOWER(ps.setting_value) LIKE ?`. Each is
 * classed as the count (`count(*) as aggregate`), the id list
 * (`select "s"."submission_id"`) or the list itself; the error lines
 * since the mark are returned beside them.
 */
function searchStatements(app, mark) {
    const text = logText(app, mark);
    const parts = text.split(/^.*?(\d+): Database query\s*$/m);
    const all = [];
    for (let i = 1; i < parts.length; i += 2) {
        const n = Number(parts[i]);
        const body = parts[i + 1] || '';
        const [sql = '', bindings = ''] = body.replace(/^\s+/, '').split('\n');
        all.push({n, sql, bindings});
    }
    const search = all
        .filter((s) => /LOWER\(ps\.setting_value\)/i.test(s.sql))
        .map((s) => ({
            n: s.n,
            kind: /count\(\*\) as aggregate/i.test(s.sql) ? 'count' : /^select "s"\."submission_id" from/i.test(s.sql) ? 'ids' : 'list',
            sqlStart: s.sql.slice(0, 140),
            sqlLength: s.sql.length,
            words: searchWords(s.bindings),
        }));
    const errors = text.split('\n').filter((l) => /PHP (Fatal|Warning|Error)|Uncaught|failed to handle the hook|\[5\d\d\]/i.test(l)).map((l) => l.slice(0, 400));
    // The issue lookups: the issue collector's list query (`select "i".* from "issues" as "i"`).
    const issueRuns = all.filter((s) => /^select "i"\.\* from "issues" as "i"/i.test(s.sql)).map((s) => s.n);
    return {statementsLogged: all.length, search, issueRuns, errors};
}

/**
 * An article's public page, signed out: status, time to the response,
 * the "Similar Articles" section, and the similarity statements the
 * request logged.
 */
async function readArticle(page, app, articleId) {
    const mark = logMark(app);
    const t0 = Date.now();
    const response = await page.goto(app.url(`/index.php/${app.contextPath}/article/view/${articleId}`));
    const ms = Date.now() - t0;
    await idle(page);
    await sleep(500);
    const section = page.locator('#articlesBySimilarityList');
    const out = {
        articleId,
        status: response ? response.status() : null,
        ms,
        title: flat(await page.locator('h1').first().innerText().catch(() => null), 200),
        sectionCount: await section.count(),
    };
    if (out.sectionCount) {
        out.heading = flat(await section.locator('h2').innerText());
        out.items = await section.locator('li').evaluateAll((lis) => lis.map((li) => li.innerText.replace(/\s+/g, ' ').trim()));
        out.pages = flat(await section.locator('#articlesBySimilarityPages').innerText().catch(() => null), 200);
        out.search = flat(await section.locator('#articlesBySimilaritySearch').innerText().catch(() => null), 200);
        await loc(page, `article ${articleId}: "Similar Articles" section`, section);
    }
    const log = searchStatements(app, mark);
    out.statementsLogged = log.statementsLogged;
    out.searchRuns = log.search.length;
    out.issueRuns = log.issueRuns.length;
    out.byKind = log.search.reduce((a, s) => ({...a, [s.kind]: (a[s.kind] || 0) + 1}), {});
    out.statements = log.search;
    out.errors = log.errors;
    return out;
}

module.exports = {T, sleep, flat, setDbDebug, enablePlugin, addKeywords, publish, readArticle, logMark, searchStatements};
