// PR review check: pkp/pkp-lib#9358, "[A11Y] In the contributors panel, there are same level
// headings with the same text label in a row" (ui-library#1039/#1040, pkp-lib#13673/#13675,
// ojs#6014/#6015, omp#2541/#2542, ops#1476/#1477). Prints the heading outline (level and text,
// in document order) of each screen the PRs touch:
//
//   PROBE_FEATURE=pr9358 PROBE_AGENT=<id> node bin/probe.js all \
//     shared/playwright/checks/sync/pkp-lib-9358/outline.js
//   PKP_E2E_LINE=stable-3_5_0 … the same on the 3.5 fleets
//   LEGS=wizard,publication,jats,bodytext,recommend   runs only the named legs
//
//   wizard       the author's wizard, steps Upload Files, Contributors, For the Editors (Reviewer
//                Suggestions on OJS and OMP) and Review
//   publication  the editor's workflow, Publication › Contributors
//   jats         OJS: Publication › JATS XML (a file uploaded)
//   bodytext     OJS on main: Publication › Body Text
//   pdfpreview   with bodytext: a paragraph typed, then Export › Preview: PDF (the preview panel)
//   recommend    OJS, OMP: a recommend-only Section Editor's review stage (the Recommendation box)
// No assertions: the outline per screen goes to result-<app>.json, plus the duplicate
// same-level, same-text heading pairs that follow each other (the issue's complaint).
const {forEachApp, launch, signIn, record, shot, idle, tag} = require('../../../probe');

