import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapToSchema, normalizeParams, dimsFor, flattenSchema } from '../src/params.js';
import { listProfiles, loadProfiles, profileFor } from '../src/profiles.js';
import { collectMedia } from '../src/media.js';

test('params are typed', () => {
  assert.deepEqual(normalizeParams([{ name: 'seed', value: '42' }, { name: 'audio', value: 'true' }, { name: 'ar', value: '16:9' }]), { seed: 42, audio: true, ar: '16:9' });
});

test('aspect ratio maps to a named size enum', () => {
  const { input } = mapToSchema({ prompt: 'x', params: { aspect_ratio: '16:9' }, schema: [{ name: 'image_size', enum: ['square_hd', 'landscape_4_3', 'landscape_16_9', 'portrait_16_9'] }] });
  assert.equal(input.image_size, 'landscape_16_9');
});

test('aspect ratio picks the closest allowed ratio', () => {
  const { input } = mapToSchema({ prompt: 'x', params: { aspect_ratio: '2:1' }, schema: [{ name: 'aspect_ratio', enum: ['1:1', '16:9', '21:9'] }] });
  assert.equal(input.aspect_ratio, '16:9');
});

test('aliases and closest numeric enum', () => {
  const { input, dropped } = mapToSchema({ prompt: 'x', negative_prompt: 'blur', params: { steps: 30, duration: 7, foo: 1 }, schema: [{ name: 'num_inference_steps', type: 'integer' }, { name: 'duration', enum: ['5', '10'] }, { name: 'negative_prompt' }] });
  assert.equal(input.num_inference_steps, 30);
  assert.equal(input.duration, '5');
  assert.equal(input.negative_prompt, 'blur');
  assert.deepEqual(dropped, ['foo']);
});

test('dims are multiples of 64 near the area', () => {
  const d = dimsFor('16:9');
  assert.equal(d.width % 64, 0);
  assert.equal(d.height % 64, 0);
  assert.ok(d.width > d.height);
});

test('schemas with $ref and anyOf flatten', () => {
  const defs = { Size: { type: 'string', enum: ['a', 'b'] } };
  const out = flattenSchema({ properties: { size: { allOf: [{ $ref: '#/components/schemas/Size' }] }, seed: { anyOf: [{ type: 'integer' }, { type: 'null' }] } }, required: ['size'] }, defs);
  assert.deepEqual(out.find((p) => p.name === 'size').enum, ['a', 'b']);
  assert.equal(out.find((p) => p.name === 'seed').type, 'integer');
});

test('media urls are found anywhere in a response', () => {
  const found = collectMedia({ data: { video: { url: 'https://x/y.mp4' } }, images: [{ url: 'https://x/a.png', content_type: 'image/png' }] });
  assert.equal(found.length, 2);
});

test('every shipped profile parses and has the required fields', () => {
  const { errors } = loadProfiles({ reload: true });
  assert.deepEqual(errors, []);
  const ids = new Set();
  for (const p of listProfiles()) {
    assert.ok(!ids.has(p.id), `duplicate id ${p.id}`);
    ids.add(p.id);
    assert.ok(['image', 'video'].includes(p.kind), `${p.id} kind`);
    assert.ok(p.name && p.prompt?.style, `${p.id} needs name and prompt.style`);
    assert.ok(['natural', 'tags', 'structured'].includes(p.prompt.style), `${p.id} prompt.style`);
    if (!p.id.startsWith('generic')) assert.ok(p.sources?.length, `${p.id} needs sources`);
  }
});

test('every catalog id resolves to its own profile', () => {
  const wrong = [];
  for (const p of listProfiles()) {
    for (const [platform, ids] of Object.entries(p.catalog || {})) {
      for (const id of ids || []) {
        if (/[*?]/.test(id)) wrong.push(`${p.id}: wildcard in catalog ${id}`);
        const got = profileFor(String(id), { connector: platform });
        if (got?.id !== p.id) wrong.push(`${p.id}: ${platform} ${id} -> ${got?.id}`);
      }
    }
  }
  assert.deepEqual(wrong, []);
});

test('unknown models fall back to the generic profile of their kind', () => {
  assert.equal(profileFor('someone/brand-new-image-model').id, 'generic-image');
  assert.equal(profileFor('someone/new-video-model-t2v').id, 'generic-video');
});

test('every profile has a short menu name, and its hidden ids belong to it', () => {
  const wrong = [];
  for (const p of listProfiles()) {
    if (!p.short || p.short.length > 24) wrong.push(`${p.id}: short name "${p.short ?? ''}"`);
    for (const id of p.hide || []) {
      if (profileFor(String(id))?.id !== p.id) wrong.push(`${p.id}: hides ${id}, which resolves elsewhere`);
    }
  }
  assert.deepEqual(wrong, []);
});

test('a retry shows the writer the previous settings so it keeps them', async () => {
  const { translationUser } = await import('../src/prompts.js');
  const text = translationUser('a sign on a door', {
    target: { name: 'x' },
    previous: { prompt: 'old prompt', params: { aspect_ratio: '4:5' } },
    issues: ['sign is off-centre'],
  });
  assert.match(text, /Previous settings: \{"aspect_ratio":"4:5"\}/);
});

test('HTTP errors read as advice, not raw JSON', async () => {
  const { httpError } = await import('../src/http-error.js');
  const body = JSON.stringify({ error: { code: 402, message: 'Your prepayment credits are depleted.', status: 'RESOURCE_EXHAUSTED' } });
  const err = httpError('https://generativelanguage.googleapis.com/v1beta/interactions', 402, body);
  assert.equal(err.status, 402);
  assert.equal(err.message, 'Google Gemini (402): the account is out of credits or needs billing set up. Your prepayment credits are depleted.');
  assert.match(httpError('https://api.openai.com/v1/x', 401, '{"error":{"message":"bad key"}}').message, /^OpenAI \(401\): the key was refused/);
});
