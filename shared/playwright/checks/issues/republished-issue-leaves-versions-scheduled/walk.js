// Issue report docs/issues/pkp-lib-13093-republished-issue-leaves-versions-scheduled.md (pkp/pkp-lib#13093):
// the report's Steps to reproduce, walked on PKP's default test dataset (a dataset fleet,
// harness.md "Dataset fleets"). The kit builds nothing: every change goes through the screens.
// OJS only (issues are a journal's alone).
//
// Default mode, the Steps:
//   1. `dbarnes` › Issues › "Back Issues": "Vol. 1 No. 2 (2014)" "Items".
//   2. The row's "Unpublish Issue" › OK.
//   3. "Future Issues": the row's "Items".
//   4. The row's "Publish Issue", the email box unticked, OK.
//   5. Signed out: the issue's page (/issue/view/1), the article's page (/article/view/1), the
//      OAI-PMH header of article 1; then submission 1's workflow: "Version of Record 1.0" and "1.1" status.
//   Control: submission 17 ("Antimicrobial, ...") in the same issue, one version.
// `wayround` as the argument (main): the Steps, then the way round in submission 1's workflow:
//   "Version of Record 1.0" › "Unschedule", then publish it again from the workflow; the issue's
//   page, the article's page and OAI-PMH header signed out, "Items", and both versions' status.
// `neighbour` as the argument (the fix in and out; walked alone): a first publication of an issue,
//   the path the fix must leave working: submission 6 (Production) "Assign To Future Issue and
//   Schedule Only" into "Vol. 2 No. 1 (2015)", then that issue's "Items" and "Publish Issue";
//   submission 6's article page and status, and that submission 1's draft 1.1 stays unpublished.
// Each step records the state it finds rather than throwing, so the same script reads the fix.
//
// Reset first:  npm run fleet-prep -- --feature issues-lr16 --dataset 8 --reset
// Run (main):   PROBE_FEATURE=issues-lr16 PROBE_AGENT=lr16 node bin/probe.js ojs shared/playwright/checks/issues/republished-issue-leaves-versions-scheduled/walk.js [neighbour]
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 npm run fleet-prep -- --feature issues-lr16-3_5 --dataset 8 --reset
//               PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lr16-3_5 PROBE_AGENT=lr16 node bin/probe.js ojs shared/playwright/checks/issues/republished-issue-leaves-versions-scheduled/walk.js
// Facts: .reports/<feature>/lr16/facts[-neighbour][-<run>]-ojs.json
const path = require('path');
const {forEachApp, launch, signIn, screen, shot, record, idle, sql, serverLog} = require('../../../probe');

const MODE = process.argv.includes('neighbour') ? 'neighbour' : process.argv.includes('wayround') ? 'wayround' : 'steps';
const ISSUE = 'Vol. 1 No. 2 (2014)';
const FUTURE = 'Vol. 2 No. 1 (2015)';
const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const err = (e) => ({error: flat(e && e.message, 300)});
const CTX = 'publicknowledge';

/** Each publication of the given submissions, as stored (evidence beside the screens). */
function stored(app, ids) {
    const v = app.line === 'stable-3_5_0' ? 'p.version' : `p.version_stage||' '||p.version_major||'.'||p.version_minor`;
    return sql(app, `select s.submission_id, s.status, s.current_publication_id, p.publication_id, ${v}, p.status, p.issue_id `
        + `from submissions s join publications p on p.submission_id=s.submission_id where s.submission_id in (${ids.join(',')}) order by 1,4`)
        .split('\n').filter(Boolean)
        .map((r) => { const [sub, subStatus, current, pub, version, status, issue] = r.split('|'); return {sub, subStatus, current, pub, version, status, issue}; });
}

/** A tab's row "Items" on the Issues page. */
async function items(issues, tab, name) {
    try {
        await issues.goto(tab);
        return flat(await issues.items(tab, name).innerText());
    } catch (e) { return err(e); }
}

