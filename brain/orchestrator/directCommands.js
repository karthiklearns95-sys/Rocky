import { appCatalog } from '../../resolver/installedApps.js';
import { installedAppLaunchPlan, directClickPlan, normalizeSpoken } from '../../resolver/appLaunchPlan.js';
import { isKnownWebService } from '../../resolver/resourceResolver.js';
import { parseKeys, describeKeys } from '../../tools/system/keys.js';

/**
 * Everyday commands that need no AI: "open notepad and type hello", "press control s", "switch to
 * chrome", "search youtube for lo-fi", "scroll down". The sentence itself says everything, so the
 * steps come from fixed rules: instant, and right every time. The small local model got a third of
 * these wrong and took about three seconds (and the interpreter before it took a few more).
 *
 * A rule must match the WHOLE sentence. Anything with more in it, or that needs something written
 * ("write a poem"), returns null and goes to the AI as before. Pure, apart from the app catalog.
 *
 * @returns {{ kind: string, steps: Array, say: string|((history: Array) => string) } | null}
 */
export function directCommand(input, { catalog = appCatalog } = {}) {
  const text = clean(input);
  if (!text || text.length > 300) return null;
  for (const rule of [keyPress, scroll, media, tabs, website, webSearch, closeApp, focusApp, note, openAndDo, typeInto, plainType, openApp, click]) {
    const hit = rule(text, catalog);
    if (hit) return hit;
  }
  return null;
}

// ── The sentence ─────────────────────────────────────────────────────────────

/** Her words with their own capitals, without the wake word, politeness and closing punctuation. */
function clean(input) {
  return String(input ?? '')
    .replace(/[“”„‟«»]/g, '"').replace(/[‘’‚‛]/g, "'")
    .replace(/\s+/g, ' ').trim()
    .replace(/^(?:(?:hey|hi|ok|okay)\s+)?rocky\b[\s,.:!-]*/i, '')
    .replace(/^(?:(?:please|can you|could you|will you|would you|just|now)\s+)+/i, '')
    .replace(/[\s.!?,;:]+$/, '')
    .replace(/[\s,]+(?:please|for me)$/i, '')
    .trim();
}

const step = (tool, input = {}) => ({ tool, input });
const bring = (app) => [step('open_resource', { query: app }), step('waitForAppReady', { appName: app }), step('focusWindow', { appName: app })];
const ENTER = step('pressKey', { key: '{ENTER}' });

const BROWSER = /\b(?:chrome|edge|firefox|brave|opera)\b/i;

/** The installed app she named, only when it is a clear match. */
function appNamed(words, catalog) {
  const name = normalizeSpoken(words).replace(/^(?:the|my)\s+/, '').replace(/\s+(?:app|application|window)$/, '');
  if (!name) return null;
  const found = catalog.lookup(name);
  return found.best && !found.ambiguous && found.score >= 0.9 ? found.best.name : null;
}

// "…and press send", "…then open chrome": there is another command in there, so a fixed rule that
// treats the rest of the sentence as text would type the command out.
const ANOTHER_COMMAND = /\b(?:and|then)\s+(?:then\s+)?(?:save|press|click|hit|open|close|launch|start|send|search|play|select|copy|paste|delete|go|switch|scroll|submit|print|read|tell|show)\b/i;
// Things for the AI to write or look up, not words to type as they are.
const TO_COMPOSE = /^(?:me\s+)?(?:(?:a|an|some|another)\s+|(?:my|his|her|their|our|this|that|it|them|something|about|what|whatever|down)\b)/i;

/** The exact words to type, or null when she wants something composed or done as well. */
function literal(words) {
  let text = String(words || '').trim();
  const enter = /[\s,]+(?:and|then)\s+(?:then\s+)?(?:press|hit)\s+enter$/i;
  const pressEnter = enter.test(text);
  if (pressEnter) text = text.replace(enter, '');
  const quoted = text.match(/^"([^"]+)"$/) || text.match(/^'([^']+)'$/);
  if (quoted) return { text: quoted[1], pressEnter };
  if (!text || TO_COMPOSE.test(text) || ANOTHER_COMMAND.test(text)) return null;
  return { text, pressEnter };
}

// ── Keys, scrolling, media ───────────────────────────────────────────────────

