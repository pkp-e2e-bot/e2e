// Helpers of walk.js here (issue report docs/issues/pkp-lib-13287-assign-participant-template-no-name-error.md).
// Requiring this file runs nothing. Every helper takes a step through the screens as a person does:
// the site's "Install Locale", the journal's "Languages" tab, the workflow's "Participants" › "Assign"
// and the stage's "Add discussion".
const {idle, screen, record, sql} = require('../../../probe');

const T = 60_000;
const flat = (s, n = 800) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));

/** Per app, on PKP's default test dataset (docs/process/dataset.md): a submission dbarnes may assign on. */
const CASES = {
    ojs: {id: 4, title: 'Computer Skill Requirements for New and Existing Teachers: Implications for Policy and Practice'},
    omp: {id: 3, title: 'The Political Economy of Workplace Injury in Canada'},
    ops: {id: 1, title: 'The influence of lactation on the quantity and quality of cashmere production'},
};

/**
 * Steps 1–7: as the signed-in Site Administrator, install `code` on the site ("Install Locale"), tick its
 * "UI" box in the journal's "Website Languages", make it the "Primary locale", and untick the "UI" box of
 * every other website language. ("Add/Remove Languages" is pressed only when the language is not listed
 * there, which it is once installed.) Returns what each press answered.
 */
async function makeOnlyWebsiteLanguage(page, app, code) {
    const {SiteLanguagesList, JournalLanguagesTab} = require('../../../pages/LanguagesPages.js');
    const out = {};
    const site = new SiteLanguagesList(page);
    await site.goto();
    out.siteBefore = await site.codes();
    if (!out.siteBefore.includes(code)) {
        const win = await site.openInstall();
        await win.box(code).check();
        const r = await win.save();
        out.install = r && r.status();
        await site.reload();
    }
    out.siteAfter = await site.codes();
    record('01-site-languages', await screen(page));

    const tab = new JournalLanguagesTab(page, app.contextPath, {locale: 'en'});
    await tab.goto();
    out.websiteBefore = await tab.website.codes();
    if (!out.websiteBefore.includes(code)) {
        const add = await tab.openAddRemove();
        await add.box(code).check();
        const r = await add.save();
        out.addRemove = r && r.status();
        await tab.goto();
    }
    out.websiteAfterAdd = await tab.website.codes();
    const press = async (c, column) => {
        const {response, alerts} = await tab.pressWebsite(c, column);
        return {code: c, column, status: response && response.status(), alerts};
    };
    out.presses = [];
    out.presses.push(await press(code, 'uiLocale'));
    out.presses.push(await press(code, 'contextPrimary'));
    for (const other of out.websiteAfterAdd.filter((c) => c !== code)) {
        if (await tab.website.cell(other, 'uiLocale').isChecked()) {
            out.presses.push(await press(other, 'uiLocale'));
        }
    }
    record('02-journal-languages', await screen(page));
    out.stored = sql(
        app,
        `select setting_name, setting_value from ${app.contextTables.settings} where setting_name in ('primaryLocale','supportedLocales') order by 1`
    );
    return out;
}

/** Open the submission's workflow at its current stage, at the interface language's address. */
async function openWorkflow(page, app, id, locale) {
    await page.goto('about:blank');
    await page.goto(app.url(`/index.php/${app.contextPath}/${locale}/dashboard/editorial?workflowSubmissionId=${id}`));
    await page.locator('[data-cy="participant-manager"]').waitFor({timeout: T});
    await idle(page);
}

/** The window the last press opened: its title, its text and the predefined-message list's options. */
async function windowRead(page) {
    const dialog = page.getByRole('dialog').last();
    const out = {};
    out.title = flat(await dialog.getByRole('heading', {level: 1}).first().innerText().catch(() => null));
    out.text = flat(await dialog.innerText().catch(() => null), 1500);
    const list = dialog.locator('select[name="template"]');
    out.templateList = (await list.count())
        ? await list.first().evaluate((s) => [...s.options].map((o) => ({value: o.value, label: o.text.trim()})))
        : null;
    out.roleList = (await dialog.locator('select[name="filterUserGroupId"]').count()) > 0;
    out.messageBox = (await dialog.locator('textarea[name="message"], textarea[name="comment"]').count()) > 0;
    return out;
}

/**
 * Press a control that opens a legacy window and wait for the window's own request (`urlPart`);
 * returns its answer (status, head of a body that is not JSON) and the window as shown.
 */
async function pressAndRead(page, control, urlPart, label) {
    const answered = page.waitForResponse((r) => r.url().includes(urlPart), {timeout: T});
    await control.click();
    const response = await answered;
    const body = await response.text().catch(() => '');
    let json = null;
    try {
        json = JSON.parse(body);
    } catch (e) {
        // not JSON
    }
    await page.waitForTimeout(1_500);
    await idle(page);
    const shown = await screen(page);
    record(label, shown);
    return {
        request: response.url().replace(/^https?:\/\/[^/]+/, ''),
        status: response.status(),
        jsonStatus: json ? json.status : null,
        head: json ? null : flat(body, 300),
        window: await windowRead(page),
        notices: (shown.notices || []).map((n) => flat(n.text || n)),
    };
}

/** Step 10: "Participants" › "Assign" (the header's one button, whatever the interface language calls it). */
function assignButton(page) {
    return page.locator('[data-cy="participant-manager"] > div').first().locator('button').first();
}

/** Step 11: the stage's discussions list's add link. */
function addDiscussionLink(page) {
    return page.locator('a[id*="queriesgrid-addQuery"]:visible').first();
}

/** Discussions stored for the submission (3.5 tables): id|stage|head notes. */
function storedQueries(app, id) {
    return sql(
        app,
        `select q.query_id, q.stage_id, (select count(*) from notes n where n.assoc_type = 1048586 and n.assoc_id = q.query_id) from queries q where q.assoc_type = 1048585 and q.assoc_id = ${Number(id)} order by q.query_id`
    )
        .split('\n')
        .filter(Boolean);
}

module.exports = {T, flat, CASES, makeOnlyWebsiteLanguage, openWorkflow, windowRead, pressAndRead, assignButton, addDiscussionLink, storedQueries};
