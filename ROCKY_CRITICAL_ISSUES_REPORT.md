# Rocky Platform: Critical Issues & Technical Debt Report
*(A Brutally Honest Assessment of Current State)*

## Status after the December 2026 audit (see `PLAN.md`)

Checked against the code; each line says what was verified.

**Fixed in the audit**
- Background "initiative" and delegation work reported success without doing anything useful: now off unless `ROCKY_INITIATIVE=1` (`_tests/initiative.mjs`).
- UI Automation clicks skipped the click check: plans now go through the verified `mouseClick` path, and a point found by OCR/vision during recovery is kept (agent-loop scenarios `desktop_click_is_verified`, `desktop_click_unchanged_recovers`).
- Opening an app ran a slow vision analysis: removed (`opening_an_app_does_not_run_vision_analysis`).
- Research answers were presented as "absolute truth": the prompt is now honest about what Rocky can do.
- The renderer crashed on `streamSpeak`: fixed.
- ESLint could not see most files and there was no CI: both fixed (`.github/workflows/ci.yml`).
- Unsafe tools: the email tool (sent mail with no confirmation) and `openChromeProfile` were removed; `fetchAPI` refuses local/private addresses and redirects; `createFileWithContent` keeps plain names on the Desktop (`_tests/tools.mjs`).
- 24 dead files and 4 unused packages were removed.
- `npm run dev` failed while a leftover dev server held port 5173: it is now closed first, never another program (`_tests/devport.mjs`).

**Still open**
- **Dependency advisories (partly fixed, K1/K2 in `PLAN.md`):** new advisories raised `npm audit` to 48 on 2026-12-03; in-range upgrades (Electron 41.10.7, Vite 6.4.6 and others) brought it to 20 with no criticals, and Electron 45 (with better-sqlite3 13) cleared the Electron findings: 19 left (6 high). The rest needs transformers v3 or upstream fixes (`tar` in electron-builder, `jimp` in nut.js).
- The Windows half of the port check (PowerShell `Get-NetTCPConnection`) is only tested on Linux so far: part of the laptop checklist in `TESTING.md`.
- Unused AI providers: `brain/aiProvider/apiProvider.js` (Gemini) is imported nowhere, and `openAiProvider.js` is only reachable by editing `useLocal` in `brain/index.js`.
- With `ROCKY_INITIATIVE=1`, the 02:00 "night shift" trigger has no handler any more (the unused `ReflectionEngine` was deleted).
- Later, by decision: the speech-engine upgrade (transformers v3) and an installable app.

The original findings below are kept, with a status on each.

---

## 1. Process & Architecture Instability
- **Electron/Vite Concurrency Crashes (partly addressed):** a leftover dev server no longer blocks the next `npm run dev`; graceful shutdown is still open. Original finding: The current dev environment is unstable. Running Vite and Electron concurrently frequently leads to harsh terminations (`exit code 3221225786` / `0xC000013A`). Graceful shutdown isn't properly handled, which risks leaving orphaned processes or locked files.
- **Monolithic Agent Loop (resolved):** `agentLoop.js` was split into focused modules under `brain/orchestrator/loop/` and is now ~200 lines, covered by recorded behaviour traces. Original finding:  `agentLoop.js` is incredibly bloated (1100+ lines). The LangGraph state machine handles everything from proactive task queuing to UI validation in a single file, making debugging state transitions and race conditions a nightmare.

## 2. Vision System & UI Detection Hacks
- **[FIXED] Clipboard-based Screenshots:** `visionHandler.js` now captures through the PowerShell worker (`vision/screenImage.js`), with `screenshot-desktop` as fallback; no code reads the clipboard for screenshots. Original finding: `visionHandler.js` captures the screen by sending a `PrintScreen` keystroke via PowerShell and reading the system clipboard (`[System.Windows.Forms.Clipboard]::GetImage()`). This completely nukes the user's clipboard history and will randomly fail if another process is using the clipboard.
- **[FIXED] Hardcoded Display Resolutions:** The LLaVA zoom-in retry loop hardcodes screen dimensions to `1920x1080` (`(xPercent / 1000) * 1920`). If Rocky runs on a 4K, 1440p, or ultra-wide monitor, the coordinate math breaks entirely, leading to wildly inaccurate clicks.
- **Brittle UI Validation (partly addressed):** clicks are checked before/after on the monitor clicked, and an unchanged screen goes to recovery; false alarms from animations have not been measured. Original finding: The state checks in `agentLoop.js` evaluate success based on whether the UI changed post-action (`True Validation Failed: UI did not change`). This frequently triggers false-positive error loops if the UI changes too quickly, too slowly, or if there's a background animation (like a blinking cursor).

