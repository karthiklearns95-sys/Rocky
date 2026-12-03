/**
 * App Configuration for Rocky
 */
const env = (typeof process !== 'undefined' && process.env) || {};

const config = {
  // Chrome Profiles
  defaultChromeProfile: "karthikeya kumara 3",

  // Rocky's own Chrome/Edge, driven over the DevTools protocol (CDP). Chrome 136+ refuses a debugging
  // port on the everyday profile, so Rocky uses a profile of its own (data/browser_profile): sign in
  // to your sites there once and the logins stay. The port only listens on 127.0.0.1.
  browser: {
    debugPort: Number(env.ROCKY_BROWSER_PORT) || 9222,
    executable: env.ROCKY_BROWSER_PATH || null,   // override if Chrome/Edge is installed somewhere unusual
    startTimeoutMs: 15000,
    downloadDir: env.ROCKY_DOWNLOAD_DIR || null,   // where Rocky's browser saves downloads (default: your Downloads folder)
  },

  // Semantic router (vector fast path for a few common commands). Cosine distance: 0 = identical.
  // Strict on purpose; a miss only means the normal planner handles the command. Tune with
  // `node scripts/calibrate_router.mjs` (needs Ollama running).
  router: {
    enabled: env.ROCKY_VECTOR_ROUTER !== '0',
    maxDistance: Number(env.ROCKY_ROUTER_MAX_DISTANCE) || 0.12,
    minMargin: Number(env.ROCKY_ROUTER_MIN_MARGIN) || 0.04,
    maxWords: 8,
    queryTimeoutMs: 1500,
    seedTimeoutMs: 20000,
    firstEmbedTimeoutMs: 60000,   // the first embedding loads the model into Ollama
    retrySeedMs: 30 * 1000,
  },

  // Background "initiative" (react to new files in Downloads/Desktop, timed triggers) and the
  // background worker it hands tasks to. OFF by default: the worker could not run any step yet
  // reported success ("your background task is finished"). Set ROCKY_INITIATIVE=1 to turn it on
  // again once it has been rebuilt.
  initiative: {
    enabled: env.ROCKY_INITIATIVE === '1',
  },

  // File System
  defaultSavePath: "Desktop", // Relative to USERPROFILE

  // Local models (Ollama). Tuned for a 6 GB GPU: one small multimodal model
  // serves chat, planning, fact extraction and vision so it stays loaded.
  // Override any of them with ROCKY_*_MODEL env vars; no code change needed.
  models: {
    brain: env.ROCKY_BRAIN_MODEL || 'gemma3:4b',
    // The model that plans multi-step tasks. Same as brain unless set (compare with scripts/bench_planner.mjs).
    // A different model here means Ollama may swap models in the 6 GB GPU between chat and planning.
    planner: env.ROCKY_PLANNER_MODEL || env.ROCKY_BRAIN_MODEL || 'gemma3:4b',
    vision: env.ROCKY_VISION_MODEL || env.ROCKY_BRAIN_MODEL || 'gemma3:4b',
    coder: env.ROCKY_CODER_MODEL || env.ROCKY_BRAIN_MODEL || 'gemma3:4b',
    reflection: env.ROCKY_REFLECTION_MODEL || env.ROCKY_BRAIN_MODEL || 'gemma3:4b',
    embedding: env.ROCKY_EMBED_MODEL || 'nomic-embed-text',
  },

  // Speech recognition (Whisper, runs on the CPU in a worker thread so it never blocks the app).
  // base.en is fast and clearly better than tiny.en; small.en is the most accurate but ~3x slower.
  // Override with ROCKY_STT_MODEL (e.g. Xenova/whisper-small.en). If the chosen model cannot be
  // loaded (first run offline, bad download) the next one in fallbackModels is tried.
  stt: {
    model: env.ROCKY_STT_MODEL || 'Xenova/whisper-base.en',
    fallbackModels: ['Xenova/whisper-tiny.en'],
    cacheDir: env.ROCKY_MODEL_CACHE || null,   // default: ~/.rocky/models
    wakeWord: 'rocky',
    vadReadyTimeoutMs: 45000,   // the microphone process may start slowly while the AI models load
    minSpeechMs: 350,        // shorter clips are clicks and breaths, not commands
    minRms: 0.004,           // quieter than this is silence (0..1 scale)
    quietRms: 0.012,         // below this, a stock Whisper phrase ("thank you") is a hallucination
    maxQueue: 4,             // clips waiting for the recogniser; the oldest are dropped first
    maxClipAgeMs: 20000,     // a clip that waited longer than this is too stale to act on
    requestTimeoutMs: 45000, // one transcription must finish within this or the worker is restarted
  },

  // How long Ollama keeps the model in VRAM after a request.
  ollamaKeepAlive: env.ROCKY_KEEP_ALIVE || '30m',
  generateTimeoutMs: Number(env.ROCKY_GENERATE_TIMEOUT_MS) || 120000,   // give up on a reply after this long
};

export default config;
