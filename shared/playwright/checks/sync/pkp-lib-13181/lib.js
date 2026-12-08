// Helpers for old-reject-link.js (docs/issues/2026-09-17-pkp-lib-13181.md). Requiring this file runs nothing.
'use strict';

const flat = (s) => (s || '').replace(/\s+/g, ' ').trim();
const mask = (u) => (u || '').replace(/key=[^&]+/, 'key=…');

/** Main-frame document responses as `METHOD status path`, so a redirect chain reads as data. */
function trackChain(page, app) {
    const chain = [];
    page.on('response', (res) => {
        if (res.request().resourceType() !== 'document' || res.frame() !== page.mainFrame()) return;
        chain.push(`${res.request().method()} ${res.status()} ${mask(res.url().replace(app.baseURL, ''))}`);
    });
    return {take: () => chain.splice(0, chain.length)};
}

/** Script errors and failed requests the page shows, collected from now on. */
function trackFailures(page, app) {
    const out = [];
    page.on('pageerror', (e) => out.push(`pageerror: ${String(e && e.message || e).slice(0, 300)}`));
    page.on('response', (res) => {
        if (res.status() >= 500) out.push(`${res.request().method()} ${res.status()} ${mask(res.url().replace(app.baseURL, ''))}`);
    });
    return {take: () => out.splice(0, out.length)};
}

/**
 * Precondition: the journal manager unticks a language's "UI" box under
 * Settings › Website › Setup › Languages › "Website Languages".
 * Returns what the list showed before and after.
 */
async function untickInterfaceLanguage(page, contextPath, code) {
    const {JournalLanguagesTab} = require('../../../pages/LanguagesPages.js');
    const tab = new JournalLanguagesTab(page, contextPath);
    await tab.goto();
    const out = {columns: await tab.website.columns(), before: await tab.website.cell(code, 'uiLocale').isChecked()};
    if (out.before) {
        const {response, alerts} = await tab.pressWebsite(code, 'uiLocale');
        out.pressStatus = response && response.status();
        out.alerts = alerts;
    }
    await tab.goto();
    out.after = await tab.website.cell(code, 'uiLocale').isChecked();
    out.enRow = await tab.website.cellTexts('en');
    out.frRow = await tab.website.cellTexts(code);
    return out;
}

/** Profile › Contact: type a new email and press "Save"; returns what the tab showed. */
async function requestEmailChange(profile, newEmail) {
    await profile.goto('contact');
    const before = await profile.email().inputValue();
    await profile.email().fill(newEmail);
    await profile.save();
    await profile.pendingEmailNotice().waitFor({state: 'visible', timeout: 30000});
    return {before, notice: flat(await profile.pendingEmailNotice().innerText())};
}

/** The email-change message to `to` naming `contains`: subject and its two links. */
async function mailedLinks(mail, {to, contains, since}) {
    const summary = await mail.find({to, contains, since, timeoutMs: 60000});
    const full = await mail.fullMessage(summary.ID);
    const grab = (op) => {
        const m = (full.HTML || '').match(new RegExp(`href=['"]([^'"]*/invitation/${op}\\?[^'"]+)['"]`, 'i'));
        return m ? m[1].replace(/&amp;/g, '&') : null;
    };
    const anchors = [...(full.HTML || '').matchAll(/<a [^>]*href=['"]([^'"]*\/invitation\/(?:accept|decline)\?[^'"]+)['"][^>]*>([\s\S]*?)<\/a>/gi)]
        .map((m) => `${flat(m[2].replace(/<[^>]+>/g, ''))} -> ${mask(m[1])}`);
    return {subject: full.Subject, confirm: grab('accept'), reject: grab('decline'), anchors};
}

/** The "Decline Invitation" page: open `url`, read it, press "Confirm Decline Invitation", read where it ends. */
async function declineThrough(page, app, url, {screen, shot, chain, failures, log, label}) {
    chain.take();
    failures.take();
    const from = log.mark();
    const r = await page.goto(url);
    const s = await screen(page);
    const out = {
        opened: mask(url.replace(app.baseURL, '')),
        status: r && r.status(),
        url: mask(page.url().replace(app.baseURL, '')),
        title: s.title,
        heading: flat(await page.locator('h1').first().innerText().catch(() => null)),
        formAction: mask(await page.locator('form[method="post"]').first().getAttribute('action').catch(() => null)),
        buttons: await page.getByRole('button').allInnerTexts().catch(() => []),
    };
    await shot(page, `${label}-decline-page`);
    const button = page.getByRole('button', {name: 'Confirm Decline Invitation', exact: true});
    if (await button.count()) {
        await button.click();
        await page.waitForLoadState('load').catch(() => {});
        await page.waitForTimeout(1500);
        const after = await screen(page);
        out.after = {
            url: mask(page.url().replace(app.baseURL, '')),
            title: after.title,
            bodyText: flat(await page.locator('body').innerText().catch(() => '')).slice(0, 300),
            toast: flat(await page.locator('[role="status"].app__notifications').innerText().catch(() => '')),
        };
        await shot(page, `${label}-after-confirm`);
    } else {
        out.after = null;
    }
    out.chain = chain.take();
    out.failures = failures.take();
    out.serverLog = log.since(from).slice(0, 12);
    return out;
}

/** Profile › Contact as it reads now: the pending notice and the email box. */
async function contactState(profile) {
    await profile.goto('contact');
    return {
        url: profile.page.url(),
        pendingNotice: await profile.pendingEmailNotice().count(),
        email: await profile.email().inputValue(),
    };
}

module.exports = {flat, mask, trackChain, trackFailures, untickInterfaceLanguage, requestEmailChange, mailedLinks, declineThrough, contactState};
