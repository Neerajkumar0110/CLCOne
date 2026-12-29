#!/usr/bin/env node
/*
 * CLC Code branding for a browser VS Code build (user ask 2026-12-28: "jaha bhi
 * vs code a rha hai vaha clc code aye"). Works on both:
 *   - the laptop's `code serve-web` server  (~/.vscode/cli/serve-web/<commit>)
 *   - the VPS OpenVSCode Server            (/opt/openvscode-server)
 *
 *   node brand-editor.js                 -> brands every laptop serve-web build found
 *   node brand-editor.js <server dir>    -> brands that one build
 *
 * What it does (idempotent, original files are backed up once as *.orig-backup):
 *   1. product.json nameShort/nameLong -> "CLC Code" (window title, About,
 *      Welcome page, "Reload CLC Code" etc. all read these).
 *   2. CareerLab favicon / PWA icons / empty-editor watermark / app icon.
 *   3. workbench.html: CareerLab wordmark top-left, stock blue icon hidden.
 * Restart the editor afterwards. Re-run after the editor updates (a new
 * serve-web commit folder or a new OpenVSCode release is unbranded again).
 */
const fs = require('fs');
const path = require('path');
const os = require('os');

const NAME = process.env.CLC_EDITOR_NAME || 'CLC Code';
const SRC = __dirname;
const MARK = '<!-- clc-code-branding -->';

function backup(file) {
  const b = `${file}.orig-backup`;
  if (!fs.existsSync(b)) fs.copyFileSync(file, b);
  return b;
}

function copyIn(files, destDir) {
  if (!fs.existsSync(destDir)) return 0;
  let n = 0;
  for (const f of files) {
    const from = path.join(SRC, f);
    const to = path.join(destDir, f);
    if (!fs.existsSync(from)) continue;
    if (fs.existsSync(to)) backup(to);
    fs.copyFileSync(from, to);
    n += 1;
  }
  return n;
}

function brand(dir) {
  const product = path.join(dir, 'product.json');
  if (!fs.existsSync(product)) throw new Error(`no product.json in ${dir}`);

  // 1. product names
  const orig = JSON.parse(fs.readFileSync(backup(product), 'utf8'));
  const p = JSON.parse(fs.readFileSync(product, 'utf8'));
  p.nameShort = NAME;
  p.nameLong = NAME;
  fs.writeFileSync(product, JSON.stringify(p, null, '\t'));

  // 1b. the web build also bakes a product object into its JS bundles
  // (`nameShort:"Code",nameLong:"Visual Studio Code",applicationName:`) and the
  // browser reads THAT one, so patch it in every bundle under out/.
  const RX = /nameShort:"[^"]*",nameLong:"[^"]*",applicationName:/g;
  const REP = `nameShort:${JSON.stringify(NAME)},nameLong:${JSON.stringify(NAME)},applicationName:`;
  let bundles = 0;
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) { walk(f); continue; }
      if (!e.name.endsWith('.js')) continue;
      const pristine = fs.existsSync(`${f}.orig-backup`) ? `${f}.orig-backup` : f;
      const src = fs.readFileSync(pristine, 'utf8');
      if (!RX.test(src)) continue;
      RX.lastIndex = 0;
      backup(f);
      fs.writeFileSync(f, src.replace(RX, () => REP));
      bundles += 1;
    }
  };
  walk(path.join(dir, 'out'));

  // 2. icons + watermark
  const media = copyIn(
    ['letterpress-light.svg', 'letterpress-dark.svg', 'letterpress-hcLight.svg', 'letterpress-hcDark.svg', 'code-icon.svg'],
    path.join(dir, 'out', 'media'),
  );
  const server = copyIn(
    ['code-192.png', 'code-512.png', 'favicon.ico', 'logo-sidebar-expanded.png'],
    path.join(dir, 'resources', 'server'),
  );

  // 3. workbench.html badge, always re-patched from the pristine copy
  const wb = path.join(dir, 'out', 'vs', 'code', 'browser', 'workbench', 'workbench.html');
  let badge = false;
  if (fs.existsSync(wb)) {
    let html = fs.readFileSync(backup(wb), 'utf8');
    const m = html.match(/<body[^>]*>/);
    if (m) {
      const ins = `${m[0]}\n\t\t${MARK}\n\t\t<style>.monaco-workbench .part.titlebar .window-appicon:not(.codicon){display:none!important}</style>\n`
        + `\t\t<img src="{{WORKBENCH_WEB_BASE_URL}}/resources/server/logo-sidebar-expanded.png" alt="Career Lab Consulting" title="${NAME}"\n`
        + '\t\t\tstyle="position:fixed;top:5px;left:10px;height:24px;width:auto;z-index:2147483647;pointer-events:none;" />';
      html = html.split(m[0]).join(ins);
      fs.writeFileSync(wb, html);
      badge = true;
    }
  }
  console.log(`branded ${dir}: "${orig.nameShort}" -> "${NAME}", bundles ${bundles}, media ${media}, icons ${server}, badge ${badge}`);
}

const arg = process.argv[2];
const dirs = arg
  ? [arg]
  : (() => {
    const root = path.join(os.homedir(), '.vscode', 'cli', 'serve-web');
    if (!fs.existsSync(root)) return [];
    return fs.readdirSync(root)
      .map((d) => path.join(root, d))
      .filter((d) => fs.existsSync(path.join(d, 'product.json')));
  })();

if (!dirs.length) { console.error('no editor build found (start `code serve-web` once first)'); process.exit(1); }
for (const d of dirs) brand(d);