const ONLY = (process.env.LEGS || '').split(',').map((s) => s.trim()).filter(Boolean);
const want = (leg) => !ONLY.length || ONLY.includes(leg);
const fold = (s) => (s || '').replace(/\s+/g, ' ').trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Every heading the accessibility tree exposes in `root` (the last open dialog, else main), in
// document order, sr-only ones included and hidden (display:none) ones left out.
const outline = (page) =>
    page.evaluate(() => {
        const dialogs = [...document.querySelectorAll('[role="dialog"]')].filter((d) => d.getClientRects().length);
        const root = dialogs[dialogs.length - 1] || document.querySelector('main') || document.body;
        const visible = (el) => {
            for (let e = el; e; e = e.parentElement) {
                const s = getComputedStyle(e);
                if (s.display === 'none' || s.visibility === 'hidden') return false;
                if (e.getAttribute('aria-hidden') === 'true') return false;
            }
            return true;
        };
        return [...root.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"]')]
            .filter(visible)
            .map((h) => {
                const level = h.getAttribute('aria-level') || h.tagName.replace(/^H/, '');
                const sr = h.classList.contains('sr-only') || h.classList.contains('pkp_screen_reader');
                return `h${level}${sr ? ' (sr-only)' : ''} ${h.innerText.replace(/\s+/g, ' ').trim()}`;
            });
    });

// Adjacent headings of the same level and text: the issue's defect.
const dupes = (list) => {
    const out = [];
    for (let i = 1; i < list.length; i++) {
        const a = list[i - 1].replace(' (sr-only)', ''), b = list[i].replace(' (sr-only)', '');
        if (a === b) out.push(b);
    }
    return out;
};

forEachApp(async (app) => {
    const t = tag('o9358');
    const isOps = app.name === 'ops';
    const result = {line: app.line || 'main'};
    const ctxSpec = {tag: t, users: [
        {username: `${t}au`, givenName: 'Ada', familyName: 'Author', email: `${t}au@mail.test`, roles: ['author']},
        {username: `${t}ed`, givenName: 'Eve', familyName: 'Editor', email: `${t}ed@mail.test`, roles: ['manager']},
        {username: `${t}se`, givenName: 'Sam', familyName: 'Section', email: `${t}se@mail.test`, roles: ['sectionEditor']},
    ]};
    if (!isOps) ctxSpec.review = {reviewerSuggestionEnabled: true};
    await app.api.createContext(ctxSpec);
    const {page, close} = await launch(app);
    const take = async (key) => {
        await idle(page);
        await sleep(1200);
        const o = await outline(page);
        result[key] = {outline: o, adjacentDuplicates: dupes(o)};
        await shot(page, `${key}-${app.name}`);
    };
    try {
        if (want('wizard')) {
            const D = await app.api.createSubmission({tag: `${t}d`, context: t, submitter: `${t}au`, title: `Wizard ${t}`, submitted: false});
            await signIn(page, `${t}au`, {contextPath: t});
            await page.goto(app.url(`/index.php/${t}/en/submission?id=${D.submissionId}`));
            await idle(page);
            await sleep(1000);
            for (let i = 0; i < 7; i++) {
                const h = fold(await page.locator('main h1').first().innerText().catch(() => ''));
                const m = h.match(/^Make a Submission: (.+?)(?: Save for Later)?$/);
                const key = `wizard-${i}-${(m ? m[1] : 'unknown').toLowerCase().replace(/\W+/g, '-')}`;
                await take(key);
                if (m && m[1] === 'Review') break;
                await page.getByRole('button', {name: 'Continue', exact: true}).click();
            }
            await page.context().clearCookies();
        }

        const S = await app.api.createSubmission({
            tag: `${t}s`, context: t, submitter: `${t}au`, title: `Workflow ${t}`,
            participants: [{username: `${t}se`, role: 'sectionEditor', ...(isOps ? {} : {recommendOnly: true})}],
            ...(isOps ? {} : {decisions: ['sendExternalReview'], reviewRounds: [{}]}),
            ...(app.name === 'ojs' ? {jats: {file: 'article.xml'}} : {}),
        });
        result.seed = {id: S.submissionId, stageId: S.stageId};

        const openPub = async (label) => {
            await page.goto(app.url(`/index.php/${t}/en/dashboard/editorial?workflowSubmissionId=${S.submissionId}`));
            await idle(page);
            await sleep(1500);
            const nav = page.getByRole('dialog').last().getByRole('navigation');
            const pubGroup = nav.getByRole('link', {name: isOps ? 'Preprint' : 'Publication', exact: true}).first();
            const target = nav.getByRole('link', {name: label, exact: true}).first();
            for (let i = 0; i < 3 && !(await target.isVisible().catch(() => false)); i++) {
                await pubGroup.click().catch(() => {});
                await sleep(1500);
            }
            await target.click();
        };

        if (want('publication') || want('jats') || want('bodytext')) {
            await signIn(page, 'admin', {contextPath: t});
            if (want('publication')) {
                await openPub('Contributors');
                await take('publication-contributors');
            }
            if (app.name === 'ojs' && want('jats')) {
                await openPub('JATS XML');
                await take('publication-jats');
            }
            if (app.name === 'ojs' && want('bodytext') && (app.line || 'main') === 'main') {
                await openPub('Body Text');
                await take('publication-bodytext');
                // Export › Preview: PDF replaces the editor with the preview panel (its own h2).
                if (want('pdfpreview')) {
                    const dlg = page.getByRole('dialog').last();
                    await dlg.locator('sciflow-editor').click().catch(() => {});
                    await page.keyboard.type('A paragraph of body text.');
                    await sleep(800);
                    await dlg.getByRole('button', {name: 'Export', exact: true}).click();
                    await page.getByRole('menuitem', {name: 'Preview: PDF', exact: true}).click();
                    await take('publication-bodytext-pdfpreview');
                }
            }
            await page.context().clearCookies();
        }

        if (!isOps && want('recommend')) {
            await signIn(page, `${t}se`, {contextPath: t});
            await page.goto(app.url(`/index.php/${t}/en/dashboard/editorial?workflowSubmissionId=${S.submissionId}`));
            await take('recommend-only-review');
        }
    } catch (e) {
        result.error = String(e.message || e).slice(0, 500);
        await shot(page, `error-${app.name}`).catch(() => {});
    } finally {
        record(`result-${app.name}`, result);
        await close();
    }
});
