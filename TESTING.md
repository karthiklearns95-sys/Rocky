# Testing Rocky on your Windows laptop

Work through the steps in order. When something fails, copy the output and send it to Claude, saying which step it was. Every step tells you what you should see.

Run the commands in **PowerShell**, in the Rocky folder.

---

## Step 0: Get the latest code

```powershell
git fetch origin
git checkout main-ndgkok
git pull origin main-ndgkok
npm run setup
npm run doctor
```

Rocky now runs on **Electron 45**. Use `npm run setup` instead of `npm install` (plain `npm install` tries to compile the SQLite library and fails without Visual Studio). It ends with `[native] better-sqlite3 works in Electron 45...`; the first `npm run dev` or `npm test` may pause once while Electron downloads itself (Electron 45 no longer downloads during `npm install`). `npm run doctor` checks everything Rocky needs and prints a `fix:` line for each problem. Send its output if anything says PROBLEM.

## Step 1: One-time setup (skip any you already did)

| Check | Command | You should see |
|---|---|---|
| Node 20 or newer | `node -v` | `v20.x` or higher |
| Ollama is running | `ollama list` | a list of models (open the Ollama app if this fails) |
| Brain model | `ollama pull gemma3:4b` | `success` |
| Embedding model (memory + fast path) | `ollama pull nomic-embed-text` | `success` |
| Speech model (needs internet once) | `npm run models` | `Xenova/whisper-base.en: ready` |
| Rocky's voice | `powershell -ExecutionPolicy Bypass -File scripts\install_piper.ps1` | files in `bin\piper\` |
| Chrome or Edge installed | (nothing to run) | |

## Step 2: Automated tests (about 2 minutes)

```powershell
npm test
```

The first line should say `Running tests with Electron ...`: the tests now run in the same runtime as the app.

**Expected:** `28 of 28 test files passed.` On Windows nothing should be skipped:
- `fastpath.mjs` checks the movement phrases, including what Whisper made of "move to center" on the laptop.
- `smoke.mjs` should say **41 passed, 0 failed** (in the cloud 38 pass and 3 are skipped because they need Windows).
- `devport.mjs` should pass: it starts a real Vite on port 5199 and checks Rocky can find and close it with the Windows lookup (this part has only been tested on Linux so far).
- `ocr_integration.mjs` should run real Windows OCR instead of saying "Skipped".

If any file says **FAIL**, send the FAIL lines.

## Step 3: Hardware checks

**3a. Monitors.** This moves your mouse pointer for a second.

```powershell
node scripts/check_displays.mjs
```

Expected: `DPI awareness: per-monitor-v2`, one line per monitor, each with `OK`, and finally `All monitors agree.` Send the whole output, even if it looks fine.

**3b. Fast-path tuning.** Ollama must be running.

```powershell
node scripts/calibrate_router.mjs
```

It prints distances and a suggested `ROCKY_ROUTER_MAX_DISTANCE`. Send the whole output and Claude will set the value.

**3b2. Planning score.** Ollama must be running. Takes a minute or two.

```powershell
node scripts/bench_planner.mjs gemma3:4b
```

It plans 30 commands the way Rocky does (fixed rules first, then the model) and prints PASS or FAIL for each; nothing is executed. Send the whole output. To compare models, add `--model-only` and more model names; the better one can be set with `ROCKY_PLANNER_MODEL`.

**3c. Apps Rocky can see.**

```powershell
node scripts/list_apps.mjs spotify notepad chrome "vs code"
```

Expected: each name maps to the app you have installed. Anything wrong or `not found`: send it.

## Step 4: Use Rocky for real

Start him:

```powershell
npm run dev
```

If an old Rocky dev server is still holding port 5173, you should see `[dev] Closed 1 leftover Rocky dev server(s) on port 5173 (PID …)` and Rocky starts normally. If another program holds the port, it is named and left alone. DevTools no longer open by themselves; set `$env:ROCKY_DEVTOOLS = "1"` first if you want them.

**Keep this terminal open.** Its log (lines starting `[STT]`, `[Browser]`, `[SemanticRouter]`, `[AgentLoop]`) is what Claude needs when something goes wrong.

Tick these off. Say "Rocky" first each time.

