// PR review check, rounds 2 and 3 — pkp/pkp-lib#13993 "[Submission wizard] Extensibility improvements":
// every example of jardakotesovec/backendUiExample#6 (44fffdd701, one folder per example), on main
// (pkp-lib#13994 + ui-library#1080 on the apps' pointers) and on stable-3_5_0 (pkp-lib#14000).
//
// The plugin is copied into checkouts/<app>/plugins/generic/backendUiExample before the reset (the
// install registers it), and a throwaway probe plugin, plugins/generic/probeSectionError (kept
// beside this file, never shipped), adds a Submission::validateSubmit error under the key
// "buiCustom" for a submission whose title starts with PROBE: what the wizard shows for an error of a
// plugin's own section, as submissionWizardNewSection's README suggests. Both are enabled here on a
// scratch context (en + fr_CA) through Website › Plugins.
//
//   PROBE_FEATURE=pr13993 PROBE_AGENT=r2 node bin/probe.js all shared/playwright/checks/sync/pkp-lib-13993/examples.js
//   PKP_E2E_LINE=stable-3_5_0 PROBE_FEATURE=pr13993 PROBE_AGENT=r2-35 node bin/probe.js all …
//
// Legs (LEGS=a,b narrows): settings basics workflow author wizard api ithenticate probe section fallthrough
// Facts go to result files under .reports/<feature>/<agent>/; no assertions.
//
// Read 2026-12-08 (round 2): every example works on OJS main and 3.5; the probe's "buiCustom" error is
// shown nowhere (only the review step's top notification, Submit disabled); the example endpoint answers
// a manager for any file id. Before, OJS 3.5 at lib/pkp c9944f479a (without #14000): no Custom
// Statement in the review step. OMP/OPS (outside the scope): componentBasics' /api/v1/issues fetch opens
// an error dialog on Settings › Website; OPS has no Submission stage or Submission Files list. On 3.5
// the submitting author needs the seeder fix of 2026-12-08 (its user group) for the contributor Save.
// Read 2026-12-08 (round 3, backendUiExample#6 f838556a97, #13994 50fd8ae23f, #14000 6ca6f0c4b7):
// "section" — the custom section's error shows in its review block and under its checkbox in Upload
// Files, ticking saves it and the submit completes, on main and 3.5; "fallthrough" — the probe's
// PkpNotification section (no `errors` prop) renders with errors="[object Object]" on its root div.
const {forEachApp, launch, signIn, idle, screen, shot, record, tag, sql, apiAs, serverLog} = require('../../../probe');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ONLY = (process.env.LEGS || '').split(',').map((s) => s.trim()).filter(Boolean);
const want = (leg) => !ONLY.length || ONLY.includes(leg);
const fold = (s) => (s || '').replace(/\s+/g, ' ').trim();

const STEP = {files: 'Upload Files', details: 'Details', contributors: 'Contributors', editors: 'For the Editors', review: 'Review'};
async function openWizardStep(page, app, ctx, id, step) {
    await page.goto(app.url(`/index.php/${ctx}/en/submission?id=${id}`));
    await idle(page);
    await sleep(1000);
    const target = `Make a Submission: ${STEP[step]}`;
    for (let i = 0; i < 7; i++) {
        const h = await page.locator('main h1').first().innerText().catch(() => '');
        if (fold(h).includes(target)) return;
        await page.getByRole('button', {name: 'Continue', exact: true}).click();
        await idle(page);
        await sleep(1000);
    }
    throw new Error(`wizard step ${step} not reached`);
}

