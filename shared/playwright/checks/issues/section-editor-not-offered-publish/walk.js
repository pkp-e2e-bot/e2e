// Issue report walk for pkp/pkp-lib#13808 (docs/issues/pkp-lib-13808-section-editor-not-offered-publish.md):
// a section editor (series editor, moderator) assigned to a submission without "recommend only" is
// not offered "Schedule For Publication" / "Publish" / "Post", "Unpublish" / "Unpost" or
// "Create New Version". Takes the report's Steps through the screens on PKP's default test dataset
// (a dataset fleet, harness.md "Dataset fleets"), as its own users; the kit builds nothing.
//
// MODE=walk (default), the Steps:
//   the control first: dbarnes (Journal editor / Press editor; a manager on the preprint server) opens
//     the unpublished submission (OJS 5, OMP 1, OPS 1) and the published one (OJS 17, OPS 2),
//     "Title & Abstract", and the top-right buttons and the Publication menu are read;
//   dbuskins (Section editor / Series editor / Moderator, assigned to them, not "recommend only")
//     opens the unpublished one; on OJS and OPS presses the Production stage's
//     "Schedule For Publication" ("Post the preprint"); "Title & Abstract"; the same places are read;
//     then the published one. Whatever is offered is pressed through (with the fix in: publish,
//     "Create New Version" on what was just published, "Unpublish" on the published one), each
//     state recorded, nothing thrown.
// MODE=nb (the fix's neighbour check, alone): who must stay without the buttons, and who keeps them:
//   minoue assigned "recommend only" (OJS 2, OMP 6; on OPS dbarnes first ticks the box on Stephanie
//   Berardo's assignment on preprint 1 and sberardo reads); gcox, Layout Editor (OJS 5, OMP 4); the
//   author on their own submission (ddiouf OJS 5, aclark OMP 1, ccorino OPS 1); rvaca, a manager
//   (the unpublished one); and an editor whose assignment dbarnes takes "Allow this person to make
//   changes to the publication" from (sberardo OJS 6, dbuskins OMP 1 and OPS 1), who presses the
//   publish button when one is offered.
//
// Reset first: npm run fleet-prep -- --feature issues-lv1208d --dataset 3 --reset
// Run (main):  PROBE_FEATURE=issues-lv1208d PROBE_AGENT=lv1208d node bin/probe.js all shared/playwright/checks/issues/section-editor-not-offered-publish/walk.js
// Run (3.5):   PKP_E2E_LINE=stable-3_5_0 npm run fleet-prep -- --feature issues-lv1208d-3_5 --dataset 3 --reset
//              PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lv1208d-3_5 PROBE_AGENT=lv1208d node bin/probe.js all shared/playwright/checks/issues/section-editor-not-offered-publish/walk.js
// Fix trial:   node bin/try-fix.js apply shared/playwright/checks/issues/section-editor-not-offered-publish/fix.diff ojs omp ops;
//   reset; PROBE_RUN=fix …; reset; PROBE_RUN=nb-in MODE=nb …; revert; reset; PROBE_RUN=nb-out MODE=nb ….
// Facts: .reports/<feature>/lv1208d/se-<mode>-facts[-<run>]-<app>.json; screens se-<mode>-NN-<name>.
// No assertions: the script records, the reader judges.
const {forEachApp, launch, signIn, screen, record} = require('../../../probe');
const {pause, flat, openWorkflow, openStage, openEntry, readControls, stageButtons, pressStageShortcut, publish, unpublish, createVersion, setAssignmentBox} = require('./lib');

const MODE = process.env.MODE || 'walk';
if (!['walk', 'nb'].includes(MODE)) throw new Error(`MODE=${MODE}: walk or nb`);

const S = {
    ojs: {open: 5, published: 17, recommend: ['minoue', 2], assistant: ['gcox', 5], author: ['ddiouf', 5], noEdit: ['sberardo', 'Stephanie Berardo', 6, 'Production']},
    omp: {open: 1, published: null, recommend: ['minoue', 6], assistant: ['gcox', 4], author: ['aclark', 1], noEdit: ['dbuskins', 'David Buskins', 1, 'Copyediting']},
    ops: {open: 1, published: 2, recommend: ['sberardo', 1], assistant: null, author: ['ccorino', 1], noEdit: ['dbuskins', 'David Buskins', 1, 'Production']},
};
const PUBLISH = /^(Schedule For Publication|Publish|Post)$/;
const UNPUBLISH = /^(Unpublish|Unpost)$/;

