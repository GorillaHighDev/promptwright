// Hosted generators reached over their APIs: fal, Replicate, OpenAI images, Google Gemini.
import { getKey, setting } from '../config.js';
import { catalogIds } from '../profiles.js';
import { collectMedia } from '../media.js';
import { flattenSchema } from '../params.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function http(url, { method = 'GET', headers = {}, body, signal } = {}) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'content-type': 'application/json', ...headers } : headers,
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const detail = json?.detail ? JSON.stringify(json.detail) : json?.error?.message || json?.error || text;
    const err = new Error(`${new URL(url).host} returned ${res.status}: ${String(detail).slice(0, 400)}`);
    err.status = res.status;
    throw err;
  }
  return json;
}

function extraModels(connector) {
  const list = setting(`${connector}_models`, '');
  return (Array.isArray(list) ? list : String(list).split(','))
    .map((s) => s.trim())
    .filter(Boolean);
}

// ---------------------------------------------------------------- fal.ai
export const fal = {
  id: 'fal',
  label: 'fal.ai',
  type: 'api',
  keyName: 'fal',
  async detect() {
    return getKey('fal') ? { available: true, detail: 'API key found' } : { available: false, detail: 'set FAL_KEY' };
  },
  async models() {
    const ids = catalogIds('fal');
    for (const id of extraModels('fal')) ids.push({ id, kind: null });
    return dedupe(ids);
  },
  async schema(model) {
    const url = `https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=${encodeURIComponent(model)}`;
    const doc = await http(url);
    const defs = doc?.components?.schemas || {};
    const post = Object.values(doc?.paths || {}).map((p) => p.post).find(Boolean);
    const ref = post?.requestBody?.content?.['application/json']?.schema;
    return ref ? flattenSchema(ref, defs) : null;
  },
  async generate({ model, input, signal, onStatus }) {
    const headers = { authorization: `Key ${getKey('fal')}` };
    const sub = await http(`https://queue.fal.run/${model}`, { method: 'POST', headers, body: input, signal });
    const statusUrl = sub.status_url || `https://queue.fal.run/${model}/requests/${sub.request_id}/status`;
    const responseUrl = sub.response_url || `https://queue.fal.run/${model}/requests/${sub.request_id}`;
    const started = Date.now();
    for (;;) {
      if (signal?.aborted) throw new Error('Cancelled');
      const st = await http(statusUrl, { headers, signal });
      onStatus?.(st.status === 'IN_QUEUE' ? `queued (position ${st.queue_position ?? '?'})` : st.status?.toLowerCase());
      if (st.status === 'COMPLETED') break;
      if (Date.now() - started > 20 * 60_000) throw new Error('fal took longer than 20 minutes.');
      await sleep(Date.now() - started < 20_000 ? 1000 : 3000);
    }
    const result = await http(responseUrl, { headers, signal });
    return { outputs: collectMedia(result), raw: result };
  },
};

// ---------------------------------------------------------------- Replicate
const REP = 'https://api.replicate.com/v1';
export const replicate = {
  id: 'replicate',
  label: 'Replicate',
  type: 'api',
  keyName: 'replicate',
  async detect() {
    return getKey('replicate')
      ? { available: true, detail: 'API token found' }
      : { available: false, detail: 'set REPLICATE_API_TOKEN' };
  },
  async models() {
    const ids = catalogIds('replicate');
    for (const id of extraModels('replicate')) ids.push({ id, kind: null });
    return dedupe(ids);
  },
  async schema(model) {
    const [name] = model.split(':');
    const info = await http(`${REP}/models/${name}`, { headers: auth() });
    const s = info?.latest_version?.openapi_schema?.components?.schemas;
    return s?.Input ? flattenSchema(s.Input, s) : null;
  },
  async generate({ model, input, signal, onStatus }) {
    const headers = { ...auth(), prefer: 'wait=30' };
    const [name, version] = model.split(':');
    let pred;
    if (version) {
      pred = await http(`${REP}/predictions`, { method: 'POST', headers, body: { version, input }, signal });
    } else {
      try {
        pred = await http(`${REP}/models/${name}/predictions`, { method: 'POST', headers, body: { input }, signal });
      } catch (err) {
        if (err.status !== 404) throw err;
        const info = await http(`${REP}/models/${name}`, { headers: auth() });
        pred = await http(`${REP}/predictions`, { method: 'POST', headers, body: { version: info.latest_version.id, input }, signal });
      }
    }
    const started = Date.now();
    while (!['succeeded', 'failed', 'canceled'].includes(pred.status)) {
      if (signal?.aborted) throw new Error('Cancelled');
      onStatus?.(pred.status);
      if (Date.now() - started > 20 * 60_000) throw new Error('Replicate took longer than 20 minutes.');
      await sleep(2000);
      pred = await http(pred.urls.get, { headers: auth(), signal });
    }
    if (pred.status !== 'succeeded') throw new Error(`Replicate ${pred.status}: ${pred.error || 'no detail'}`);
    const out = Array.isArray(pred.output) ? pred.output : [pred.output];
    const outputs = out.filter((u) => typeof u === 'string' && /^https?:/.test(u)).map((url) => ({ url }));
    return { outputs: outputs.length ? outputs : collectMedia(pred.output), raw: pred };
  },
};

