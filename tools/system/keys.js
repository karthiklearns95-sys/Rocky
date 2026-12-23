/**
 * Turns a description of keys into the keys to press. Pure: no keyboard access here.
 *
 * Accepts the SendKeys style used in Rocky's own plans ("^s", "%{F4}", "{ENTER}") and the way people
 * and the planner write it ("ctrl+s", "Control Shift T", "alt f4", "page down", "F5", "a").
 * Anything else returns null. It must never be typed as text instead: "^s" used to be typed into the
 * document as the two characters ^ and s, while Rocky reported that he had pressed it.
 *
 * Names are nut.js Key names, modifiers first: "^+t" -> ['LeftControl', 'LeftShift', 'T'].
 */
const MODIFIERS = {
  ctrl: 'LeftControl', control: 'LeftControl', ctl: 'LeftControl',
  shift: 'LeftShift', alt: 'LeftAlt', option: 'LeftAlt',
  win: 'LeftWin', windows: 'LeftWin', window: 'LeftWin', super: 'LeftWin', cmd: 'LeftWin',
};
const SENDKEYS_MODIFIERS = { '^': 'LeftControl', '%': 'LeftAlt', '+': 'LeftShift' };

const NAMED = {
  enter: 'Enter', return: 'Enter', space: 'Space', spacebar: 'Space', 'space bar': 'Space', tab: 'Tab',
  escape: 'Escape', esc: 'Escape', backspace: 'Backspace', bs: 'Backspace', delete: 'Delete', del: 'Delete',
  insert: 'Insert', ins: 'Insert', home: 'Home', end: 'End',
  up: 'Up', 'up arrow': 'Up', 'arrow up': 'Up', arrowup: 'Up', down: 'Down', 'down arrow': 'Down', 'arrow down': 'Down', arrowdown: 'Down',
  left: 'Left', 'left arrow': 'Left', 'arrow left': 'Left', arrowleft: 'Left', right: 'Right', 'right arrow': 'Right', 'arrow right': 'Right', arrowright: 'Right',
  pgup: 'PageUp', pageup: 'PageUp', 'page up': 'PageUp', pgdn: 'PageDown', pagedown: 'PageDown', 'page down': 'PageDown',
  'print screen': 'Print', printscreen: 'Print', prtsc: 'Print', 'caps lock': 'CapsLock', capslock: 'CapsLock',
  plus: 'Equal', minus: 'Minus', '=': 'Equal', '-': 'Minus', '.': 'Period', ',': 'Comma', '/': 'Slash', ';': 'Semicolon', "'": 'Quote',
  '[': 'LeftBracket', ']': 'RightBracket', '\\': 'Backslash', '`': 'Grave',
  media_play_pause: 'AudioPlay', media_stop: 'AudioStop', media_next: 'AudioNext', media_prev: 'AudioPrev',
  volume_mute: 'AudioMute', volume_down: 'AudioVolDown', volume_up: 'AudioVolUp',
};

/** One non-modifier key -> its nut.js name, or null. */
function keyName(word) {
  const w = String(word).trim().toLowerCase();
  if (NAMED[w]) return NAMED[w];
  if (/^[a-z]$/.test(w)) return w.toUpperCase();
  if (/^\d$/.test(w)) return `Num${w}`;
  const f = w.match(/^f\s?([1-9]|1\d|2[0-4])$/);
  return f ? `F${f[1]}` : null;
}

export function parseKeys(input) {
  if (Array.isArray(input)) return parseKeys(input.map(String).join('+'));
  if (typeof input !== 'string' || input === '') return null;
  if (input === ' ') return ['Space'];
  const raw = input.trim();

  // SendKeys: any of ^ % + in front, then one key or {NAME}
  const send = raw.match(/^([\^%+]*)(?:\{([^{}]+)\}|(.))$/s);
  if (send) {
    const key = keyName(send[2] ?? send[3]);
    return key ? [...new Set([...send[1]].map((m) => SENDKEYS_MODIFIERS[m]))].concat(key) : null;
  }

  // Words: "ctrl+s", "ctrl - s", "control shift t", "the enter key", "page down". Not "the home
  // button": that is something on the screen to click.
  let words = raw.toLowerCase()
    .replace(/^(?:the\s+)?(.+?)(?:\s+keys?)?$/, '$1')
    .replace(/\s*\+\s*|\s+and\s+|\s*-\s*(?=\S)/g, ' ')
    .split(/\s+/).filter(Boolean);
  const mods = [];
  while (words.length && MODIFIERS[words[0]]) mods.push(MODIFIERS[words.shift()]);
  if (!words.length) return mods.length === 1 && mods[0] === 'LeftWin' ? mods : null;   // the Windows key alone is a real request
  const key = keyName(words.join(' '));
  return key ? [...new Set(mods)].concat(key) : null;
}

/** "LeftControl, S" -> "Ctrl+S", for messages. */
export const describeKeys = (names) => names
  .map((n) => n.replace(/^Left(?=Control|Shift|Alt|Win)/, '').replace(/^Control$/, 'Ctrl').replace(/^Num(?=\d)/, ''))
  .join('+');

/** Alt+F4: closes whatever window is in front, so the caller must know which one that is. */
export const closesWindow = (names) => names.length === 2 && names[0] === 'LeftAlt' && names[1] === 'F4';

/**
 * Is this window one that Alt+F4 must not reach? On Rocky's own window it would quit Rocky; on the
 * bare desktop or taskbar it opens the Windows shut-down box. Returns the reason, or null.
 */
export function notClosable(win) {
  const app = String(win?.appName || '').toLowerCase();
  const title = String(win?.windowTitle || '').trim().toLowerCase();
  if (!app || app === 'unknown') return "Rocky can't tell which window is in front, so he closed nothing.";
  if (['electron', 'rocky', 'hailmary'].includes(app)) return 'only Rocky himself is in front, so he closed nothing.';
  if (app === 'explorer' && ['', 'unknown', 'program manager'].includes(title)) return 'no window is in front, only the desktop.';
  return null;
}
