// U30 claim check, chunk P1 (revision 2026-12-10): the public peer review
// status of pkp/pkp-lib#13831 (U30 Coverage › Planned item 1, note q; the
// eight #13831 rows of docs/tracking/coverage-revision/U30.md). Brief:
// .reports/U30/rev1210/brief-cc-P1.md (docs/process/briefs/claim-check.md).
//
// What it reads, signed out unless said: an Eidos journal's article page (the
// sidebar's "Reviewer Recommendations" block, its status line, and the
// "Peer Review" tab), and the open peer review API the page is built from,
//   {journal}/api/v1/peerReviews/open/submissions/{id}/summary  (reviewStatus)
//   {journal}/api/v1/peerReviews/open/submissions/{id}          (reviewRounds)
// read directly (no screen shows dateInProgress or a round's status).
//
// Run (OJS first, then the OMP control), each twice, r1 and r2, under the lock:
//   PROBE_FEATURE=U30 PROBE_AGENT=ccP1 PROBE_NOTES_FEATURE=U30 PROBE_RUN=r1 \
//     bin/app-lock.sh shared ojs -- node bin/probe.js ojs shared/playwright/checks/U30/P1/p1.js
//   … the same with `omp` (the control: a press, the API and the book page only)
//   … then PROBE_RUN=r2 for both.
//   PHASES=seed,read,confirm,version,settings,deftheme,reader (OJS, the default order; omp runs `omp` alone).
// State between phases: outFile('state.json') (state-<run>-ojs.json in .reports/U30/ccP1/),
// written by `seed`, read by every later phase. Facts: record('facts', …, {merge: true})
// (facts-<run>-<app>.json). No other script; the OJS page object
// apps/ojs/playwright/pages/PublicationMetadataPages.js ("Create New Version", the publish panel).
//
// How each state is reached (the parts no seed key has are set in the fleet's
// database on scratch rows, as shared/playwright/checks/sync/pkp-lib-13836/ac.sh does):
//   - review dates (accepted = date_confirmed, submitted = date_completed) and the
//     editor's confirmation (considered 3 + date_considered): SQL, except S3's
//     second review, confirmed on screen ("Read Review" › "Mark as Complete");
//   - a published version's stage: seeded articles publish as "Version of Record 1.0";
//     the PMUR states set version_stage 'PMUR' on version 1 by SQL; S7's second
//     version is made on screen ("Create New Version", stage PMUR) and published
//     on screen, its round 2 moved onto it by SQL (review_rounds.publication_id).
// No assertions: every screen is recorded with screen()/shot().
const path = require('path');
const fs = require('fs');
const {forEachApp, launch, signIn, signOut, screen, shot, record, loc, note, idle, tag, outFile, sql, serverLog} =
    require('../../../probe');

const T = 30_000;
const RUN = process.env.PROBE_RUN || 'r0';
const ONLY = process.env.PHASES ? process.env.PHASES.split(',') : null;
const on = (p) => !ONLY || ONLY.includes(p);
const log = (...a) => console.log('[p1]', ...a);
const flat = (s, n = 600) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const STATE = outFile('state.json');
const S = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : {};
const save = () => fs.writeFileSync(STATE, JSON.stringify(S, null, 2));
const fact = (k, v) => record('facts', {[k]: v}, {merge: true});

async function sect(name, fn) {
    try { await fn(); } catch (e) { log(`[${name} FAILED]`, flat(e.stack || e.message, 1200)); fact(`error-${name}`, flat(e.stack || e.message, 1200)); }
}

const REVIEWERS = [['rA', 'Ada', 'Alpha'], ['rB', 'Ben', 'Beta'], ['rC', 'Cy', 'Gamma'], ['rD', 'Di', 'Delta']];
function users(t) {
    return [
        {username: `${t}mgr`, roles: ['manager'], givenName: 'Mia', familyName: 'Manager'},
        {username: `${t}se`, roles: ['sectionEditor'], givenName: 'Sid', familyName: 'Editor'},
        {username: `${t}au`, roles: ['author'], givenName: 'Ava', familyName: 'Author'},
        {username: `${t}rd`, roles: ['reader'], givenName: 'Rae', familyName: 'Reader'},
        ...REVIEWERS.map(([k, g, f]) => ({username: `${t}${k}`, roles: ['externalReviewer'], givenName: g, familyName: f})),
    ];
}

