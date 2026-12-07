// Kept walk of docs/issues/2026-10-19-pkp-lib-13512.md (spec U11 A11): a manager's refused
// replacement picture deletes a highlight's old picture. It takes the report's Steps through the
// screens on PKP's default test dataset as the manager `rvaca`, records each screen with screen()
// and what the "Image" box, the highlights folder and the stored image hold after each step, and
// asserts nothing, so it runs unchanged at the tips and with a fix applied.
//
//   npm run fleet-prep -- --feature <f> --dataset <n> --reset                 # every walk changes the dataset
//   PROBE_FEATURE=<f> PROBE_AGENT=<id> [PROBE_RUN=<run>] [HL_MODE=steps|nonimage|bmp|nb] \
//     node bin/probe.js <ojs|omp|ops|all> shared/playwright/checks/sync/pkp-lib-13512/highlight.js
//   PKP_E2E_LINE=stable-3_5_0 … the same on the 3.5 line's dataset fleet.
//
// Modes:
//   steps (default)  The Steps: "Add Highlight" with photo.png, "Edit", "Remove", photo.jpg (the
//                    picture of photo2.png under a .jpg name), "Save"; the panel closed and reopened
//                    without a reload; reopened after a reload; the home page's slide. Then the
//                    control: "Edit", photo2.png under its own name, "Save".
//   nonimage         Step 4 with a file that is not a picture (notes.pdf, then notes.txt) chosen with
//                    "Upload File" and saved; then the panel after a reload and the home page.
//   bmp              Step 4 with photo.bmp, a real BMP picture (a type the app does not store).
//   nb               The neighbour a fix must leave alone (run alone, on a fresh reset): a highlight
//                    added with photo.png, its picture replaced by photo2.png (stored and shown), then
//                    "Remove" and "Save" (the picture deleted, the slide text-only: Rule 10).
//
// Reads fixed when (steps): step 4's save answers 400 with the message under the picture on one
// line, the highlights folder still holds the photo.png file, the stored image keeps its uploadName,
// and steps 5 to 7 show photo.png. At the tips: the folder is empty after step 4, the stored image is
// {"temporaryFileId":N}, and the slide's <img> ends "highlights/?". The nb mode reads the same with
// the fix in and out.
//
// Records: hl-<mode>[-<PROBE_RUN>]-<app>.json; screenshots hl-<mode>-<step>-<app>.png.
const fs = require('fs');
const {forEachApp, launch, signIn, idle, screen, shot, record, sql, serverLog} = require('../../../probe');
const L = require('./lib');

const MODE = process.env.HL_MODE || 'steps';
const TITLE = 'Spring issue u11ir7b';

