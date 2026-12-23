// Moving the avatar by voice: the phrases people use, and what speech recognition makes of them.
//   node _tests/fastpath.mjs
import assert from 'assert/strict';

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✅ ${name}`); }
  catch (err) { failed++; console.log(`  ❌ ${name}\n     ${err.message}`); }
}

const { parseMove, parseVolume, fastIntentHandler } = await import('../brain/orchestrator/loop/fastPath.js');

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

await test('volume in the words people use', () => {
  const up = ['volume up', 'turn the volume up', 'turn up the volume', 'Rocky, turn it up a bit.', 'make it louder', 'louder please', 'increase the volume', 'can you turn the sound up'];
  const down = ['volume down', 'turn the volume down', 'turn down the volume', 'make it quieter', 'lower the volume', 'turn it down a little'];
  for (const s of up) assert.equal(parseVolume(s), 'volume up', s);
  for (const s of down) assert.equal(parseVolume(s), 'volume down', s);
  for (const s of ['mute', 'unmute', 'mute the sound', 'mute my laptop']) assert.equal(parseVolume(s), 'mute', s);
  assert.equal(parseVolume('set the volume to 30'), 'volume 30');
  assert.equal(parseVolume('volume 30%'), 'volume 30');
  assert.equal(parseVolume('turn the volume down to 20 percent'), 'volume 20');
  assert.equal(parseVolume('volume 300'), null);
});
await test('sentences that only contain such a word do nothing by accident', () => {
  for (const s of ['how long is my commute', 'mute the youtube video', 'open the screenshot folder', 'do not close this window', 'turn the page up', 'what is a sound volume'])
    assert.equal(fastIntentHandler(s), null, s);
  assert.equal(fastIntentHandler('take a screenshot of my screen').tool, 'takeScreenshot');
  assert.equal(fastIntentHandler('please close this window').args.key, '%{F4}');
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
