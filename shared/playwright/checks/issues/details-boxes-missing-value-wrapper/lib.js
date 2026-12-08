// Helpers of walk.js here (issue report docs/issues/pkp-lib-13904-details-boxes-missing-value-wrapper.md).
// Requiring this file runs nothing. Every helper drives the screens as a person does: Settings > Workflow >
// "Submission" > "Metadata", the workflow's Publication pages and its "Preview", Settings > Distribution >
// "License". watchWrites(), openWorkflow(), openEntry(), savePage() and typeRich() are copied from
// shared/playwright/checks/issues/plain-summary-required-refuses-other-saves/lib.js, and setLicenseTerms() from
// shared/playwright/checks/issues/book-page-license-link-no-address/lib.js, so this folder stands alone.
const {idle} = require('../../../probe');

const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); // sampling only
const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PUB_WRITE = /\/api\/v1\/submissions\/\d+\/publications\/\d+$/;
const wf = (page) => page.locator('[role="dialog"]:visible').first();

/** Per app, on PKP's default test dataset (docs/process/dataset.md): the unpublished item in Production the steps
 *  edit and preview, and the published item the neighbour check reads. */
const CASES = {
    ojs: {id: 5, published: 'en/article/view/17'},
    omp: {id: 4, published: 'en/catalog/book/14'},
    ops: {id: 1, published: 'en/preprint/view/2'},
};
const USER = 'dbarnes';
const TEXT = {
    dataAvailability: 'lr7ir The data are deposited in the institutional repository.',
    fundingStatement: 'lr7ir This work was funded by the Research Council.',
    copyrightHolder: 'lr7ir Holder',
    copyrightYear: '2026',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    licenseTerms: 'lr7ir License terms of the journal.',
};
const BOXES = {
    dataAvailability: 'Enable data availability statement metadata',
    fundingStatement: 'Enable funding statement metadata',
};
/** The boxes the issue names (OMP adds its "License" box, which has the same shape). */
const TARGETS = ['dataAvailability', 'fundingStatement', 'copyright', 'license'];

