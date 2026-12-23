import { formatResponse } from '#brain/personality/rockyPersonality.js';
import eventBus from '#services/eventBus.js';
import getActiveWindow from '../../../automation/system/getActiveWindow.js';
import { loadDisplays } from '../../../automation/system/displays.js';
import getSystemMetrics from '../../../automation/system/getSystemMetrics.js';
import { userTextOf } from '../planUtils.js';
import { normalizeSpoken } from '../../../resolver/appLaunchPlan.js';
import { DEBUG_MODE } from './constants.js';
import config from '../../../config/app.config.js';

/**
 * Commands that need no planning at all (volume, screenshot, close window, media keys, move the
 * avatar, hand a coding task to a background worker). Pure: looks at the text only.
 * @returns {object|null} what to do, or null if this is not a fast-path command
 */
export function fastIntentHandler(input) {
  // Match on what she said, not on the interpreter's JSON (which would match its keys and entity values).
  const lower = userTextOf(input).toLowerCase().trim();
  // No chaining allowed in fast path
  if (lower.includes(' and ') || lower.includes(' then ')) return null;

  // Handing coding tasks to the background worker only when the initiative features are on: the
  // worker cannot run any step yet (see initiativeEngine.js), so otherwise this is a normal request.
  if (config.initiative?.enabled && lower.includes('write a ') && (lower.includes('script') || lower.includes('program') || lower.includes('code'))) {
      return { delegateTask: true };
  }

  // Parse goal from JSON rawInput if present
  let goal;
  try { goal = JSON.parse(input)?.goal || ''; } catch { goal = lower; }

  const volume = parseVolume(lower) || { volume_up: 'volume up', volume_down: 'volume down', mute: 'mute' }[goal];
  if (volume) return { tool: 'systemControl', args: { action: volume } };
  if (SCREENSHOT.test(politeless(lower)) || goal === 'take_screenshot') return { tool: 'takeScreenshot', args: {} };
  if (/^(?:close|exit|quit)\s+(?:(?:this|the|that|current)\s+)*(?:window|app)$/.test(politeless(lower)) || goal === 'close_app') {
    return { tool: 'pressKey', args: { key: '%{F4}' }, moveNearActiveClose: true };
  }

  // "move to the other monitor", "go to the left screen", "switch to the next display"
  const monitorMatch = lower.match(/\b(?:move|go|jump|switch|come|walk)\s+(?:over\s+)?to\s+(?:the\s+|my\s+)?(other|another|next|previous|left|right|upper|lower|top|bottom)?\s*(?:monitor|screen|display)\b/);
  if (monitorMatch) {
    const way = { other: 'next', another: 'next', next: 'next', previous: 'previous', left: 'left', right: 'right', upper: 'up', top: 'up', lower: 'down', bottom: 'down' };
    return { moveDisplay: way[monitorMatch[1]] || 'next', moveLabel: monitorMatch[1] || 'next' };
  }

  const moveCommand = parseMove(lower);
  if (moveCommand) return { moveCommand };

  const mediaCommands = ['play', 'pause', 'next', 'previous', 'skip', 'resume'];
  const isDirectMediaGoal = ['pause_music', 'resume_music', 'next_track', 'previous_track', 'play_pause'].includes(goal);
  if (mediaCommands.includes(lower) || lower === 'play music' || lower === 'pause music' || isDirectMediaGoal) {
     const key = (lower.includes('next') || goal === 'next_track') ? '{MEDIA_NEXT}'
       : (lower.includes('prev') || goal === 'previous_track') ? '{MEDIA_PREV}'
       : '{MEDIA_PLAY_PAUSE}';
     return { tool: 'pressKey', args: { key } };
  }

  return null;
}

/** Without "please", "can you", a wake word and closing punctuation: what is left must BE the command. */
const politeless = (text) => normalizeSpoken(text)
  .replace(/^(?:(?:please|can you|could you|will you|would you|just)\s+)+/, '')
  .replace(/\s+(?:please|for me|now)$/, '').trim();

const SCREENSHOT = /^(?:(?:take|grab|capture|get|make)\s+)?(?:me\s+)?(?:a\s+|another\s+)?screen\s?shot(?:\s+of\s+.+)?$/;

/**
 * "Volume up", "turn the volume up a bit", "make it louder", "set the volume to 30", "mute" -> what to
 * tell systemControl, or null. Only when the whole sentence is about the volume: "mute" used to match
 * anywhere, so "how long is my commute" muted the laptop. Exported for tests.
 */
