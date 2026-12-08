// pkp/pkp-lib#12798 (U32 A13; report docs/issues/2026-09-26-pkp-lib-12798.md): the decision
// page "Move to Review" opens on a submission in Copyediting after a review round. On PKP's
// default test dataset, as `dbarnes`, context `publicknowledge`; OJS and OMP (OPS has no
// Copyediting stage).
//
//   MODE=steps (default): the report's Steps. OJS submission 3 / OMP submission 7 (both in
//     Copyediting after review round 1): "Move to Review"; the heading, the breadcrumb's last
//     item, the tab and the email's subject; "Record Decision"; the closing window; the workflow it lands on.
//     Fixed when the heading reads "Move to Review".
//   On stable-3_5_0 the same button reads "Cancel Copyediting" (the key's 3.5 wording), and its
//     page is expected to be headed the same.
//   MODE=neighbour: a never-reviewed submission, OJS 4 / OMP 8 (Submission stage): "Accept and
//     Skip Review", then "Move to Review"; the heading must stay "Move to Submission" like the
//     breadcrumb, with the fix in and out.
//
// Reset first:  npm run fleet-prep -- --feature <feature> --dataset <n> --reset
// Run:          PROBE_FEATURE=<feature> PROBE_AGENT=<id> [MODE=neighbour] [PROBE_RUN=<run>] \
//                 node bin/probe.js all shared/playwright/checks/sync/pkp-lib-12798/walk.js
// Records: decision-<mode>-<app>.json (and -<run>-), screenshots of each page.
const {forEachApp, launch, signIn, screen, shot, record, idle} = require('../../../probe');

const MODE = process.env.MODE || 'steps';
const SUB = {
    steps: {ojs: 3, omp: 7},
    neighbour: {ojs: 4, omp: 8},
};
const T = 30_000;
// The Copyediting stage's back decision: "Move to Review" since pkp/pkp-lib#12798's locale change.
const backLabel = (app) => (app.line === 'stable-3_5_0' ? 'Cancel Copyediting' : 'Move to Review');
const flat = (s) => (s == null ? null : String(s).replace(/\s+/g, ' ').trim());

async function openWorkflow(page, app, id) {
    await page.goto(app.url(`/index.php/${app.contextPath}/en/dashboard/editorial?workflowSubmissionId=${id}`));
    await idle(page);
    await page.locator('[role="dialog"]').first().waitFor({timeout: T}).catch(() => {});
    await idle(page);
}

// The decision page as the user reads it.
async function readDecisionPage(page) {
    await page.waitForURL(/\/decision\//, {timeout: T});
    await idle(page);
    await page.locator('.composer__loadingTemplateMask').waitFor({state: 'hidden', timeout: T}).catch(() => {});
    await idle(page);
    return page.evaluate(() => {
        const t = (e) => (e ? e.innerText.replace(/\s+/g, ' ').trim() : null);
        const crumbs = [...document.querySelectorAll('.app__breadcrumbs li')].map((li) => t(li)).filter(Boolean);
        return {
            url: location.pathname + location.search,
            heading: t(document.querySelector('h1.app__pageHeading')),
            description: t(document.querySelector('.app__pageDescription')),
            breadcrumbs: crumbs,
            breadcrumbLast: crumbs[crumbs.length - 1] || null,
            tab: document.title,
            steps: [...document.querySelectorAll('.pkpSteps__step__label')].map((e) => t(e)),
            // The email the editor confirms on the page: its subject and the start of its text.
            emailSubject: (document.querySelector('.pkpStep:not([hidden]) input[id*="subject"], .pkpStep:not([hidden]) input[name="subject"]') || {}).value || null,
            emailBody: window.tinymce && window.tinymce.get().length
                ? window.tinymce.get().map((e) => e.getContent({format: 'text'})).pop().replace(/\s+/g, ' ').trim().slice(0, 300)
                : null,
        };
    });
}

// "Continue" until "Record Decision" shows, then press it and read the closing window.
async function recordDecision(page) {
    const rec = page.getByRole('button', {name: 'Record Decision', exact: true});
    const cont = page.getByRole('button', {name: 'Continue', exact: true});
    for (let i = 0; i < 6 && !(await rec.isVisible().catch(() => false)); i++) {
        await cont.first().click();
        await idle(page);
        await page.locator('.composer__loadingTemplateMask').waitFor({state: 'hidden', timeout: T}).catch(() => {});
    }
    const posted = page.waitForResponse((r) => /\/decisions(\?|$)/.test(r.url()) && r.request().method() === 'POST', {timeout: 60_000});
    await rec.click();
    const resp = await posted;
    const dialog = page.locator('[role="dialog"]:visible').last();
    await dialog.waitFor({timeout: T}).catch(() => {});
    await idle(page);
    return {status: resp.status(), window: flat(await dialog.innerText().catch(() => null))};
}

async function pressInWorkflow(page, name) {
    const btn = page.getByRole('button', {name, exact: true}).first();
    await btn.waitFor({timeout: T});
    const offered = (await page.getByRole('button', {name: /^(Move to Review|Move to Submission|Cancel Copyediting|Send To Production|Accept and Skip Review)$/}).allInnerTexts()).map(flat);
    await btn.click();
    return offered;
}

forEachApp(async (app) => {
    if (app.name === 'ops') {
        record(`decision-${MODE}`, {skipped: 'OPS has no Copyediting stage'});
        return;
    }
    const id = SUB[MODE][app.name];
    const out = {mode: MODE, submissionId: id};
    const {page, close} = await launch(app);
    try {
        await signIn(page, 'dbarnes', {contextPath: app.contextPath});
        await openWorkflow(page, app, id);
        out.workflowBefore = flat((await screen(page)).text.dialog).slice(0, 600);
        await shot(page, `${MODE}-workflow-before`);

        if (MODE === 'neighbour') {
            // Steps 1-2: "Accept and Skip Review" from the Submission stage.
            out.offeredAtSubmission = await pressInWorkflow(page, 'Accept and Skip Review');
            out.skipPage = await readDecisionPage(page);
            out.skipRecorded = await recordDecision(page);
            await openWorkflow(page, app, id);
        }

        // Step 3: "Move to Review" in Copyediting.
        out.pressed = backLabel(app);
        out.offered = await pressInWorkflow(page, out.pressed);
        // Step 4: the decision page.
        out.page = await readDecisionPage(page);
        await shot(page, `${MODE}-decision-page`);
        out.fixed = out.page.heading === out.page.breadcrumbLast && out.page.heading === (app.line === 'stable-3_5_0' ? 'Cancel Copyediting' : MODE === 'steps' ? 'Move to Review' : 'Move to Submission');

        if (MODE === 'steps') {
            // Steps 5-6: record it and see where the submission lands.
            out.recorded = await recordDecision(page);
            await shot(page, `${MODE}-recorded`);
            await openWorkflow(page, app, id);
            out.workflowAfter = flat((await screen(page)).text.dialog).slice(0, 600);
            await shot(page, `${MODE}-workflow-after`);
        }
    } catch (e) {
        out.error = String(e.message || e).split('\n')[0];
        await shot(page, `${MODE}-error`).catch(() => {});
    } finally {
        record(`decision-${MODE}`, out);
        console.log(JSON.stringify(out, null, 1));
        await close();
    }
});
