// Issue report pkp-lib#12415 (docs/issues/pkp-lib-12415-author-search-empty-when-user-reviews.md):
// an editor or assistant who also holds a review request anywhere finds nothing when searching their
// submissions by an author's name.
// On PKP's default dataset (a dataset fleet, harness.md "Dataset fleets"), context `publicknowledge`.
//
// Modes (LT11A_MODE):
//   walk (default)  the report's Steps: the assistant with a review request (OJS shellier, OMP gcox)
//                   opens Submissions, searches a title word, then the author's family name of the
//                   submission they work on; then the same submission's other assistant (OJS svogt,
//                   OMP mfritz, no review request) searches the same name.
//   nb              the assistant with a review request searches the author of the
//                   submission they review (double-anonymous): no result. Shows only that a fix adds no
//                   submission to their lists; the dashboard never lists one they only review.
// Each mode records what it sees and never throws on the state a fix brings.
//
// Read only, but reset before each run as the Steps start from a freshly loaded dataset:
//   npm run fleet-prep -- --feature issues-lt11a --dataset <n> --reset
//   bin/app-lock.sh shared ojs,omp -- env PROBE_FEATURE=issues-lt11a PROBE_AGENT=lt11a node bin/probe.js all \
//       shared/playwright/checks/issues/author-search-empty-when-user-reviews/walk.js
//   3.5: PKP_E2E_LINE=stable-3_5_0 npm run fleet-prep -- --feature issues-lt11a-3_5 --dataset <n> --reset
//        PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lt11a-3_5 PROBE_AGENT=lt11a node bin/probe.js all …/walk.js
// Facts: .reports/<feature>/lt11a/search-<mode>[-<run>]-<app>.json.
const {forEachApp, launch, signIn, signOut, record} = require('../../../probe');
const L = require('./lib');

const MODE = process.env.LT11A_MODE || 'walk';

forEachApp(async (app) => {
    const c = L.CASES[app.name];
    if (!c) {
        record(`search-${MODE}`, {skipped: 'no review assignments on this app'});
        return;
    }
    const out = {line: app.line, mode: MODE, case: c};
    const {page, close} = await launch(app);
    try {
        await signIn(page, c.reviewing, {contextPath: app.contextPath});
        out.s2Assigned = await L.openAssigned(page, app);
        if (MODE === 'nb') {
            out.nbReviewedAuthor = await L.search(page, app, c.reviewedAuthor);
        } else {
            out.s3Title = await L.search(page, app, c.title);
            if (!(await page.locator('#app-nav').getByRole('searchbox', {name: /^Search submissions/}).count())) {
                await L.openAssigned(page, app); // 3.5: start again from the plain view
            }
            out.s4Author = await L.search(page, app, c.author);
            await signOut(page);
            await signIn(page, c.other, {contextPath: app.contextPath});
            out.s5OtherAssigned = await L.openAssigned(page, app);
            out.s5OtherAuthor = await L.search(page, app, c.author);
        }
    } catch (e) {
        out.error = String(e && e.stack || e).slice(0, 1500);
    } finally {
        record(`search-${MODE}`, out);
        await close();
    }
});
