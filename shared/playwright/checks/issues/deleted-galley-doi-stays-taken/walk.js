// Kept walk of issue report docs/issues/pkp-lib-13592-deleted-galley-doi-stays-taken.md (pkp/pkp-lib#13592):
// a galley's (OMP: a publication format's) DOI stays taken after the galley is deleted, so it cannot be
// given to the galley that replaces it. PKP's default test dataset (docs/process/dataset.md), as `dbarnes`,
// on OJS submission 5, OMP book 4 and OPS preprint 1. The kit builds nothing. Mutates the dataset: reset the
// fleet before each run.
//
// WALK=steps (default), the report's Steps:
//   2 Settings › Distribution › "DOIs" › "Setup": prefix 10.1234, tick the galley / format kind, "Save"
//   3 the work's "Galleys" (OMP "Publication Formats"): add "PDF lr1209a" (a remote galley; a format by name)
//   4 "DOIs": expand the work, "Edit", type 10.1234/lr1209a into its "PDF lr1209a" row, "Save"
//   5 delete "PDF lr1209a"
//   6 add "PDF lr1209a" again
//   7 "DOIs": type 10.1234/lr1209a into the new row, "Save"
//   control: type 10.1234/lr1209a-2 into the same row, "Save"
// WALK=nb, the neighbour a fix must leave alone (main only): a DOI another version still uses stays.
//   On the published work (OJS 17, OMP 14, OPS 2): step 2; "DOIs": "Assign DOIs" on it; "Create New Version",
//   "Minor Revision" (the new version shares the DOIs); the new version's "PDF" deleted; read the published
//   version's "PDF" DOI (stored rows, the DOIs page). On OMP step 2 also ticks "Files", so the format's six
//   proof files get DOIs the new version shares too, and the read adds the published version's files' DOIs.
// Every step records what it finds (a control gone, a window left open) and never throws.
//
// Run (PROBE_RUN keeps each run's records apart: fix, nb-in, nb-out, r35):
//   npm run fleet-prep -- --feature issues-lr1209a --dataset 1 --reset
//   PROBE_FEATURE=issues-lr1209a PROBE_AGENT=lr1209a bin/app-lock.sh shared ojs,omp,ops -- \
//     node bin/probe.js all shared/playwright/checks/issues/deleted-galley-doi-stays-taken/walk.js
//   3.5: PKP_E2E_LINE=stable-3_5_0 in front of both, feature issues-lr1209a-3_5, PROBE_RUN=r35.
// Records: .reports/<feature>/lr1209a/walk-<mode>[-<run>]-<app>.json
const {forEachApp, launch, signIn, screen, shot, record, idle, sql} = require('../../../probe');
const {T, sleep, flat, stepper, createVersion, readVersionsWindow, openFormats} = require('./lib');

const WALK = process.env.WALK || 'steps';
const PREFIX = '10.1234';
const LABEL = 'PDF lr1209a';
const DOI = '10.1234/lr1209a';
const REMOTE_URL = 'https://example.org/lr1209a.pdf';

// The work of the Steps, the neighbour's published work, the galley kind's box, the DOIs-page row types.
const W = {
    ojs: {sid: 5, nbSid: 17, kind: /galleys/i, row: LABEL, nbRow: 'PDF', group: 'Publication'},
    omp: {sid: 4, nbSid: 14, kind: /^Publication Formats$/, row: `Format / ${LABEL}`, nbRow: 'PDF', group: 'Publication'},
    ops: {sid: 1, nbSid: 2, kind: /galleys/i, row: LABEL, nbRow: 'PDF', group: 'Preprint'},
};

