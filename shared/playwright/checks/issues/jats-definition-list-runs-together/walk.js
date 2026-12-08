// Issue report docs/issues/pkp-lib-13915b-jats-definition-list-runs-together.md (pkp-lib#13915,
// row #13915b): a definition list pasted into an abstract reaches the generated JATS XML with
// its terms and definitions run together into one paragraph.
//
// Takes the report's Steps on PKP's default test dataset (OJS only: the other apps have no
// "JATS XML" page): the page lr6ir-glossary.html (beside this script) is copied from a browser
// tab, dbarnes pastes it into the "Abstract" of submission 5 "Genetic transformation of forest
// trees", saves, and opens "JATS XML".
//
// WALK=steps (default) takes the steps. WALK=nb is the neighbour check for the fix trial:
// the "JATS XML" of submission 1 as the dataset holds it (its abstract, titles, bios and the
// rest; written whole to an .xml beside the records), then lr6ir-neighbour.html (paragraphs,
// a line break, bold, italic, an "&", a numbered list, a link) pasted into submission 9's
// "Abstract" and its "JATS XML". Both must be the same with the fix in and out.
// Reset the dataset fleet before each walk; the walk changes the dataset.
//   PROBE_FEATURE=issues-lr6 PROBE_AGENT=lr6 node bin/probe.js ojs \
//     shared/playwright/checks/issues/jats-definition-list-runs-together/walk.js
//   PKP_E2E_LINE=stable-3_5_0 PROBE_RUN=r35 PROBE_FEATURE=issues-lr6-3_5 PROBE_AGENT=lr6 node bin/probe.js ojs …/walk.js
//   WALK=nb PROBE_RUN=nb-in … (fix applied), WALK=nb PROBE_RUN=nb-out … (reverted)
'use strict';
const fs = require('fs');
const path = require('path');
const {forEachApp, launch, signIn, screen, shot, record, note, outFile} = require('../../../probe');
const {openWorkflow, copyPage, pasteAbstract, openJats} = require('./lib');

const MODE = process.env.WALK || 'steps';
const GLOSSARY = path.join(__dirname, 'lr6ir-glossary.html');
const NEIGHBOUR = path.join(__dirname, 'lr6ir-neighbour.html');
const bodyOf = (file) => fs.readFileSync(file, 'utf8').replace(/^[\s\S]*<body>\s*|\s*<\/body>[\s\S]*$/g, '');

forEachApp(async (app) => {
    if (!app.dataset) throw new Error('walk.js runs on a dataset fleet (fleet-prep --dataset n --reset)');
    if (app.name !== 'ojs') {
        console.log(`[fact] ${app.name}: no "JATS XML" page; skipped`);
        return;
    }
    const facts = {mode: MODE, app: app.name, line: app.line || 'main'};
    const {page, close} = await launch(app);
    const KEY = `b-${MODE}`;
    try {
        if (MODE === 'steps') {
            // Step 1: copy the page's text from a browser tab.
            await copyPage(page, GLOSSARY);
            // Steps 2-5: sign in, open submission 5, "Title & Abstract", paste, "Save".
            await signIn(page, 'dbarnes');
            await openWorkflow(app, page, 5);
            facts.paste = await pasteAbstract(page, app, bodyOf(GLOSSARY));
            record(`${KEY}-step5-abstract`, await screen(page));
            await shot(page, `${KEY}-step5-abstract`).catch(() => {});
            console.log(`[fact] paste: ${JSON.stringify({...facts.paste, editorHtml: facts.paste.editorHtml.slice(0, 600)})}`);
            // Step 6: "JATS XML".
            const jats = await openJats(page, app);
            fs.writeFileSync(outFile(`${KEY}-sub5.xml`), jats.xml || '');
            facts.jats = {...jats, xml: undefined, xmlLength: jats.xml ? jats.xml.length : null};
            record(`${KEY}-step6-jats`, await screen(page));
            await shot(page, `${KEY}-step6-jats`).catch(() => {});
            console.log(`[fact] jats: ${JSON.stringify(facts.jats)}`);
        } else {
            await signIn(page, 'dbarnes');
            // Submission 1 as the dataset holds it.
            await openWorkflow(app, page, 1);
            const one = await openJats(page, app);
            fs.writeFileSync(outFile(`${KEY}-sub1.xml`), one.xml || '');
            facts.sub1 = {...one, xml: undefined, xmlLength: one.xml ? one.xml.length : null};
            record(`${KEY}-sub1-jats`, await screen(page));
            console.log(`[fact] sub1: ${JSON.stringify(facts.sub1)}`);
            // Submission 9 with the neighbour's paragraphs, break, inline markup and list.
            await copyPage(page, NEIGHBOUR);
            await openWorkflow(app, page, 9);
            facts.paste = await pasteAbstract(page, app, bodyOf(NEIGHBOUR));
            console.log(`[fact] paste: ${JSON.stringify(facts.paste)}`);
            const nine = await openJats(page, app);
            fs.writeFileSync(outFile(`${KEY}-sub9.xml`), nine.xml || '');
            facts.sub9 = {...nine, xml: undefined, xmlLength: nine.xml ? nine.xml.length : null};
            record(`${KEY}-sub9-jats`, await screen(page));
            console.log(`[fact] sub9: ${JSON.stringify(facts.sub9)}`);
        }
    } catch (e) {
        facts.error = String(e.stack || e.message).slice(0, 800);
        note(`lr6 ${app.name} ${KEY}: ${facts.error.split('\n')[0]}`);
        record(`${KEY}-error`, await screen(page).catch(() => ({url: page.url()})));
        await shot(page, `${KEY}-error`).catch(() => {});
        console.log(`[fact] ERROR ${facts.error}`);
    } finally {
        record(`${KEY}-facts`, facts);
        await close();
    }
});
