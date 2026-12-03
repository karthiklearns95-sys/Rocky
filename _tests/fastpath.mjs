// Moving the avatar by voice: the phrases people use, and what speech recognition makes of them.
//   node _tests/fastpath.mjs
import assert from 'assert/strict';

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✅ ${name}`); }
  catch (err) { failed++; console.log(`  ❌ ${name}\n     ${err.message}`); }
}

const { parseMove, fastIntentHandler } = await import('../brain/orchestrator/loop/fastPath.js');

await test('the old commands still work', () => {
  assert.equal(parseMove('move to center'), 'center');
  assert.equal(parseMove('move top left'), 'top left');
  assert.equal(parseMove('move to bottom right'), 'bottom right');
});
await test('"come back" and friends bring Rocky to the middle', () => {
  for (const s of ['come back', 'Come here.', 'rocky come back', 'come back please', 'come to me', 'go to the middle', 'move to the centre', 'come back to the center'])
    assert.equal(parseMove(s), 'center', s);
});
await test('other verbs reach the corners', () => {
  assert.equal(parseMove('go to the top right'), 'top right');
  assert.equal(parseMove('walk to bottom left'), 'bottom left');
});
await test('what Whisper heard on the laptop for "move to center" still works', () => {
  for (const s of ['photo center', 'of the counter center', 'move to centre.'])
    assert.equal(parseMove(s), 'center', s);
});
await test('requests that only mention the center are left alone', () => {
  for (const s of ['open photo center', 'click the button in the center', 'search for the shopping centre near me', 'what is the center of the earth made of', 'come back later to check the build', 'centered text'])
    assert.equal(parseMove(s), null, s);
});
await test('the fast path uses it', () => {
  assert.deepEqual(fastIntentHandler('come back'), { moveCommand: 'center' });
  assert.deepEqual(fastIntentHandler('photo center'), { moveCommand: 'center' });
  assert.equal(fastIntentHandler('open photo center'), null);
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
