// Loads generator profiles (YAML) and matches a model id to the right one.
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { ROOT, HOME } from './config.js';

const DIRS = [path.join(ROOT, 'profiles'), path.join(HOME, 'profiles')]; // later dirs override

let cache = null;

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (/\.ya?ml$/i.test(e.name)) out.push(p);
  }
  return out;
}

export function loadProfiles({ reload = false } = {}) {
  if (cache && !reload) return cache;
  const byId = new Map();
  const errors = [];
  for (const dir of DIRS) {
    for (const file of walk(dir)) {
      try {
        const p = YAML.parse(fs.readFileSync(file, 'utf8'));
        if (!p?.id || !p?.kind) throw new Error('missing id or kind');
        p.match = (p.match || []).map(String);
        p._file = file;
        byId.set(p.id, p);
      } catch (err) {
        errors.push(`${path.relative(ROOT, file)}: ${err.message}`);
      }
    }
  }
  cache = { byId, errors };
  return cache;
}

export function listProfiles() {
  return [...loadProfiles().byId.values()];
}

export function getProfile(id) {
  return loadProfiles().byId.get(id) || null;
}

function globToRegex(glob) {
  const esc = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${esc}$`, 'i');
}

/**
 * The profile for a model. `ref` is the platform model id ("fal-ai/flux-2/pro",
 * "black-forest-labs/flux-1.1-pro", "gpt-image-2.6-flare"); `connector` adds the
 * "connector:model" form used by local tools ("comfyui:flux1-dev.safetensors").
 * The most specific (longest) matching pattern wins; unknown models get the
 * generic profile for their kind.
 */
export function profileFor(ref, { connector, kind } = {}) {
  const candidates = [ref, connector ? `${connector}:${ref}` : null].filter(Boolean);
  let best = null;
  let bestLen = -1;
  for (const p of listProfiles()) {
    if (kind && p.kind !== kind && !p.id.startsWith('generic')) continue;
    for (const pattern of p.match) {
      const re = globToRegex(pattern);
      if (candidates.some((c) => re.test(c)) && pattern.length > bestLen) {
        best = p;
        bestLen = pattern.length;
      }
    }
  }
  if (best) return best;
  const guessKind = kind || (/video|veo|kling|wan|ltx|hunyuan|sora|runway|gen-?4|luma|ray|hailuo|seedance|pika|i2v|t2v/i.test(ref) ? 'video' : 'image');
  return getProfile(`generic-${guessKind}`);
}

/** Model ids the profiles list for a platform (`catalog.<platform>`), for model menus. */
export function catalogIds(platform) {
  const ids = [];
  for (const p of listProfiles()) {
    for (const m of p.catalog?.[platform] || []) ids.push({ id: String(m), kind: p.kind, profile: p.id });
  }
  return ids;
}

/** Profile text for a model prompt: drop bookkeeping fields. */
export function profileForPrompt(p) {
  const { _file, sources, match, ...rest } = p;
  return YAML.stringify(rest, { lineWidth: 0 });
}
