// Issue report docs/issues/pkp-lib-13912-crossref-competing-interests-tags-as-text.md (from pkp/pkp-lib#13912):
// the report's Steps to reproduce, walked through the screens on PKP's default test dataset (a dataset
// fleet, harness.md "Dataset fleets"), context `publicknowledge`, as the dataset's own `dbarnes` and
// `jjanssen`, on submission 17 ("Antimicrobial, heavy metal resistance…", published). OJS only (peer
// review DOIs are a journal's). The kit builds nothing; the script empties the test install's dead
// `[proxy]` keys (the Preconditions: the server reaches crossref.org, whose schema the plugin checks
// each file against).
//
//   1. sign in as dbarnes
//   2. Settings › Workflow › Review › "Reviewer Guidance": "Competing Interests" text, "Save"
//   3-5. Plugins: "Crossref Manager Plugin"; Settings › Distribution › "DOIs" › "Setup": prefix 10.1234, "Peer Review" ticked, "Save";
//        "Registration": Crossref, depositor; "Save"   (no "Peer Review" kind, as on 3.5: recorded, stop)
//   6. submission 17 › Review: Julie Janssen's "Edit": "Review Type" "Open", public visibility ticked, "OK"
//   7-9. as jjanssen: the review of 17: "I may have competing interests", the statement with an italic
//        word; accept; step 3: a comment, "Accept Submission"; "Submit Review" › "OK"
//   10. as dbarnes: Janssen's "Read Review" › "Mark as Complete" › "Mark as Complete"
//   11. DOIs: tick 17, "Assign DOIs"
//   12-13. tick it again, "Export DOIs": the peer reviews file's <competing_interest_statement>
//
// Argument `neighbour` (runs alone): the same steps for Paul Hudson's review of submission 17 with its
// "Review Type" left anonymous (only the public-visibility box ticked in step 6): his statement must stay
// out of the peer reviews file (an anonymous reviewer's statement could name them), with the fix in
// and out; the two files are kept to compare (batch id and timestamp blanked). The fix rewrites the
// face-markup helper the titles go through too, which the article file in the same export shows.
//
// Reset first:  npm run fleet-prep -- --feature issues-lt1207f --dataset 6 --reset --apps ojs
// Run (main):   bin/app-lock.sh shared ojs -- env PROBE_FEATURE=issues-lt1207f PROBE_AGENT=lt1207f \
//                 node bin/probe.js ojs shared/playwright/checks/issues/crossref-competing-interests-tags-as-text/walk.js [neighbour]
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lt1207f-3_5 PROBE_AGENT=lt1207f node bin/probe.js ojs <this file>
// The fix:      node bin/try-fix.js apply …/fix.diff ojs (PROBE_RUN=fix, nb-in; nb-out with the fix out)
// Facts: .reports/<feature>/lt1207f/ci-<mode>-facts[-<run>]-ojs.json, the files ci-<mode>-step12[-<run>]-<n>.xml
const fs = require('fs');
const path = require('path');
const {forEachApp, launch, signIn, signOut, screen, shot, record, outFile, sql} = require('../../../probe');
const L = require('./lib');

const NEIGHBOUR = process.argv.includes('neighbour');
const SID = 17;
const REVIEWER = NEIGHBOUR ? {name: 'Paul Hudson', user: 'phudson', open: false} : {name: 'Julie Janssen', user: 'jjanssen', open: true};
const POLICY = 'Please declare any competing interests.';
const PARTS = ['I co-authored a paper with the ', 'first', ' author.'];

