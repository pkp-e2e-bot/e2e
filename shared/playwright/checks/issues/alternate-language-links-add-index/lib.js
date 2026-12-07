// Helpers of walk.js here (pkp/pkp-lib#13986). Requiring this file runs nothing. Every helper drives
// the public screens a signed-out visitor uses (the primary menu, "Login", the search box, a list's
// item titles) or reads the page in the browser (the alternate links in <head>).
const {idle} = require('../../../probe');

const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));

/** A link of the primary menu by its exact words ("Home", "Archives", "Catalog", "About"). */
function menuLink(page, name) {
    return page.locator('#navigationPrimary').getByRole('link', {name, exact: true}).first();
}

/** "About" › "About the Journal" ("About the Press", "About the Server"). On main the theme's script
 *  turns "About", which holds a submenu, into a button that opens it; on 3.5 it stays a link whose
 *  submenu opens on hover. */
async function openAboutContext(page) {
    const nav = page.locator('#navigationPrimary');
    const button = nav.getByRole('button', {name: 'About', exact: true}).first();
    if (await button.count()) await button.click();
    else await nav.getByRole('link', {name: 'About', exact: true}).first().hover();
    await page.locator('#navigationPrimary').getByRole('link', {name: /^About the (Journal|Press|Server)$/}).first().click();
    await idle(page);
}

/** An item's own page through the screens: OJS "Archives" › the first issue › its first article,
 *  OMP "Catalog" › the first book, OPS "Archives" › the first preprint. Returns the item's title. */
async function openFirstItem(page, app) {
    await page.goto(app.url(`/index.php/${app.contextPath}/en`));
    await idle(page);
    let link;
    if (app.name === 'ojs') {
        await menuLink(page, 'Archives').click();
        await idle(page);
        await page.locator('.obj_issue_summary a.title').first().click();
        await idle(page);
        link = page.locator('.obj_article_summary .title a').first();
    } else if (app.name === 'omp') {
        await menuLink(page, 'Catalog').click();
        await idle(page);
        link = page.locator('.obj_monograph_summary .title a').first();
    } else {
        await menuLink(page, 'Archives').click();
        await idle(page);
        link = page.locator('.obj_preprint_summary .title a').first();
    }
    const title = flat(await link.innerText(), 160);
    await link.click();
    await idle(page);
    return title;
}

/** The header's "Search", a word typed in the search box, Enter. */
async function search(page, words) {
    await page.locator('.pkp_navigation_search_wrapper a.pkp_search').first().click();
    await idle(page);
    const box = page.locator('form.cmp_form input[name="query"]').first();
    await box.fill(words);
    await box.press('Enter');
    await idle(page);
}

/**
 * The page's own address and its <link rel="alternate" hreflang> tags, with the address each should
 * carry: the page's address (query string dropped) with `/<context>/en` swapped for the language's
 * segment, and no language for x-default. `match` compares exactly; `extraIndex` names the links
 * that differ from it only by a trailing `/index` the page's own address does not carry.
 */
async function readAlternates(page, contextPath) {
    const url = page.url().split('?')[0].split('#')[0];
    const alternates = await page.locator('head link[rel="alternate"][hreflang]').evaluateAll((ls) => ls.map((l) => ({hreflang: l.getAttribute('hreflang'), href: l.getAttribute('href')})));
    const marker = `/${contextPath}/en`;
    const i = url.indexOf(marker);
    const own = (seg) => (i < 0 ? null : url.slice(0, i) + `/${contextPath}` + (seg ? `/${seg}` : '') + url.slice(i + marker.length));
    const segOf = (h) => (h === 'x-default' ? '' : h.replace('-', '_'));
    const checked = alternates.map((a) => {
        const expected = own(segOf(a.hreflang));
        const short = expected && expected.replace(/(\/index)+$/, '');
        return {
            ...a, expected, match: a.href === expected,
            extraIndex: a.href !== expected && a.href === `${expected}/index`,
            // the same page's address without its trailing `/index` (the home page reached at `…/en/index`)
            matchShort: a.href !== expected && a.href === short,
        };
    });
    return {url, alternates: checked, allMatch: checked.length > 0 && checked.every((a) => a.match || a.matchShort)};
}

module.exports = {flat, menuLink, openAboutContext, openFirstItem, search, readAlternates};
