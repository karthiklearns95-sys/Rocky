import { sanitizePlan } from './planSanitizer.js';
import { checkPlan } from './planCheck.js';

/**
 * Ask the planning model for steps, check them against what Grace asked, and when they are refused
 * ask once more, telling the model what was wrong. (A refused plan used to end the command.)
 * Used by the PLAN state and by scripts/bench_planner.mjs, so the benchmark measures the real path.
 *
 * @param {object} ctx needs userText, intentData {goal, entities}, domain; uiMap is optional
 * @param {(history: Array) => Promise<{steps: Array}>} ask one call to the planner
 * @returns {Promise<{ ok: boolean, plan: Array, reason: string|null, tries: number }>} reason 'empty' = no steps at all
 */
export async function checkedPlan(ctx, ask) {
  const request = { request: ctx.userText, entities: ctx.intentData?.entities, domain: ctx.domain };
  let reason = null, history = [];
  for (let tries = 1; tries <= 2; tries++) {
    const response = await ask(history);
    const steps = sanitizePlan(ctx, response?.steps || []);
    // No usable steps: the planner has already retried by itself.
    if (!steps.length) return { ok: false, plan: [], reason: reason || 'empty', tries };
    const verdict = checkPlan(steps, request);
    for (const d of verdict.dropped) console.log(`[AgentLoop] Plan check: dropped ${d}.`);
    if (verdict.ok) return { ok: true, plan: verdict.plan, reason: null, tries };
    reason = verdict.reason;
    console.log(`[AgentLoop] Plan check: refused the new plan for "${ctx.userText}": ${reason}.${tries === 1 ? ' Asking the planner once more.' : ''}`);
    history = [{ steps: steps.map(({ tool, input }) => ({ tool, input })), refused_because: reason }];
  }
  return { ok: false, plan: [], reason, tries: 2 };
}