forEachApp(async (app) => {
    if (!app.dataset) throw new Error('walk.js runs on a dataset fleet only (fleet-prep --dataset n)');
    const s = S[app.name];
    const tag = `se-${MODE}`;
    const facts = {line: app.line, dataset: app.dataset, mode: MODE};
    const fact = (k, v) => { facts[k] = v; console.log(`[${app.name}] ${k}: ${JSON.stringify(v).slice(0, 1200)}`); };
    const {page, close} = await launch(app);
    // Every request the app refused or failed while a role acted, as the browser saw it.
    let refused = [];
    page.on('response', (r) => {
        if (r.status() >= 400 && /\/api\/v1\/|\$\$\$call\$\$\$/.test(r.url())) {
            refused.push({method: r.request().headers()['x-http-method-override'] || r.request().method(), path: new URL(r.url()).pathname.replace(/^.*\/index\.php/, ''), status: r.status()});
        }
    });
    const drain = () => { const x = refused; refused = []; return x; };
    let n = 0;
    const snap = async (name) => {
        const sc = await screen(page);
        record(`${tag}-${String(++n).padStart(2, '0')}-${name}`, sc);
        return sc;
    };
    /** Open `sid` and its "Title & Abstract" as the signed-in user; read what the page offers. */
    async function read(who, sid, view = 'editorial') {
        const out = {who, sid, pageStatus: await openWorkflow(page, app, sid, view)};
        out.titleAbstract = await openEntry(page, 'Title & Abstract');
        Object.assign(out, await readControls(page));
        out.refused = drain();
        await snap(`${who}-${sid}-title-abstract`);
        return out;
    }
    const offers = (r, re) => (r.rightButtons || []).some((b) => re.test(b));
    try {
        if (MODE === 'walk') {
            await signIn(page, 'dbarnes', {contextPath: app.contextPath});
            fact('controlUnpublished', await read('dbarnes', s.open));
            if (s.published) fact('controlPublished', await read('dbarnes', s.published));

            await signIn(page, 'dbuskins', {contextPath: app.contextPath});
            if (app.name !== 'omp') {
                await openWorkflow(page, app, s.open);
                fact('productionOpened', await openStage(page, 'Production'));
                fact('stageButtons', await stageButtons(page));
                await snap(`dbuskins-${s.open}-production`);
                fact('shortcut', await pressStageShortcut(page));
                fact('afterShortcut', await readControls(page));
                await snap(`dbuskins-${s.open}-after-shortcut`);
            }
            const unpublished = await read('dbuskins', s.open);
            fact('unpublished', unpublished);
            if (offers(unpublished, PUBLISH)) {
                // Only with the fix in: the button is there, so it is pressed through.
                const p = await publish(page).catch((e) => ({err: flat(e.message, 300)}));
                p.refused = drain();
                fact('publish', p);
                await snap(`dbuskins-${s.open}-after-publish`);
                const after = await read('dbuskins', s.open);
                fact('afterPublish', after);
                if (after.createNewVersion) {
                    const v = await createVersion(page).catch((e) => ({err: flat(e.message, 300)}));
                    v.refused = drain();
                    fact('createVersion', v);
                    fact('afterCreateVersion', await readControls(page));
                    await snap(`dbuskins-${s.open}-after-create-version`);
                }
            }
            if (s.published) {
                const published = await read('dbuskins', s.published);
                fact('published', published);
                if (offers(published, UNPUBLISH)) {
                    const u = {status: await unpublish(page).catch((e) => flat(e.message, 300))};
                    u.refused = drain();
                    fact('unpublish', u);
                    fact('afterUnpublish', await read('dbuskins', s.published));
                }
            }
        } else {
            await signIn(page, 'dbarnes', {contextPath: app.contextPath});
            if (app.name === 'ops') {
                // The dataset's preprint server has no "recommend only" assignment: made on screen.
                await openWorkflow(page, app, s.recommend[1]);
                await openStage(page, 'Production');
                fact('recommendOnlySet', await setAssignmentBox(page, 'Stephanie Berardo', 'recommendOnly', true).catch((e) => ({err: flat(e.message, 300)})));
                await snap('dbarnes-recommend-only-set');
            }
            const [neUser, neName, neSid, neStage] = s.noEdit;
            await openWorkflow(page, app, neSid);
            fact('noEditStageOpened', await openStage(page, neStage));
            fact('noEditSet', await setAssignmentBox(page, neName, 'canChangeMetadata', false).catch((e) => ({err: flat(e.message, 300)})));
            await snap('dbarnes-no-edit-set');
            drain();

            await signIn(page, s.recommend[0], {contextPath: app.contextPath});
            fact('recommendOnly', await read(s.recommend[0], s.recommend[1]));
            if (s.assistant) {
                await signIn(page, s.assistant[0], {contextPath: app.contextPath});
                fact('assistant', await read(s.assistant[0], s.assistant[1]));
            }
            await signIn(page, s.author[0], {contextPath: app.contextPath});
            fact('author', await read(s.author[0], s.author[1], 'mySubmissions'));
            await signIn(page, 'rvaca', {contextPath: app.contextPath});
            fact('manager', await read('rvaca', s.open));

            await signIn(page, neUser, {contextPath: app.contextPath});
            const ne = await read(neUser, neSid);
            fact('noEdit', ne);
            if (offers(ne, PUBLISH)) {
                const p = await publish(page).catch((e) => ({err: flat(e.message, 300)}));
                p.refused = drain();
                fact('noEditPublish', p);
                await snap(`${neUser}-${neSid}-after-publish-press`);
                await pause(500);
                fact('noEditAfter', await read(neUser, neSid));
            }
        }
    } finally {
        record(`${tag}-facts`, facts);
        await close();
    }
});
