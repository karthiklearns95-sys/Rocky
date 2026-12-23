/** Commands handled by fixed rules, keys, and the record of what worked. node _tests/direct.mjs */
import assert from 'assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { AppCatalog } from '../resolver/appCatalog.js';
import { directCommand } from '../brain/orchestrator/directCommands.js';
import { checkPlan } from '../brain/orchestrator/loop/planCheck.js';
import { parseKeys, describeKeys, notClosable } from '../tools/system/keys.js';
import { riskyStep, yesOrNo, PendingPlan } from '../brain/orchestrator/loop/riskCheck.js';
import { CommandLog, summarise, isComplaint } from '../services/commandLog.js';
import WorkflowCache from '../memory/workflowCache.js';

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); console.log(`  ✅ ${name}`); passed++; }
  catch (e) { console.error(`  ❌ ${name}\n     ${e.stack?.split('\n').slice(0, 3).join('\n     ')}`); failed++; }
}
const quiet = async (fn) => { const l = console.log, e = console.error; console.log = console.error = () => {}; try { return await fn(); } finally { console.log = l; console.error = e; } };

const APPS = ['Notepad', 'Spotify', 'Calculator', 'Google Chrome', 'File Explorer', 'WhatsApp', 'Visual Studio Code', 'Settings', 'Word', 'Python 3.12 (64-bit)', 'Python 3.11 (64-bit)'];
const catalog = new AppCatalog({ loader: async () => APPS.map((name, i) => ({ name, appId: `app${i}` })), storePath: null });
await quiet(() => catalog.refresh());
const plan = (s) => directCommand(s, { catalog });
const short = (s) => plan(s)?.steps.map((x) => `${x.tool}:${Object.values(x.input).join('|')}`).join(' > ') ?? null;
const cases = (o) => { for (const [say, want] of Object.entries(o)) assert.equal(short(say), want, say); };
const open = (app) => `open_resource:${app} > waitForAppReady:${app} > focusWindow:${app}`;
await quiet(async () => plan('open notepad'));

console.log('\nCommands that need no AI');
const log = console.log; // installedAppLaunchPlan logs every match
const silent = (name, fn) => test(name, () => quiet(fn));
await silent('open an app; open it and type; take a note', () => cases({
  'open notepad': open('Notepad'),
  'Rocky, can you open Notepad for me?': open('Notepad'),
  'open notepad and type Hello World.': `${open('Notepad')} > typeText:Hello World`,
  'open notepad and type hello and press enter': `${open('Notepad')} > typeText:hello > pressKey:{ENTER}`,
  'open word and type "Dear Sam, press send"': `${open('Word')} > typeText:Dear Sam, press send`,
  'take a note saying buy milk': `${open('Notepad')} > typeText:buy milk`,
  'note down my flight is at 6': `${open('Notepad')} > typeText:my flight is at 6`,
}));
await silent('search inside an app, or on a site by its address', () => cases({
  'open spotify and search for believer': `${open('Spotify')} > pressKey:^l > typeText:believer > pressKey:{ENTER}`,
  'search for believer in spotify': `${open('Spotify')} > pressKey:^l > typeText:believer > pressKey:{ENTER}`,
  'open whatsapp and search for Priya': `${open('WhatsApp')} > desktopType:search|Priya|true`,
  'search youtube for lo-fi music': 'browserOpen:https://www.youtube.com/results?search_query=lo-fi%20music',
  'find lofi on youtube': 'browserOpen:https://www.youtube.com/results?search_query=lofi',
  'open google and search for weather in pune': 'browserOpen:https://www.google.com/search?q=weather%20in%20pune',
  'google cats & dogs': 'browserOpen:https://www.google.com/search?q=cats%20%26%20dogs',
  'go to github.com': 'browserOpen:github.com',
  'open chrome and go to github.com': 'browserOpen:github.com',
  'open youtube': 'open_resource:youtube',
}));
await silent('type, keys, click, scroll, focus, close, media, tabs', () => cases({
  'type karthik in the search box': 'desktopType:search|karthik',
  'enter 42 in the amount field': 'desktopType:amount|42',
  'type hello there': 'typeText:hello there',
  'press control s': 'pressKey:control s', 'save it': 'pressKey:^s', 'new tab': 'pressKey:^t',
  'click the File menu': 'mouseClick:file', 'press save': 'mouseClick:save', 'press the home button': 'mouseClick:home',
  'scroll down': 'scroll:down|4', 'scroll up a lot': 'scroll:up|10', 'scroll to the bottom': 'pressKey:^{END}',
  'focus on chrome': 'focusWindow:Google Chrome', 'switch to vs code': 'focusWindow:Visual Studio Code',
  'close notepad': 'focusWindow:Notepad > pressKey:%{F4}',
  'pause the youtube video': 'browserMedia:pause', 'skip this song': 'pressKey:{MEDIA_NEXT}',
  'list my browser tabs': 'browserTabs:list',
}));
await silent('anything with more in it, or that needs writing or judgement, goes to the AI', () => {
  for (const s of ["don't open notepad", 'open notepad and chrome', 'open notepad and write a poem about cats', 'open word and type meeting notes and save it',
    'type hello then open chrome', 'type my name', 'type hello in notepad', 'open the pod bay doors', 'focus on my work', 'google it', 'google maps', 'open python',
    'search for spider web', 'find my notes', 'tell me a joke', 'close the deal with sam', 'click reply and type thank you', 'what is on my screen', ''])
    assert.equal(short(s), null, s);
});
await silent('every plan from the rules also passes the plan check', () => {
  for (const s of ['open notepad and type hello', 'open spotify and search for believer', 'search youtube for lo-fi music', 'open google and search for weather in pune', 'type karthik in the search box', 'focus on chrome', 'pause the youtube video', 'go to github.com', 'list my browser tabs', 'close notepad'])
    assert.equal(checkPlan(plan(s).steps, { request: s }).ok, true, `${s}: ${checkPlan(plan(s).steps, { request: s }).reason}`);
});
await silent('the reply for tabs is the list itself', () => {
  assert.equal(plan('list my browser tabs').say([{ result: { data: '1. GitHub' } }]), '1. GitHub');
});
console.log = log;

