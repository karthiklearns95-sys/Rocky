import process from 'process';
import { ROCKY_SYSTEM_PROMPT } from '#brain/personality/rockyPersonality.js';
import { workflowCache } from '#memory/workflowCache.js';
import { buildPlannerContext } from '#memory/contextManager.js';
import { semanticRouter } from '../../semanticRouter.js';
import { withGuard } from '../../../runtime/executionGuard.js';
import { sanitizePlan } from '../planSanitizer.js';
import { checkPlan } from '../planCheck.js';
import { STATE, DEBUG_MODE } from '../constants.js';

/**
 * PLAN: decide what kind of request this is and either answer it directly (conversation, research)
 * or produce the list of steps to carry out (router -> cached plan -> LLM planner).
 */
export async function handlePlanState(loop, ctx, signal) {
  if (signal?.aborted) return;
  if (DEBUG_MODE) console.log(`[AgentLoop] State: PLAN`);

  const ragString = formatMemoryContext(ctx);

  // 🧠 2. DOMAIN LOCK
  if (!ctx.domain) {
    // ctx.intentData is guaranteed to exist now via SemanticInterpreter
    ctx.domain = ctx.intentData?.domain || 'automation';
    if (DEBUG_MODE) console.log(`[AgentLoop] 🔒 Domain Locked: ${ctx.domain}`);
  }

  if (ctx.domain === "conversation") return answerInPersona(loop, ctx, ragString);
  if (ctx.domain === "research") return answerWithResearch(loop, ctx);

  if (DEBUG_MODE) console.log(`[AgentLoop] Automation Branch (Goal: ${ctx.intentData.goal}).`);
  await planAutomation(loop, ctx);
}

/** What Rocky remembers about the user, formatted for a prompt. */
export function formatMemoryContext(ctx) {
  let ragString = "";
  if (ctx.ragContext.facts.length > 0 || ctx.ragContext.workflows.length > 0) {
    ragString = "\n\nRelevant user knowledge:\n";
    if (ctx.ragContext.facts.length > 0) ragString += `Facts:\n- ${ctx.ragContext.facts.join('\n- ')}\n`;
    if (ctx.ragContext.workflows.length > 0) ragString += `Past Workflows:\n- ${ctx.ragContext.workflows.map(w => JSON.stringify(w)).join('\n- ')}\n`;
  }
  if (ctx.graphContext && ctx.graphContext.length > 0) {
    ragString += `${ragString ? '\n' : '\n\nRelevant user knowledge:\n'}Knowledge Graph:\n- ${ctx.graphContext}\n`;
  }
  return ragString;
}

// 🎭 PERSONA ROUTE (Conversation Domain)
async function answerInPersona(loop, ctx, ragString) {
  if (DEBUG_MODE) console.log(`[AgentLoop] Persona Branch.`);
  const personaPrompt = `${ROCKY_SYSTEM_PROMPT}

${ragString}
Conversation mode:
- Be emotionally present, steady, and personal.
- For questions about the user, use only Rocky's memory/knowledge graph context. Do not invent facts.
- If memory is empty, say that honestly and invite the user to tell Rocky.

User: ${ctx.userText}
Rocky:`;
  const resp = await loop.aiProvider.generate(personaPrompt, { stream: true });
  ctx.directResponse = resp;
  ctx.state = STATE.COMPLETE;
}

// 🧠 6. RESEARCH DOMAIN
// webSearch only OPENS a Google search in Grace's browser; it returns no results. Its "Rocky searched
// for X" message used to be fed to the model as "[ACTUAL CURRENT FACTS FROM WEB] ... ABSOLUTE TRUTH",
// so answers were the model's own guesses presented as checked web facts. Now Rocky answers from what
// he knows, says so, and points Grace at the search he opened.
async function answerWithResearch(loop, ctx) {
  if (DEBUG_MODE) console.log(`[AgentLoop] Research Branch. Opening a web search for Grace.`);
  const searchResult = await loop.toolManager.execute('webSearch', { query: ctx.userText });

  const researchContext = `

[WHAT ROCKY CAN DO HERE]
Rocky cannot read web pages; nothing below comes from the internet.
Answer from what you already know, briefly. If the answer could have changed recently (news, prices,
weather, scores, who holds an office), say plainly that you may be out of date.
${searchResult.success
    ? 'A web search for this question has been opened in Grace\'s browser; tell her she can check it there.'
    : 'Opening a web search failed; say you could not open it.'}`;

  const resp = await loop.aiProvider.generate(`${ROCKY_SYSTEM_PROMPT}\n${researchContext}\nUser: ${ctx.userText}\nRocky:`, { stream: true });
  ctx.directResponse = resp;
  ctx.state = STATE.COMPLETE;
}