// The states, one article each. rev: [key, seedStatus, accepted, submitted, confirmed, recommendation]
//   seedStatus invited|accepted|completed; dates YYYY-MM-DD or null; confirmed 'screen' = pressed in phase confirm.
// round: 1 or 2. stage: the published version 1's stage after the seed ('VoR' as seeded, or 'PMUR').
const PLAN = {
    P: [
        {key: 'S1', title: 'P1 Invited Only PMUR', stage: 'PMUR', rev: [['rA', 'invited', null, null, null]]},
        {key: 'S1v', title: 'P1 Invited Only VoR', stage: 'VoR', rev: [['rA', 'invited', null, null, null]]},
        {key: 'S2', title: 'P1 Two Accepted PMUR', stage: 'PMUR', rev: [['rA', 'accepted', '2026-03-07', null, null], ['rB', 'accepted', '2026-03-05', null, null]]},
        {key: 'S2v', title: 'P1 Two Accepted VoR', stage: 'VoR', datePublished: '2026-03-20', rev: [['rA', 'accepted', '2026-03-07', null, null], ['rB', 'accepted', '2026-03-05', null, null]]},
        {key: 'S3', title: 'P1 Confirmed And Unconfirmed PMUR', stage: 'PMUR', rev: [['rA', 'completed', '2026-03-05', '2026-03-10', '2026-03-10', 'accept'], ['rB', 'completed', '2026-03-06', '2026-03-12', 'screen', 'pendingRevisions']]},
        {key: 'S6a', title: 'P1 Second Round Open PMUR', stage: 'PMUR', rounds: 2, rev: [['rA', 'completed', '2026-03-05', '2026-03-10', '2026-03-10', 'accept', 1], ['rB', 'accepted', '2026-04-02', null, null, null, 2]]},
        {key: 'S6b', title: 'P1 Second Round Done PMUR', stage: 'PMUR', rounds: 2, rev: [['rA', 'completed', '2026-03-05', '2026-03-10', '2026-03-10', 'accept', 1], ['rB', 'completed', '2026-04-02', '2026-04-10', '2026-04-11', 'accept', 2]]},
        {key: 'S7', title: 'P1 New PMUR Version', stage: 'PMUR', rounds: 2, rev: [['rA', 'completed', '2026-03-05', '2026-03-10', '2026-03-10', 'accept', 1], ['rB', 'completed', '2026-04-02', '2026-04-10', '2026-04-11', 'accept', 2]]},
        {key: 'S8a', title: 'P1 VoR One Outstanding', stage: 'VoR', datePublished: '2026-03-20', rev: [['rA', 'completed', '2026-03-05', '2026-03-10', '2026-03-10', 'accept'], ['rB', 'accepted', '2026-03-05', null, null]]},
        {key: 'S8b', title: 'P1 VoR Nothing Submitted', stage: 'VoR', datePublished: '2026-03-20', rev: [['rB', 'accepted', '2026-03-05', null, null]]},
    ],
    M2: [
        {key: 'S5a', title: 'P1 Minimum Two Met', stage: 'PMUR', rev: [['rA', 'completed', '2026-03-05', '2026-03-10', '2026-03-10', 'accept'], ['rB', 'completed', '2026-03-05', '2026-03-12', '2026-03-12', 'accept'], ['rC', 'accepted', '2026-03-06', null, null]]},
        {key: 'S5c', title: 'P1 Minimum Two Not Met', stage: 'PMUR', rev: [['rA', 'completed', '2026-03-05', '2026-03-10', '2026-03-10', 'accept'], ['rC', 'accepted', '2026-03-06', null, null]]},
    ],
    M3: [
        {key: 'S5b', title: 'P1 Below Minimum Three Nothing Outstanding', stage: 'PMUR', rev: [['rA', 'completed', '2026-03-05', '2026-03-10', '2026-03-10', 'accept'], ['rB', 'completed', '2026-03-05', '2026-03-12', '2026-03-12', 'accept']]},
    ],
    N: [
        {key: 'SN', title: 'P1 Not Public Journal', stage: 'PMUR', rev: [['rA', 'completed', '2026-03-05', '2026-03-10', '2026-03-10', 'accept']]},
    ],
};