export function parseVolume(text) {
  const t = politeless(text).replace(/\s+(?:a (?:little|bit|little bit|lot)|slightly|more)$/, '').replace(/%| percent$/, '').trim();
  const sound = '(?:(?:the|my|your|system|computer|laptop)\\s+)*(?:volume|sound|audio)';
  const is = (re) => new RegExp(`^(?:${re})$`).test(t);
  const level = t.match(new RegExp(`^(?:(?:set|turn|put|change|make|bring)\\s+)?${sound}\\s+(?:(?:up|down)\\s+)?(?:to|at)?\\s*(\\d{1,3})$`));
  if (level && Number(level[1]) <= 100) return `volume ${Number(level[1])}`;
  if (is(`(?:(?:turn|put|crank|bring)\\s+)?${sound}\\s+(?:up|higher|louder)|(?:turn|crank|bring)\\s+up\\s+${sound}|(?:increase|raise)\\s+${sound}|(?:make\\s+(?:it|${sound})\\s+)?louder|turn it up`)) return 'volume up';
  if (is(`(?:(?:turn|put|bring)\\s+)?${sound}\\s+(?:down|lower|quieter)|(?:turn|bring)\\s+down\\s+${sound}|(?:decrease|lower|reduce)\\s+${sound}|(?:make\\s+(?:it|${sound})\\s+)?(?:quieter|softer)|turn it down`)) return 'volume down';
  if (is(`(?:un)?mute(?:\\s+(?:it|everything|${sound}|(?:the|my)\\s+(?:computer|laptop|pc)))?`)) return 'mute';
  return null;
}

const CORNERS = ['top left', 'top right', 'bottom left', 'bottom right'];

/**
 * "Move to center", "come back", "come here", "go to the top left" -> where to put the avatar, or null.
 * Speech often garbles the verb ("move to center" was heard as "photo center" and "of the counter
 * center"), so a SHORT sentence that ends in center/centre/middle counts too, unless it asks for
 * something else (open/launch/play/click/search...): "open photo center" is still an app request.
 * Exported for tests.
 */
export function parseMove(text) {
  const t = String(text || '').toLowerCase().replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  if (/^(?:rocky )?(?:please )?come (?:back|here|home|to me)(?: rocky)?(?: please)?$/.test(t)) return 'center';
  const corner = t.match(/\b(?:move|go|come|walk|get)\s+(?:back\s+)?(?:to\s+)?(?:the\s+)?(top left|top right|bottom left|bottom right|center|centre|middle)\b/);
  if (corner) return CORNERS.includes(corner[1]) ? corner[1] : 'center';
  const words = t.split(' ');
  if (words.length <= 4 && /\b(?:center|centre|middle)$/.test(t)
    && !/\b(?:open|launch|start|run|play|click|press|search|find|type|close|show)\b/.test(t)) return 'center';
  return null;
}

/** What Rocky says after moving. */
export const moveReply = (where) => formatResponse(where === 'center' ? 'Rocky is back in the middle.' : `Rocky moved ${where}.`);

/**
 * Carry out a fast-path action and return Rocky's reply.
 * @param {(o: {ok: boolean, reason?: string}) => void} [outcome] told when it did not work
 */
export async function runFastPath(loop, fastAction, rawInput, outcome = () => {}) {
  if (DEBUG_MODE) console.log(`[AgentLoop] ⚡ Fast Path Hit:`, fastAction);

  if (fastAction.delegateTask) {
     loop.handleProactiveTrigger({ trigger: 'code_generation', prompt: userTextOf(rawInput) });
     return formatResponse(`I'm assigning a background worker to code that for you right now. You can keep talking to me while it finishes.`);
  }

  if (fastAction.moveDisplay) {
    const displays = await loadDisplays({ fallback: getSystemMetrics }).catch(() => null);
    if (displays && displays.length < 2) return formatResponse(`Rocky sees only one monitor, Grace.`);
    eventBus.emit('MOVE_AGENT', { display: fastAction.moveDisplay });
    return formatResponse(`Rocky moved to the ${fastAction.moveLabel} monitor.`);
  }
  if (fastAction.moveCommand) {
    eventBus.emit('MOVE_AGENT', fastAction.moveCommand);
    return moveReply(fastAction.moveCommand);
  }
  if (fastAction.moveNearActiveClose) {
    const active = await getActiveWindow();
    if (active?.bounds) {
      loop.clickResolver.moveNearPoint(
        active.bounds.x + active.bounds.width - 16,
        active.bounds.y + 16,
        'close_button'
      );
      await new Promise(resolve => setTimeout(resolve, 450));
    }
  }
  const result = await loop.toolManager.execute(fastAction.tool, fastAction.args);
  // The result used to be ignored: Rocky said "executed" even when nothing had happened.
  if (result?.success === false) {
    outcome({ ok: false, reason: result.error });
    return formatResponse(`That didn't work: ${result.error}`);
  }
  return formatResponse(fastReply(fastAction));
}

function fastReply({ tool, args, moveNearActiveClose }) {
  if (moveNearActiveClose) return 'Rocky closed it.';
  if (tool === 'takeScreenshot') return 'Rocky took a screenshot.';
  if (tool === 'systemControl') return args.action === 'mute' ? 'Sound toggled.' : `${args.action[0].toUpperCase()}${args.action.slice(1)}.`;
  return { '{MEDIA_NEXT}': 'Next one.', '{MEDIA_PREV}': 'Previous one.' }[args.key] || 'Play or pause, Rocky pressed it.';
}