/** A plan that clicks fixed coordinates is only safe to reuse together with a validated UI map. */
export function planUsesRawCoordinates(plan) {
  return Array.isArray(plan) && plan.some((step) => (
    step.tool === 'mouseClick' &&
    Number.isFinite(Number(step.input?.x)) &&
    Number.isFinite(Number(step.input?.y))
  ));
}

// Automation: router (L0) -> cached plan (L1) -> LLM planner (L2)
async function planAutomation(loop, ctx) {
  if (loop.uiMapCoordinator.shouldLoadActiveUIMap(ctx)) {
    await loop.uiMapCoordinator.attachValidatedUIMap(ctx);
  }

  const deterministicPlan = await semanticRouter.getDeterministicRoute(ctx, loop.aiProvider);
  if (deterministicPlan) {
    if (DEBUG_MODE) console.log(`[AgentLoop] Semantic deterministic plan selected.`);
    ctx.plan = sanitizePlan(ctx, deterministicPlan);
    ctx.state = STATE.EXECUTE;
    return;
  }

  // 🧠 7. WORKFLOW CACHE (L1 Cache)
  const cachedPlan = workflowCache.get(ctx.intentData.goal, ctx.intentData.entities, ctx.userText);
  if (cachedPlan) {
    if (planUsesRawCoordinates(cachedPlan) && !ctx.uiMap) {
      if (DEBUG_MODE) console.log(`[AgentLoop] Skipping L1 cache: coordinate plan needs a validated UI map.`);
    } else {
      if (DEBUG_MODE) console.log(`[AgentLoop] 🔁 L1 Cache Hit.`);
      if (acceptPlan(ctx, sanitizePlan(ctx, cachedPlan), 'saved plan')) return;
    }
  }

  // 🧠 4. WORKFLOW PLANNER (L2/Heavy Path)
  let planResponse;
  const basePrompt = ctx.options?.isFollowUp && ctx.options?.lastContextWindow
      ? `[FOLLOW-UP: User is continuing task on '${ctx.options.lastContextWindow}']. ${ctx.userText}`
      : ctx.userText;
  const strictContext = await buildPlannerContext(basePrompt, ctx.sessionId, loop.aiProvider);
  try {
    process.emit('aura_telemetry', { status: 'thinking', source: 'L2_Planner' });
    planResponse = await withGuard(
      loop.planner.createPlan(ctx.intentData.goal, ctx.intentData.entities, [], 1, strictContext, ctx.uiMap || {}, ctx.userText),
      ctx.signal,
      'planner'
    );
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    planResponse = { steps: [] };
  }

  const steps = sanitizePlan(ctx, planResponse.steps || []);
  if (!steps.length) {
    if (DEBUG_MODE) console.log(`[AgentLoop] Invalid or empty plan generated.`);
    ctx.directResponse = "Grace, I couldn't figure out the steps to do that. Can you rephrase?";
    ctx.state = STATE.COMPLETE;
    return;
  }
  if (!acceptPlan(ctx, steps, 'new plan')) {
    ctx.directResponse = "Grace, I'm not sure how to do that. Can you say it another way?";
    ctx.state = STATE.COMPLETE;
  }
}

/**
 * Run a plan only if it does what Grace asked (planCheck.js). Returns true when the plan was taken.
 * A refused plan never runs; useless steps in an accepted one are dropped first.
 */
function acceptPlan(ctx, steps, source) {
  const verdict = checkPlan(steps, { request: ctx.userText, entities: ctx.intentData?.entities, domain: ctx.domain });
  for (const d of verdict.dropped) console.log(`[AgentLoop] Plan check: dropped ${d}.`);
  if (!verdict.ok) {
    console.log(`[AgentLoop] Plan check: refused the ${source} for "${ctx.userText}": ${verdict.reason}.`);
    if (source === 'saved plan') workflowCache.invalidate(ctx.intentData.goal, ctx.intentData.entities, ctx.userText);
    return false;
  }
  ctx.plan = verdict.plan;
  ctx.state = STATE.EXECUTE;
  return true;
}
