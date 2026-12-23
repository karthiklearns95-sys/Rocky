# Rocky: action plan

From the audit of `main-ndgkok` @ `f5e8f14`. Order: 🔴 critical, then P0, then 🟠 high, then P1, then the rest.
Tasks that touch the same files are grouped so each file is opened once.

Legend: **Effort** S = under an hour, M = a few hours, L = a day or more. ❓ = needs your decision (see the end).

---

## Group A: Stop the fake background work (🔴 Critical)

- [x] **A1. Turn off the file-watch and timed triggers, and the background "worker agent"** ❓D1
  - ✅ **Done:** `config.initiative.enabled` (off unless `ROCKY_INITIATIVE=1`). The engine starts no watchers or timers, and "write a … script" is a normal request. Worker code kept for a later rebuild (D1 b). New `_tests/initiative.mjs` (4 tests); the one changed golden was reviewed. 24/24 test files pass, vite build OK.
  - **Why:** every PDF/CSV/DOCX/TXT/PNG/JPG landing in Downloads or Desktop (including Rocky's own downloads) spawns a worker thread and an LLM call. The worker runs nothing (it reads `step.action`, but plans use `step.tool`), still reports success, and Rocky says "Hey, your background task is finished." The "write a script…" voice shortcut uses the same path.
  - **Files:** `brain/orchestrator/initiativeEngine.js`, `brain/orchestrator/agentLoop.js` (start-up + `WORKER_TASK_COMPLETE`), `brain/orchestrator/loop/fastPath.js` (`delegateTask`), `config/app.config.js`.
  - **Approach:** add `config.initiative.enabled` (default **off**). When off, start no watchers or timers, and route "write a script…" to normal chat instead of the worker. Leave `delegationManager.js` / `workerAgent.js` in place but unused (removal is part of D1).
  - **Effort:** S
  - **Verify:**
    - New test: with the default config, a file created in a watched folder fires no trigger and spawns no worker.
    - "write a python script…" no longer takes the delegate path.
    - Agent-loop goldens re-recorded and reviewed.

## Group B: Know what actually works (P0, needs you)

- [ ] **B1. Run the laptop checklist on the current code**
  - **Why:** the most important recent fixes (125 % click scaling, planner guardrails, quick answers, Rocky ignoring his own voice) have only Linux and mock tests.
  - **Files:** none (`TESTING.md`, `scripts/check_displays.mjs`, `scripts/calibrate_router.mjs`).
  - **Approach:** you run it, ideally in a local Claude Code session on the laptop; results feed Groups C and F.
  - **Effort:** S (your time)
  - **Verify:** `check_displays` shows OK on both monitors, and each `TESTING.md` item is ticked or has a log.

## Group C: Make "do it" reliable and fast (P0 + 🟠 High; shares `execute.js`)

- [x] **C1. Send `desktopClick` through the verified click path**
  - ✅ **Done:** `planSanitizer.js` turns every `desktopClick {query}` into `mouseClick {label}` for new, saved and routed plans. New scenarios `desktop_click_is_verified` and `desktop_click_unchanged_recovers`, recorded before the change (failing as an unknown tool) and after (locate, hover, verify, click, verify, OCR recovery). 24/24 test files, vite build OK. The planner prompt needs no change.
  - **Why:** the planner is told to use `desktopClick` for every desktop click, but only `mouseClick` gets the before/after screen check and the recovery strategies.
  - **Files:** `brain/orchestrator/loop/states/execute.js` (`isClick`, around line 58), `tools/desktop/desktopController.js`, `brain/planner/workflowPlanner.js` (prompt rules).
  - **Approach:** in the execute state, treat `desktopClick {query}` exactly like `mouseClick {label}`: locate with UIA, then OCR, then click, verify and recover. The planner prompt then names one click tool.
  - **Effort:** M
  - **Verify:**
    - New agent-loop scenarios: `desktopClick` gets verified; an unchanged screen triggers recovery.
    - Goldens reviewed; `npm test`.
- [x] **C1b. OCR recovery never clicked where OCR found the button** (found during C1)
  - ✅ **Done:** `clickResolver.resolveMouseClickArgs` keeps a point that recovery found (`_ocrLocated` / `_visionLocated`). Goldens: the OCR-recovery retries now click (150, 250), where OCR found the button, instead of (100, 200) again; the vision retries skip a redundant second lookup. No response changed. 24/24 test files.
  - **Why:** recovery writes the OCR point into the step, but `prepareClick` re-resolves the label with `locateUIElement` and overwrites it with the first, wrong spot (golden `click_unchanged_then_ocr_recovery` clicks (100, 200) twice; OCR said (150, 250)).
  - **Files:** `brain/orchestrator/clickResolver.js` (`resolveMouseClickArgs`).
  - **Approach:** keep a point that recovery has already located (`_ocrLocated`).
  - **Effort:** S
  - **Verify:** the recovery goldens click the OCR point; reviewed diff.
- [x] **C2. Stop the automatic vision analysis after every app open**
  - ✅ **Done:** `uiMapCoordinator.maybeResolveUIMapAfterStep` only attaches a saved, still-valid map (no AI); the vision call is gone. New scenario `opening_an_app_does_not_run_vision_analysis`: 1 `analyze_ui` call with the old code, 0 now, task still completes. 24/24 test files, vite build OK.
  - **Why:** after open/focus of an app with no saved map, Rocky screenshots and asks the vision model. It is rejected as `low_confidence`, so it repeats every time and adds seconds of GPU work to "open notepad".
  - **Files:** `brain/orchestrator/uiMapCoordinator.js` (194–214), `brain/orchestrator/loop/states/execute.js` (lines 83 and 287).
  - **Approach:** only analyse the screen when asked ("describe my screen") or as a click fallback, never after open/focus.
  - **Effort:** S
  - **Verify:** new scenario: open_resource → waitForAppReady → focusWindow makes no `analyze_ui` / vision call; goldens reviewed.

## Group D: Wrong or crashing output (🟠 High, small)

- [x] **D1. Research answers: stop presenting nothing as "web facts"** ❓D2
  - ✅ **Done (option a):** `plan.js answerWithResearch` no longer injects the search tool's message as "ACTUAL CURRENT FACTS… ABSOLUTE TRUTH". Rocky answers from what he knows, says when it may be out of date, and points to the search he opened (or says opening it failed). Both research goldens reviewed (prompt only); "ABSOLUTE TRUTH" appears nowhere. 24/24 test files.
  - **Why:** `webSearch` only opens Google and returns "Rocky searched for X. Amaze.", and that string is fed to the model as "ACTUAL CURRENT FACTS… ABSOLUTE TRUTH". Answers are invented but framed as verified.
  - **Files:** `brain/orchestrator/loop/states/plan.js` (`answerWithResearch`, 62–75), `tools/system/webSearch.js`.
  - **Approach:** depends on D2: (a) honest answer, no fake facts, plus the search opened for you; or (b) real results read from Rocky's own browser.
  - **Effort:** S for (a), M for (b)
  - **Verify:** scenario: a research question never puts "ABSOLUTE TRUTH" around tool text that isn't search results; for (b), a test with a local results page.
- [x] **D2. Fix the `streamSpeak` crash in Rocky's window**
  - ✅ **Done:** `Rocky.jsx` takes `streamSpeak` from `useVoiceController`. Reproduced in the real Electron app here: two streamed tokens gave two `streamSpeak is not defined` errors; after the fix, none. The `no-undef` error is gone; two older lint findings in the file (unused `React` import, a hook-deps warning) are left for E1. vite build OK, 24/24 test files.
  - **Why:** `Rocky.jsx:56` calls `streamSpeak`, which is never taken from the hook, so every streamed token throws a ReferenceError.
  - **Files:** `ui/components/Rocky/Rocky.jsx`.
  - **Approach:** destructure `streamSpeak` from `useVoiceController`, or remove the token listener if streaming isn't used.
  - **Effort:** S
  - **Verify:** eslint `no-undef` clean for the file; `vite build`; run the app here with a streamed reply and see no `[UI error]`.

## Group E: Tooling that catches bugs (🟠 High)

- [x] **E1. Fix the linter config and the real errors it finds**
  - ✅ **Done:** `eslint.config.js`: browser globals for `ui/`, Node globals elsewhere, `.mjs`/`.cjs` included, house rules (`_`-prefixed = deliberately unused, empty catch = deliberately ignored). 57 real findings fixed without behaviour changes: unused imports and variables, `catch (e)` to `catch`, `cause` on re-thrown errors, browser-side `document` declared, intentional control-character regexes marked, the brain import in `services/index.js` kept as a side-effect import, and the unused STT state in `useVoiceController` removed. `npm run lint`: **0 problems, exit 0** (was 146). 24/24 test files, vite build OK, real app: 3D canvas renders, no renderer or main errors.
  - **Why:** browser globals applied to Node files give 146 problems, 71 of them false, which is how `streamSpeak` slipped through. `.mjs`/`.cjs` files aren't linted.
  - **Files:** `eslint.config.js`, plus whatever real errors appear (unused vars, empty catches made explicit).
  - **Approach:** browser globals for `ui/**`, Node globals elsewhere, include `.mjs`/`.cjs`; fix real findings without changing behaviour.
  - **Effort:** M
  - **Verify:** `npm run lint` exits 0; `npm test` still 23/23 or more.
- [x] **E2. CI: lint + tests on every push** ❓D5
  - ✅ **Done:** `.github/workflows/ci.yml` (Ubuntu, Node 22: `npm ci`, lint, vite build, `npm test` with the runner's Chrome). First run #47163311735 on `0448a1f`: **success**. The job log shows 24/24 test files, including browser.mjs (37) and transfers.mjs (25) against real Chrome.
  - **Files:** `.github/workflows/ci.yml` (new).
  - **Approach:** Ubuntu runner: `npm ci`, `npm run lint`, `npm test` (Windows-only tests skip themselves).
  - **Effort:** S
  - **Verify:** the workflow runs green on GitHub for this branch.

## Group F: Dependencies (🟠 High)

- [x] **F1. Remove unused packages; upgrade nodemailer**
  - ✅ **Done:** removed `desktop-screenshot`, `mic`, `whisper-node`, `duck-duck-scrape` (0 importers each; 61 packages gone from the tree). `npm audit --omit=dev`: **29 findings (6 critical) → 19 (1 critical)**. The last critical is `cross-spawn@6` via nut.js's clipboard helper (slow-regex issue, low local risk; needs a nut.js change, left open). nodemailer is not upgraded: it is removed with the email tool in H1 (decision D4). Lint 0, 24/24 test files, vite build OK, real app starts with the 3D view and no errors.
  - **Why:** 29 audit findings (6 critical), mostly from packages never imported: `desktop-screenshot`, `mic`, `whisper-node`, `duck-duck-scrape`.
  - **Files:** `package.json`, `package-lock.json`.
  - **Effort:** S
  - **Verify:** `npm ci`, `npm test`, `npm run build` (vite) and `npm audit --omit=dev` counts before and after, noted here.
- [ ] **F2. Move speech recognition to `@huggingface/transformers` v3** ❓D3
  - **Why:** `@xenova/transformers` v2 pins onnxruntime 1.14 (vulnerable, and the source of the ~150 warning lines).
  - **Files:** `voice/stt/whisperWorker.js`, `scripts/download_models.mjs`, `package.json`, tests.
  - **Approach:** swap the import and pipeline options; models re-download once.
  - **Effort:** M
  - **Verify:** voice tests pass; on the laptop, `npm run models` then speech recognized.

## Group G: Model quality (P1)

- [x] **G1a. Planner benchmark script + separate planner model option**
  - ✅ **Done:** `scripts/bench_planner.mjs <model> [<model> …]` plans 20 real commands per model and scores valid steps, plan check, needed/forbidden tools, typed text and seconds; nothing is executed. New `config.models.planner` (`ROCKY_PLANNER_MODEL`, default = brain model) used by `brain/index.js`. Scoring tests in `_tests/plancheck.mjs` (13 pass). End-to-end run against a stand-in Ollama scored its 2 right plans 2/20 with a reason for each failure. Lint 0, 24/24 test files, build OK, real app starts.
- [x] **G1b. Run the comparison on the laptop and pick the planner model** (needs you: `ollama pull qwen3.5:4b`, then `node scripts/bench_planner.mjs gemma3:4b qwen3.5:4b`, send the table)
  - ✅ **Done (laptop, 2026-12-05):** gemma3:4b 14/20 right, 2.8 s per plan; qwen3.5:4b 10/20, 94.7 s (half its plans were not valid JSON, likely its "thinking" output). **Decision: keep gemma3:4b**, no `ROCKY_PLANNER_MODEL`. gemma's misses: browser tools when the web is not mentioned (search box, focus chrome, volume), search words not typed (youtube lo-fi, google weather), Spotify not opened before searching.
- [ ] **G3. Fix gemma's planning misses found in G1b** (target ≥ 18/20 on the same bench). Tighten the plan check and the planner's rules/examples for: no browser tools unless the request names the web or a site; a "search X for Y" plan must type Y; "open APP and …" must open APP first. Verify with tests here, then one bench run on the laptop.
  - 🔶 **Code done, laptop number still missing.** The everyday sentences no longer reach the model (see M2). For the rest: browser tools are offered only when the request is about the web, tool names are fixed in the output format, the check now refuses a plan that skips "open APP" or never enters the search words, and a refused plan is asked for once more with the reason (it used to end the command). The bench grew to 30 commands, 10 of them only for the model, and now follows Rocky's real path (`--model-only` compares models). Tests: `_tests/plancheck.mjs` 18, two new golden traces. **Needs you:** `node scripts/bench_planner.mjs gemma3:4b`; ticked when the model part is good.
- [ ] ~~**G1. Planner bake-off: qwen3.5:4b vs gemma3:4b**~~ (split into G1a / G1b above)
  - **Files:** `scripts/bench_planner.mjs` (new), `config/app.config.js` (separate planner model option).
  - **Approach:** about 20 real commands; score valid JSON, plan-check pass, right tools, and seconds per plan. Runs on your laptop.
  - **Effort:** M
  - **Verify:** the script prints a table; you pick the winner and we set it as default.
- [ ] **G2. Calibrate the vector fast path**
  - **Approach:** you run `node scripts/calibrate_router.mjs`; I set the threshold from its output.
  - **Effort:** S
  - **Verify:** the script's suggested value is applied; router tests still pass.

## Group H: Latent unsafe tools (🟡 Medium, unreachable today)

- [x] **H1. Fix or remove: `createFileWithContent`, `openChromeProfile`, `sendEmailDirect`, `fetchAPI`** ❓D4
  - ✅ **Done (D4):**
    - **Removed** `sendEmailDirect` + `nodemailer`, `openChromeProfile` + the `defaultChromeProfile` config (your profile name), and the unused mail-sent relay in services/preload.
    - **`fetchAPI`:** http(s) GET only; refuses localhost and private, link-local and CGNAT IPs (also when a public name resolves to one); no redirects; 10 s timeout.
    - **`createFileWithContent`:** plain file names only, directly on the Desktop.
    - New `_tests/tools.mjs` (7 tests: Ollama/localhost/private/rebinding/scheme/credentials refused, GET-only + no-redirect, traversal refused with nothing written). Still not in the planner's automation list.
    - Audit 19 → 18. Lint 0, 25/25 test files, build OK, real app starts with no errors.
  - **Why:**
    - `createFileWithContent`: `..\` escapes the Desktop folder.
    - `openChromeProfile`: `\"` escaping is ignored by `cmd.exe`, so command injection is possible.
    - `sendEmailDirect`: sends with no confirmation and imports a missing file.
    - `fetchAPI`: no address checks.
  - **Files:** `tools/system/{createFileWithContent,openChromeProfile,sendEmailDirect,fetchAPI}.js`, `tools/index.js`.
  - **Effort:** S–M
  - **Verify:** unit tests for path containment and injection strings; tools stay out of the planner list unless you decide otherwise.

## Group I: Cleanup and docs (🟡 Medium / 🟢 Low)

- [x] **I1. Delete dead code** ❓D1
  - ✅ **Done** (moved before E1 so lint isn't fixed in files about to go): 24 files removed: factStore, reflectionEngine, spatialReasoner, normalizer, correctionHandler, elementResolver, windowTracker, desktopSessionStore, uiaController.ps1, App.jsx, ModularRobot.jsx, 5 empty animation files, 8 validation scripts. Each checked to have no importer; the only one was a smoke test that checked windowTracker exports a function, removed with it. The worker (D1 b) and cloud providers are kept. 24/24 test files, vite build OK, real app starts with no load errors.
  - **Files:**
    - `memory/factStore.js`, `memory/reflectionEngine.js`
    - `vision/spatialReasoner.js`, `voice/stt/normalizer.js`, `workflows/correctionHandler.js`
    - `tools/desktop/{elementResolver,windowTracker,desktopSessionStore}.js`, `tools/desktop/uiaController.ps1`
    - `ui/App.jsx`, `ui/components/Rocky/ModularRobot.jsx`, `ui/animations/*.anim.js` (5 empty)
    - `validation/verify_*.js` (8)
    - optionally `brain/orchestrator/{delegationManager,workerAgent}.js`, and unused cloud providers + `openai` / `@google/genai`
  - **Effort:** S
  - **Verify:** `npm test`, `npm run lint`, `vite build`; app start-up run here.
- [x] **I2. Bring the docs up to date:** README status and tool count, `ROCKY_CRITICAL_ISSUES_REPORT.md` (mark fixed, list open), `TESTING.md`.
  - ✅ **Done:** each claim checked against the code. README: 29 tools (registry rebuilt from `tools/index.js`), initiative/delegation marked off, router threshold 0.12, vision model instead of LLaVA, new switches and audit section. TESTING.md: 26 test files, smoke 41, planner bench step, port check. Report: fixed vs open, each with what was verified. Every file path the docs name exists or is created at run time. **Found:** `npm audit` now reports 48 (4 critical) with an unchanged lockfile because of new advisories; logged as open, not fixed here. Lint 0, 26/26, build OK.
  - **Effort:** S
  - **Verify:** every claim cross-checked against the code.
- [x] **I3. `npm run dev` frees a stale port 5173 first; quieter logs** (DevTools only on request).
  - ✅ **Done:** new `predev` script `scripts/dev_port.mjs`. If 5173 is busy, it closes only Vite processes started from this Rocky folder, re-checking until none is left; any other program is named and left alone. DevTools open only with `ROCKY_DEVTOOLS=1`. New `_tests/devport.mjs` (6 tests, including a real Vite closed and a real unrelated server left running). Verified here on 5173 with a real leftover. The Windows lookup (PowerShell `Get-NetTCPConnection`) is untested off Windows: part of the laptop checklist. Lint 0, 26/26 test files, build OK, real app OK.
  - **Files:** `scripts/dev_port.mjs`, `package.json`, `ipc/main.cjs`.
  - **Effort:** S
  - **Verify:** on the laptop, starting twice no longer fails.

## Group K: Dependency security (added 2026-12-03, you asked for it)

- [x] **K1. Clear the new `npm audit` findings (48: 4 critical, 30 high) with the smallest safe upgrades.**
  - ✅ **Done:** `npm audit fix` (lockfile only, `package.json` unchanged): **48 → 20, critical 4 → 0, high 30 → 7.** Electron 41.4.0 → 41.10.7, Vite 6.4.2 → 6.4.6, concurrently 9.2.5, plus patched axios, undici, ws, shell-quote, cross-spawn and others. better-sqlite3 still works in the new Electron; lint 0, 26/26, build OK, real app OK.
- [ ] **K2. What is left needs a major upgrade or has no fix (your call):**
  - [x] **K2a. Electron 41 → 45** (you said go).
    - ✅ **Done:** Electron 45.6.1. Breaking changes for 42–45 checked against our code: the preload only uses `contextBridge`/`ipcRenderer`, there is no `clipboard` in the renderer, and Electron now downloads itself on first use instead of in `npm install` (our scripts call `require('electron')`, which triggers that). better-sqlite3 12 → 13: one prebuilt Node-API file now works in Node and Electron, so `scripts/native_for_electron.mjs` only checks (and names the leftover `build/` folder that 13.2 would load first) and `@electron/rebuild` was removed. Verified here: SQLite + FTS5 in Electron 45, a planted bad build reported correctly, lint 0, 26/26, build OK, real app OK, doctor OK. `npm audit` 20 → 19, no Electron findings. **Laptop:** window, overlay, clicks and voice need the checklist (B1) on Electron 45.
  - `@xenova/transformers` v2 → `@huggingface/transformers` v3 (high, via `onnxruntime-web`/`protobufjs`/`sharp`). This is F2 (D3: later). Effort M.
  - `tar` (high) inside `node-gyp` and `electron-builder`: no release of either accepts the fixed tar 8 yet. Build-time only; it unpacks files they download themselves. Wait for upstream.
  - `electron-builder` (moderate, `minimatch`): npm's "fix" is a downgrade to v24; packaging is J1 (later). Wait.
  - nut.js → `jimp` → `file-type` (moderate): no fix upstream.
  - **What:** new advisories since F1 (same lockfile). First `npm audit fix` (in-range upgrades only), then look at what is left: Electron, Vite, `@xenova/transformers` (needs v3 = F2/D3) and nut.js's `jimp` (no fix upstream). Anything that needs a major upgrade or a package swap is reported, not forced.
  - **Effort:** M
  - **Verify:** `npm audit` before/after, lint, `npm test`, `vite build`, real app start-up here.

## Group L: Found while testing on the laptop

- [x] **L1. "Come back" / "move to center" did not work by voice.** Whisper heard "move to center" as "photo center", "of the counter center" and "come to set up", and only the exact words matched.
  - ✅ **Done:** `parseMove()` in `brain/orchestrator/loop/fastPath.js` accepts "come back/here/to me", go/come/walk/move to center/centre/middle/corners, and a short sentence (≤ 4 words) ending in center/centre/middle unless it asks for something else ("open photo center" stays an app request). The brain checks it before the interpreter (`brain/index.js`), so a garbled sentence can't be filed as chat or as an app. New `_tests/fastpath.mjs` (6 tests, including the laptop's exact phrases). Verified in the real app here: "photo center", "come back", "of the counter center" reach the avatar as `center`; "open photo center" does not. Lint 0, 27/27, build OK.

- [x] **L2. `npm install` failed on the laptop after K2a** ("could not find any Visual Studio installation").
  - ✅ **Done:** cause: when npm installs from the lockfile it ignores better-sqlite3 13's `gypfile: false` (the lockfile doesn't keep that field) and runs `node-gyp rebuild`; confirmed in npm 10.9.2, 10.9.9 and 12.2.3's source and reproduced here. Skipping all install scripts was tested and breaks Whisper (sharp's install downloads its files). Fix: `npm run setup` = `npm install --ignore-scripts && npm rebuild sharp && npm run native`; CI installs the same way; doctor now also checks the speech library loads in Electron (fix: `npm rebuild sharp`). Verified on a fresh copy: setup OK, SQLite + speech library load in Electron 45, 27/27 tests; doctor catches a removed sharp build. Alternatives you can still pick: Visual Studio C++ build tools (then plain `npm install` works) or Electron 42 (no longer patched; not recommended).

