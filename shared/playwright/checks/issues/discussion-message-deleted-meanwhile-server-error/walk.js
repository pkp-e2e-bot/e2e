// pkp-lib#13719 issue walk (docs/issues/pkp-lib-13719-discussion-message-deleted-meanwhile-server-error.md):
// a participant presses "OK" on a discussion message after deleting, in another tab, the blank message
// row that "Add Message" saved, and the save answers a server error.
//
// The surface is the legacy "Discussions" grid, which only stable-3_5_0 (and older) has; main replaced it
// with "Tasks & Discussions". Runs on a stable-3_5_0 dataset fleet (PKP's default test dataset):
//   PKP_E2E_LINE=stable-3_5_0 PROBE_FEATURE=<dataset feature> PROBE_AGENT=<id> node bin/probe.js all \
//     shared/playwright/checks/issues/discussion-message-deleted-meanwhile-server-error/walk.js [neighbour|others]
// Reset the fleet first (the walk adds a message, and on OPS a discussion). No assertions: each step is
// recorded with screen(); facts-<app>.json (neighbour-facts-, others-facts-<app>.json) holds the reads.
//
// Steps (per app: lib.js WORDS), one browser, two tabs, signed in as dbarnes:
//  0.   OPS only (the dataset holds no discussion): "Add discussion", "David Buskins" ticked, the subject
//       "Production check u1208k", a message, "OK".
//  1.   Tab 1: the submission's workflow, the discussion's subject pressed.
//  2.   Tab 1: "Add Message", "Second thoughts u1208k" typed; the window left open.
//  3.   Tab 2: the same workflow and discussion; the window lists an empty message from Daniel Barnes.
//  4.   Tab 2: that row's actions, "Delete", confirmed.
//  5.   Tab 1: "OK". Then the workflow landed afresh and the discussion's messages read.
//
// `neighbour` (runs alone; the path a fix must leave as it is): steps 0-2 and 5 without 3-4, so the
// message is saved and listed.
// `others` (runs alone): who else can remove the draft. After steps 0-2, rvaca (the manager) in a
// browser of their own opens the same discussion (does it list dbarnes's empty row?), then deletes the
// whole discussion from the stage's grid; dbarnes then presses "OK" in tab 1.
const {forEachApp, launch, signIn, screen, shot, record, serverLog} = require('../../../probe');
const L = require('./lib.js');

const ARGS = process.argv.slice(2);
const MODE = ARGS.includes('neighbour') ? 'neighbour' : ARGS.includes('others') ? 'others' : 'steps';
const TEXT = 'Second thoughts u1208k';

forEachApp(async (app) => {
    const w = L.WORDS[app.name];
    const facts = {app: app.name, line: app.line || 'main', mode: MODE, submission: w.id, stage: w.stage, discussion: w.subject};
    const b = await launch(app);
    const tab1 = b.page;
    let tab2 = null;
    let b2 = null;
    const log = serverLog(app);
    try {
        await signIn(tab1, 'dbarnes', {contextPath: app.contextPath});
        await L.openWorkflow(tab1, app, w);
        record('00-workflow', await screen(tab1));
        if (w.create) {
            facts.created = await L.addDiscussion(tab1, {...w.create, subject: w.subject, label: '00'});
            await L.openWorkflow(tab1, app, w);
        }

        // 1-2. Tab 1: the window, "Add Message", the text typed.
        const dlg1 = await L.openDiscussion(tab1, w.subject, '01-tab1');
        if (!dlg1) throw new Error(`discussion "${w.subject}" not listed`);
        facts.notesBefore = await L.notesOf(dlg1);
        const form = await L.startMessage(tab1, dlg1, TEXT, '02-tab1');
        facts.formOpened = !!form;
        if (!form) throw new Error('no message form after "Add Message"');

        if (MODE === 'steps') {
            // 3-4. Tab 2: the same window; the empty row deleted.
            tab2 = await tab1.context().newPage();
            await L.openWorkflow(tab2, app, w);
            const dlg2 = await L.openDiscussion(tab2, w.subject, '03-tab2');
            facts.tab2 = await L.deleteEmptyMessage(tab2, dlg2, '04-tab2');
            await shot(tab2, '04-tab2-after-delete').catch(() => {});
            await tab1.bringToFront();
        }
        if (MODE === 'others') {
            // The manager, in a session of their own: the same window, then the discussion deleted.
            b2 = await launch(app);
            tab2 = b2.page;
            await signIn(tab2, 'rvaca', {contextPath: app.contextPath});
            await L.openWorkflow(tab2, app, w);
            const dlg2 = await L.openDiscussion(tab2, w.subject, '03-manager');
            facts.managerWindow = dlg2 ? {notes: await L.notesOf(dlg2), emptyRowListed: await L.hasEmptyRow(dlg2)} : null;
            if (dlg2) await dlg2.getByRole('button', {name: /Close/}).first().click().catch(() => {});
            await L.sleep(800);
            facts.managerDelete = await L.deleteDiscussion(tab2, w.subject, '04-manager');
            await shot(tab2, '04-manager-after-delete').catch(() => {});
        }

        // 5. Tab 1: "OK".
        const from = log.mark();
        facts.ok = await L.pressOk(tab1, dlg1, form, '05-tab1');
        await shot(tab1, '05-tab1-after-ok').catch(() => {});
        facts.serverLog = log.since(from);
        if (MODE !== 'others') facts.afterReload = await L.readAfterReload(tab1, app, w, '06-reloaded');
    } catch (e) {
        facts.error = String(e && e.message).slice(0, 800);
        record('error-tab1', await screen(tab1).catch(() => null));
        if (tab2) record('error-tab2', await screen(tab2).catch(() => null));
        await shot(tab1, 'error-tab1').catch(() => {});
    } finally {
        record(MODE === 'steps' ? 'facts' : `${MODE}-facts`, facts);
        console.log(`[${app.name}] ${JSON.stringify(facts)}`);
        if (b2) await b2.close();
        await b.close();
    }
});
