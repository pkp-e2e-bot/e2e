// Kept walk of docs/issues/2026-10-19-pkp-lib-13512-category-picture-no-extension.md (spec U16 A25): a manager's
// category picture is stored as a file with no extension. It takes the report's Steps through the screens on PKP's
// default test dataset as the manager `rvaca`, records each screen with screen() and what the stored image, the
// public folder, the "Edit Category" preview, the category page and the full-size address show, and asserts
// nothing, so it runs unchanged at the tips and with a fix applied.
//
//   npm run fleet-prep -- --feature <f> --dataset <n> --reset                 # every walk changes the dataset
//   PROBE_FEATURE=<f> PROBE_AGENT=<id> [PROBE_RUN=<run>] [CAT_MODE=steps|nb] \
//     node bin/probe.js <ojs|omp|ops|all> shared/playwright/checks/sync/pkp-lib-13512/category.js
//   PKP_E2E_LINE=stable-3_5_0 … the same on the 3.5 line's dataset fleet (the older category form: the name opens
//   it, "Upload", "OK"; OPS 3.5's dataset calls the category "Social sciences").
//
// Modes:
//   steps (default)  The Steps: "Social Sciences" › "Edit", "Cover Image" photo.png, "Save"; then the stored
//                    image, the public folder, the "Edit Category" preview, the category page's picture and the
//                    full-size address, typed.
//   nb               The neighbour a fix must leave alone (main only, run alone on a fresh reset), on "Applied
//                    Science": the same kind of PNG named photo.jpg saved (accepted, not refused); "Edit",
//                    "Alternate text" changed only, "Save" (the stored file name unchanged); "Edit", "Remove",
//                    "Save" (the picture and its small copy deleted).
//
// Reads fixed when (steps): the stored uploadName is "<id>-category.png", the folder holds it beside
// "<id>-category-thumbnail.png", and the full-size address names filename="<id>-category.png". At the tips:
// uploadName "<id>-category", filename="<id>-category". nb reads the same with the fix in and out, but for the
// photo.jpg file's name (".png" added with the fix in).
//
// Records: cat-<mode>[-<PROBE_RUN>]-<app>.json; screenshots cat-<mode>-<step>-<app>.png.
const {forEachApp, launch, signIn, idle, screen, shot, record, sql, serverLog} = require('../../../probe');
const L = require('./category-lib');

const MODE = process.env.CAT_MODE || 'steps';

forEachApp(async (app) => {
    const line = app.line || 'main';
    const legacy = line !== 'main';
    const F = L.files();
    const {table, id} = app.contextTables;
    const cid = Number(sql(app, `select ${id} from ${table} where path = '${app.contextPath}'`).trim());
    const dir = legacy ? L.legacyCategoriesDir(app, cid) : L.contextPublicDir(app, cid);
    const log = serverLog(app);
    const facts = {app: app.name, line, mode: MODE, contextId: cid, publicDir: dir.replace(app.root + '/', ''), steps: {}};
    const {page, close} = await launch(app);
    page.on('dialog', (d) => d.accept().catch(() => {}));
    const step = async (name, fn) => {
        const from = log.mark();
        const out = (facts.steps[name] = {});
        try {
            Object.assign(out, await fn());
        } catch (e) {
            out.error = L.flat(e.message);
        }
        try {
            out.screen = await screen(page);
        } catch (e) {
            out.screenError = L.flat(e.message);
        }
        await shot(page, `cat-${MODE}-${name.split(' ')[0]}`).catch(() => {});
        const errors = log.since(from);
        if (errors && errors.length) out.serverLog = errors;
        console.log(`[fact] ${app.name} ${name}: ${JSON.stringify({...out, screen: undefined}).slice(0, 1200)}`);
        return out;
    };
    const state = (cat) => ({stored: L.storedImage(app, cat.id), files: L.categoryFiles(dir, cat.id)});

    try {
        await step('1 sign in as rvaca', async () => {
            await signIn(page, 'rvaca');
            return {url: page.url()};
        });

        if (MODE === 'steps') {
            const cat = L.category(app, cid, 'Social Sciences');
            facts.category = cat;
            facts.before = state(cat);
            await step('2-4 Social Sciences: Edit, Cover Image photo.png, Save', async () => ({...(await L.putPicture(page, app, 'Social Sciences', F['photo.png'], {legacy})), ...state(cat)}));
            await step('5a the Edit Category preview', async () => ({preview: await L.readEditPreview(page, app, 'Social Sciences', {legacy})}));
            await step('5b the category page', async () => L.readCategoryPage(page, app, cat.path));
            await step('5c the full-size address, typed', async () => L.readFullSize(page, app, cat.id));
        } else if (MODE === 'nb') {
            if (legacy) throw new Error('nb runs on main only');
            const cat = L.category(app, cid, 'Applied Science');
            facts.category = cat;
            facts.before = state(cat);
            await step('nb1 Applied Science: Cover Image photo.jpg (a PNG), Save', async () => ({...(await L.putPicture(page, app, 'Applied Science', F['photo.jpg'], {legacy})), ...state(cat)}));
            await step('nb2 the full-size address, typed', async () => L.readFullSize(page, app, cat.id));
            await step('nb3 Edit, Alternate text only, Save', async () => ({...(await L.changeAltText(page, app, 'Applied Science', 'u16ir7g map')), ...state(cat)}));
            await step('nb4 Edit, Remove, Save', async () => ({...(await L.removePicture(page, app, 'Applied Science')), ...state(cat)}));
        } else {
            throw new Error(`unknown CAT_MODE ${MODE}`);
        }
    } catch (e) {
        facts.error = L.flat(e.stack || e, 2000);
    } finally {
        record(`cat-${MODE}`, facts);
        await close();
    }
});