## Group M: Stabilise (added 2026-12-23, "whatever you can complete, yes")

- [x] **M1. Shortcuts were typed instead of pressed.** `pressKey` knew only single keys; `^s`, `%{F4}` or `ctrl+s` were typed into the document as text and reported as done. That broke "close this window", Spotify search, WhatsApp search and every keyboard fallback.
  - ✅ **Done:** `tools/system/keys.js` reads both notations and presses the real combination; an unknown key is refused, never typed. Alt+F4 is refused when Rocky himself or the bare desktop is in front. Instant commands now report a failure instead of always saying "executed". Tested with a recording keyboard (`_tests/direct.mjs`); **real key presses on Windows are on the laptop checklist.**
- [x] **M2. Everyday commands without AI** (roadmap step 3, first half). They went through two model calls (interpreter, then planner).
  - ✅ **Done:** `brain/orchestrator/directCommands.js`: open / close / switch to an app, open and type, notes, search in an app or on a site, type into a field, shortcuts, click, scroll, volume (also "set the volume to 30"), media, tabs, websites. Only when a rule matches the whole sentence; everything else goes to the AI as before. Also fixed: "mute" matched inside other words ("commute"). Checked in the real app here with a counting stand-in for Ollama: 0 AI calls for these.
- [x] **M3. Record what really works.** `data/command_log.jsonl` (this computer only, `ROCKY_COMMAND_LOG=0` = off): each command, how it was handled, whether every step worked, and how long it took. "That didn't work" marks the last one wrong and drops its saved plan. `npm run stats` prints the success rate, speed and top failures.
  - ✅ **Done:** tests in `_tests/direct.mjs`; the golden traces now also pin the recorded outcome of every scenario. **Found and fixed:** commands ran as "background" work, so finished tasks never reached Rocky's mood or shared memories.
