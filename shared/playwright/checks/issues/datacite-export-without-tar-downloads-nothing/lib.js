// Helpers of walk.js (issue report docs/issues/pkp-lib-13170-datacite-export-without-tar-downloads-nothing.md).
// Requiring this file runs nothing. Copied from checks/issues/datacite-remote-galley-export-deposit-fails/lib.js
// (T, sleep, flat, traffic, noticeRecorder, notices, stepper), with setTar() and listArchive() added.
const fs = require('fs');
const path = require('path');
const {execFileSync} = require('child_process');
const {record, shot, serverLog} = require('../../../probe');
const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 400) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));

/** Every legacy and API call the page makes, with the body of the interesting ones. */
function traffic(page) {
    const seen = [];
    page.on('response', async (r) => {
        const u = r.url();
        if (!/\$\$\$call\$\$\$|\/api\/v1\//.test(u)) return;
        const e = {at: new Date().toISOString(), method: r.request().method(), status: r.status(), url: u.replace(/^https?:\/\/[^/]+/, '')};
        if (/\/dois\/|failed/.test(u) || r.status() >= 400) e.body = flat(await r.text().catch(() => ''), 600);
        seen.push(e);
    });
    return {since: (n) => seen.slice(n), get n() { return seen.length; }};
}

/** Page notices as they appear (they expire before a settled read). */
function noticeRecorder(page) {
    return page.context().addInitScript(() => {
        window.__seenNotices = [];
        const sweep = () => {
            document.querySelectorAll('.app__notifications .pkpNotification, .pkp_notification, [role="alert"]').forEach((e) => {
                const t = (e.innerText || '').replace(/\s+/g, ' ').trim();
                if (t && !window.__seenNotices.includes(t)) window.__seenNotices.push(t);
            });
        };
        new MutationObserver(sweep).observe(document, {childList: true, subtree: true, characterData: true});
    });
}
const notices = (page) => page.evaluate(() => window.__seenNotices || []).catch(() => []);

/**
 * step(id, fn): runs one numbered step, records what fn returns plus the step's page errors, dialogs,
 * non-GET requests, server-log error lines and notices into out.steps[id]; a throw is recorded, not raised.
 */
function stepper(app, page, name, out) {
    let cur = 'start';
    const errors = [];
    const dialogs = [];
    page.on('pageerror', (e) => errors.push({step: cur, kind: 'pageerror', text: flat(e.message)}));
    page.on('console', (m) => { if (m.type() === 'error') errors.push({step: cur, kind: 'console', text: flat(m.text())}); });
    page.on('dialog', async (d) => { dialogs.push({step: cur, type: d.type(), message: flat(d.message())}); await d.accept().catch(() => {}); });
    const tr = traffic(page);
    const slog = serverLog(app);
    const step = async (id, fn) => {
        cur = id;
        const e0 = errors.length, d0 = dialogs.length, t0 = tr.n, l0 = slog.mark();
        try {
            out.steps[id] = await fn();
        } catch (e) {
            out.steps[id] = {error: flat(e.message, 700)};
            console.log(`[${id} FAILED]`, flat(e.message, 300));
            await shot(page, `${name}-fail-${id}`).catch(() => {});
        }
        await sleep(800);
        out.steps[id] = {...out.steps[id], errors: errors.slice(e0), dialogs: dialogs.slice(d0),
            requests: tr.since(t0).filter((r) => r.method !== 'GET' || /dois|failed/.test(r.url) || r.status >= 400),
            serverLog: slog.since(l0).slice(0, 12), pageNotices: await notices(page)};
        await page.evaluate(() => { window.__seenNotices = []; }).catch(() => {});
        record(name, out);
        return out.steps[id];
    };
    return {step};
}

const REPO = path.resolve(__dirname, '../../../../..');

/**
 * Set `[cli] tar` in the fleet's config file (as a team member sets it in config.inc.php); '' leaves it empty.
 * Returns the line as written. The app reads its config on every request, so no restart is needed.
 */
function setTar(app, value) {
    const file = path.resolve(REPO, app.configFile);
    const text = fs.readFileSync(file, 'utf8');
    const re = /^(\[cli\][\s\S]*?^)tar\s*=.*$/m;
    if (!re.test(text)) throw new Error(`no [cli] tar line in ${file}`);
    const line = value ? `tar = ${value}` : 'tar =';
    fs.writeFileSync(file, text.replace(re, `$1${line}`));
    return line;
}

/** The members of a downloaded file: `tar -tzv` for a .tar.gz, the first bytes of anything else. */
function listArchive(file) {
    if (/\.tar\.gz$|\.tgz$/.test(file)) {
        try {
            return execFileSync('tar', ['-tzvf', file], {encoding: 'utf8'}).trim().split('\n');
        } catch (e) {
            return [`tar failed: ${flat(e.message, 200)}`];
        }
    }
    return [flat(fs.readFileSync(file, 'utf8').slice(0, 300), 300)];
}

module.exports = {T, sleep, flat, noticeRecorder, notices, stepper, setTar, listArchive};
