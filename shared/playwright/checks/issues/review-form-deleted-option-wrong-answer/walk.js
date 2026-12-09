// pkp/pkp-lib#13606 issue walk: after a response option is deleted from a "Radio buttons" or
// "Checkboxes" question of a review form, the editor's Review Details and the review's XML and PDF
// downloads show other options than the reviewer chose. Issue report:
// docs/issues/pkp-lib-13606-review-form-deleted-option-wrong-answer.md.
// On PKP's default test dataset (a dataset fleet, harness.md "Dataset fleets"), journal or press
// `publicknowledge`. The kit builds nothing: the review form is made on screen, as the Steps say.
// A preprint server has no review: not walked. Helpers: ./lib.js.
//
// MODE=steps (default), OJS submission 7 / OMP submission 16:
//   1-2  `dbarnes`: Settings › Workflow › "Review" › "Review Forms": "lv9d review form" with "lv9d
//        radio" (Radio buttons: lv9d Alpha, Beta, Gamma, Delta) and "lv9d checkboxes" (Checkboxes: lv9d
//        Red, Yellow, Green, Blue)
//   3    each item's "Edit": the option "lv9d Beta" / "lv9d Yellow" deleted, "Save"
//   4    the form's "Active" box, "OK"
//   5    the workflow: Aisla McCrae's [Al Zacharia's] row "Edit" › the form
//   6    the reviewer: accept, step 3, "lv9d Delta", "lv9d Green" and "lv9d Blue", (OJS) "Accept
//        Submission", submit
//   7    `dbarnes`: "Read Review" on Paul Hudson's [Adela Gallego's] free-form review, "Download Review
//        Form" › "Editor Form Shows All Review Sections (PDF)" (the XML entries need the install's
//        temporary files folder, which the first review PDF makes: U27 A49)
//   8    "Read Review" on the form review: what Review Details shows under each question
//   9    "Download Review Form" › "Editor Form Shows All Review Sections (XML)"
//   10   the same menu's "Editor Form Shows All Review Sections (PDF)" (a step on 3.5 only; on main
//        the entry is pressed too and its answer recorded: it fails there for another reason, U27 A55)
// MODE=nb, the neighbour alone (fix in and out): the same steps with no option deleted from the two
//   questions, and a third, "lv9d drop-down" (Drop-down box: lv9d One … Four) with "lv9d Two" deleted;
//   the reviewer also chooses "lv9d Four".
// Every step records the state it finds and never throws on the state a fix brings. After the
// downloads the stored options and responses are read from the database (evidence, not a step).
//
// Reset first:  npm run fleet-prep -- --feature <feature> --dataset <n> --reset
// Run (main):   bin/app-lock.sh shared ojs,omp -- env PROBE_FEATURE=<feature> PROBE_AGENT=<id> \
//                 node bin/probe.js all shared/playwright/checks/issues/review-form-deleted-option-wrong-answer/walk.js
// Run (3.5):    PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 in front, with the 3.5 fleet's feature.
// Fix trial:    PROBE_RUN=fix (steps), PROBE_RUN=nb-in / nb-out with MODE=nb.
// Facts: .reports/<feature>/<id>/lv9d-facts-<mode>[-<run>]-<app>.json; downloads lv9d-dl-<label>[-<run>]-<app>.<ext>
// (a PDF's first page is kept beside it as <file>.png: which options the PDF marks is drawn, not text)
const {forEachApp, launch, signIn, screen, shot, record, idle, serverLog, sql} = require('../../../probe');
const L = require('./lib.js');

const MODE = process.env.MODE || 'steps';
const NB = MODE === 'nb';
const FORM = 'lv9d review form';
const RADIO = {question: 'lv9d radio', type: 'Radio buttons (you can only choose one)', options: ['lv9d Alpha', 'lv9d Beta', 'lv9d Gamma', 'lv9d Delta']};
const BOXES = {question: 'lv9d checkboxes', type: 'Checkboxes (you can choose one or more)', options: ['lv9d Red', 'lv9d Yellow', 'lv9d Green', 'lv9d Blue']};
const DROP = {question: 'lv9d drop-down', type: 'Drop-down box', options: ['lv9d One', 'lv9d Two', 'lv9d Three', 'lv9d Four']};
const ITEMS = NB ? [RADIO, BOXES, DROP] : [RADIO, BOXES];
const DELETIONS = NB ? [{question: DROP.question, option: 'lv9d Two'}]
    : [{question: RADIO.question, option: 'lv9d Beta'}, {question: BOXES.question, option: 'lv9d Yellow'}];
const ANSWERS = [
    {question: RADIO.question, kind: 'radio', choose: 'lv9d Delta'},
    {question: BOXES.question, kind: 'checkboxes', choose: ['lv9d Green', 'lv9d Blue']},
    ...(NB ? [{question: DROP.question, kind: 'drop', choose: 'lv9d Four'}] : []),
];
const QUESTIONS = ITEMS.map((i) => i.question);

