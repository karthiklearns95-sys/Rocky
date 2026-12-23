import { isWebRequest } from '../orchestrator/loop/planCheck.js';

// What the planner may use. webSearch and fetchAPI are not here: the loop refuses them for automation
// requests, so offering them only produced plans that failed.
const DESKTOP_TOOLS = [
  'open_resource', 'waitForAppReady', 'focusWindow', 'typeText', 'desktopType', 'desktopClick', 'mouseClick',
  'pressKey', 'scroll', 'systemControl', 'calculate', 'locateUIElement', 'analyze_ui',
];
const BROWSER_TOOLS = [
  'browserOpen', 'browserClick', 'browserType', 'browserRead', 'browserTabs', 'browserMedia', 'browserDownload', 'browserUpload',
];
const ALLOWED_TOOLS = [...DESKTOP_TOOLS, ...BROWSER_TOOLS];

const DESKTOP_RULES = `
      - open_resource { "query": "app name" } opens an app. Follow it with waitForAppReady { "appName" } and focusWindow { "appName" }.
      - focusWindow { "appName" } alone brings an app that is already open to the front.
      - typeText { "text" } types where the cursor is. desktopType { "query": "name of the field", "text", "pressEnter": true/false } types into a field.
      - desktopClick { "query": "name on the button, menu or link" } clicks it. Never use coordinates.
      - pressKey { "key" } presses a key or shortcut, for example "ctrl+s", "enter", "alt+tab".
      - scroll { "direction": "up"/"down", "amount": 3 }.
      - systemControl { "action": "volume up"/"volume down"/"mute"/"volume 30" } changes the computer's sound.
      - calculate { "expression": "15*23" }.
      - analyze_ui looks at the screen. Only when Grace asks what is on it.`;

const BROWSER_RULES = `
      - browserOpen { "url" } opens a website. Use it for websites, never open_resource "chrome".
      - browserType { "query": "name of the field", "text", "pressEnter": true/false } and browserClick { "query": "name of the link or button" } act on the page.
      - browserRead reads the page. browserTabs { "action": "list"/"switch"/"close"/"new", "query": "words from the title" }.
      - browserMedia { "action": "play"/"pause"/"toggle"/"mute"/"unmute"/"next"/"previous" } controls the video on the page; { "action": "seek", "value": "1:30" }, { "action": "forward"/"back", "value": 30 } (seconds), { "action": "volume", "value": 30 }, { "action": "speed", "value": 1.5 }.
      - browserDownload { "query": "name of the link" } or { "url" }. Never open a downloaded file unless Grace asked.
      - browserUpload { "query": "upload button", "path": "file name" } only attaches a file Grace named; sending it is a separate browserClick.`;

const EXAMPLES = `
      [EXAMPLES: the FORMAT only. Take every value from what Grace said]
      "open APP and search for THING":
      {"steps":[{"tool":"open_resource","input":{"query":"<APP>"}},{"tool":"waitForAppReady","input":{"appName":"<APP>"}},{"tool":"focusWindow","input":{"appName":"<APP>"}},{"tool":"desktopType","input":{"query":"search","text":"<THING>","pressEnter":true}}]}
      "click BUTTON then type WORDS":
      {"steps":[{"tool":"desktopClick","input":{"query":"<BUTTON>"}},{"tool":"typeText","input":{"text":"<WORDS>"}}]}`;

const WEB_EXAMPLE = `
      "go to SITE and search for THING":
      {"steps":[{"tool":"browserOpen","input":{"url":"<SITE>"}},{"tool":"browserType","input":{"query":"search","text":"<THING>","pressEnter":true}}]}`;

export default class WorkflowPlanner {
  constructor(aiProvider) {
    this.aiProvider = aiProvider;
  }

  validateToolList(steps) {
    if (!Array.isArray(steps)) return false;
    for (const step of steps) {
      if (!step.tool || !ALLOWED_TOOLS.includes(step.tool)) {
        console.error(`[WorkflowPlanner] Validation Failed: "${step.tool}" is not in ALLOWED_TOOLS`);
        throw new Error(`Planner hallucinated or used invalid tool: ${step.tool}`);
      }
    }
    return true;
  }

  async createPlan(goal, entities, history = [], attempt = 1, ragContext = "", uiMap = {}, request = '') {
    this.uiMap = uiMap;
    console.log(`[WorkflowPlanner] Planning for goal: ${goal}`);

    // Browser tools are offered only when the request is about the web. With all of them on the table the
    // small model planned "focus on chrome" and "type karthik in the search box" as browser tasks.
    const asked = String(request || '').trim();
    const web = !asked || isWebRequest(asked, entities);
    const tools = web ? ALLOWED_TOOLS : DESKTOP_TOOLS;

    const schema = {
      type: "object",
      properties: {
        steps: {
          type: "array",
          items: {
            type: "object",
            properties: {
              tool: { type: "string", enum: tools },   // Ollama then cannot output any other name
              input: { type: "object" }
            },
            required: ["tool", "input"]
          }
        }
      },
      required: ["steps"]
    };

    const historyContext = history.length > 0
      ? `\nPREVIOUS ATTEMPT FAILED. Do not repeat the mistake. What went wrong:\n${JSON.stringify(history)}`
      : '';

    const validatedUIMapContext = Array.isArray(this.uiMap?.elements) && this.uiMap.elements.length > 0
      ? `
      Validated UI Map:
      ${JSON.stringify({
        app: this.uiMap.app,
        windowTitle: this.uiMap.windowTitle,
        bounds: this.uiMap.bounds,
        confidence: this.uiMap.confidence,
        elements: this.uiMap.elements
      })}
      `
      : `
      Validated UI Map: none.
      `;

    // What Grace actually said. Before, the planner saw only the goal label ("desktop_automation")
    // and guessed, often by copying an example below.
    const prompt = `
      [SYSTEM]
      Make a JSON plan of tool steps that does exactly what Grace asked: every part of it, in order, and nothing else.
      ${asked ? `Grace said: "${asked.replace(/"/g, "'")}"` : ''}
      Goal label (a hint only): ${goal}

      [CONTEXT]
      Entities: ${JSON.stringify(entities)}
      Relevant Memory:
      ${ragContext || 'none'}
      ${validatedUIMapContext}
      ${historyContext}

      [TOOLS] Use only these: ${tools.join(', ')}${DESKTOP_RULES}${web ? BROWSER_RULES : ''}

      [RULES]
      - If Grace says to open something first, the plan starts by opening it.
      - If she says to search for something, the plan types exactly those words.
      - Only type words Grace said, or text she asked you to write. No extra apps, searches or clicks.
${EXAMPLES}${web ? WEB_EXAMPLE : ''}

      Output valid JSON only.
    `;

    try {
      const result = await this.aiProvider.generateStructured(prompt, schema);
      
      let steps = [];
      // Heuristic extraction
      if (Array.isArray(result.steps)) steps = result.steps;
      else if (result.properties?.steps) steps = result.properties.steps;

      this.validateToolList(steps);
      return { steps };
    } catch (err) {
      console.error(`[WorkflowPlanner] Attempt ${attempt} failed:`, err.message);
      if (attempt < 3) {
        // Retry with stricter prompt
        return await this.createPlan(goal, entities, [...history, { error: err.message }], attempt + 1, ragContext, uiMap, request);
      }
      return { steps: [] };
    }
  }
}
