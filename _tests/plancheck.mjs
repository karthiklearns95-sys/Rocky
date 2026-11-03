/** Plan check: plans must do what Grace asked (cases from the real laptop runs). node _tests/plancheck.mjs */
import assert from 'assert/strict';
import { checkPlan } from '../brain/orchestrator/loop/planCheck.js';
import WorkflowCache from '../memory/workflowCache.js';

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); console.log(`  ✅ ${name}`); passed++; }
  catch (e) { console.error(`  ❌ ${name}\n     ${e.stack?.split('\n').slice(0, 3).join('\n     ')}`); failed++; }
}
const S = (tool, input = {}) => ({ tool, input });
const googlePlan = [S('browserOpen', { url: 'https://www.google.com' }), S('browserType', { query: 'Search bar', text: 'YouTube tutorial coding', pressEnter: true }), S('browserClick', { query: 'Search button' }), S('waitForAppReady', { appName: 'Google' })];

console.log('\nRefused (would do something she did not ask)');
await test('"click File" planned as a Google search: refused', () => {
  const r = checkPlan(googlePlan, { request: 'Rocky, click File' });
  assert.equal(r.ok, false);
  assert.match(r.reason, /uses the web .* does not mention the web/);
});
await test('"what time is it" planned as a web search: refused', () => {
  assert.equal(checkPlan([S('browserOpen', { url: 'https://www.google.com' }), S('webSearch', { query: 'time' })], { request: 'what time is it' }).ok, false);
});
await test('"open notepad" that also types "hello world" + Enter: refused', () => {
  const plan = [S('open_resource', { query: 'notepad' }), S('waitForAppReady', { appName: 'notepad' }), S('focusWindow', { appName: 'notepad' }), S('desktopType', { query: 'Search box', text: 'hello world', pressEnter: true })];
  const r = checkPlan(plan, { request: 'Rocky, open notepad”' });
  assert.equal(r.ok, false);
  assert.match(r.reason, /types "hello world", which was never said/);
});
await test('a template value left in (<APP>) is refused, never typed or opened', () => {
  assert.match(checkPlan([S('open_resource', { query: '<APP>' })], { request: 'open it' }).reason, /template value/);
});
await test('absurdly long plans are refused', () => {
  assert.equal(checkPlan(Array.from({ length: 11 }, () => S('pressKey', { key: 'a' })), { request: 'press a' }).ok, false);
});

console.log('\nAccepted');
await test('web plans for web requests', () => {
  assert.equal(checkPlan([S('browserOpen', { url: 'https://youtube.com' }), S('browserType', { query: 'search', text: 'lo-fi music' })], { request: 'search youtube for lo-fi music' }).ok, true);
  for (const request of ['open github.com', 'look up the weather online', 'download the pdf', 'go to https://example.org'])
    assert.equal(checkPlan([S('browserOpen', { url: 'https://example.org' })], { request }).ok, true, request);
  // ...but on a web request too, typing text she never said is refused
  assert.equal(checkPlan([S('browserOpen', { url: 'https://github.com' }), S('browserType', { query: 'search', text: 'lo-fi music' })], { request: 'open github.com' }).ok, false);
});
await test('typing text she said, or text she asked to be written', () => {
  assert.equal(checkPlan([S('open_resource', { query: 'notepad' }), S('typeText', { text: 'buy milk' })], { request: 'open notepad and put buy milk' }).ok, true);
  assert.equal(checkPlan([S('typeText', { text: 'Roses are red, violets are blue' })], { request: 'write a poem in notepad' }).ok, true);
  assert.equal(checkPlan([S('typeText', { text: 'Priya' })], { request: 'open the chat', entities: { contact: 'Priya' } }).ok, true);
});
await test('a plain desktop plan passes untouched', () => {
  const plan = [S('open_resource', { query: 'notepad' }), S('waitForAppReady', { appName: 'notepad' }), S('focusWindow', { appName: 'notepad' })];
  const r = checkPlan(plan, { request: 'open notepad' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.plan, plan);
  assert.deepEqual(r.dropped, []);
});

console.log('\nUseless steps are dropped');
await test('looking at the screen when she did not ask; waiting for an app never opened', () => {
  const r = checkPlan([S('open_resource', { query: 'calculator' }), S('analyze_ui'), S('waitForAppReady', { appName: 'Google' }), S('waitForAppReady', { appName: 'calculator' })], { request: 'open calculator' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.plan.map((s) => s.tool), ['open_resource', 'waitForAppReady']);
  assert.equal(r.dropped.length, 2);
  assert.equal(checkPlan([S('analyze_ui')], { request: 'what is on my screen' }).ok, true, 'kept when she asks Rocky to look');
});

console.log('\nSaved plans');
await test('a saved plan is only reused for the same request (it used to match any "desktop_automation")', () => {
  const c = new WorkflowCache(); c.cache = {}; c.save = () => {};
  c.set('desktop_automation', {}, [S('open_resource', { query: 'notepad' })], 'Rocky, open notepad”');
  assert.ok(c.get('desktop_automation', {}, 'open notepad'), 'same request (wake word and punctuation ignored)');
  assert.equal(c.get('desktop_automation', {}, 'click file'), null);
  assert.equal(c.get('desktop_automation', {}), null);
  assert.ok(Object.keys(c.cache)[0].startsWith('v2::'));
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
