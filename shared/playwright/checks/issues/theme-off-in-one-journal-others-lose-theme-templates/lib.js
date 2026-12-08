// Helpers for the walk of docs/issues/pkp-lib-13866-theme-off-in-one-journal-others-lose-theme-templates.md.
// Requiring this file runs nothing.
//
// The package: `lv8btheme` ("lv8b Theme"), a theme built on "Default Theme" whose one file of its own,
// templates/frontend/components/skipLinks.tpl, replaces the application's skip links (the first thing in
// every public page's header) with the line "This line comes from lv8b Theme.". So a public page says
// which file its skip-links template was compiled from: the theme's (the line) or the application's own
// (`.cmp_skip_to_content`, a `nav` on OJS and OPS, a `div` on OMP).
// The theme builder, `freshNotices`, `rowFacts`, `openWebsitePlugins`, `sendPackage`, `tickRow`,
// `saveTheme` and `snap` are copied from the U62 A16 walk's lib.js (upgraded-theme-keeps-old-styles);
// `createSecond` from the U07 A9 walk's (for-readers-privacy-link-opens-submissions).
// `ownInclude` builds the variant the `reverse` mode uses: the theme's skip links template also includes
// templates/frontend/components/lv8bOnly.tpl, a template only the theme has ("This line comes from a
// template only lv8b Theme has.").
// A walk writes the app checkout's own plugins/themes/lv8btheme, which every fleet of the slot serves:
// the caller calls `cleanup()` at its end.
const fs = require('fs');
const path = require('path');
const {execFileSync} = require('child_process');
const {idle, screen, shot, record, sql} = require('../../../probe');

const PRODUCT = 'lv8btheme';
const CLASS = 'Lv8bThemePlugin';
const ROW = CLASS.toLowerCase(); // the plugin's id, the row's id and its plugin_settings name
const DISPLAY = 'lv8b Theme';
const LINE = 'This line comes from lv8b Theme.';
const TEMPLATE = 'templates/frontend/components/skipLinks.tpl';
const OWN_TEMPLATE = 'templates/frontend/components/lv8bOnly.tpl';
const OWN_LINE = 'This line comes from a template only lv8b Theme has.';
const VERSION = '1.0.0.0';
const OLD_DATE = new Date('2020-01-01T00:00:00Z');
const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (t, n = 400) => (t == null ? t : String(t).replace(/\s+/g, ' ').trim().slice(0, n));
const rel = (u) => (u ? String(u).replace(/^https?:\/\/[^/]+/, '') : u);

/** Per-app screen words. */
const WORDS = {
    ojs: {noun: 'Journal', hosted: 'Hosted Journals', table: 'Journals', create: 'Create Journal'},
    omp: {noun: 'Press', hosted: 'Hosted Presses', table: 'Presses', create: 'Create Press'},
    ops: {noun: 'Server', hosted: 'Hosted Servers', table: 'Servers', create: 'Create Server'},
};
/** The second journal, press or server the steps create. */
const second = (app) => ({name: `lv8b Second ${WORDS[app.name].noun}`, initials: 'LV8B', path: 'lv8bsecond', email: 'lv8bsecond@mailinator.com'});

/** The package's files (also what the report's Steps print); `ownInclude` adds the template only the theme has. */
function themeFiles({ownInclude = false} = {}) {
    const own = ownInclude
        ? {
            [TEMPLATE]: `{* ${DISPLAY}: stands in for the application's skip links *}
<p class="${PRODUCT}-line">${LINE}</p>
{include file="frontend/components/lv8bOnly.tpl"}
`,
            [OWN_TEMPLATE]: `<p class="${PRODUCT}-only">${OWN_LINE}</p>
`,
        }
        : {};
    return {
        'version.xml': `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE version SYSTEM "../../../lib/pkp/dtd/pluginVersion.dtd">
<version>
	<application>${PRODUCT}</application>
	<type>plugins.themes</type>
	<release>${VERSION}</release>
	<date>2026-12-08</date>
	<lazy-load>1</lazy-load>
	<class>${CLASS}</class>
</version>
`,
        'index.php': `<?php
require_once __DIR__ . '/${CLASS}.php';
return new \\APP\\plugins\\themes\\${PRODUCT}\\${CLASS}();
`,
        [`${CLASS}.php`]: `<?php
namespace APP\\plugins\\themes\\${PRODUCT};

use PKP\\plugins\\ThemePlugin;

class ${CLASS} extends ThemePlugin
{
    public function init()
    {
        $this->setParent('defaultthemeplugin');
    }

    public function getDisplayName()
    {
        return '${DISPLAY}';
    }

    public function getDescription()
    {
        return '${DISPLAY}: Default Theme with a skip links template of its own.';
    }
}
`,
        [TEMPLATE]: `{* ${DISPLAY}: stands in for the application's skip links *}
<p class="${PRODUCT}-line">${LINE}</p>
`,
        ...own,
    };
}

