// Helpers of walk.js here (issue report docs/issues/pkp-lib-13945-discussion-attachments-2mib.md).
// Requiring this file runs nothing. The 3.5 discussions grid opening is copied from the U10 A18 walk
// (ordinal-ending-dropped-on-discussion-messages/lib.js) so this folder stands alone. Every helper records
// what it saw rather than throwing where a fix trial changes the state (a refusal gone, a file listed).
const fs = require('fs');
const path = require('path');
const {idle, screen, record, outFile} = require('../../../probe');

const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const is35 = (app) => app.line === 'stable-3_5_0';
const MIB = 1024 * 1024;

/**
 * A PDF of exactly `mib` MiB named `name`: the campaign's one-page article.pdf with a comment
 * padding after its end, so it is a PDF to every reader and to the server's type check.
 */
function makePdf(name, mib) {
    const src = path.join(__dirname, '../../../../../apps/ojs/playwright/fixtures/files/article.pdf');
    const head = fs.readFileSync(src);
    const pad = Buffer.alloc(mib * MIB - head.length - 2, 0x20);
    const dir = outFile('files');
    fs.mkdirSync(dir, {recursive: true});
    const file = path.join(dir, name);
    fs.writeFileSync(file, Buffer.concat([head, Buffer.from('\n%'), pad]));
    return {path: file, name, bytes: fs.statSync(file).size};
}

/** What the page's own script knows of the server's limit (`pkp.const.UPLOAD_MAX_FILESIZE`). */
async function pageLimit(page) {
    return page.evaluate(() => (window.pkp && window.pkp.const ? window.pkp.const.UPLOAD_MAX_FILESIZE : null)).catch(() => null);
}

/**
 * main: from the "Attach Files" window, "Upload File", then the file chosen. Waits for the file to be
 * listed with "Remove" (accepted) or for a refusal line, whichever comes, and records the window.
 * Returns {result, error, uploadRequests, attachEnabled, dialogText}.
 */
async function uploadInAttachWindow(page, attachWin, file, label) {
    const requests = [];
    const onReq = (r) => {
        if (/temporaryFiles/i.test(r.url()) && r.method() === 'POST') {
            requests.push(r.url());
        }
    };
    page.on('request', onReq);
    await attachWin.uploadButton().click();
    const top = page.locator('[role="dialog"]:visible').last();
    await top.getByText('Drag and drop files here.', {exact: false}).first().waitFor({timeout: T}).catch(() => {});
    record(`${label}-upload-window`, await screen(page));
    await top.locator('input[type="file"]').first().setInputFiles(file.path);
    const accepted = top.getByRole('button', {name: /Remove/}).first();
    const refused = top.getByText(/too big|can not be uploaded|Max filesize/i).first();
    let result = 'neither';
    for (let i = 0; i < 60 && result === 'neither'; i++) {
        if (await refused.isVisible().catch(() => false)) {
            result = 'refused';
        } else if (await accepted.isVisible().catch(() => false)) {
            result = 'accepted';
        } else {
            await sleep(500);
        }
    }
    await idle(page);
    const s = await screen(page);
    record(`${label}-upload-result`, s);
    page.off('request', onReq);
    const attachBtn = top.getByRole('button', {name: 'Attach Files', exact: true}).last();
    return {
        result,
        error: result === 'refused' ? flat(await refused.innerText().catch(() => null)) : null,
        uploadRequests: requests.length,
        attachEnabled: await attachBtn.isEnabled().catch(() => null),
        dialogText: flat(s.text && s.text.dialog, 800),
        top,
        attachBtn,
    };
}

/** 3.5: open the stage's discussions grid. */
async function openGrid35(page, app, id, menuKey) {
    await page.goto(app.url(`/index.php/${app.contextPath}/dashboard/editorial?workflowSubmissionId=${id}&workflowMenuKey=${menuKey}`));
    await idle(page);
    const grid = page.locator('[id^="component-grid-queries-queriesgrid"]').first();
    await grid.waitFor({timeout: T});
    await idle(page);
    return grid;
}

/**
 * A legacy upload wizard already open (found as the last window holding an upload box): component
 * (the first offered), the file, "Continue", "Continue", "Complete". Returns what each step showed.
 */
async function legacyWizardUpload(page, file, label) {
    const {UploadWizard, WIZARD_STEPS} = require('../../../pages/SubmissionFilesPages.js');
    const dlg = page.locator('[role="dialog"]').filter({has: page.locator('.pkp_controller_fileUpload')}).last();
    await dlg.waitFor({timeout: T});
    const title = flat(await dlg.getByRole('heading', {level: 1}).first().innerText());
    const wiz = new UploadWizard(page, title);
    await wiz.expectOpen();
    const out = {title};
    const sel = wiz.componentSelect();
    if (await sel.count()) {
        const opts = (await wiz.optionTexts(sel)).filter((o) => o && !/^Select|^\s*$/.test(o));
        out.component = opts[0];
        await wiz.chooseComponent(opts[0]);
    }
    await wiz.fileInput().setInputFiles(file.path);
    let uploaded = false;
    for (let i = 0; i < 60 && !uploaded; i++) {
        uploaded = (await wiz.uploadBox().innerText().catch(() => '')).includes(file.name) && (await wiz.continueButton().isEnabled().catch(() => false));
        if (!uploaded) {
            await sleep(500);
        }
    }
    out.box = flat(await wiz.uploadBox().innerText().catch(() => null), 300);
    record(`${label}-wizard-1`, await screen(page));
    out.uploaded = uploaded;
    if (!uploaded) {
        return out;
    }
    await wiz.continueTo(WIZARD_STEPS[1]);
    await wiz.continueTo(WIZARD_STEPS[2]);
    record(`${label}-wizard-3`, await screen(page));
    out.confirm = flat(await wiz.dialog().innerText().catch(() => null), 300);
    await wiz.complete();
    return out;
}

module.exports = {T, sleep, flat, is35, makePdf, pageLimit, uploadInAttachWindow, openGrid35, legacyWizardUpload};
