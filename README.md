# Rocky: Advanced Local Autonomous AI Agent

> **⚠️ Notice:** Rocky is currently in **active development**. Features, APIs, and overall system architecture are continuously evolving as we progress through our development roadmap.

## Overview
Rocky is a privacy-first autonomous AI agent platform designed for local desktop automation, deep contextual memory, and proactive intelligent assistance. Built entirely to run on local hardware without cloud API dependencies, Rocky ensures complete data privacy and true offline execution.

Rocky is a resilient, **multi-threaded, voice-enabled Chief of Staff** powered by a modular, fault-tolerant **Unified Agent Loop**. It sees the screen, hears voice commands, understands UI layouts, and physically executes mouse and keyboard actions across **any** Windows application.

---

## 🏗️ Architecture Overview

Rocky's architecture is a strict, contract-enforced pipeline organized into 7 core layers:

```
Voice / Text Input
       ↓
SemanticInterpreter  (LLM intent classification)
       ↓
ConversationalSupervisor  (route: conversation | execution)
       ↓
AgentLoop State Machine  (PLAN → EXECUTE → VALIDATE → RECOVER → COMPLETE)
  ├── SemanticRouter     (L0: LanceDB vector fast-path)
  ├── WorkflowCache      (L1: Deterministic plan cache)
  ├── WorkflowPlanner    (L2: LLM full plan generation)
  ├── ClickResolver      (UI map + UIA + OCR, vision model last; every click verified)
  ├── UIMapCoordinator   (Live window snapshotting)
  ├── DelegationManager  (Background worker threads; off unless ROCKY_INITIATIVE=1)
  └── InitiativeEngine   (Proactive OS observer; off unless ROCKY_INITIATIVE=1)
       ↓
ToolManager  (29 registered tools)
       ↓
OS / System Execution
```

---

## 🚀 The 6-Phase Architecture (Current State)

### Phase 1: Tri-Layer Intent Routing (L0 / L1 / L2)
Rocky employs a **3-tier routing hierarchy** to minimize LLM latency:

1. **L0 — Fast-Path Handler (`_fastIntentHandler`):** Pure regex/rule-based matching for zero-latency commands (volume up/down, mute, screenshot, media keys, window close, Rocky movement commands). Movement ("come back", "come here", "move to center", corners) is checked before the interpreter, and a short sentence ending in "center" counts even when speech garbles the verb ("photo center"). No LLM involved.
2. **L0.5 — Semantic Router (LanceDB Vector Search):** Embeds the user's utterance and performs a cosine-similarity search against a seeded cluster of deterministic intent → plan mappings. If the distance is at most 0.12 (`ROCKY_ROUTER_MAX_DISTANCE`) and clearly closer to one intent than any other, a pre-built plan is executed immediately without touching the LLM Planner.
3. **L1 — Workflow Cache:** Checks SQLite/in-memory cache for a previously successful plan matching the current intent + entity signature.
4. **L2 — LLM Workflow Planner:** Full structured JSON plan generation via the AI provider when all faster tiers miss.

### Phase 2: The Modular State Machine (AgentLoop)
Rocky's orchestrator is a **5-state finite machine** (`PLAN → EXECUTE → VALIDATE → RECOVER → COMPLETE`) with a hard cap of 60 steps and 2 retries per step. `agentLoop.js` (~200 lines) only owns the lifecycle (`run`, the background queue, the loop itself); each phase lives in `brain/orchestrator/loop/`:

| Module | Job |
|---|---|
| `../directCommands.js` | Everyday sentences with fixed steps ("open notepad and type hello", "press control s"): no AI at all |
| `fastPath.js` | Instant commands (volume, screenshot, close window, media keys, move avatar, hand code tasks to a worker) |
| `context.js` | The per-run context; reads the interpreter's intent (or builds one from plain text) |
| `memoryHooks.js` | Passive facts → graph / vector memory; shared-memory episodes |
| `checkedPlan.js`, `planCheck.js` | The AI's plan must do what Grace asked; if not, it is asked once more with the reason, then refused |
| `riskCheck.js` | An AI plan that would pay, delete, upload, type in a terminal, or send/close unasked waits for her "yes" |
| `planSanitizer.js` | Fills placeholders and missing inputs in a plan (app, text to type, expression) |
| `states/plan.js` | Conversation, research, or automation: router → cached plan → LLM planner |
| `states/execute.js` | Tool whitelist, `$LAST_OUTPUT`, `open_resource`, click preparation and verification |
| `states/validate.js` | Step ok? next step, or finish and remember the plan |
| `states/recover.js` | Recovery strategies tried in order: re-plan, failed click (OCR → shortcut → vision), app activation |
| `finalResponse.js` | The closing reply |

Collaborators: **`ClickResolver`** (UIA tree → vision → sub-pixel refinement), **`UIMapCoordinator`** (live window snapshots and cached UI maps) and **`planUtils`** (stateless helpers; `userTextOf` returns what Grace said, never the interpreter's JSON).

**Safety net for changes to the loop:** `node _tests/agentloop.mjs` runs the *real* loop against scripted tools, planner and model (native / OS-bound modules are swapped for stand-ins by a module loader hook in `_tests/harness`) and compares every call it makes with 69 recorded traces in `_tests/golden/`. A deliberate behaviour change shows up as a golden diff: re-record with `UPDATE_GOLDEN=1`, review with `node _tests/harness/diffGoldens.mjs old.json new.json`.

### Phase 3: Hybrid Vision Perception
Rocky does not click blindly. The `locateUIElement` tool implements a **two-tier hybrid approach**:
1. **Semantic UIA Automation:** PowerShell queries the Windows Accessibility Tree for element names and bounding boxes — fastest and most reliable.
2. **Vision model ("Zoom & Retry"):** On UIA failure, Rocky captures the monitor, asks the vision model (`gemma3:4b` by default) for rough coordinates, and if it is unsure crops a 400×400px region around them and asks again.

**App discovery (`resolver/appCatalog.js`):** Rocky no longer relies on a hand-written list of ~45 apps. He reads the Start menu (desktop programs and Store apps) through the persistent worker, keeps it in `data/app_catalog.json` so start-up is instant, and refreshes it in the background (daily, and once when you ask for something he doesn't know, in case you just installed it).
- *Matching:* exact name, then names as people say them (no vendor/version: "word", "chrome", "teams"; exe names: "code"; acronyms: "vsc", "vs code", "vscode"; "notepad plus plus"), then all words in the name, then close spelling for speech slips ("calculater"). Notepad and Notepad++ stay different; Word is not WordPad.
- *No guessing:* if two apps fit equally (two Python versions) Rocky asks "Which one?". Apps you actually launch get a small boost, so close calls go your way over time; `addAlias` stores your own words for an app.
- *Launching:* catalog apps start by their Start-menu AppID (`shell:AppsFolder\<AppID>`), which works for every kind of app; the ID goes in through the environment, never into the command text. If an app isn't installed Rocky says so instead of trying a non-existent `.exe`.
- *Fast path:* a plain "open/launch/start <installed app>" becomes the open -> wait -> focus plan without the LLM.
- *Waiting and focusing:* `waitForAppReady` matches windows in code (the old PowerShell regex broke on names like `notepad++`), and `focusWindow` is a real tool now (it used to be a stub that always failed, so every launch plan ended in a failing last step).
- Run `node scripts/list_apps.mjs` (Windows) to see what Rocky found, or `node scripts/list_apps.mjs "vs code" python` to see what he would open for a name and why.

**Fast lookups (persistent PowerShell worker):** Every UI lookup used to start a new `powershell.exe`, load UI Automation and compile C# helpers (seconds each, several per click). Now `automation/system/rockyWorker.ps1` is started once and answers JSON requests over stdin/stdout (`automation/system/psWorker.js`). It serves the active-window query, screen size, the UI Automation tree (properties fetched in one batched call), screen OCR (engine loaded once, no temp files) and visual signatures. Every caller falls back to its old one-shot script if the worker is unavailable; a hung request kills and restarts the worker, and repeated start-up failures switch it off for 5 minutes. Set `ROCKY_PS_WORKER=0` to disable it. Request data is passed as JSON and never evaluated as script. `screenCache.js` shares a read for ~1.5 s and is cleared after every action.

**Accurate matching (`elementMatcher.js`):** The first tier of `locateUIElement` now searches inside the foreground app (it used to look at top-level window names only, so it could never find a button). Matches are ranked: exact name, whole-word, then word overlap; clickable controls beat labels; offscreen or zero-size elements are ignored; one shared word no longer counts as a match. OCR clicks the matched word rather than the middle of the line.

Run `node scripts/bench_clicks.mjs "File"` on Windows (with an app in front) to see the old-vs-new timings on your machine.

**True Execution Validation (`tools/system/verifyExecution.js`):** A click only counts if something visibly happened.
- Before the click the cursor is parked on the target (so a hover highlight is not mistaken for the effect) and two screenshots are taken. Anything that already changes between them (blinking caret, spinner, clock, video) is ignored.
- After the click Rocky watches the screen for up to 1.5 s and accepts the first real change, so slow UIs are not mistaken for failures. It looks at a fine grid around the click (a small checkbox toggling) and a coarse grid of the whole screen (a window or menu opening); a changed foreground window also counts.
- If nothing changed the click fails and the RECOVER state takes over (OCR, keyboard shortcut, vision).
- If the screen cannot be captured or decoded the verdict is *unknown* and Rocky trusts the tool as before; the checker never causes a failure by itself.
- Tools that used to report failure as a plain message (which counted as success) now return real failures, and `createFileWithContent` checks the file is on disk.

### Phase 4: Real-Time Voice Pipeline
Rocky is fully conversational with an **offline-first audio pipeline**:

```
microphone -> windowsSpeech.ps1 (Windows speech recognition used as a voice-activity detector;
              saves one WAV per utterance)                          [VadSupervisor keeps it alive]
  -> audio gate        clips that are too short or too quiet never reach Whisper
  -> Whisper           in a worker thread (never blocks the app)       [WhisperClient]
  -> filler filter     "[BLANK_AUDIO]", and stock phrases ("thank you") on quiet clips
  -> wake / stop / command
```

- **Hearing (STT):** local **Whisper**, default `whisper-base.en` (set `ROCKY_STT_MODEL`, e.g. `Xenova/whisper-small.en`, or `stt.model` in `config/app.config.js`). It runs on the CPU in a **worker thread**; clips that arrive while the model loads or another clip is being recognised wait in a short queue (oldest dropped first, stale ones discarded). If the preferred model cannot load (first run offline), the next in `stt.fallbackModels` is used. Models are cached in `~/.rocky/models`: run `npm run models` once while online. Compare models on your own voice with `node scripts/bench_stt.mjs clip.wav`.
- **Self-healing voice (`vadSupervisor.js`):** if the microphone process exits it is restarted with back-off (1 s, 2 s ... 30 s, reset after a stable run); a process that is alive but silent (no heartbeat for 15 s) is killed and replaced; waking from sleep restarts it (the old audio handle is dead); "no microphone" is retried patiently (every 8 s) and reported once. **Default microphone changes** (headset plugged in or removed) are noticed within about 2 s: the script asks Windows Core Audio which microphone is the default, and when it changes Rocky restarts it on the new one straight away (not counted as a failure), says which microphone he now hears through, and shows it in the HUD status. Spoken replies already follow the default speakers because each one is played by a fresh player. Rocky tells you (once) when he cannot hear and when he can again, and the voice status is shown in the HUD.
- **Wake word:** "Rocky" / "Hey Rocky", including the way Whisper tends to spell it (Rocki, Rockie, ...); a short isolated "stop" / "wait" / "cancel" interrupts, while "stop playing music" is a normal request.
- **Speaking (TTS):** Local **Piper TTS** (`en_US-lessac-medium.onnx`) run natively via PowerShell.
- **Follow-Up Window:** After each successful command, a 3-second conversational follow-up window opens — Rocky keeps context active for chained commands without re-invoking the planner.
- **Understanding noisy transcripts:** the semantic interpreter repairs and classifies the text. (The unused rule table `voice/stt/normalizer.js` was deleted.)

### Phase 5: Background Delegation (off by default)
> **Status:** switched off. In the audit this work was found to report success without doing anything useful, so it only runs with `ROCKY_INITIATIVE=1` and is kept for later work.

When on, computational tasks (e.g. *"Write a Python script that fetches Bitcoin prices"*) are handed by the **`DelegationManager`** to a worker in a separate `worker_thread`, using `config.models.coder` (the same `gemma3:4b` unless `ROCKY_CODER_MODEL` is set). At most **3 workers** run at once.

### Phase 6: Proactive Initiative Engine (off by default)
> **Status:** switched off; `ROCKY_INITIATIVE=1` turns it on. With it off, no folders are watched and no timers run.

When on, the **`InitiativeEngine`** runs background observers:
- **File System Watcher:** watches `~/Downloads` and `~/Desktop` for new `.pdf`, `.csv`, `.docx`, `.txt`, `.png`, `.jpg` files and offers help.
- **Time-Based Scheduler:** ticks every 60 seconds and fires fixed triggers (17:00 "daily cleanup", 02:00 "night shift"). The old `ReflectionEngine` that handled the night shift was unused and has been deleted.

---

## 🐾 Mood & Reactions

Rocky is a pet, so how he feels shows.

- **`moodEngine.js`** tracks Rocky's mood (`neutral`, `happy`, `proud`, `excited`, `curious`, `worried`, `sleepy`) from finished/failed tasks, kind or harsh words, questions he asked, the time of day, and being left alone. Feelings fade to calm over ~10 minutes; after 30 quiet minutes (or late at night) he gets sleepy.
- **The avatar shows it.** A mood layer on top of the idle/listening/thinking/speaking/moving states changes glow colour and brightness, posture, bounce, head tilt, trembling, and tucked legs. It never overrides the walk or speak poses.
- **Replies match the mood.** A short hint tells the model how Rocky feels (and if Grace seems tired or stressed) so his tone shifts lightly.
- **He looks after Grace.** Rocky reads when Grace sounds tired or stressed, notices long unbroken work or late-night coding, and offers one short message (at most once every 2 hours, only when idle). That comes before curiosity questions.

---

## 🧠 Memory System

| Database | Purpose |
|---|---|
| **LanceDB** (Vector) | Semantic embeddings of past workflows + intent cluster routing |
| **SQLite** (Knowledge Graph, `data/knowledge_graph.db`) | Entities and typed fact edges with confidence and validity windows: `[USER] -[LIKES]→ [COFFEE]`. Multi-hop recall ("my brother's wife"), the user's own aliases ("my jams" = "Chill Mix"), and history for facts that stopped being true. No server to run. |
| **SQLite** (Relational) | Session logs, action history, UI map cache, workflow plan cache |

**Memory Pipeline:**
- **Passive Fact Extraction:** Every user message is non-blockingly analyzed by `factExtractor.js` to extract and upsert entity-relationship triples into LanceDB and the SQLite knowledge graph. It captures people and relationships, preferences and habits, shared events, facts that are no longer true, and the user's own words for things.
- **RAG Context Retrieval:** At the start of every run, Rocky parallel-fetches relevant facts, past workflows, and graph context to prime the planner prompt.
- **`userMemory.js`** — LanceDB-backed vector store for semantic memory retrieval.
- **Shared memories:** when a task finishes or fails, or you mention a milestone ("we fixed the login bug"), Rocky stores a short *episode* linked to the people and things involved. Relevant episodes are recalled by entity or full-text search and given to Rocky when he replies, so he can say "we did this yesterday".
- **`curiosity.js`** — Rocky notices gaps in the graph (an unknown person, a guessed fact, basics he was never told) and, while Grace is idle, asks one short question. Paced to one question per 3 hours and one per topic per week. The next reply is read as the answer: "yes/no" confirms or retires a guess, anything else is parsed into new facts.
- **`graphManager.js`** — SQLite-backed knowledge graph (entities, aliases, edges) with graceful fallback if SQLite cannot load.
- **`workflowCache.js`** — LRU plan cache keyed on intent + entities.
- **`uiMapStore.js`** — In-memory read cache + async write queue for UI element maps.

---

## 🛠️ Full Tool Registry (29 Registered Tools)

| Category | Tool | Description |
|---|---|---|
| **App / System** | `open_resource` | Resolve + open any app or URL via ResourceResolver |
| | `focusWindow` | Bring a named window to the foreground |
| | `waitForAppReady` | Poll until a named app's window is active |
| | `openFolder` | Open a filesystem directory in Explorer |
| | `systemControl` | Volume up/down/mute via WScript keyboard events |
| **Files** | `createFileWithContent` | Create a text file (a plain name goes on the Desktop) and check it is on disk |
| | `openFile` | Open a file with its default application |
| | `searchFiles` | Recursive PowerShell file search in home directory |
| **GUI Automation** | `mouseClick` | Physical mouse click with human-like ±3px random offset |
| | `typeText` | Keyboard text injection via nut.js |
| | `pressKey` | Single key/combo press (supports AutoHotKey-style codes) |
| | `scroll` | Mouse scroll wheel (up/down, configurable amount) |
| | `locateUIElement` | Find an element's position with the vision model |
| | `analyze_ui` | Describe the current window with the vision model |
| | `takeScreenshot` | Capture screen to file (non-destructive, no clipboard) |
| **Desktop Automation (UIA)** | `desktopClick` | Find an element by name (UI Automation, then OCR) and click it. Plans that use it are rewritten to the verified `mouseClick` path |
| | `desktopType` | Type into a text field found the same way |
| **Browser Automation (Playwright)** | `browserOpen` | Open an http/https address in Rocky's Chrome/Edge window |
| | `browserClick` | Click a control found by role, name, label or placeholder |
| | `browserType` | Type into a field found the same way |
| | `browserRead` | Read the page's title, address, controls and text |
| | `browserTabs` | List, switch, close or open tabs |
| | `browserMedia` | Play, pause, seek, volume, speed for video/audio in a tab |
| | `browserDownload` | Download a file into Downloads (never overwrites, never opens it) |
| | `browserUpload` | Attach a file to an upload control (never presses Submit) |
| **Intelligence / Web** | `calculate` | Safe math expression evaluation |
| | `webSearch` | Open a Google search in the default browser |
| | `fetchAPI` | GET public JSON; refuses this computer, the local network and redirects |
| | `ocrSearch` | Windows OCR on screenshot region to find text |

The email tool (`sendEmailDirect`, sent mail with no confirmation) and `openChromeProfile` were removed in the audit.

---

## 🛡️ Production Hardening (v2.0 — Completed)

- **System-Wide Non-Blocking Execution:** All `exec()` calls replaced with `execWithTimeout` — guaranteed anti-hang resilience and AgentLoop deadlock prevention.
- **PowerShell Script Staging:** All inline PowerShell commands refactored to secure temp-file staging patterns with safe argument passing.
- **Silent Failure Elimination:** Hardcoded fallback values removed from all telemetry and system metrics queries; explicit error propagation enforced throughout.
- **Non-Destructive Vision Pipeline:** All screenshotting migrated to `screenshot-desktop` native framebuffer access — user clipboard is never touched.
- **Bounded Action Cache:** `actionCache` enforces a 200-entry cap with 30-minute TTL auto-eviction.
- **Xstate Removal:** Legacy `xstate` state machine dependency fully removed; `ConversationalSupervisor` replaced with a plain async class (no startup crash risk).
- **Vector fast path (semantic router):** a few very common commands ("take a note", "put on some tunes", "open calculator") skip the LLM when what you SAID is very close to an example phrase (cosine distance <= 0.12 and clearly closer to one intent than any other). It is strict on purpose: only short sentences, never when the sentence says close/stop/quit/delete/don't, and never when it names a different app or site ("play believer on youtube" goes to the planner). It never delays a command: the example phrases are embedded in the background at start-up and until then (or if Ollama is slow) the planner handles everything. A WhatsApp fast path opens the chat but never sends a message you did not dictate. Tune it for your embedding model with `node scripts/calibrate_router.mjs`; set `ROCKY_ROUTER_MAX_DISTANCE`, or `ROCKY_VECTOR_ROUTER=0` to switch the vector part off. Tested against a real LanceDB (`node _tests/router.mjs`).
- **Browser (DevTools):** Rocky drives a real Chrome/Edge window over the DevTools protocol (CDP). It is started with a debugging port on `127.0.0.1` only (`tools/browser/chromeLauncher.js`) and uses its own profile folder (`data/browser_profile`; Chrome 136+ refuses a debugging port on your everyday profile, so sign in to your sites in Rocky's window once and the logins stay). The window survives Rocky restarts and Rocky re-attaches to tabs already open; if the window is closed behind his back, the next browser command opens it again. Tools: `browserOpen` (http/https only), `browserClick`/`browserType` (finds controls by accessible role and name, placeholder, label and title; never substitutes an unrelated control; reports whether the page changed), `browserRead` (title, address, controls and text) `browserTabs` (list/switch/close/new) and `browserMedia` (play, pause, toggle, seek to a time, skip forward/back, volume, mute, speed, next/previous, status for the video or audio in the page; it finds the tab with sound even when you are on another tab, and remembers the last player for "pause" then "next"). **Downloads and uploads:** `browserDownload` clicks a link/button (or opens an address), waits until the file is saved into your Downloads folder (`ROCKY_DOWNLOAD_DIR` to change) and reports the path; it never overwrites an existing file (`name (1).ext`), warns about file types that can run code (.exe, .ps1 ...) and never opens anything. `browserUpload` attaches a file you named (a full path, or words like "my resume" looked up in Desktop/Documents/Downloads/Pictures; several matches means Rocky asks) to a page's upload control, including hidden inputs and styled buttons, but never presses the site's Submit/Send. Rocky refuses to upload private keys, `.env` files, password exports, browser profiles, Windows credential stores and his own `data/` folder (symlinks are followed first), folders, empty files, and anything over 100 MB, and a list of files is all-or-nothing. Set `ROCKY_BROWSER_PORT` / `ROCKY_BROWSER_PATH` to change the port or browser. Tested end to end against a real Chromium (`node _tests/browser.mjs`).
- **Multi-Monitor Support:** One coordinate model (physical pixels of the virtual desktop, negative for monitors left of/above the main one). The PowerShell worker is per-monitor DPI aware and captures/reads any monitor; click checks watch only the monitor clicked on; OCR and vision look at the active monitor first; the overlay window hops to the monitor Rocky is visiting (`ipc/overlayPlacement.js`) and refits when monitors change. Say "move to the other monitor". Run `node scripts/check_displays.mjs` on your laptop to verify the coordinates agree.
- **Background Queue Stack Safety:** `setImmediate` used for recursive background queue processing to prevent call stack overflow on large queues.
- **Smoke Test Suite:** `_tests/smoke.mjs` has 41 tests (3 need Windows) covering runtime resilience, memory consistency, voice controller transitions, and IPC integrity.

## 🛡️ Production Hardening (v2.1 — Recent Updates)

- **Single Brain Model:** One configurable local model serves chat, planning, vision, reflection and coding, so it stays loaded in VRAM (sized for a 6 GB GPU). Change it in `config/app.config.js` or with `ROCKY_BRAIN_MODEL`.
- **Schema-Enforced JSON:** Structured calls pass the JSON schema to Ollama, validate the reply, and retry once with the validation errors fed back.
- **Electron GPU Crash Resolution:** Disabled hardware GPU acceleration in Electron while forcing SwiftShader software WebGL, resolving process crashes while keeping 3D avatar rendering intact.
- **Robust App Detection:** Upgraded `waitForAppReady` to utilize process aliases and advanced regex matching on window titles, with soft-failure fallbacks to prevent pipeline blocking.
- **Native Windows OCR:** Introduced a lightning-fast native `winOcr.ps1` PowerShell script using `Windows.Media.Ocr.OcrEngine` for exact on-screen word coordinate extraction.
- **WebGL Error Boundaries:** Implemented React Error Boundaries around the Three.js canvas to ensure graceful degradation if WebGL is entirely unavailable.
- **Vite Port Strictness:** Enforced strict port binding in Vite to prevent silent port shifting, guaranteeing Electron connects to the correct local server.
- **Dynamic Avatar Synchronization:** Integrated the global state manager into the TTS pipeline, enabling the 3D avatar to visually respond and animate in real-time when the agent speaks.

## 🛡️ Audit fixes (v2.2, see `PLAN.md`)

- **No fake background work:** the initiative engine and delegation workers are off unless `ROCKY_INITIATIVE=1`.
- **Clicks are checked:** UI Automation clicks go through the same verified `mouseClick` path as everything else, and a point found by OCR or vision during recovery is kept instead of being thrown away. Opening an app no longer runs a vision analysis.
- **Honest research answers:** the research prompt says what Rocky can actually do instead of claiming "absolute truth".
- **Safer tools:** `fetchAPI` only fetches public http(s) addresses (no localhost, private networks or redirects); `createFileWithContent` puts plain names on the Desktop; the email and Chrome-profile tools are gone. Unused, vulnerable packages were removed (`npm audit` 29 → 18 findings at the time; newer advisories raised it to 48; in-range upgrades and Electron 45 brought it to 19 with no criticals; see `ROCKY_CRITICAL_ISSUES_REPORT.md`).
- **Dead code removed:** 24 unused files (old fact store, reflection engine, window tracker, empty animation files, old verify scripts and more).
- **Tooling:** ESLint now checks the whole repo; GitHub Actions CI runs lint, build and `npm test` on every push.
- **Developer comfort:** `npm run dev` closes a leftover Rocky dev server on port 5173 first (never other programs), and DevTools open only with `ROCKY_DEVTOOLS=1`.
- **Planner model:** `ROCKY_PLANNER_MODEL` picks a separate planning model; compare candidates with `node scripts/bench_planner.mjs --model-only gemma3:4b qwen3.5:4b`.

---

## 📦 Setup Notes

- **Models:** `ollama pull gemma3:4b` and `ollama pull nomic-embed-text`. Use another model by setting `ROCKY_BRAIN_MODEL` (or only for planning, `ROCKY_PLANNER_MODEL`).
- **Switches:** `ROCKY_INITIATIVE=1` turns on the background initiative engine (off by default); `ROCKY_DEVTOOLS=1` opens DevTools with `npm run dev`.
- **Install with `npm run setup`, not `npm install`.** It runs `npm install --ignore-scripts`, then `npm rebuild sharp` (sharp downloads files the speech library needs), then `npm run native` (checks better-sqlite3 loads inside Electron). Why: better-sqlite3 13 ships a prebuilt Node-API file that works in Node and Electron alike, but when npm installs from the lockfile it misses the package's `gypfile: false` and tries to compile it, which needs Visual Studio on Windows (npm 10 and 12 both do this). If you have the Visual Studio C++ build tools, plain `npm install` also works. CI installs the same way.
- **Does it really work?** Rocky records each command, how he handled it and whether it worked in `data/command_log.jsonl`, on this computer only (`ROCKY_COMMAND_LOG=0` turns it off). `npm run stats` shows the success rate, the speed and what failed most. Saying "that didn't work" marks the last command as wrong.
- **Health check:** `npm run doctor` checks Node, the compiled libraries inside Electron (SQLite and the speech library), Ollama and its models, Whisper, Piper, Chrome and the Windows worker, with a fix for each problem.
- **Tests:** `npm test` runs every test file inside Electron's runtime (the same one the app uses; `ROCKY_TEST_RUNTIME=node` for plain Node) and prints one summary (see `TESTING.md` for the full laptop checklist). Individually: `node _tests/<name>.mjs` for any of the 28 test files in `_tests/` (some tests need Windows or `npm run setup`; `PWSH=/path/to/pwsh` also runs the real worker script under PowerShell 7). CI runs lint, `vite build` and `npm test` on every push (`.github/workflows/ci.yml`).

Large binaries and per-machine data are **not** stored in git:

- **Piper TTS (voice output):** run `powershell -ExecutionPolicy Bypass -File scripts\install_piper.ps1` once. It downloads `piper.exe` and the `en_US-lessac-medium` voice into `bin/piper/`, where `voice/tts/textToSpeech.js` expects them.
- **Speech model:** `npm run models` downloads Whisper (needs internet once; stored in `~/.rocky/models`).
- **Memory & caches** (`data/lancedb`, `data/vector`, `data/ui_maps.json`, `data/workflow_cache.json`): created automatically on first run.

---

## ⚙️ Tech Stack

| Layer | Technology |
|---|---|
| **Framework** | Electron 45 + Node.js (ESM) |
| **UI** | React 19, Vite 6, Three.js (3D avatar) |
| **AI Inference** | Ollama (one multimodal model, default `gemma3:4b`, set in `config/app.config.js` or `ROCKY_BRAIN_MODEL`). An OpenAI provider exists in code but is switched off (`useLocal = true` in `brain/index.js`) |
| **OS Automation** | Nut.js, PowerShell UIA, WinRT OCR, `screenshot-desktop` |
| **Browser Automation** | Playwright Core (CDP) |
| **Memory** | LanceDB (vector), SQLite / better-sqlite3 (knowledge graph + relational) |
| **Voice STT** | Whisper `base.en` by default (local, offline, worker thread) |
| **Voice TTS** | Piper TTS (local ONNX model) |
| **Embeddings** | Ollama `nomic-embed-text` (`ROCKY_EMBED_MODEL`); `@xenova/transformers` runs Whisper |
| **IPC** | Electron IPC (main ↔ renderer) + internal `eventBus` (Node EventEmitter) |

---

## 🔮 Future Development Roadmap

1. ~~**Dynamic App & Capability Discovery**~~ — done: installed apps are discovered from the Start menu (see *App discovery*). Remaining: learn per-app capabilities (media/hybrid) beyond the built-in lists.
2. **Structured LLM Output Enforcement:** Implement grammar-guided JSON schema validation and structured retry loops in the local inference server to guarantee zero formatting hallucinations during complex multi-step tool calls.
3. ~~**Full Multi-Monitor Vision & OCR Capture**~~ — done (see *Multi-Monitor Support*). Still to confirm on real hardware with `scripts/check_displays.mjs`.
4. ~~**VAD Auto-Recovery & Process Resumption**~~ — done (see *Self-healing voice*). Default microphone changes are followed too (see *Self-healing voice*).
5. ~~**Playwright CDP Browser Integration**~~ — done (see *Browser (DevTools)*). Downloads and uploads are covered too.
6. **Expanded SemanticRouter Cluster Coverage:** Add more pre-trained intent clusters (file management, research workflows) to increase the L0 fast-path hit rate and further reduce LLM Planner invocations.
7. **Cross-Platform Support:** Expand Windows-focused PowerShell and UIA automation layers to provide seamless native support for Linux and macOS environments.
