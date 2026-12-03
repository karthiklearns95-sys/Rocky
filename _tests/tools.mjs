/** Tools that take paths or addresses from the model: node _tests/tools.mjs */
import assert from 'assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import fetchAPI, { checkEndpoint, isPrivateAddress } from '../tools/system/fetchAPI.js';
import createFileWithContent from '../tools/system/createFileWithContent.js';

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); console.log(`  ✅ ${name}`); passed++; }
  catch (e) { console.error(`  ❌ ${name}\n     ${e.stack?.split('\n').slice(0, 3).join('\n     ')}`); failed++; }
}
const quiet = async (fn) => { const l = console.log, e = console.error; console.log = console.error = () => {}; try { return await fn(); } finally { console.log = l; console.error = e; } };
const publicDns = async () => [{ address: '93.184.216.34' }];

console.log('\nfetchAPI: public addresses only');
await test('private, local and odd addresses are recognised', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.5', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '224.0.0.1', 'not-an-ip'])
    assert.equal(isPrivateAddress(ip), true, ip);
  for (const ip of ['93.184.216.34', '8.8.8.8', '172.32.0.1', '2606:4700:4700::1111']) assert.equal(isPrivateAddress(ip), false, ip);
});
await test('refused before any request: localhost (Ollama), private IPs, other schemes, embedded passwords', async () => {
  for (const e of ['http://localhost:11434/api/tags', 'http://127.0.0.1:11434/', 'http://192.168.1.1/admin', 'http://[::1]/', 'http://printer.local/',
    'file:///C:/Windows/win.ini', 'ftp://example.com/x', 'https://user:pass@example.com/', 'not a url'])
    assert.equal((await checkEndpoint(e, { lookup: publicDns })).ok, false, e);
});
await test('a public name that resolves to a private address is refused too', async () => {
  const r = await checkEndpoint('https://innocent.example/', { lookup: async () => [{ address: '93.184.216.34' }, { address: '10.0.0.7' }] });
  assert.equal(r.ok, false);
});
await test('a public address is fetched with GET only, without following redirects', async () => {
  const calls = [];
  const fetchFn = async (url, opts) => { calls.push([url, opts.method, opts.redirect]); return { ok: true, status: 200, json: async () => ({ temp: 21 }) }; };
  const r = await quiet(() => fetchAPI({ endpoint: 'https://api.example.com/weather', method: 'POST' }, { fetchFn, lookup: publicDns }));
  assert.equal(r.success, true);
  assert.match(r.data, /"temp":21/);
  assert.deepEqual(calls, [['https://api.example.com/weather', 'GET', 'manual']]);
});
await test('a redirect is reported, not followed; a refused address never reaches fetch', async () => {
  const r = await quiet(() => fetchAPI({ endpoint: 'https://api.example.com/' }, { fetchFn: async () => ({ ok: false, status: 302 }), lookup: publicDns }));
  assert.match(r.error, /redirects/);
  let called = false;
  const blocked = await quiet(() => fetchAPI({ endpoint: 'http://127.0.0.1:11434/api/generate' }, { fetchFn: async () => { called = true; }, lookup: publicDns }));
  assert.equal(blocked.success, false);
  assert.equal(called, false);
});

console.log('\ncreateFileWithContent: only directly on the Desktop');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'rocky-files-'));
fs.mkdirSync(path.join(home, 'Desktop'));
const make = (fileName) => quiet(() => createFileWithContent({ fileName, content: 'hi' }, { home, open: () => {} }));
await test('a plain file name is created on the Desktop', async () => {
  const r = await make('notes.txt');
  assert.match(String(r), /created "notes.txt"/);
  assert.equal(fs.readFileSync(path.join(home, 'Desktop', 'notes.txt'), 'utf8'), 'hi');
});
await test('paths that would leave the Desktop are refused and nothing is written', async () => {
  for (const bad of ['../escape.txt', '..\\..\\escape.txt', 'sub/dir.txt', path.join(home, 'abs.txt'), 'C:\\Windows\\x.txt', '..', 'a<b>.txt', 'bad\u0001.txt']) {
    const r = await make(bad);
    assert.equal(r.success, false, bad);
  }
  assert.deepEqual(fs.readdirSync(home).sort(), ['Desktop']);
  assert.deepEqual(fs.readdirSync(path.join(home, 'Desktop')), ['notes.txt']);
});
fs.rmSync(home, { recursive: true, force: true });

console.log(`\nResults: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
