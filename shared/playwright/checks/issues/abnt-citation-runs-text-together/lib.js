// Helpers of walk.js (issue report docs/issues/U13-A7-abnt-citation-runs-text-together.md).
// Requiring this file runs nothing. Every helper presses what a person presses, or types an
// address; the page objects are required inside the helpers (the kit exports the app's root
// while the script's function runs). `openPublication` and `post` are copied from
// ../listing-offers-galley-without-file/lib.js (openGalleys, post), so this folder stays
// self-contained.
const {expect} = require('@playwright/test');
const {idle} = require('../../../probe');

const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim());

/** Settings › Website › "Plugins": tick "Citation Style Language" when it is off (the signed-in manager). */
async function enablePlugin(page, app) {
    const {CitationStyleSettings} = require('../../../pages/ArticleLandingPages');
    const settings = new CitationStyleSettings(page, app.contextPath);
    await settings.openPlugins();
    const was = await settings.enabledBox().isChecked();
    if (!was) await settings.setEnabled(true);
    return {wasEnabled: was, enabled: await settings.enabledBox().isChecked()};
}

/** The plugin's arrow › "Settings": type `place` into "Publisher Location", "OK"; read back on reopening. */
async function setPlace(page, app, place) {
    const {CitationStyleSettings} = require('../../../pages/ArticleLandingPages');
    const settings = new CitationStyleSettings(page, app.contextPath);
    await settings.openPlugins();
    await settings.openSettings();
    await settings.publisherLocationBox().fill(place);
    await settings.okButton().click();
    await settings.expectClosed();
    await settings.openSettings();
    return {publisherLocation: await settings.publisherLocationBox().inputValue()};
}

/**
 * Open a submission in the editorial workflow on a page of its newest version ("Preprint" ›
 * "Galleys" on a preprint server), where the version's "Post" is offered.
 */
async function openPublication(page, app, submissionId) {
    const {WorkflowPage} = require('../../../pages/WorkflowPage.js');
    const group = app.name === 'ops' ? 'Preprint' : 'Publication';
    const frame = new WorkflowPage(page, app.contextPath, {labels: {publicationGroup: group}});
    await frame.gotoEditorial(submissionId);
    await frame.expectVersionLoaded().catch(() => {});
    await idle(page);
    const link = frame.menuLink('Galleys');
    if (!(await link.last().isVisible().catch(() => false))) {
        if (app.line !== 'stable-3_5_0' && (await frame.latestVersionNode().isVisible().catch(() => false))) await frame.latestVersionNode().click();
        else await frame.publicationGroup().click();
    }
    await expect(link.last()).toBeVisible({timeout: T});
    await link.last().click();
    await idle(page);
    await sleep(1_000);
}

/** The workflow's "Post" on a preprint server, confirmed with the window's "Post". */
async function post(page) {
    const control = page.getByRole('button', {name: 'Post', exact: true}).first();
    await expect(control).toBeVisible({timeout: T});
    await control.click();
    const confirm = page.getByRole('dialog').filter({hasText: 'Are you sure you want to post this?'});
    await expect(confirm).toBeVisible({timeout: T});
    const text = flat(await confirm.last().innerText()).slice(0, 300);
    const answered = page.waitForResponse((r) => /\/publications\/\d+\/publish/.test(r.url()) && r.request().method() !== 'GET', {timeout: T});
    await confirm.getByRole('button', {name: 'Post', exact: true}).last().click();
    const r = await answered;
    await page.getByRole('button', {name: 'Unpost', exact: true}).first().waitFor({timeout: T}).catch(() => {});
    await idle(page);
    return {confirm: text, status: r.status()};
}

/**
 * On an open item page, signed out: "More Citation Formats", then each format of `names` in
 * turn (all the list offers when `names` is null); returns each one's answer, text and markup.
 * `onAbnt` runs after "ABNT" is shown (the screen record).
 */
async function readFormats(page, names, onAbnt) {
    const output = page.locator('#citationOutput');
    await output.waitFor({state: 'visible', timeout: T});
    const out = {primary: flat(await output.innerText()), formats: {}};
    const button = page.locator('button[aria-controls="cslCitationFormats"]');
    const list = page.locator('#cslCitationFormats');
    const links = list.locator('a[data-json-href]');
    out.offered = (await links.allTextContents()).map(flat);
    for (const name of names || out.offered) {
        if (!(await list.isVisible())) await button.click();
        await list.waitFor({state: 'visible', timeout: T});
        const link = links.filter({hasText: new RegExp(`^\\s*${name}\\s*$`)});
        const href = await link.getAttribute('data-json-href');
        const answered = page.waitForResponse((r) => r.url() === href, {timeout: T}).catch(() => null);
        await link.click();
        const answer = await answered;
        await sleep(800);
        await idle(page);
        out.formats[name] = {status: answer ? answer.status() : null, text: flat(await output.innerText()), html: flat(await output.innerHTML())};
        if (name === 'ABNT' && onAbnt) await onAbnt();
    }
    return out;
}

module.exports = {T, sleep, flat, enablePlugin, setPlace, openPublication, post, readFormats};
