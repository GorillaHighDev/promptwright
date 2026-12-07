// Maps the translator's common settings (aspect_ratio, seed, steps, guidance,
// duration, negative_prompt ...) onto whatever a platform's live schema calls them.

// Common name -> names platforms use for it.
const ALIASES = {
  aspect_ratio: ['aspect_ratio', 'aspectRatio', 'image_size', 'size', 'ratio'],
  negative_prompt: ['negative_prompt', 'negativePrompt', 'negative'],
  seed: ['seed'],
  steps: ['num_inference_steps', 'steps', 'num_steps'],
  guidance: ['guidance_scale', 'cfg_scale', 'guidance', 'cfg'],
  duration: ['duration', 'seconds', 'duration_seconds', 'video_length'],
  resolution: ['resolution'],
  num_images: ['num_images', 'num_outputs', 'n', 'batch_size'],
  output_format: ['output_format', 'format'],
  generate_audio: ['generate_audio', 'audio', 'with_audio', 'enable_audio'],
};

/** [{name, value:"..."}] or {name: value} -> {name: typed value} */
export function normalizeParams(params) {
  const out = {};
  const entries = Array.isArray(params) ? params.map((p) => [p.name, p.value]) : Object.entries(params || {});
  for (const [k, raw] of entries) {
    if (!k || raw === undefined || raw === null || raw === '') continue;
    out[String(k).trim()] = coerce(raw);
  }
  return out;
}

function coerce(v) {
  if (typeof v !== 'string') return v;
  const s = v.trim();
  if (/^(true|false)$/i.test(s)) return s.toLowerCase() === 'true';
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  if (/^[[{]/.test(s)) {
    try {
      return JSON.parse(s);
    } catch {
      /* keep as text */
    }
  }
  return s;
}

export function parseRatio(v) {
  const m = String(v).match(/(\d+(?:\.\d+)?)\s*[:x/_]\s*(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) / Number(m[2]) : null;
}

/** Width and height for an aspect ratio, about `base`^2 pixels, multiples of 64. */
export function dimsFor(aspect, base = 1024) {
  const r = parseRatio(aspect) || 1;
  const area = base * base;
  const w = Math.sqrt(area * r);
  const h = w / r;
  const snap = (x) => Math.max(64, Math.round(x / 64) * 64);
  return { width: snap(w), height: snap(h) };
}

// fal-style named sizes.
const NAMED_SIZES = {
  square_hd: 1, square: 1, portrait_4_3: 3 / 4, portrait_16_9: 9 / 16,
  landscape_4_3: 4 / 3, landscape_16_9: 16 / 9,
};

function closestEnum(value, options) {
  if (!options?.length) return value;
  if (options.includes(value)) return value;
  const ratio = parseRatio(value);
  if (ratio) {
    let best = null;
    let bestDiff = Infinity;
    for (const o of options) {
      const r = NAMED_SIZES[o] ?? parseRatio(o);
      if (!r) continue;
      const d = Math.abs(Math.log(r / ratio));
      if (d < bestDiff) {
        best = o;
        bestDiff = d;
      }
    }
    if (best !== null) return best;
  }
  if (typeof value === 'number' || /^\d+(\.\d+)?/.test(String(value))) {
    const n = parseFloat(value);
    let best = null;
    let bestDiff = Infinity;
    for (const o of options) {
      const d = Math.abs(parseFloat(o) - n);
      if (!Number.isNaN(d) && d < bestDiff) {
        best = o;
        bestDiff = d;
      }
    }
    if (best !== null) return best;
  }
  const lower = String(value).toLowerCase();
  return options.find((o) => String(o).toLowerCase() === lower) ?? value;
}

/**
 * Builds the request input for a platform.
 * schema: [{name, type, enum, default}] from the platform, or null if unknown.
 * Returns { input, dropped: [names the platform does not take] }.
 */
export function mapToSchema({ prompt, negative_prompt, params = {}, schema, promptField = 'prompt' }) {
  const input = { [promptField]: prompt };
  const dropped = [];
  const all = { ...params };
  if (negative_prompt) all.negative_prompt = negative_prompt;

  if (!schema) {
    Object.assign(input, all);
    return { input, dropped };
  }
  const props = new Map(schema.map((p) => [p.name, p]));
  const has = (n) => props.has(n);

  for (const [name, value] of Object.entries(all)) {
    if (has(name)) {
      input[name] = fit(props.get(name), value);
      continue;
    }
    const common = Object.keys(ALIASES).find((k) => k === name || ALIASES[k].includes(name)) || name;
    const target = (ALIASES[common] || []).find(has);
    if (target) {
      input[target] = fit(props.get(target), value);
    } else if (common === 'aspect_ratio' && has('width') && has('height')) {
      Object.assign(input, dimsFor(value));
    } else {
      dropped.push(name);
    }
  }
  return { input, dropped };
}

function fit(prop, value) {
  if (prop?.enum?.length) return closestEnum(value, prop.enum);
  if (prop?.type === 'integer' && typeof value === 'number') return Math.round(value);
  if (prop?.type === 'number' && typeof value === 'string' && !Number.isNaN(Number(value))) return Number(value);
  if (prop?.type === 'string' && typeof value === 'number') return String(value);
  return value;
}

/** Flattens a JSON schema object (with $refs) into [{name, type, enum, default, description}]. */
export function flattenSchema(objSchema, defs = {}) {
  const resolve = (s) => {
    if (!s) return s;
    if (s.$ref) return resolve(defs[s.$ref.split('/').pop()]);
    if (s.allOf?.length === 1) return { ...s, ...resolve(s.allOf[0]) };
    if (s.anyOf) {
      const real = s.anyOf.map(resolve).find((x) => x && x.type !== 'null');
      return real ? { ...s, ...real } : s;
    }
    return s;
  };
  const root = resolve(objSchema) || {};
  return Object.entries(root.properties || {}).map(([name, raw]) => {
    const p = resolve(raw) || {};
    return {
      name,
      type: p.type,
      enum: p.enum,
      default: p.default ?? raw.default,
      description: (p.description || raw.description || '').slice(0, 200),
      required: (root.required || []).includes(name),
    };
  });
}
