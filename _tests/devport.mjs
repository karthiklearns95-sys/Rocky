/** npm run dev frees port 5173 only from a leftover Rocky Vite: node _tests/devport.mjs */
import assert from 'assert/strict';
import http from 'http';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { isOurVite, freePort, portFree, listeners } from '../scripts/dev_port.mjs';

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); console.log(`  ✅ ${name}`); passed++; }
  catch (e) { console.error(`  ❌ ${name}\n     ${e.stack?.split('\n').slice(0, 3).join('\n     ')}`); failed++; }
}
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

console.log('\nWhich process may be closed');
await test('only Vite started from this Rocky folder (Windows and Linux command lines)', () => {
  assert.equal(isOurVite('"C:\\Program Files\\nodejs\\node.exe" F:\\Hailmary\\node_modules\\vite\\bin\\vite.js', 'F:\\Hailmary'), true);
  assert.equal(isOurVite(`node ${root}/node_modules/.bin/vite`, root), true);
  assert.equal(isOurVite('node C:\\Other\\project\\node_modules\\vite\\bin\\vite.js', 'F:\\Hailmary'), false, 'another project');
  assert.equal(isOurVite('python -m http.server 5173', 'F:\\Hailmary'), false);
  assert.equal(isOurVite('', 'F:\\Hailmary'), false);
});
await test('a free port: nothing is touched', async () => {
  const r = await freePort(5173, { free: async () => true, find: () => { throw new Error('not asked'); } });
  assert.deepEqual(r, { ok: true, message: '' });
});
await test('a leftover Rocky Vite is closed; anything else is left alone and named', async () => {
  const killed = []; let freeNow = false;
  const ours = await freePort(5173, { free: async () => freeNow, find: () => [{ pid: 42, commandLine: `node ${root}/node_modules/vite/bin/vite.js` }],
    kill: (pid) => { killed.push(pid); freeNow = true; }, wait: async () => {} });
  assert.equal(ours.ok, true); assert.deepEqual(killed, [42]); assert.match(ours.message, /Closed 1 leftover Rocky dev server/);
  const other = await freePort(5173, { free: async () => false, find: () => [{ pid: 7, commandLine: 'C:\\Apps\\Other.exe --serve' }], kill: () => { throw new Error('must not kill'); } });
  assert.equal(other.ok, false); assert.match(other.message, /another program \(PID 7: C:\\Apps\\Other\.exe/);
});

await test('a second leftover that shows up after the first is closed is closed too (the case that slipped through)', async () => {
  // Seen here: one leftover was killed, a single "is it free" check passed, and another Rocky Vite still
  // held the port. Now the port is re-checked and the holders looked up again until none is left.
  const rounds = [[{ pid: 1, commandLine: `node ${root}/node_modules/vite/bin/vite.js` }], [{ pid: 2, commandLine: `node ${root}/node_modules/.bin/vite` }], []];
  let round = 0; const killed = [];
  const r = await freePort(5173, {
    free: async () => round >= 2, find: () => rounds[Math.min(round, 2)],
    kill: (pid) => { killed.push(pid); round++; }, wait: async () => {},
  });
  assert.equal(r.ok, true, r.message);
  assert.deepEqual(killed, [1, 2]);
  assert.match(r.message, /Closed 2 leftover/);
});

console.log('\nWith real processes on this machine');
const PORT = 5199;   // not 5173, so a real dev server here is never disturbed
const waitFor = async (cond, ms = 20000) => { const t0 = Date.now(); while (!(await cond())) { if (Date.now() - t0 > ms) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 200)); } };
if (process.platform === 'win32') {
  console.log('  (the real-process checks run on Linux; on Windows they are part of TESTING.md)');
} else {
  await test('a real leftover Vite from this folder is found and closed', async () => {
    const vite = spawn(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'ignore' });
    try {
      await waitFor(async () => !(await portFree(PORT)));
      assert.ok(listeners(PORT).some((h) => h.pid === vite.pid), 'the vite process is found on the port');
      const r = await freePort(PORT);
      assert.equal(r.ok, true, r.message);
      assert.equal(await portFree(PORT), true);
    } finally { try { vite.kill(); } catch { /* gone */ } }
  });
  await test('a real unrelated server on the port is not killed', async () => {
    const srv = http.createServer((q, s) => s.end('x')).listen(PORT, '127.0.0.1');
    await waitFor(async () => !(await portFree(PORT)));
    try {
      const r = await freePort(PORT, { find: () => [{ pid: process.pid, commandLine: 'node some-other-tool.js' }], kill: () => { throw new Error('must not kill'); } });
      assert.equal(r.ok, false);
      assert.equal(await portFree(PORT), false, 'still running');
    } finally { srv.close(); }
  });
}

console.log(`\nResults: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