- [x] **M4. Ask before anything risky.** Plans made by the AI that would pay, delete, upload, type into a terminal, or send/close something she did not mention are held back: "Should Rocky click "delete"? Yes or no." Expires after 60 s.
  - ✅ **Done:** `brain/orchestrator/loop/riskCheck.js`; tests + golden trace; checked in the real app here. After the question Rocky listens 12 s without the wake word, and "stop" cancels the waiting plan.
- [ ] **M5. One AI call instead of two** for everything the rules do not cover (interpreter + planner → one). Waits for a week of `npm run stats`, so we can tell whether it helps.

## Group J: Installable app (deferred unless you want it) ❓D6

- [ ] **J1. Make `npm run build` produce a working Windows app**
  - **What:** `app.isPackaged` instead of `NODE_ENV`; electron-builder config with `asarUnpack` for `.ps1`/native modules; `data/` → `app.getPath('userData')` (moves your memory files, a data migration); Piper/models location.
  - **Effort:** L
  - **Verify:** build on Windows, install, run the checklist.

---

## Decisions (answered: all recommendations accepted)

D1: off by default, delete dead code, keep the worker for later (b). D2: (a). D3: later. D4: remove email + Chrome-profile, fix file-create + fetch. D5: yes. D6: later.

### Original questions