/** The package built into `<outDir>/pkg` (absolute path of the .tar.gz). */
function buildPackage(outDir, {ownInclude = false} = {}) {
    const dir = path.join(outDir, ownInclude ? 'pkg-own' : 'pkg');
    const src = path.join(dir, 'src');
    fs.rmSync(src, {recursive: true, force: true});
    for (const [r, body] of Object.entries(themeFiles({ownInclude}))) {
        const f = path.join(src, PRODUCT, r);
        fs.mkdirSync(path.dirname(f), {recursive: true});
        fs.writeFileSync(f, body);
    }
    const file = path.join(dir, `${PRODUCT}-${VERSION}.tar.gz`);
    execFileSync('tar', ['--format', 'ustar', '-czf', file, '-C', src, PRODUCT], {env: {...process.env, COPYFILE_DISABLE: '1'}});
    return file;
}

const themeDir = (app) => path.join(path.resolve(app.root), 'plugins', 'themes', PRODUCT);
const iso = (f) => (fs.existsSync(f) ? fs.statSync(f).mtime.toISOString() : null);
/** The dates of the theme's template and of the application's own. */
const templateDates = (app) => ({theme: iso(path.join(themeDir(app), TEMPLATE)), application: iso(path.join(path.resolve(app.root), TEMPLATE))});

/** Step 6, `touch -d 2020-01-01 plugins/themes/lv8btheme/templates/frontend/components/skipLinks.tpl`. */
function makeThemeTemplateOlder(app) {
    const f = path.join(themeDir(app), TEMPLATE);
    fs.utimesSync(f, OLD_DATE, OLD_DATE);
    return templateDates(app);
}

/**
 * The compiled copies of the skip links template in the app's cache/t_compile written since `since` (ms):
 * the file's name (compile id ^ source id), when it was written, the date of the file it was compiled from,
 * and whether it holds the theme's line.
 */
function compiledSkipLinks(app, since = 0) {
    const dir = path.join(path.resolve(app.root), 'cache', 't_compile');
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter((f) => /skipLinks\.tpl\.php$/.test(f)).map((f) => {
        const p = path.join(dir, f);
        const st = fs.statSync(p);
        if (st.mtimeMs < since) return null;
        const body = fs.readFileSync(p, 'utf8');
        const dep = body.match(/1 => (\d+),/);
        return {file: f, written: st.mtime.toISOString(), compiledFromDated: dep ? new Date(Number(dep[1]) * 1000).toISOString() : null, themeLine: body.includes(`${PRODUCT}-line`)};
    }).filter(Boolean);
}

/** What the database holds per context: the theme chosen and whether the theme plugin is switched on. */
function state(app) {
    const c = app.contextTables;
    const rows = sql(app, `SELECT t.path||' theme='||COALESCE((SELECT s.setting_value FROM ${c.settings} s WHERE s.${c.id}=t.${c.id} AND s.setting_name='themePluginPath'),'')||' enabled='||COALESCE((SELECT p.setting_value FROM plugin_settings p WHERE p.context_id=t.${c.id} AND p.plugin_name='${ROW}' AND p.setting_name='enabled'),'no row') FROM ${c.table} t ORDER BY t.${c.id}`);
    return {contexts: rows.split('\n').filter(Boolean), folder: fs.existsSync(themeDir(app)), dates: templateDates(app)};
}
const gitPlugins = (app) => execFileSync('git', ['-C', path.resolve(app.root), 'status', '--short', '--', 'plugins'], {encoding: 'utf8'}).trim();

/** Put the checkout back (not a step): the theme's folder removed. The fleet's reset puts the database back. */
function cleanup(app) {
    const removed = [];
    if (fs.existsSync(themeDir(app))) { fs.rmSync(themeDir(app), {recursive: true, force: true}); removed.push(`plugins/themes/${PRODUCT}`); }
    return {removed, gitPlugins: gitPlugins(app)};
}

