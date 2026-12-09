// Helpers of walk.js (docs/issues/pkp-lib-13286-revision-upload-cancel-keeps-new-file.md). Requiring
// this file runs nothing. Copied and adapted so this folder stays self-contained: the wizard, list,
// galley and stored-row helpers from sync/pkp-lib-13288/lib.js; the row menu and rename from
// issues/author-update-file-details-offered-then-refused/lib.js.
const fs = require('fs');
const os = require('os');
const path = require('path');
const {idle, sql} = require('../../../probe');

const T = 30_000;
const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Two small PDFs under the steps' names in a temp folder: {one, two}, each {path, name}. */
function twoFiles(tag) {
    const src = path.join(__dirname, '..', '..', '..', '..', '..', 'apps', 'ojs', 'playwright', 'fixtures', 'files', 'article.pdf');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `${tag}-`));
    const mk = (name) => { const p = path.join(dir, name); fs.copyFileSync(src, p); return {path: p, name}; };
    return {one: mk(`${tag}-one.pdf`), two: mk(`${tag}-two.pdf`)};
}

/** Open a submission's workflow by address (the dashboard's "View"), optionally on a side-menu page. */
async function openWorkflow(page, app, id, menuKey) {
    const locale = app.line === 'stable-3_4_0' || app.line === 'stable-3_3_0' ? '' : '/en';
    await page.goto(app.url(`/index.php/${app.contextPath}${locale}/dashboard/editorial?workflowSubmissionId=${id}${menuKey ? `&workflowMenuKey=${menuKey}` : ''}`));
    await idle(page);
}

const listTable = (page, title) => page.getByRole('table', {name: title, exact: true});

/** The rows of the list `title`, each as its flat text. */
async function listRows(page, title = 'Submission Files') {
    const table = listTable(page, title);
    await table.first().waitFor({state: 'visible', timeout: T});
    await idle(page);
    const rows = table.first().locator('tbody tr').filter({has: page.getByRole('rowheader')});
    return (await rows.allInnerTexts()).map((t) => flat(t, 200));
}

/** "Upload" above the list `title`. */
function uploadButton(page, title = 'Submission Files') {
    return page.locator('div')
        .filter({has: page.getByRole('heading', {name: title, exact: true, level: 3})})
        .filter({has: listTable(page, title)})
        .last()
        .getByRole('button', {name: /^Upload( File)?$/});
}

/** The open upload wizard and its upload box. */
const wizard = (page) => page.getByRole('dialog').filter({has: page.locator('.pkp_controller_fileUpload')}).last();
const uploadBox = (page) => wizard(page).locator('.pkp_controller_fileUpload').first();

/** What step 1 shows: the window's title, the revision list, the upload box. */
async function stepOne(page) {
    const w = wizard(page);
    const s = w.locator('select[id^="revisedFileId"]');
    return {
        title: flat(await w.locator('h1, h2').first().innerText().catch(() => null), 120),
        revise: (await s.count()) ? {
            options: (await s.locator('option').allInnerTexts()).map((x) => flat(x, 120)),
            chosen: flat(await s.evaluate((e) => e.options[e.selectedIndex] && e.options[e.selectedIndex].text), 120),
        } : null,
        box: flat(await uploadBox(page).innerText().catch(() => null), 300),
    };
}

/** Every request the wizard sends to the upload, delete and cancel endpoints, with what was posted (token masked) and the answer. */
function watchWizard(page) {
    const list = [];
    const mine = (u) => /upload-file|delete-file|cancel-file-upload/.test(u);
    page.on('response', async (r) => {
        const q = r.request();
        if (!mine(q.url())) return;
        const op = (q.url().match(/upload-file|delete-file|cancel-file-upload/) || [q.url()])[0];
        const post = op === 'upload-file' ? undefined : decodeURIComponent(q.postData() || '').replace(/csrfToken=[^&]*/, 'csrfToken=…').slice(0, 500);
        const body = flat(await r.text().catch(() => null), 400);
        list.push({op, post, status: r.status(), body});
    });
    return list;
}

