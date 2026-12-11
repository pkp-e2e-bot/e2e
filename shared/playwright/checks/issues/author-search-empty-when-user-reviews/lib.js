// Helpers of walk.js here (issue report docs/issues/pkp-lib-12415-author-search-empty-when-user-reviews.md).
// Requiring this file runs nothing. Every helper drives the editorial dashboard as a person does.
const {idle, screen} = require('../../../probe');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));

/**
 * Per app, on PKP's default test dataset: the assistant who also holds a review request, the
 * submission they work on with its author's family name and a title word, the same submission's
 * other assistant (no review request), and the author of the submission the first one reviews.
 */
const CASES = {
    ojs: {reviewing: 'shellier', sub: 9, author: 'Paglieri', title: 'Hansen', other: 'svogt', reviewedAuthor: 'Zedd', reviewedSub: 20},
    omp: {reviewing: 'gcox', sub: 4, author: 'Beaty', title: 'Canadians', other: 'mfritz', reviewedAuthor: 'Zedd', reviewedSub: 18},
};

/** Submissions (Editor Dashboard), "Assigned to me": heading and the IDs listed. */
async function openAssigned(page, app) {
    const {EditorialDashboardPage} = require('../../../pages/EditorialDashboardPage.js');
    const d = new EditorialDashboardPage(page, app.contextPath);
    await d.goto();
    await idle(page);
    await page.locator('main table tbody tr').first().waitFor({timeout: 20_000}).catch(() => {});
    await sleep(500);
    return {heading: flat(await d.heading().innerText().catch(() => null), 80), ids: await rowIds(page)};
}

/** The IDs of the listed rows (the first cell), or [] when the list reads "No Items". */
async function rowIds(page) {
    const rows = await page.locator('main table tbody tr').evaluateAll((rs) => rs.map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
    return rows.filter((t) => !/^No Items/.test(t)).map((t) => (t.match(/^(\d+)/) || [null, t.slice(0, 40)])[1]);
}

/**
 * Search the phrase as the line's screen offers it: on main the side menu's "Search submissions"
 * box (lands on "Search Results"); on 3.5 the box above the list ("Search submissions, ID, authors,
 * keywords, etc.") on "Assigned to me". Returns the heading, the IDs listed, the list's text and
 * the browser's own submission-list answers (status, itemsMax). Never throws on an empty list.
 */
async function search(page, app, phrase) {
    const {EditorialDashboardPage} = require('../../../pages/EditorialDashboardPage.js');
    const d = new EditorialDashboardPage(page, app.contextPath);
    const apis = [];
    const onResponse = async (r) => {
        if (/\/_submissions(\/assigned)?\?/.test(r.url())) {
            let max = null;
            try { max = (await r.json()).itemsMax; } catch (e) { /* not JSON */ }
            apis.push({status: r.status(), path: decodeURIComponent(r.url().replace(/.*index\.php/, '')).slice(0, 300), itemsMax: max});
        }
    };
    page.on('response', onResponse);
    const side = d.globalSearchBox();
    const via = (await side.count()) ? 'side menu "Search submissions"' : 'list "Search submissions, ID, authors, keywords, etc."';
    if (await side.count()) {
        await side.click();
        await side.fill('');
        await side.pressSequentially(phrase, {delay: 25});
        await side.press('Enter');
    } else {
        await d.searchFor(phrase);
    }
    await sleep(1200);
    await idle(page);
    await page.locator('main table tbody tr').first().waitFor({timeout: 15_000}).catch(() => {});
    await sleep(500);
    page.off('response', onResponse);
    const out = {phrase, via, heading: flat(await d.heading().innerText().catch(() => null), 80), ids: await rowIds(page)};
    out.list = flat(await page.locator('main table tbody').innerText().catch(() => ''), 500);
    out.apis = apis;
    out.screen = await screen(page);
    return out;
}

module.exports = {CASES, sleep, flat, openAssigned, rowIds, search};