forEachApp(async (app) => {
    if (!app.dataset) throw new Error('walk.js runs on a dataset fleet (fleet-prep --dataset n --reset)');
    const is35 = app.line === 'stable-3_5_0';
    if (WALK === 'nb' && is35) return console.log('nb runs on main only');
    const {expect} = require('@playwright/test');
    const {DoiSettings, DoisPage, recordNotices} = require('../../../pages/DoisPages.js');
    const {WorkflowPage} = require('../../../pages/WorkflowPage.js');
    const {GalleyManager} = require('../../../pages/GalleysPages.js');
    const w = W[app.name];
    const run = process.env.PROBE_RUN ? `-${process.env.PROBE_RUN}` : '';
    const name = `walk-${WALK}${run}`;
    const out = {app: app.name, line: app.line || 'main', walk: WALK, run: process.env.PROBE_RUN || null, steps: {}};

    // Reads for the record, never steps: the DOIs named lr1209a and who holds them; a work's representations.
    const repTable = app.name === 'omp' ? 'publication_formats' : 'publication_galleys';
    const repId = app.name === 'omp' ? 'publication_format_id' : 'galley_id';
    const repName = app.name === 'omp'
        ? `(select setting_value from publication_format_settings s where s.publication_format_id = r.publication_format_id and s.setting_name = 'name' and s.locale = 'en')`
        : 'r.label';
    const storedLr = () => sql(app, `select d.doi_id || '|' || d.doi || '|status:' || d.status || '|held by:' ||
            coalesce((select string_agg('${repTable} ' || r.${repId}, ',') from ${repTable} r where r.doi_id = d.doi_id), 'nothing')
            from dois d where d.doi like '${DOI}%' order by d.doi_id`).split('\n').filter(Boolean);
    const reps = (sid) => sql(app, `select p.publication_id || '|' || p.status || '|' || r.${repId} || '|' || coalesce(${repName}, '?') || '|doi:' ||
            coalesce(d.doi, '-') || '|doi_id:' || coalesce(r.doi_id::text, '-')
            from ${repTable} r join publications p on p.publication_id = r.publication_id left join dois d on d.doi_id = r.doi_id
            where p.submission_id = ${sid} order by p.publication_id, r.${repId}`).split('\n').filter(Boolean);
    // OMP: each version's format files and their DOIs ("pub|file:doi,…")
    const bookFiles = (sid) => app.name !== 'omp' ? null : sql(app, `select p.publication_id || '|' || string_agg(sf.submission_file_id || ':' || coalesce(d.doi, '-'), ',' order by sf.submission_file_id)
            from submission_files sf join publication_formats f on sf.assoc_type = 521 and sf.assoc_id = f.publication_format_id
            join publications p on p.publication_id = f.publication_id left join dois d on d.doi_id = sf.doi_id
            where p.submission_id = ${sid} group by p.publication_id order by p.publication_id`).split('\n').filter(Boolean);
    const currentPub = (sid) => Number(sql(app, `select current_publication_id from submissions where submission_id = ${sid}`));

    const {page, close} = await launch(app);
    await recordNotices(page);
    const {step} = stepper(app, page, name, out);
    const settings = new DoiSettings(page, app.contextPath);
    const dois = new DoisPage(page, app.contextPath);
    const frame = new WorkflowPage(page, app.contextPath, {labels: {publicationGroup: w.group}});
    const g = new GalleyManager(page, frame);

    /** The work's "Galleys" / "Publication Formats" page of version `pub`. */
    const openReps = async (sid, pub) => {
        await page.goto('about:blank');
        if (app.name === 'omp') return openFormats(page, app, sid, pub);
        const key = is35 ? 'publication_galleys' : `publication_${pub}_galleys`;
        await frame.gotoEditorial(sid, {menuKey: key});
        try {
            await g.expectLoaded();
        } catch (e) {
            const link = frame.menuLink('Galleys');
            if (!(await link.last().isVisible().catch(() => false))) await frame.publicationGroup().click();
            await link.last().click();
            await g.expectLoaded();
        }
        await idle(page);
        return g;
    };
    const repLabels = async (list) => app.name === 'omp'
        ? flat(await list.grid().innerText().catch(() => null), 500)
        : await g.labels().catch(() => null);
    const addRep = async (sid) => {
        const list = await openReps(sid, currentPub(sid));
        if (app.name === 'omp') {
            const win = await list.openAdd();
            await win.typeName(LABEL);
            await win.ok();
        } else {
            const win = await g.openCreate();
            await win.type(win.labelBox(), LABEL);
            await win.setRemote(true);
            await win.type(win.remoteUrlBox(), REMOTE_URL);
            await win.save();
        }
        await idle(page);
        await sleep(800);
        const after = await openReps(sid, currentPub(sid));
        return {onScreen: await repLabels(after), stored: reps(sid)};
    };
    const deleteRep = async (sid, pub, label) => {
        const list = await openReps(sid, pub);
        let question;
        if (app.name === 'omp') {
            const dlg = await list.openDelete(label);
            question = flat(await dlg.dialog().innerText());
            await dlg.ok();
        } else {
            const dlg = await g.openDelete(label);
            question = flat(await dlg.innerText());
            await g.confirmDelete();
        }
        await idle(page);
        await sleep(800);
        const after = await openReps(sid, pub);
        return {question, onScreen: await repLabels(after), stored: reps(sid), lr1209aDois: storedLr()};
    };
    /** "DOIs": expand the work, "Edit", type `value` into the row `type`, "Save"; read what follows. */
    const typeDoi = async (id, sid, type, value) => {
        await dois.goto();
        await idle(page);
        const row = dois.row(sid);
        await expect(row).toBeVisible({timeout: T});
        await dois.expand(row, sid);
        const types = await dois.doiTypes(row);
        await dois.startEditing(row);
        const box = dois.doiBox(row, type);
        const before = await box.inputValue();
        await box.fill(value);
        const answered = page.waitForResponse((r) => /\/api\/v1\/dois(\/\d+)?(\?|$)/.test(r.url()) && r.request().method() !== 'GET', {timeout: T});
        await dois.editButton(row).click();
        await answered;
        await idle(page);
        await sleep(1500);
        const s = await screen(page);
        record(`${name}-${id}`, s);
        await shot(page, `${name}-${id}`).catch(() => {});
        const open = page.getByRole('dialog');
        const windowOpen = (await open.count()) ? flat(await open.last().innerText()) : null;
        if (windowOpen) await open.last().getByRole('button', {name: 'OK', exact: true}).click().catch(() => {});
        await sleep(500);
        return {types, row: type, before, typed: value, windowOpen,
            boxAfter: await box.inputValue().catch(() => null),
            badgeAfter: flat(await dois.doiBadge(row, type).innerText().catch(() => null)),
            buttonAfter: flat(await dois.editButton(row).innerText().catch(() => null)),
            lr1209aDois: storedLr(), stored: reps(sid)};
    };
    const setup = () => step('2-setup', async () => {
        await settings.goto('Setup');
        await idle(page);
        const kinds = await settings.kinds();
        await settings.prefixBox().fill(PREFIX);
        const kind = kinds.find((k) => w.kind.test(k.label));
        if (kind && !kind.checked) await settings.kindBox(kind.label).check();
        // the neighbour on a press: book files carry DOIs too
        const files = WALK === 'nb' && app.name === 'omp' ? kinds.find((k) => k.label === 'Files') : null;
        if (files && !files.checked) await settings.kindBox(files.label).check();
        const r = await settings.pressSave(settings.setup);
        await idle(page);
        return {kinds, ticked: kind ? kind.label : null, save: r.status(), saved: await settings.savedStatus(settings.setup).isVisible().catch(() => false)};
    });

    try {
        await signIn(page, 'dbarnes', {contextPath: app.contextPath});
        await setup();

        if (WALK === 'nb') {
            const sid = w.nbSid;
            const pub = currentPub(sid);
            await step('nb-assign', async () => {
                await dois.goto();
                const r = await dois.runBulk('Assign DOIs', [sid]);
                await idle(page);
                return {status: r.status(), stored: reps(sid), bookFiles: bookFiles(sid)};
            });
            const created = await step('nb-version', async () => {
                await frame.gotoEditorial(sid);
                await frame.expectVersionLoaded().catch(() => {});
                const v = await createVersion(page, frame, 'Minor Revision');
                return {...v, stored: reps(sid), bookFiles: bookFiles(sid)};
            });
            await step('nb-delete-new-version-pdf', async () => {
                if (!created.id) throw new Error('no new version');
                return {...(await deleteRep(sid, created.id, w.nbRow)), bookFiles: bookFiles(sid)};
            });
            await step('nb-read', async () => {
                await dois.goto();
                const row = dois.row(sid);
                await dois.expand(row, sid);
                const rows = [];
                for (const type of await dois.doiTypes(row)) rows.push({type, doi: await dois.doiBox(row, type).inputValue(), badge: flat(await dois.doiBadge(row, type).innerText().catch(() => ''))});
                const viewAll = await readVersionsWindow(page, dois, sid).catch((e) => ({error: flat(e.message)}));
                record(`${name}-dois`, await screen(page));
                const stored = reps(sid);
                const published = stored.filter((l) => l.startsWith(`${pub}|`));
                const files = bookFiles(sid);
                const publishedFiles = files ? files.find((l) => l.startsWith(`${pub}|`)) || null : null;
                return {rows, viewAll, stored, publishedVersion: published, publishedPdfKeepsDoi: published.some((l) => /\|PDF\|doi:10\./.test(l)),
                    bookFiles: files, publishedFilesKeepDois: publishedFiles ? !/:-(,|$)/.test(publishedFiles.split('|')[1]) : null};
            });
            return;
        }

        await step('3-add', () => addRep(w.sid));
        await step('4-give-doi', () => typeDoi('4', w.sid, w.row, DOI));
        await step('5-delete', () => deleteRep(w.sid, currentPub(w.sid), LABEL));
        await step('6-add-again', () => addRep(w.sid));
        await step('7-same-doi', () => typeDoi('7', w.sid, w.row, DOI));
        await step('control-new-doi', () => typeDoi('ctl', w.sid, w.row, `${DOI}-2`));
    } finally {
        record(name, out);
        await close();
    }
});
