// Local configuration: API keys, preferences and where runs are kept.
// Everything lives on the user's machine in ~/.promptwright (or PROMPTWRIGHT_HOME).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const HOME = process.env.PROMPTWRIGHT_HOME || path.join(os.homedir(), '.promptwright');
export const RUNS_DIR = path.join(HOME, 'runs');
export const LESSONS_DIR = path.join(HOME, 'lessons');
const CONFIG_FILE = path.join(HOME, 'config.json');

// Environment variables each provider's key is read from (the usual names).
export const KEY_ENV = {
  fal: ['FAL_KEY', 'FAL_API_KEY'],
  replicate: ['REPLICATE_API_TOKEN'],
  openai: ['OPENAI_API_KEY'],
  anthropic: ['ANTHROPIC_API_KEY'],
  gemini: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
};

let cache = null;

export function loadConfig() {
  if (cache) return cache;
  try {
    cache = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  } catch {
    cache = {};
  }
  cache.keys ??= {};
  cache.settings ??= {};
  return cache;
}

export function saveConfig(next) {
  fs.mkdirSync(HOME, { recursive: true });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2), { mode: 0o600 });
  cache = null;
  return loadConfig();
}

/** The key for a provider: environment first, then the local config file. */
export function getKey(provider) {
  for (const name of KEY_ENV[provider] || []) {
    if (process.env[name]) return process.env[name];
  }
  return loadConfig().keys[provider] || '';
}

/** Where a key comes from, without revealing it. */
export function keySource(provider) {
  for (const name of KEY_ENV[provider] || []) {
    if (process.env[name]) return `env ${name}`;
  }
  return loadConfig().keys[provider] ? 'config file' : null;
}

/** A setting: PROMPTWRIGHT_<NAME> env var, then config file, then the fallback. */
export function setting(name, fallback) {
  const env = process.env[`PROMPTWRIGHT_${name.toUpperCase()}`];
  if (env !== undefined && env !== '') return env;
  const v = loadConfig().settings[name];
  return v === undefined || v === '' ? fallback : v;
}

export function setKeys(keys) {
  const cfg = structuredClone(loadConfig());
  for (const [k, v] of Object.entries(keys || {})) {
    if (!(k in KEY_ENV)) continue;
    if (v) cfg.keys[k] = String(v).trim();
    else delete cfg.keys[k];
  }
  return saveConfig(cfg);
}

export function setSettings(settings) {
  const cfg = structuredClone(loadConfig());
  for (const [k, v] of Object.entries(settings || {})) {
    if (v === null || v === '') delete cfg.settings[k];
    else cfg.settings[k] = v;
  }
  return saveConfig(cfg);
}
