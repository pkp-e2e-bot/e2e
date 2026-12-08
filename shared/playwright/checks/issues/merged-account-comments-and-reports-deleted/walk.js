// pkp/pkp-lib#13813: "Merge user" deletes the public comments the merged account wrote and the reports it
// filed, instead of handing them to the account it is merged into. Takes the steps of
// docs/issues/pkp-lib-13813-merged-account-comments-and-reports-deleted.md on PKP's default test dataset
// (OJS only: a press and a preprint server have no comment box; stable-3_5_0 has no public comments, and
// the walk stops there after recording that Settings › Website offers no "Comments" tab).
//
//   default mode (the report's steps 1-9):
//     node bin/probe.js ojs shared/playwright/checks/issues/merged-account-comments-and-reports-deleted/walk.js
//   neighbour mode (the reporter merged into the writer of the comment it reported, a bystander's comment
//   beside it: the merge must complete, both comments must stay under their writers, the page must load):
//     PROBE_RUN=nb-in node bin/probe.js ojs …/walk.js neighbour
//   approver mode (the report's second group of steps: the moderator who approved a comment is merged away;
//   a second comment approved by another moderator stands beside it as the control):
//     node bin/probe.js ojs …/walk.js approver
//
// After the merge each step records what the screen holds rather than throwing, so the fixed app is read too.
const {forEachApp, launch, signIn, record, shot, note, serverLog} = require('../../../probe');
const H = require('./lib.js');

const MODE = process.argv[2] || 'walk';
const EDITOR = 'dbarnes';
const ARTICLE = 17;

