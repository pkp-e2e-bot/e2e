// PR review check — pkp/pkp-lib#13993 "[Submission wizard] Extensibility improvements":
// pkp-lib#13994 (the locale passed to the review step's Details/Editors hooks), ui-library#1080
// (isRequired and field errors on FieldAffiliations / FieldCreditRoles), driven with the two new
// examples of jardakotesovec/backendUiExample#6 (submissionWizardNewField, submissionWizardRequiredField).
//
// The plugin is copied into checkouts/<app>/plugins/generic/backendUiExample (the PR head, removed
// after the review), its version row installed with lib/pkp/tools/installPluginVersion.php, and
// enabled here on a scratch context (en + fr_CA submission languages) through Website › Plugins.
//
//   PROBE_FEATURE=pr13993 PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/sync/pkp-lib-13993/walk.js
//
// Legs (LEGS=a,b narrows):
//   form      the submitting author's Edit form: required marks, Save empty (errors, Save state), a CRediT
//             role added (its error cleared?), an affiliation added (cleared?), Save (answer, stored rows)
//   types     Add Contributor as an Organization without affiliation/role, then as Anonymous
//   review    the review step: the Contributors panel's errors, the Details panel per language with the
//             Custom Statement, before and after it is typed (en + fr_CA)
//   api       PUT/POST contributors through the API without the fields
//   workflow  an editor's Title & Abstract after the submit
//   switch    a person saved empty, then switched to Anonymous / Organization (the stale error)
//   switchcore the control: core's email and country left empty, then Anonymous
// Facts go to result files under .reports/<feature>/<agent>/; no assertions.
//
// Read at the heads (2026-12-07, all three apps): the marks on Person and Organization, none on
// Anonymous; "This field is required." under each field after Save, cleared by adding a role / an
// affiliation, Save 200; API 400 with the plugin's messages, 200 for Anonymous and a partial PUT; the
// review step's Details panel per language with the statement; the workflow's Title & Abstract.
// Before (OJS, lib/pkp 0b62383932, ui-library e5c1010d): no marks, no error under the fields, and Save
// stays disabled after a role and an affiliation are added. switch/switchcore: an error left by a
// requirement the type switch lifts stays and keeps Save disabled, for core's email and country too
// (the Form's own behavior, not the PRs'; incidentals row U41).
const {forEachApp, launch, signIn, idle, screen, shot, record, tag, sql, apiAs, serverLog} = require('../../../probe');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ONLY = (process.env.LEGS || '').split(',').map((s) => s.trim()).filter(Boolean);
const want = (leg) => !ONLY.length || ONLY.includes(leg);
const fold = (s) => (s || '').replace(/\s+/g, ' ').trim();

// The two fields of the open contributor dialog as the user meets them.
const fieldState = (page) =>
    page.evaluate(() => {
        const dlg = [...document.querySelectorAll('[role=dialog]')].filter((d) => d.getClientRects().length).pop();
        const out = {};
        for (const [key, cls] of [['affiliations', '.pkpFormField--affiliations'], ['creditRoles', '.pkpFormField--creditRoles']]) {
            const f = dlg && dlg.querySelector(cls);
            if (!f) {
                out[key] = null;
                continue;
            }
            const table = f.querySelector('table');
            const described = (table && table.getAttribute('aria-describedby')) || '';
            out[key] = {
                label: f.querySelector('.pkpFormFieldLabel')?.innerText.replace(/\s+/g, ' ').trim(),
                fieldError: [...f.querySelectorAll(':scope > .pkpFormField__control > .pkpFormField__error, :scope .pkpFormField__control > [id] .pkpFormField__error')].map((e) => e.innerText.trim()),
                errorsText: [...f.querySelectorAll('.pkpFormField__error')].map((e) => e.innerText.replace(/\s+/g, ' ').trim()),
                describedBy: described,
                describedByTexts: described.split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.innerText.replace(/\s+/g, ' ').trim() ?? `#${id} missing`),
                rows: f.querySelectorAll('tbody tr').length,
            };
        }
        const save = dlg && [...dlg.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Save');
        out.save = save ? {disabled: save.disabled || save.getAttribute('aria-disabled') === 'true'} : null;
        out.footerErrors = dlg ? [...dlg.querySelectorAll('.pkpFormPage__status, .pkpFormPage__footer [role=alert], .pkpFormPage__footer')].map((e) => e.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean) : [];
        return out;
    });