/** Choose `file` in the upload box ("Upload File", then "Change File") and wait for its upload's answer and the box naming it. */
async function pick(page, file) {
    const answered = page.waitForResponse((r) => /upload-file/.test(r.url()) && r.request().method() === 'POST', {timeout: 60_000});
    await wizard(page).locator('input[type="file"]').first().setInputFiles(file.path);
    const r = await answered;
    const body = await r.json().catch(() => null);
    await uploadBox(page).getByText(file.name).first().waitFor({state: 'visible', timeout: T}).catch(() => {});
    await idle(page);
    await sleep(800); // a re-pick's delete request goes out after the box names the file
    return body && body.uploadedFile ? body.uploadedFile : body;
}

/** "Continue", "Continue", "Complete"; returns whether the window closed. */
async function finish(page) {
    for (const next of ['2. Review Details', '3. Confirm']) {
        const dlg = page.getByRole('dialog').filter({has: page.getByRole('tab', {name: next, exact: true})}).last();
        await dlg.getByRole('button', {name: 'Continue', exact: true}).click();
        await dlg.getByRole('tab', {name: next, exact: true}).and(page.locator('[aria-selected="true"]')).waitFor({timeout: T});
        await idle(page);
    }
    const dlg = page.getByRole('dialog').filter({has: page.getByRole('tab', {name: '3. Confirm', exact: true})}).last();
    await dlg.getByRole('button', {name: 'Complete', exact: true}).click();
    await dlg.waitFor({state: 'hidden', timeout: T}).catch(() => {});
    await idle(page);
    await sleep(600);
    return {closed: !(await dlg.isVisible().catch(() => false))};
}

/** The wizard's "Cancel": returns the cancel request's answer and whether the window closed. */
async function cancel(page) {
    const w = wizard(page);
    const link = w.getByRole('link', {name: 'Cancel', exact: true}).or(w.getByRole('button', {name: 'Cancel', exact: true})).first();
    const answered = page.waitForResponse((r) => /cancel-file-upload/.test(r.url()), {timeout: T}).catch(() => null);
    await link.click();
    const r = await answered;
    await w.waitFor({state: 'hidden', timeout: T}).catch(() => {});
    await idle(page);
    await sleep(600);
    return {cancelAnswer: r ? flat(await r.text().catch(() => null), 300) : null, closed: !(await w.isVisible().catch(() => false))};
}

/** The galley list on the publication's "Galleys" page, and a galley's row by its label. */
const galleyManager = (page) => page.locator('[data-cy="galley-manager"]').first();
const galleyRow = (page, label) => galleyManager(page).locator('tbody tr').filter({has: page.getByText(label, {exact: true})}).first();

async function galleyRows(page) {
    await galleyManager(page).locator('table').first().waitFor({timeout: T});
    await idle(page);
    return (await galleyManager(page).locator('tbody tr').allInnerTexts()).map((t) => flat(t, 200));
}

/** A galley row's "More Actions" > `item`. */
async function galleyAction(page, label, item) {
    await galleyRow(page, label).locator('button[aria-label="More Actions"], button[aria-haspopup="menu"]').first().click();
    const mi = page.getByRole('menuitem', {name: item, exact: true}).first();
    await mi.waitFor({timeout: 15_000});
    await mi.click();
}

/** A file row's menu in the list `title` > "More Information". */
async function fileMoreInformation(page, title, rowText) {
    const row = listTable(page, title).first().locator('tbody tr').filter({hasText: rowText}).first();
    await row.waitFor({state: 'visible', timeout: 60_000});
    await row.locator('button[aria-haspopup="menu"]').last().click();
    const item = page.getByRole('menuitem', {name: 'More Information', exact: true}).first();
    await item.waitFor({timeout: 15_000});
    await item.click();
}

