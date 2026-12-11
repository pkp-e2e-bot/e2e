// Issue report docs/issues/pkp-lib-12537-wizard-forms-site-primary-language.md (pkp/pkp-lib#12537):
// the report's Steps to reproduce, walked through the screens on PKP's default test dataset
// (a dataset fleet, harness.md "Dataset fleets"). The kit builds nothing; the steps change only
// the dataset journal's own language settings (no site-wide setting).
//   (default)  steps 1-4   as `admin`, the journal's Settings › Website › "Languages": French
//                          (Canada) made the journal's "Primary locale"; Settings › Journal's
//                          language bar (control)
//              steps 5-7   Hosted Journals › "Settings wizard": the "Journal" tab's language bar,
//                          then "Save" pressed with nothing changed
//              steps 8-11  English's "Forms" unticked; the wizard's "Journal" and "Search
//                          Indexing" tabs, Hosted Journals' "Edit" window, Settings › Journal again
//   neighbour  (the fix's) French made the journal's primary as in step 3; then the forms that
//              must keep the site's primary language: "Create Journal" and Administration ›
//              "Site Settings"; and the journal's own Settings › Journal, which keeps its own.
//              Walked with the fix in and out. Nothing is saved.
//
// Reset first:  npm run fleet-prep -- --feature issues-lr1211l --dataset 6 --reset
// Run (main):   PROBE_FEATURE=issues-lr1211l PROBE_AGENT=lr1211l node bin/probe.js all shared/playwright/checks/issues/wizard-forms-site-primary-language/walk.js [neighbour]
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 npm run fleet-prep -- --feature issues-lr1211l-3_5 --dataset 6 --reset
//               PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lr1211l-3_5 PROBE_AGENT=lr1211l node bin/probe.js all shared/playwright/checks/issues/wizard-forms-site-primary-language/walk.js
// Facts: .reports/<feature>/lr1211l/walk-facts[-<run>]-<app>.json
const {forEachApp, launch, signIn, screen, shot, record, idle, sql} = require('../../../probe');
const L = require('./lib');

const MODE = process.argv[2] || 'steps';