const STEP = {files: 'Upload Files', details: 'Details', contributors: 'Contributors', editors: 'For the Editors', review: 'Review'};
async function openWizardStep(page, app, ctx, id, step) {
    await page.goto(app.url(`/index.php/${ctx}/en/submission?id=${id}`));
    await idle(page);
    await sleep(1000);
    const want = `Make a Submission: ${STEP[step]}`;
    for (let i = 0; i < 6; i++) {
        const h = await page.locator('main h1').first().innerText().catch(() => '');
        if (fold(h).includes(want)) return;
        await page.getByRole('button', {name: 'Continue', exact: true}).click();
        await idle(page);
        await sleep(1000);
    }
    throw new Error(`wizard step ${step} not reached`);
}

async function addCreditRole(dlg) {
    await dlg.locator('.pkpFormField--creditRoles').getByRole('button', {name: /Add/}).first().click();
    await sleep(500);
}

async function addAffiliation(page, dlg, name) {
    const field = dlg.locator('.pkpFormField--affiliations');
    const input = field.locator('input[type=text], input:not([type])').first();
    await input.click();
    await input.fill(name);
    await sleep(1500);
    const opt = page.getByRole('option').filter({hasText: name}).first();
    if (await opt.count()) await opt.click();
    else await input.press('Enter');
    await sleep(800);
    const add = field.getByRole('button', {name: 'Add', exact: true});
    if (await add.count()) await add.first().click();
    await sleep(800);
}

