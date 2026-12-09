// Issue report docs/issues/U13-A1-french-version-name-raw-key.md (U13 A1):
// on a page shown in any language but English the "Versions" list (and a
// preprint's label line) names every version "##publication.versionStage.display##".
// Steps, on PKP's default test dataset:
//   0. (setup) admin: Administration › Site Settings › Languages › "Install
//      Locale", Arabic and Japanese ticked, "Save"; Settings › Website ›
//      Setup › Languages: "UI" ticked on both rows; sign out.
//   Then signed out, for each language of LANGS (default fr_CA, ar, ja, en):
//   1. Open the home page at the language's address,
//      /index.php/publicknowledge/<lang> (the dataset shows no language menu).
//   2. Open the item: OJS "Signalling Theory Dividends" (submission 1),
//      OPS "Computer Skill Requirements …" (preprint 3, two versions),
//      OMP "Bomb Canada …" (book 5, through the catalogue).
//   3. Read the "Versions" list (OPS: and the line above the title).
// English is the control. Japanese has no text for "submission.versionIdentity",
// the older pattern each list entry is wrapped in.
// Editor: dbarnes opens the same submission's workflow in each non-English
// language and the script reads the version names the page was given and shows.
// MODE=oai {OJS}: the MARC records a harvester gets from a journal whose primary language is not
// English. dbarnes: Settings › Website › Setup › Languages, "Primary Locale" on French (Canada);
// then, as a harvester, ListRecords in marcxml and oai_marc at /index.php/publicknowledge/oai (no
// language in the address) and at …/en/oai (the control): field 251 of each record. Runs alone.
// SETUP=0 skips step 0 (an install that already offers ar and ja).
// Run: PROBE_FEATURE=<feature> PROBE_AGENT=<id> node bin/probe.js all shared/playwright/checks/issues/french-version-name-raw-key/walk.js
const {forEachApp, launch, signIn, signOut, screen, record, idle, rawKeys} = require('../../../probe');
const {installLocale, tickUi, makePrimary, harvest251} = require('./lib');

const T = 15_000;
const LANGS = (process.env.LANGS || 'fr_CA,ar,ja,en').split(',');
const ADDED = ['ar', 'ja'];
const flat = (s, n = 400) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));
const rel = (u) => u.replace(/^https?:\/\/[^/]+/, '');
const TARGET = {
    ojs: {id: 1, title: 'Signalling Theory Dividends', direct: 'article/view/1'},
    ops: {id: 3, title: 'Computer Skill Requirements for New and Existing Teachers', direct: 'preprint/view/3'},
    omp: {id: 5, title: 'Bomb Canada and Other Unkind Remarks', direct: 'catalog/book/5', list: 'catalog'},
};