- **D1. Background features and dead code.** OK to switch the file-watch/timer triggers and the background worker **off by default** (A1)? And to **delete** the dead files in I1? I recommend off now and deletion. Also choose between:
  - **(a)** delete `delegationManager.js`/`workerAgent.js` too; or
  - **(b)** keep them for a later rebuild.
- **D2. Web research answers (D1):**
  - **(a)** quick and honest: Rocky says he can't check the web and opens the search for you; or
  - **(b)** real results read from Rocky's browser (more work, depends on Google's page layout).
  - I recommend (a) now, (b) later.
- **D3. Speech engine upgrade (F2):** breaking change, models re-download once (about 150 MB). Do it now or later?
- **D4. Risky tools (H1):** fix them, or remove email / file-create / Chrome-profile / fetch entirely? I recommend **remove email and Chrome-profile**, **fix file-create and fetch**, and keep all of them out of the planner.
- **D5. CI (E2):** OK to add a GitHub Actions workflow? Pushing workflow files can need extra GitHub permission. If the push is refused I'll stop and tell you.
- **D6. Installable app (J1):** do it now, or keep running Rocky with `npm run dev` for now? It includes moving your memory data to the standard app-data folder, a data move I'd ask before doing. I recommend later.

Rules I'll follow: one task at a time, the smallest complete fix, verify (lint, build, tests, new test where missing), tick here with a one-line note, progress update every 3–5 tasks, and stop and ask if anything fails or grows.
