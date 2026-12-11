// Issue report docs/issues/pkp-lib-12963-primary-language-change-doi-drops-initials.md
// (pkp/pkp-lib#12963): the report's Steps to reproduce, walked through the screens on
// PKP's default test dataset (a dataset fleet, harness.md "Dataset fleets"), as the
// dataset's `dbarnes`, on `publicknowledge`, with the dataset's own submissions.
// The kit builds nothing.
//
//   1. sign in as dbarnes
//   2. Settings › Distribution › "DOIs" › "Setup": "DOI Prefix" 10.1234, "DOI Format"
//      "Custom pattern", "Submissions" %j.%a (OMP %p.%m), "Save"
//   3. control: "DOIs": tick CONTROL, "Assign DOIs", confirm, read the row's DOI
//   4. Settings › Website › "Setup" › "Languages": "Primary locale" on the French row
//   5. Settings › Journal › "Masthead": the title and initials boxes, every language
//   6. "DOIs": tick OBSERVED, "Assign DOIs", confirm, read the row's DOI
//
// WALK=neighbour (the path the fix must leave alone, on a fresh dataset): step 2; on
// "Masthead" press "French", type LR1211B in the French initials, "Save"; step 4;
// "Masthead" read; "DOIs": NEIGHBOUR item, "Assign DOIs": the DOI carries lr1211b.
//
// WALK=api (the contexts API, on a fresh dataset): step 1; step 2; instead of step 4 the request
// `PUT /api/v1/contexts/{id}` with `{"primaryLocale": "fr_CA"}` as dbarnes, from an open back-office
// page; steps 5 and 6; then the way round, before any deposit: 7. "Masthead": press "French", type
// the English initials in the French box, "Save"; 8. "DOIs": expand OBSERVED, "Edit", empty its box,
// "Save"; 9. tick OBSERVED, "Assign DOIs", confirm, read the row's DOI.
//
// Reset first:  npm run fleet-prep -- --feature <feature> --dataset <n> --reset
// Run (main):   PROBE_FEATURE=<feature> PROBE_AGENT=<agent> node bin/probe.js all shared/playwright/checks/issues/primary-language-change-doi-drops-initials/walk.js
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 npm run fleet-prep -- --feature <feature>-3_5 --dataset <n> --reset
//               PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=<feature>-3_5 PROBE_AGENT=<agent> node bin/probe.js all shared/playwright/checks/issues/primary-language-change-doi-drops-initials/walk.js
// Facts: .reports/<feature>/<agent>/facts[-<run>]-<app>.json and the [fact] lines.
const {forEachApp, launch, signIn, screen, shot, record, sql, apiAs, idle} = require('../../../probe');
const {openLanguages, readLanguageRows, pressPrimary, readMasthead, sleep} = require('./lib');

const T = 20_000;
const NEIGHBOUR = process.env.WALK === 'neighbour';
const API = process.env.WALK === 'api';
const PREFIX = '10.1234';
const FR_INITIALS = 'LR1211B';

const ITEMS = {
    ojs: {pattern: '%j.%a', control: 5, observed: 6, neighbour: 9},
    omp: {pattern: '%p.%m', control: 14, observed: 7, neighbour: 13},
    ops: {pattern: '%j.%a', control: 8, observed: 9, neighbour: 11},
};

