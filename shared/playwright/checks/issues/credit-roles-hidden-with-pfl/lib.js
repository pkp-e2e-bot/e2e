// Helpers of walk.js here (issue report docs/issues/pkp-lib-13098-pfl-hides-credit-roles.md).
// Requiring this file runs nothing. Every helper drives a screen a person uses: Settings › Website ›
// "Plugins", the workflow's "Unpublish"/"Publish" and "Contributors" › "Edit", and the article page.
// The unpublish/publish helpers are copied from affiliations-print-out-of-order/lib.js, so this
// walk stays whole when that report goes.
const {idle} = require('../../../probe');

const T = 30_000;
const CTX = 'publicknowledge';
const flat = (s, n = 800) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** On PKP's default test dataset (OJS): a published article with one contributor. */
const CASE = {id: 17, contributor: 'Vajiheh Karbasizaed', page: '/index.php/publicknowledge/article/view/17', role: 'Conceptualization'};

/** The Plugins list's row ids (the plugin class, lower case). */
const PLUGINS = {credit: 'creditplugin', pfl: 'pflplugin'};

const lang = (app) => (app.line && /3_[34]/.test(app.line) ? '' : '/en');

/** Settings › Website › "Plugins" (a fresh page load), waiting for the grid. */
async function openPlugins(app, page) {
    await page.goto(app.url(`/index.php/${CTX}/en/management/settings/website`));
    await page.locator('#plugins-button').click();
    await page.locator('#pluginGridContainer tr.gridRow').first().waitFor({timeout: T});
    await idle(page).catch(() => {});
}

/** Tick (or untick, answering "OK") a row's "Enabled" box; returns the row's state after. */
async function setPlugin(app, page, id, want) {
    const row = page.locator(`#pluginGridContainer tr.gridRow[id$="-row-${id}"]`);
    if (!(await row.count())) return {id, listed: false};
    const box = row.getByRole('checkbox');
    const before = await box.isChecked();
    if (before !== want) {
        await box.click();
        if (!want) {
            const q = page.getByRole('dialog').last();
            await q.getByRole('button', {name: 'OK', exact: true}).click({timeout: T}).catch(() => {});
        }
        await idle(page).catch(() => {});
        await sleep(1200);
    }
    return {id, listed: true, name: flat(await row.locator('td').first().innerText().catch(() => null), 80), before, after: await box.isChecked()};
}

/**
 * The "CRediT Plugin" row's arrow › "Settings": tick "Show CRediT roles by author names on article
 * landing pages.", "Save". Returns the box's label and state and the save's answer.
 */
async function showCreditRoles(app, page) {
    const row = page.locator(`#pluginGridContainer tr.gridRow[id$="-row-${PLUGINS.credit}"]`);
    await row.locator('a.show_extras').click();
    await page.locator(`#pluginGridContainer tr[id$="-row-${PLUGINS.credit}"] + tr`).getByRole('link', {name: 'Settings', exact: true}).click();
    const form = page.locator('#creditSettingsForm');
    await form.waitFor({timeout: T});
    await idle(page).catch(() => {});
    const box = form.getByRole('checkbox').first();
    const label = flat(await form.locator('label').filter({has: box}).first().innerText().catch(() => null), 120)
        || flat(await form.locator('.pkp_form label, label').first().innerText().catch(() => null), 120);
    await box.check();
    const w = page.waitForResponse((r) => /verb=save|\/save/.test(r.url()) && r.request().method() === 'POST', {timeout: T}).catch(() => null);
    await form.getByRole('button', {name: 'Save', exact: true}).click();
    const r = await w;
    await form.waitFor({state: 'hidden', timeout: T}).catch(() => {});
    await idle(page).catch(() => {});
    return {label, ticked: true, status: r ? r.status() : null};
}

const controls = (page) => page.locator('[data-cy="workflow-controls-right"]');

async function openWorkflow(page, app, sid) {
    await page.goto(app.url(`/index.php/${CTX}${lang(app)}/dashboard/editorial?workflowSubmissionId=${sid}`));
    await idle(page).catch(() => {});
    await controls(page).waitFor({timeout: T});
    await sleep(1500);
}

