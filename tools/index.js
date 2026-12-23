import ToolManager from '#tools/toolManager.js';
import { execWithTimeout } from '../automation/system/execWithTimeout.js';

// Modular Tools
import createFileWithContent from '#tools/system/createFileWithContent.js';
import openFile from '#tools/system/openFile.js';
import calculate from '#tools/system/calculate.js';
import openFolder from '#tools/system/openFolder.js';
import { mouseClick, typeText, pressKey, scroll } from '#tools/system/guiControl.js';
import focusWindow from '#tools/system/focusWindow.js';
import locateUIElement from '#tools/system/locateUIElement.js';
import openResource from '#tools/system/openResource.js';
import takeScreenshot from '#tools/system/takeScreenshot.js';
import waitForAppReady from '#tools/system/waitForAppReady.js';
import webSearch from '#tools/system/webSearch.js';
import fetchAPI from '#tools/system/fetchAPI.js';
import analyze_ui from '#tools/system/analyzeUI.js';
import ocrSearch from '#tools/system/ocrSearch.js';
import { browserDownload, browserUpload } from '#tools/browser/transferController.js';
import { browserMedia } from '#tools/browser/mediaController.js';
import { openURL as browserOpen, browserClick, browserType, browserRead, browserTabs } from '#tools/browser/browserController.js';
import { desktopClick, desktopType } from '#tools/desktop/desktopController.js';

const toolManager = new ToolManager();

// --- Registration (Mistake-Free Pass) ---

// 1. App & System
toolManager.registerTool('open_resource', openResource);
toolManager.registerTool('focusWindow', focusWindow);
toolManager.registerTool('waitForAppReady', waitForAppReady);
toolManager.registerTool('openFolder', openFolder);
toolManager.registerTool('systemControl', async (args) => {
  // Simple system control logic remains here for now
  const action = String(args.action || '').toLowerCase();
  let cmd = '';
  // "volume 30": Windows moves the volume 2 % per key press, so all the way down, then up to the level.
  const level = action.match(/\b(\d{1,3})\b/);
  if (level) cmd = `powershell -NoProfile -NonInteractive -Command "$w = New-Object -ComObject WScript.Shell; for($i=0;$i-lt 50;$i++){$w.SendKeys([char]174)}; for($i=0;$i-lt ${Math.round(Math.min(100, Number(level[1])) / 2)};$i++){$w.SendKeys([char]175)}"`;
  else if (action.includes('up')) cmd = `powershell -NoProfile -NonInteractive -Command "$w = New-Object -ComObject WScript.Shell; for($i=0;$i-lt 5;$i++){$w.SendKeys([char]175)}"`;
  else if (action.includes('down')) cmd = `powershell -NoProfile -NonInteractive -Command "$w = New-Object -ComObject WScript.Shell; for($i=0;$i-lt 5;$i++){$w.SendKeys([char]174)}"`;
  else if (action.includes('mute')) cmd = `powershell -NoProfile -NonInteractive -Command "$w = New-Object -ComObject WScript.Shell; $w.SendKeys([char]173)"`;

  if (!cmd) return { success: false, error: "Rocky doesn't know that system command." };
  const { timedOut, error } = await execWithTimeout(cmd, { timeoutMs: 5000 });
  if (timedOut || error) {
    console.error('[Tool: systemControl]', timedOut ? 'timed out' : error.message);   // Rocky says the result aloud: no commands in it
    return { success: false, error: 'Windows did not change the sound.' };
  }
  return { success: true, data: `Rocky adjusted the system. Amaze.` };
});

// 2. Files
toolManager.registerTool('createFileWithContent', createFileWithContent);
toolManager.registerTool('openFile', openFile);
toolManager.registerTool('searchFiles', async (args) => {
  const { query } = args;
  if (!query) return { success: false, error: 'Rocky needs a file name to search for.' };
  // query comes from the LLM — pass it via env so quotes/$()/%VAR% can't escape the -Filter argument.
  const psCmd = `powershell -NoProfile -NonInteractive -Command "Get-ChildItem -Path $HOME -Filter ('*' + $env:ROCKY_SEARCH_QUERY + '*') -Recurse -ErrorAction SilentlyContinue | Select-Object -First 5 -Property Name, FullName | ConvertTo-Json"`;
  const { stdout, timedOut, error } = await execWithTimeout(psCmd, { timeoutMs: 20000, env: { ROCKY_SEARCH_QUERY: String(query) } });
  if (timedOut) return { success: false, error: `Rocky's search for "${query}" took too long.` };
  if (error || !stdout.trim()) return { success: false, error: `Rocky found no files matching "${query}".` };
  try {
    const results = JSON.parse(stdout);
    const list = Array.isArray(results) ? results : [results];
    return { success: true, data: `Rocky found: ${list.map(f => f.Name).join(', ')}. Should I open one?` };
  } catch { return { success: true, data: `Rocky found files but they are hiding. Amaze.` }; }
});

// 3. Automation
toolManager.registerTool('takeScreenshot', takeScreenshot);
toolManager.registerTool('mouseClick', mouseClick);
toolManager.registerTool('typeText', typeText);
toolManager.registerTool('pressKey', pressKey);
toolManager.registerTool('scroll', scroll);
// These two look at the screen with the AI model. The agent loop calls tools with their arguments only,
// so they fell back to "Vision provider is not available"; they now use the provider Brain registered.
toolManager.registerTool('locateUIElement', (args, ai) => locateUIElement(args, ai || toolManager.aiProvider));
toolManager.registerTool('analyze_ui', (args, ai) => analyze_ui(args, ai || toolManager.aiProvider));

// 4. Intelligence & Web
toolManager.registerTool('calculate', calculate);
toolManager.registerTool('webSearch', webSearch);
toolManager.registerTool('fetchAPI', fetchAPI);
toolManager.registerTool('ocrSearch', ocrSearch);


// 5. Communication: none. The email tool was removed (it sent mail with no confirmation).

// 6. Browser Automation (Playwright)
toolManager.registerTool('browserOpen', browserOpen);
toolManager.registerTool('browserClick', browserClick);
toolManager.registerTool('browserType', browserType);
toolManager.registerTool('browserRead', browserRead);
toolManager.registerTool('browserTabs', browserTabs);
toolManager.registerTool('browserMedia', browserMedia);
toolManager.registerTool('browserDownload', browserDownload);
toolManager.registerTool('browserUpload', browserUpload);

// 7. Native Desktop Automation (UIA)
toolManager.registerTool('desktopClick', desktopClick);
toolManager.registerTool('desktopType', desktopType);

export default toolManager;