forEachApp(async (app) => {
    const {HostedJournalsPage, SettingsWizardPage} = require('../../../pages/HostedJournalsPages.js');
    const {JournalLanguagesTab} = require('../../../pages/LanguagesPages.js');
    const W = L.WORDS[app.name];
    const fact = (k, v) => {
        record('walk-facts', {[k]: v}, {merge: true});
        console.log('[walk]', app.name, k, JSON.stringify(v).slice(0, 1500));
    };
    const snap = async (page, name) => {
        record(name, await screen(page).catch((e) => ({error: L.flat(e.message)})));
        await shot(page, name).catch(() => {});
    };
    const attempt = async (key, fn) => {
        try {
            fact(key, await fn());
        } catch (e) {
            fact(key, {error: L.flat(e.message, 400)});
        }
    };
    const t = app.contextTables;
    const localeRow = () => {
        try {
            return sql(app, `select c.primary_locale, s.setting_value from ${t.table} c left join ${t.settings} s on s.${t.id} = c.${t.id} and s.setting_name = 'supportedFormLocales' where c.path = '${app.contextPath}'`);
        } catch (e) {
            return L.flat(e.message, 200);
        }
    };

    const {page} = await launch(app);
    const errors = L.watchErrors(page);
    const api = L.watchContextApi(page);
    const tab = new JournalLanguagesTab(page, app.contextPath, {locale: 'en'});
    const hosted = new HostedJournalsPage(page, W);
    const masthead = async (key) => {
        await page.goto(app.url(`/index.php/${app.contextPath}/en/management/settings/context`));
        await idle(page);
        const form = page.locator('form.pkpForm:visible').first();
        await form.waitFor({state: 'visible', timeout: L.T}).catch(() => {});
        fact(key, {bar: await L.languageBar(form), errors: errors.take()});
        await snap(page, key);
    };

    // Steps 1-3: admin makes French (Canada) the journal's primary language.
    await signIn(page, 'admin');
    await tab.goto();
    fact('step2-db', localeRow());
    await attempt('step3-primary-fr', async () => {
        const r = await tab.pressWebsite('fr_CA', 'contextPrimary');
        await tab.website.waitReady();
        return {status: r.response && r.response.status(), alerts: r.alerts, db: localeRow()};
    });
    await snap(page, 'step3');

    // Step 4 (control): the journal's own Settings › Journal.
    await masthead('step4-masthead');

    if (MODE === 'neighbour') {
        // The forms that must keep the site's primary language, and the journal's own.
        await attempt('nb-create-journal', async () => {
            await hosted.goto();
            await hosted.createLink.click();
            const dialog = page.getByRole('dialog').filter({has: page.locator('[id^="context-name-control"]')}).first();
            await dialog.waitFor({state: 'visible', timeout: L.T});
            await idle(page);
            const out = {bar: await L.languageBar(L.contextForm(dialog)), errors: errors.take()};
            await snap(page, 'nb-create-journal');
            await page.keyboard.press('Escape');
            return out;
        });
        await attempt('nb-site-settings', async () => {
            await page.goto(app.url('/index.php/index/en/admin/settings'));
            await idle(page);
            const form = page.locator('form.pkpForm:visible').first();
            await form.waitFor({state: 'visible', timeout: L.T});
            const out = {bar: await L.languageBar(form), errors: errors.take()};
            await snap(page, 'nb-site-settings');
            return out;
        });
        await masthead('nb-masthead');
        fact('nb-api', api.take());
        return;
    }

    // Steps 5-6: Hosted Journals › "Settings wizard", the "Journal" tab's language bar.
    let wizard = null;
    await attempt('step5-open-wizard', async () => {
        await hosted.goto();
        wizard = await hosted.openWizard(app.contextPath, W);
        await wizard.openSide(W.settings, W.journal);
        await idle(page);
        return {url: page.url().replace(/https?:\/\/[^/]+/, ''), errors: errors.take()};
    });
    await attempt('step6-wizard-bar', async () => ({bar: await L.languageBar(L.contextForm(page)), errors: errors.take()}));
    await snap(page, 'step6');

    // Step 7: "Save" with nothing changed.
    await attempt('step7-save', async () => {
        const form = L.contextForm(page);
        await form.getByRole('button', {name: 'Save', exact: true}).click();
        await page.waitForTimeout(3_000);
        await idle(page);
        return {
            api: api.take(),
            fieldErrors: await L.fieldErrors(form),
            footer: L.flat(await form.locator('.pkpFormPage__footer, .pkpFormPage__status').first().innerText().catch(() => ''), 300),
            bar: await L.languageBar(form),
            errors: errors.take(),
        };
    });
    await snap(page, 'step7');

    // Step 8: English's "Forms" unticked on the journal's own Languages list.
    await attempt('step8-untick-en-forms', async () => {
        await tab.goto();
        const r = await tab.pressWebsite('en', 'formLocale');
        await tab.website.waitReady();
        return {status: r.response && r.response.status(), alerts: r.alerts, db: localeRow()};
    });
    await snap(page, 'step8');

    // Step 9: the wizard again, its "Journal" tab, then "Search Indexing".
    await attempt('step9-wizard-journal', async () => {
        await hosted.goto();
        errors.take();
        const controls = await hosted.rowControls(app.contextPath);
        await controls.getByRole('link', {name: 'Settings wizard', exact: true}).click();
        await page.waitForURL(/\/admin\/wizard\/\d+/, {timeout: L.T, waitUntil: 'commit'});
        await idle(page);
        await page.waitForTimeout(2_000);
        const w = new SettingsWizardPage(page, W);
        const out = {
            heading: L.flat(await w.heading.innerText().catch(() => null)),
            topTabs: (await w.topTabs.allInnerTexts().catch(() => [])).map((s) => L.flat(s)),
            main: L.flat(await page.locator('main').innerText().catch(() => ''), 400),
        };
        if (out.topTabs.length) {
            await w.openSide(W.settings, W.journal).catch((e) => (out.openSide = L.flat(e.message, 200)));
            await idle(page);
            out.journalTab = await L.panelState(w.topPanel(W.settings).getByRole('tabpanel').first());
            out.bar = await L.languageBar(L.contextForm(page));
        }
        out.errors = errors.take();
        return out;
    });
    await snap(page, 'step9-journal');
    await attempt('step9-wizard-indexing', async () => {
        const w = new SettingsWizardPage(page, W);
        await w.openSide(W.settings, 'Search Indexing');
        await idle(page);
        return {
            panel: await L.panelState(w.topPanel(W.settings).getByRole('tabpanel', {name: 'Search Indexing'})),
            bar: await L.languageBar(L.indexingForm(page)),
            errors: errors.take(),
        };
    });
    await snap(page, 'step9-indexing');

    // Step 10: Hosted Journals › arrow › "Edit".
    await attempt('step10-edit-window', async () => {
        await hosted.goto();
        errors.take();
        const controls = await hosted.rowControls(app.contextPath);
        await controls.getByRole('link', {name: 'Edit', exact: true}).click();
        const dialog = page.getByRole('dialog').last();
        await dialog.waitFor({state: 'visible', timeout: L.T});
        await idle(page);
        await page.waitForTimeout(2_000);
        return {
            dialog: L.flat(await dialog.innerText().catch(() => ''), 400),
            bar: await L.languageBar(L.contextForm(dialog)),
            errors: errors.take(),
        };
    });
    await snap(page, 'step10');
    await page.keyboard.press('Escape').catch(() => {});

    // Step 11 (control): the journal's own Settings › Journal.
    await masthead('step11-masthead');
    fact('end-api', api.take());
});
