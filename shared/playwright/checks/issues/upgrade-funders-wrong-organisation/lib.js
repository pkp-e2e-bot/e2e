// Helpers of walk.js (issue report pkp-lib-13436): a scratch copy of the stable-3_5_0 dataset install,
// the Funding plugin's state written as the plugin writes it, a config of the walk's own, the app's own
// upgrade tool, and a php -S server of the walk's own on the upgraded copy. Copied from the U43 A19
// report's lib.js (upgrade-funding-plugin-postgresql-fails), with several funders per submission and
// the upgrade log's funder lines. Requiring this file runs nothing. Nothing here touches a fleet's database or config: the 3.5 fleet's database is only read
// (as the template of the scratch copy), and the scratch database is dropped at the next run.
const {spawn, spawnSync} = require('child_process');
const fs = require('fs');
const path = require('path');

const REPO = path.resolve(__dirname, '../../../../..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 600) => (s == null ? s : String(s).replace(/\s+/g, ' ').trim().slice(0, n));

/** The submission each app's steps add the funder to (dataset ids, the same on stable-3_5_0 and main). */
const SUBMISSION = {ojs: 5, omp: 4, ops: 1};
/** The funders each mode writes on the submission (Funder Registry ID, the registry's name, a grant). */
const FUNDERS = {
    walk: [
        {fundref: '501100018965', name: 'Badan Penelitian dan Pengembangan Pertanian', award: 'lr1209d-1'},
        {fundref: '501100000780', name: 'European Commission', award: 'lr1209d-2'},
        {fundref: '501100004963', name: 'Seventh Framework Programme', award: 'lr1209d-3'},
    ],
    alone: [{fundref: '501100018965', name: 'Badan Penelitian dan Pengembangan Pertanian', award: 'lr1209d-1'}],
    nb: [
        {fundref: '100000001', name: 'National Science Foundation', award: 'lr1209d-4'},
        {fundref: '100000002', name: 'National Institutes of Health', award: 'lr1209d-5'},
    ],
};

/** The stable-3_5_0 dataset install the upgrade starts from (its fleet.json entry). */
function source35(appName, feature = 'issues-lr1209d-3_5') {
    const file = path.join(REPO, '.reports', feature, 'fleet.json');
    if (!fs.existsSync(file)) throw new Error(`no ${path.relative(REPO, file)}: prepare the 3.5 fleet first (walk.js header)`);
    const entry = JSON.parse(fs.readFileSync(file, 'utf8')).apps[appName];
    if (!entry) throw new Error(`${path.relative(REPO, file)} holds no ${appName}`);
    const configFile = path.join(REPO, entry.configFile);
    const config = fs.readFileSync(configFile, 'utf8');
    return {
        db: entry.db,
        configFile,
        config,
        filesDir: (config.match(/^files_dir\s*=\s*"?([^"\n]+?)"?\s*$/m) || [])[1],
        version: entry.versionLoaded,
    };
}

function iniVar(text, section, key) {
    const s = text.split(/^\[/m).find((part) => part.startsWith(`${section}]`)) || '';
    const m = s.match(new RegExp(`^${key}\\s*=\\s*"?([^"\\n]*?)"?\\s*$`, 'm'));
    return m ? m[1] : null;
}

/** Replace `key = …` inside `[section]` of an ini text. */
function setIni(text, section, key, value) {
    const parts = text.split(/^(?=\[)/m);
    const i = parts.findIndex((p) => p.startsWith(`[${section}]`));
    if (i < 0) throw new Error(`no [${section}] in the config`);
    const re = new RegExp(`^${key}\\s*=.*$`, 'm');
    parts[i] = re.test(parts[i]) ? parts[i].replace(re, `${key} = ${value}`) : parts[i].replace(/\n?$/, `\n${key} = ${value}\n`);
    return parts.join('');
}

function pg(src) {
    const host = iniVar(src.config, 'database', 'host') || '127.0.0.1';
    const user = iniVar(src.config, 'database', 'username');
    const password = iniVar(src.config, 'database', 'password');
    return {conn: ['-h', host, '-U', user], env: {...process.env, PGPASSWORD: password || ''}};
}

/** psql against a database: rows as arrays of strings (tab-separated). Throws on an error. */
function psql(src, db, query) {
    const {conn, env} = pg(src);
    const r = spawnSync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', ...conn, '-d', db, '-tA', '-F', '\t', '-c', query], {env, encoding: 'utf8'});
    if (r.status !== 0) throw new Error(`psql on ${db} failed: ${(r.stderr || '').trim()}`);
    return r.stdout.split('\n').filter((l) => l !== '').map((l) => l.split('\t'));
}

/** A fresh scratch database copied whole from the 3.5 install's (createdb -T), and a copy of its files. */
function scratchCopy(src, scratch) {
    const {conn, env} = pg(src);
    spawnSync('dropdb', [...conn, '--if-exists', scratch.db], {env, encoding: 'utf8'});
    for (let attempt = 1; ; attempt++) {
        const r = spawnSync('createdb', [...conn, '-T', src.db, scratch.db], {env, encoding: 'utf8'});
        if (r.status === 0) break;
        if (attempt >= 15) throw new Error(`createdb -T ${src.db} ${scratch.db} failed: ${(r.stderr || '').trim()}`);
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
    }
    fs.rmSync(scratch.dir, {recursive: true, force: true});
    fs.mkdirSync(scratch.cacheDir, {recursive: true});
    fs.cpSync(src.filesDir, scratch.filesDir, {recursive: true});
}

function dropScratch(src, scratch) {
    const {conn, env} = pg(src);
    spawnSync('dropdb', [...conn, '--if-exists', scratch.db], {env, encoding: 'utf8'});
}

/**
 * The install's own config.inc.php kept for the upgrade, as an admin keeps it: the 3.5 install's,
 * with only what makes it this copy's (database name, files dir, cache dir, address, cookie).
 */
function writeConfig(src, scratch, {line}) {
    let text = src.config;
    text = setIni(text, 'database', 'name', scratch.db);
    text = setIni(text, 'files', 'files_dir', scratch.filesDir);
    text = setIni(text, 'cache', 'path', scratch.cacheDir);
    text = setIni(text, 'general', 'base_url', `"${scratch.baseURL}"`);
    text = setIni(text, 'general', 'allowed_hosts', `"[\\"127.0.0.1\\",\\"127.0.0.1:${scratch.port}\\"]"`);
    text = setIni(text, 'general', 'session_cookie_name', `LR1209D${scratch.port}SID`);
    // main serves unminified scripts (its dataset config has it Off); 3.5 keeps the dataset's On.
    if (line === 'main') text = setIni(text, 'general', 'enable_minified', 'Off');
    fs.writeFileSync(scratch.configFile, `; walk.js (pkp-lib-13436): the 3.5 install's config, made this scratch copy's\n${text}`);
}

/**
 * Precondition state the test install cannot create on screen (no Plugin Gallery or Crossref
 * access): what the Funding plugin 3.5.0.3 writes, statement for statement.
 * - SchemaMigration::up(): the four tables, as Laravel's PostgreSQL grammar creates them.
 * - the Installer's plugin version row (versions: plugins.generic / funding / FundingPlugin, lazy).
 * - PluginSettingsDAO: `enabled` for the context (bool).
 * - FunderDAO::insertObject(): INSERT INTO funders (funder_identification, submission_id, context_id),
 *   then updateLocaleFields(): funderName ('' locale, 'string').
 * - FunderAwardDAO::insertObject(): INSERT INTO funder_awards (funder_id, funder_award_number).
 */
function plantFundingPlugin(src, db, {contextId, submissionId, funders}) {
    const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
    const rows = funders
        .map(
            (f) => `INSERT INTO funders (funder_identification, submission_id, context_id) VALUES (${q(`http://dx.doi.org/10.13039/${f.fundref}`)}, ${Number(submissionId)}, ${Number(contextId)});
        INSERT INTO funder_settings (funder_id, locale, setting_name, setting_value, setting_type)
            VALUES (currval('funders_funder_id_seq'), '', 'funderName', ${q(f.name)}, 'string');
        INSERT INTO funder_awards (funder_id, funder_award_number) VALUES (currval('funders_funder_id_seq'), ${q(f.award)});`,
        )
        .join('\n        ');
    psql(
        src,
        db,
        `BEGIN;
        CREATE TABLE funders (funder_id bigserial NOT NULL PRIMARY KEY, funder_identification varchar(255) NOT NULL, submission_id bigint NOT NULL, context_id bigint NOT NULL);
        CREATE TABLE funder_settings (funder_setting_id bigserial NOT NULL PRIMARY KEY, funder_id bigint NOT NULL, locale varchar(14) NOT NULL DEFAULT '', setting_name varchar(255) NOT NULL, setting_value text NULL, setting_type varchar(6) NOT NULL);
        COMMENT ON COLUMN funder_settings.setting_type IS '(bool|int|float|string|object)';
        CREATE INDEX funder_settings_id ON funder_settings (funder_id);
        ALTER TABLE funder_settings ADD CONSTRAINT funder_settings_f_l_s_pkey UNIQUE (funder_id, locale, setting_name);
        CREATE TABLE funder_awards (funder_award_id bigserial NOT NULL PRIMARY KEY, funder_id bigint NOT NULL, funder_award_number varchar(255) NOT NULL);
        CREATE TABLE funder_award_settings (funding_award_setting_id bigserial NOT NULL PRIMARY KEY, funder_award_id bigint NOT NULL, locale varchar(14) NOT NULL DEFAULT '', setting_name varchar(255) NOT NULL, setting_value text NULL, setting_type varchar(6) NOT NULL);
        COMMENT ON COLUMN funder_award_settings.setting_type IS '(bool|int|float|string|object)';
        CREATE INDEX funder_award_settings_id ON funder_award_settings (funder_award_id);
        ALTER TABLE funder_award_settings ADD CONSTRAINT funder_award_settings_f_l_s_pkey UNIQUE (funder_award_id, locale, setting_name);
        INSERT INTO versions (major, minor, revision, build, date_installed, current, product_type, product, product_class_name, lazy_load, sitewide)
            VALUES (3, 5, 0, 3, now(), 1, 'plugins.generic', 'funding', 'FundingPlugin', 1, 0);
        INSERT INTO plugin_settings (plugin_name, context_id, setting_name, setting_value, setting_type)
            VALUES ('fundingplugin', ${Number(contextId)}, 'enabled', '1', 'bool');
        ${rows}
        COMMIT;`,
    );
}

/** What the database holds of the funders and the version, before or after the upgrade. */
function dbState(src, db, {settingsTable, settingsKey, contextId, submissionId}) {
    const tables = psql(src, db, "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name LIKE 'funder%' ORDER BY 1").map((r) => r[0]);
    const cols = (t) => psql(src, db, `SELECT string_agg(column_name, ',' ORDER BY ordinal_position) FROM information_schema.columns WHERE table_name = '${t}'`)[0][0];
    const out = {
        coreVersion: psql(src, db, "SELECT major||'.'||minor||'.'||revision||'.'||build FROM versions WHERE current = 1 AND product_type = 'core'").map((r) => r[0]),
        fundingPluginVersion: psql(src, db, "SELECT major||'.'||minor||'.'||revision||'.'||build FROM versions WHERE product_class_name = 'FundingPlugin' AND current = 1").map((r) => r[0]),
        tables: Object.fromEntries(tables.map((t) => [t, {columns: cols(t), rows: Number(psql(src, db, `SELECT count(*) FROM ${t}`)[0][0])}])),
        contextFundersSetting: psql(src, db, `SELECT setting_name, setting_value FROM ${settingsTable} WHERE ${settingsKey} = ${Number(contextId)} AND setting_name IN ('funders', 'funderGrantValidation')`),
        fundingPluginSettings: psql(src, db, "SELECT setting_name, setting_value FROM plugin_settings WHERE plugin_name = 'fundingplugin'"),
    };
    if (tables.includes('funders') && /\bror\b/.test(out.tables.funders.columns)) {
        out.funders = psql(src, db, `SELECT funder_id, submission_id, ror, seq FROM funders WHERE submission_id = ${Number(submissionId)} ORDER BY funder_id`);
        out.fundersElsewhere = Number(psql(src, db, `SELECT count(*) FROM funders WHERE submission_id <> ${Number(submissionId)}`)[0][0]);
        out.funderSettings = psql(src, db, `SELECT s.funder_id, s.locale, s.setting_name, s.setting_value FROM funder_settings s JOIN funders f ON f.funder_id = s.funder_id WHERE f.submission_id = ${Number(submissionId)} ORDER BY 1, 3`);
    }
    return out;
}

/** The app's own upgrade tool (`php tools/upgrade.php upgrade`) under the scratch config. */
function upgrade(root, scratch, label) {
    const started = Date.now();
    const r = spawnSync('php', ['tools/upgrade.php', 'upgrade'], {
        cwd: root,
        env: {...process.env, PKP_CONFIG_FILE: scratch.configFile},
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        timeout: 600_000,
    });
    const output = `${r.stdout || ''}${r.stderr || ''}`;
    fs.writeFileSync(path.join(scratch.dir, `${label}.log`), output);
    const lines = output.split('\n');
    const migrations = lines.filter((l) => /\[migration: /.test(l));
    return {
        exit: r.status,
        seconds: Math.round((Date.now() - started) / 1000),
        errorLine: flat(lines.find((l) => /^ERROR: /.test(l)), 1200),
        successLine: flat(lines.find((l) => /^Successfully upgraded/.test(l))),
        lastMigration: flat(migrations[migrations.length - 1], 300),
        funderLines: lines.filter((l) => /WARNING: (Funder|Fundref)|^Merged \d+ funders|funder/i.test(l) && !/Missing locale key|\[migration: /.test(l)).slice(0, 20).map((l) => flat(l, 500)),
        afterLastMigration: lines.slice(lines.lastIndexOf(migrations[migrations.length - 1]) + 1).filter((l) => l.trim() && !/^Missing locale key/.test(l)).slice(0, 8).map((l) => flat(l, 400)),
        log: path.relative(REPO, path.join(scratch.dir, `${label}.log`)),
    };
}

/** A php -S server of the walk's own on the app root, under the scratch config. */
async function startServer(root, scratch) {
    const log = fs.openSync(scratch.serverLog, 'a');
    const child = spawn('php', ['-d', 'max_execution_time=120', '-S', `127.0.0.1:${scratch.port}`, '-t', root], {
        cwd: root,
        env: {...process.env, PKP_CONFIG_FILE: scratch.configFile},
        stdio: ['ignore', log, log],
        detached: false,
    });
    for (let i = 0; i < 60; i++) {
        try {
            await fetch(scratch.baseURL, {redirect: 'manual', signal: AbortSignal.timeout(5000)});
            return child;
        } catch {
            await sleep(500);
        }
    }
    child.kill('SIGTERM');
    throw new Error(`the walk's own server on ${scratch.baseURL} did not answer`);
}

/** Lines of the walk's server log naming an error (PHP fatal, exception, a 5xx). */
function serverErrors(scratch) {
    if (!fs.existsSync(scratch.serverLog)) return [];
    return fs
        .readFileSync(scratch.serverLog, 'utf8')
        .split('\n')
        .filter((l) => /fatal|exception|error|\[5\d\d\]|: 5\d\d /i.test(l) && !/Missing locale key/.test(l))
        .map((l) => flat(l, 500))
        .slice(0, 30);
}

module.exports = {REPO, SUBMISSION, FUNDERS, flat, sleep, source35, psql, scratchCopy, dropScratch, writeConfig, plantFundingPlugin, dbState, upgrade, startServer, serverErrors};