/** One article page, signed out (or as the page's user): sidebar block, tabs, the Peer Review tab, the API. */
async function readArticle(app, page, ctx, id, name, {metadataTab = false, pressBlockLink = false} = {}) {
    const out = {name, id};
    const res = await page.goto(app.url(`/index.php/${ctx}/article/view/${id}`), {waitUntil: 'domcontentloaded', timeout: 120_000});
    out.status = res && res.status();
    await idle(page);
    await page.locator('[role="tablist"] [role="tab"]').first().waitFor({timeout: T}).catch(() => {});
    await idle(page);
    const s = await screen(page);
    record(`${name}-article`, s);
    await shot(page, `${name}-article`);
    out.url = page.url().replace(/^https?:\/\/[^/]+/, '');
    out.tabs = await page.getByRole('tab').allInnerTexts().catch(() => []);
    out.tabs = out.tabs.map((x) => flat(x, 60));
    out.blockStatus = (await page.locator('.metadata-block-peer-review-status').allInnerTexts().catch(() => [])).map((x) => flat(x, 300));
    out.block = await page.evaluate(() => {
        const st = document.querySelector('.metadata-block-peer-review-status');
        if (!st) return null;
        let el = st; for (let i = 0; i < 4 && el.parentElement; i++) { el = el.parentElement; if (/metadata-block(\s|$)|metadata-block-peer-review(\s|$)|peer-review/.test(el.className || '') && el.querySelector('h2,h3,h4')) break; }
        const h = el.querySelector('h2,h3,h4');
        const link = st.querySelector('a');
        return {heading: h ? h.innerText.trim() : null, text: el.innerText.replace(/\s+/g, ' ').trim().slice(0, 500), linkText: link ? link.innerText.trim() : null, linkHref: link ? link.getAttribute('href') : null, linkTab: link ? link.getAttribute('data-tab') : null, inSidebar: !!st.closest('aside, .article-sidebar, [class*="sidebar"]')};
    });
    out.statusWordsInPage = (s.text && s.text.main ? s.text.main : String(s.text || '')).match(/(In progress[^\n]{0,60}|Completed on[^\n]{0,40}|Peer review has not[^\n]{0,40}|Status:[^\n]{0,60})/g) || [];
    const tab = page.getByRole('tab', {name: /Peer Review/});
    out.peerReviewTab = await tab.count();
    if (out.peerReviewTab) {
        if (pressBlockLink && out.block && out.block.linkText) {
            await page.locator('.metadata-block-peer-review-status a').first().click();
            await idle(page); await sleep(400);
            out.afterBlockLink = {url: page.url().replace(/^https?:\/\/[^/]+/, ''), selectedTab: flat(await page.locator('[role="tab"][aria-selected="true"]').first().innerText().catch(() => ''), 60)};
            record(`${name}-after-block-link`, await screen(page));
        } else {
            await tab.first().click();
            await idle(page); await sleep(300);
        }
        await page.locator('.article-tab-peer-review').first().waitFor({state: 'visible', timeout: T}).catch(() => {});
        const s2 = await screen(page);
        record(`${name}-peer-review-tab`, s2);
        await shot(page, `${name}-peer-review-tab`);
        out.tabText = flat(await page.locator('.article-tab-peer-review').first().innerText().catch(() => null), 1500);
        out.roundTitles = (await page.locator('.article-tab-peer-review [role="tabpanel"]:visible .peer-reviews-title').allInnerTexts().catch(() => [])).map((x) => flat(x, 80));
        out.roundSubtitles = (await page.locator('.article-tab-peer-review [role="tabpanel"]:visible .peer-reviews-subtitle').allInnerTexts().catch(() => [])).map((x) => flat(x, 80));
        out.items = [];
        for (const it of await page.locator('.article-tab-peer-review [role="tabpanel"]:visible .peer-reviews-item').all()) {
            out.items.push({title: flat(await it.locator('.peer-review-trigger-title-text').first().innerText().catch(() => ''), 120), subtitle: flat(await it.locator('.peer-review-trigger-subtitle').first().innerText().catch(() => ''), 160)});
        }
        out.tabStatusWords = (out.tabText || '').match(/(In progress[^.]{0,40}|Completed[^.]{0,40}|Status:?[^.]{0,40})/g) || [];
        if (metadataTab) {
            const mt = page.getByRole('tab', {name: /Metadata/});
            if (await mt.count()) {
                await mt.first().click(); await idle(page); await sleep(300);
                const s3 = await screen(page);
                record(`${name}-metadata-tab`, s3);
                out.metadataTabBlock = (await page.locator('[role="tabpanel"]:visible .metadata-block-peer-review-status').allInnerTexts().catch(() => [])).map((x) => flat(x, 300));
                out.metadataTabHasReviewerRecs = /Reviewer Recommendations/.test(flat(await page.locator('[role="tabpanel"]:visible').first().innerText().catch(() => ''), 5000));
            }
        }
    }
    // the API the page is built from, read directly (signed out in the same context)
    for (const [k, suffix] of [['summary', '/summary'], ['record', '']]) {
        const r = await page.request.get(app.url(`/index.php/${ctx}/api/v1/peerReviews/open/submissions/${id}${suffix}`));
        let body = null; try { body = await r.json(); } catch (e) { body = flat(await r.text().catch(() => ''), 300); }
        out[k] = {status: r.status(), body};
    }
    const sm = out.summary.body || {};
    out.api = {
        reviewStatus: sm.reviewStatus || null, reviewerCount: sm.reviewerCount,
        recommendations: (sm.reviewerRecommendations || []).filter((x) => x.count).map((x) => `${x.recommendationTypeLabel}:${x.count}`),
        currentVersion: sm.submissionCurrentVersion || null, versionsCount: sm.submissionPublishedVersionsCount,
        rounds: ((out.record.body || {}).reviewRounds || []).map((r) => ({n: r.roundNumber, roundId: r.roundId, status: r.status, dateInProgress: r.dateInProgress, dateCompleted: r.dateCompleted, version: r.publication && r.publication.versionString, reviewers: (r.reviews || []).map((v) => v.reviewerFullName || 'anonymous')})),
    };
    delete out.record.body; // kept in the api digest; the full record is in the run's snapshots when needed
    log(name, JSON.stringify({status: out.status, tabs: out.tabs, block: out.blockStatus, tab: out.peerReviewTab, rounds: out.roundTitles, api: out.api.reviewStatus}));
    return out;
}