forEachApp(async (app) => {
    const F = L.files();
    const {table, id} = app.contextTables;
    const cid = Number(sql(app, `select ${id} from ${table} where path = '${app.contextPath}'`).trim());
    const dir = L.highlightsDir(app, cid);
    const ls = () => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : 'no folder');
    const hlId = () => Number(sql(app, `select h.highlight_id from highlights h join highlight_settings s on s.highlight_id = h.highlight_id where h.context_id = ${cid} and s.setting_name = 'title' and s.setting_value like '%${TITLE}%' order by 1 desc limit 1`).trim()) || null;
    const stored = (hid) => (hid ? sql(app, `select setting_value from highlight_settings where highlight_id = ${hid} and setting_name = 'image'`).trim() : null);
    const log = serverLog(app, {match: /error|exception|fatal|warning|deprecated|\[5\d\d\]/i});
    const facts = {app: app.name, line: app.line || 'main', mode: MODE, contextId: cid, highlightsBefore: sql(app, `select count(*) from highlights where context_id = ${cid}`).trim(), steps: {}};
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
        out.files = ls();
        out.storedImage = stored(hlId());
        out.serverLog = log.since(from, {only: `/${app.contextPath}/`});
        await shot(page, `hl-${MODE}-${name}`).catch(() => {});
        record(`hl-${MODE}`, facts);
    };

    const {page, close} = await launch(app);
    page.on('dialog', (d) => d.accept().catch(() => {}));
    try {
        // Step 1.
        await step('1-sign-in', async () => {
            await signIn(page, 'rvaca', {contextPath: app.contextPath});
            return {url: page.url()};
        });

        // Steps 2-3: add the highlight with photo.png.
        await step('3-add', async () => {
            const out = {list: await L.openHighlights(page, app)};
            await page.locator('.highlightsListPanel').getByRole('button', {name: 'Add Highlight', exact: true}).click();
            const d = L.panel(page, 'Add Highlight');
            await d.getByRole('button', {name: 'Save', exact: true}).waitFor({timeout: L.T});
            await L.rich(page, d, 'highlight-title-control-en', TITLE);
            await L.rich(page, d, 'highlight-description-control-en', 'Read the spring issue.');
            await d.locator('#highlight-url-control').fill('https://example.org/');
            await d.locator('#highlight-urlText-control-en').fill('Read');
            out.upload = await L.uploadImage(page, d, F['photo.png']);
            await L.imageField(d).locator('input.pkpFormField--uploadImage__altTextInput').fill('Spring cover');
            out.save = await L.save(page, d);
            return out;
        });
        await step('3-home', async () => L.readSlides(page, app));

        if (MODE === 'steps') {
            // Step 4: replace the picture with photo.jpg.
            let d;
            await step('4-replace-jpg', async () => {
                await L.openHighlights(page, app);
                d = await L.editRow(page, TITLE);
                const out = {opened: await L.readImageField(d)};
                const remove = L.imageField(d).getByRole('button', {name: 'Remove', exact: true});
                if (await remove.isVisible().catch(() => false)) await remove.click();
                await L.pause(400);
                out.upload = await L.uploadImage(page, d, F['photo.jpg']);
                out.save = await L.save(page, d);
                out.after = await L.readImageField(d);
                out.summary = L.flat(await d.locator('.pkpFormErrors').innerText().catch(() => null));
                return out;
            });

            // Step 5: close the panel and reopen it without a reload.
            await step('5-reopen-no-reload', async () => {
                const out = {close: await L.closePanel(page, d)};
                d = await L.editRow(page, TITLE);
                out.field = await L.readImageField(d);
                return out;
            });

            // Step 6: close, reload, reopen.
            await step('6-reopen-after-reload', async () => {
                const out = {close: await L.closePanel(page, d)};
                out.list = await L.openHighlights(page, app);
                d = await L.editRow(page, TITLE);
                out.field = await L.readImageField(d);
                return out;
            });

            // Step 7: the home page.
            await step('7-home', async () => L.readSlides(page, app));

            // Control: photo2.png under its own name.
            await step('control-photo2', async () => {
                await L.openHighlights(page, app);
                d = await L.editRow(page, TITLE);
                const remove = L.imageField(d).getByRole('button', {name: 'Remove', exact: true});
                if (await remove.isVisible().catch(() => false)) await remove.click();
                await L.pause(400);
                const out = {upload: await L.uploadImage(page, d, F['photo2.png'])};
                out.save = await L.save(page, d);
                return out;
            });
            await step('control-home', async () => L.readSlides(page, app));
        } else if (MODE === 'bmp') {
            // Step 4 with a real picture of a type the app does not store (a BMP), as in the Steps.
            let d;
            await step('4-replace-bmp', async () => {
                await L.openHighlights(page, app);
                d = await L.editRow(page, TITLE);
                const remove = L.imageField(d).getByRole('button', {name: 'Remove', exact: true});
                if (await remove.isVisible().catch(() => false)) await remove.click();
                await L.pause(400);
                const out = {upload: await L.uploadImage(page, d, F['photo.bmp'], {timeout: 8000})};
                out.save = await L.save(page, d);
                out.after = await L.readImageField(d);
                return out;
            });
            await step('7-home', async () => L.readSlides(page, app));
        } else if (MODE === 'nonimage') {
            // Step 4 with a file that is not a picture, chosen with "Upload File" (no "Remove"), then
            // "Save"; notes.pdf, then notes.txt; then the panel after a reload and the home page.
            let d;
            for (const name of ['notes.pdf', 'notes.txt']) {
                await step(`4-replace-${name.replace('.', '-')}`, async () => {
                    await L.openHighlights(page, app);
                    d = await L.editRow(page, TITLE);
                    const out = {opened: await L.readImageField(d)};
                    out.upload = await L.uploadImage(page, d, F[name], {timeout: 8000});
                    await L.pause(800);
                    out.box = await L.readImageField(d);
                    out.boxText = L.flat(await L.imageField(d).innerText().catch(() => null));
                    out.save = await L.save(page, d);
                    out.after = await L.readImageField(d);
                    await L.closePanel(page, d);
                    return out;
                });
            }
            await step('6-reopen-after-reload', async () => {
                const out = {list: await L.openHighlights(page, app)};
                d = await L.editRow(page, TITLE);
                out.field = await L.readImageField(d);
                return out;
            });
            await step('7-home', async () => L.readSlides(page, app));
        } else {
            // Neighbour: a picture the app accepts replaces the old one; "Remove" deletes it.
            let d;
            await step('nb-replace-png', async () => {
                await L.openHighlights(page, app);
                d = await L.editRow(page, TITLE);
                const remove = L.imageField(d).getByRole('button', {name: 'Remove', exact: true});
                if (await remove.isVisible().catch(() => false)) await remove.click();
                await L.pause(400);
                const out = {upload: await L.uploadImage(page, d, F['photo2.png'])};
                out.save = await L.save(page, d);
                return out;
            });
            await step('nb-replace-home', async () => L.readSlides(page, app));
            await step('nb-remove', async () => {
                await L.openHighlights(page, app);
                d = await L.editRow(page, TITLE);
                const out = {opened: await L.readImageField(d)};
                await L.imageField(d).getByRole('button', {name: 'Remove', exact: true}).click();
                await L.pause(400);
                out.save = await L.save(page, d);
                return out;
            });
            await step('nb-remove-home', async () => L.readSlides(page, app));
        }
    } finally {
        record(`hl-${MODE}`, facts);
        await close();
    }
});