/** "Publish Issue" on a "Future Issues" row, the email box unticked, OK. */
async function publishIssue(issues, name) {
    try {
        await issues.goto('Future Issues');
        const win = await issues.openPublish(name);
        const outline = await win.outline().catch(() => null);
        await win.mailBox().uncheck();
        await win.ok();
        return {outline};
    } catch (e) { return err(e); }
}

/** The issue's page: its article titles. */
async function issueToc(page, app, issueId, name) {
    const r = await page.goto(app.url(`/index.php/${CTX}/issue/view/${issueId}`));
    await idle(page).catch(() => {});
    record(name, await screen(page));
    await shot(page, name);
    return {status: r && r.status(), titles: (await page.locator('.obj_issue_toc .obj_article_summary .title').allInnerTexts()).map((t) => flat(t, 140))};
}

/** The article's page: answer and heading. */
async function articlePage(page, app, id, name) {
    const r = await page.goto(app.url(`/index.php/${CTX}/article/view/${id}`));
    await idle(page).catch(() => {});
    record(name, await screen(page));
    await shot(page, name);
    return {status: r && r.status(), heading: flat(await page.locator('h1').first().innerText().catch(() => null), 160)};
}

/** The OAI-PMH header of an article (ListIdentifiers, raw XML). */
async function oaiHeader(page, app, id) {
    const r = await page.request.get(app.url(`/index.php/${CTX}/oai?verb=ListIdentifiers&metadataPrefix=oai_dc`));
    const xml = await r.text();
    const h = (xml.match(/<header[^>]*>[\s\S]*?<\/header>/g) || []).find((x) => new RegExp(`:article/${id}<`).test(x));
    return {status: r.status(), header: flat(h, 400)};
}

/** The workflow's status readout for each named version (main), or the Publication tab (3.5). */
async function workflowStatus(page, app, id, versions, name) {
    const out = {};
    if (app.line === 'stable-3_5_0') {
        try {
            await page.goto(app.url(`/index.php/${CTX}/workflow/access/${id}`));
            await idle(page).catch(() => {});
            await page.getByRole('tab', {name: 'Publication', exact: true}).click();
            await idle(page).catch(() => {});
            out.publicationTab = flat(await page.locator('.pkpPublication__header').first().innerText().catch(() => null), 300);
            record(`${name}-publication`, await screen(page));
            await shot(page, `${name}-publication`);
        } catch (e) { out.publicationTab = err(e); }
        return out;
    }
    const {PublicationScreen} = require(path.join(app.suiteDir, 'pages', 'PublicationMetadataPages.js'));
    const pub = new PublicationScreen(page, CTX);
    for (const v of versions) {
        try {
            await pub.gotoWorkflow(id);
            await pub.openVersionEntry(v, 'Title & Abstract');
            await idle(page).catch(() => {});
            out[v] = flat(await pub.leftControls().innerText(), 200);
            out[`${v} buttons`] = flat(await pub.rightControls().innerText().catch(() => null), 200);
            const s = await screen(page);
            record(`${name}-${v.replace(/\W+/g, '-')}`, s);
            await shot(page, `${name}-${v.replace(/\W+/g, '-')}`);
        } catch (e) { out[v] = err(e); }
    }
    return out;
}

/**
 * The way round, after the fault (main): submission 1's workflow, "Version of Record 1.0":
 * "Unschedule" (confirmed), then the publish button, the "Review Publishing Details" panel
 * left as it opens (its issue choice read and kept on "Vol. 1 No. 2 (2014)"), "Confirm" and
 * the confirmation's "Publish". Records each stage instead of throwing.
 */