const SHORTCUTS = [
  [/^(?:save|save (?:it|this|that|the file|the document|my work))$/i, '^s', 'Saved'],
  [/^copy(?: (?:it|this|that))?$/i, '^c', 'Copied'],
  [/^paste(?: (?:it|this|that))?(?: here)?$/i, '^v', 'Pasted'],
  [/^cut(?: (?:it|this|that))$/i, '^x', 'Cut'],
  [/^undo(?: (?:it|this|that))?$/i, '^z', 'Undone'],
  [/^redo(?: (?:it|this|that))?$/i, '^y', 'Redone'],
  [/^select (?:all|everything)$/i, '^a', 'All selected'],
  [/^(?:refresh|reload)(?: (?:it|this|the page|this page))?$/i, '{F5}', 'Refreshed'],
  [/^(?:open )?(?:a )?new tab$/i, '^t', 'New tab'],
  [/^close (?:this|the|that|current)? ?tab$/i, '^w', 'Tab closed'],
  [/^(?:switch|change) (?:windows?|apps?)$/i, '%{TAB}', 'Switched'],
  [/^(?:show (?:me )?(?:the |my )?desktop|minimi[sz]e (?:all|everything|all windows))$/i, 'win+d', 'Here is the desktop'],
];

function keyPress(text) {
  const named = SHORTCUTS.find(([re]) => re.test(text));
  if (named) return { kind: 'keys', steps: [step('pressKey', { key: named[1] })], say: `${named[2]}.` };
  const m = text.match(/^(?:press|hit|push)\s+(?:on\s+)?(.+)$/i);
  const keys = m && parseKeys(m[1]);
  return keys ? { kind: 'keys', steps: [step('pressKey', { key: m[1] })], say: `Rocky pressed ${describeKeys(keys)}.` } : null;
}

function scroll(text) {
  const end = text.match(/^(?:scroll|go) (?:all the way )?(?:up |down )?to the (top|bottom|end)(?: of (?:the |this )?page)?$/i);
  if (end) return { kind: 'scroll', steps: [step('pressKey', { key: end[1].toLowerCase() === 'top' ? '^{HOME}' : '^{END}' })], say: `This is the ${end[1].toLowerCase()}.` };
  const m = text.match(/^scroll(?: the page)?(?: (up|down))?(?: (?:the|this) page)?(?: (a bit|a little|a little bit|a lot|more|further))?$/i);
  if (!m) return null;
  const direction = (m[1] || 'down').toLowerCase();
  const amount = /lot/i.test(m[2] || '') ? 10 : /bit|little/i.test(m[2] || '') ? 2 : 4;
  return { kind: 'scroll', steps: [step('scroll', { direction, amount })], say: `Rocky scrolled ${direction}.` };
}

function media(text) {
  const video = text.match(/^(play|pause|stop|resume|continue|mute|unmute)\s+(?:the\s+|this\s+|my\s+)?(?:youtube\s+|browser\s+)?(?:video|youtube)$/i);
  if (video) {
    const action = { stop: 'pause', resume: 'play', continue: 'play' }[video[1].toLowerCase()] || video[1].toLowerCase();
    return { kind: 'media', steps: [step('browserMedia', { action })], say: `Video: ${action}.` };
  }
  const song = '(?:song|track|music|one)';
  const key = new RegExp(`^(?:next ${song}|(?:skip|next)(?: (?:this|the))? ${song}|play the next ${song}|skip this)$`, 'i').test(text) ? '{MEDIA_NEXT}'
    : new RegExp(`^(?:(?:play the )?(?:previous|last) ${song}|go back a ${song})$`, 'i').test(text) ? '{MEDIA_PREV}'
      : /^(?:pause|stop|resume|continue|unpause)\s+(?:the\s+|this\s+|my\s+)?(?:music|song|track|playback|spotify)$/i.test(text) ? '{MEDIA_PLAY_PAUSE}' : null;
  return key ? { kind: 'media', steps: [step('pressKey', { key })], say: key === '{MEDIA_PLAY_PAUSE}' ? 'Rocky pressed play/pause.' : 'Done. Other song.' } : null;
}

// ── The web ──────────────────────────────────────────────────────────────────

function tabs(text) {
  if (!/^(?:(?:list|show|show me|tell me|read)\s+(?:all\s+)?(?:my|the)\s+(?:open\s+)?(?:browser\s+|chrome\s+)?tabs|(?:what|which)\s+tabs\s+(?:are|do i have)\s+open)$/i.test(text)) return null;
  return { kind: 'tabs', steps: [step('browserTabs', { action: 'list' })], say: (history) => String(history.at(-1)?.result?.data || 'No tabs are open.') };
}

const ADDRESS = '(?:https?:\\/\\/)?(?:www\\.)?[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.(?:com|org|net|io|ai|dev|in|co|edu|gov|app|me|tv|uk|info)(?:\\/\\S*)?';

