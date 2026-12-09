// Helpers for the U21 A31 walk (walk.js beside it). Requiring this file runs nothing.
// startSubmission is copied from ../file-over-request-limit-server-error/lib.js and openChapters
// from ../chapter-author-order-change-lost/lib.js, so this folder stays self-contained.
const path = require('path');
const {signIn, idle} = require('../../../probe');

const ROOT = path.resolve(__dirname, '../../../../..');
const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const is35 = (app) => app.line === 'stable-3_5_0';

/** Mark the scope the heading reads look at: the last visible dialog, else main. */
async function markScope(page) {
    await page.evaluate(() => {
        document.querySelectorAll('[data-ir1209a-root]').forEach((e) => e.removeAttribute('data-ir1209a-root'));
        const vis = (e) => e.getClientRects().length > 0;
        const dialogs = [...document.querySelectorAll('[role="dialog"]')].filter(vis);
        const root = dialogs[dialogs.length - 1] || document.querySelector('main') || document.body;
        root.setAttribute('data-ir1209a-root', '1');
    });
}

/**
 * The headings Chromium's accessibility tree exposes under the scope, in tree order, as a
 * screen reader's heading list offers them: "h<level> <name>".
 */
async function axHeadings(page) {
    await markScope(page);
    const cdp = await page.context().newCDPSession(page);
    try {
        const {root} = await cdp.send('DOM.getDocument', {depth: 0});
        const {nodeId} = await cdp.send('DOM.querySelector', {nodeId: root.nodeId, selector: '[data-ir1209a-root]'});
        if (!nodeId) return [];
        const {node} = await cdp.send('DOM.describeNode', {nodeId});
        const {nodes} = await cdp.send('Accessibility.getFullAXTree');
        const byId = new Map(nodes.map((n) => [n.nodeId, n]));
        const top = nodes.find((n) => n.backendDOMNodeId === node.backendNodeId);
        const out = [];
        const walk = (n) => {
            for (const id of n.childIds || []) {
                const k = byId.get(id);
                if (!k) continue;
                if (!k.ignored && k.role && k.role.value === 'heading') {
                    const lvl = (k.properties || []).find((p) => p.name === 'level');
                    out.push(`h${lvl ? lvl.value.value : '?'} ${k.name ? k.name.value : ''}`.trim());
                }
                walk(k);
            }
        };
        if (top) walk(top);
        return out;
    } finally {
        await cdp.detach().catch(() => {});
    }
}

/** The visible h1-h6 elements under the scope: tag, text and where each sits (the markup behind the list). */
async function domHeadings(page) {
    await markScope(page);
    return page.evaluate(() => {
        const root = document.querySelector('[data-ir1209a-root]') || document.body;
        const visible = (el) => {
            for (let e = el; e; e = e.parentElement) {
                const s = getComputedStyle(e);
                if (s.display === 'none' || s.visibility === 'hidden' || e.getAttribute('aria-hidden') === 'true') return false;
            }
            return true;
        };
        return [...root.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(visible).map((h) => {
            const grid = h.closest('.pkp_controllers_grid');
            const where = grid ? `legacy grid #${grid.id.replace(/-[0-9a-f]+$/, '')} div.${h.parentElement.className}` : (h.parentElement.className || h.parentElement.tagName.toLowerCase());
            return `<${h.tagName.toLowerCase()}> ${h.innerText.replace(/\s+/g, ' ').trim()} (${where})`;
        });
    });
}

/** Levels that jump more than one below the heading before them: ["h2 Upload Files -> h4 Files"]. */
function skips(list) {
    const out = [];
    for (let i = 1; i < list.length; i++) {
        const a = Number(list[i - 1].slice(1, 2)), b = Number(list[i].slice(1, 2));
        if (b > a + 1) out.push(`${list[i - 1]} -> ${list[i]}`);
    }
    return out;
}

/**
 * Steps 1-3: sign in as `user`, open "Make a Submission" by its address, type the title, keep the
 * preselected choices (a group with none picks its first, English), tick the confirmation boxes and
 * press "Begin Submission". Returns the submission id and the step the wizard opened on.
 */
async function startSubmission(page, app, user, title) {
    await signIn(page, user, {contextPath: app.contextPath});
    await idle(page).catch(() => {});
    await page.goto(app.url(`/index.php/${app.contextPath}/en/submission`));
    await page.getByRole('heading', {name: /Make a Submission/}).first().waitFor({timeout: T});
    await idle(page);
    const body = page.frameLocator('iframe.tox-edit-area__iframe').first().locator('body');
    await body.click();
    await body.fill(title);
    for (const box of [page.getByRole('checkbox', {name: /meets all of these requirements/}), page.getByRole('checkbox', {name: /agree to have my data collected/})]) {
        if (await box.count()) await box.check();
    }
    const radios = await page.getByRole('radio').evaluateAll((els) => els.map((e) => ({name: e.name, checked: e.checked})));
    const groups = {};
    for (const x of radios) (groups[x.name] ||= []).push(x);
    for (const [g, list] of Object.entries(groups)) if (!list.some((x) => x.checked)) await page.locator(`input[type=radio][name="${g}"]`).first().check();
    await page.getByRole('button', {name: 'Begin Submission'}).click();
    await page.waitForURL(/[?&]id=\d+/, {waitUntil: 'commit', timeout: 45_000});
    await current(page).waitFor({timeout: T});
    await idle(page);
    return {id: Number(new URL(page.url()).searchParams.get('id')), openedOn: (await current(page).innerText()).replace(/\s+/g, ' ').trim()};
}

const current = (page) => page.locator('.pkpSteps__step__label--current');

/** The footer's "Continue" until the current step reads `label`. */
async function continueTo(page, label) {
    const want = new RegExp(`${label}\\s*$`);
    for (let i = 0; i < 4; i++) {
        if (want.test((await current(page).innerText()).trim())) break;
        await page.locator('.submissionWizard__footer').getByRole('button', {name: 'Continue', exact: true}).click();
        await current(page).filter({hasText: want}).waitFor({timeout: 10_000}).catch(() => {});
    }
    await current(page).filter({hasText: want}).waitFor({timeout: T});
    await idle(page);
}

/** Wait until the legacy grid loaded into the wizard section is on screen (it arrives by AJAX). */
async function gridLoaded(page) {
    await page.locator('.pkp_controllers_grid').first().waitFor({timeout: T}).catch(() => {});
    await idle(page);
    await sleep(800);
}

/** Neighbour: the book's "Chapters" in the editor's workflow (main: the side menu's "Chapters"). */
async function openChapters(page, app, subId) {
    const {WorkflowPage} = require(path.join(ROOT, 'shared/playwright/pages/WorkflowPage.js'));
    const frame = new WorkflowPage(page, app.contextPath);
    if (is35(app)) {
        await frame.gotoEditorial(subId, {menuKey: 'publication_chapters'});
    } else {
        await frame.gotoEditorial(subId);
        await frame.selectPage('Chapters');
    }
    await gridLoaded(page);
}

/** Neighbour: Settings › Workflow › Submission › "Components" (the file types grid). */
async function openComponents(page, app) {
    await page.goto(app.url(`/index.php/${app.contextPath}/en/management/settings/workflow`));
    await idle(page);
    await page.getByRole('tab', {name: 'Components', exact: true}).click();
    await page.locator('[id^="genresGridContainer"] .pkp_controllers_grid, .pkp_controllers_grid').first().waitFor({timeout: T});
    await idle(page);
    await sleep(800);
}

module.exports = {T, sleep, is35, axHeadings, domHeadings, skips, startSubmission, continueTo, gridLoaded, openChapters, openComponents};
