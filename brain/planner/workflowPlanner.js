const ALLOWED_TOOLS = [
  'open_resource',
  'waitForAppReady',
  'typeText',
  'mouseClick',
  'pressKey',
  'scroll',
  'locateUIElement',
  'analyze_ui',
  'calculate',
  'fetchAPI',
  'webSearch',
  'systemControl',
  'focusWindow',
  'browserOpen',
  'browserClick',
  'browserType',
  'browserRead',
  'browserTabs',
  'browserMedia',
  'browserDownload',
  'browserUpload',
  'desktopClick',
  'desktopType'
];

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

    const schema = {
      type: "object",
      properties: {
        steps: {
          type: "array",
          items: {
            type: "object",
            properties: {
              tool: { type: "string" },
              input: { type: "object" }
            },
            required: ["tool", "input"]
          }
        }
      },
      required: ["steps"]
    };

    const historyContext = history.length > 0
      ? `\nPREVIOUS ATTEMPT FAILED. Avoid repeating the same mistake. History:\n${JSON.stringify(history)}`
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
    const asked = String(request || '').trim();
    const prompt = `
      [SYSTEM]
      Make a JSON plan of tool steps that does exactly what Grace asked, and nothing else.
      ${asked ? `Grace said: "${asked.replace(/"/g, "'")}"` : ''}
      Goal label (a hint only): ${goal}
      Available tools: ${ALLOWED_TOOLS.join(', ')}

      [CONTEXT]
      Entities: ${JSON.stringify(entities)}
      Relevant Memory:
      ${ragContext || 'none'}
      ${validatedUIMapContext}
      ${historyContext}

      [RULES]
      - Use ONLY the tools listed above.
      - **CRITICAL**: For ANY task involving websites, YouTube, WhatsApp Web, Spotify Web, or browsing the internet, you MUST use the Playwright Browser tools (\`browserOpen\`, \`browserClick\`, \`browserType\`, \`browserRead\`, \`browserTabs\`).
      - \`browserOpen\` requires \`{ "url": "..." }\`.
      - \`browserClick\` requires \`{ "query": "..." }\` (semantic description of the element to click).
      - \`browserType\` requires \`{ "query": "...", "text": "...", "pressEnter": true/false }\`.
      - \`browserRead\` takes no input and returns the page title, address and its controls and text; use it to see what is on the page. \`browserTabs\` takes \`{ "action": "list" | "switch" | "close" | "new", "query": "words from the tab title" }\`.
      - \`browserMedia\` controls video/audio playing in the browser: \`{ "action": "play"|"pause"|"toggle"|"mute"|"unmute"|"next"|"previous"|"status" }\`, \`{ "action": "seek", "value": "1:30" }\`, \`{ "action": "forward"|"back", "value": 30 }\` (seconds), \`{ "action": "volume", "value": 30 }\` (percent), \`{ "action": "speed", "value": 1.5 }\`. Use it for web players such as YouTube instead of pressing keys.
      - \`browserDownload\` takes \`{ "query": "name of the link or button" }\` or \`{ "url": "..." }\`; it waits until the file is saved and reports where. \`{ "action": "list" }\` shows recent downloads. Never open or run a downloaded file unless Grace asked.
      - \`browserUpload\` takes \`{ "query": "name of the upload button (optional)", "path": "file name or full path" }\` and only ATTACHES the file; pressing the site's Submit/Send button is a separate \`browserClick\`. Only upload a file Grace named. If the tool says several files match, ask Grace which.
      - Do NOT use \`open_resource\` to open "chrome" if you are going to a website. Use \`browserOpen\` with the URL instead.
      - When using browser tools, use \`query\` to semantically describe the element (e.g. "Search bar", "Play button", "Send message"). DO NOT use x/y coordinates for browser tasks.
      - For local desktop apps (Notepad, Calculator, Word, File Explorer, etc), start with \`open_resource\` if the app is not active. Always use \`waitForAppReady\` and \`focusWindow\` after \`open_resource\`.
      - **CRITICAL**: For ALL desktop UI interactions (clicking buttons, typing into fields), you MUST use the UIA Native tools (\`desktopClick\`, \`desktopType\`).
      - When using \`desktopClick\` or \`desktopType\`, provide a \`query\` to semantically describe the element (e.g. "Save", "File", "Search"). DO NOT use \`mouseClick\` with x/y coordinates unless \`desktopClick\` explicitly fails.
      - Use \`analyze_ui\` ONLY when you need to "see" the app because the user asked you to describe it. Do not use it for simple button clicking.
      - Output valid JSON only.

      - Only do what Grace asked. Do not add web searches, typing or extra apps she did not ask for.
      - Only type text Grace actually said (or text she asked you to write).
      - The examples below show the FORMAT only. Never copy their apps, sites or text; take every value from what Grace said.

      [EXAMPLE FORMAT: desktop app]
      Grace said: "<do something in APP>"
      Output: {
        "steps": [
          { "tool": "open_resource", "input": { "query": "<APP>" } },
          { "tool": "waitForAppReady", "input": { "appName": "<APP>" } },
          { "tool": "focusWindow", "input": { "appName": "<APP>" } },
          { "tool": "desktopClick", "input": { "query": "<BUTTON SHE NAMED>" } }
        ]
      }

      [EXAMPLE FORMAT: website]
      Grace said: "<search SITE for THING>"
      Output: {
        "steps": [
          { "tool": "browserOpen", "input": { "url": "<SITE>" } },
          { "tool": "browserType", "input": { "query": "search", "text": "<THING>", "pressEnter": true } }
        ]
      }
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
        return await this.createPlan(goal, entities, [{ error: err.message }], attempt + 1, ragContext, uiMap, request);
      }
      return { steps: [] };
    }
  }
}
