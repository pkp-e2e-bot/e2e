// Issue walk for spec U29, register A21: a form saved, copied or its "Active" tick changed on a
// "Review Forms" page opened before another manager created a form breaks the page (every listed
// form's controls gone, the other form unlisted, until a reload or a "Create Review Form").
//
// Takes the report's Steps through the screens on an install freshly loaded from PKP's default test
// dataset (`publicknowledge`): `rvaca` in one browser, `dbarnes` in a second. OJS and OMP have the
// page; on OPS the script only records that Settings › Workflow has no "Review" tab.
//
// Modes (first argument):
//   (none)      the Steps 1-16, then the Control: a "Delete" on an out-of-date page.
//   neighbour   the fix's neighbour check, one manager alone on an up-to-date page: `rvaca` creates
//               two forms, saves the first under a new title, ticks the second's "Active" (a new form
//               starts unticked), copies the second, then "Order" and "Cancel ordering". Each action redraws its row alone (no
//               whole-list request), the arrows show their controls, no script error.
// Every step records the state it finds and goes on, so the same script reads the page with a fix in.
//
// Run (the dataset fleet reset first; PKP_E2E_LINE=stable-3_5_0 in front for 3.5):
//   PROBE_FEATURE=<dataset fleet's feature> PROBE_AGENT=<run folder> node bin/probe.js all \
//     shared/playwright/checks/issues/review-form-save-stale-list-loses-controls/walk.js [neighbour]
// Records: a21-steps-facts-<app>.json / a21-neighbour-facts-<app>.json (record()), screens a21-<mode>-<step>.
const {forEachApp, launch, signIn, screen, shot, record, idle} = require('../../../probe');
const L = require('./lib.js');

const MODE = process.argv[2] || 'steps';
const T = (x) => `Form ${x} u29r1`;
const A2 = 'Form A u29r1 renamed';

function watch(page, o) {
    page.on('pageerror', (e) => o.pageErrors.push({at: o.at || null, text: L.flat(e.message, 300)}));
    page.on('response', (r) => { if (r.status() >= 500) o.pageErrors.push({at: o.at || null, http: r.status(), url: r.url().slice(0, 160)}); });
    page.on('dialog', async (d) => { o.dialogs.push({at: o.at || null, type: d.type(), message: d.message()}); await d.accept().catch(() => {}); });
}

async function steps(app) {
    const label = 'a21-steps';
    const o = {app: app.name, line: app.line, mode: MODE, pageErrors: [], dialogs: [], s: {}};
    const one = await launch(app);
    const two = await launch(app, {record: false});
    const page = one.page, other = two.page;
    watch(page, o);
    const snap = async (p, name) => { record(`${label}-${name}`, await screen(p)); await shot(p, `${label}-${name}`).catch(() => {}); };
    const errorsAt = (at) => o.pageErrors.filter((e) => e.at === at).map((e) => e.text || `${e.http} ${e.url}`);
    const step = async (at, fn) => {
        o.at = at;
        const s = {};
        o.s[at] = s;
        try { await fn(s); } catch (e) { s.threw = L.flat(e.message, 500); await snap(page, `${at}-threw`).catch(() => {}); }
        s.pageErrors = errorsAt(at);
    };
    let A, B;
    try {
        await signIn(page, 'rvaca', {contextPath: app.contextPath});
        await signIn(other, 'dbarnes', {contextPath: app.contextPath});
        let one_;
        // Browser 2 opens "Review Forms" fresh and creates a form there.
        const otherCreates = async (x) => {
            const b = await L.openReviewForms(other, app);
            await L.createForm(other, b.forms, T(x));
            return L.listedTitles(b.forms);
        };
        await step('1', async (s) => {
            one_ = await L.openReviewForms(page, app);
            A = one_.forms;
            s.listed = await L.listedTitles(A);
            s.noItems = await A.noItems.isVisible().catch(() => false);
        });
        await step('2', async (s) => {
            await L.createForm(page, A, T('A'));
            await L.createForm(page, A, T('B'));
            s.listed = await L.listedTitles(A);
            await snap(page, '2');
        });
        await step('3', async (s) => { s.listedInBrowser2 = await otherCreates('C'); });
        // Saving a form.
        await step('4', async (s) => {
            await L.openEdit(page, A, T('A'));
            s.windowTitle = await A.titleInput.inputValue();
            Object.assign(s, await L.saveWindow(page, A, A2));
            await snap(page, '4');
        });
        await step('5', async (s) => { s.arrows = [await L.pressArrow(page, A, A2), await L.pressArrow(page, A, T('B'))]; await snap(page, '5'); });
        await step('6', async (s) => {
            await one_.settings.sideTab('Setup').click(); await L.sleep(1500);
            await one_.settings.sideTab('Review Forms').click(); await L.sleep(1500);
            s.listed = await L.listedTitles(A);
            s.arrows = [await L.pressArrow(page, A, T('B'))];
        });
        await step('7', async (s) => { Object.assign(s, await L.createFormBounded(page, A, T('D'))); await snap(page, '7'); });
        await step('8', async (s) => { s.arrows = [await L.pressArrow(page, A, A2), await L.pressArrow(page, A, T('B'))]; });
        // Unticking and ticking "Active".
        for (const [at, x] of [['9-11', 'E'], ['12', 'F']]) {
            await step(at, async (s) => {
                await L.reloadForms(page, one_.settings);
                s.listedAtOpen = await L.listedTitles(A);
                s.listedInBrowser2 = await otherCreates(x);
                s.tick = await L.toggleActive(page, A, T('B'));
                await snap(page, at);
                s.arrows = [await L.pressArrow(page, A, A2), await L.pressArrow(page, A, T('B'))];
            });
        }
        // Copying.
        await step('13-15', async (s) => {
            await L.reloadForms(page, one_.settings);
            s.listedAtOpen = await L.listedTitles(A);
            s.listedInBrowser2 = await otherCreates('G');
            s.copy = await L.copyForm(page, A, T('B'));
            await snap(page, '14');
            s.arrows = [await L.pressArrow(page, A, A2)];
            if (s.copy.copies > 1) s.arrows.push(await L.pressArrow(page, A, T('B'), 0), await L.pressArrow(page, A, T('B'), 1));
        });
        await step('16', async (s) => {
            await L.reloadForms(page, one_.settings);
            s.listed = await L.listedTitles(A);
            s.arrows = [await L.pressArrow(page, A, A2)];
            await snap(page, '16');
        });
        // Control: "Delete" on an out-of-date page.
        await step('control-delete', async (s) => {
            await L.reloadForms(page, one_.settings);
            s.listedInBrowser2 = await otherCreates('H');
            s.del = await L.deleteForm(page, A, T('D'));
            s.arrows = [await L.pressArrow(page, A, A2), await L.pressArrow(page, A, T('B'))];
            await L.reloadForms(page, one_.settings);
            s.afterReload = await L.listedTitles(A);
        });
    } catch (e) {
        o.threw = L.flat(e.message, 600);
        await snap(page, 'threw').catch(() => {});
    } finally {
        delete o.at;
        record(`${label}-facts`, o);
        console.log(`[${label} ${app.name}]`, JSON.stringify(o).slice(0, 3000));
        await two.close();
        await one.close();
    }
}

