import { normalizeSpoken } from '../../../resolver/appLaunchPlan.js';

/**
 * Steps Rocky must not carry out on the AI's word alone: paying, deleting, sending, closing things and
 * running commands in a terminal. Only plans the AI made are checked; the fixed rules do exactly what
 * the sentence says. Paying, deleting and terminal commands are always asked about, because the AI may
 * have the wrong target even when Grace did say "delete"; sending and closing only when she did not
 * ask for it.
 */
const PAY_OR_DELETE = /\b(pay|buy|purchase|order now|place order|checkout|check out|delete|remove|uninstall|erase|format|reset|empty (?:the )?(?:recycle )?bin|unsubscribe|transfer|deactivate)\b/;
const SEND = /\b(send|submit|post|publish|share|tweet|reply all|confirm|accept)\b/;
const TERMINAL = /\b(cmd|command prompt|powershell|terminal|run dialog|registry editor|regedit)\b/;
const DELETE_KEY = /(?:^|[+{\s])(?:del|delete)\}?$/i;
const CLOSE_KEY = /^(?:%\{f4\}|alt\s*\+?\s*f4|\^w|ctrl\s*\+?\s*w)$/i;
const CLICKS = new Set(['mouseClick', 'desktopClick', 'browserClick']);
const WRITES = new Set(['typeText', 'desktopType', 'browserType']);

/** The first risky thing in the plan, as words that fit after "Should Rocky", or null. */
export function riskyStep(plan, request) {
  const said = normalizeSpoken(request);
  let terminal = false;
  for (const { tool, input = {} } of plan || []) {
    const target = String(input.query || input.label || input.description || '').toLowerCase();
    if (['open_resource', 'focusWindow'].includes(tool)) terminal = TERMINAL.test(String(input.query || input.appName || '').toLowerCase());
    if (terminal && WRITES.has(tool)) return `type "${input.text}" in the terminal`;
    if (CLICKS.has(tool) && PAY_OR_DELETE.test(target)) return `click "${target}"`;
    if (CLICKS.has(tool) && SEND.test(target) && !SEND.test(said)) return `click "${target}"`;
    const key = String(input.key || '').trim();
    if (tool === 'pressKey' && DELETE_KEY.test(key)) return 'press Delete';
    if (tool === 'pressKey' && CLOSE_KEY.test(key) && !/\b(close|quit|exit)\b/.test(said)) return 'close that window';
    if (tool === 'browserUpload') return `attach ${input.path || 'that file'} to the page`;
  }
  return null;
}

const YES = /^(?:yes|yeah|yep|yup|sure|ok|okay|do it|go ahead|please do|confirm|correct|right)\b/;
const NO = /^(?:no|nope|don'?t|do not|stop|cancel|never ?mind|leave it|wait)\b/;

/** Her reply to "Should Rocky ...?": 'yes', 'no', or null when she said something else. */
export function yesOrNo(reply) {
  const t = normalizeSpoken(reply).replace(/^(?:hey|rocky)[\s,]+/, '');
  if (NO.test(t)) return 'no';
  return YES.test(t) && t.split(/\s+/).length <= 5 ? 'yes' : null;
}

/** One plan waiting for her answer, for a limited time. */
export class PendingPlan {
  constructor({ windowMs = 60000, now = Date.now } = {}) { this.windowMs = windowMs; this.now = now; this.waiting = null; }

  ask(plan, request, action) {
    this.waiting = { plan, request, action, at: this.now() };
    return `Should Rocky ${action}? Yes or no.`;
  }

  /** The waiting plan, once. Anything she says next (yes, no or a new command) uses it up. */
  take() {
    const w = this.waiting;
    this.waiting = null;
    return w && this.now() - w.at <= this.windowMs ? w : null;
  }
}