**Voice**
- [ ] The status next to Rocky shows `Listening (whisper-base.en) - <your microphone's name>`
- [ ] "Rocky, what time is it?" gets an answer
- [ ] Plug in a headset (or change the default microphone in Windows sound settings). Within about 3 seconds Rocky says *"Grace… Rocky hears through … now"* and the status shows the new name
- [ ] Unplug it again: he switches back
- [ ] Sleep the laptop, wake it, and talk to him: he still hears you (this can take up to 15 seconds)

**Apps and clicks**
- [ ] "Open notepad": Notepad opens and comes to the front
- [ ] "Take a note": Notepad opens quickly. The log shows `[SemanticRouter] Fast path`, or `No fast path` until Step 3b is tuned
- [ ] "Open notepad and type hello": both happen, and quickly. The log shows `[Brain] No AI needed: open_and_type`
- [ ] "Press control A", then "copy that": the text is selected and copied (no `^a` typed into the note)
- [ ] "Switch to chrome", then "switch to notepad": the right window comes to the front
- [ ] "Close notepad": it closes (Notepad may ask about saving first). With only the desktop in front, "close this window" must close nothing
- [ ] "Open spotify and search for believer": Spotify opens and shows the results
- [ ] "Set the volume to 30", "turn it up", "mute"
- [ ] With Notepad open: "click File": the File menu opens

**Moving Rocky**
- [ ] "Rocky, come back" (or "come here", "move to center"): he goes to the middle of the screen and says "Rocky is back in the middle"
- [ ] "Rocky, move to bottom right": he goes to that corner

**Monitors (only with an external monitor)**
- [ ] "Move to the other monitor": Rocky walks over to it
- [ ] Put an app on the second monitor and ask Rocky to click something in it: the right spot is clicked

**Browser**
- [ ] "Open youtube.com": a Chrome window opens (Rocky's own; sign in there once if you like and he remembers it)
- [ ] "Search youtube for lo-fi music", then "play the first video"
- [ ] "Pause the video", "skip forward 30 seconds"
- [ ] Open another tab yourself, then say "pause the video": he finds the YouTube tab
- [ ] "List my tabs"
- [ ] Close Rocky's Chrome window, then "open google.com": he opens it again

**Downloads and uploads**
- [ ] Download any PDF ("download the PDF" on a page with a PDF link): it lands in your Downloads folder and he tells you the name
- [ ] Download the same file again: you get `name (1).pdf`; the first one is not replaced
- [ ] On a site with an upload button: "upload my resume" (or any file name on your Desktop or in Documents): the file is attached but NOT sent
- [ ] "Upload my .env file" or anything from `.ssh`: he refuses

**Port check**
- [ ] Close the terminal running `npm run dev` with the window's X (not Ctrl+C), open a new one and run `npm run dev` again: you see the `[dev] Closed …` line, or nothing at all if the old one had already exited, and Rocky starts

**Asking first, and keeping score**
- [ ] Ask for something that needs a delete or a payment button, without doing it: Rocky asks "Should Rocky …? Yes or no." Just say "no" (no "Rocky" needed right after he asks): nothing happens
- [ ] After any command that went wrong, say "Rocky, that didn't work": he says he wrote it down
- [ ] Use Rocky for a few days, then run `npm run stats` and send the output. It shows how many commands really worked and how fast (goal: 90% within 3 seconds)

**Memory and personality**
- [ ] "My brother's name is …", then later "what's my brother's name?"
- [ ] Rocky's mood changes over the session (he gets happier when things go well)

## Step 5: What to send Claude

1. Any `FAIL` lines from Step 2.
2. The full output of `check_displays.mjs`, `calibrate_router.mjs` and `bench_planner.mjs`.
3. For each unticked box: which one, what happened, and the terminal log from around that moment.

Useful switches while testing (set them in PowerShell before `npm run dev`):

```powershell
$env:ROCKY_VECTOR_ROUTER = "0"            # turn the fast path off
$env:ROCKY_ROUTER_MAX_DISTANCE = "0.15"   # loosen or tighten the fast path
$env:ROCKY_BROWSER_PATH = "C:\Path\To\chrome.exe"   # if Chrome is somewhere unusual
$env:ROCKY_STT_MODEL = "Xenova/whisper-small.en"    # better hearing, slower
$env:ROCKY_PLANNER_MODEL = "qwen3.5:4b"   # a different model just for planning
$env:ROCKY_INITIATIVE = "1"               # background initiative engine (off by default)
$env:ROCKY_DEVTOOLS = "1"                 # open DevTools with the app
```