forEachApp(async (app) => {
    if (!app.dataset) throw new Error('walk.js runs on a dataset fleet');
    const items = ITEMS[app.name];
    const {expect} = require('@playwright/test');
    const {DoiSettings, DoisPage, recordNotices} = require('../../../pages/DoisPages.js');
    const {SettingsPages} = require('../../../pages/ContextIdentityPages.js');
    const ctx = `${app.contextPath}/en`; // keep the interface in English after French becomes primary
    const facts = {app: app.name, line: app.line || 'main', mode: NEIGHBOUR ? 'neighbour' : API ? 'api' : 'walk', run: process.env.PROBE_RUN || null};
    const fact = (k, v) => {
        facts[k] = v;
        console.log(`[fact] ${app.name} ${k}: ${JSON.stringify(v).slice(0, 900)}`);
    };
    const name = (s) => `${NEIGHBOUR ? 'nb-' : API ? 'api-' : ''}${s}`;
    const {table, id, settings: stable} = app.contextTables;
    const storedContext = () =>
        sql(app, `select c.primary_locale, s.setting_name, s.locale, s.setting_value from ${table} c join ${stable} s on s.${id} = c.${id} where c.path = '${app.contextPath}' and s.setting_name in ('name','acronym') order by 2,3`);
    const storedDoi = (sid) =>
        sql(app, `select p.submission_id, d.doi from publications p join submissions s on s.current_publication_id = p.publication_id left join dois d on d.doi_id = p.doi_id where p.submission_id = ${sid}`);

    const {page, close} = await launch(app);
    await recordNotices(page);
    const doiSettings = new DoiSettings(page, ctx);
    const dois = new DoisPage(page, ctx);
    const settingsPages = new SettingsPages(page, app.contextPath, {locale: 'en'});

    const assign = async (label, sid) => {
        await dois.goto();
        const response = await dois.runBulk('Assign DOIs', [sid]);
        let failed = null;
        if (await dois.failedDialog().isVisible().catch(() => false)) {
            failed = (await dois.failedDialog().innerText()).replace(/\s+/g, ' ').trim();
            await dois.closeFailedDialog();
        }
        const row = dois.row(sid);
        await dois.expand(row, sid);
        const types = await dois.doiTypes(row);
        const shown = [];
        for (const type of types) shown.push({type, doi: await dois.doiBox(row, type).inputValue()});
        record(name(`${label}-dois`), await screen(page));
        await shot(page, name(`${label}-dois`)).catch(() => {});
        await dois.collapse(row, sid);
        fact(`${label} assign`, {submission: sid, status: response.status(), failedWindow: failed, shown, stored: storedDoi(sid)});
    };

    const masthead = async (label) => {
        const form = await settingsPages.openJournalTab('Masthead');
        const read = await readMasthead(form);
        record(name(`${label}-masthead`), await screen(page));
        await shot(page, name(`${label}-masthead`)).catch(() => {});
        fact(`${label} masthead`, read);
        return form;
    };

    try {
        // 1
        await signIn(page, 'dbarnes', {contextPath: app.contextPath});

        // 2: DOI setup
        await doiSettings.goto('Setup');
        await doiSettings.prefixBox().fill(PREFIX);
        await doiSettings.formatRadio('Custom pattern').check();
        const box = doiSettings.setup.getByRole('textbox', {name: 'Submissions', exact: true});
        await expect(box).toBeVisible({timeout: T});
        await box.fill(items.pattern);
        const saved = await doiSettings.pressSave(doiSettings.setup);
        await expect(doiSettings.savedStatus(doiSettings.setup)).toBeVisible({timeout: T});
        fact('s2 doi setup', {status: saved.status(), pattern: items.pattern});
        record(name('s2-doi-setup'), await screen(page));

        if (API) {
            // no control: the API walk starts at the change
        } else if (!NEIGHBOUR) {
            // 3: control, English primary
            await assign('s3-control', items.control);
        } else {
            // the journal already has French initials of its own
            const form = await settingsPages.openJournalTab('Masthead');
            const fr = form.form.locator('.pkpFormLocales__locale', {hasText: 'French'}).first();
            if (await fr.isVisible().catch(() => false)) await fr.click();
            const frBox = form.form.locator('[id^="masthead-acronym-control"][id$="fr_CA"]').first();
            await expect(frBox).toBeVisible({timeout: T});
            await frBox.fill(FR_INITIALS);
            const r = await form.pressSave();
            await expect(form.savedStatus).toBeVisible({timeout: T}).catch(() => {});
            fact('nb2 french initials saved', {status: r.status(), saved: await form.savedStatus.isVisible().catch(() => false)});
            record(name('nb2-masthead-saved'), await screen(page));
        }
        fact('before switch stored', storedContext());

        // 4: French made primary
        await openLanguages(page, app.url(`/index.php/${ctx}/management/settings/website`));
        fact('s4 languages before', await readLanguageRows(page));
        if (API) {
            const contextId = sql(app, `select ${id} from ${table} where path = '${app.contextPath}'`).trim();
            const r = await apiAs(page, 'PUT', `/contexts/${contextId}`, {primaryLocale: 'fr_CA'});
            const body = await r.text().catch(() => '');
            fact('s4 api put', {status: r.status(), primaryLocale: (body.match(/"primaryLocale":"([^"]*)"/) || [])[1] || null, body: r.status() === 200 ? null : body.slice(0, 400)});
            await openLanguages(page, app.url(`/index.php/${ctx}/management/settings/website`));
        } else {
            const pressed = await pressPrimary(page, 'fr_CA');
            fact('s4 primary pressed', pressed);
        }
        record(name('s4-languages'), await screen(page));
        await shot(page, name('s4-languages')).catch(() => {});
        await sleep(300);
        fact('s4 languages after', await readLanguageRows(page));
        fact('after switch stored', storedContext());

        // 5: Masthead
        await masthead('s5');

        // 6: the next DOI
        await assign('s6-observed', NEIGHBOUR ? items.neighbour : items.observed);

        if (API) {
            // 7: the way round: the initials typed in French
            const form = await settingsPages.openJournalTab('Masthead');
            const frBox = form.form.locator('[id^="masthead-acronym-control"][id$="fr_CA"]').first();
            if (!(await frBox.isVisible().catch(() => false))) {
                const fr = form.form.locator('.pkpFormLocales__locale', {hasText: 'French'}).first();
                if (await fr.isVisible().catch(() => false)) await fr.click();
            }
            const enValue = await form.form.locator('[id^="masthead-acronym-control"][id$="-en"]').first().inputValue().catch(() => null);
            const before = await frBox.inputValue().catch(() => null);
            if (!before) await frBox.fill(enValue || '');
            const r = await form.pressSave();
            await expect(form.savedStatus).toBeVisible({timeout: T}).catch(() => {});
            fact('s7 french initials', {before, typed: before ? null : enValue, status: r.status(), saved: await form.savedStatus.isVisible().catch(() => false)});
            fact('s7 stored', storedContext());

            // 8: the shortened DOI emptied on the DOIs page
            await dois.goto();
            const row = dois.row(items.observed);
            await dois.expand(row, items.observed);
            const types = await dois.doiTypes(row);
            await dois.startEditing(row);
            await dois.doiBox(row, types[0]).fill('');
            const statuses = await dois.saveEditing(row).catch((e) => [String(e.message).split('\n')[0]]);
            await idle(page).catch(() => {});
            record(name('s8-emptied'), await screen(page));
            await shot(page, name('s8-emptied')).catch(() => {});
            await dois.collapse(row, items.observed).catch(() => {});
            fact('s8 emptied', {statuses, stored: storedDoi(items.observed)});

            // 9: assigned again
            await assign('s9-reassigned', items.observed);
        }
    } catch (e) {
        fact('error', String(e && e.message).split('\n').slice(0, 3).join(' '));
        record(name('error'), await screen(page).catch(() => ({})));
        await shot(page, name('error')).catch(() => {});
    } finally {
        record('facts', facts);
        await close();
    }
});
