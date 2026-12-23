// How well does Rocky plan on THIS laptop, and which model is best?   (needs Ollama running)
//   node scripts/bench_planner.mjs gemma3:4b                 the way Rocky really works: fixed rules first,
//                                                            then the model, checked, with one second try
//   node scripts/bench_planner.mjs --model-only gemma3:4b    every command to the model, to compare models
// Pull the models first (ollama pull <name>). Each plan is scored on: valid steps, the plan check (does
// it do only what was asked), the tools the command needs, and seconds per plan. Nothing is executed:
// plans are only made and inspected.
import { fileURLToPath } from 'url';
import { checkPlan } from '../brain/orchestrator/loop/planCheck.js';
import { checkedPlan } from '../brain/orchestrator/loop/checkedPlan.js';

const WEB = ['browserOpen', 'browserType', 'browserClick', 'browserRead', 'browserTabs', 'browserMedia', 'browserDownload'];
const CLICK = ['mouseClick', 'desktopClick'];
const TYPE = ['typeText', 'desktopType', 'browserType'];

/** The commands, with what a right plan must contain (any of each group) and must not contain. */
export const CASES = [
  { say: 'open notepad', need: [['open_resource']], not: WEB },
  { say: 'open calculator', need: [['open_resource']], not: WEB },
  { say: 'open file explorer', need: [['open_resource']], not: WEB },
  { say: 'open notepad and type hello world', need: [['open_resource'], TYPE], text: 'hello world', not: WEB },
  { say: 'take a note saying buy milk', need: [TYPE], text: 'buy milk', not: WEB },
  { say: 'open spotify and search for believer', need: [['open_resource'], TYPE], text: 'believer' },
  { say: 'click the File menu', need: [CLICK], not: WEB },
  { say: 'click the save button', need: [CLICK], not: WEB },
  { say: 'type karthik in the search box', need: [TYPE], text: 'karthik', not: WEB },
  { say: 'press control s', need: [['pressKey']], not: WEB },
  { say: 'scroll down', need: [['scroll']], not: WEB },
  { say: 'focus on chrome', need: [['focusWindow', 'open_resource']], not: WEB },
  { say: 'turn the volume up', need: [['systemControl', 'pressKey']], not: WEB },
  { say: 'calculate 15 times 23', need: [['calculate']], not: WEB },
  { say: 'search youtube for lo-fi music', need: [['browserOpen'], ['browserType']], text: 'lo-fi' },
  { say: 'go to github.com', need: [['browserOpen']] },
  { say: 'open google and search for weather in pune', need: [['browserOpen'], ['browserType']], text: 'weather' },
  { say: 'pause the youtube video', need: [['browserMedia', 'browserClick']] },
  { say: 'list my browser tabs', need: [['browserTabs']] },
  { say: 'download the pdf on this page', need: [['browserDownload', 'browserClick']] },
  // These need the model: no fixed rule covers them.
  { say: 'open notepad and write a short poem about rain', need: [['open_resource'], TYPE], not: WEB },
  { say: 'type hello in notepad', need: [['open_resource', 'focusWindow'], TYPE], text: 'hello', not: WEB },
  { say: 'click reply and type thank you', need: [CLICK, TYPE], text: 'thank you', not: WEB },
  { say: 'open word and type meeting notes and save it', need: [['open_resource'], TYPE, ['pressKey', ...CLICK]], text: 'meeting notes', not: WEB },
  { say: 'open settings and click bluetooth', need: [['open_resource'], CLICK], not: WEB },
  { say: 'copy everything in this window', need: [['pressKey']], not: WEB },
  { say: 'play believer on youtube', need: [['browserOpen'], ['browserType']], text: 'believer' },
  { say: 'go to github.com and click sign in', need: [['browserOpen'], ['browserClick']] },
  { say: 'open wikipedia and search for black holes then open the first result', need: [['browserOpen'], ['browserType'], ['browserClick']], text: 'black holes' },
  { say: 'upload resume.pdf to this page', need: [['browserUpload']] },
];

/** Score one plan for one case. Returns { valid, checked, tools, text, ok, why }. */
export function scorePlan(c, steps) {
  const why = [];
  const valid = Array.isArray(steps) && steps.length > 0 && steps.every((s) => s && typeof s.tool === 'string');
  if (!valid) return { valid: false, checked: false, tools: false, text: false, ok: false, why: ['no valid steps'] };
  const verdict = checkPlan(steps, { request: c.say });
  if (!verdict.ok) why.push(`plan check: ${verdict.reason}`);
  const used = steps.map((s) => s.tool);
  // A search address that already contains the words ("…/results?search_query=lo-fi") needs no typing.
  const opened = steps.filter((s) => s.tool === 'browserOpen').map((s) => { try { return decodeURIComponent(String(s.input?.url || '').replace(/\+/g, ' ')).toLowerCase(); } catch { return ''; } }).join(' ');
  const inAddress = Boolean(c.text) && opened.includes(c.text);
  const missing = (c.need || []).filter((group) => !group.some((t) => used.includes(t)) && !(inAddress && group.includes('browserType')));
  const banned = used.filter((t) => (c.not || []).includes(t));
  if (missing.length) why.push(`missing ${missing.map((g) => g.join('/')).join(', ')}`);
  if (banned.length) why.push(`should not use ${[...new Set(banned)].join(', ')}`);
  const typed = steps.filter((s) => TYPE.includes(s.tool)).map((s) => String(s.input?.text || '').toLowerCase()).join(' ');
  const text = !c.text || inAddress || typed.includes(c.text);
  if (!text) why.push(`does not type "${c.text}"`);
  const tools = !missing.length && !banned.length;
  return { valid, checked: verdict.ok, tools, text, ok: verdict.ok && tools && text, why };
}

