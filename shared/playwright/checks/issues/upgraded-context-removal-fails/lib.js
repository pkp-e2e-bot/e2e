// Helpers of walk.js (issue report docs/issues/pkp-lib-9250-upgraded-context-removal-fails.md).
// Requiring this file runs nothing. createContext is copied from
// ../all-dates-error-nothing-published/lib.js, so this folder stays self-contained. Every helper
// drives the screens a person uses; `stored()` only reads the database, for Evidence.
const {idle, sql} = require('../../../probe');

const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));

/** Per-app screen words: Administration's context list, the DOI kind, the dataset work used. */
const WORDS = {
    ojs: {noun: 'Journal', hosted: 'Hosted Journals', table: 'Journals', create: 'Create Journal', kind: 'Articles', sub: 1},
    omp: {noun: 'Press', hosted: 'Hosted Presses', table: 'Presses', create: 'Create Press', kind: 'Monographs', sub: 5},
    ops: {noun: 'Server', hosted: 'Hosted Servers', table: 'Servers', create: 'Create Server', kind: 'Preprints', sub: 2},
};

/**
 * Steps 2: Settings › Distribution › "DOIs" › "Setup": the "DOIs" box, the work kind, prefix
 * 10.1234, "Save". Returns the save's status (or the error), never throws.
 */
async function setupDois(page, app) {
    const {DoiSettings} = require('../../../pages/DoisPages.js');
    const settings = new DoiSettings(page, app.contextPath);
    try {
        await settings.goto('Setup');
        const enable = settings.enableBox();
        if (!(await enable.isChecked())) await enable.check();
        const kind = settings.kindBox(WORDS[app.name].kind);
        await kind.waitFor({timeout: T});
        if (!(await kind.isChecked())) await kind.check();
        await settings.prefixBox().fill('10.1234');
        const r = await settings.save(settings.setup);
        return {status: r.status()};
    } catch (e) {
        return {error: flat(e.message, 300)};
    }
}

/** Step 3: "DOIs", the work ticked, "Bulk Actions" › "Assign DOIs" confirmed. Never throws. */
async function assignDoi(page, app) {
    const {DoisPage} = require('../../../pages/DoisPages.js');
    const dois = new DoisPage(page, app.contextPath);
    try {
        await dois.goto();
        const id = WORDS[app.name].sub;
        await dois.row(id).waitFor({timeout: T});
        const r = await dois.runBulk('Assign DOIs', [id]);
        await sleep(600);
        return {status: r.status()};
    } catch (e) {
        return {error: flat(e.message, 300)};
    }
}

/**
 * Administration › Hosted Journals (Presses, Servers) › "Create Journal" (…), filled and saved:
 * name, initials, contact, country Canada, path, English, enabled. Returns the save's status.
 */
async function createContext(page, app, {name, initials, path: urlPath, email}) {
    const {HostedJournalsPage} = require('../../../pages/HostedJournalsPages.js');
    const hosted = new HostedJournalsPage(page, WORDS[app.name]);
    await page.goto(app.url('/index.php/index/en/admin/contexts'));
    await hosted.expectOpen();
    const win = await hosted.openCreate();
    await win.type(win.title('en'), name);
    await win.type(win.initials('en'), initials);
    await win.type(win.contactName, name);
    await win.type(win.contactEmail, email);
    await win.country.selectOption({label: 'Canada'});
    await win.type(win.path, urlPath);
    if (await win.languageBox('en').count()) {
        await win.setBox(win.languageBox('en'), true);
        await win.setBox(win.primaryChoice('en'), true);
    }
    await win.setBox(win.enableBox, true);
    const r = await win.pressSave();
    await page.waitForURL(/\/admin\/wizard\/\d+/, {timeout: T}).catch(() => {});
    return r.status();
}

/** Step 7: as a visitor, the dataset work's public page. Returns its status and title. Never throws. */
async function openWork(page, app) {
    const kind = {ojs: 'article/view', omp: 'catalog/book', ops: 'preprint/view'}[app.name];
    try {
        const r = await page.goto(app.url(`/index.php/${app.contextPath}/en/${kind}/${WORDS[app.name].sub}`));
        await idle(page);
        return {status: r ? r.status() : null, title: await page.title()};
    } catch (e) {
        return {error: flat(e.message, 300)};
    }
}

/** What the database holds for a context (by path), for Evidence: what a failed removal left. */
function stored(app, path) {
    const {table, id: idCol} = app.contextTables;
    const id = sql(app, `SELECT ${idCol} FROM ${table} WHERE path = '${path}'`).split('\n')[0];
    if (!id) return {context: 'gone'};
    const n = (q) => sql(app, q).split('\n')[0];
    const has = (t) => n(`SELECT count(*) FROM information_schema.tables WHERE table_name = '${t}'`) === '1';
    return {
        context: id,
        userGroups: n(`SELECT count(*) FROM user_groups WHERE context_id = ${id}`),
        roleAssignments: n(`SELECT count(*) FROM user_user_groups uug JOIN user_groups ug ON ug.user_group_id = uug.user_group_id WHERE ug.context_id = ${id}`),
        genres: n(`SELECT count(*) FROM genres WHERE context_id = ${id}`),
        submissions: n(`SELECT count(*) FROM submissions WHERE context_id = ${id}`),
        reviewAssignments: n(`SELECT count(*) FROM review_assignments ra JOIN submissions s ON s.submission_id = ra.submission_id WHERE s.context_id = ${id}`),
        dois: n(`SELECT count(*) FROM dois WHERE context_id = ${id}`),
        navigationMenus: n(`SELECT count(*) FROM navigation_menus WHERE context_id = ${id}`),
        pluginSettings: n(`SELECT count(*) FROM plugin_settings WHERE context_id = ${id}`),
        tombstones: has('data_object_tombstones') ? n(`SELECT count(*) FROM data_object_tombstones`) : null,
    };
}

module.exports = {T, sleep, flat, WORDS, setupDois, assignDoi, createContext, openWork, stored};