forEachApp(async (app) => {
    const isOJS = app.name === 'ojs';

    // ================================================================ OMP control (read-only on its own scratch press)
    if (!isOJS) {
        await sect('omp', async () => {
            const t = tag('u30p1o');
            const ctx = await app.api.createContext({tag: t, context: {name: `P1 Press ${t}`, acronym: 'P1O'},
                review: {defaultReviewMode: 'open', defaultReviewPublicVisibility: true}, users: users(t)});
            const sub = await app.api.createSubmission({tag: `${t}b`, context: ctx.path, submitter: `${t}au`, title: 'P1 Press Reviewed Book', submitted: true, published: true,
                participants: [{username: `${t}se`, role: 'sectionEditor'}], decisions: ['sendExternalReview'],
                reviewRounds: [{reviewers: [{username: `${t}rA`, status: 'completed', dateCompleted: '2026-03-10'}, {username: `${t}rB`, status: 'accepted'}]}]});
            const id = sub.submissionId;
            sql(app, `UPDATE review_assignments SET considered = 3, date_considered = date_completed WHERE submission_id = ${id} AND date_completed IS NOT NULL`);
            const rows = sql(app, `SELECT ra.review_id || '|' || u.username || '|' || ra.review_method || '|' || ra.is_review_publicly_visible || '|' || coalesce(ra.date_confirmed::text,'-') || '|' || coalesce(ra.date_completed::text,'-') || '|' || ra.considered FROM review_assignments ra JOIN users u ON u.user_id = ra.reviewer_id WHERE ra.submission_id = ${id}`);
            const pubs = sql(app, `SELECT publication_id || '|' || status || '|' || coalesce(version_stage,'-') || '|' || coalesce(date_published::text,'-') FROM publications WHERE submission_id = ${id}`);
            const {page, close} = await launch(app);
            const out = {ctx: ctx.path, id, rows: rows.split('\n'), pubs: pubs.split('\n')};
            try {
                const res = await page.goto(app.url(`/index.php/${ctx.path}/catalog/book/${id}`), {waitUntil: 'domcontentloaded', timeout: 120_000});
                await idle(page);
                const s = await screen(page);
                record('omp-book', s); await shot(page, 'omp-book');
                out.book = {status: res && res.status(), reviewWords: (JSON.stringify(s.text || '').match(/(Peer Review|Reviewer Recommendations|In progress|Completed on|peer review has not)[^"\\]{0,60}/gi) || [])};
                for (const [k, suffix] of [['summary', '/summary'], ['record', ''], ['missing', '-x']]) {
                    const p = k === 'missing' ? `/index.php/${ctx.path}/api/v1/peerReviews/open/submissions/999999/summary` : `/index.php/${ctx.path}/api/v1/peerReviews/open/submissions/${id}${suffix}`;
                    const r = await page.request.get(app.url(p));
                    let body = null; try { body = await r.json(); } catch (e) { body = flat(await r.text().catch(() => ''), 300); }
                    out[k] = {status: r.status(), body: k === 'record' ? {rounds: ((body || {}).reviewRounds || []).map((x) => ({n: x.roundNumber, status: x.status, dateCompleted: x.dateCompleted, reviewers: (x.reviews || []).map((v) => v.reviewerFullName)}))} : body};
                }
            } finally { await close(); }
            log('omp', JSON.stringify(out).slice(0, 1500));
            fact('omp', out);
        });
        return;
    }

    // ================================================================ seed (OJS)
    if (on('seed')) await sect('seed', async () => {
        for (const k of Object.keys(S)) delete S[k];
        S.ctx = {};
        S.subs = {};
        const ctxSpec = {
            P: {review: {defaultReviewMode: 'open', defaultReviewPublicVisibility: true}},
            M2: {review: {defaultReviewMode: 'open', defaultReviewPublicVisibility: true, numReviewsPerSubmission: 2}},
            M3: {review: {defaultReviewMode: 'open', defaultReviewPublicVisibility: true, numReviewsPerSubmission: 3}},
            N: {review: {defaultReviewMode: 'open', defaultReviewPublicVisibility: false}},
        };
        for (const [ck, extra] of Object.entries(ctxSpec)) {
            const t = tag(`u30p1${ck.toLowerCase()}`);
            const r = await app.api.createContext({tag: t, context: {name: `P1 ${ck} ${t}`, acronym: `P1${ck}`},
                sections: [{title: 'Articles', abbrev: 'ART'}],
                issues: [{volume: 1, number: 1, year: 2026, published: true}],
                theme: 'eidos', plugins: {eidostheme: {enabled: true}},
                users: users(t), ...extra});
            S.ctx[ck] = {tag: t, path: r.path, id: r.contextId};
            S.ctx[ck].settings = sql(app, `SELECT setting_name || '=' || coalesce(setting_value,'') FROM journal_settings WHERE journal_id = ${r.contextId} AND setting_name IN ('numReviewsPerSubmission','defaultReviewMode','defaultReviewPublicVisibility','themePluginPath')`).split('\n');
            save();
            for (const pl of PLAN[ck]) {
                const rounds = pl.rounds || 1;
                const rr = [];
                for (let n = 1; n <= rounds; n++) {
                    rr.push({reviewers: pl.rev.filter((v) => (v[6] || 1) === n).map(([k, st, , sub, , rec]) => {
                        const o = {username: `${t}${k}`, status: st};
                        if (st === 'completed') { o.dateCompleted = sub; if (rec) o.recommendation = rec; }
                        return o;
                    })});
                }
                const spec = {tag: `${t}${pl.key.toLowerCase()}`, context: r.path, submitter: `${t}au`, title: pl.title, submitted: true, published: true,
                    issue: {volume: 1, number: 1, year: 2026}, section: 'ART', datePublished: pl.datePublished || '2026-03-01',
                    participants: [{username: `${t}se`, role: 'sectionEditor'}], decisions: ['sendExternalReview'], reviewRounds: rr};
                const sub = await app.api.createSubmission(spec);
                const id = sub.submissionId;
                // the dates and confirmations, as ac.sh writes them
                for (const [k, st, acc, subm, con] of pl.rev) {
                    const uid = sql(app, `SELECT user_id FROM users WHERE username = '${t}${k}'`).split('\n')[0];
                    const set = [`date_assigned = '2026-03-02'`, `date_notified = '2026-03-02'`,
                        `date_confirmed = ${acc ? `'${acc}'` : 'NULL'}`, `date_completed = ${subm ? `'${subm}'` : 'NULL'}`];
                    if (con && con !== 'screen') set.push('considered = 3', `date_considered = '${con}'`);
                    sql(app, `UPDATE review_assignments SET ${set.join(', ')} WHERE submission_id = ${id} AND reviewer_id = ${uid}`);
                }
                if (pl.stage === 'PMUR') sql(app, `UPDATE publications SET version_stage = 'PMUR' WHERE submission_id = ${id}`);
                const rows = sql(app, `SELECT ra.review_id || '|' || u.username || '|r' || ra.round || '|rr' || ra.review_round_id || '|m' || ra.review_method || '|pub' || ra.is_review_publicly_visible || '|acc ' || coalesce(ra.date_confirmed::text,'-') || '|sub ' || coalesce(ra.date_completed::text,'-') || '|c' || ra.considered || ' ' || coalesce(ra.date_considered::text,'-') || '|dec' || ra.declined || '|can' || ra.cancelled FROM review_assignments ra JOIN users u ON u.user_id = ra.reviewer_id WHERE ra.submission_id = ${id} ORDER BY ra.review_id`).split('\n');
                const pubs = sql(app, `SELECT publication_id || '|st' || status || '|' || coalesce(version_stage,'-') || ' ' || version_major || '.' || version_minor || '|' || coalesce(date_published::text,'-') FROM publications WHERE submission_id = ${id}`).split('\n');
                const rnds = sql(app, `SELECT review_round_id || '|round ' || round || '|pub ' || publication_id || '|st ' || status FROM review_rounds WHERE submission_id = ${id} ORDER BY round`).split('\n');
                S.subs[pl.key] = {ctx: ck, path: r.path, id, pub: sub.publicationId, rounds: sub.reviewRounds, rows, pubs, rnds, title: pl.title};
                log('seeded', pl.key, id, JSON.stringify({rows, pubs, rnds}));
                save();
            }
        }
        fact('seed', S);
        note(`P1 ${RUN} seed: scratch journals ${Object.values(S.ctx).map((c) => c.path).join(', ')} (Eidos by the seed's theme key; review open + public on P, M2, M3; N not public); 15 published articles; review dates and confirmations set by SQL (ac.sh's columns), PMUR by version_stage.`);
    });

    // ================================================================ read: every state, signed out
    if (on('read')) await sect('read', async () => {
        const {page, close} = await launch(app);
        const reads = {};
        try {
            for (const [k, sb] of Object.entries(S.subs)) {
                await sect(`read-${k}`, async () => { reads[k] = await readArticle(app, page, sb.path, sb.id, `rd-${k}`); });
            }
            const s3 = S.subs.S3;
            if (s3) await loc(page, 'Eidos article (signed out): the sidebar block\'s status line', page.locator('.metadata-block-peer-review-status'));
            if (s3) await loc(page, 'Eidos article: the "Peer Review" tab', page.getByRole('tab', {name: /Peer Review/}));
        } finally { await close(); }
        fact('read', reads);
    });

    // ================================================================ confirm: S3's second review marked complete on screen, then re-read
    if (on('confirm')) await sect('confirm', async () => {
        const sb = S.subs.S3; const c = S.ctx[sb.ctx];
        const roundId = sb.rounds[0].id;
        const {page, close} = await launch(app);
        const out = {};
        try {
            await signIn(page, `${c.tag}se`);
            await page.goto(app.url(`/index.php/${c.path}/dashboard/editorial?workflowSubmissionId=${sb.id}&workflowMenuKey=workflow_3_${roundId}`), {waitUntil: 'domcontentloaded', timeout: 120_000});
            await idle(page);
            const wf = page.locator('[role="dialog"]:visible').first();
            const table = wf.getByRole('table', {name: /Reviewers/});
            await table.waitFor({timeout: T});
            await idle(page);
            record('cf-01-round-before', await screen(page));
            await shot(page, 'cf-01-round-before');
            out.rowsBefore = (await table.locator('tbody tr').allInnerTexts()).map((x) => flat(x, 200));
            const row = table.locator('tbody tr').filter({hasText: 'Ben Beta'});
            await loc(page, 'Review round (editor): Ben Beta\'s "Read Review"', row.getByRole('button', {name: 'Read Review', exact: true}));
            await row.getByRole('button', {name: 'Read Review', exact: true}).click();
            const modal = page.getByRole('dialog').filter({hasText: /Mark as Complete/}).last();
            await modal.getByRole('button', {name: 'Mark as Complete', exact: true}).waitFor({timeout: T});
            await idle(page); await sleep(500);
            record('cf-02-read-review', await screen(page));
            out.readReview = flat(await modal.innerText().catch(() => ''), 1500);
            out.readReviewButtons = (await modal.getByRole('button').allInnerTexts().catch(() => [])).map((x) => flat(x, 60));
            await modal.getByRole('button', {name: 'Mark as Complete', exact: true}).click();
            const dlg = page.locator('[data-cy="dialog"]').filter({hasText: 'Mark this review as complete?'});
            await dlg.waitFor({timeout: T});
            out.confirmDialog = flat(await dlg.innerText(), 600);
            record('cf-03-confirm-dialog', await screen(page));
            await dlg.getByRole('button', {name: 'Mark as Complete', exact: true}).click();
            await page.getByText('The review has been marked as complete.').first().waitFor({timeout: T}).catch(() => { out.noToast = true; });
            await idle(page);
            const s4 = await screen(page);
            record('cf-04-after-confirm', s4);
            out.notices = s4.notices;
            out.rowsAfter = (await page.locator('[role="dialog"]:visible').first().getByRole('table', {name: /Reviewers/}).locator('tbody tr').allInnerTexts().catch(() => [])).map((x) => flat(x, 200));
            out.dbRow = sql(app, `SELECT u.username || '|c' || ra.considered || '|' || coalesce(ra.date_considered::text,'-') || '|sub ' || coalesce(ra.date_completed::text,'-') || '|pub' || ra.is_review_publicly_visible FROM review_assignments ra JOIN users u ON u.user_id = ra.reviewer_id WHERE ra.submission_id = ${sb.id} ORDER BY ra.review_id`).split('\n');
            await signOut(page);
        } finally { await close(); }
        // re-read signed out, a fresh browser
        const v = await launch(app);
        try {
            out.after = await readArticle(app, v.page, sb.path, sb.id, 'cf-S3-after', {metadataTab: true});
            await v.page.reload({waitUntil: 'domcontentloaded'}); await idle(v.page);
            out.afterReload = {blockStatus: (await v.page.locator('.metadata-block-peer-review-status').allInnerTexts().catch(() => [])).map((x) => flat(x, 300))};
            out.blockLink = await readArticle(app, v.page, sb.path, sb.id, 'cf-S3-block-link', {pressBlockLink: true});
        } finally { await v.close(); }
        fact('confirm', out);
    });

    // ================================================================ version: S7, a new PMUR version made and published on screen
    if (on('version')) await sect('version', async () => {
        const sb = S.subs.S7; const c = S.ctx[sb.ctx];
        const {PublicationScreen} = require(path.resolve(__dirname, '../../../../../apps/ojs/playwright/pages/PublicationMetadataPages.js'));
        const out = {};
        const {page, close} = await launch(app);
        try {
            await signIn(page, `${c.tag}mgr`);
            const pm = new PublicationScreen(page, c.path);
            await pm.gotoWorkflow(sb.id);
            await idle(page);
            record('vs-01-workflow', await screen(page));
            const before = sql(app, `SELECT string_agg(publication_id::text, ',') FROM publications WHERE submission_id = ${sb.id}`);
            // "Create New Version": stage PMUR, a major revision (2.0)
            const link = pm.createNewVersionLink();
            if (!(await link.isVisible())) await page.getByRole('link', {name: 'Publication', exact: true}).click();
            await link.click();
            const dialog = page.getByRole('dialog').filter({hasText: 'Which version should metadata be copied from?'});
            await dialog.locator('select[name="versionStage"]').waitFor({timeout: T});
            await sleep(500);
            out.createDialog = {text: flat(await dialog.innerText(), 800), stageOptions: await dialog.locator('select[name="versionStage"] option').allInnerTexts(), stageValue: await dialog.locator('select[name="versionStage"]').inputValue()};
            record('vs-02-create-dialog', await screen(page));
            await dialog.locator('select[name="versionStage"]').selectOption('PMUR');
            if (await dialog.locator('select[name="versionIsMinor"]').count()) await dialog.locator('select[name="versionIsMinor"]').selectOption('false');
            const created = page.waitForResponse((r) => r.url().includes('/version') && r.request().method() === 'POST', {timeout: T});
            await dialog.getByRole('button', {name: 'Confirm', exact: true}).click();
            const cr = await created; out.createStatus = cr.status();
            await idle(page); await sleep(1000);
            record('vs-03-after-create', await screen(page));
            const pubsNow = sql(app, `SELECT publication_id || '|st' || status || '|' || coalesce(version_stage,'-') || ' ' || version_major || '.' || version_minor || '|' || coalesce(date_published::text,'-') FROM publications WHERE submission_id = ${sb.id} ORDER BY publication_id`).split('\n');
            out.pubsAfterCreate = pubsNow;
            const newPub = pubsNow.map((l) => l.split('|')[0]).find((x) => !before.split(',').includes(x));
            out.newPub = newPub;
            // round 2 onto the new version (no screen moves a round between versions)
            const r2 = sb.rounds.find((r) => r.round === 2) || sb.rounds[1];
            sql(app, `UPDATE review_rounds SET publication_id = ${newPub} WHERE review_round_id = ${r2.id}`);
            out.rounds = sql(app, `SELECT review_round_id || '|round ' || round || '|pub ' || publication_id FROM review_rounds WHERE submission_id = ${sb.id} ORDER BY round`).split('\n');
            await signOut(page);
        } finally { await close(); }
        // the state "PMUR 2.0 unpublished, its round complete", signed out
        let v = await launch(app);
        try { out.unpublished = await readArticle(app, v.page, sb.path, sb.id, 'vs-S7-v2-unpublished'); } finally { await v.close(); }
        // publish 2.0 on screen, stage PMUR kept
        const m = await launch(app);
        try {
            await signIn(m.page, `${c.tag}mgr`);
            const pm = new PublicationScreen(m.page, c.path);
            await m.page.goto(app.url(`/index.php/${c.path}/dashboard/editorial?workflowSubmissionId=${sb.id}&workflowMenuKey=publication_${out.newPub}_titleAbstract`), {waitUntil: 'domcontentloaded', timeout: 120_000});
            await idle(m.page);
            const panel = await pm.openPublishPanel();
            await sleep(500);
            out.publishPanel = {text: flat(await panel.innerText(), 1200), stage: await panel.locator('select[name="versionStage"]').inputValue().catch(() => null), stageOptions: await panel.locator('select[name="versionStage"] option').allInnerTexts().catch(() => [])};
            record('vs-04-publish-panel', await screen(m.page));
            if (out.publishPanel.stage !== 'PMUR') await panel.locator('select[name="versionStage"]').selectOption('PMUR');
            if (await panel.locator('select[name="versionIsMinor"]').count()) {
                const opts = await panel.locator('select[name="versionIsMinor"] option:not([disabled])').evaluateAll((os) => os.map((o) => o.value));
                if (!(await panel.locator('select[name="versionIsMinor"]').inputValue()) && opts.includes('false')) await panel.locator('select[name="versionIsMinor"]').selectOption('false');
            }
            if ((await pm.issueAssignmentGroup(panel).count()) > 0) {
                const back = panel.getByRole('radio', {name: 'Assign To Current/Back Issue'});
                await pm.awaitAssignmentPreselected(panel).catch(() => {});
                if (!(await panel.locator('input[name="assignment"]:checked').count())) await back.check();
                if (await back.isChecked().catch(() => false)) await pm.selectIssueOption(panel, /Vol\. 1 No\. 1/).catch(() => {});
            }
            await panel.getByRole('button', {name: 'Confirm', exact: true}).click();
            const conf = m.page.getByRole('dialog').filter({hasText: 'Are you sure you want to publish this?'});
            await conf.waitFor({timeout: T});
            const pubResp = m.page.waitForResponse((r) => r.url().includes('/publish'), {timeout: T});
            await conf.getByRole('button', {name: 'Publish', exact: true}).click();
            out.publishStatus = (await pubResp).status();
            await idle(m.page); await sleep(800);
            record('vs-05-after-publish', await screen(m.page));
            out.pubsAfterPublish = sql(app, `SELECT publication_id || '|st' || status || '|' || coalesce(version_stage,'-') || ' ' || version_major || '.' || version_minor || '|' || coalesce(date_published::text,'-') FROM publications WHERE submission_id = ${sb.id} ORDER BY publication_id`).split('\n');
            out.currentPub = sql(app, `SELECT current_publication_id FROM submissions WHERE submission_id = ${sb.id}`);
            out.roundsAfterPublish = sql(app, `SELECT review_round_id || '|round ' || round || '|pub ' || publication_id FROM review_rounds WHERE submission_id = ${sb.id} ORDER BY round`).split('\n');
            await signOut(m.page);
        } finally { await m.close(); }
        v = await launch(app);
        try { out.published = await readArticle(app, v.page, sb.path, sb.id, 'vs-S7-v2-published'); } finally { await v.close(); }
        fact('version', out);
    });

    // ================================================================ settings: the two settings the rows name, as M2's Journal Manager
    // (Workflow › Review › Setup); the tab is left once with "Minimum Confirmed Reviews Required" changed and unsaved.
    if (on('settings')) await sect('settings', async () => {
        const c = S.ctx.M2;
        const out = {};
        const {page, close} = await launch(app);
        try {
            await signIn(page, `${c.tag}mgr`);
            const open = async () => {
                await page.goto(app.url(`/index.php/${c.path}/management/settings/workflow`), {waitUntil: 'domcontentloaded', timeout: 120_000});
                await idle(page);
                await page.locator('#review-button').click();
                await idle(page);
                await page.locator('input[name="numReviewsPerSubmission"]').waitFor({timeout: T});
            };
            await open();
            const s = await screen(page);
            record('st-01-review-setup', s);
            const min = page.locator('input[name="numReviewsPerSubmission"]');
            out.minLabel = flat(await page.locator(`label[for="${await min.getAttribute('id')}"]`).innerText().catch(() => null), 120);
            out.minValue = await min.inputValue();
            const pub = page.locator('input[name="defaultReviewPublicVisibility"]');
            out.publicBox = {checked: await pub.first().isChecked().catch(() => null), label: flat(await pub.first().evaluate((el) => (el.closest('label') || el.parentElement).innerText).catch(() => null), 200)};
            out.publicFieldText = flat((String(s.text && s.text.main || '').match(/[^\n]*[Pp]ublicly[^\n]*(\n[^\n]*){0,3}/) || [''])[0], 400);
            await loc(page, 'Workflow › Review › Setup: "Minimum Confirmed Reviews Required"', min);
            // left unsaved: another top tab, then another page
            const dialogs = [];
            const onDialog = async (d) => { dialogs.push({type: d.type(), message: d.message()}); await d.accept().catch(() => {}); };
            page.on('dialog', onDialog);
            await min.fill('5');
            await min.blur();
            await page.locator('#emails-button').click().catch(() => {});
            await idle(page); await sleep(500);
            out.afterTabSwitch = {dialogs: [...dialogs], selected: flat(await page.locator('[role="tab"][aria-selected="true"]').first().innerText().catch(() => ''), 60)};
            await page.goto(app.url(`/index.php/${c.path}/management/settings/context`), {waitUntil: 'domcontentloaded', timeout: 120_000}).catch((e) => { out.leaveError = flat(e.message, 200); });
            await idle(page); await sleep(500);
            out.afterLeave = {dialogs: [...dialogs], url: page.url().replace(/^https?:\/\/[^/]+/, '')};
            page.off('dialog', onDialog);
            await open();
            out.minValueAfter = await page.locator('input[name="numReviewsPerSubmission"]').inputValue();
            out.stored = sql(app, `SELECT setting_value FROM journal_settings WHERE journal_id = ${c.id} AND setting_name = 'numReviewsPerSubmission'`);
            record('st-02-review-setup-reopened', await screen(page));
            await signOut(page);
        } finally { await close(); }
        log('settings', JSON.stringify(out));
        fact('settings', out);
    });

    // ================================================================ deftheme: the control, a Default Theme journal with public reviews
    // (its own scratch journal, D): one confirmed public review on a PMUR 1.0 and one on a VoR 1.0; the page signed out, and the API.
    if (on('deftheme')) await sect('deftheme', async () => {
        const t = tag('u30p1d');
        const r = await app.api.createContext({tag: t, context: {name: `P1 D ${t}`, acronym: 'P1D'}, sections: [{title: 'Articles', abbrev: 'ART'}],
            issues: [{volume: 1, number: 1, year: 2026, published: true}], review: {defaultReviewMode: 'open', defaultReviewPublicVisibility: true}, users: users(t)});
        const out = {ctx: r.path, theme: sql(app, `SELECT coalesce(max(setting_value),'(none)') FROM journal_settings WHERE journal_id = ${r.contextId} AND setting_name = 'themePluginPath'`)};
        const {page, close} = await launch(app);
        try {
            for (const [k, stage] of [['D1', 'PMUR'], ['D2', 'VoR']]) {
                const sub = await app.api.createSubmission({tag: `${t}${k.toLowerCase()}`, context: r.path, submitter: `${t}au`, title: `P1 Default Theme ${k}`, submitted: true, published: true,
                    issue: {volume: 1, number: 1, year: 2026}, section: 'ART', datePublished: '2026-03-01', participants: [{username: `${t}se`, role: 'sectionEditor'}], decisions: ['sendExternalReview'],
                    reviewRounds: [{reviewers: [{username: `${t}rA`, status: 'completed', dateCompleted: '2026-03-10', comments: 'P1 DEFAULT THEME REVIEW TEXT.'}]}]});
                sql(app, `UPDATE review_assignments SET considered = 3, date_considered = date_completed WHERE submission_id = ${sub.submissionId}`);
                if (stage === 'PMUR') sql(app, `UPDATE publications SET version_stage = 'PMUR' WHERE submission_id = ${sub.submissionId}`);
                const res = await page.goto(app.url(`/index.php/${r.path}/article/view/${sub.submissionId}`), {waitUntil: 'domcontentloaded', timeout: 120_000});
                await idle(page);
                const s = await screen(page);
                record(`df-${k}-article`, s); await shot(page, `df-${k}-article`);
                const body = flat(await page.locator('body').innerText(), 20000);
                const sm = await page.request.get(app.url(`/index.php/${r.path}/api/v1/peerReviews/open/submissions/${sub.submissionId}/summary`));
                out[k] = {id: sub.submissionId, stage, status: res && res.status(),
                    words: body.match(/(Peer Review|Reviewer Recommendations|Completed on|In progress|peer review has not|P1 DEFAULT THEME REVIEW TEXT|Ada Alpha)[^.]{0,40}/gi) || [],
                    api: {status: sm.status(), reviewStatus: (await sm.json().catch(() => ({}))).reviewStatus}};
                log('deftheme', k, JSON.stringify(out[k]));
            }
        } finally { await close(); }
        fact('deftheme', out);
    });

    // ================================================================ reader: the same page signed in as a Reader (a second permission level of a public page)
    if (on('reader')) await sect('reader', async () => {
        const out = {};
        const {page, close} = await launch(app);
        try {
            for (const k of ['S2', 'S3']) {
                const sb = S.subs[k]; const c = S.ctx[sb.ctx];
                await signIn(page, `${c.tag}rd`);
                out[k] = await readArticle(app, page, sb.path, sb.id, `rr-${k}-reader`);
                await signOut(page);
            }
        } finally { await close(); }
        fact('reader', out);
    });
});