forEachApp(async (app) => {
    const t = tag('w13993');
    const facts = {line: app.line};
    await app.api.createContext({tag: t, context: {supportedSubmissionLocales: ['en', 'fr_CA']},
        users: [{username: `${t}mg`, givenName: 'Mona', familyName: 'Manager', email: `${t}mg@mail.test`, roles: ['manager']},
            {username: `${t}au`, givenName: 'Ada', familyName: 'Author', email: `${t}au@mail.test`, roles: ['author']}]});
    const S = await app.api.createSubmission({tag: `${t}s`, context: t, submitter: `${t}au`, title: `Wizard ${t}`, abstract: 'An abstract.', submitted: false});
    facts.submission = {id: S.submissionId, publicationId: S.publicationId};
    const log = serverLog(app), from = log.mark();
    const {page, close} = await launch(app);
    try {
        // Enable the plugin on the scratch context, as its manager.
        await signIn(page, `${t}mg`, {contextPath: t});
        await page.goto(app.url(`/index.php/${t}/en/management/settings/website`));
        await idle(page);
        await page.getByRole('tab', {name: 'Plugins', exact: true}).click();
        await idle(page);
        await page.locator('tr[id$="-row-backenduiexampleplugin"] input[type=checkbox]').first().click();
        await sleep(3000);
        await idle(page);
        const ctxId = sql(app, `select ${app.contextTables.id} from ${app.contextTables.table} where path='${t}'`);
        facts.enabled = sql(app, `select setting_value from plugin_settings where plugin_name='backenduiexampleplugin' and setting_name='enabled' and context_id=${ctxId}`);
        await page.context().clearCookies();

        await signIn(page, `${t}au`, {contextPath: t});

        if (want('form')) {
            const f = (facts.form = {});
            await openWizardStep(page, app, t, S.submissionId, 'contributors');
            await page.getByRole('button', {name: 'Edit', exact: true}).first().click();
            const dlg = page.getByRole('dialog').last();
            await sleep(1500);
            f.opened = await fieldState(page);
            await dlg.getByLabel('Country').selectOption({label: 'Canada'}).catch(() => {});
            const firstSave = page.waitForResponse((r) => /contributors/.test(r.url()) && ['PUT', 'POST'].includes(r.request().method()), {timeout: 4000}).catch(() => null);
            await dlg.getByRole('button', {name: 'Save', exact: true}).click();
            await sleep(1200);
            f.afterEmptySave = await fieldState(page);
            f.emptySaveRequest = (await firstSave) ? 'sent' : 'none';
            await shot(page, 'form-empty-save');
            await addCreditRole(dlg);
            f.afterRoleAdded = await fieldState(page);
            await shot(page, 'form-role-added');
            await addAffiliation(page, dlg, 'University of Testing');
            f.afterAffiliationAdded = await fieldState(page);
            await shot(page, 'form-affiliation-added');
            const answer = page.waitForResponse((r) => /contributors/.test(r.url()) && ['PUT', 'POST'].includes(r.request().method()), {timeout: 15000}).catch(() => null);
            await dlg.getByRole('button', {name: 'Save', exact: true}).click();
            const r = await answer;
            f.save = r ? {status: r.status(), body: fold(await r.text()).slice(0, 600)} : 'no request';
            await sleep(1500);
            f.afterSave = await fieldState(page);
            const authorId = sql(app, `select author_id from authors where publication_id=${S.publicationId} order by seq limit 1`);
            f.stored = {
                affiliations: sql(app, `select count(*) from author_affiliations where author_id=${authorId}`),
                creditRoles: sql(app, `select cr.credit_role_identifier, coalesce(ccr.credit_degree, '') from credit_contributor_roles ccr join credit_roles cr using (credit_role_id) where contributor_id=${authorId}`),
            };
            await shot(page, 'form-saved');

            // Remove the role again in a fresh form: is the error back on Save, and does removal emit?
            await openWizardStep(page, app, t, S.submissionId, 'contributors');
            await page.getByRole('button', {name: 'Edit', exact: true}).first().click();
            await sleep(1500);
            const dlg2 = page.getByRole('dialog').last();
            await dlg2.locator('.pkpFormField--creditRoles').getByRole('button', {name: /Remove/}).first().click();
            await sleep(500);
            await dlg2.getByRole('button', {name: 'Save', exact: true}).click();
            await sleep(1200);
            f.afterRoleRemovedSave = await fieldState(page);
            await shot(page, 'form-role-removed-save');
            // Change the role's degree in place: still saved?
            await addCreditRole(dlg2);
            const sel = dlg2.locator('.pkpFormField--creditRoles select').nth(1);
            const opts = await sel.locator('option').allInnerTexts();
            if (opts.length > 1) await sel.selectOption({index: opts.length - 1});
            const ans2 = page.waitForResponse((r) => /contributors/.test(r.url()) && ['PUT', 'POST'].includes(r.request().method()), {timeout: 15000}).catch(() => null);
            await dlg2.getByRole('button', {name: 'Save', exact: true}).click();
            const r2 = await ans2;
            f.save2 = r2 ? {status: r2.status(), body: fold(await r2.text()).slice(0, 300)} : 'no request';
            await sleep(1200);
            f.stored2 = sql(app, `select cr.credit_role_identifier, coalesce(ccr.credit_degree, '') from credit_contributor_roles ccr join credit_roles cr using (credit_role_id) where contributor_id=${authorId}`);
        }

        if (want('switch')) {
            // Person saved empty (both errors), then the type switched: is a stale error left blocking Save?
            const sw = (facts.switch = {});
            for (const type of ['Anonymous', 'Organization or group']) {
                await openWizardStep(page, app, t, S.submissionId, 'contributors');
                await page.getByRole('button', {name: 'Add Contributor', exact: true}).first().click();
                await sleep(1200);
                const dlg = page.getByRole('dialog').last();
                await dlg.getByRole('radio', {name: 'Person', exact: true}).check();
                await sleep(400);
                await dlg.locator('input[name="givenName-en"]').fill('Sam');
                await dlg.locator('input[name="email"]').fill(`${t}sam${type.length}@mail.test`);
                await dlg.locator('select[name="country"]').selectOption({label: 'Canada'}).catch(() => {});
                const role = dlg.getByRole('checkbox', {name: 'Author', exact: true});
                if ((await role.count()) && !(await role.isChecked())) await role.check();
                await dlg.getByRole('button', {name: 'Save', exact: true}).click();
                await sleep(1000);
                const st = {person: await fieldState(page)};
                await dlg.getByRole('radio', {name: type, exact: true}).check();
                await sleep(800);
                st.switched = await fieldState(page);
                await shot(page, `switch-${type.split(' ')[0].toLowerCase()}`);
                if (type === 'Organization or group') {
                    await dlg.locator('input[name="organizationName-en"]').fill(`Org2 ${t}`).catch(() => {});
                    await sleep(300);
                    st.afterName = await fieldState(page);
                }
                sw[type] = st;
                await page.goto('about:blank');
            }
        }

        if (want('switchcore')) {
            // Control with core's own conditional fields: email (Person) and country (Person, Organization) left empty.
            await openWizardStep(page, app, t, S.submissionId, 'contributors');
            await page.getByRole('button', {name: 'Add Contributor', exact: true}).first().click();
            await sleep(1200);
            const dlg = page.getByRole('dialog').last();
            await dlg.getByRole('radio', {name: 'Person', exact: true}).check();
            await sleep(400);
            await dlg.locator('input[name="givenName-en"]').fill('Sam');
            await dlg.locator('.pkpFormField--creditRoles').getByRole('button', {name: /Add/}).first().click();
            await sleep(300);
            await dlg.getByRole('button', {name: 'Save', exact: true}).click();
            await sleep(1000);
            const footer = () => dlg.locator('.pkpFormPage__footer').innerText().then(fold).catch(() => null);
            const c = (facts.switchcore = {person: await footer()});
            await dlg.getByRole('radio', {name: 'Anonymous', exact: true}).check();
            await sleep(800);
            c.anonymous = await footer();
            c.emailField = await dlg.locator('input[name="email"]').count();
            await shot(page, 'switchcore-anonymous');
        }

        if (want('types')) {
            const ty = (facts.types = {});
            for (const type of ['Organization or group', 'Anonymous']) {
                await openWizardStep(page, app, t, S.submissionId, 'contributors');
                await page.getByRole('button', {name: 'Add Contributor', exact: true}).first().click();
                await sleep(1200);
                const dlg = page.getByRole('dialog').last();
                await dlg.getByRole('radio', {name: type, exact: true}).check();
                await sleep(500);
                const st = {fields: await fieldState(page)};
                if (type === 'Organization or group') {
                    await dlg.locator('input[name="organizationName-en"]').fill(`Org ${t}`);
                    await dlg.locator('input[name="email"]').fill(`${t}org@mail.test`);
                    await dlg.locator('select[name="country"]').selectOption({label: 'Canada'}).catch(() => {});
                }
                const role = dlg.getByRole('checkbox', {name: 'Author', exact: true});
                if ((await role.count()) && !(await role.isChecked())) await role.check();
                const ans = page.waitForResponse((r) => /contributors/.test(r.url()) && r.request().method() === 'POST', {timeout: 5000}).catch(() => null);
                await dlg.getByRole('button', {name: 'Save', exact: true}).click();
                const r = await ans;
                await sleep(1200);
                st.save = r ? {status: r.status(), body: fold(await r.text()).slice(0, 400)} : 'no request';
                st.after = await fieldState(page);
                await shot(page, `types-${type.split(' ')[0].toLowerCase()}`);
                ty[type] = st;
            }
        }

        if (want('review')) {
            const rv = (facts.review = {});
            await openWizardStep(page, app, t, S.submissionId, 'review');
            const s1 = await screen(page);
            rv.before = s1.text.main;
            await shot(page, 'review-before');
            // The Details step after the review step: is the error on the field?
            await page.locator('.pkpSteps button, [role=tab]').filter({hasText: 'Details'}).first().click().catch(() => {});
            await idle(page);
            await sleep(1200);
            rv.detailsHeading = fold(await page.locator('main h1').first().innerText().catch(() => ''));
            rv.detailsFieldErrors = await page.evaluate(() => [...document.querySelectorAll('.pkpFormField')].filter((f) => /This field is required/.test(f.innerText)).map((f) => (f.querySelector('.pkpFormFieldLabel')?.innerText || '?').replace(/\s+/g, ' ').trim()));
            rv.iframes = await page.evaluate(() => [...document.querySelectorAll('iframe')].map((f) => f.id));
            await shot(page, 'details-after-review');
            // Type the Custom Statement in both languages on the Details step.
            await openWizardStep(page, app, t, S.submissionId, 'details');
            const fr = page.locator('.pkpFormLocales').getByRole('button', {name: 'French (Canada)'}).first();
            if (await fr.count()) await fr.click().catch(() => {});
            await sleep(800);
            for (const loc of ['en', 'fr_CA']) {
                const frame = page.frameLocator(`iframe[id*="customStatement-control-${loc}"]`).first();
                const body = frame.locator('body');
                await body.click({timeout: 5000}).catch(() => {});
                await body.fill(`Statement ${loc} ${t}`).catch((e) => (rv[`type-${loc}`] = String(e).slice(0, 200)));
            }
            await sleep(500);
            await page.getByRole('button', {name: 'Continue', exact: true}).click();
            await idle(page);
            await sleep(1500);
            rv.stored = sql(app, `select coalesce(locale,''), setting_value from publication_settings where publication_id=${S.publicationId} and setting_name='customStatement' order by 1`);
            await openWizardStep(page, app, t, S.submissionId, 'review');
            rv.after = (await screen(page)).text.main;
            await shot(page, 'review-after');
        }

        if (want('api')) {
            const a = (facts.api = {});
            await page.goto(app.url(`/index.php/${t}/en/submission?id=${S.submissionId}`));
            await idle(page);
            const base = `submissions/${S.submissionId}/publications/${S.publicationId}/contributors`;
            const post = async (body) => {
                const r = await apiAs(page, 'POST', base, body);
                const text = await r.text();
                let id = null;
                try {
                    id = JSON.parse(text).id ?? null;
                } catch {}
                return {status: r.status(), id, body: fold(text).slice(0, 400)};
            };
            const ctxId2 = sql(app, `select ${app.contextTables.id} from ${app.contextTables.table} where path='${t}'`);
            const roleId = Number(sql(app, `select contributor_role_id from contributor_roles where context_id=${ctxId2} and contributor_role_identifier='AUTHOR' limit 1`).split('\n')[0]);
            const common = {givenName: {en: 'Pat'}, email: `${t}pat@mail.test`, country: 'CA', contributorRoles: [roleId]};
            a.personBare = await post({...common, contributorType: 'PERSON'});
            a.personFull = await post({...common, email: `${t}pat2@mail.test`, contributorType: 'PERSON', affiliations: [{name: {en: 'Uni'}}], creditRoles: [{role: 'https://credit.niso.org/contributor-roles/conceptualization/', degree: 'LEAD'}]});
            a.anonymous = await post({contributorType: 'ANONYMOUS', contributorRoles: [roleId]});
            a.organizationBare = await post({contributorType: 'ORGANIZATION', contributorRoles: [roleId], organizationName: {en: 'Org'}, email: `${t}o@mail.test`, country: 'CA'});
            // Edit an existing complete contributor sending only an unrelated prop.
            a.roles = sql(app, `select contributor_role_id, contributor_role_identifier from contributor_roles where context_id=${ctxId2}`);
            const fullId = a.personFull.id;
            if (fullId) {
                const r = await apiAs(page, 'PUT', `${base}/${fullId}`, {givenName: {en: 'Patty'}});
                a.editPartial = {status: r.status(), body: fold(await r.text()).slice(0, 300)};
                const r2 = await apiAs(page, 'PUT', `${base}/${fullId}`, {affiliations: []});
                a.editEmptyAff = {status: r2.status(), body: fold(await r2.text()).slice(0, 300)};
            }
        }
        if (want('workflow')) {
            const w = (facts.workflow = {});
            const S2 = await app.api.createSubmission({tag: `${t}w`, context: t, submitter: `${t}au`, title: `Submitted ${t}`, submitted: true});
            await page.context().clearCookies();
            await signIn(page, `${t}mg`, {contextPath: t});
            await page.goto(app.url(`/index.php/${t}/en/dashboard/editorial?workflowSubmissionId=${S2.submissionId}`));
            await idle(page);
            await page.getByRole('link', {name: /Title & Abstract|Title and Abstract/}).first().click();
            await idle(page);
            await sleep(2000);
            w.labels = await page.locator('[role=dialog] .pkpFormFieldLabel').allInnerTexts();
            await shot(page, 'workflow-title-abstract');
            const frame = page.frameLocator('[role=dialog] iframe[id*="customStatement-control-en"]').first();
            await frame.locator('body').click({timeout: 5000}).catch((e) => (w.typeErr = String(e).slice(0, 200)));
            await frame.locator('body').fill(`Editor statement ${t}`).catch(() => {});
            const ans = page.waitForResponse((r) => /publications\/\d+/.test(r.url()) && ['PUT', 'POST'].includes(r.request().method()), {timeout: 15000}).catch(() => null);
            await page.locator('[role=dialog] form').filter({has: page.locator('iframe[id*="customStatement"]')}).getByRole('button', {name: 'Save', exact: true}).click();
            const r = await ans;
            w.save = r ? r.status() : 'no request';
            await sleep(1000);
            w.stored = sql(app, `select coalesce(locale,''), setting_value from publication_settings where publication_id=${S2.publicationId} and setting_name='customStatement' order by 1`);
        }
    } finally {
        facts.log = log.since(from, {only: `/${t}/`});
        record('walk', facts);
        await close();
    }
    console.log(JSON.stringify(facts, null, 1));
});
