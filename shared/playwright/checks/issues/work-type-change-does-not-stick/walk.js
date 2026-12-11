// pkp-lib#12387 (docs/issues/pkp-lib-12387-work-type-change-does-not-stick.md): on a press
// upgraded from OMP 3.2.0 data, an editor's change of a book's work type in the workflow header
// does not stick. OMP only.
//
// Precondition (prepare.sh beside this file, under bin/app-lock.sh shared omp): `prepare.sh build`
// once, then `[PKP_E2E_LINE=stable-3_5_0] prepare.sh load 2` before each walk: PKP's OMP
// `stable-3_2_0` dataset upgraded by stable-3_4_0, then by the line walked.
//
//   PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js omp shared/playwright/checks/issues/work-type-change-does-not-stick/walk.js
//   WALK_MODE=neighbour …   the neighbour check alone, on PKP's default stable-3_5_0 dataset loaded
//                           and upgraded by the line (PKP_E2E_DATASET_BRANCH=stable-3_5_0 npm run
//                           reset:omp -- --dataset 2): every book keeps the work type the dataset
//                           held, and a change on "The West and Beyond" sticks. No Step is walked.
const fs = require('fs');
const path = require('path');
const {forEachApp, launch, signIn, record, sql} = require('../../../probe');
const L = require('./lib.js');

const MODE = process.env.WALK_MODE || 'steps';
const WEST = {id: 2, title: 'The West and Beyond: New Perspectives on an Imagined Region'};
const ABCS = {id: 1, title: 'The ABCs of Human Survival: A Paradigm for Global Citizenship'};

/** The work_type column of every submission in a pgsql dump (the neighbour's before-side). */
function dumpWorkTypes(file) {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    const i = lines.findIndex((l) => /^COPY public\.submissions \(/.test(l));
    const cols = lines[i].replace(/^.*\(|\).*$/g, '').split(', ');
    const out = {};
    for (const l of lines.slice(i + 1)) {
        if (l === '\\.') break;
        const v = l.split('\t');
        out[v[cols.indexOf('submission_id')]] = v[cols.indexOf('work_type')];
    }
    return out;
}

forEachApp(async (app) => {
    if (app.name !== 'omp') return;
    const facts = {mode: MODE, line: app.line};
    const fact = (k, v) => { facts[k] = v; record('facts', {[k]: v}, {merge: true}); console.log(`[${app.name}] ${k}: ${JSON.stringify(v).slice(0, 700)}`); };
    const guard = async (label, fn) => { try { return await fn(); } catch (e) { fact(`ERROR ${label}`, String(e.stack || e).slice(0, 1200)); return null; } };
    const stored = (id) => ({
        column: sql(app, `select work_type from submissions where submission_id=${id}`),
        setting: sql(app, `select setting_value from submission_settings where submission_id=${id} and setting_name='workType'`) || null,
    });
    fact('version', sql(app, "select major||'.'||minor||'.'||revision||'.'||build from versions where current=1 and product='omp'"));
    fact('settingRows', sql(app, "select count(*) from submission_settings where setting_name='workType'"));

    const {page, close} = await launch(app);
    const saves = L.watchSubmissionSaves(page);
    try {
        await signIn(page, 'dbarnes', {contextPath: app.contextPath});
        if (MODE === 'steps') {
            for (const [book, to] of [[WEST, 'Monograph'], [ABCS, 'Edited Volume']]) {
                await guard(`book ${book.id}`, async () => {
                    fact(`book${book.id}.storedBefore`, stored(book.id));
                    fact(`book${book.id}.open`, await L.openBook(page, app, book.id, book.title));
                    fact(`book${book.id}.choose`, await L.chooseWorkType(page, saves, to, `book${book.id}-chosen`));
                    fact(`book${book.id}.afterReload`, await L.reloadAndRead(page, `book${book.id}-reloaded`));
                    fact(`book${book.id}.storedAfter`, stored(book.id));
                });
            }
        } else if (MODE === 'neighbour') {
            const dump = path.join(__dirname, '../../../../../checkouts/datasets/omp/stable-3_5_0/pgsql/database.sql');
            const before = dumpWorkTypes(dump);
            const after = Object.fromEntries(sql(app, 'select submission_id, work_type from submissions order by 1').split('\n').map((l) => l.split('|')));
            fact('nb.workTypesChanged', Object.keys(before).filter((id) => before[id] !== after[id]).map((id) => ({id, dataset: before[id], upgraded: after[id]})));
            await guard('nb book 2', async () => {
                fact('nb.book2.storedBefore', stored(WEST.id));
                fact('nb.book2.open', await L.openBook(page, app, WEST.id, WEST.title));
                fact('nb.book2.choose', await L.chooseWorkType(page, saves, 'Monograph', 'nb-book2-chosen'));
                fact('nb.book2.afterReload', await L.reloadAndRead(page, 'nb-book2-reloaded'));
                fact('nb.book2.storedAfter', stored(WEST.id));
            });
        }
    } finally {
        record('facts', facts, {merge: true});
        await close();
    }
});
