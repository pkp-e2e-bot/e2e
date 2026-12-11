// Helpers for walk.js (pkp/pkp-lib#12537). Requiring this file runs nothing.

const T = 30_000;
const flat = (s, n = 300) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));

/** Per-app screen words: Hosted Journals' page and the Settings Wizard's tabs. */
const WORDS = {
    ojs: {noun: 'Journal', hosted: 'Hosted Journals', table: 'Journals', create: 'Create Journal', settings: 'Journal Settings', journal: 'Journal'},
    omp: {noun: 'Press', hosted: 'Hosted Presses', table: 'Presses', create: 'Create Press', settings: 'Setup', journal: 'Press'},
    ops: {noun: 'Server', hosted: 'Hosted Servers', table: 'Servers', create: 'Create Server', settings: 'Server Settings', journal: 'Server'},
};

/**
 * Collect the page's script failures from now on: uncaught page errors and
 * console errors. `take()` returns what came since the last call and
 * empties the list.
 */
function watchErrors(page) {
    let seen = [];
    page.on('pageerror', (e) => {
        const where = (String(e.stack || '').split('\n')[1] || '').trim().replace(/https?:\/\/[^/]+/, '');
        seen.push({kind: 'pageerror', text: flat(`${e.name}: ${e.message}`), where: flat(where, 160)});
    });
    page.on('console', (m) => {
        if (m.type() === 'error') seen.push({kind: 'console', text: flat(m.text()), where: ''});
    });
    return {
        take: () => {
            const out = seen;
            seen = [];
            return out;
        },
    };
}

/**
 * Collect the answers to the context API (`…/api/v1/contexts…`) from now on,
 * with the body of a non-2xx answer. `take()` as above.
 */
function watchContextApi(page) {
    let seen = [];
    page.on('response', async (r) => {
        if (!/\/api\/v1\/contexts/.test(r.url()) || r.request().method() === 'GET') return;
        const entry = {method: r.request().method(), url: r.url().replace(/https?:\/\/[^/]+/, ''), status: r.status()};
        if (r.status() >= 300) entry.body = flat(await r.text().catch(() => ''), 600);
        seen.push(entry);
    });
    return {
        take: () => {
            const out = seen;
            seen = [];
            return out;
        },
    };
}

/**
 * A form's language bar as drawn: the fixed (primary) label and the
 * language buttons, with which are pressed; the visible fields' locales.
 *
 * @param {import('@playwright/test').Locator} form a `form.pkpForm` (or a scope holding one)
 */
async function languageBar(form) {
    const present = (await form.count()) > 0;
    if (!present) return {form: false};
    const bar = form.locator('.pkpFormLocales').first();
    const out = {form: true, bar: (await bar.count()) > 0};
    if (out.bar) {
        const primary = bar.locator('.pkpFormLocales__locale--isPrimary');
        out.primary = (await primary.count()) ? flat(await primary.first().innerText()) : null;
        out.buttons = [];
        for (const b of await bar.locator('button.pkpFormLocales__locale').all()) {
            out.buttons.push({label: flat(await b.innerText()), active: /isActive/.test((await b.getAttribute('class')) || '')});
        }
    }
    // The locale suffixes of the visible multilingual boxes (`…-control-<locale>`).
    const ids = await form.locator('[id*="-control-"]:visible').evaluateAll((els) => els.map((e) => e.id));
    out.visibleLocales = [...new Set(ids.map((id) => (id.match(/-control-([a-z]{2}(?:_[A-Za-z]+)?)$/) || [])[1]).filter(Boolean))];
    return out;
}

/** The visible field errors of a form: the error box's id and its text. */
async function fieldErrors(form) {
    const out = [];
    for (const e of await form.locator('.pkpFieldError:visible, [id$="-error"]:visible, [id*="-error-"]:visible').all()) {
        const text = flat(await e.innerText());
        if (text) out.push({id: await e.getAttribute('id'), text});
    }
    return out;
}

/** The form holding the journal form's "Name" boxes, on a page or in a window. */
function contextForm(scope) {
    return scope.locator('form.pkpForm').filter({has: scope.locator('[id^="context-name-control"]')}).first();
}

/** The Search Indexing form (its "Description" box is `searchDescription`). */
function indexingForm(scope) {
    return scope.locator('form.pkpForm').filter({has: scope.locator('[id^="searchIndexing-searchDescription-control"], [id*="searchDescription-control"]')}).first();
}

/** What a tab panel shows: whether it holds a form, and its text, short. */
async function panelState(panel) {
    if (!(await panel.count())) return {panel: false};
    return {
        panel: true,
        forms: await panel.locator('form.pkpForm').count(),
        text: flat(await panel.innerText().catch(() => ''), 300),
    };
}

module.exports = {T, flat, WORDS, watchErrors, watchContextApi, languageBar, fieldErrors, contextForm, indexingForm, panelState};