// Console errors and uncaught page errors, per leg.
function watchConsole(page) {
    const bag = [];
    page.on('pageerror', (e) => bag.push(`pageerror: ${String(e.message || e).slice(0, 300)}`));
    page.on('console', (m) => {
        if (m.type() === 'error') bag.push(`console: ${m.text().slice(0, 300)}`);
    });
    page.on('response', (r) => {
        if (r.status() >= 400 && /\/api\/v1\//.test(r.url())) bag.push(`api ${r.status()} ${r.request().method()} ${r.url().replace(/^https?:\/\/[^/]+/, '')}`);
    });
    return {take: () => bag.splice(0, bag.length)};
}


// An error dialog the page opens by itself (componentBasics' fetch on OMP/OPS): note it, close it.
async function dismissErrorDialog(page, o) {
    await sleep(2500);
    const d = page.getByRole('dialog').filter({hasText: 'Error'}).last();
    if (await d.count()) {
        o.errorDialogOnLoad = fold(await d.innerText()).slice(0, 200);
        await d.getByRole('button', {name: 'OK', exact: true}).click().catch(() => {});
        await sleep(800);
    } else o.errorDialogOnLoad = null;
}

async function leg(facts, name, fn, con) {
    if (!want(name)) return;
    const out = (facts[name] = {});
    try {
        await fn(out);
    } catch (e) {
        out.error = String(e.message || e).split('\n')[0].slice(0, 400);
        if (leg.page) await shot(leg.page, `error-${name}`).catch(() => {});
    }
    out.console = con.take();
}

const dialogText = (page) =>
    page.evaluate(() => {
        const d = [...document.querySelectorAll('[role=dialog]')].filter((x) => x.getClientRects().length).pop();
        return d ? d.innerText.replace(/\s+/g, ' ').trim().slice(0, 800) : null;
    });
const openDialogs = (page) => page.evaluate(() => [...document.querySelectorAll('[role=dialog]')].filter((x) => x.getClientRects().length).length);

forEachApp(async (app) => {
    const t = tag('x13993');
    const facts = {line: app.line};
    await app.api.createContext({tag: t, context: {supportedSubmissionLocales: ['en', 'fr_CA']},
        users: [{username: `${t}mg`, givenName: 'Mona', familyName: 'Manager', email: `${t}mg@mail.test`, roles: ['manager']},
            {username: `${t}au`, givenName: 'Ada', familyName: 'Author', email: `${t}au@mail.test`, roles: ['author']}]});
    const files = app.name === 'ops' ? [] : [{file: 'article.pdf'}];
    const draft = await app.api.createSubmission({tag: `${t}d`, context: t, submitter: `${t}au`, title: `Wizard ${t}`, abstract: 'An abstract.', submitted: false, ...(files.length ? {files} : {})});
    const probeDraft = await app.api.createSubmission({tag: `${t}p`, context: t, submitter: `${t}au`, title: `PROBE ${t}`, abstract: 'An abstract.', submitted: false, ...(files.length ? {files} : {})});
    const sub = await app.api.createSubmission({tag: `${t}s`, context: t, submitter: `${t}au`, title: `Submitted ${t}`, submitted: true, ...(files.length ? {files} : {})});
    facts.ids = {draft: draft.submissionId, probeDraft: probeDraft.submissionId, submitted: sub.submissionId};
    const log = serverLog(app), from = log.mark();
    const {page, close} = await launch(app);
    const con = watchConsole(page);
    leg.page = page;
    try {
        await signIn(page, `${t}mg`, {contextPath: t});
        await page.goto(app.url(`/index.php/${t}/en/management/settings/website`));
        await idle(page);
        await page.getByRole('tab', {name: 'Plugins', exact: true}).click();
        await idle(page);
        for (const row of ['backenduiexampleplugin', 'probesectionerrorplugin']) {
            await page.locator(`tr[id$="-row-${row}"] input[type=checkbox]`).first().click();
            await sleep(3000);
            await idle(page);
        }
        const ctxId = sql(app, `select ${app.contextTables.id} from ${app.contextTables.table} where path='${t}'`);
        facts.enabled = sql(app, `select plugin_name, setting_value from plugin_settings where setting_name='enabled' and context_id=${ctxId} and plugin_name in ('backenduiexampleplugin','probesectionerrorplugin')`);
        con.take();

        // settingsNewTab: Settings › Website › "Example: New Tab"
        await leg(facts, 'settings', async (o) => {
            await page.goto(app.url(`/index.php/${t}/en/management/settings/website`));
            await idle(page);
            await dismissErrorDialog(page, o);
            await page.getByRole('tab', {name: 'Plugins', exact: true}).waitFor();
            o.tabs = (await page.getByRole('tab').allInnerTexts()).map(fold);
            await page.getByRole('tab', {name: 'Example: New Tab', exact: true}).click();
            await sleep(800);
            const panel = page.locator('#buiSettingsNewTab');
            o.text = fold(await panel.innerText());
            await panel.getByRole('button', {name: /Count is/}).click();
            await panel.getByRole('button', {name: /Count is/}).click();
            o.afterTwoClicks = fold(await panel.getByRole('button', {name: /Count is/}).innerText());
            const ans = page.waitForResponse((r) => /saveSettings/.test(r.url()), {timeout: 8000}).catch(() => null);
            await panel.getByRole('button', {name: 'Save', exact: true}).click();
            await sleep(1500);
            o.saveEmpty = fold(await panel.innerText()).slice(-300);
            await panel.locator('input[name="exampleTitle"]').fill('Hello');
            await panel.getByRole('button', {name: 'Save', exact: true}).click();
            const r = await ans;
            await sleep(1500);
            o.save = r ? `${r.status()} ${fold(await r.text()).slice(0, 200)}` : 'no request';
            o.afterSave = fold(await panel.innerText()).slice(-300);
            await shot(page, 'settings-new-tab');
        }, con);

        // componentBasics: Settings › Website › "Example: Component Basics"
        await leg(facts, 'basics', async (o) => {
            await page.goto(app.url(`/index.php/${t}/en/management/settings/website`));
            await idle(page);
            await dismissErrorDialog(page, o);
            await page.getByRole('tab', {name: 'Plugins', exact: true}).waitFor();
            await page.getByRole('tab', {name: 'Example: Component Basics', exact: true}).click();
            await sleep(2500);
            await shot(page, 'component-basics-top');
            const panel = page.locator('#buiComponentBasics');
            o.text = fold(await panel.innerText());
            o.listItems = await panel.locator('li').count();
            await panel.getByRole('button', {name: 'Open Dialog', exact: true}).click();
            await sleep(800);
            o.dialog = await dialogText(page);
            await page.getByRole('dialog').last().getByRole('button', {name: 'Yes', exact: true}).click();
            await sleep(800);
            o.dialogsAfterYes = await openDialogs(page);
            await panel.getByRole('button', {name: 'Open Side Modal', exact: true}).click();
            await sleep(1000);
            o.sideModal = await dialogText(page);
            await page.getByRole('dialog').last().getByRole('button', {name: 'Submit & Close', exact: true}).click();
            await sleep(1000);
            o.dialogsAfterSubmit = await openDialogs(page);
            o.boxColor = await panel.locator('.box').evaluate((e) => getComputedStyle(e).backgroundColor).catch(() => null);
            await shot(page, 'component-basics');
        }, con);

        // workflowNewMenuItem, workflowNewContent, managerNewColumn, managerNewAction as the manager
        await leg(facts, 'workflow', async (o) => {
            await page.goto(app.url(`/index.php/${t}/en/dashboard/editorial?workflowSubmissionId=${sub.submissionId}`));
            await idle(page);
            await sleep(2500);
            const dlg = page.getByRole('dialog').last();
            o.menu = fold(await dlg.locator('nav').first().innerText().catch(() => ''));
            o.mainAtOpen = fold(await dlg.innerText()).slice(0, 1500);
            o.customContent = /Custom content/.test(o.mainAtOpen) ? o.mainAtOpen.match(/Custom content.{0,120}/)[0] : null;
            o.filesTableHeaders = await dlg.locator('table').first().locator('th').allInnerTexts().then((a) => a.map(fold)).catch(() => []);
            o.filesTableRows = await dlg.locator('table').first().locator('tbody tr').allInnerTexts().then((a) => a.map(fold)).catch(() => []);
            await shot(page, 'workflow-submission-stage');
            // managerNewAction: the row's actions
            const more = dlg.locator('table').first().locator('tbody tr').first().getByRole('button', {name: /More actions|actions/i}).last();
            if (await more.count()) {
                await more.click();
                await sleep(800);
                o.rowActions = (await page.getByRole('menuitem').allInnerTexts()).map(fold);
                const custom = page.getByRole('menuitem', {name: 'Custom action'});
                if (await custom.count()) {
                    await custom.click();
                    await sleep(1000);
                    o.actionDialog = await dialogText(page);
                    await shot(page, 'manager-new-action');
                    await page.getByRole('dialog').last().getByRole('button', {name: 'Yes', exact: true}).click();
                    await sleep(2000);
                    o.afterYes = (await dialogText(page))?.slice(0, 200);
                    await shot(page, 'manager-new-action-yes');
                    await page.keyboard.press('Escape');
                    await sleep(800);
                } else {
                    await page.keyboard.press('Escape');
                }
            } else o.rowActions = 'no row action button';
            // workflowNewMenuItem
            await page.goto(app.url(`/index.php/${t}/en/dashboard/editorial?workflowSubmissionId=${sub.submissionId}`));
            await idle(page);
            await sleep(2000);
            const item = page.getByRole('dialog').last().getByRole('link', {name: 'Custom menu'}).or(page.getByRole('dialog').last().getByRole('button', {name: 'Custom menu'}));
            o.customMenuItem = await item.count();
            if (o.customMenuItem) {
                await item.first().click();
                await sleep(1500);
                o.customMenuContent = fold(await page.getByRole('dialog').last().locator('table').first().innerText().catch(() => '')).slice(0, 400);
                await shot(page, 'workflow-new-menu-item');
            }
        }, con);

        // The same workflow page as the submitting author
        await page.context().clearCookies();
        await signIn(page, `${t}au`, {contextPath: t});
        con.take();
        await leg(facts, 'author', async (o) => {
            await page.goto(app.url(`/index.php/${t}/en/dashboard/mySubmissions?workflowSubmissionId=${sub.submissionId}`));
            await idle(page);
            await sleep(2500);
            const dlg = page.getByRole('dialog').last();
            o.menu = fold(await dlg.locator('nav').first().innerText().catch(() => ''));
            o.text = fold(await dlg.innerText()).slice(0, 1200);
            o.filesTableHeaders = await dlg.locator('table').first().locator('th').allInnerTexts().then((a) => a.map(fold)).catch(() => []);
            await shot(page, 'author-workflow');
        }, con);

        // submissionWizardNewSection, submissionWizardNewField, submissionWizardRequiredField as the author
        await leg(facts, 'wizard', async (o) => {
            await openWizardStep(page, app, t, draft.submissionId, 'files');
            o.filesStep = fold(await page.locator('main').innerText()).match(/Custom section.{0,260}/)?.[0] || 'no Custom section';
            await shot(page, 'wizard-files');
            await openWizardStep(page, app, t, draft.submissionId, 'details');
            o.detailsLabels = (await page.locator('main .pkpFormFieldLabel').allInnerTexts()).map(fold).filter((l) => /Abstract|Custom/.test(l));
            await shot(page, 'wizard-details');
            await openWizardStep(page, app, t, draft.submissionId, 'contributors');
            await page.getByRole('button', {name: 'Edit', exact: true}).first().click();
            await sleep(1500);
            let dlg = page.getByRole('dialog').last();
            o.bioLabel = fold(await dlg.locator('.pkpFormField').filter({has: page.locator('iframe[id*="biography-control"]')}).locator('.pkpFormFieldLabel').first().innerText().catch(() => 'no biography field'));
            await dlg.locator('select[name="country"]').selectOption({label: 'Canada'}).catch(() => {});
            const first = page.waitForResponse((r) => /contributors/.test(r.url()) && ['PUT', 'POST'].includes(r.request().method()), {timeout: 4000}).catch(() => null);
            await dlg.getByRole('button', {name: 'Save', exact: true}).click();
            await sleep(1500);
            o.emptySaveRequest = (await first) ? 'sent' : 'none';
            o.emptySaveErrors = await dlg.locator('.pkpFormField__error, .pkpFormPage__status').allInnerTexts().then((a) => a.map(fold).filter(Boolean));
            await shot(page, 'wizard-contributor-empty-bio');
            await page.keyboard.press('Escape');
            await sleep(800);
            // the review step with the bio and the statement missing
            await openWizardStep(page, app, t, draft.submissionId, 'review');
            const rv = fold((await screen(page)).text.main);
            o.reviewBefore = {
                contributorMsg: rv.match(/[^.]*has no bio statement[^.]*\./g),
                customStatement: rv.match(/Custom Statement.{0,80}/g),
                customBlock: rv.match(/Custom section.{0,200}/)?.[0] || null,
                topWarning: /There are one or more problems/.test(rv),
            };
            o.submitDisabledBefore = await page.getByRole('button', {name: 'Submit', exact: true}).isDisabled().catch(() => 'no Submit button');
            await shot(page, 'wizard-review-before');
            // fill the bio through the form, the statement in both languages
            await openWizardStep(page, app, t, draft.submissionId, 'contributors');
            await page.getByRole('button', {name: 'Edit', exact: true}).first().click();
            await sleep(1500);
            dlg = page.getByRole('dialog').last();
            const bio = page.frameLocator('[role=dialog] iframe[id*="biography-control-en"]').first().locator('body');
            await bio.click({timeout: 5000});
            await bio.fill(`Bio ${t}`);
            await dlg.locator('select[name="country"]').selectOption({label: 'Canada'}).catch(() => {});
            const ans = page.waitForResponse((r) => /contributors/.test(r.url()) && ['PUT', 'POST'].includes(r.request().method()), {timeout: 15000}).catch(() => null);
            await dlg.getByRole('button', {name: 'Save', exact: true}).click();
            const r = await ans;
            o.bioSave = r ? `${r.status()} ${fold(await r.text()).slice(0, 200)}` : 'no request';
            await sleep(1500);
            o.bioStored = sql(app, `select coalesce(locale,''), setting_value from author_settings where setting_name='biography' and author_id in (select author_id from authors where publication_id=${draft.publicationId})`);
            await openWizardStep(page, app, t, draft.submissionId, 'details');
            const fr = page.locator('.pkpFormLocales').getByRole('button', {name: 'French (Canada)'}).first();
            if (await fr.count()) await fr.click().catch(() => {});
            await sleep(800);
            for (const loc of ['en', 'fr_CA']) {
                const body = page.frameLocator(`iframe[id*="customStatement-control-${loc}"]`).first().locator('body');
                await body.click({timeout: 5000}).catch(() => {});
                await body.fill(`Statement ${loc} ${t}`).catch((e) => (o[`type-${loc}`] = String(e).slice(0, 200)));
            }
            await sleep(500);
            await page.getByRole('button', {name: 'Continue', exact: true}).click();
            await idle(page);
            await sleep(1500);
            o.statementStored = sql(app, `select coalesce(locale,''), setting_value from publication_settings where publication_id=${draft.publicationId} and setting_name='customStatement' order by 1`);
            await openWizardStep(page, app, t, draft.submissionId, 'review');
            const rv2 = fold((await screen(page)).text.main);
            o.reviewAfter = {
                contributorMsg: rv2.match(/[^.]*has no bio statement[^.]*\./g),
                customStatement: rv2.match(/Custom Statement.{0,80}/g),
                topWarning: /There are one or more problems/.test(rv2),
            };
            await shot(page, 'wizard-review-after');
            const submit = page.getByRole('button', {name: 'Submit', exact: true});
            o.submitDisabledAfter = await submit.isDisabled().catch(() => 'no Submit button');
            if (o.submitDisabledAfter === false) {
                await submit.click();
                await sleep(1000);
                const confirm = page.getByRole('dialog').last();
                for (const box of await confirm.getByRole('checkbox').all()) await box.check().catch(() => {});
                await confirm.getByRole('button', {name: 'Submit', exact: true}).click().catch(() => {});
                await idle(page);
                await sleep(2500);
                o.submitted = sql(app, `select coalesce(to_char(date_submitted, 'YYYY'), 'not submitted') from submissions where submission_id=${draft.submissionId}`);
                o.afterSubmitHeading = fold(await page.locator('main h1').first().innerText().catch(() => ''));
            }
        }, con);

        // submissionWizardRequiredField through the API
        await leg(facts, 'api', async (o) => {
            await page.goto(app.url(`/index.php/${t}/en/submission?id=${probeDraft.submissionId}`));
            await idle(page);
            const base = `submissions/${probeDraft.submissionId}/publications/${probeDraft.publicationId}/contributors`;
            const call = async (method, url, body) => {
                const r = await apiAs(page, method, url, body);
                const text = await r.text();
                let id = null;
                try {
                    id = JSON.parse(text).id ?? null;
                } catch {}
                return {status: r.status(), id, body: fold(text).slice(0, 300)};
            };
            let extra = {};
            try {
                const rid = sql(app, `select contributor_role_id from contributor_roles where context_id=${ctxId} and contributor_role_identifier='AUTHOR' limit 1`);
                if (rid && /^\d+$/.test(rid.trim())) extra = {contributorType: 'PERSON', contributorRoles: [Number(rid.trim())]};
            } catch {}
            if (!extra.contributorType) extra = {userGroupId: Number(sql(app, `select user_group_id from user_groups where context_id=${ctxId} and role_id=65536 order by user_group_id limit 1`).trim())};
            const common = {givenName: {en: 'Pat'}, familyName: {en: 'Doe'}, country: 'CA', ...extra};
            o.postNoBio = await call('POST', base, {...common, email: `${t}p1@mail.test`});
            o.postBio = await call('POST', base, {...common, email: `${t}p2@mail.test`, biography: {en: 'A bio.'}});
            o.postFrBioOnly = await call('POST', base, {...common, email: `${t}p3@mail.test`, biography: {fr_CA: 'Une bio.'}});
            if (o.postBio.id) {
                o.putPartial = await call('PUT', `${base}/${o.postBio.id}`, {givenName: {en: 'Patty'}});
                o.putEmptyBio = await call('PUT', `${base}/${o.postBio.id}`, {biography: {en: ''}});
            }
            if (extra.contributorType) o.postAnonymous = await call('POST', base, {contributorType: 'ANONYMOUS', contributorRoles: extra.contributorRoles});
        }, con);

        // The probe: an error of the plugin's own section ("buiCustom") at the review step
        await leg(facts, 'probe', async (o) => {
            // Leave "buiCustom" the only error: the statement and every contributor's bio filled in through the API.
            await page.goto(app.url(`/index.php/${t}/en/submission?id=${probeDraft.submissionId}`));
            await idle(page);
            const pp = await apiAs(page, 'PUT', `submissions/${probeDraft.submissionId}/publications/${probeDraft.publicationId}`, {customStatement: {en: 'A statement.'}});
            o.fillStatement = pp.status();
            const aids = sql(app, `select author_id from authors where publication_id=${probeDraft.publicationId}`).split('\n').filter(Boolean);
            o.fillBios = [];
            for (const aid of aids) {
                const r = await apiAs(page, 'PUT', `submissions/${probeDraft.submissionId}/publications/${probeDraft.publicationId}/contributors/${aid}`, {biography: {en: 'A bio.'}});
                o.fillBios.push(r.status());
            }
            await openWizardStep(page, app, t, probeDraft.submissionId, 'review');
            await sleep(1500);
            const rv = fold((await screen(page)).text.main);
            o.topWarning = rv.match(/There are one or more problems[^.]*\./)?.[0] || null;
            o.probeMessageShown = /PROBE: the custom section is incomplete/.test(rv);
            o.customBlock = rv.match(/Custom section.{0,200}/)?.[0] || null;
            o.submitDisabled = await page.getByRole('button', {name: 'Submit', exact: true}).isDisabled().catch(() => 'no Submit button');
            const v = await apiAs(page, 'PUT', `submissions/${probeDraft.submissionId}/submit`, {_validateOnly: true, confirmCopyright: true});
            o.validateOnly = `${v.status()} ${fold(await v.text()).slice(0, 600)}`;
            await openWizardStep(page, app, t, probeDraft.submissionId, 'files');
            const fs = fold(await page.locator('main').innerText());
            o.filesStepShowsProbe = /PROBE: the custom section is incomplete/.test(fs);
            await shot(page, 'probe-files-step');
            await openWizardStep(page, app, t, probeDraft.submissionId, 'review');
            await shot(page, 'probe-review');
        }, con);

        // Round 3: submissionWizardNewSection's own required confirmation, its error through the `errors` prop
        await leg(facts, 'section', async (o) => {
            const secDraft = await app.api.createSubmission({tag: `${t}c`, context: t, submitter: `${t}au`, title: `Section ${t}`, abstract: 'An abstract.', submitted: false, ...(files.length ? {files} : {})});
            o.id = secDraft.submissionId;
            await page.goto(app.url(`/index.php/${t}/en/submission?id=${secDraft.submissionId}`));
            await idle(page);
            // everything else the plugin requires, filled in through the API
            o.fillStatement = (await apiAs(page, 'PUT', `submissions/${secDraft.submissionId}/publications/${secDraft.publicationId}`, {customStatement: {en: 'A statement.'}})).status();
            for (const aid of sql(app, `select author_id from authors where publication_id=${secDraft.publicationId}`).split('\n').filter(Boolean)) {
                o.fillBio = (await apiAs(page, 'PUT', `submissions/${secDraft.submissionId}/publications/${secDraft.publicationId}/contributors/${aid}`, {biography: {en: 'A bio.'}})).status();
            }
            const block = () => page.locator('.review-container').first().innerText().then(fold).catch(() => null);
            await openWizardStep(page, app, t, secDraft.submissionId, 'review');
            await sleep(1500);
            const rv = fold((await screen(page)).text.main);
            o.reviewBefore = {block: await block(), topWarning: /There are one or more problems/.test(rv), submitDisabled: await page.getByRole('button', {name: 'Submit', exact: true}).isDisabled().catch(() => 'none')};
            await shot(page, 'section-review-before');
            // back to Upload Files through the step list, as an author would (the page keeps the errors)
            await page.getByRole('button', {name: /Upload Files/}).first().click();
            await sleep(1500);
            const sec = page.locator('main .container').filter({hasText: 'I confirm what this section asks for.'}).first();
            o.filesStepAfterReview = fold(await sec.innerText().catch(() => 'no section'));
            await shot(page, 'section-files-error');
            const put = page.waitForResponse((r) => new RegExp(`/submissions/${secDraft.submissionId}$`).test(r.url().split('?')[0]) && r.request().method() === 'PUT', {timeout: 10000}).catch(() => null);
            await sec.getByRole('checkbox').check();
            const r = await put;
            o.tickSave = r ? `${r.status()} ${fold(await r.text()).slice(0, 120)}` : 'no request';
            await sleep(800);
            o.filesStepAfterTick = fold(await sec.innerText().catch(() => 'no section'));
            o.stored = sql(app, `select setting_value from submission_settings where submission_id=${secDraft.submissionId} and setting_name='customConfirmation'`);
            // a reload: the box comes back ticked from the stored value
            await openWizardStep(page, app, t, secDraft.submissionId, 'files');
            o.tickedAfterReload = await page.locator('main .container').filter({hasText: 'I confirm what this section asks for.'}).first().getByRole('checkbox').isChecked().catch(() => 'none');
            await openWizardStep(page, app, t, secDraft.submissionId, 'review');
            await sleep(1500);
            const rv2 = fold((await screen(page)).text.main);
            o.reviewAfter = {block: await block(), topWarning: /There are one or more problems/.test(rv2)};
            await shot(page, 'section-review-after');
            const submit = page.getByRole('button', {name: 'Submit', exact: true});
            o.submitDisabledAfter = await submit.isDisabled().catch(() => 'none');
            if (o.submitDisabledAfter === false) {
                await submit.click();
                await sleep(1000);
                const confirm = page.getByRole('dialog').last();
                for (const box of await confirm.getByRole('checkbox').all()) await box.check().catch(() => {});
                await confirm.getByRole('button', {name: 'Submit', exact: true}).click().catch(() => {});
                await idle(page);
                await sleep(2500);
                o.submitted = sql(app, `select coalesce(to_char(date_submitted, 'YYYY'), 'not submitted') from submissions where submission_id=${secDraft.submissionId}`);
            }
            // The editor's workflow after the submit: what the stored prop does there (nothing expected)
        }, con);

        // Round 3: a plugin section whose component does not declare `errors` (PkpNotification, probe plugin)
        await leg(facts, 'fallthrough', async (o) => {
            await openWizardStep(page, app, t, probeDraft.submissionId, 'files');
            await sleep(1000);
            o.attrs = await page.evaluate(() => ({
                withErrorsAttr: [...document.querySelectorAll('[errors]')].map((e) => `${e.tagName.toLowerCase()}.${e.className} errors=${e.getAttribute('errors').slice(0, 40)}`),
            }));
            await shot(page, 'fallthrough-files');
        }, con);

        // managerNewColumn's endpoint: who gets an answer, for which files
        await leg(facts, 'ithenticate', async (o) => {
            const fileId = sql(app, `select submission_file_id from submission_files where submission_id=${sub.submissionId} limit 1`);
            o.fileId = fileId;
            const a = await apiAs(page, 'GET', `submissions/ithenticate?fileIds[]=${fileId}&fileIds[]=999999`);
            o.asAuthor = `${a.status()} ${fold(await a.text()).slice(0, 200)}`;
            await page.context().clearCookies();
            await signIn(page, `${t}mg`, {contextPath: t});
            await page.goto(app.url(`/index.php/${t}/en/dashboard/editorial`));
            await idle(page);
            const m = await apiAs(page, 'GET', `submissions/ithenticate?fileIds[]=${fileId}&fileIds[]=999999`);
            o.asManagerAnyIds = `${m.status()} ${fold(await m.text()).slice(0, 200)}`;
        }, con);
    } finally {
        facts.log = log.since(from, {only: `/${t}/`});
        record('examples', facts);
        await close();
    }
    console.log(JSON.stringify(facts, null, 1));
});
