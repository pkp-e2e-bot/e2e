// U62 I07B: a minimal theme plugin package of our own (no third-party code), built at run time.
// Its parent is the app's "Default Theme"; it overrides `frontend/components/header.tpl` (the header every public
// page includes) with a copy of the app's own file that also includes `frontend/components/<product>_searchForm.tpl`,
// a template only this theme ships, the shape of a gallery theme that ships its own header and search form.
// Requiring this runs nothing.
const fs = require('fs');
const path = require('path');
const {execFileSync} = require('child_process');

const HEADER = 'frontend/components/header.tpl';

/** A theme's names from its product name (lower-case letters and digits). */
function themeNames(product) {
    const className = `${product.charAt(0).toUpperCase()}${product.slice(1)}ThemePlugin`;
    return {product, className, id: className.toLowerCase(), marker: `${product}-marker`, onlyTpl: `frontend/components/${product}_searchForm.tpl`};
}

/**
 * Build the package from the app at `appRoot` (its own header template is copied) and return its path.
 * @param {string} outDir
 * @param {{appRoot: string, product: string, displayName: string}} spec
 */
function buildTheme(outDir, {appRoot, product, displayName}) {
    const {className, marker, onlyTpl} = themeNames(product);
    const original = fs.readFileSync(path.join(appRoot, 'lib/pkp/templates', HEADER), 'utf8');
    const anchor = /(\{include file="frontend\/components\/skipLinks\.tpl"\})/;
    if (!anchor.test(original)) throw new Error(`no skipLinks include in ${HEADER}`);
    const override = original.replace(anchor, `$1\n\t\t\t{include file="${onlyTpl}"}`);
    const src = path.join(outDir, `src-${product}`);
    fs.rmSync(src, {recursive: true, force: true});
    const files = {
        'version.xml': `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE version SYSTEM "../../../lib/pkp/dtd/pluginVersion.dtd">
<version>
	<application>${product}</application>
	<type>plugins.themes</type>
	<release>1.0.0.0</release>
	<date>2026-12-07</date>
	<lazy-load>1</lazy-load>
	<class>${className}</class>
</version>
`,
        [`${className}.php`]: `<?php
namespace APP\\plugins\\themes\\${product};

use PKP\\plugins\\ThemePlugin;

class ${className} extends ThemePlugin
{
    public function init()
    {
        $this->setParent('defaultthemeplugin');
    }

    public function getDisplayName()
    {
        return '${displayName}';
    }

    public function getDescription()
    {
        return 'A scratch theme of the U62 I07B claim check: the Default Theme with its own header and search form.';
    }
}
`,
        'index.php': `<?php
require_once __DIR__ . '/${className}.php';
return new \\APP\\plugins\\themes\\${product}\\${className}();
`,
        [`templates/${HEADER}`]: override,
        [`templates/${onlyTpl}`]: `<div id="${marker}" class="${marker}">${displayName}: the theme's own search form</div>\n`,
    };
    for (const [rel, body] of Object.entries(files)) {
        const file = path.join(src, product, rel);
        fs.mkdirSync(path.dirname(file), {recursive: true});
        fs.writeFileSync(file, body);
    }
    const out = path.join(outDir, `${product}.tar.gz`);
    execFileSync('tar', ['--format', 'ustar', '-czf', out, '-C', src, product], {env: {...process.env, COPYFILE_DISABLE: '1'}});
    return out;
}

/** The theme's folder under the app root if it is there (null otherwise). */
function themeFolder(appRoot, product) {
    const dir = path.join(appRoot, 'plugins', 'themes', product);
    return fs.existsSync(dir) ? dir : null;
}

module.exports = {HEADER, themeNames, buildTheme, themeFolder};