console.log('\nKeys');
await test('shortcuts in every spelling', () => {
  for (const [k, want] of Object.entries({ '^s': 'Ctrl+S', 'ctrl+s': 'Ctrl+S', 'Control S': 'Ctrl+S', 'ctrl - s': 'Ctrl+S', '%{F4}': 'Alt+F4', 'alt f4': 'Alt+F4', '^+t': 'Ctrl+Shift+T',
    'ctrl shift t': 'Ctrl+Shift+T', '{ENTER}': 'Enter', 'the enter key': 'Enter', 'page down': 'PageDown', f5: 'F5', a: 'A', 5: '5', ' ': 'Space', '^{RIGHT}': 'Ctrl+Right', 'win+d': 'Win+D', '{MEDIA_NEXT}': 'AudioNext' }))
    assert.equal(describeKeys(parseKeys(String(k)) || ['?']), want, k);
  assert.deepEqual(parseKeys(['ctrl', 'c']), ['LeftControl', 'C']);
});
await test('anything else is refused, never typed as text', () => {
  for (const k of ['hello', 'save', 'ctrl', '^', '^{NOPE}', 'ctrl+hello', '', null, 7]) assert.equal(parseKeys(k), null, String(k));
});
await test('Alt+F4 is kept away from Rocky himself and the bare desktop', () => {
  assert.ok(notClosable({ appName: 'electron', windowTitle: 'hailmary' }));
  assert.ok(notClosable({ appName: 'explorer', windowTitle: 'Program Manager' }));
  assert.ok(notClosable({ appName: 'unknown', windowTitle: 'unknown' }));
  assert.ok(notClosable(null));
  assert.equal(notClosable({ appName: 'notepad', windowTitle: 'Untitled - Notepad' }), null);
  assert.equal(notClosable({ appName: 'explorer', windowTitle: 'Downloads' }), null);
});
let gui = null;
try { gui = await import('../tools/system/guiControl.js'); } catch (e) { console.log(`  (skipped: the keyboard library does not load here: ${e.message.split('\n')[0]})`); }
if (gui) {
  const { Key } = await import('@nut-tree-fork/nut-js');
  const press = (key, win) => { const sent = []; return quiet(() => gui.pressKey({ key }, { board: { type: async (...k) => { sent.push(k); } }, activeWindow: async () => win })).then((r) => ({ r, sent })); };
  await test('the real pressKey sends the combination, not the characters', async () => {
    const { r, sent } = await press('^s');
    assert.equal(r.success, true);
    assert.deepEqual(sent, [[Key.LeftControl, Key.S]]);
  });
  await test('unknown keys and unsafe Alt+F4 send nothing and say why', async () => {
    const bad = await press('hello');
    assert.deepEqual(bad.sent, []); assert.match(bad.r.error, /doesn't know the key/);
    const self = await press('%{F4}', { appName: 'electron', windowTitle: 'hailmary' });
    assert.deepEqual(self.sent, []); assert.equal(self.r.success, false);
    const ok = await press('%{F4}', { appName: 'notepad', windowTitle: 'x' });
    assert.deepEqual(ok.sent, [[Key.LeftAlt, Key.F4]]);
  });
}

console.log('\nAsking before something that cannot be undone');
await test('paying, deleting, uploading and terminal commands are always asked about', () => {
  const S = (tool, input) => ({ tool, input });
  assert.equal(riskyStep([S('mouseClick', { label: 'Delete' })], 'delete the draft'), 'click "delete"');
  assert.equal(riskyStep([S('browserClick', { query: 'Buy now' })], 'buy it'), 'click "buy now"');
  assert.equal(riskyStep([S('pressKey', { key: '{DELETE}' })], 'clean this up'), 'press Delete');
  assert.equal(riskyStep([S('open_resource', { query: 'powershell' }), S('typeText', { text: 'rm -r x' })], 'tidy my folder'), 'type "rm -r x" in the terminal');
  assert.equal(riskyStep([S('browserUpload', { path: 'cv.pdf' })], 'upload cv.pdf'), 'attach cv.pdf to the page');
});
await test('sending and closing only when she did not ask for it; ordinary steps never', () => {
  const send = [{ tool: 'browserClick', input: { query: 'Send button' } }];
  assert.equal(riskyStep(send, 'write to Priya that I am late'), 'click "send button"');
  assert.equal(riskyStep(send, 'send Priya a message'), null);
  assert.equal(riskyStep([{ tool: 'pressKey', input: { key: 'alt+f4' } }], 'tidy up'), 'close that window');
  assert.equal(riskyStep([{ tool: 'pressKey', input: { key: 'alt+f4' } }], 'save and close it'), null);
  assert.equal(riskyStep([{ tool: 'open_resource', input: { query: 'notepad' } }, { tool: 'typeText', input: { text: 'delete everything' } }, { tool: 'pressKey', input: { key: '{ENTER}' } }], 'x'), null);
  assert.equal(riskyStep([{ tool: 'mouseClick', input: { label: 'Reorder rows' } }], 'x'), null);
});
await test('yes, no, or a new command; the question expires and is used up by any answer', () => {
  for (const s of ['yes', 'Yes please.', 'Rocky, go ahead', 'okay do it']) assert.equal(yesOrNo(s), 'yes', s);
  for (const s of ['no', "don't", 'No, leave it', 'cancel']) assert.equal(yesOrNo(s), 'no', s);
  for (const s of ['open notepad', 'right click the file and choose rename now', 'what time is it']) assert.equal(yesOrNo(s), null, s);
  let t = 0;
  const p = new PendingPlan({ windowMs: 60000, now: () => t });
  assert.match(p.ask([1], 'x', 'press Delete'), /^Should Rocky press Delete\?/);
  assert.equal(p.take().action, 'press Delete'); assert.equal(p.take(), null);
  p.ask([1], 'x', 'press Delete'); t = 61000; assert.equal(p.take(), null);
});

console.log('\nWhat worked and what did not');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rocky-log-'));
await test('commands are recorded once, with the time taken; "wrong" changes the last one', () => {
  let t = 1_800_000_000_000;
  const l = new CommandLog({ file: path.join(dir, 'a', 'log.jsonl'), enabled: true, now: () => t });
  const done = l.start('open notepad'); t += 1200; done({ how: 'rule', ok: true, steps: ['open_resource'] }); done({ how: 'rule', ok: false });
  t += 1000; const d2 = l.start('do magic'); t += 5000; d2({ how: 'model', ok: false, reason: 'no steps' });
  t += 1000; const d3 = l.start('search cats'); t += 2000; d3({ how: 'rule', ok: true });
  assert.equal(l.markLastWrong().said, 'search cats');
  assert.equal(l.markLastWrong(), null, 'only once');
  fs.appendFileSync(l.file, '{broken\n');
  const all = new CommandLog({ file: l.file, enabled: true }).read();
  assert.deepEqual(all.map((e) => [e.said, e.ok, e.ms]), [['open notepad', true, 1200], ['do magic', false, 5000], ['search cats', false, 2000]]);
  const s = summarise(all);
  assert.equal(s.judged, 3); assert.equal(s.ok, 1); assert.equal(s.wrong, 1); assert.equal(s.within3s, 1);
  assert.deepEqual(s.routes.rule, { count: 2, ok: 1, medianMs: 1200 });
});
await test('talk and stopped commands are not counted; nothing recorded gives no rate', () => {
  const s = summarise([{ said: 'hi', how: 'chat', ok: true, ms: 1 }, { said: 'x', how: 'model', ok: null, ms: 1 }]);
  assert.equal(s.judged, 0); assert.equal(s.rate, null);
});
await test('switched off, or a file that cannot be written, never breaks a command', () => {
  const off = new CommandLog({ file: path.join(dir, 'off.jsonl'), enabled: false });
  off.start('x')({ ok: true });
  assert.equal(fs.existsSync(off.file), false);
  const w = console.warn; console.warn = () => {};
  try { fs.writeFileSync(path.join(dir, 'f'), ''); new CommandLog({ file: path.join(dir, 'f', 'log.jsonl'), enabled: true }).start('x')({ ok: true }); } finally { console.warn = w; }
});
await test('complaints are recognised, ordinary commands are not', () => {
  for (const s of ["That didn't work.", 'no, that is wrong', "Rocky, that's not what I asked", 'that did not work', 'you got it wrong', 'That didn’t work']) assert.equal(isComplaint(s), true, s);
  for (const s of ['that is a nice song', 'what went wrong with the build', 'type that is wrong', 'open notepad', 'it works']) assert.equal(isComplaint(s), false, s);
});
await test('a plan she called wrong is not reused', () => {
  const c = new WorkflowCache(); c.cache = {}; c.save = () => {};
  quiet(() => c.set('g', { app: 'x' }, [{ tool: 'scroll', input: {} }], 'Do the thing.'));
  assert.equal(c.forget('something else'), 0);
  assert.equal(c.forget('do the thing'), 1);
  assert.deepEqual(c.cache, {});
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