function auth() {
  return { authorization: `Bearer ${getKey('replicate')}` };
}

// ---------------------------------------------------------------- OpenAI images
export const openai = {
  id: 'openai',
  label: 'OpenAI',
  type: 'api',
  keyName: 'openai',
  async detect() {
    return getKey('openai') ? { available: true, detail: 'API key found' } : { available: false, detail: 'set OPENAI_API_KEY' };
  },
  async models() {
    const ids = catalogIds('openai');
    if (!ids.length) ids.push({ id: 'gpt-image-2.6-flare', kind: 'image' });
    for (const id of extraModels('openai')) ids.push({ id, kind: 'image' });
    return dedupe(ids);
  },
  async schema() {
    return [
      { name: 'size', type: 'string', enum: ['1024x1024', '1536x1024', '1024x1536', 'auto'] },
      { name: 'quality', type: 'string', enum: ['low', 'medium', 'high', 'auto'] },
      { name: 'background', type: 'string', enum: ['transparent', 'opaque', 'auto'] },
      { name: 'n', type: 'integer' },
    ];
  },
  async generate({ model, input, signal }) {
    const body = { model, n: 1, ...input };
    const data = await http(`${setting('openai_base_url', 'https://api.openai.com/v1')}/images/generations`, {
      method: 'POST',
      headers: { authorization: `Bearer ${getKey('openai')}` },
      body,
      signal,
    });
    const outputs = (data.data || []).map((d) => (d.b64_json ? { data: d.b64_json, mime: 'image/png' } : { url: d.url }));
    return { outputs, raw: { created: data.created, usage: data.usage } };
  },
};

// ---------------------------------------------------------------- Google Gemini API
// Nano Banana image models and Gemini Omni video, through the Interactions API.
// The model list is read live from the key's own /models listing.
const GEM = 'https://generativelanguage.googleapis.com/v1beta';
const GEM_IMAGE = /image|nano-banana/i;
const GEM_VIDEO = /omni/i;
let gemModels = null;