async function wayRound(page, app) {
    const out = {};
    const {PublicationScreen} = require(path.join(app.suiteDir, 'pages', 'PublicationMetadataPages.js'));
    const pub = new PublicationScreen(page, CTX);
    const right = () => pub.rightControls();
    try {
        await pub.gotoWorkflow(1);
        await pub.openVersionEntry('Version of Record 1.0', 'Title & Abstract');
        await idle(page).catch(() => {});
        await right().getByRole('button', {name: 'Unschedule', exact: true}).click();
        const dialog = page.getByRole('dialog').filter({hasText: "Are you sure you don't want this scheduled for publication?"});
        out.unscheduleQuestion = flat(await dialog.innerText().catch(() => null), 300);
        const done = page.waitForResponse((r) => r.url().includes('/unpublish') && r.request().method() !== 'GET', {timeout: 30_000});
        await dialog.getByRole('button', {name: 'Unschedule', exact: true}).click();
        out.unscheduleAnswer = (await done).status();
        await idle(page).catch(() => {});
        await page.waitForTimeout(1000);
        out.afterUnschedule = {status: flat(await pub.leftControls().innerText(), 200), buttons: flat(await right().innerText(), 200)};
        record('wr-after-unschedule', await screen(page));
    } catch (e) { out.unschedule = err(e); return out; }
    try {
        const button = pub.publishButton();
        out.publishButton = flat(await button.innerText(), 60);
        await button.click();
        const panel = pub.publishPanel();
        await panel.getByRole('button', {name: 'Confirm', exact: true}).waitFor({timeout: 30_000});
        await idle(page).catch(() => {});
        await page.waitForTimeout(1500);
        out.panel = flat(await panel.innerText(), 900);
        out.panelChecked = await panel.locator('input[name="assignment"]:checked').evaluateAll((a) => a.map((i) => i.value)).catch(() => null);
        out.panelIssue = await panel.locator('select[name="issueId"]').evaluate((s) => s.options[s.selectedIndex]?.text).catch(() => null);
        record('wr-panel', await screen(page));
        await shot(page, 'wr-panel');
        await panel.getByRole('button', {name: 'Confirm', exact: true}).click();
        const confirm = page.getByRole('dialog').filter({hasText: /Are you sure you want to (publish|schedule) this/});
        await confirm.waitFor({timeout: 30_000});
        out.confirm = flat(await confirm.innerText(), 400);
        const published = page.waitForResponse((r) => /\/publish(\?|$)/.test(r.url()) && r.request().method() !== 'GET', {timeout: 30_000});
        await confirm.getByRole('button', {name: /^(Publish|Schedule For Publication)$/}).click();
        out.publishAnswer = (await published).status();
        await idle(page).catch(() => {});
        await page.waitForTimeout(1000);
        out.afterPublish = {status: flat(await pub.leftControls().innerText(), 200), buttons: flat(await right().innerText(), 200)};
        record('wr-after-publish', await screen(page));
        await shot(page, 'wr-after-publish');
    } catch (e) {
        out.publish = err(e);
        record('wr-publish-failed', await screen(page).catch(() => null));
        await shot(page, 'wr-publish-failed').catch(() => {});
    }
    return out;
}