forEachApp(async (app) => {
    if (app.name !== 'ojs') {
        record('skipped', {reason: 'no comment box on a press or a preprint server'});
        return;
    }
    const ctx = app.contextPath;
    const {page, close} = await launch(app);
    const out = {mode: MODE, line: app.line || 'main'};
    const step = (name, data) => { out[name] = data; record(`${MODE}`, out); };
    const log = serverLog(app);
    try {
        await signIn(page, EDITOR, {contextPath: ctx});
        const offered = await H.commentsOffered(page, ctx);
        step('s0-comments-tab-offered', offered);
        if (!offered.offered) {
            step('s0-article-page', await H.landingOffers(page, ctx, ARTICLE));
            await shot(page, `${MODE}-no-surface`);
            return;
        }
        step('s1-enable', await H.enableComments(page, ctx));

        if (MODE === 'neighbour') {
            const written = 'lv8c neighbour comment by dphillips';
            const bystander = 'lv8c neighbour comment by zwoods';
            const reason = 'lv8c neighbour report by ddiouf';
            await signIn(page, 'dphillips');
            step('n2-dphillips-comment', await H.writeComment(page, ctx, ARTICLE, written));
            await signIn(page, 'zwoods');
            step('n3-zwoods-comment', await H.writeComment(page, ctx, ARTICLE, bystander));
            await signIn(page, EDITOR, {contextPath: ctx});
            await H.approve(page, ctx, written);
            await H.approve(page, ctx, bystander);
            step('n4-approved', true);
            await signIn(page, 'ddiouf');
            await H.report(page, ctx, ARTICLE, written, reason);
            step('n5-reported', true);
            await signIn(page, EDITOR, {contextPath: ctx});
            step('n6-before', {page: await H.commentsPage(page, ctx), panel: await H.commentPanel(page, ctx, written)});
            // the reporter merged into the writer of the comment it reported
            step('n7-merge', await H.mergeUser(page, app, {from: 'ddiouf', search: 'Diouf', into: 'dphillips', intoSearch: 'Phillips', log}));
            step('n8-after', {
                page: await H.commentsPage(page, ctx),
                panel: await H.commentPanel(page, ctx, written),
                bystanderPanel: await H.commentPanel(page, ctx, bystander),
            });
            step('n9-landing', await H.landingComments(page, ctx, ARTICLE));
            await shot(page, `${MODE}-end`);
            return;
        }

        if (MODE === 'approver') {
            const byMerged = 'lv8c comment approved by rvaca';
            const byOther = 'lv8c comment approved by dbarnes';
            await signIn(page, 'dphillips');
            step('a2-dphillips-comment', await H.writeComment(page, ctx, ARTICLE, byMerged));
            await signIn(page, 'ddiouf');
            step('a3-ddiouf-comment', await H.writeComment(page, ctx, ARTICLE, byOther));
            await signIn(page, 'rvaca', {contextPath: ctx});
            await H.approve(page, ctx, byMerged);
            step('a4-rvaca-approved', true);
            await signIn(page, EDITOR, {contextPath: ctx});
            await H.approve(page, ctx, byOther);
            step('a5-before', {
                page: await H.commentsPage(page, ctx),
                panel: await H.commentPanel(page, ctx, byMerged),
                otherPanel: await H.commentPanel(page, ctx, byOther),
                landing: await H.landingLoose(page, ctx, ARTICLE),
            });
            // the moderator who approved the first comment merged into another account
            step('a6-merge', await H.mergeUser(page, app, {from: 'rvaca', search: 'Vaca', into: 'dbuskins', intoSearch: 'Buskins', log}));
            const from = log.mark();
            const after = await H.commentsPageLoose(page, ctx);
            step('a7-comments-page', after);
            await shot(page, `${MODE}-a7`);
            if (after.listRequest && after.listRequest.status < 400 && !after.errorDialog) {
                step('a7-panels', {
                    panel: await H.commentPanel(page, ctx, byMerged),
                    otherPanel: await H.commentPanel(page, ctx, byOther),
                });
            }
            step('a8-landing', await H.landingLoose(page, ctx, ARTICLE));
            await shot(page, `${MODE}-a8`);
            // the same page for a visitor who is not signed in
            const {signOut} = require('../../../probe');
            await signOut(page);
            step('a9-landing-signed-out', await H.landingLoose(page, ctx, ARTICLE));
            step('a-log', log.since(from).map((l) => H.flat(l, 500)).slice(0, 12));
            return;
        }

        // Steps 2-3: two readers each write a comment under submission 17.
        const mine = 'lv8c comment by dphillips';
        const theirs = 'lv8c comment by ddiouf';
        const reason = 'lv8c report by dphillips';
        await signIn(page, 'dphillips');
        step('s2-dphillips-comment', await H.writeComment(page, ctx, ARTICLE, mine));
        await signIn(page, 'ddiouf');
        step('s3-ddiouf-comment', await H.writeComment(page, ctx, ARTICLE, theirs));

        // Step 4: the editor approves both.
        await signIn(page, EDITOR, {contextPath: ctx});
        await H.approve(page, ctx, mine);
        await H.approve(page, ctx, theirs);
        step('s4-approved', true);

        // Step 5: dphillips reports ddiouf's comment.
        await signIn(page, 'dphillips');
        await H.report(page, ctx, ARTICLE, theirs, reason);
        step('s5-reported', true);

        // Step 6: the Comments page before the merge.
        await signIn(page, EDITOR, {contextPath: ctx});
        step('s6-before', {
            page: await H.commentsPage(page, ctx),
            reportedPanel: await H.commentPanel(page, ctx, theirs),
            landing: await H.landingComments(page, ctx, ARTICLE),
            tasks: await H.readTasks(page, ctx),
        });
        await shot(page, `${MODE}-s6`);

        // Step 7: dphillips merged into amwandenga.
        step('s7-merge', await H.mergeUser(page, app, {from: 'dphillips', search: 'Phillips', into: 'amwandenga', intoSearch: 'Mwandenga', log}));

        // Step 8: the Comments page after it.
        step('s8-after', {
            page: await H.commentsPage(page, ctx),
            minePanel: await H.commentPanel(page, ctx, mine),
            reportedPanel: await H.commentPanel(page, ctx, theirs),
        });
        await shot(page, `${MODE}-s8`);

        // Step 9: the article's page.
        step('s9-landing', await H.landingComments(page, ctx, ARTICLE));
        await shot(page, `${MODE}-s9`);

        // Beyond the steps: the editor's Tasks rows about the comments and the report.
        step('x-tasks-after', await H.readTasks(page, ctx));
    } catch (e) {
        out.error = String(e.stack || e).slice(0, 1500);
        record(`${MODE}`, out);
        note(`lv8c ${MODE} stopped: ${String(e).slice(0, 200)}`);
        await shot(page, `${MODE}-error`).catch(() => {});
        throw e;
    } finally {
        await close();
    }
});
