// Which model plans Rocky's tasks best on THIS laptop?   (needs Ollama running)
//   node scripts/bench_planner.mjs gemma3:4b qwen3.5:4b
// Pull the models first (ollama pull qwen3.5:4b). Each model plans the same real commands; every plan
// is scored on: valid steps, the plan check (does it do only what was asked), the tools the command
// needs, and seconds per plan. Nothing is executed: plans are only made and inspected.
import { fileURLToPath } from 'url';
import { checkPlan } from '../brain/orchestrator/loop/planCheck.js';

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
];

/** Score one plan for one case. Returns { valid, checked, tools, text, ok, why }. */
export function scorePlan(c, steps) {
  const why = [];
  const valid = Array.isArray(steps) && steps.length > 0 && steps.every((s) => s && typeof s.tool === 'string');
  if (!valid) return { valid: false, checked: false, tools: false, text: false, ok: false, why: ['no valid steps'] };
  const verdict = checkPlan(steps, { request: c.say });
  if (!verdict.ok) why.push(`plan check: ${verdict.reason}`);
  const used = steps.map((s) => s.tool);
  const missing = (c.need || []).filter((group) => !group.some((t) => used.includes(t)));
  const banned = used.filter((t) => (c.not || []).includes(t));
  if (missing.length) why.push(`missing ${missing.map((g) => g.join('/')).join(', ')}`);
  if (banned.length) why.push(`should not use ${[...new Set(banned)].join(', ')}`);
  const typed = steps.filter((s) => TYPE.includes(s.tool)).map((s) => String(s.input?.text || '').toLowerCase()).join(' ');
  const text = !c.text || typed.includes(c.text);
  if (!text) why.push(`does not type "${c.text}"`);
  const tools = !missing.length && !banned.length;
  return { valid, checked: verdict.ok, tools, text, ok: verdict.ok && tools && text, why };
}

async function main(models) {
  const { default: LocalProvider } = await import('../brain/aiProvider/localProvider.js');
  const { default: WorkflowPlanner } = await import('../brain/planner/workflowPlanner.js');
  const quiet = (fn) => async (...a) => { const l = console.log, e = console.error; console.log = console.error = () => {}; try { return await fn(...a); } finally { console.log = l; console.error = e; } };
  const results = [];
  for (const model of models) {
    const planner = new WorkflowPlanner(new LocalProvider(model));
    await quiet(() => planner.aiProvider.warmUp?.())();          // loading the model is not part of the score
    console.log(`\n${model}`);
    const row = { model, ok: 0, valid: 0, checked: 0, tools: 0, secs: [] };
    for (const c of CASES) {
      const t0 = Date.now();
      const plan = await quiet(() => planner.createPlan('desktop_automation', {}, [], 1, '', {}, c.say))();
      const secs = (Date.now() - t0) / 1000;
      const s = scorePlan(c, plan.steps);
      row.secs.push(secs);
      for (const k of ['ok', 'valid', 'checked', 'tools']) if (s[k]) row[k]++;
      console.log(`  ${s.ok ? 'PASS' : 'FAIL'} ${secs.toFixed(1).padStart(5)}s  ${c.say}${s.ok ? '' : `  -> ${s.why.join('; ')}`}`);
    }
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
  const models = process.argv.slice(2);
  if (!models.length) { console.log('Usage: node scripts/bench_planner.mjs <model> [<model> ...]   e.g. gemma3:4b qwen3.5:4b'); process.exit(1); }
  await main(models);
}