/** The open "Information Center" window: its title and the "History" lines {date, user, event}, then "Close". */
async function readInformationCenter(page) {
    const win = page.getByRole('dialog').filter({hasText: /Information Center/}).last();
    await win.waitFor({timeout: T});
    await win.locator('tbody tr.gridRow').first().waitFor({state: 'visible', timeout: T}).catch(() => {});
    await idle(page);
    const title = flat(await win.locator('h1, h2').first().innerText().catch(() => null), 200);
    const lines = await gridLines(win);
    await win.getByRole('button', {name: 'Close', exact: true}).first().click().catch(() => {});
    await win.waitFor({state: 'detached', timeout: T}).catch(() => {});
    await idle(page);
    return {title, lines};
}

/** The workflow's "Activity Log": the "Activity Log & Notes" window's lines, with the downloads they offer; then "Close". */
async function readActivityLog(page) {
    await page.locator('[role="dialog"]:visible').first().getByRole('button', {name: /Activity Log/}).first().click();
    const win = page.getByRole('dialog', {name: 'Activity Log & Notes', exact: true});
    await win.locator('tbody tr.gridRow').first().waitFor({timeout: T});
    await idle(page);
    const lines = await gridLines(win);
    const downloads = await win.locator('a').evaluateAll((as) => as
        .filter((a) => /download-file|downloadFile/.test(a.getAttribute('href') || ''))
        .map((a) => ({text: a.textContent.replace(/\s+/g, ' ').trim(), fileId: ((a.getAttribute('href') || '').match(/fileId=(\d+)/) || [])[1], href: a.getAttribute('href')})));
    const fetched = [];
    for (const d of downloads.slice(0, 8)) {
        const r = await page.request.get(d.href, {failOnStatusCode: false, maxRedirects: 0});
        fetched.push({fileId: d.fileId, status: r.status(), disposition: r.headers()['content-disposition'] || null});
    }
    await win.getByRole('button', {name: 'Close', exact: true}).first().click().catch(() => {});
    await win.waitFor({state: 'detached', timeout: T}).catch(() => {});
    return {lines, downloads: fetched};
}

async function gridLines(win) {
    return win.locator('tbody tr.gridRow').evaluateAll((rows) =>
        rows.filter((tr) => tr.getClientRects().length).map((tr) => {
            const cells = [...tr.querySelectorAll('td')].map((td) => {
                const c = td.cloneNode(true);
                c.querySelectorAll('script, a.show_extras').forEach((x) => x.remove());
                return c.textContent.replace(/\s+/g, ' ').trim();
            });
            return {date: cells[0], user: cells[1], event: cells[2]};
        }));
}

/** One submission file as stored: its current file, name, uploader's username and its uploads (file ids, oldest first). */
function storedFile(app, submissionFileId) {
    const row = sql(app, `select sf.submission_file_id, sf.file_id, (select username from users u where u.user_id = sf.uploader_user_id),
        (select setting_value from submission_file_settings s where s.submission_file_id = sf.submission_file_id and s.setting_name = 'name' and s.locale = 'en'),
        (select string_agg(r.file_id::text, ',' order by r.revision_id) from submission_file_revisions r where r.submission_file_id = sf.submission_file_id)
        from submission_files sf where sf.submission_file_id = ${Number(submissionFileId)}`);
    if (!row) return null;
    const [id, fileId, uploader, name, uploads] = row.split('|');
    return {id: Number(id), fileId: Number(fileId), uploader, name, uploads};
}

/** The event log lines naming the submission file since log id `after`: id|message|filename. */
function logLines(app, submissionFileId, after) {
    const rows = sql(app, `select e.log_id, e.message, coalesce((select setting_value from event_log_settings s where s.log_id = e.log_id and s.setting_name = 'filename' limit 1), ''), coalesce((select setting_value from event_log_settings s where s.log_id = e.log_id and s.setting_name = 'fileId' limit 1), '')
        from event_log e where e.log_id > ${Number(after)} and exists (select 1 from event_log_settings s where s.log_id = e.log_id and s.setting_name = 'submissionFileId' and s.setting_value = '${Number(submissionFileId)}') order by 1`);
    return rows ? rows.split('\n') : [];
}
const lastLogId = (app) => Number(sql(app, 'select coalesce(max(log_id), 0) from event_log'));


