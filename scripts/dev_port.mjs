// Runs before `npm run dev` (the "predev" script): make sure port 5173 is free for Vite.
//
// A Rocky dev server left behind by a closed terminal keeps 5173, and the next `npm run dev` failed
// with "Port 5173 is already in use". This closes such a leftover, but ONLY when the process on the
// port is Vite started from this Rocky folder. Anything else on the port is reported, never killed.
import net from 'net';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PORT = 5173;   // fixed in vite.config.js and the dev script's wait-on

/** Is the port free right now, on IPv4 AND IPv6? ("localhost" can mean either; Vite may hold just one.) */
export async function portFree(port) {
  const tryHost = (host) => new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', (e) => resolve(e.code === 'EADDRNOTAVAIL' || e.code === 'EAFNOSUPPORT'));   // no IPv6 here: fine
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(port, host);
  });
  return (await tryHost('127.0.0.1')) && (await tryHost('::1'));
}

/** Should this process be closed? Only Vite started from this project folder. */
export function isOurVite(commandLine, projectRoot = root) {
  const cmd = String(commandLine || '').toLowerCase().replace(/\\/g, '/');
  const here = projectRoot.toLowerCase().replace(/\\/g, '/');
  return /vite/.test(cmd) && cmd.includes(here);
}

/** Who listens on the port: [{ pid, commandLine }]. Windows via PowerShell, elsewhere via ss/lsof. */
export function listeners(port, { platform = process.platform, run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) } = {}) {
  try {
    if (platform === 'win32') {
      const ps = `Get-NetTCPConnection -LocalPort ${Number(port)} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $p = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $_.OwningProcess); "$($_.OwningProcess)\t$($p.CommandLine)" }`;
      return parse(run('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps]));
    }
    let pids = [];
    try { pids = run('lsof', ['-nP', `-iTCP:${Number(port)}`, '-sTCP:LISTEN', '-t']).split(/\s+/).filter(Boolean); }
    catch { pids = [...run('ss', ['-ltnpH', `sport = :${Number(port)}`]).matchAll(/pid=(\d+)/g)].map((m) => m[1]); }
    return [...new Set(pids)].map((pid) => {
      let commandLine = '';
      try { commandLine = run('ps', ['-o', 'args=', '-p', pid]).trim(); } catch { /* gone */ }
      if (!commandLine.includes(root)) {
        try { commandLine += ` (cwd ${run('readlink', [`/proc/${pid}/cwd`]).trim()})`; } catch { /* not Linux */ }
      }
      return { pid: Number(pid), commandLine };
    });
  } catch {
    return [];
  }
}
const parse = (out) => String(out).split(/\r?\n/).filter(Boolean).map((l) => {
  const [pid, ...rest] = l.split('\t');
  return { pid: Number(pid), commandLine: rest.join('\t') };
}).filter((x) => x.pid > 0);

/** Free the port if a leftover Rocky Vite holds it. Returns { ok, message }. */
export async function freePort(port = PORT, { find = listeners, kill = (pid) => process.kill(pid), free = portFree, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if (await free(port)) return { ok: true, message: '' };
  const holders = find(port);
  if (!holders.length) return { ok: false, message: `Port ${port} is in use, and Rocky could not tell by what. Close the other program, then run npm run dev again.` };
  const others = holders.filter((h) => !isOurVite(h.commandLine));
  if (others.length) {
    return { ok: false, message: `Port ${port} is used by another program (PID ${others[0].pid}: ${others[0].commandLine.slice(0, 120) || 'unknown'}). It is not Rocky's, so it was left alone. Close it, then run npm run dev again.` };
  }
  // Close them, then look again: there can be more than one leftover (one on IPv4, one on IPv6).
  const closed = [];
  for (let round = 0; round < 5; round++) {
    const ours = find(port).filter((h) => isOurVite(h.commandLine));
    for (const h of ours) { try { kill(h.pid); closed.push(h.pid); } catch { /* already gone */ } }
    for (let i = 0; i < 8; i++) {
      if (await free(port)) return { ok: true, message: `Closed ${closed.length} leftover Rocky dev server(s) on port ${port} (PID ${closed.join(', ')}).` };
      await wait(250);
    }
    const left = find(port);
    if (left.some((h) => !isOurVite(h.commandLine))) {
      const o = left.find((h) => !isOurVite(h.commandLine));
      return { ok: false, message: `Port ${port} is still used by another program (PID ${o.pid}: ${o.commandLine.slice(0, 120) || 'unknown'}). It is not Rocky's, so it was left alone.` };
    }
  }
  return { ok: false, message: `A leftover Rocky dev server holds port ${port} and did not close. End it in Task Manager (PID ${closed.join(', ')}).` };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = await freePort();
  if (r.message) console.log(`[dev] ${r.message}`);
  process.exit(r.ok ? 0 : 1);
}