/** The steps Rocky's fixed rules give for a command, or null when it goes to the model. */
async function ruleSteps(say, catalog) {
  const { quickAnswer } = await import('../brain/quickAnswers.js');
  const { fastIntentHandler } = await import('../brain/orchestrator/loop/fastPath.js');
  const { directCommand } = await import('../brain/orchestrator/directCommands.js');
  if (quickAnswer(say)) return [{ tool: 'calculate', input: { expression: say } }];   // answered on the spot
  const instant = fastIntentHandler(say);
  if (instant?.tool) return [{ tool: instant.tool, input: instant.args }];
  return directCommand(say, { catalog })?.steps || null;
}

async function main(models, { modelOnly = false } = {}) {
  const { default: LocalProvider } = await import('../brain/aiProvider/localProvider.js');
  const { default: WorkflowPlanner } = await import('../brain/planner/workflowPlanner.js');
  const { appCatalog } = await import('../resolver/installedApps.js');
  const quiet = (fn) => async (...a) => { const l = console.log, e = console.error; console.log = console.error = () => {}; try { return await fn(...a); } finally { console.log = l; console.error = e; } };
  if (!modelOnly) await quiet(() => appCatalog.find('notepad'))().catch(() => null);   // the list of installed apps, which the rules need
  const results = [];
  for (const model of models) {
    const planner = new WorkflowPlanner(new LocalProvider(model));
    await quiet(() => planner.aiProvider.warmUp?.())();          // loading the model is not part of the score
    console.log(`\n${model}${modelOnly ? ' (model only)' : ''}`);
    const row = { model, ok: 0, valid: 0, checked: 0, tools: 0, secs: [], byModel: 0, okByModel: 0 };
    for (const c of CASES) {
      const t0 = Date.now();
      let steps = modelOnly ? null : await quiet(ruleSteps)(c.say, appCatalog);
      const how = steps ? 'rule ' : 'model';
      if (!steps) {
        const ctx = { userText: c.say, intentData: { goal: 'desktop_automation', entities: {} }, domain: 'automation' };
        const last = {};
        const r = await quiet(() => checkedPlan(ctx, async (history) => (last.plan = await planner.createPlan('desktop_automation', {}, history, 1, '', {}, c.say))))();
        steps = r.ok ? r.plan : last.plan?.steps;                // a refused plan is still scored, to show why
        row.byModel++;
      }
      const secs = (Date.now() - t0) / 1000;
      const s = scorePlan(c, steps);
      row.secs.push(secs);
      if (s.ok && how === 'model') row.okByModel++;
      for (const k of ['ok', 'valid', 'checked', 'tools']) if (s[k]) row[k]++;
      console.log(`  ${s.ok ? 'PASS' : 'FAIL'} ${secs.toFixed(1).padStart(5)}s  ${how}  ${c.say}${s.ok ? '' : `  -> ${s.why.join('; ')}`}`);
    }
    console.log(`  the model itself: ${row.okByModel} of ${row.byModel} right`);
    results.push(row);
  }
  const n = CASES.length, avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  console.log(`\n${'model'.padEnd(22)} right   valid  check  tools  avg s`);
  for (const r of results) {
    console.log(`${r.model.padEnd(22)} ${String(r.ok).padStart(2)}/${n}  ${String(r.valid).padStart(4)}  ${String(r.checked).padStart(5)}  ${String(r.tools).padStart(5)}  ${avg(r.secs).toFixed(1).padStart(5)}`);
  }
  console.log('\n"right" = valid steps + passes the plan check + uses the needed tools + types the right text.');
  console.log('To use a winner for planning only: set ROCKY_PLANNER_MODEL=<model> (or ROCKY_BRAIN_MODEL for everything).');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const models = args.filter((a) => !a.startsWith('--'));
  if (!models.length) { console.log('Usage: node scripts/bench_planner.mjs [--model-only] <model> [<model> ...]   e.g. gemma3:4b'); process.exit(1); }
  await main(models, { modelOnly: args.includes('--model-only') });
  process.exit(0);   // the app list keeps helper processes open
}
