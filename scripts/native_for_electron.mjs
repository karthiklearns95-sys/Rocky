// Check that the SQLite library (better-sqlite3) works inside Electron.   npm run native
// Runs automatically after `npm install`.
//
// Since better-sqlite3 13 the package ships one prebuilt file per platform made with Node-API, which
// works in plain Node and in Electron alike, so nothing has to be downloaded or compiled any more.
// This only checks it (the knowledge graph would otherwise switch itself off silently). The tests run
// inside Electron too (npm test), so they check exactly what the app uses.
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'package.json'));
const PROBE = "try{const D=require('better-sqlite3');new D(':memory:').exec('CREATE VIRTUAL TABLE t USING fts5(x)');console.log('OK')}catch(e){console.log('FAIL '+e.message.split('\\n').slice(0,2).join(' '))}";

function electronInfo() {
  try {
    const bin = require('electron');
    if (!fs.existsSync(bin)) return null;
    return { bin, version: require('electron/package.json').version };
  } catch { return null; }
}
const worksInElectron = (bin) => spawnSync(bin, ['-e', PROBE], { cwd: root, encoding: 'utf8', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }).stdout?.trim() || 'FAIL no output';

const el = electronInfo();
if (!el) { console.log('[native] Electron is not installed yet; nothing to do.'); process.exit(0); }
const sqliteDir = path.dirname(require.resolve('better-sqlite3/package.json'));

const result = worksInElectron(el.bin);
if (result === 'OK') { console.log(`[native] better-sqlite3 works in Electron ${el.version}.`); process.exit(0); }

// A locally compiled build is loaded before the prebuilt one (better-sqlite3 13.2), so a leftover
// build for another runtime is the usual cause. Never fail `npm install` over this.
const leftover = path.join(sqliteDir, 'build');
console.warn(`[native] better-sqlite3 does not load inside Electron ${el.version} (${result}).`);
if (fs.existsSync(leftover)) console.warn(`[native] Fix: delete the folder ${leftover} (an old compiled build), then npm run doctor`);
else console.warn('[native] Fix: delete node_modules\\better-sqlite3, run npm install again, then npm run doctor');
process.exit(0);