function website(text) {
  const m = text.match(new RegExp(`^(?:go to|open|visit|browse to|take me to|navigate to|load)\\s+(?:the\\s+)?(?:website\\s+|site\\s+)?(${ADDRESS})$`, 'i'));
  if (m) return { kind: 'website', steps: [step('browserOpen', { url: m[1] })], say: `Here is ${m[1].replace(/^https?:\/\//i, '')}.` };
  return null;
}

// Search pages that take the words in the address: nothing to find or type on the page.
const SEARCH_URL = {
  google: 'https://www.google.com/search?q=', youtube: 'https://www.youtube.com/results?search_query=',
  wikipedia: 'https://en.wikipedia.org/w/index.php?search=', github: 'https://github.com/search?q=', reddit: 'https://www.reddit.com/search/?q=',
  'google maps': 'https://www.google.com/maps/search/', maps: 'https://www.google.com/maps/search/',
  'stack overflow': 'https://stackoverflow.com/search?q=', bing: 'https://www.bing.com/search?q=', duckduckgo: 'https://duckduckgo.com/?q=',
};
const SITE = `(${Object.keys(SEARCH_URL).sort((a, b) => b.length - a.length).join('|')}|the web|the internet|online)`;

function webSearch(text) {
  const forms = [
    [new RegExp(`^(?:open|go to|launch)\\s+${SITE}\\s+(?:and|then|and then)\\s+(?:search|look)(?:\\s+(?:for|up))?\\s+(.+)$`, 'i'), 1, 2],
    [new RegExp(`^search\\s+(?:on\\s+|in\\s+)?${SITE}\\s+for\\s+(.+)$`, 'i'), 1, 2],
    [new RegExp(`^(?:search\\s+for|search|look\\s+up|look\\s+for|find)\\s+(.+?)\\s+(?:(?:on|in|using)\\s+)?(?<=\\s(?:on|in|using)\\s+|\\s(?=online))${SITE}$`, 'i'), 2, 1],
    [/^(google)\s+(.+)$/i, 1, 2],
  ];
  for (const [re, siteAt, wordsAt] of forms) {
    const m = text.match(re);
    if (!m) continue;
    const words = m[wordsAt].trim().replace(/^"(.*)"$/, '$1');
    if (!words || ANOTHER_COMMAND.test(words) || new RegExp(`^${SITE}$`, 'i').test(words)) return null;
    // "google maps" / "google drive" name a service; "google it" has nothing to search for.
    if (re.source.startsWith('^(google)') && (/^(?:it|this|that|chrome)$/i.test(words) || isKnownWebService(text))) return null;
    const site = SEARCH_URL[m[siteAt].toLowerCase()] ? m[siteAt].toLowerCase() : 'google';
    return { kind: 'web_search', steps: [step('browserOpen', { url: SEARCH_URL[site] + encodeURIComponent(words) })], say: `Here is what ${site} has for ${words}.` };
  }
  return null;
}

// ── Apps ─────────────────────────────────────────────────────────────────────

function openApp(text, catalog) {
  const steps = installedAppLaunchPlan(normalizeSpoken(text), catalog);
  if (steps) return { kind: 'open_app', steps, say: `${steps[0].input.query} is open.` };
  // A known service that is not installed as an app ("open youtube"): the resolver knows its address.
  const m = text.match(/^(?:open|launch|start|go to)\s+(?:up\s+)?(?:the\s+)?(.+)$/i);
  if (!m || !isKnownWebService(m[1]) || catalog.lookup(m[1]).best) return null;
  return { kind: 'open_site', steps: [step('open_resource', { query: m[1].toLowerCase() })], say: `${m[1]} is open.` };
}

function focusApp(text, catalog) {
  const m = text.match(/^(?:focus(?:\s+on)?|switch\s+(?:back\s+)?to|go\s+back\s+to)\s+(.+)$/i)
    || text.match(/^bring\s+(.+?)\s+(?:to\s+the\s+front|forward|up)$/i);
  const app = m && appNamed(m[1], catalog);
  return app ? { kind: 'focus_app', steps: [step('focusWindow', { appName: app })], say: `${app} is in front.` } : null;
}

/** Alt+F4 only after the app is confirmed in front; the app itself asks about unsaved work. */
function closeApp(text, catalog) {
  const m = text.match(/^(?:close|quit|exit)\s+(.+)$/i);
  const app = m && appNamed(m[1], catalog);
  return app ? { kind: 'close_app', steps: [step('focusWindow', { appName: app }), step('pressKey', { key: '%{F4}' })], say: `Rocky closed ${app}.` } : null;
}

