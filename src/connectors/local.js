// Open-source generators running on the user's machine (or LAN):
// ComfyUI and Stable Diffusion WebUI (Forge / Automatic1111 / SD.Next API).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { HOME, setting } from '../config.js';
import { dimsFor } from '../params.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, ms = 1500) {
  const res = await fetch(url, { signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  return res.json();
}

async function postJson(url, body, signal) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  const text = await res.text();
  if (!res.ok) throw new Error(`${new URL(url).host} returned ${res.status}: ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : null;
}

const baseSize = (name) => (/(sd[-_]?1\.?5|v1-5|sd15)/i.test(name) ? 512 : 1024);

// ---------------------------------------------------------------- ComfyUI
const WORKFLOW_DIR = path.join(HOME, 'comfyui');

function workflows() {
  if (!fs.existsSync(WORKFLOW_DIR)) return [];
  return fs.readdirSync(WORKFLOW_DIR).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, ''));
}

/** Fills {{prompt}}, {{negative_prompt}}, {{seed}}, {{width}}, {{height}}, {{steps}}, {{cfg}} ... */
function fillWorkflow(name, values) {
  const text = fs.readFileSync(path.join(WORKFLOW_DIR, `${name}.json`), 'utf8');
  const filled = text.replace(/"\{\{(\w+)\}\}"|\{\{(\w+)\}\}/g, (m, quoted, bare) => {
    const key = quoted || bare;
    const v = values[key];
    if (quoted) return JSON.stringify(v ?? '');
    return v === undefined ? '' : String(v).replace(/["\\]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
  });
  return JSON.parse(filled);
}

function basicGraph({ ckpt, prompt, negative, width, height, seed, steps, cfg, sampler, scheduler }) {
  return {
    1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: ckpt } },
    2: { class_type: 'CLIPTextEncode', inputs: { text: prompt, clip: ['1', 1] } },
    3: { class_type: 'CLIPTextEncode', inputs: { text: negative || '', clip: ['1', 1] } },
    4: { class_type: 'EmptyLatentImage', inputs: { width, height, batch_size: 1 } },
    5: {
      class_type: 'KSampler',
      inputs: {
        model: ['1', 0], positive: ['2', 0], negative: ['3', 0], latent_image: ['4', 0],
        seed, steps, cfg, sampler_name: sampler, scheduler, denoise: 1,
      },
    },
    6: { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
    7: { class_type: 'SaveImage', inputs: { images: ['6', 0], filename_prefix: 'promptwright' } },
  };
}

export const comfyui = {
  id: 'comfyui',
  label: 'ComfyUI (local)',
  type: 'local',
  url: () => setting('comfyui_url', 'http://127.0.0.1:8188'),
  async detect() {
    try {
      await getJson(`${this.url()}/system_stats`);
      return { available: true, detail: this.url() };
    } catch {
      return { available: false, detail: `not running at ${this.url()}` };
    }
  },
  async models() {
    const list = [];
    try {
      const info = await getJson(`${this.url()}/object_info/CheckpointLoaderSimple`, 4000);
      const ckpts = info?.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0] || [];
      for (const c of ckpts) list.push({ id: c, kind: 'image' });
    } catch {
      /* no checkpoints */
    }
    // Saved API-format workflows (any model or video pipeline): ~/.promptwright/comfyui/<name>.json
    for (const w of workflows()) list.push({ id: `workflow:${w}`, kind: /video|wan|ltx|hunyuan|i2v|t2v/i.test(w) ? 'video' : 'image' });
    return list;
  },
  async schema() {
    return [
      { name: 'width', type: 'integer' }, { name: 'height', type: 'integer' },
      { name: 'seed', type: 'integer' }, { name: 'steps', type: 'integer' }, { name: 'cfg', type: 'number' },
      { name: 'sampler', type: 'string' }, { name: 'scheduler', type: 'string' },
      { name: 'negative_prompt', type: 'string' },
    ];
  },
  async generate({ model, input, signal, onStatus }) {
    const dims = input.width && input.height ? { width: input.width, height: input.height } : dimsFor(input.aspect_ratio || '1:1', baseSize(model));
    const values = {
      prompt: input.prompt,
      negative_prompt: input.negative_prompt || '',
      seed: input.seed ?? crypto.randomInt(0, 2 ** 31),
      steps: input.steps ?? 28,
      cfg: input.cfg ?? 6,
      sampler: input.sampler || 'euler',
      scheduler: input.scheduler || 'normal',
      ...dims,
    };
    const graph = model.startsWith('workflow:')
      ? fillWorkflow(model.slice('workflow:'.length), values)
      : basicGraph({ ckpt: model, negative: values.negative_prompt, ...values });
    const clientId = crypto.randomUUID();
    const { prompt_id: id } = await postJson(`${this.url()}/prompt`, { prompt: graph, client_id: clientId }, signal);
    const started = Date.now();
    let entry;
    for (;;) {
      if (signal?.aborted) throw new Error('Cancelled');
      const hist = await getJson(`${this.url()}/history/${id}`, 5000);
      entry = hist?.[id];
      if (entry?.status?.completed || entry?.status?.status_str === 'error') break;
      onStatus?.('running');
      if (Date.now() - started > 30 * 60_000) throw new Error('ComfyUI took longer than 30 minutes.');
      await sleep(1000);
    }
    if (entry.status?.status_str === 'error') throw new Error('ComfyUI reported an error running the workflow.');
    const outputs = [];
    for (const node of Object.values(entry.outputs || {})) {
      for (const f of [...(node.images || []), ...(node.gifs || []), ...(node.videos || [])]) {
        if (f.type === 'temp') continue;
        const q = new URLSearchParams({ filename: f.filename, subfolder: f.subfolder || '', type: f.type || 'output' });
        const res = await fetch(`${this.url()}/view?${q}`);
        if (res.ok) outputs.push({ data: Buffer.from(await res.arrayBuffer()), mime: res.headers.get('content-type') });
      }
    }
    return { outputs, raw: { prompt_id: id, seed: values.seed } };
  },
};

// ---------------------------------------------------------------- SD WebUI (Forge / A1111)
export const a1111 = {
  id: 'a1111',
  label: 'SD WebUI / Forge (local)',
  type: 'local',
  url: () => setting('a1111_url', 'http://127.0.0.1:7860'),
  async detect() {
    try {
      await getJson(`${this.url()}/sdapi/v1/sd-models`);
      return { available: true, detail: this.url() };
    } catch {
      return { available: false, detail: `not running at ${this.url()}` };
    }
  },
  async models() {
    try {
      const list = await getJson(`${this.url()}/sdapi/v1/sd-models`, 4000);
      return list.map((m) => ({ id: m.title || m.model_name, kind: 'image' }));
    } catch {
      return [];
    }
  },
  async schema() {
    return [
      { name: 'width', type: 'integer' }, { name: 'height', type: 'integer' },
      { name: 'seed', type: 'integer' }, { name: 'steps', type: 'integer' }, { name: 'cfg_scale', type: 'number' },
      { name: 'sampler_name', type: 'string' }, { name: 'negative_prompt', type: 'string' },
    ];
  },
  async generate({ model, input, signal }) {
    const dims = input.width && input.height ? {} : dimsFor(input.aspect_ratio || '1:1', baseSize(model));
    const { aspect_ratio, ...rest } = input;
    const body = { steps: 28, cfg_scale: 6, ...dims, ...rest, override_settings: { sd_model_checkpoint: model } };
    const data = await postJson(`${this.url()}/sdapi/v1/txt2img`, body, signal);
    return { outputs: (data.images || []).map((b64) => ({ data: b64 })), raw: { info: data.info } };
  },
};

// ---------------------------------------------------------------- Copy only
// For generators with no API (Midjourney, web-only tools): promptwright writes
// the prompt and settings for the user to paste.
export const copy = {
  id: 'copy',
  label: 'Copy prompt (no API)',
  type: 'manual',
  async detect() {
    return { available: true, detail: 'always available' };
  },
  async models() {
    return [];
  },
  async schema() {
    return null;
  },
  async generate() {
    return { outputs: [], copyOnly: true };
  },
};