forEachApp(async (app) => {
    if (app.name !== 'ojs') {
        console.log(`[lt1207f] ${app.name}: no peer review DOIs; skipped`);
        return;
    }
    if (!app.dataset) throw new Error('walk.js runs on a dataset fleet (fleet-prep --dataset n --reset)');
    const mode = NEIGHBOUR ? 'neighbour' : 'steps';
    const run = process.env.PROBE_RUN ? `-${process.env.PROBE_RUN}` : '';
    const nm = (s) => `ci-${mode}-${s}${run}`;
    const facts = {app: app.name, line: app.line || 'main', dataset: app.dataset, mode, run: process.env.PROBE_RUN || null, steps: {}};
    facts.proxy = L.clearDeadProxy(app);
    const stored = () => sql(app, `select ra.review_id, u.username, ra.review_method, ra.is_review_publicly_visible, ra.considered, ra.date_considered, coalesce(d.doi, '-'), ra.competing_interests
        from review_assignments ra join users u on u.user_id = ra.reviewer_id left join dois d on d.doi_id = ra.doi_id where ra.submission_id = ${SID} order by ra.review_id`);
    const {page, close} = await launch(app);
    page.on('dialog', (d) => d.accept().catch(() => {}));
    const step = async (k, fn) => {
        try {
            const v = await fn();
            facts.steps[k] = v;
            console.log(`[lt1207f] ${k}: ${L.flat(JSON.stringify(v), 1500)}`);
            return v;
        } catch (e) {
            facts.steps[`ERROR ${k}`] = L.flat(String(e && e.stack ? e.stack : e), 1200);
            console.log(`[lt1207f] ERROR ${k}: ${L.flat(String(e), 400)}`);
            await shot(page, nm(`err-${k.replace(/\W+/g, '-')}`)).catch(() => {});
            return null;
        }
    };
    try {
        await step('1 sign in', async () => {
            await signIn(page, 'dbarnes', {contextPath: app.contextPath});
            return {url: L.rel(page.url())};
        });
        await step('2 reviewer guidance', async () => L.setCompetingInterestsGuidance(page, app, POLICY));
        const setup = await step('3-5 crossref setup', async () => {
            const r = await L.setupCrossref(page, app, {kinds: [/Peer Review/]});
            record(nm('step4-setup'), await screen(page));
            return r;
        });
        if (!setup || !setup.kindsTicked.length) {
            facts.stopped = 'no "Peer Review" DOI kind on this line';
            return;
        }
        {
            await step('6 edit review: open, public', async () => L.editReviewOpenAndPublic(page, app, SID, REVIEWER.name, {open: REVIEWER.open}));
            facts.storedAfter6 = stored();
            await signOut(page).catch(() => {});
            await step('7-9 review with statement', async () => {
                await signIn(page, REVIEWER.user, {contextPath: app.contextPath});
                const r = await L.reviewWithStatement(page, app, SID, PARTS, {comment: 'lt1207f review.', recommendation: 'Accept Submission'});
                record(nm('step9-submitted'), await screen(page));
                await shot(page, nm('step9-submitted'));
                await signOut(page).catch(() => {});
                return r;
            });
            facts.storedAfter9 = stored();
            await step('10 mark complete', async () => {
                await signIn(page, 'dbarnes', {contextPath: app.contextPath});
                const r = await L.markComplete(page, app, SID, REVIEWER.name);
                record(nm('step10-complete'), await screen(page));
                return r;
            });
        }
        await step('11 assign DOIs', async () => L.assignDois(page, app, SID));
        facts.storedAfter11 = stored();
        const ex = await step('12 export DOIs', async () => {
            const r = await L.exportDois(page, app, SID, nm('step12'), outFile);
            record(nm('step12-dois-page'), await screen(page));
            await shot(page, nm('step12-dois-page')).catch(() => {});
            return {...r, files: r.files.map(({xml, ...f}) => f)};
        });
        await step('13 the files', async () => {
            if (!ex) return null;
            return ex.files.map((f) => {
                const xml = fs.readFileSync(path.join(L.REPO, f.saved), 'utf8');
                return {name: f.name, saved: f.saved, peerReview: /<peer_review\b/.test(xml), statements: L.statementsOf(xml), titles: L.titlesOf(xml).slice(0, 3), abstracts: L.abstractsOf(xml)};
            });
        });
        await signOut(page).catch(() => {});
    } finally {
        record(nm('facts'), facts);
        await close();
    }
});
