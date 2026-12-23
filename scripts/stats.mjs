// How well does Rocky really work?   npm run stats          (all commands so far)
//                                    npm run stats -- 7     (the last 7 days)
// Reads data/command_log.jsonl, which Rocky writes on this computer only.
import { CommandLog, summarise } from '../services/commandLog.js';

const days = Number(process.argv[2]) || 0;
const log = new CommandLog();
const entries = log.read().filter((e) => !days || Date.now() - Date.parse(e.t) < days * 86400000);
const s = summarise(entries);
const pct = (x) => (x === null ? '-' : `${Math.round(x * 100)}%`);
const secs = (ms) => `${(ms / 1000).toFixed(1)}s`;
const NAMES = {
  quick: 'answered directly', move: 'moving Rocky', instant: 'instant commands', rule: 'fixed rules', router: 'example phrases',
  cache: 'saved plans', model: 'planned by the AI', research: 'questions', unknown: 'other',
};

if (!s.judged) {
  console.log(`No commands recorded${days ? ` in the last ${days} days` : ' yet'}. Use Rocky for a while, then run this again.`);
} else {
  console.log(`\nRocky's real results${days ? `, last ${days} days` : ''}   (goal: 90% that work, within 3 seconds)\n`);
  console.log(`  worked           ${pct(s.rate)}   ${s.ok} of ${s.judged} commands`);
  console.log(`  within 3 seconds ${pct(s.within3s)}   of those that worked (typical: ${secs(s.medianMs)})`);
  if (s.wrong) console.log(`  you said "wrong" ${s.wrong} times`);
  console.log('\n  how it was handled     commands  worked  typical time');
  for (const [how, r] of Object.entries(s.routes).sort((a, b) => b[1].count - a[1].count)) {
    console.log(`  ${(NAMES[how] || how).padEnd(22)} ${String(r.count).padStart(8)}  ${pct(r.ok / r.count).padStart(6)}  ${secs(r.medianMs).padStart(8)}`);
  }
  if (s.failures.length) {
    console.log('\n  What failed most:');
    for (const f of s.failures.slice(0, 10)) console.log(`  ${String(f.count).padStart(3)}x  "${f.said}"${f.reason ? `  (${f.reason})` : ''}`);
  }
  console.log('');
}
