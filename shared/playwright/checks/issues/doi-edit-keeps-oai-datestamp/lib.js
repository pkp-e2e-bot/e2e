// Helpers of walk.js (issue report docs/issues/pkp-lib-12958-doi-edit-keeps-oai-datestamp.md).
// Self-contained: requires only the probe kit and the suite's page objects. Requiring this file
// runs nothing. Every helper reads or drives what a person reaches: the OAI-PMH address (signed
// out, as a harvester), the publication's REST address typed into the signed-in browser, and the
// DOIs page.
const {idle, sql} = require('../../../probe');
const {readOai} = require('../../../pages/OaiPages.js');

const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 800) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));

/** The record a step reads: its GetRecord answer's datestamp and the DOI-shaped dc fields. */
async function oaiRecord(app, kind, id) {
    const repo = REPO[app.name];
    const a = await readOai(app.baseURL, app.contextPath, `verb=GetRecord&metadataPrefix=oai_dc&identifier=oai:${repo}:${kind}/${id}`);
    const h = (a.headers || [])[0] || {};
    const body = String(a.body || '');
    const dois = [...body.matchAll(/<dc:(identifier|relation|source)[^>]*>(10\.[^<]*)<\/dc:\1>/g)].map((m) => `${m[1]} ${m[2]}`);
    return {status: a.status, error: a.error ? `${a.error.code}: ${a.error.message}` : null, identifier: h.identifier || null, datestamp: h.datestamp || null, status_: h.status || null, dois};
}
const REPO = {ojs: 'ojs2.localhost', omp: 'omp.localhost', ops: 'ops.localhost'};

/** The publication typed as an address in the signed-in browser: its lastModified and doiObject. */
async function apiPublication(page, app, id, pub) {
    const r = await page.goto(app.url(`/index.php/${app.contextPath}/api/v1/submissions/${id}/publications/${pub}`));
    const body = await page.locator('body').innerText().catch(() => '');
    let json = null;
    try { json = JSON.parse(body); } catch (e) { return {status: r ? r.status() : null, error: flat(body, 300)}; }
    return {status: r ? r.status() : null, lastModified: json.lastModified, doi: json.doiObject ? json.doiObject.doi : null};
}

/** "DOIs" from the side menu; the item's row, expanded. Returns what the page shows about it. */
async function openDoiRow(page, app, dois, id) {
    await dois.goto();
    const row = dois.row(id);
    await row.waitFor({timeout: T});
    await dois.expand(row, id);
    await idle(page);
    return {
        prefixWarning: await dois.prefixWarning().isVisible().catch(() => false),
        rowText: flat(await row.innerText().catch(() => null), 400),
        types: await dois.doiTypes(row).catch(() => []),
    };
}

/**
 * "Edit", the box of `type` set to `value` ('' empties it), "Save". Returns the DOI requests the
 * save sent with their answers, the box's value afterwards and the time of the save.
 */
async function editDoi(page, dois, id, type, value) {
    const row = dois.row(id);
    await dois.expand(row, id);
    const sent = [];
    const listener = (r) => {
        if (/\/api\/v1\/(dois|submissions)/.test(r.url()) && r.request().method() !== 'GET') {
            sent.push({method: r.request().method(), override: r.request().headers()['x-http-method-override'] || null, url: r.url().replace(/^https?:\/\/[^/]+/, ''), status: r.status(), body: flat(r.request().postData(), 200)});
        }
    };
    page.on('response', listener);
    const at = new Date().toISOString();
    let error = null;
    try {
        await dois.startEditing(row);
        const box = dois.doiBox(row, type);
        await box.fill(value);
        await dois.saveEditing(row);
        await idle(page);
    } catch (e) {
        error = flat(e.message, 300);
    }
    await sleep(500);
    page.off('response', listener);
    return {at, sent, error, boxAfter: await dois.doiBox(row, type).inputValue().catch(() => null), badge: flat(await dois.doiBadge(row, type).innerText().catch(() => null), 80)};
}

/** Tick the row, "Bulk Actions" › "Mark DOIs Registered", confirm. Returns the action's answer. */
async function markRegistered(page, dois, id) {
    await dois.goto();
    const at = new Date().toISOString();
    try {
        const r = await dois.runBulk('Mark DOIs Registered', [id]);
        await idle(page);
        const row = dois.row(id);
        await dois.expand(row, id);
        return {at, status: r.status(), url: r.url().replace(/^https?:\/\/[^/]+/, ''), badge: flat(await dois.rowBadge(row).innerText().catch(() => null), 80)};
    } catch (e) {
        return {at, error: flat(e.message, 300)};
    }
}

/** The stored dates the datestamp is made of (evidence beside the screens, never a step). */
function storedDates(app, pub) {
    return sql(app, `select p.last_modified, s.last_modified, coalesce(i.last_modified::text, '-'), coalesce(d.doi, '-'), coalesce(d.status::text, '-')
        from publications p join submissions s on s.submission_id = p.submission_id left join issues i on i.issue_id = p.issue_id
        left join dois d on d.doi_id = p.doi_id where p.publication_id = ${pub}`);
}

module.exports = {T, sleep, flat, oaiRecord, apiPublication, openDoiRow, editDoi, markRegistered, storedDates};