/** Administration › Hosted … › "Create …", English, enabled publicly. Returns the save's status. */
async function createSecond(page, app) {
    const {HostedJournalsPage} = require('../../../pages/HostedJournalsPages.js');
    const s = second(app);
    const hosted = new HostedJournalsPage(page, WORDS[app.name]);
    await page.goto(app.url('/index.php/index/en/admin/contexts'));
    await hosted.expectOpen();
    const win = await hosted.openCreate();
    await win.type(win.title('en'), s.name);
    await win.type(win.initials('en'), s.initials);
    await win.type(win.contactName, s.name);
    await win.type(win.contactEmail, s.email);
    await win.country.selectOption({label: 'Canada'});
    await win.type(win.path, s.path);
    if (await win.languageBox('en').count()) await win.setBox(win.languageBox('en'), true);
    if (await win.primaryChoice('en').count()) await win.setBox(win.primaryChoice('en'), true);
    await win.setBox(win.enableBox, true);
    const r = await win.pressSave();
    await page.waitForURL(/\/admin\/wizard\/\d+/, {timeout: T}).catch(() => {});
    await idle(page).catch(() => {});
    return {status: r.status(), landed: rel(page.url())};
}

async function rowFacts(list) {
    const row = list.row(ROW);
    if (!(await row.count())) return {present: false};
    return {
        present: true,
        name: flat(await list.rowName(ROW).innerText().catch(() => null), 80),
        ticked: await list.box(ROW).isChecked().catch(() => null),
    };
}

/** Settings › Website › "Plugins" of a context; required inside forEachApp's function. */
async function openWebsitePlugins(page, contextPath) {
    const {WebsitePluginsPage} = require('../../../pages/PluginsPages.js');
    const w = new WebsitePluginsPage(page, contextPath);
    await w.goto();
    return w;
}

async function freshNotices(page, ms = 10_000) {
    const sel = '.app__notifications .pkpNotification:not([data-seen])';
    const end = Date.now() + ms;
    while (Date.now() < end && !(await page.locator(sel).count())) await sleep(150);
    await sleep(300);
    return page.locator(sel).evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').replace(/\s*×?\s*Close\s*$/, '').trim())).catch(() => []);
}

/** "Upload A New Plugin" with `file`, "Save": the save's status, the notices, the row after. Never throws. */
async function sendPackage(page, list, file) {
    const P = require('../../../pages/PluginsPages.js');
    const o = {file: path.basename(file)};
    try {
        await P.markNotices(page);
        const win = await list.openUpload();
        await win.chooseFile(file);
        const resp = await win.save();
        o.status = resp.status();
        await win.dialog.waitFor({state: 'detached', timeout: T}).catch(() => {});
        o.windowOpen = (await win.dialog.count()) > 0;
        await P.pastModalCloseWindow(page);
    } catch (e) {
        o.error = flat(e.message, 300);
    }
    o.notices = await freshNotices(page);
    await idle(page).catch(() => {});
    await sleep(500);
    o.rowAfter = await rowFacts(list);
    return o;
}

/** Tick the theme row's box: the notices and the row after. Never throws. */
async function tickRow(page, list) {
    const P = require('../../../pages/PluginsPages.js');
    const o = {};
    try {
        await P.markNotices(page);
        o.status = (await list.tick(ROW)).status();
    } catch (e) {
        o.error = flat(e.message, 300);
    }
    o.notices = await freshNotices(page, 5000);
    o.rowAfter = await rowFacts(list);
    return o;
}

/** Untick the theme row's box and press "OK" in the "Disable" window: the window's words, the notices, the row after. Never throws. */
async function untickRow(page, list) {
    const P = require('../../../pages/PluginsPages.js');
    const o = {};
    try {
        await P.markNotices(page);
        const win = await list.pressTicked(ROW);
        o.window = flat(await win.innerText().catch(() => null), 300);
        o.status = (await list.confirmDisable(ROW)).status();
    } catch (e) {
        o.error = flat(e.message, 300);
    }
    o.notices = await freshNotices(page, 5000);
    o.rowAfter = await rowFacts(list);
    return o;
}

/**
 * A context's Settings › Website › "Appearance" › "Theme": the "Theme" select read, `choose` picked by its
 * label when given, then "Save". Returns the select before and after, whether "Saved" showed, the request.
 */
