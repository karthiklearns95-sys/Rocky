import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'command_log.jsonl');
const MAX_BYTES = 2 * 1024 * 1024;   // then the file is renamed to .old (one is kept)

/**
 * What Grace asked, how Rocky handled it, and whether it worked: one line per command in
 * data/command_log.jsonl. This is how we know Rocky's real success rate (`npm run stats`).
 *
 * It stays on this computer (data/ is never committed or sent anywhere). ROCKY_COMMAND_LOG=0 turns
 * it off. Writing it can never break or delay a command.
 *
 * `ok` means every step reported success. A step can succeed and still be the wrong thing, so when
 * she says "that didn't work" the last command is marked wrong.
 */
export class CommandLog {
  constructor({ file = FILE, enabled = process.env.ROCKY_COMMAND_LOG !== '0', now = Date.now } = {}) {
    this.file = file;
    this.enabled = enabled;
    this.now = now;
    this.last = null;   // the last finished command, for "that didn't work"
  }

  /**
   * A command starts. The returned function records how it ended; only the first call counts.
   * done({ how, ok, reason?, steps? }): how = quick | move | instant | rule | cache | router | model |
   * chat | research; ok = true | false | null (she stopped it, or there is nothing to judge).
   */
  start(said) {
    const t0 = this.now();
    let finished = false;
    return ({ how = 'unknown', ok = null, reason, steps } = {}) => {
      if (finished) return;
      finished = true;
      const entry = { t: new Date(t0).toISOString(), said: String(said), how, ok, ms: this.now() - t0 };
      if (reason) entry.reason = String(reason).replace(/\s+/g, ' ').trim().slice(0, 200);
      if (steps?.length) entry.steps = steps;
      this.last = entry;
      this._write(entry);
    };
  }

  /** She says the last command went wrong. Returns that command, or null when there is none. */
  markLastWrong() {
    const last = this.last;
    if (!last) return null;
    this.last = null;            // a second "that's wrong" must not blame an older command
    this._write({ t: new Date(this.now()).toISOString(), wrong: last.t });
    return last;
  }

  _write(entry) {
    if (!this.enabled) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      if (fs.existsSync(this.file) && fs.statSync(this.file).size > MAX_BYTES) fs.renameSync(this.file, `${this.file}.old`);
      fs.appendFileSync(this.file, `${JSON.stringify(entry)}\n`);
    } catch (err) {
      console.warn('[CommandLog] Could not write:', err.message);
    }
  }

  /** Every recorded command, with wrong ones marked { ok: false, wrong: true }. Broken lines are skipped. */
  read() {
    const byTime = new Map(), all = [];
    for (const f of [`${this.file}.old`, this.file]) {
      let text;
      try { text = fs.readFileSync(f, 'utf8'); } catch { continue; }
      for (const line of text.split('\n')) {
        let e;
        try { e = JSON.parse(line); } catch { continue; }
        if (e.wrong) {
          const target = byTime.get(e.wrong);
          if (target) Object.assign(target, { ok: false, wrong: true, reason: 'you said it was wrong' });
        } else if (e.said !== undefined) { all.push(e); byTime.set(e.t, e); }
      }
    }
    return all;
  }
}

const NOT_JUDGED = new Set(['chat']);   // talk has no right or wrong result

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };

/** Totals for the report: success rate, speed, per route, and what failed most. Pure. */
export function summarise(entries) {
  const judged = entries.filter((e) => typeof e.ok === 'boolean' && !NOT_JUDGED.has(e.how));
  const good = judged.filter((e) => e.ok);
  const routes = {};
  for (const e of judged) {
    const r = routes[e.how] ||= { count: 0, ok: 0, ms: [] };
    r.count++; if (e.ok) r.ok++; r.ms.push(e.ms);
  }
  for (const r of Object.values(routes)) { r.medianMs = median(r.ms); delete r.ms; }
  const failed = new Map();
  for (const e of judged.filter((x) => !x.ok)) {
    const key = e.said.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').trim();
    const f = failed.get(key) || { said: e.said, count: 0, reason: '' };
    f.count++; f.reason = e.reason || f.reason;
    failed.set(key, f);
  }
  return {
    total: entries.length, judged: judged.length, ok: good.length,
    rate: judged.length ? good.length / judged.length : null,
    within3s: good.length ? good.filter((e) => e.ms <= 3000).length / good.length : null,
    medianMs: median(judged.map((e) => e.ms)),
    wrong: entries.filter((e) => e.wrong).length,
    routes, failures: [...failed.values()].sort((a, b) => b.count - a.count),
  };
}

/** "That didn't work", "no, that's wrong": about the last command, not a new one. */
export const isComplaint = (text) => /^(?:(?:no|nope|rocky|hey)[\s,.!]+)*(?:that (?:did ?n[o']?t|did not|does ?n[o']?t|does not) work|it did ?n[o']?t work|it did not work|that(?:'?s| is| was) (?:wrong|not (?:right|correct|it|what i (?:said|asked(?: for)?|meant|wanted)))|you got (?:it|that) wrong|wrong one)[\s.!]*$/i
  .test(String(text || '').replace(/[‘’]/g, "'").trim());

const commandLog = new CommandLog();
export default commandLog;