function note(text, catalog) {
  const m = text.match(/^(?:take|make|write|add)\s+(?:a|another)\s+(?:quick\s+)?note\s*(?:saying|that says|that|to|:|,)\s*(.+)$/i)
    || text.match(/^(?:note|jot|write)\s+down\s*(?:that|:|,)?\s+(.+)$/i);
  // A note is her own words ("my flight is at six and send the form"), so only a chained save is not text.
  if (!m || /\b(?:and|then)\s+(?:then\s+)?(?:save|close)\b/i.test(m[1])) return null;
  const words = m[1].replace(/^"(.*)"$/, '$1');
  const app = appNamed('notepad', catalog);
  return app ? { kind: 'note', steps: [...bring(app), step('typeText', { text: words })], say: `Rocky wrote: ${words}.` } : null;
}

function openAndDo(text, catalog) {
  const m = text.match(/^(?:open|launch|start)\s+(?:up\s+)?(.+?)(?:\s*,\s*(?:and\s+)?(?:then\s+)?|\s+and\s+then\s+|\s+and\s+|\s+then\s+)(.+)$/i);
  const app = m && appNamed(m[1], catalog);
  if (!app) return searchInApp(text, catalog);
  const typed = m[2].match(/^(?:type|write|enter|put|note\s+down|jot\s+down|write\s+down)\s+(?:in\s+)?(.+)$/i);
  if (typed) {
    const words = literal(typed[1]);
    return words && { kind: 'open_and_type', steps: [...bring(app), step('typeText', { text: words.text }), ...(words.pressEnter ? [ENTER] : [])], say: `${app} is open, and Rocky typed it.` };
  }
  if (BROWSER.test(app)) {
    const page = website(m[2]) || webSearch(m[2]);          // "open chrome and go to github.com"
    if (page) return page;
  }
  const search = m[2].match(/^(?:search(?:\s+for)?|look\s+for|find)\s+(.+)$/i);
  return search ? appSearch(app, search[1]) : null;
}

/** "search for believer in spotify", "search spotify for believer" */
function searchInApp(text, catalog) {
  const a = text.match(/^search\s+(?:for\s+)?(.+?)\s+(?:in|on)\s+(.+)$/i);
  const b = text.match(/^search\s+(?:in\s+|on\s+)?(.+?)\s+for\s+(.+)$/i);
  const app = (a && appNamed(a[2], catalog)) || (b && appNamed(b[1], catalog));
  return app ? appSearch(app, a && appNamed(a[2], catalog) ? a[1] : b[2]) : null;
}

function appSearch(app, words) {
  const what = literal(words);
  if (!what) return null;
  // A browser's address bar searches; Spotify opens its search with Ctrl+L; elsewhere find the search box.
  const inApp = /spotify/i.test(app) || BROWSER.test(app)
    ? [step('pressKey', { key: '^l' }), step('typeText', { text: what.text }), ENTER]
    : [step('desktopType', { query: 'search', text: what.text, pressEnter: true })];
  return { kind: 'app_search', steps: [...bring(app), ...inApp], say: `Rocky searched ${app} for ${what.text}.` };
}

// ── Typing and clicking in the app in front ──────────────────────────────────

function typeInto(text) {
  const m = text.match(/^(?:type|enter|write|put|search\s+for)\s+(.+?)\s+(?:in|into|in\s+to|inside)\s+(?:the|this|that)\s+(.+?\s*(?:box|field|bar|input|search))$/i);
  const words = m && literal(m[1]);
  if (!words || m[2].split(' ').length > 5) return null;
  const field = /^address/i.test(m[2]) ? m[2] : m[2].replace(/\s+(?:box|field|bar|input)$/i, '');
  const pressEnter = words.pressEnter || /^search/i.test(text);
  return { kind: 'type', steps: [step('desktopType', { query: field, text: words.text, ...(pressEnter ? { pressEnter: true } : {}) })], say: `Rocky typed ${words.text}.` };
}

function plainType(text) {
  const m = text.match(/^type\s+(?:out\s+|in\s+)?(.+)$/i);
  // "type hello in notepad": somewhere else than the app in front. Left to the AI.
  const words = m && !/\s(?:in|into|on|to)\s+(?:the\s+)?[\w+ ]{3,20}$/i.test(m[1]) && literal(m[1]);
  return words ? { kind: 'type', steps: [step('typeText', { text: words.text }), ...(words.pressEnter ? [ENTER] : [])], say: 'Rocky typed it.' } : null;
}

function click(text) {
  const steps = directClickPlan(normalizeSpoken(text));
  return steps ? { kind: 'click', steps, say: `Rocky clicked ${steps[0].input.label}.` } : null;
}