async function saveTheme(page, app, contextPath, choose) {
    const o = {};
    await page.goto('about:blank');
    const r = await page.goto(app.url(`/index.php/${contextPath}/management/settings/website`)).catch(() => null);
    o.status = r && r.status();
    await idle(page).catch(() => {});
    await page.locator('#appearance-button').first().click().catch(() => {});
    await idle(page).catch(() => {});
    await page.locator('#theme-button').first().click().catch(() => {});
    await idle(page).catch(() => {});
    await sleep(600);
    const panel = page.locator('[role="tabpanel"]#theme').first();
    const sel = panel.locator('select').first();
    const readSel = () => sel.evaluate((s) => ({value: s.value, selected: s.selectedIndex >= 0 ? s.options[s.selectedIndex].text.trim() : null, choices: [...s.options].map((x) => x.text.trim())})).catch((e) => ({error: flat(e.message, 120)}));
    o.before = await readSel();
    if (choose) {
        o.choose = await sel.selectOption({label: choose}).then(() => 'ok').catch((e) => `select failed: ${flat(e.message, 150)}`);
        await idle(page).catch(() => {});
        await sleep(500);
    }
    const traffic = [];
    const onResp = (x) => {
        if (/\/theme(\?|$)/.test(x.url()) && x.request().method() !== 'GET') traffic.push(`${x.request().headers()['x-http-method-override'] || x.request().method()} ${rel(x.url())} ${x.status()}`);
    };
    page.on('response', onResp);
    try {
        await panel.getByRole('button', {name: 'Save', exact: true}).first().click();
        o.saved = await page.locator('[role="status"]').filter({hasText: 'Saved'}).first().waitFor({timeout: 15_000}).then(() => true).catch(() => false);
    } catch (e) {
        o.error = flat(e.message, 300);
    }
    await idle(page).catch(() => {});
    await sleep(800);
    page.off('response', onResp);
    o.traffic = traffic;
    o.after = await readSel();
    return o;
}

/** Administration › "Delete Template Cache", the browser's question accepted: its words and the landed page's status. Never throws. */
async function deleteTemplateCache(page) {
    const {AdministrationPage} = require('../../../pages/AdminPages.js');
    try {
        const admin = new AdministrationPage(page);
        await admin.goto();
        const r = await admin.press('Delete Template Cache');
        await idle(page).catch(() => {});
        return r;
    } catch (e) {
        return {error: flat(e.message, 300)};
    }
}

/** One public page as it stands in `page`: which skip-links template it shows, and whether it is styled. */
async function readPage(page, app, address) {
    let st = null;
    try { const r = await page.goto(app.url(address)); st = r && r.status(); } catch (e) { st = flat(e.message, 100); }
    await idle(page).catch(() => {});
    const r = await page.evaluate((cls) => {
        const line = document.querySelector(`.${cls}`);
        const only = document.querySelector(`.${cls.replace(/-line$/, '-only')}`);
        const own = document.querySelector('.cmp_skip_to_content');
        return {
            themeLine: line ? line.innerText.trim() : null,
            themeOnlyLine: only ? only.innerText.trim() : null,
            bytes: document.documentElement.outerHTML.length,
            ownSkipLinks: own ? own.innerText.replace(/\s+/g, ' ').trim().slice(0, 120) : null,
            sheets: document.querySelectorAll('link[rel="stylesheet"]').length,
            title: document.title,
            firstWords: (document.body.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 100),
        };
    }, `${PRODUCT}-line`).catch((e) => ({error: flat(e.message, 200)}));
    return {status: st, ...r, shows: r.themeLine ? 'theme' : r.ownSkipLinks ? 'application' : 'neither'};
}

/**
 * What a reader gets: the pages in turn in one new browser, signed out.
 * @param {Function} launch the kit's launch
 * @param {Array<[string, string]>} pages [key, address from /index.php/…]
 * @param {string} label the records' name part
 */
async function readerRead(launch, app, pages, label) {
    const b = await launch(app);
    const o = {};
    try {
        for (const [k, u] of pages) {
            o[k] = await readPage(b.page, app, u);
            await snap(b.page, `t-${label}-${k}`);
        }
    } finally {
        await b.close().catch(() => {});
    }
    o.summary = Object.entries(o).map(([k, r]) => `${k} ${r.status} ${r.shows} sheets=${r.sheets}`).join('; ');
    return o;
}

async function snap(page, name) {
    record(name, await screen(page));
    await shot(page, name).catch(() => {});
}

module.exports = {PRODUCT, CLASS, ROW, DISPLAY, LINE, TEMPLATE, OWN_TEMPLATE, OWN_LINE, WORDS, second, sleep, flat, rel, themeFiles, buildPackage, templateDates, makeThemeTemplateOlder, compiledSkipLinks, state, gitPlugins, cleanup, createSecond, rowFacts, openWebsitePlugins, freshNotices, sendPackage, tickRow, untickRow, saveTheme, deleteTemplateCache, readPage, readerRead, snap};
