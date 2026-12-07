// The pipeline: route -> translate -> generate -> check -> refine.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { RUNS_DIR, LESSONS_DIR, setting } from './config.js';
import { CONNECTORS, getConnector } from './connectors/index.js';
import { listProfiles, getProfile, profileFor, loadProfiles } from './profiles.js';
import { getLLM, detectLLMs } from './llm/index.js';
import { TRANSLATION_SCHEMA, CHECK_SCHEMA, ROUTE_SCHEMA } from './schemas.js';
import { translationSystem, translationUser, CHECK_SYSTEM, checkUser, routeSystem, hostGuide } from './prompts.js';
import { normalizeParams, mapToSchema } from './params.js';
import { saveOutputs, framesForCheck } from './media.js';

// ---------------------------------------------------------------- discovery

const schemaCache = new Map();

export async function status() {
  const connectors = await Promise.all(
    CONNECTORS.map(async (c) => {
      const d = await c.detect().catch((e) => ({ available: false, detail: e.message }));
      return { id: c.id, label: c.label, type: c.type, ...d };
    }),
  );
  const llms = await detectLLMs();
  const llm = await getLLM().catch(() => null);
  const { errors } = loadProfiles();
  return {
    connectors,
    llms,
    llm: llm ? { provider: llm.provider, model: llm.model } : null,
    profiles: listProfiles().length,
    profileErrors: errors,
  };
}

/** Every model you can send to right now, as "connector:model" targets. */
export async function listTargets({ kind, includeCopy = true } = {}) {
  const targets = [];
  for (const c of CONNECTORS) {
    if (c.id === 'copy') continue;
    const d = await c.detect().catch(() => ({ available: false }));
    if (!d.available) continue;
    const models = await c.models().catch(() => []);
    for (const m of models) {
      const profile = profileFor(m.id, { connector: c.id, kind: m.kind || undefined });
      if (profile?.hide?.includes(m.id)) continue; // superseded: still usable when named explicitly
      targets.push(describe(c, m.id, profile, m.kind, m.name));
    }
  }
  if (includeCopy) {
    for (const p of listProfiles()) {
      if (p.id.startsWith('generic')) continue;
      targets.push({ ...describe(copyConnector(), p.id, p, p.kind), copyOnly: true });
    }
  }
  return kind ? targets.filter((t) => t.kind === kind) : targets;
}

function copyConnector() {
  return getConnector('copy');
}