export const gemini = {
  id: 'gemini',
  label: 'Google Gemini',
  type: 'api',
  keyName: 'gemini',
  async detect() {
    return getKey('gemini')
      ? { available: true, detail: 'API key found' }
      : { available: false, detail: 'set GEMINI_API_KEY' };
  },
  async models() {
    if (!gemModels || Date.now() - gemModels.at > 10 * 60_000) {
      try {
        const data = await http(`${GEM}/models?pageSize=1000`, { headers: gemAuth() });
        const list = (data.models || [])
          .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
          .map((m) => ({ id: m.name.replace(/^models\//, ''), name: m.displayName }))
          .map((m) => ({ ...m, kind: GEM_VIDEO.test(m.id) ? 'video' : GEM_IMAGE.test(m.id) ? 'image' : null }))
          .filter((m) => m.kind);
        if (list.length) gemModels = { at: Date.now(), list };
      } catch {
        /* offline or key refused: fall back to the catalog below */
      }
    }
    const ids = gemModels ? [...gemModels.list] : catalogIds('gemini');
    for (const id of extraModels('gemini')) ids.push({ id, kind: GEM_VIDEO.test(id) ? 'video' : 'image' });
    return dedupe(ids);
  },
  async schema(model) {
    if (GEM_VIDEO.test(model)) {
      return [
        { name: 'aspect_ratio', type: 'string', enum: ['16:9', '9:16'] },
        { name: 'resolution', type: 'string', enum: ['360p', '720p', '1080p', '4k'] },
        { name: 'duration', type: 'integer', description: 'seconds, 3-15' },
      ];
    }
    const ratios = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];
    if (/3\.1-flash-image|nano-banana-2\.1/.test(model)) ratios.push('1:4', '4:1', '1:8', '8:1');
    const schema = [{ name: 'aspect_ratio', type: 'string', enum: ratios }];
    // Output sizes: Gemini 3 image models take 1K/2K/4K; 2 Lite answers "not found" to 2K,
    // so it gets 1K only; 2.5 Flash Image has no size setting.
    if (/lite/.test(model)) schema.push({ name: 'resolution', type: 'string', enum: ['1K'], description: 'output size' });
    else if (!/2\.5-flash-image/.test(model)) schema.push({ name: 'resolution', type: 'string', enum: ['1K', '2K', '4K'], description: 'output size' });
    return schema;
  },
  async generate({ model, input, signal, onStatus }) {
    const video = GEM_VIDEO.test(model);
    const format = { type: video ? 'video' : 'image' };
    if (input.aspect_ratio) format.aspect_ratio = input.aspect_ratio;
    if (video) {
      if (input.resolution) format.resolution = input.resolution;
      if (input.duration) format.duration = `${Math.max(3, Math.min(15, Math.round(input.duration)))}s`;
    } else if (input.resolution) {
      format.image_size = String(input.resolution).toUpperCase();
    }
    onStatus?.(video ? 'generating video (this can take a minute or two)' : 'generating');
    const headers = { ...gemAuth(), 'api-revision': '2026-05-20' };
    const send = () => http(`${GEM}/interactions`, { method: 'POST', headers, body: { model, input: input.prompt, response_format: format }, signal });
    let it;
    try {
      it = await send();
    } catch (err) {
      // A size or resolution the model doesn't offer comes back as 400 or even 404.
      // Retry once at the model's default before giving up.
      const extra = video ? 'resolution' : 'image_size';
      if (![400, 404].includes(err.status) || !format[extra]) throw err;
      onStatus?.(`${format[extra]} was refused; retrying at the default size`);
      delete format[extra];
      it = await send();
    }
    const started = Date.now();
    while (it?.id && it.status && !['completed', 'failed', 'cancelled', 'canceled'].includes(it.status)) {
      if (signal?.aborted) throw new Error('Cancelled');
      if (Date.now() - started > 20 * 60_000) throw new Error('Gemini took longer than 20 minutes.');
      onStatus?.(it.status.replace(/_/g, ' '));
      await sleep(3000);
      it = await http(`${GEM}/interactions/${encodeURIComponent(it.id)}`, { headers, signal });
    }
    if (it?.status && it.status !== 'completed') {
      throw new Error(`Gemini ${it.status}: ${it.error?.message || 'no detail'}`);
    }
    const outputs = [];
    const texts = [];
    for (const step of it?.steps || []) {
      if (step.type !== 'model_output') continue;
      for (const c of step.content || []) {
        if ((c.type === 'image' || c.type === 'video') && c.data) outputs.push({ data: c.data, mime: c.mime_type });
        else if ((c.type === 'image' || c.type === 'video') && c.uri) outputs.push({ url: c.uri });
        else if (c.type === 'text' && c.text) texts.push(c.text);
      }
    }
    if (!outputs.length && texts.length) throw new Error(`Gemini answered with text only: ${texts.join(' ').slice(0, 300)}`);
    return { outputs, raw: { id: it?.id, status: it?.status, model: it?.model, text: texts.join('\n') || undefined } };
  },
};

function gemAuth() {
  return { 'x-goog-api-key': getKey('gemini') };
}

function dedupe(list) {
  const seen = new Set();
  return list.filter((m) => (seen.has(m.id) ? false : seen.add(m.id)));
}
