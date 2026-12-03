/** Background initiative is off by default (it produced fake "task finished" work): node _tests/initiative.mjs */
import assert from 'assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); console.log(`  ✅ ${name}`); passed++; }
  catch (e) { console.error(`  ❌ ${name}\n     ${e.stack?.split('\n').slice(0, 3).join('\n     ')}`); failed++; }
}
const quiet = async (fn) => { const l = console.log; console.log = () => {}; try { return await fn(); } finally { console.log = l; } };

// A fake home folder with Downloads/Desktop, so the engine never watches the real ones.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'rocky-home-'));
fs.mkdirSync(path.join(home, 'Downloads')); fs.mkdirSync(path.join(home, 'Desktop'));
const realHome = os.homedir; os.homedir = () => home;
delete process.env.ROCKY_INITIATIVE;
const { initiativeEngine } = await import('../brain/orchestrator/initiativeEngine.js');
const { default: config } = await import('../config/app.config.js');
const { fastIntentHandler } = await import('../brain/orchestrator/loop/fastPath.js');

console.log('\nBackground initiative (default: off)');
await test('the setting is off unless ROCKY_INITIATIVE=1', () => assert.equal(config.initiative.enabled, false));
await test('starting it watches no folders and sets no timers; a new PDF triggers nothing', async () => {
  const fired = [];
  const loop = { handleProactiveTrigger: async (p) => { fired.push(p); } };
  assert.equal(await quiet(() => initiativeEngine.start(loop)), false);
  assert.equal(initiativeEngine.watchers.length, 0);
  assert.equal(initiativeEngine.tickInterval, null);
  fs.writeFileSync(path.join(home, 'Downloads', 'report.pdf'), 'x');
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(fired, []);
});
await test('"write a python script" is a normal request, not handed to the background worker', () => {
  assert.equal(fastIntentHandler('write a python script that prints hello'), null);
});
await test('switched on explicitly, it does watch (so the switch really controls it)', async () => {
  const fired = [];
  assert.equal(await quiet(() => initiativeEngine.start({ handleProactiveTrigger: async (p) => { fired.push(p); } }, { enabled: true })), true);
  assert.equal(initiativeEngine.watchers.length, 2);
  fs.writeFileSync(path.join(home, 'Desktop', 'notes.txt'), 'x');
  for (let i = 0; i < 40 && !fired.length; i++) await new Promise((r) => setTimeout(r, 50));
  await quiet(() => initiativeEngine.stop());
  assert.equal(fired[0]?.trigger, 'file_added');
});

os.homedir = realHome;
fs.rmSync(home, { recursive: true, force: true });
console.log(`\nResults: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
