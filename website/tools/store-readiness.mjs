// Prints what is still a placeholder before Play submission. Read-only, changes nothing.
// Usage (repo root, after `npm install`):  node website/tools/store-readiness.mjs
// Exit code 1 while anything blocking is open.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(path.resolve('package.json'));
const ts = require('typescript');
const js = ts.transpileModule(fs.readFileSync('lib/legal.ts', 'utf8'), { compilerOptions: { module: 'commonjs', target: 'es2019' } }).outputText;
const mod = { exports: {} };
new Function('module', 'exports', js)(mod, mod.exports);
const L = mod.exports;
const app = JSON.parse(fs.readFileSync('app.json', 'utf8')).expo;

const rows = [];
const check = (name, ok, blocking, fix) => rows.push({ name, ok, blocking, fix });

check('STUDIO_EMAIL set (contact email on listing, deletion route)', !!L.STUDIO_EMAIL, true, 'lib/legal.ts: STUDIO_EMAIL = "hello@tummytimestudio.com" once the mailbox receives mail');
check('WEBSITE_LIVE true (privacy, terms, deletion pages answer)', L.WEBSITE_LIVE === true, true, 'lib/legal.ts: WEBSITE_LIVE = true after the site is deployed');
check('PUBLIC_PRIVACY_URL is https', /^https:\/\//.test(L.PUBLIC_PRIVACY_URL), true, 'lib/legal.ts: PUBLIC_WEBSITE_URL');
check('PUBLIC_DELETION_URL is https', /^https:\/\//.test(L.PUBLIC_DELETION_URL), true, 'lib/legal.ts: PUBLIC_WEBSITE_URL');
check('PARENT_SITE_URL set (parent privacy and terms links)', !!L.PARENT_SITE_URL, false, 'lib/legal.ts: PARENT_SITE_URL = "https://tummytimestudio.com" once parent privacy.html and terms.html are live');
check('Push credentials (googleServicesFile) in app.json', !!app.android?.googleServicesFile, false, 'docs/PUSH_SETUP.md. Without it, drop push claims from the listing');
check('versionCode is a positive integer', Number.isInteger(app.android?.versionCode) && app.android.versionCode > 0, true, 'app.json: android.versionCode. Raise on every Play upload');
check('CAMERA permission blocked (app never opens the camera)', (app.android?.blockedPermissions || []).includes('android.permission.CAMERA'), false, 'app.json: android.blockedPermissions');

let blockingOpen = 0;
for (const r of rows) {
  const tag = r.ok ? 'OK   ' : r.blocking ? 'TODO ' : 'NOTE ';
  console.log(`${tag} ${r.name}${r.ok ? '' : '\n        fix: ' + r.fix}`);
  if (!r.ok && r.blocking) blockingOpen++;
}
console.log(`\n${blockingOpen} blocking item(s) open. TODO = blocks Play submission, NOTE = optional or affects wording only.`);
process.exit(blockingOpen ? 1 : 0);
