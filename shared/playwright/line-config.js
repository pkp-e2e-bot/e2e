/**
 * @file shared/playwright/line-config.js
 *
 * The Playwright config of one app's suite in a stable version's folder
 * (lines/<branch>/<app>.config.js, docs/process/VERSIONS.md). The folder's
 * name selects the version's checkout, ports and database; the suite, its
 * test library and its copy of the shared tests are the folder's own.
 */
const path = require('path');

module.exports = (lineDir, appName) => {
    // Before bin/apps.js resolves anything. A line that borrows this folder
    // (`folder` in LINES: the ORE site uses `ore`'s) keeps its own name, and
    // with it its own checkout, ports and database.
    const {resolveApp, LINES} = require('../../bin/apps.js');
    const current = LINES[process.env.PKP_E2E_LINE];
    if (!(current && current.folder === path.basename(lineDir))) {
        process.env.PKP_E2E_LINE = path.basename(lineDir);
    }
    const {definePkpConfig} = require('./config-factory.js');
    const app = resolveApp(appName);
    return definePkpConfig({
        appName: app.name,
        appRoot: app.root,
        suiteDir: path.join(lineDir, 'apps', app.name, 'playwright'),
        sharedTestDir: path.join(lineDir, 'shared', 'playwright', 'tests'),
        basePort: app.basePort,
    });
};
