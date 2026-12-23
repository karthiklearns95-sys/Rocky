import { workflowCache } from '#memory/workflowCache.js';
import { rememberEpisode } from '../memoryHooks.js';
import { STATE, DEBUG_MODE } from '../constants.js';

/**
 * VALIDATE: did the step we just ran succeed? On success move to the next step (or finish and
 * remember the plan); on failure hand over to RECOVER.
 */
export async function handleValidateState(loop, ctx) {
  if (DEBUG_MODE) console.log(`[AgentLoop] State: VALIDATE`);

  // H2: Check abort signal — don't process validation if user interrupted
  if (ctx.signal?.aborted) {
    ctx.state = STATE.COMPLETE;
    ctx.directResponse = 'Stopped.';
    return;
  }

  const lastExecution = ctx.history[ctx.history.length - 1];

  if (lastExecution && lastExecution.result && lastExecution.result.success) {
    ctx.retryCount = 0;
    ctx.currentStepIndex++;

    if (ctx.currentStepIndex >= ctx.plan.length) {
      // Entire plan executed successfully! Remember it for next time, but only a clean run: a plan
      // that needed recovery (or was rescued by retries) is not a plan worth replaying.
      const clean = !ctx.history.some((h) => h.action === 'fail');
      ctx.finishedPlan = true;
      if (clean && !ctx.direct) {   // a fixed rule gives the same steps every time: nothing to remember
        // 1. Cache in L1 (exact request)
        workflowCache.set(ctx.intentData.goal, ctx.intentData.entities, ctx.plan, ctx.userText);
        // 2. Save in L2 (semantic RAG), with the request it answered
        loop.userMemory.saveMemory({ type: 'workflow', content: JSON.stringify({ request: ctx.userText, plan: ctx.plan }), confidence: 1.0 });
      }
      rememberEpisode(ctx, 'ok');

      ctx.state = STATE.COMPLETE;
    } else {
      ctx.state = STATE.EXECUTE;
    }
  } else {
    // 🧠 9. FAILURE-AWARE MEMORY (Reduce confidence if retrieved workflow fails)
    if (!ctx.direct) loop.userMemory.adjustConfidence(JSON.stringify(ctx.plan), -0.2);
    ctx.state = STATE.RECOVER;
  }
}
