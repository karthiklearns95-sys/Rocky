import { normalizeSpoken } from '../../../resolver/appLaunchPlan.js';

/**
 * Does this plan actually do what Grace asked? Checked before anything runs.
 *
 * The small planning model sometimes produces a plan for something else entirely: "click File" became
 * a Google search for "YouTube tutorial coding" (it copied the example in its instructions), and
 * "open notepad" ended with typing "hello world" and pressing Enter. Those plans ran, "succeeded" and
 * were saved for reuse. This check catches the patterns seen on the real laptop:
 *
 *   - web steps (browser, web search) for a request that says nothing about the web
 *   - typing text she never said, when she did not ask for anything to be written
 *   - template placeholders ("<APP>") that were never filled in
 *   - half a plan: "open spotify and search for believer" without opening Spotify, or a search that
 *     never enters what to search for
 *   - steps that only waste time: looking at the screen when she did not ask, waiting for an app
 *     that the plan never opens
 *
 * Harmless extras are dropped; a plan that would do something she did not ask for is refused.
 *
 * @returns {{ ok: boolean, plan: Array, reason?: string, dropped: string[] }}
 */

const WEB_TOOLS = new Set(['browserOpen', 'browserClick', 'browserType', 'browserRead', 'browserTabs', 'browserMedia', 'browserDownload', 'browserUpload', 'webSearch', 'fetchAPI']);
const TYPING_TOOLS = new Set(['typeText', 'desktopType', 'browserType']);

// Words that put a request on the web by themselves.
const WEB_WORDS = /\b(web|website|site|online|internet|browser|google|look up|lookup|youtube|gmail|whatsapp web|wikipedia|amazon|netflix|reddit|twitter|instagram|facebook|linkedin|github|url|link|download|upload|tab|tabs|video|news|page)\b|https?:\/\/|\b[\w-]+\.(com|org|net|io|ai|dev|in|co|edu|gov)\b/;
// "search" and browser names only sometimes do: "type karthik in the search box", "focus on chrome" and
// "open spotify and search for believer" are about the app on the screen, and were planned as web tasks.
const SEARCHING = /\bsearch\b(?!\s+(?:box|bar|field|button|icon|input))/;
const BROWSER_NAME = /\b(chrome|edge|firefox|brave)\b/;
const ABOUT_AN_APP = /^(?:please\s+)?(?:open|launch|start|type|enter|click|press|focus|switch|close|minimi[sz]e|maximi[sz]e|scroll)\b/;

/** Is this request about the web? Decides which tools a plan may use. */
export function isWebRequest(request, entities = {}, domain = '') {
  const said = normalizeSpoken(request);
  if (domain === 'web' || domain === 'research' || WEB_WORDS.test(said)) return true;
  if (Object.values(entities || {}).some((v) => typeof v === 'string' && /https?:\/\/|\.(com|org|net|io)\b/.test(v))) return true;
  if (BROWSER_NAME.test(said)) return !/^(?:focus|switch|close|minimi[sz]e|maximi[sz]e)\b/.test(said);
  return SEARCHING.test(said) && !ABOUT_AN_APP.test(said);
}

// Words that ask for something to be written, so typed text may be composed by the model.
const WRITE_WORDS = /\b(write|type|note|jot|compose|draft|reply|message|text|send|email|mail|search|enter|fill|put|say|tell|poem|story|letter|list|paste)\b/;
const LOOK_WORDS = /\b(describe|what(?:'s| is) on|look at|see|screen|read (?:the|this|my)|what do you see|analy[sz]e)\b/;

const placeholder = (v) => typeof v === 'string' && /^\s*<[^>]+>\s*$/.test(v);
const words = (s) => normalizeSpoken(s).replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 1);

/** Is `typed` something she said (most of its words appear in her request or the extracted details)? */
function saidIt(typed, request, entities = {}) {
  const have = new Set([...words(request), ...words(Object.values(entities || {}).filter((v) => typeof v === 'string').join(' '))]);
  const w = words(typed);
  if (!w.length) return true;
  return w.filter((x) => have.has(x)).length / w.length >= 0.6;
}

/** What she asked to search for ("search youtube for lo-fi music" -> "lo-fi music"), or null. */
function searchedFor(said) {
  const m = said.match(/\bsearch\b.{0,30}?\bfor\s+(.+?)(?:\s+(?:and|then|on|in)\s.*)?$/) || said.match(/\bsearch\s+(?!for\b)(.+?)\s+(?:on|in)\s/);
  return m ? m[1].replace(/^(?:the|a|an|my|some)\s+/, '') : null;
}

/** All the words a plan types, searches for or opens. */
const planWords = (steps) => steps.map(({ input = {} }) => {
  const s = Object.values(input).filter((v) => typeof v === 'string').join(' ');
  try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch { return s; }
}).join(' ');

export function checkPlan(steps, { request = '', entities = {}, domain = '' } = {}) {
  const said = normalizeSpoken(request);
  const dropped = [];
  if (!Array.isArray(steps) || steps.length === 0) return { ok: false, plan: [], reason: 'empty plan', dropped };
  if (steps.length > 10) return { ok: false, plan: [], reason: `${steps.length} steps is far more than this request needs`, dropped };

  const webRequest = isWebRequest(request, entities, domain);
  const writeRequest = WRITE_WORDS.test(said);
  const lookRequest = LOOK_WORDS.test(said);

  for (const step of steps) {
    const input = step?.input || {};
    const unfilled = Object.entries(input).find(([, v]) => placeholder(v));
    if (unfilled) return { ok: false, plan: [], reason: `step ${step.tool} still has a template value (${unfilled[0]}: ${unfilled[1]})`, dropped };
    if (WEB_TOOLS.has(step.tool) && !webRequest) {
      return { ok: false, plan: [], reason: `the plan uses the web (${step.tool}) but the request does not mention the web`, dropped };
    }
    if (TYPING_TOOLS.has(step.tool) && input.text && !writeRequest && !saidIt(input.text, request, entities)) {
      return { ok: false, plan: [], reason: `the plan types "${input.text}", which was never said`, dropped };
    }
  }

  // The two things small models leave out most: the first half of "open X and ...", and the words to search for.
  const openFirst = said.match(/^(?:open|launch|start)\s+(.+?)\s+(?:and|then)\s/);
  if (openFirst && !steps.some((s) => ['open_resource', 'browserOpen'].includes(s.tool))) {
    return { ok: false, plan: [], reason: `the plan never opens ${openFirst[1]}`, dropped };
  }
  const search = searchedFor(said);
  if (search && !saidIt(search, planWords(steps))) {
    return { ok: false, plan: [], reason: `the plan never searches for "${search}"`, dropped };
  }

  // Harmless but useless steps: drop them.
  const opened = new Set();
  const plan = [];
  for (const step of steps) {
    const input = step.input || {};
    if (step.tool === 'open_resource' && input.query) opened.add(String(input.query).toLowerCase());
    if (step.tool === 'analyze_ui' && !lookRequest) { dropped.push('analyze_ui (she did not ask Rocky to look)'); continue; }
    if (step.tool === 'waitForAppReady' && input.appName) {
      const app = String(input.appName).toLowerCase();
      const known = [...opened].some((o) => o.includes(app) || app.includes(o)) || said.includes(app);
      if (!known) { dropped.push(`waitForAppReady "${input.appName}" (never opened)`); continue; }
    }
    plan.push(step);
  }
  if (plan.length === 0) return { ok: false, plan: [], reason: 'nothing useful left in the plan', dropped };
  return { ok: true, plan, dropped };
}
