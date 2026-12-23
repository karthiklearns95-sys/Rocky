import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { normalizeSpoken } from '../resolver/appLaunchPlan.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CACHE_FILE = path.join(__dirname, '..', 'data', 'workflow_cache.json');

export default class WorkflowCache {
  constructor() {
    this.cache = {};
    this.load();
  }

  load() {
    try {
      if (fs.existsSync(CACHE_FILE)) {
        const all = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf-8'));
        // Entries saved under the old, too-broad keys are dropped (some were plans for the wrong request).
        this.cache = Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith('v2::')));
      }
    } catch (e) {
      console.warn('[WorkflowCache] Could not load cache:', e.message);
      this.cache = {};
    }
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
      fs.writeFileSync(CACHE_FILE, JSON.stringify(this.cache, null, 2));
    } catch (e) {
      console.warn('[WorkflowCache] Could not save cache:', e.message);
    }
  }

  /**
   * The key includes what Grace said. It used to be only the goal label and the extracted details,
   * so "desktop_automation" with no details matched almost every request, and one bad plan was
   * replayed for unrelated commands. "v2" also retires every entry saved under the old keys.
   */
  generateKey(goal, entities, request = '') {
    // Sort keys to ensure consistent hash regardless of entity order
    const sortedEntities = Object.keys(entities || {}).sort().reduce((acc, key) => {
      acc[key] = entities[key];
      return acc;
    }, {});
    const said = normalizeSpoken(request).replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim();
    return `v2::${goal}::${JSON.stringify(sortedEntities)}::${said}`;
  }

  get(goal, entities, request = '') {
    const key = this.generateKey(goal, entities, request);
    const entry = this.cache[key];
    
    if (entry) {
      // Decay: If older than 7 days, invalidate
      if (Date.now() - entry.timestamp > 7 * 24 * 60 * 60 * 1000) {
        delete this.cache[key];
        this.save();
        return null;
      }
      return entry.plan;
    }
    return null;
  }

  set(goal, entities, plan, request = '') {
    // ONLY store valid non-empty plans
    if (!plan || !Array.isArray(plan) || plan.length === 0) return;
    
    const key = this.generateKey(goal, entities, request);
    this.cache[key] = {
      plan,
      timestamp: Date.now()
    };
    this.save();
    console.log(`[WorkflowCache] Saved workflow for goal: ${goal}`);
  }

  invalidate(goal, entities, request = '') {
    const key = this.generateKey(goal, entities, request);
    if (this.cache[key]) {
      delete this.cache[key];
      this.save();
      console.log(`[WorkflowCache] Invalidated cache for goal: ${goal}`);
    }
  }

  /** Drop every saved plan for this sentence, whatever goal it was filed under (she said it went wrong). */
  forget(request) {
    const said = this.generateKey('', {}, request).slice('v2::::{}'.length);
    const keys = Object.keys(this.cache).filter((k) => k.endsWith(said));
    for (const k of keys) delete this.cache[k];
    if (keys.length) this.save();
    return keys.length;
  }
}

export const workflowCache = new WorkflowCache();