/** "Unpublish", confirmed. Returns the request's status. */
async function unpublish(page) {
    await controls(page).getByRole('button', {name: /^Unpublish$/}).first().click();
    const win = page.getByRole('dialog').filter({hasText: /Are you sure you don't want this to be/}).last();
    await win.waitFor({timeout: T});
    const w = page.waitForResponse((x) => /\/unpublish/.test(x.url()) && x.request().method() !== 'GET', {timeout: T}).catch(() => null);
    await win.getByRole('button', {name: /^Unpublish$/}).last().click();
    const r = await w;
    await controls(page).getByRole('button', {name: /^(Publish|Schedule For Publication)$/}).first().waitFor({timeout: T}).catch(() => {});
    await idle(page).catch(() => {});
    await sleep(800);
    return r ? r.status() : null;
}

/** "Publish" ("Schedule For Publication") through its panel and confirmation. */
async function publish(page) {
    const out = {};
    const button = controls(page).getByRole('button', {name: /^(Schedule For Publication|Publish)$/}).first();
    await button.waitFor({state: 'visible', timeout: T});
    out.button = flat(await button.innerText(), 60);
    await button.click();
    const pnl = page.locator('[data-cy="active-modal"], [role=dialog]').filter({hasText: 'Review Publishing Details'}).last();
    const confirm = page.getByRole('dialog').filter({hasText: /Are you sure you want to/}).last();
    out.opened = await Promise.race([
        pnl.getByRole('button', {name: 'Confirm', exact: true}).waitFor({state: 'visible', timeout: 15_000}).then(() => 'panel'),
        confirm.waitFor({state: 'visible', timeout: 15_000}).then(() => 'confirm'),
    ]).catch(() => null);
    await idle(page).catch(() => {});
    await sleep(2000);
    if (out.opened === 'panel') {
        await pnl.getByRole('button', {name: 'Confirm', exact: true}).click();
        await confirm.waitFor({state: 'visible', timeout: T});
        await idle(page).catch(() => {});
        await sleep(800);
    }
    out.confirmText = flat(await confirm.innerText().catch(() => null), 300);
    const w = page.waitForResponse((r) => /\/publications\/\d+\/publish/.test(r.url()) && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
    await confirm.getByRole('button', {name: /^(Publish|Schedule For Publication)$/}).last().click();
    const r = await w;
    out.status = r ? r.status() : null;
    await controls(page).getByRole('button', {name: /^(Unpublish|Unschedule)$/}).first().waitFor({timeout: T}).catch(() => {});
    await idle(page).catch(() => {});
    out.after = flat(await controls(page).innerText().catch(() => null), 200);
    return out;
}

/** The workflow's side-menu entry `label` (the newest visible one), pressed. */
async function openPage(wf, page, sid, label) {
    await wf.gotoEditorial(sid);
    await idle(page);
    await wf.expandLatestVersionNode().catch(() => {}); // 3.5 has no version nodes
    const links = wf.menuLink(label);
    for (let i = (await links.count()) - 1; i >= 0; i--) {
        if (await links.nth(i).isVisible().catch(() => false)) {
            await links.nth(i).click();
            await idle(page);
            await sleep(500);
            return true;
        }
    }
    return false;
}

/** "Edit" on the contributor's row; returns the open form, or null when "Edit" is not offered. */
async function openContributorEdit(page, wf, name) {
    const item = wf.dialog().locator('li.listPanel__item').filter({hasText: name}).first();
    await item.waitFor({timeout: T});
    const edit = item.getByRole('button', {name: /^Edit/}).first();
    if (!(await edit.count()) || !(await edit.isEnabled().catch(() => false))) return null;
    await edit.click();
    const dlg = page.getByRole('dialog', {name: 'Edit', exact: true});
    await dlg.waitFor({timeout: T});
    await dlg.locator('input[name="email"]').waitFor({timeout: T});
    await idle(page);
    await sleep(500);
    return dlg;
}

/**
 * The form's CRediT field: on 3.5 the plugin's "CRediT Roles" boxes (the role ticked); on main the
 * core "CRediT roles and the degrees of contribution" table (a row added when none, the role chosen).
 */
async function setRole(page, dlg, role) {
    const core = dlg.locator('.pkpFormField--creditRoles').first();
    if (await core.count()) {
        // the table may hold an empty-state row: a role row is one with drop-downs
        const rows = core.locator('tbody tr').filter({has: page.locator('select')});
        if (!(await rows.count())) await core.getByRole('button', {name: 'Add Another Role', exact: true}).click();
        await rows.first().waitFor({timeout: T});
        const sel = rows.first().locator('select').first();
        const value = await sel.evaluate((el, t) => {
            const o = [...el.options].find((x) => x.innerText.trim() === t);
            return o ? o.value : null;
        }, role);
        // main offers no role twice: a role already chosen (a new row starts on the first, Conceptualization) is disabled
        if ((await sel.inputValue()) !== value) await sel.selectOption(value);
        await sleep(300);
        return {field: 'core table', label: flat(await core.locator('.pkpFormField__heading').first().innerText().catch(() => null), 120), chosen: flat(await sel.evaluate((el) => el.selectedOptions[0] && el.selectedOptions[0].innerText), 80)};
    }
    const box = dlg.getByRole('checkbox', {name: role, exact: true});
    await box.check();
    const field = box.locator('xpath=ancestor::fieldset[1]');
    return {field: 'plugin boxes', label: flat(await field.locator('legend').first().innerText().catch(() => null), 120), ticked: await box.isChecked()};
}

/** Press the open form's "Save" and wait on the contributor save's answer. */
async function saveContributor(page, dlg) {
    const answer = page.waitForResponse((r) => /\/contributors\/\d+/.test(r.url()) && r.request().method() === 'POST', {timeout: T}).catch(() => null);
    await dlg.getByRole('button', {name: 'Save', exact: true}).click();
    const r = await answer;
    await dlg.waitFor({state: 'hidden', timeout: T}).catch(() => {});
    await idle(page);
    let sent = null;
    try {
        sent = (r && r.request().postDataJSON() || {}).creditRoles;
    } catch (e) {
        sent = 'unreadable';
    }
    return {status: r ? r.status() : null, sentCreditRoles: sent};
}

/**
 * The article page's author list: the list's opening tag as served, each contributor's name and the
 * roles shown under it (the CRediT plugin's `.creditRole` items on 3.5, core's `.credit_roles` on main),
 * how many lists carry roles, whether the CRediT plugin's marker is in the page and whether the
 * Publication Facts Label is on the page.
 */
async function readArticle(page, app, address) {
    const r = await page.goto(app.url(address));
    await idle(page).catch(() => {});
    const html = await page.content();
    const lists = await page.locator('ul.authors').evaluateAll((uls) =>
        uls.map((ul) => {
            const f = (s) => (s || '').replace(/\s+/g, ' ').trim();
            return {
                tag: ul.outerHTML.slice(0, ul.outerHTML.indexOf('>') + 1),
                heading: f((ul.closest('section, .item') || {}).querySelector?.('h2')?.innerText || ''),
                items: [...ul.children].filter((li) => li.tagName === 'LI').map((li) => ({
                    name: f((li.querySelector('.name') || {}).innerText || ''),
                    roles: [...li.querySelectorAll('.creditRole, .credit_roles')].map((x) => f(x.innerText)),
                })),
            };
        })
    );
    return {
        status: r ? r.status() : null,
        lists,
        creditMarker: (html.match(/<!-- CREDIT PROCESSED -->/g) || []).length,
        anchorAuthorList: await page.locator('#author-list').count(),
        pflLabel: await page.locator('.pflPlugin').count(),
        authorsText: flat(await page.locator('ul.authors').first().innerText().catch(() => null), 300),
    };
}

/**
 * A read beside the screens (not a step): the generic plugins in the order PluginRegistry loads them
 * on this install, from the query PKP\site\VersionDAO::getCurrentProducts() sends (no ORDER BY; within
 * one sequence number PluginRegistry::loadCategory() keeps that order, and so registers their hooks).
 */
function loadOrder(app, sql, contextId = 1) {
    return sql(
        app,
        `select v.product from versions as v left join plugin_settings as ps on ps.plugin_name = lower(v.product_class_name) and ps.setting_name = 'enabled' and (coalesce(context_id, 0) = ${contextId} or v.sitewide = 1)
         where v.current = 1 and (ps.setting_value = '1' or v.lazy_load != 1) and v.product_type = 'plugins.generic'`
    )
        .split('\n')
        .filter((p) => /^(credit|pflPlugin)$/.test(p));
}

/** The report's precondition for a development install: CRediT's current `versions` row deleted and inserted again. */
const REORDER = "WITH d AS (DELETE FROM versions WHERE product_type = 'plugins.generic' AND product = 'credit' AND current = 1 RETURNING *) INSERT INTO versions SELECT * FROM d";
/** The two plugins' current rows in table order (PostgreSQL's ctid), a read beside the steps. */
const ROW_ORDER = "SELECT ctid || ' ' || product FROM versions WHERE current = 1 AND product IN ('credit', 'pflPlugin') ORDER BY ctid";

/** The report's check: the query VersionDAO::getCurrentProducts() sends, narrowed to the two plugins (journal 1). */
const CHECK = "SELECT v.product FROM versions v LEFT JOIN plugin_settings ps ON ps.plugin_name = LOWER(v.product_class_name) AND ps.setting_name = 'enabled' AND (COALESCE(ps.context_id, 0) = 1 OR v.sitewide = 1) WHERE v.current = 1 AND (ps.setting_value = '1' OR v.lazy_load <> 1) AND v.product IN ('credit', 'pflPlugin')";

module.exports = {CHECK, REORDER, ROW_ORDER, T, flat, sleep, CASE, PLUGINS, openPlugins, setPlugin, showCreditRoles, openWorkflow, unpublish, publish, openPage, openContributorEdit, setRole, saveContributor, readArticle, loadOrder};
