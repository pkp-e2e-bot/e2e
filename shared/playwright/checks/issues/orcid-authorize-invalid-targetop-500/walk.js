// Issue walk — pkp/pkp-lib#13976: the ORCID return address `orcid/authorizeOrcid` opened with no
// `targetOp`, or an unknown one, answers HTTP 500 and logs "Uncaught Exception: Invalid targetOp".
// Report: docs/issues/pkp-lib-13976-orcid-authorize-invalid-targetop-500.md
//
// On a dataset fleet (PKP's default test dataset), per app:
//   precondition: `dbarnes` turns ORCID on (Settings › Users & Roles › "ORCID": "Enable ORCID
//   functionality", "Public Sandbox", Client ID APP-TEST, Client Secret test-secret, "Save"),
//   then signs out. The server reaches "ORCID" through the local stand-in (lib.js), which
//   answers the token request `401 invalid_client`, as ORCID's sandbox answers an unregistered
//   client.
//   MODE=walk (default), signed out:
//     1. <base>/index.php/<ctx>/orcid/authorizeOrcid
//     2. …/orcid/authorizeOrcid?targetOp=register?error=access_denied&error_description=User%20denied%20access
//     3. control: …/orcid/authorizeOrcid?targetOp=register
//   MODE=nb, the neighbour check of a fix trial (the valid targets must answer as before):
//     register (signed out), invitation with no nonce (signed out), profile signed out (the
//     sign-in redirect), profile&code=abc123 as dbarnes (the refusal notice script).
//
// The fleet's server must trust the stand-in's CA, so it is started once with the CA's ini
// directory on PHP's scan path (a dataset reset keeps a running server):
//   D=$PWD/.reports/issues/lr3/orcid-stub
//   node -e "require('./shared/playwright/checks/issues/orcid-authorize-invalid-targetop-500/lib.js').ensureCa('$D')"
//   npm run probe-servers -- --stop --dataset 3
//   PHP_INI_SCAN_DIR=:$D/php npm run probe-servers -- --start --dataset 3
// Then:
//   npm run fleet-prep -- --feature issues-lr3 --dataset 3 --reset
//   STUB_DIR=$D PROBE_FEATURE=issues-lr3 PROBE_AGENT=lr3 node bin/probe.js all \
//     shared/playwright/checks/issues/orcid-authorize-invalid-targetop-500/walk.js
// (PKP_E2E_LINE=stable-3_5_0 and the 3.5 fleet's feature in front for 3.5.) STUB=off leaves the
// fleet's dead-port proxy in place (ORCID unreachable).
//
// No assertions: every visit is recorded (<mode>-<step>.json per app) and the script never
// throws on a visit. The fleet's `[proxy]` is put back to the dead port at the end.
const path = require('path');
const {forEachApp, launch, signIn, signOut, idle, shot, record, serverLog} = require('../../../probe');
const {datasetFleet} = require('../../../dataset');
const {startStub, DEAD_PROXY, setProxy, visit, firstLine} = require('./lib');

const MODE = process.env.MODE || 'walk';
if (!['walk', 'nb'].includes(MODE)) throw new Error(`MODE ${MODE}: walk | nb`);
const USE_STUB = process.env.STUB !== 'off';
const STUB_PORT = Number(process.env.STUB_PORT || 8713);
const STUB_DIR = process.env.STUB_DIR || path.resolve('.reports/issues/lr3/orcid-stub');
const MANAGER = 'dbarnes';

let stub = null;

forEachApp(async (app) => {
    if (!app.dataset) throw new Error('this walk drives a dataset fleet (fleet-prep --dataset)');
    const fleet = datasetFleet(app.name, app.dataset);
    const configFile = path.resolve(fleet.configFile);
    const logFile = serverLog(app).file;
    const {OrcidSettingsTab} = require(path.join(app.suiteDir, 'pages', 'OrcidPages.js'));
    if (USE_STUB && !stub) {
        stub = await startStub({dir: STUB_DIR, port: STUB_PORT});
        stub.setAnswer('401-invalid-client');
    }
    const shipped = setProxy(configFile, USE_STUB ? stub.proxyUrl : DEAD_PROXY);
    const R = {app: app.name, line: app.line || 'main', mode: MODE, proxyAsFound: shipped, tokenAnswer: USE_STUB ? '401-invalid-client (stand-in)' : 'dead proxy', visits: []};
    const base = app.url(`/index.php/${app.contextPath}/orcid/authorizeOrcid`);

    const editor = await launch(app);
    const visitor = await launch(app);
    try {
        // Precondition: ORCID on, through the screens
        await signIn(editor.page, MANAGER, {contextPath: app.contextPath});
        try {
            const settings = new OrcidSettingsTab(editor.page, app.contextPath);
            await settings.goto();
            await settings.enableCheckbox.check();
            await settings.apiSelect.selectOption({label: 'Public Sandbox'});
            await settings.clientIdInput.fill('APP-TEST');
            await settings.clientSecretInput.fill('test-secret');
            await settings.save();
            await idle(editor.page);
            await shot(editor.page, `${MODE}-orcid-settings`);
        } catch (error) {
            R.settingsError = firstLine(error);
        }

        const steps =
            MODE === 'walk'
                ? [
                      {step: 'step1-no-targetop', page: visitor.page, address: base},
                      {step: 'step2-deny-address', page: visitor.page, address: `${base}?targetOp=register?error=access_denied&error_description=User%20denied%20access`},
                      {step: 'step3-control-register', page: visitor.page, address: `${base}?targetOp=register`},
                  ]
                : [
                      {step: 'nb-register', page: visitor.page, address: `${base}?targetOp=register`},
                      {step: 'nb-invitation-no-nonce', page: visitor.page, address: `${base}?targetOp=invitation`},
                      {step: 'nb-profile-signed-out', page: visitor.page, address: `${base}?targetOp=profile&code=abc123`},
                      {step: 'nb-profile-dbarnes', page: editor.page, address: `${base}?targetOp=profile&code=abc123`},
                  ];
        await signOut(visitor.page).catch(() => {});
        for (const s of steps) {
            const facts = await visit({page: s.page, address: s.address, logFile, stub});
            facts.step = s.step;
            facts.as = s.page === editor.page ? MANAGER : 'signed out';
            await shot(s.page, `${MODE}-${s.step}`).catch(() => {});
            record(`${MODE}-${s.step}`, facts);
            R.visits.push({step: s.step, as: facts.as, summary: facts.summary, status: facts.status, finalUrl: facts.finalUrl, body: facts.body, serverLog: facts.serverLog, standIn: facts.standIn});
            console.log(`[${app.name} ${R.line}] ${MODE} ${s.step} (${facts.as}): ${facts.summary}`);
        }
    } finally {
        setProxy(configFile, DEAD_PROXY);
        record(`${MODE}-summary`, R);
        await editor.close();
        await visitor.close();
    }
}).finally(async () => {
    if (stub) await stub.close();
});