function watchWrites(page) {
    const all = [];
    page.on('response', async (r) => {
        const u = r.url();
        if (!/\/api\/v1\//.test(u) || /_test\//.test(u) || r.request().method() === 'GET') return;
        const e = {at: Date.now(), op: r.request().headers()['x-http-method-override'] || r.request().method(),
            url: u.replace(/^https?:\/\/[^/]+/, '').split('?')[0], status: r.status()};
        all.push(e);
        if (r.status() >= 400) e.body = flat(await r.text().catch(() => null), 400);
    });
    return {all, since: (t) => all.filter((x) => x.at >= t).map(({at, ...x}) => x)};
}

/** Settings > Workflow > "Submission" > "Metadata": tick each named "Enable … metadata" box the form offers, "Save". */
async function enableMetadata(page, app, names) {
    const {WorkflowSubmissionSettings, saveWatchingStatus} = require('../../../pages/SubmissionIntakePages.js');
    const s = new WorkflowSubmissionSettings(page, app.contextPath);
    await s.goto('Metadata');
    const out = {offered: {}};
    for (const n of names) {
        const box = s.metadata.box(BOXES[n]);
        out.offered[n] = (await box.count()) > 0;
        if (out.offered[n]) await box.check();
    }
    const {response, statuses} = await saveWatchingStatus(page, s.metadata);
    out.status = response.status();
    out.statuses = statuses;
    return out;
}

/** Open a submission's workflow as an editor (the editorial dashboard's own address for it). */
async function openWorkflow(app, page, id) {
    await page.goto(app.url(`/index.php/${app.contextPath}/dashboard/editorial?workflowSubmissionId=${id}`));
    await wf(page).waitFor({timeout: T});
    await idle(page);
}

/** A Publication page from the workflow's side menu ("Data", "Metadata", …). Returns false when the menu lacks it. */
async function openEntry(page, name) {
    const dialog = wf(page);
    const entry = dialog.getByRole('link', {name, exact: true}).first();
    if (!(await entry.isVisible().catch(() => false))) {
        const group = dialog.getByRole('link', {name: /^(Publication|Preprint)$/}).first();
        if (await group.count()) await group.click();
        await idle(page);
    }
    if (!(await entry.isVisible().catch(() => false))) return false;
    await entry.click({timeout: T});
    await dialog.getByRole('heading', {name: new RegExp(`^(Publication|Preprint): ${esc(name)}$`, 'i')}).first().waitFor({timeout: T}).catch(() => {});
    await idle(page);
    await dialog.getByRole('button', {name: 'Save', exact: true}).first().waitFor({timeout: 20_000}).catch(() => {});
    await idle(page);
    return true;
}

/** "Save" on the open Publication page: the publication write's answer and what the page then says. */
async function savePage(page, writes) {
    const dialog = wf(page);
    const button = dialog.getByRole('button', {name: 'Save', exact: true}).first();
    if (await button.isDisabled().catch(() => null)) return {pressed: false, disabled: true};
    const t = Date.now();
    await button.click();
    await Promise.race([
        dialog.locator('[role="status"]').filter({hasText: 'Saved'}).first().waitFor({timeout: 15_000}),
        dialog.locator('.pkpFormErrors, .pkpFieldError').first().waitFor({timeout: 15_000}),
    ]).catch(() => {});
    await idle(page);
    await sleep(300);
    return {
        pressed: true,
        writes: writes.since(t).filter((x) => PUB_WRITE.test(x.url)),
        status: await dialog.locator('[role="status"]').allInnerTexts().then((a) => a.map((x) => flat(x)).filter(Boolean)).catch(() => []),
        fieldErrors: await dialog.locator('.pkpFieldError').evaluateAll((els) => els.filter((e) => e.offsetParent !== null).map((e) => e.innerText.replace(/\s+/g, ' ').trim())).catch(() => []),
    };
}

/** Type into a TinyMCE box by its editor id (replacing what it holds). */
async function typeRich(page, id, text) {
    await page.locator(`#${id}_ifr`).waitFor({state: 'visible', timeout: T});
    await page.waitForFunction((i) => !!(window.tinymce && window.tinymce.get(i) && window.tinymce.get(i).initialized), id, {timeout: T});
    await page.frameLocator(`#${id}_ifr`).locator('body').click();
    await page.waitForFunction((i) => window.tinymce.get(i).hasFocus(), id, {timeout: 5000}).catch(() => {});
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.press('Delete');
    if (text) await page.keyboard.type(text);
}

/** The first visible rich box of the open dialog whose editor id names `field` (the English one). */
async function richId(page, field) {
    const frames = wf(page).locator(`iframe[id*="${field}"]`);
    const ids = await frames.evaluateAll((els) => els.filter((e) => e.getClientRects().length).map((e) => e.id));
    const id = ids.find((i) => /-en_ifr$/.test(i)) || ids[0];
    return id ? id.replace(/_ifr$/, '') : null;
}

/** On the open workflow: the Publication page `entries[0]` (or the next one the menu has), the rich box `field` typed, "Save". */
async function typeStatement(page, writes, entries, field, text) {
    const out = {field};
    for (const e of entries) {
        if (await openEntry(page, e)) { out.entry = e; break; }
    }
    if (!out.entry) return {...out, offered: false};
    const id = await richId(page, field);
    if (!id) return {...out, offered: false, boxes: await wf(page).locator('.pkpFormFieldLabel').allInnerTexts().catch(() => [])};
    out.offered = true;
    await typeRich(page, id, text);
    out.save = await savePage(page, writes);
    return out;
}

/**
 * "Permissions & Disclosure": Copyright Holder (English), Copyright Year, License URL typed, "Save". A box that
 * shows the context's default is locked until its "Override" is pressed (the form's optIntoEdit).
 */
async function setPermissions(page, writes) {
    if (!(await openEntry(page, 'Permissions & Disclosure'))) return {offered: false};
    const d = wf(page);
    const out = {offered: true, overridden: []};
    for (const [sel, text] of [['input[name="copyrightHolder-en"]', TEXT.copyrightHolder], ['input[name="copyrightYear"]', TEXT.copyrightYear], ['input[name="licenseUrl"]', TEXT.licenseUrl]]) {
        const input = d.locator(sel).first();
        if (await input.isDisabled()) {
            const field = d.locator('.pkpFormField').filter({has: page.locator(sel)}).first();
            await field.getByRole('button', {name: 'Override', exact: true}).click();
            await page.waitForFunction((s) => { const e = document.querySelector(s); return e && !e.disabled; }, sel, {timeout: T});
            out.overridden.push(sel);
        }
        await input.fill(text);
    }
    out.save = await savePage(page, writes);
    return out;
}

/** The workflow's "Preview": the page it opens (same tab). */
async function preview(page) {
    const btn = wf(page).locator('[data-cy="workflow-controls-right"]').getByRole('button', {name: 'Preview', exact: true});
    await btn.waitFor({timeout: T});
    await Promise.all([
        page.waitForURL(/\/(article|preprint)\/view\/|\/catalog\/book\//, {timeout: T}),
        btn.click(),
    ]);
    await page.waitForLoadState('load');
    await idle(page);
    return page.url();
}

/** Settings > Distribution > "License": License Terms typed (the License choice left alone), "Save". */
async function setLicenseTerms(page, app, text) {
    await page.goto(app.url(`/index.php/${app.contextPath}/en/management/settings/distribution`));
    await idle(page);
    await page.locator('#license-button').click();
    const form = page.locator('#license');
    await form.getByRole('button', {name: 'Save', exact: true}).waitFor({timeout: T});
    await idle(page);
    const ifr = form.locator('iframe[id*="licenseTerms"]').first();
    const id = (await ifr.getAttribute('id')).replace(/_ifr$/, '');
    await typeRich(page, id, text);
    const answer = page.waitForResponse((r) => /\/api\/v1\/contexts\/\d+$/.test(new URL(r.url()).pathname) && r.request().method() !== 'GET', {timeout: T}).catch(() => null);
    await form.getByRole('button', {name: 'Save', exact: true}).click();
    const r = await answer;
    await form.locator('[role="status"]').filter({hasText: 'Saved'}).first().waitFor({timeout: 10_000}).catch(() => {});
    return {status: r ? r.status() : null};
}

/**
 * As the site administrator: Administration > "Delete Template Cache", confirmed. The default theme's compiled style
 * sheet is cached until then, so a change to its LESS files shows only after it (the fix trial's step).
 */
async function clearTemplateCache(page, app) {
    await page.goto(app.url('/index.php/index/admin'));
    await idle(page);
    const btn = page.getByRole('button', {name: 'Delete Template Cache', exact: true});
    await btn.waitFor({timeout: T});
    page.once('dialog', (d) => d.accept());
    await Promise.all([page.waitForLoadState('load'), btn.click()]);
    await idle(page);
    return {url: page.url()};
}

/**
 * The details page's items as a theme sees them: for every outermost `.item` of the page's object (article,
 * preprint, book), its classes, its `.label`, whether its content is in a `.value` (or in `.sub_item`s), the
 * text that sits outside both, its markup, and where the label and the content are drawn.
 */
async function surveyItems(page) {
    return page.evaluate(() => {
        const root = document.querySelector('.obj_article_details, .obj_preprint_details, .obj_monograph_full, .obj_chapter') || document.body;
        const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y + window.scrollY), Math.round(b.width), Math.round(b.height)]; };
        const t = (s) => (s || '').replace(/\s+/g, ' ').trim();
        const items = [...root.querySelectorAll('.item')].filter((e) => !e.parentElement.closest('.item'));
        return items.map((it) => {
            const kids = [...it.childNodes];
            const label = it.querySelector(':scope > .label');
            const value = it.querySelector(':scope > .value');
            const subs = it.querySelectorAll(':scope > .sub_item').length;
            const loose = kids.filter((n) => !(n.nodeType === 1 && (n.matches('.label, .value, .sub_item, .pkp_screen_reader') || n.tagName === 'SCRIPT')))
                .map((n) => t(n.textContent) || (n.nodeType === 1 && n.querySelector('img') ? '[img]' : '')).filter(Boolean).join(' | ');
            const firstContent = kids.find((n) => n.nodeType === 1 && !n.matches('.label'));
            return {
                cls: it.className,
                tag: it.tagName.toLowerCase(),
                attrs: [...it.attributes].map((a) => a.name),
                label: label ? t(label.textContent) : null,
                hasValue: !!value,
                subItems: subs,
                loose: loose.slice(0, 300),
                inValue: value ? t(value.textContent).slice(0, 200) : null,
                html: it.outerHTML.replace(/\s+/g, ' ').trim().slice(0, 700),
                rect: r(it), labelRect: r(label), contentRect: r(firstContent),
            };
        });
    });
}

/** The items the issue names, judged: present, content in `.value`, nothing outside it. */
function judge(items) {
    const out = {};
    for (const k of TARGETS) {
        const it = items.find((i) => i.cls.split(/\s+/).includes(k));
        out[k] = it ? {present: true, hasValue: it.hasValue, loose: it.loose, label: it.label, html: it.html} : {present: false};
        if (it) out[k].asDocumented = it.hasValue && !it.loose;
    }
    return out;
}

module.exports = {CASES, USER, TEXT, TARGETS, T, flat, wf, watchWrites, enableMetadata, openWorkflow, openEntry, savePage,
    typeRich, typeStatement, setPermissions, preview, setLicenseTerms, clearTemplateCache, surveyItems, judge};
