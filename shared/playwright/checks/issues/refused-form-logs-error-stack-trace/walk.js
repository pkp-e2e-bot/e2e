// Walk of pkp/pkp-lib#13858 (issue report docs/issues/pkp-lib-13858-refused-form-logs-error-stack-trace.md):
// a form the server refuses for its input writes an ERROR entry with the whole stack trace to the
// server's error log. On PKP's default test dataset, the fleet reset first.
//   A (main, OJS/OMP/OPS): dbarnes adds a discussion at Production with one participant ticked; the
//     server refuses it ("At least two participants are required for a discussion.").
//   B (OJS/OMP, main and 3.5): rvaca turns reviewer suggestions on; an author starts a submission and
//     adds a reviewer suggestion with an address without "@".
// For each Save: the answer, the window's errors, and every server-log line written meanwhile.
//   PROBE_FEATURE=issues-lt1208d PROBE_AGENT=lt1208d node bin/probe.js all shared/playwright/checks/issues/refused-form-logs-error-stack-trace/walk.js
// The fix: fix.diff (main, PR pkp/pkp-lib#13859 as it stands); fix-stable-3_5_0.diff (3.5: the guard goes into report()).
// 3.5: PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lt1208d-3_5 … (A is skipped: 3.5's
// discussions are the legacy query form, not an API form request).
// Neighbour (WALK_MODE=nb, alone): what the fix must leave alone. neighbour.php boots the app with the
// fleet's config and reports a RuntimeException and a ValidationException through the same handler:
// the RuntimeException must still be written with its trace, with the fix in and out.
const path = require('path');
const {spawnSync} = require('child_process');
const {forEachApp, launch, signIn, signOut, screen, record, note, serverLog} = require('../../../probe');
const H = require('./lib.js');

const MODE = process.env.WALK_MODE || 'steps';
const REPO = path.resolve(__dirname, '../../../../..');

forEachApp(async (app) => {
    const line = app.line || 'main';
    const facts = {app: app.name, line, mode: MODE, dataset: app.dataset};
    if (MODE === 'nb') {
        const root = path.isAbsolute(app.root) ? app.root : path.join(REPO, app.root);
        const config = path.isAbsolute(app.configFile) ? app.configFile : path.join(REPO, app.configFile);
        for (const kind of ['runtime', 'validation']) {
            const r = spawnSync('php', [path.join(__dirname, 'neighbour.php'), root, kind], {env: {...process.env, PKP_CONFIG_FILE: config}, encoding: 'utf8'});
            const err = (r.stderr || '').split('\n').filter(Boolean);
            facts[kind] = {
                exit: r.status,
                stdout: H.flat(r.stdout, 400),
                logLines: err.length,
                frames: err.filter((l) => /^#\d+ /.test(l)).length,
                first: H.flat(err[0], 300),
            };
        }
        record('nb-facts', facts);
        return;
    }

    const log = serverLog(app, {match: /./});
    const {page, close} = await launch(app);
    try {
        // A
        if (line === 'main') {
            await signIn(page, 'dbarnes', {contextPath: app.contextPath});
            const from = log.mark();
            facts.A = await H.addDiscussionWithOne(page, app, 'lt8d one participant');
            await H.sleep(1500);
            facts.A.log = H.logSince(log, from);
            record('a4-after-save', await screen(page));
            await signOut(page);
        } else {
            facts.A = {skipped: '3.5: discussions are the legacy query form, not an API form request'};
        }

        // B
        if (app.name === 'ops') {
            facts.B = {skipped: 'OPS has no reviewer suggestions'};
        } else {
            await signIn(page, 'rvaca', {contextPath: app.contextPath});
            facts.B = {enableSave: await H.enableSuggestions(page, app)};
            await signOut(page);
            await signIn(page, H.AUTHOR[app.name], {contextPath: app.contextPath});
            facts.B.submissionId = await H.beginSubmission(page, app, {title: 'lt8d suggestion', section: H.SECTION[app.name]});
            facts.B.passed = await H.toStep(page, 'Reviewer Suggestions');
            const from = log.mark();
            Object.assign(facts.B, await H.addSuggestion(page, {
                givenName: 'Kay', familyName: 'Suggested', email: 'kay.suggested',
                affiliation: 'Public Knowledge University', reason: 'lt8d',
            }));
            await H.sleep(1500);
            facts.B.log = H.logSince(log, from);
            record('b5-after-save', await screen(page));
        }
    } catch (e) {
        facts.error = H.flat(e.stack, 1500);
        note(`lt1208d walk ${app.name} ${line}: ${H.flat(e.message, 300)}`);
    } finally {
        record('facts', facts);
        await close();
    }
});
