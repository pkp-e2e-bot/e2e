// Helpers for walk.js (pkp/pkp-lib#13708: an upgrade moves Static Pages to
// Custom Pages). Requiring this file runs nothing.
const fs = require('fs');
const path = require('path');
const {spawnSync} = require('child_process');
const {idle, screen, record, outFile, sql} = require('../../../probe');

const flat = (s, n = 300) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));

/** OJS and OMP ship "Static Pages Plugin"; OPS does not. */
const hasStaticPages = (app) => app.name !== 'ops';

/** Context-relative address, as a person would type it. */
const address = (app, pathname) => app.url(`/index.php/${app.contextPath}${pathname}`);

/** Settings › Website › "Plugins": tick "Static Pages Plugin" unless it is ticked (the manager is signed in). */
async function enableStaticPages(app, page) {
    const {PluginsTab} = require('../../../pages/CustomContentPages');
    const tab = new PluginsTab(page, app.contextPath);
    await tab.goto();
    const was = await tab.enabledBox('staticpagesplugin').isChecked();
    if (!was) await tab.enable('staticpagesplugin');
    return {wasEnabled: was, enabled: await tab.enabledBox('staticpagesplugin').isChecked()};
}

/** Settings › Website › "Plugins": untick "Static Pages Plugin" (the manager is signed in). */
async function disableStaticPages(app, page) {
    const {PluginsTab} = require('../../../pages/CustomContentPages');
    const tab = new PluginsTab(page, app.contextPath);
    await tab.goto();
    if (await tab.enabledBox('staticpagesplugin').isChecked()) await tab.disable('staticpagesplugin');
    await tab.goto();
    return {enabled: await tab.enabledBox('staticpagesplugin').isChecked(), tabListed: /Static Pages/.test(await tab.websiteTabs().allInnerTexts().then((t) => t.join(' ')).catch(() => ''))};
}

/** Settings › Website › "Plugins": whether a "Static Pages Plugin" row is listed at all (OPS). */
async function staticPagesRowListed(app, page) {
    const {PluginsTab} = require('../../../pages/CustomContentPages');
    const tab = new PluginsTab(page, app.contextPath);
    await tab.goto();
    return {rows: await tab.row('staticpagesplugin').count(), text: /Static Pages Plugin/.test(await page.locator('main').innerText().catch(() => ''))};
}

/** Settings › Website › "Static Pages": the list's rows ([title, path]) and the screen. */
async function readStaticPages(app, page, name) {
    const {StaticPagesTab} = require('../../../pages/CustomContentPages');
    const tab = new StaticPagesTab(page, app.contextPath);
    try {
        await tab.goto();
        await idle(page);
        const rows = await tab.rowCells();
        const empty = await tab.emptyRow.isVisible().catch(() => null);
        record(name, {...(await screen(page)), rows, empty});
        return {rows, empty};
    } catch (e) {
        record(name, {...(await screen(page).catch(() => ({}))), error: flat(e.message, 300)});
        return {error: flat(e.message, 300)};
    }
}

/** "Add Static Page" with a path, an English title and content, then "Save". */
async function addStaticPage(app, page, {path: p, title, content}) {
    const {StaticPagesTab} = require('../../../pages/CustomContentPages');
    const tab = new StaticPagesTab(page, app.contextPath);
    await tab.goto();
    const win = await tab.addPage();
    await win.pathInput.fill(p);
    await win.titleInput('en').fill(title);
    if (content) await win.content('en').type(content);
    const saved = await win.save();
    await idle(page);
    const closed = !(await win.form.isVisible().catch(() => false));
    const errors = closed ? null : await win.form.locator('label.error, .pkp_form_error').allInnerTexts().catch(() => null);
    return {...saved, closed, errors};
}

/** Settings › Website › "Setup" › "Navigation": the item titles and each menu's items. */
async function readNavigation(app, page, name) {
    const {NavigationTab} = require('../../../pages/NavigationChromePages');
    const tab = new NavigationTab(page, app.contextPath);
    try {
        await tab.goto();
        await idle(page);
        const items = await tab.rowTitles('items');
        const menus = await tab.menus();
        record(name, {...(await screen(page)), items, menus});
        return {items, menus};
    } catch (e) {
        record(name, {...(await screen(page).catch(() => ({}))), error: flat(e.message, 300)});
        return {error: flat(e.message, 300)};
    }
}