/** Shorter model id for menus: fal "fal-ai/flux-2/pro" -> "flux-2/pro", Replicate "owner/name" -> "name". */
function tidyModelId(connectorId, model) {
  if (connectorId === 'replicate') return model.split(':')[0].split('/').pop();
  return model.replace(/^fal-ai\//, '');
}

function describe(connector, model, profile, kind, modelName) {
  const known = profile && !profile.id.startsWith('generic');
  const short = profile?.short || profile?.name;
  let name;
  if (connector.id === 'copy') name = short;
  else if (modelName) name = modelName; // the platform's own display name, e.g. "Nano Banana 2 Lite"
  else name = known ? `${short} · ${tidyModelId(connector.id, model)}` : model;
  return {
    id: `${connector.id}:${model}`,
    connector: connector.id,
    connectorLabel: connector.label,
    model,
    kind: kind || profile?.kind || 'image',
    name,
    family: known ? short : null,
    profileName: profile?.name,
    profile: profile?.id,
    verified: Boolean(profile?.verified),
    strengths: profile?.strengths || [],
    weaknesses: profile?.weaknesses || [],
  };
}

/** "fal:fal-ai/flux-2/pro" -> connector, model, profile. Bare model ids are matched to a connector. */
export async function resolveTarget(ref) {
  if (!ref) throw new Error('No target given.');
  const i = ref.indexOf(':');
  let connector = i > 0 ? getConnector(ref.slice(0, i)) : null;
  let model = connector ? ref.slice(i + 1) : ref;
  if (!connector) {
    const all = await listTargets({ includeCopy: false });
    const hit = all.find((t) => t.model === ref);
    if (!hit) throw new Error(`Unknown target "${ref}". Use connector:model, for example fal:fal-ai/flux/dev.`);
    connector = getConnector(hit.connector);
    model = hit.model;
  }
  const profile = connector.id === 'copy' ? getProfile(model) || profileFor(model) : profileFor(model, { connector: connector.id });
  if (!profile) throw new Error(`No profile for "${model}".`);
  return { id: `${connector.id}:${model}`, connector, model, profile, kind: profile.kind };
}

async function platformSchema(target) {
  if (schemaCache.has(target.id)) return schemaCache.get(target.id);
  const s = await target.connector.schema?.(target.model).catch(() => null);
  schemaCache.set(target.id, s || null);
  return s || null;
}

// ---------------------------------------------------------------- lessons

function lessonsFile(profileId) {
  return path.join(LESSONS_DIR, `${profileId}.md`);
}

export function lessonsFor(profileId, max = 12) {
  try {
    return fs.readFileSync(lessonsFile(profileId), 'utf8').split('\n').filter((l) => l.startsWith('- ')).slice(-max).map((l) => l.slice(2));
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------- steps

export async function route(request, { kind, llm } = {}) {
  let targets = (await listTargets({ includeCopy: false })).filter((t) => !kind || t.kind === kind);
  if (!targets.length) {
    // Nothing connected: choose among copy-only targets, so the user still gets a prompt to paste.
    targets = (await listTargets()).filter((t) => t.copyOnly && (!kind || t.kind === kind));
    if (!llm) throw new Error('No generator is connected. Add an API key (fal, Replicate, OpenAI, Gemini) or start ComfyUI / Forge, or pick a copy-only target.');
  }
  const preferred = setting(`default_${kind || 'image'}_target`, '');
  if (targets.length === 1) return { target: targets[0].id, reason: 'only connected generator' };
  if (!llm) {
    const t = targets.find((x) => x.id === preferred) || targets[0];
    return { target: t.id, reason: 'default (no model available to choose)' };
  }
  const out = await llm.json({ system: routeSystem(targets), user: `Request: ${request}\nReturn the JSON object.`, schema: ROUTE_SCHEMA, effort: 'low' });
  const hit = targets.find((t) => t.id === out.target) || targets.find((t) => t.id === preferred) || targets[0];
  return { target: hit.id, reason: out.reason };
}

export async function translate(request, { target: ref, previous, issues, fix, llm } = {}) {
  const target = await resolveTarget(ref);
  const schemaParams = await platformSchema(target);
  const lessons = lessonsFor(target.profile.id);
  llm ??= await getLLM();
  if (!llm) {
    return { needsHost: true, target: target.id, profile: target.profile.id, guide: hostGuide(target.profile, request, { target: target.id, schemaParams, lessons }) };
  }
  const out = await llm.json({
    system: translationSystem(target.profile, { schemaParams, lessons }),
    user: translationUser(request, { target: target.id, previous, issues, fix, kind: target.kind }),
    schema: TRANSLATION_SCHEMA,
  });
  return {
    target: target.id,
    profile: target.profile.id,
    verified: Boolean(target.profile.verified),
    brief: out.brief,
    prompt: out.prompt,
    negative_prompt: out.negative_prompt || '',
    params: normalizeParams(out.params),
    assumptions: out.assumptions || [],
    notes: out.notes || '',
    llm: `${llm.provider}:${llm.model}`,
  };
}

export async function generate({ target: ref, prompt, negative_prompt, params, runDir, signal, onStatus }) {
  const target = await resolveTarget(ref);
  const schema = await platformSchema(target);
  const { input, dropped } = mapToSchema({ prompt, negative_prompt, params: normalizeParams(params), schema });
  if (target.connector.id === 'copy') {
    return { copyOnly: true, target: target.id, input, dropped, files: [] };
  }
  const res = await target.connector.generate({ model: target.model, input, signal, onStatus });
  const dir = runDir || newRunDir();
  const files = await saveOutputs(res.outputs || [], dir, `attempt-${Date.now().toString(36)}`);
  if (!files.length) throw new Error('The generator returned no image or video.');
  return { target: target.id, input, dropped, files };
}

export async function check({ request, brief, prompt, files, workDir, llm }) {
  llm ??= await getLLM();
  if (!llm) return { skipped: 'no model available to check results' };
  const { images, skipped } = framesForCheck(files, workDir);
  if (!images.length) return { skipped: skipped.join('; ') || 'nothing to check' };
  const isVideo = files.some((f) => f.mime.startsWith('video/'));
  const v = await llm.json({ system: CHECK_SYSTEM, user: checkUser(request, brief, prompt, { isVideo }), images, schema: CHECK_SCHEMA, effort: 'low' });
  const pass = v.score >= Number(setting('pass_score', 8));
  return { ...v, pass };
}

// ---------------------------------------------------------------- full run

function newRunId() {
  const d = new Date();
  const stamp = d.toISOString().replace(/[-:T]/g, '').slice(0, 14);
  return `${stamp}-${crypto.randomBytes(3).toString('hex')}`;
}

function newRunDir(id = newRunId()) {
  const dir = path.join(RUNS_DIR, id);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function writeRun(dir, run) {
  fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify(run, null, 2));
}

/**
 * The whole loop. Options: target (else routed), kind, retries (default 2),
 * check (default true), translation (skip translating: use this prompt as is),
 * onEvent(event) for progress, signal to cancel.
 */
export async function run(request, opts = {}) {
  const { onEvent = () => {}, signal } = opts;
  const retries = Math.max(0, Math.min(5, Number(opts.retries ?? setting('retries', 2))));
  const llm = await getLLM();
  const id = newRunId();
  const dir = newRunDir(id);
  const record = { id, request, created: new Date().toISOString(), attempts: [], status: 'running' };
  const emit = (type, data = {}) => onEvent({ type, runId: id, ...data });

  try {
    let targetId = opts.target;
    if (!targetId || targetId === 'auto') {
      emit('status', { message: 'Choosing a generator' });
      const r = await route(request, { kind: opts.kind, llm });
      targetId = r.target;
      emit('routed', { target: targetId, reason: r.reason });
    }
    record.target = targetId;

    let tr = opts.translation;
    if (!tr) {
      emit('status', { message: 'Translating your request' });
      tr = await translate(request, { target: targetId, llm });
      if (tr.needsHost) throw new Error('No language model is configured to translate. Add an Anthropic, OpenAI or Gemini key, or run Ollama.');
    }
    tr.target ??= targetId;
    emit('translated', { translation: tr });

    for (let attempt = 0; attempt <= retries; attempt++) {
      emit('status', { message: attempt ? `Retrying (attempt ${attempt + 1})` : 'Generating', attempt });
      const gen = await generate({
        target: targetId, prompt: tr.prompt, negative_prompt: tr.negative_prompt, params: tr.params,
        runDir: dir, signal, onStatus: (s) => emit('progress', { message: s, attempt }),
      });
      const entry = { attempt: attempt + 1, prompt: tr.prompt, negative_prompt: tr.negative_prompt, params: tr.params, input: gen.input, dropped: gen.dropped, files: gen.files.map((f) => ({ ...f, file: path.relative(RUNS_DIR, f.file) })) };
      record.attempts.push(entry);
      if (gen.copyOnly) {
        record.status = 'copy';
        emit('copy', { input: gen.input });
        break;
      }
      emit('generated', { attempt: attempt + 1, files: entry.files });

      if (opts.check === false) {
        record.status = 'done';
        break;
      }
      emit('status', { message: 'Checking the result', attempt });
      const verdict = await check({ request, brief: tr.brief || {}, prompt: tr.prompt, files: gen.files, workDir: dir, llm }).catch((e) => ({ skipped: e.message }));
      entry.verdict = verdict;
      emit('checked', { attempt: attempt + 1, verdict });
      writeRun(dir, record);
      if (verdict.skipped || verdict.pass || attempt === retries) {
        record.status = verdict.pass ? 'passed' : verdict.skipped ? 'done' : 'best-effort';
        break;
      }
      emit('status', { message: 'Fixing the prompt', attempt });
      const next = await translate(request, { target: targetId, llm, previous: tr, issues: verdict.issues, fix: verdict.fix });
      tr = { ...next, brief: tr.brief || next.brief };
      emit('translated', { translation: tr, attempt: attempt + 2 });
    }
  } catch (err) {
    record.status = 'error';
    record.error = err.message;
    emit('error', { message: err.message });
  } finally {
    writeRun(dir, record);
  }
  emit('done', { run: record });
  return record;
}

export function getRun(id) {
  if (!/^[\w-]+$/.test(id)) throw new Error('Bad run id.');
  return JSON.parse(fs.readFileSync(path.join(RUNS_DIR, id, 'run.json'), 'utf8'));
}

export function listRuns(limit = 30) {
  if (!fs.existsSync(RUNS_DIR)) return [];
  return fs.readdirSync(RUNS_DIR).sort().reverse().slice(0, limit).map((id) => {
    try {
      return getRun(id);
    } catch {
      return null;
    }
  }).filter(Boolean);
}

/**
 * Your rating teaches promptwright. A note on a rating becomes a lesson for that
 * model's profile, and is given to the translator on every later request.
 */
export async function feedback(runId, { rating, note, attempt } = {}) {
  const runRec = getRun(runId);
  const list = runRec.feedback || [];
  const last = list.at(-1);
  // A rating followed by its note is one piece of feedback, not two.
  if (last && !last.note && last.attempt === attempt && last.rating === rating) list.pop();
  runRec.feedback = [...list, { rating, note, attempt, at: new Date().toISOString() }];
  writeRun(path.join(RUNS_DIR, runId), runRec);
  const target = runRec.target ? await resolveTarget(runRec.target).catch(() => null) : null;
  if (target && note) {
    fs.mkdirSync(LESSONS_DIR, { recursive: true });
    const file = lessonsFile(target.profile.id);
    if (!fs.existsSync(file)) fs.writeFileSync(file, `# Lessons for ${target.profile.name}\n\nWritten from your ratings; edit freely.\n\n`);
    const tag = rating === 'up' ? 'Works' : rating === 'down' ? 'Avoid' : 'Note';
    fs.appendFileSync(file, `- ${tag}: ${note.replace(/\s+/g, ' ').trim()}\n`);
  }
  return { ok: true };
}