## 3. PowerShell Execution & String Escaping
- **Fragile Script Generation (partly addressed):** UI lookups, OCR and screen reads go through one persistent PowerShell worker that takes JSON and never evaluates it as script; a few tools (`systemControl`, `searchFiles`, `webSearch`) still build command lines, with model text passed through the environment or escaped. Original finding: The execution layer relies heavily on dynamically generating and running temporary PowerShell scripts. Comments like *"force overwrite to fix old bugs"* (`ocrSearch.js`) and workarounds for `exec()` string escaping (`getActiveWindow.js`) highlight that the IPC bridge is currently held together by duct tape. It is highly vulnerable to injection or parsing failures.

## 4. Local Inference (Ollama) Bottlenecks
- **JSON Hallucinations (partly addressed):** structured calls pass a JSON schema to Ollama, validate the reply and retry once. Vision coordinates still depend on the model. Original finding: We are asking quantized, local models (Llama 3/Mistral/LLaVA) to return strictly formatted JSON with exact screen coordinates. Because Ollama isn't strictly enforcing JSON grammars for vision right now, the models frequently hallucinate text or return malformed JSON, instantly breaking the execution pipeline.
- **Unacceptable Latency (partly addressed):** vision is now the last resort after the UI map, UI Automation and OCR, but a vision lookup can still take two model calls. Original finding: The `detectWithRetry` loop in `visionHandler.js` takes a full screenshot, runs a LLaVA inference, then potentially crops the image and runs a *second* LLaVA inference. On standard hardware, this translates to 10-30 seconds *per click*, which is completely unviable for real-time automation.

## 5. Memory & Fact Extraction Flakiness
- **Unreliable Extractor (open):** a failed extraction is still logged and dropped (`memory/factExtractor.js`). Original finding: The `factExtractor.js` routinely fails to parse facts from the conversation stream. When the local LLM fails to format its extraction output correctly, the pipeline silently drops the context (`Failed to extract facts`). This leads to a degraded LanceDB vector index and "amnesia" during long-running sessions.

## 6. Window Positioning & Screen Coordinates
- **[FIXED] Multi-Monitor Math Failures:** The movement logic in `useRockyMovement.js` calculates target positions based on the primary window's inner bounds (`window.innerWidth` / `innerHeight`). This single-monitor assumption completely breaks on multi-monitor setups or when display scaling (DPI) differs between screens, causing the agent UI to clip off-screen or jump erratically.

## 7. Voice Input (STT) Inaccuracy & Latency
- **Whisper-Tiny Phonetic Errors (addressed):** the default is now `whisper-base.en` (configurable, `small.en` supported) running in a worker thread, with silence/hallucination filtering. Original finding: ** The local speech-to-text implementation (`speechToText.js`) relies on `Xenova/whisper-tiny.en`. While lightweight, it is highly susceptible to background noise and struggles with accents, producing messy transcripts.
- **[RESOLVED] Over-engineered Normalization:** `normalizer.js` was never in the live voice path and has been deleted; the semantic interpreter does the repair. Original finding: ** Because the raw STT output is so poor, the system forces transcripts through an "LLM Normalizer" (`normalizer.js`) to guess the user's intent and fix typos. This "band-aid" approach adds massive latency to voice commands, making verbal interaction feel extremely sluggish compared to cloud APIs.
- **Flaky PowerShell VAD (addressed):** the process is supervised (restart with back-off, heartbeat watchdog, sleep/resume restart, no-microphone handling). Original finding: ** Voice Activity Detection (VAD) is partially handed off to a native Windows script (`windowsSpeech.ps1`), which is fragile and often fails to manage microphone states cleanly.