/** One PDF under `name` in a temp folder: {path, name}. */
function onePdf(tag, name) {
    const src = path.join(__dirname, '..', '..', '..', '..', '..', 'apps', 'ojs', 'playwright', 'fixtures', 'files', 'article.pdf');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `${tag}-`));
    const p = path.join(dir, name);
    fs.copyFileSync(src, p);
    return {path: p, name};
}

/** The window on top of the workflow. */
const topWindow = (page) => page.locator('[role="dialog"]:visible').last();

/** The window's name box: a legacy form's on 3.5, the Vue form's first text box on `main`. */
const nameBoxOf = (win) => win.locator('input[name^="name["], form input[type="text"]').first();

/**
 * On the row of list `title` that names `rowText`: "More Actions" > "Update File Details" (`main`) or
 * "Edit" (3.5), type `newName` in the name box, "Save". Returns the entry used, the box's value
 * before, and the save's answer.
 */
async function renameFile(page, title, rowText, newName) {
    const row = listTable(page, title).first().locator('tbody tr').filter({hasText: rowText}).first();
    await row.waitFor({state: 'visible', timeout: 60_000});
    await row.locator('button[aria-haspopup="menu"]').last().click();
    await page.getByRole('menuitem').first().waitFor({timeout: 10_000});
    const entries = (await page.getByRole('menuitem').allInnerTexts()).map((x) => flat(x, 60));
    const entry = entries.includes('Update File Details') ? 'Update File Details' : 'Edit';
    await page.getByRole('menuitem', {name: entry, exact: true}).first().click();
    const win = topWindow(page);
    await nameBoxOf(win).waitFor({state: 'visible', timeout: T});
    await idle(page);
    await sleep(500);
    const before = await nameBoxOf(win).inputValue();
    await nameBoxOf(win).fill(newName);
    const answered = page.waitForResponse((r) => r.request().method() !== 'GET' && /save-metadata|\/submissions\/\d+\/files\/\d+/.test(r.url()), {timeout: T}).catch(() => null);
    await win.getByRole('button', {name: 'Save', exact: true}).click();
    const r = await answered;
    await idle(page);
    await sleep(800); // the closed window's slot (patterns.md pitfall 4f)
    return {entries, entry, before, save: r ? {status: r.status(), body: flat(await r.text().catch(() => null), 200)} : null};
}

/** The wizard's "Cancel" once: the cancel request's answer (null when none went out) and whether the window closed. */
async function cancelOnce(page) {
    const w = wizard(page);
    const link = w.getByRole('link', {name: 'Cancel', exact: true}).or(w.getByRole('button', {name: 'Cancel', exact: true})).first();
    const answered = page.waitForResponse((r) => /cancel-file-upload/.test(r.url()), {timeout: 10_000}).catch(() => null);
    await link.click();
    const r = await answered;
    await w.waitFor({state: 'hidden', timeout: 8_000}).catch(() => {});
    await idle(page);
    await sleep(600);
    const open = await w.isVisible().catch(() => false);
    return {cancelAnswer: r ? flat(await r.text().catch(() => null), 300) : null, closed: !open,
        windowText: open ? flat(await w.innerText().catch(() => null), 400) : null};
}

module.exports = {T, flat, sleep, onePdf, openWorkflow, listRows, uploadButton, wizard, uploadBox, stepOne, watchWizard, pick, cancelOnce,
    galleyRows, galleyAction, fileMoreInformation, readInformationCenter, storedFile, logLines, lastLogId, renameFile, topWindow};