forEachApp(async (app) => {
    if (app.name !== 'ojs') {
        record(`facts-${MODE}`, {note: 'OMP and OPS have no issues: not driven'});
        return;
    }
    const {IssuesAdmin} = require('../../../pages/IssuesPages.js');
    const slog = serverLog(app);
    const from = slog.mark();
    const {page, close} = await launch(app);
    const reader = await launch(app); // a visitor, signed out throughout
    const facts = {mode: MODE, line: app.line, dataset: app.dataset};
    const save = () => record(MODE === 'steps' ? 'facts' : `facts-${MODE}`, facts);
    try {
        await signIn(page, 'dbarnes', {contextPath: CTX});
        const issues = new IssuesAdmin(page, CTX);
        if (MODE === 'steps' || MODE === 'wayround') {
            facts.storedBefore = stored(app, [1, 17]);
            facts.itemsBackBefore = await items(issues, 'Back Issues', ISSUE);
            try {
                const q = await issues.openQuestion('Back Issues', ISSUE, 'Unpublish Issue', 'Are you sure you want to unpublish this published issue?');
                const r = await issues.answer(q, 'OK', /unpublish-issue/);
                facts.unpublish = {status: r && r.status()};
            } catch (e) { facts.unpublish = err(e); }
            facts.storedAfterUnpublish = stored(app, [1, 17]);
            facts.itemsFutureAfterUnpublish = await items(issues, 'Future Issues', ISSUE);
            record('future-issues-after-unpublish', await screen(page));
            await shot(page, 'future-issues-after-unpublish');
            facts.publish = await publishIssue(issues, ISSUE);
            facts.storedAfterRepublish = stored(app, [1, 17]);
            facts.itemsBackAfterRepublish = await items(issues, 'Back Issues', ISSUE);
            facts.issuePage = await issueToc(reader.page, app, 1, 'issue-page-after-republish');
            facts.article1 = await articlePage(reader.page, app, 1, 'article-1-after-republish');
            facts.article17 = await articlePage(reader.page, app, 17, 'article-17-after-republish');
            facts.oai1 = await oaiHeader(reader.page, app, 1).catch(err);
            facts.oai17 = await oaiHeader(reader.page, app, 17).catch(err);
            facts.workflow1 = await workflowStatus(page, app, 1, ['Version of Record 1.0', 'Version of Record 1.1'], 'workflow-1');
            if (MODE === 'wayround') {
                facts.wayround = await wayRound(page, app);
                facts.storedAfterWayround = stored(app, [1, 17]);
                facts.wrIssuePage = await issueToc(reader.page, app, 1, 'wr-issue-page');
                facts.wrArticle1 = await articlePage(reader.page, app, 1, 'wr-article-1');
                facts.wrOai1 = await oaiHeader(reader.page, app, 1).catch(err);
                facts.wrItemsBack = await items(issues, 'Back Issues', ISSUE);
                facts.wrWorkflow1 = await workflowStatus(page, app, 1, ['Version of Record 1.0', 'Version of Record 1.1'], 'wr-workflow-1');
            }
        } else {
            facts.storedBefore = stored(app, [1, 6]);
            try {
                const {PublicationScreen} = require(path.join(app.suiteDir, 'pages', 'PublicationMetadataPages.js'));
                const pub = new PublicationScreen(page, CTX);
                await pub.gotoWorkflow(6);
                await pub.scheduleToFutureIssue(new RegExp(FUTURE.replace(/[.()]/g, '\\$&')));
                facts.schedule = {ok: true, status: flat(await pub.leftControls().innerText(), 200)};
            } catch (e) { facts.schedule = err(e); }
            facts.storedAfterSchedule = stored(app, [6]);
            facts.itemsFutureBefore = await items(issues, 'Future Issues', FUTURE);
            facts.publish = await publishIssue(issues, FUTURE);
            facts.storedAfterPublish = stored(app, [1, 6]);
            facts.itemsBackAfter = await items(issues, 'Back Issues', FUTURE);
            const issueId = (sql(app, `select issue_id from issues where volume=2 and number='1'`) || '').trim() || '2';
            facts.issuePage = await issueToc(reader.page, app, issueId, 'nb-issue-page');
            facts.article6 = await articlePage(reader.page, app, 6, 'nb-article-6');
            facts.workflow6 = await workflowStatus(page, app, 6, ['Version of Record 1.0'], 'nb-workflow-6');
            facts.workflow1 = await workflowStatus(page, app, 1, ['Version of Record 1.1'], 'nb-workflow-1');
        }
    } catch (e) {
        facts.fatal = err(e);
    } finally {
        facts.serverLog = slog.since(from).slice(0, 20);
        save();
        console.log('[lr16]', JSON.stringify(facts, null, 1).slice(0, 6000));
        await reader.close();
        await close();
    }
});