async function neighbour(app) {
    const label = 'a21-neighbour';
    const o = {app: app.name, line: app.line, mode: MODE, pageErrors: [], dialogs: [], s: {}};
    const {page, close} = await launch(app);
    watch(page, o);
    const snap = async (name) => { record(`${label}-${name}`, await screen(page)); await shot(page, `${label}-${name}`).catch(() => {}); };
    const step = async (at, fn) => {
        o.at = at;
        const s = {};
        o.s[at] = s;
        try { await fn(s); } catch (e) { s.threw = L.flat(e.message, 500); await snap(`${at}-threw`).catch(() => {}); }
        s.pageErrors = o.pageErrors.filter((e) => e.at === at).map((e) => e.text || `${e.http} ${e.url}`);
    };
    try {
        await signIn(page, 'rvaca', {contextPath: app.contextPath});
        const {forms} = await L.openReviewForms(page, app);
        await step('create', async (s) => {
            await L.createForm(page, forms, T('A'));
            await L.createForm(page, forms, T('B'));
            s.listed = await L.listedTitles(forms);
        });
        await step('save', async (s) => {
            await L.openEdit(page, forms, T('A'));
            Object.assign(s, await L.saveWindow(page, forms, A2));
            s.arrows = [await L.pressArrow(page, forms, A2), await L.pressArrow(page, forms, T('B'))];
            await snap('save');
        });
        await step('tick', async (s) => {
            s.tick = await L.toggleActive(page, forms, T('B'));
            s.arrows = [await L.pressArrow(page, forms, A2), await L.pressArrow(page, forms, T('B'))];
        });
        await step('copy', async (s) => {
            s.copy = await L.copyForm(page, forms, T('B'));
            s.arrows = [await L.pressArrow(page, forms, A2), await L.pressArrow(page, forms, T('B'), 0), await L.pressArrow(page, forms, T('B'), 1)];
            await snap('copy');
        });
        await step('order', async (s) => { Object.assign(s, await L.orderThenCancel(page, forms)); await snap('order'); });
    } catch (e) {
        o.threw = L.flat(e.message, 600);
        await snap('threw').catch(() => {});
    } finally {
        delete o.at;
        record(`${label}-facts`, o);
        console.log(`[${label} ${app.name}]`, JSON.stringify(o).slice(0, 3000));
        await idle(page).catch(() => {});
        await close();
    }
}

forEachApp(async (app) => {
    if (app.name === 'ops') {
        const {page, close} = await launch(app);
        try {
            await signIn(page, 'rvaca', {contextPath: app.contextPath});
            await page.goto(app.url(`/index.php/${app.contextPath}/management/settings/workflow`));
            await idle(page);
            const tabs = await page.locator('main').getByRole('tablist').first().getByRole('tab').allInnerTexts();
            record('a21-ops-facts', {tabs: tabs.map((x) => L.flat(x, 60)), reviewTab: await page.getByRole('tab', {name: 'Review', exact: true}).count()});
        } finally { await close(); }
        return;
    }
    if (MODE === 'neighbour') await neighbour(app);
    else await steps(app);
});