/** Type a context address: status, title, heading, the start of the text. */
async function openAddress(app, page, pathname, name) {
    const resp = await page.goto(address(app, pathname)).catch((e) => ({error: flat(e.message)}));
    await idle(page).catch(() => {});
    const out = {
        typed: pathname,
        status: resp && resp.status ? resp.status() : null,
        title: await page.title().catch(() => null),
        h1: flat(await page.locator('h1, h2.page_title').first().innerText({timeout: 2000}).catch(() => null), 120),
        text: flat(await page.locator('main, .pkp_structure_main').first().innerText({timeout: 2000}).catch(() => ''), 300),
    };
    record(name, {...(await screen(page).catch(() => ({}))), visit: out});
    return out;
}

/**
 * The administrator's upgrade: `php tools/upgrade.php upgrade` in the app
 * root with the install's config. The whole output goes to a file; the
 * lines that matter are returned.
 */
function runUpgrade(app, name) {
    const r = spawnSync('php', ['tools/upgrade.php', 'upgrade'], {
        cwd: app.root,
        env: {...process.env, PKP_CONFIG_FILE: app.configFile},
        encoding: 'utf8',
        timeout: 600_000,
        maxBuffer: 32 * 1024 * 1024,
    });
    const output = `${r.stdout || ''}${r.stderr || ''}`;
    fs.writeFileSync(outFile(`${name}.log`), output);
    const lines = output.split('\n');
    return {
        exit: r.status,
        version: lines.filter((l) => /\[version: /.test(l)).map((l) => flat(l, 120)),
        staticPagesStep: lines.filter((l) => /migrateStaticPages/.test(l)).map((l) => flat(l, 160)),
        warnings: lines.filter((l) => /WARNING|PHP (Warning|Fatal|Deprecated)|ERROR/.test(l)).map((l) => flat(l, 300)),
        result: lines.filter((l) => /Successfully upgraded|Upgrade failed/.test(l)).map((l) => flat(l, 200)),
    };
}

/** The database's own record of the path, for Evidence: static_pages rows and Custom Page items. */
function dbState(app, p) {
    const pages = sql(app, `select static_page_id, path from static_pages where path = '${p}' order by 1`);
    const items = sql(app, `select i.navigation_menu_item_id, i.type, i.path, (select count(*) from navigation_menu_item_assignments a where a.navigation_menu_item_id = i.navigation_menu_item_id) as in_menus from navigation_menu_items i where i.path = '${p}' order by 1`);
    return {staticPages: pages ? pages.split('\n') : [], customPages: items ? items.split('\n') : []};
}

/** The fleet reset's own upgrade log (a dataset of an older branch), its outcome lines. */
function resetUpgradeLog(app) {
    const file = path.join(__dirname, '../../../../..', '.reports', 'datasets', `upgrade-${app.line || 'main'}-${app.name}-ds${app.dataset}.log`);
    if (!fs.existsSync(file)) return {file, missing: true};
    const text = fs.readFileSync(file, 'utf8');
    const lines = text.split('\n');
    return {
        file: path.relative(path.join(__dirname, '../../../../..'), file),
        mtime: fs.statSync(file).mtime.toISOString(),
        version: lines.filter((l) => /\[version: /.test(l)).map((l) => flat(l, 120)),
        staticPagesStep: lines.filter((l) => /migrateStaticPages/.test(l)).map((l) => flat(l, 160)),
        result: lines.filter((l) => /Successfully upgraded|Upgrade failed|ERROR/.test(l)).map((l) => flat(l, 200)),
    };
}

module.exports = {flat, hasStaticPages, address, enableStaticPages, disableStaticPages, staticPagesRowListed, readStaticPages, addStaticPage, readNavigation, openAddress, runUpgrade, dbState, resetUpgradeLog};