forEachApp(async (app) => {
    const target = TARGET[app.name];
    if (!app.dataset) throw new Error('walk.js runs on a dataset fleet (PKP default test dataset)');
    const facts = {app: app.name, line: app.line || 'main'};
    const fact = (k, v) => {
        facts[k] = v;
        console.log(`[fact] ${app.name} ${k}: ${flat(JSON.stringify(v), 900)}`);
    };

    const {page, close} = await launch(app);
    if (process.env.MODE === 'oai') {
        try {
            if (app.name !== 'ojs') return;
            for (const prefix of ['marcxml', 'oai_marc']) fact(`oai before ${prefix}`, await harvest251(app, app.contextPath, prefix));
            await signIn(page, 'dbarnes');
            fact('oai primary fr_CA', await makePrimary(page, app, 'fr_CA'));
            record('oai-primary', await screen(page));
            await signOut(page);
            await page.goto(app.url(`/index.php/${app.contextPath}`));
            await idle(page);
            fact('oai home', {url: rel(page.url()), htmlLang: await page.getAttribute('html', 'lang')});
            for (const prefix of ['marcxml', 'oai_marc']) {
                fact(`oai plain ${prefix}`, await harvest251(app, app.contextPath, prefix));
                fact(`oai en ${prefix}`, await harvest251(app, `${app.contextPath}/en`, prefix));
            }
        } finally {
            record('facts-oai', facts);
            await close();
        }
        return;
    }
    try {
        // 0. Arabic and Japanese installed and offered under "UI", as admin
        if (process.env.SETUP !== '0') {
            await signIn(page, 'admin');
            fact('setup install', await installLocale(page, ADDED).catch((e) => ({error: flat(e.message, 300)})));
            fact('setup ui', await tickUi(page, app, ADDED).catch((e) => ({error: flat(e.message, 300)})));
            await signOut(page);
        }
        for (const lang of LANGS) {
            // 1. The home page at the language's own address
            await page.goto(app.url(`/index.php/${app.contextPath}/${lang}`));
            await idle(page);
            record(`${lang}-1-home`, await screen(page));
            // 2. The item, from the home page's list (the catalogue on a press)
            let link = page.getByRole('link', {name: new RegExp(target.title)}).first();
            let via = 'home';
            if (!(await link.count()) && target.list) {
                await page.goto(app.url(`/index.php/${app.contextPath}/${lang}/${target.list}`));
                await idle(page);
                link = page.getByRole('link', {name: new RegExp(target.title)}).first();
                via = target.list;
            }
            if (await link.count()) {
                await link.click();
            } else {
                via = 'address';
                await page.goto(app.url(`/index.php/${app.contextPath}/${lang}/${target.direct}`));
            }
            await idle(page);
            record(`${lang}-2-item`, await screen(page));
            // 3. The "Versions" list, and a preprint's label line
            const versions = page.locator('.versions').last();
            await versions.waitFor({timeout: T}).catch(() => {});
            const labelLine = page.locator('.preprint_version');
            fact(`${lang} item`, {
                via, url: rel(page.url()), htmlLang: await page.getAttribute('html', 'lang'),
                versionsHeading: (await versions.count()) ? flat(await versions.locator('.label').first().innerText()) : null,
                versions: (await versions.count()) ? (await versions.locator('li').allInnerTexts()).map((t) => flat(t)) : null,
                labelLine: (await labelLine.count()) ? flat(await page.locator('.preprint_label, .preprint_label + .separator, .preprint_version').allInnerTexts().then((a) => a.join(' '))) : null,
                rawKeys: (await rawKeys(page)).map((k) => k.key || k).filter((k, i, a) => a.indexOf(k) === i),
            });
        }

        // The editor's workflow in each language, the version names the API hands the page and the screen shows
        await signIn(page, 'dbarnes');
        let seen = [];
        page.on('response', async (r) => {
            if (new RegExp(`/submissions/${target.id}(\\?|$)`).test(r.url()) && r.request().method() === 'GET') {
                const j = await r.json().catch(() => null);
                for (const p of j?.publications || []) seen.push(p.versionString);
            }
        });
        for (const lang of LANGS.filter((l) => l !== 'en')) {
            seen = [];
            await page.goto(app.url(`/index.php/${app.contextPath}/${lang}/dashboard/editorial?workflowSubmissionId=${target.id}`));
            await idle(page);
            const s = await screen(page);
            record(`${lang}-workflow`, s);
            const text = `${s.text?.dialog || ''} ${s.text?.main || ''} ${s.text?.nav || ''}`;
            fact(`${lang} workflow`, {url: rel(page.url()), htmlLang: await page.getAttribute('html', 'lang'), versionStrings: seen.filter((v, i, a) => a.indexOf(v) === i),
                onScreen: [...new Set(text.match(/##publication\.versionStage[^#]*##( \d+\.\d+)?/g) || [])],
                rawKeys: (await rawKeys(page)).map((k) => k.key || k).filter((k, i, a) => a.indexOf(k) === i)});
        }
        await signOut(page);
    } finally {
        record('facts', facts);
        await close();
    }
});