/** The `custom-meta` values of an exported review, by question. */
function xmlAnswers(xml) {
    const out = {};
    for (const q of QUESTIONS) {
        const m = new RegExp(`<meta-name>${q}</meta-name>\\s*<meta-value>([^<]*)</meta-value>|<meta-name>${q}</meta-name>\\s*<meta-value\\s*/>`).exec(String(xml || ''));
        out[q] = m ? (m[1] || '') : null;
    }
    return out;
}

forEachApp(async (app) => {
    const c = L.CASES[app.name];
    if (!c) { console.log(`[lv9d ${app.name}] no review: not walked`); return; }
    const o = {app: app.name, line: app.line || 'main', mode: MODE, submission: c.id};
    const {page, close} = await launch(app);
    const log = serverLog(app);
    const snap = async (label) => {
        const s = await screen(page).catch((e) => ({error: L.flat(e.message)}));
        record(label, s); await shot(page, label).catch(() => {});
        return s;
    };
    const step = async (key, fn) => {
        try { o[key] = await fn(); } catch (e) {
            o[key] = {threw: L.flat(e.message, 400)};
            await snap(`lv9d-${MODE}-${key}-threw`);
        }
        console.log(`[lv9d ${app.name} ${MODE}] ${key}`, JSON.stringify(o[key]).slice(0, 3000));
        return o[key];
    };
    const pdfs = L.pdfTextReader(app);
    try {
        await signIn(page, 'dbarnes');
        await step('form', async () => L.createReviewForm(page, app, {title: FORM, items: ITEMS}));                                // 1-2
        for (const d of DELETIONS) {                                                                                               // 3
            await step(`deleted-${d.question.replace(/\W+/g, '-')}`, async () => {
                const r = await L.deleteOption(page, app, {...d, onOpen: () => snap(`lv9d-${MODE}-item-open-${d.question.replace(/\W+/g, '-')}`)});
                await snap(`lv9d-${MODE}-deleted-${d.question.replace(/\W+/g, '-')}`);
                return r;
            });
        }
        await step('active', async () => L.activateReviewForm(page, app, FORM));                                                   // 4
        await step('given', async () => L.giveReviewForm(page, app, c.id, c.reviewer.name, FORM));                                 // 5
        await step('review', async () => {                                                                                         // 6
            await signIn(page, c.reviewer.username);
            const r = await L.openStep3(page, app, c.id);
            await snap(`lv9d-${MODE}-step3`);
            Object.assign(r, await L.answerAll(page, app, {answers: ANSWERS, recommendation: 'Accept Submission'}));
            await snap(`lv9d-${MODE}-submitted`);
            return r;
        });
        await step('tempFolder', async () => {                                                                                    // 7
            await signIn(page, 'dbarnes');
            await L.openWorkflow(page, app, c.id);
            const r = await L.openReviewDetails(page, c.control.name);
            r.download = await L.download(page, app, 'editorPdf', `${MODE}-control-editorPdf`, {log});
            r.ok = await L.pressErrorOk(page);
            await L.closeOpenMenu(page);
            await L.closeReviewDetails(page);
            return r;
        });
        await step('details', async () => {                                                                                       // 8
            await L.openWorkflow(page, app, c.id);
            const r = await L.openReviewDetails(page, c.reviewer.name);
            await snap(`lv9d-${MODE}-review-details`);
            r.shown = await L.answersShown(page, QUESTIONS);
            return r;
        });
        await step('editorXml', async () => {                                                                                     // 9
            const r = await L.download(page, app, 'editorXml', `${MODE}-editorXml`, {log});
            await snap(`lv9d-${MODE}-editorXml`);
            r.answers = xmlAnswers(r.xml);
            r.ok = await L.pressErrorOk(page);
            await L.closeOpenMenu(page);
            return r;
        });
        await step('editorPdf', async () => {                                                                                     // 10
            const r = await L.download(page, app, 'editorPdf', `${MODE}-editorPdf`, {log, pdfReader: pdfs.read});
            await snap(`lv9d-${MODE}-editorPdf`);
            r.ok = await L.pressErrorOk(page);
            await L.closeOpenMenu(page);
            return r;
        });
        await L.closeReviewDetails(page);
        await step('stored', async () => {
            const rows = sql(app, `SELECT e.element_type,
                    COALESCE((SELECT string_agg(x.locale || '=' || x.setting_value, ' ; ' ORDER BY x.locale) FROM review_form_element_settings x
                        WHERE x.review_form_element_id = e.review_form_element_id AND x.setting_name = 'possibleResponses'), '(no possibleResponses)'),
                    COALESCE((SELECT string_agg(r.review_id || ':' || COALESCE(r.response_type, 'null') || '=' || COALESCE(r.response_value, 'null'), ';')
                        FROM review_form_responses r WHERE r.review_form_element_id = e.review_form_element_id), '(no response)')
                FROM review_form_elements e JOIN review_form_settings fs ON fs.review_form_id = e.review_form_id
                    AND fs.setting_name = 'title' AND fs.setting_value = '${FORM}'
                ORDER BY e.seq`);
            return {rows: String(rows).split('\n').filter(Boolean)};
        });
    } finally {
        await pdfs.close();
        record(`lv9d-facts-${MODE}`, o);
        await idle(page).catch(() => {});
        await close();
    }
});
