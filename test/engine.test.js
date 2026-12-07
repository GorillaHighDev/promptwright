import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startMocks } from './mock.js';

// Isolated home and mocks; real keys in the environment are hidden.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-test-'));
for (const k of ['FAL_KEY', 'FAL_API_KEY', 'REPLICATE_API_TOKEN', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY']) delete process.env[k];
process.env.PROMPTWRIGHT_HOME = home;
process.env.PROMPTWRIGHT_LLM = 'ollama';
process.env.PROMPTWRIGHT_COMFYUI_URL = 'http://127.0.0.1:9';

let mocks;
let engine;
let server;

before(async () => {
  mocks = await startMocks();
  process.env.PROMPTWRIGHT_OLLAMA_URL = mocks.url;
  process.env.PROMPTWRIGHT_A1111_URL = mocks.url;
  engine = await import('../src/engine.js');
});

after(() => {
  mocks.close();
  server?.close();
  fs.rmSync(home, { recursive: true, force: true });
});

test('status finds the local generator and the language model', async () => {
  const s = await engine.status();
  assert.equal(s.connectors.find((c) => c.id === 'a1111').available, true);
  assert.equal(s.connectors.find((c) => c.id === 'fal').available, false);
  assert.deepEqual(s.llm, { provider: 'ollama', model: 'mock-model' });
  const targets = await engine.listTargets({ includeCopy: false });
  assert.deepEqual(targets.map((t) => t.id), ['a1111:sdxl_base.safetensors']);
});

test('full run: generates, fails the check, fixes the prompt, passes', async () => {
  const events = [];
  const r = await engine.run('a red fox in snow at dawn', { onEvent: (e) => events.push(e.type) });
  assert.equal(r.status, 'passed', r.error);
  assert.equal(r.attempts.length, 2);
  assert.match(r.attempts[1].prompt, /deep fresh snow/);
  assert.equal(r.attempts[0].verdict.pass, false);
  assert.equal(r.attempts[1].verdict.pass, true);
  for (const a of r.attempts) for (const f of a.files) assert.ok(fs.existsSync(path.join(home, 'runs', f.file)));
  // aspect_ratio became width/height for SD WebUI; steps mapped through
  const sent = mocks.log.txt2img[0];
  assert.equal(sent.width / sent.height > 1.6, true);
  assert.equal(sent.steps, 20);
  assert.equal(sent.negative_prompt, 'blurry, extra legs');
  assert.ok(events.includes('routed') && events.includes('checked') && events.at(-1) === 'done');
});

test('feedback becomes a lesson used in the next translation', async () => {
  const [last] = engine.listRuns(1);
  await engine.feedback(last.id, { rating: 'down', note: 'Foxes came out too orange; ask for a deep red coat.' });
  await engine.translate('a red fox', { target: 'a1111:sdxl_base.safetensors' });
  const system = mocks.log.chats.at(-1).messages[0].content;
  assert.match(system, /Avoid: Foxes came out too orange/);
});

test('copy targets return the prompt to paste and call no generator', async () => {
  const before = mocks.log.txt2img.length;
  const r = await engine.run('a red fox', { target: 'copy:flux-2' });
  assert.equal(r.status, 'copy', r.error);
  assert.equal(mocks.log.txt2img.length, before);
  assert.ok(r.attempts[0].input.prompt);
});

test('without a language model, translate returns a guide for the host agent', async () => {
  process.env.PROMPTWRIGHT_LLM = 'none';
  try {
    const t = await engine.translate('a red fox', { target: 'copy:flux-2' });
    assert.equal(t.needsHost, true);
    assert.match(t.guide, /promptwright_generate/);
  } finally {
    process.env.PROMPTWRIGHT_LLM = 'ollama';
  }
});

test('web server refuses other hosts and header-less writes', async () => {
  const { startServer } = await import('../src/server.js');
  const s = await startServer({ port: 0 });
  server = s.server;
  const ok = await fetch(`${s.url}/api/status`);
  assert.equal(ok.status, 200);
  const noHeader = await fetch(`${s.url}/api/config`, { method: 'POST', body: '{}' });
  assert.equal(noHeader.status, 403);
  const port = s.server.address().port;
  const res = await new Promise((resolve) => {
    import('node:http').then(({ default: http }) => {
      http.get({ host: '127.0.0.1', port, path: '/api/status', headers: { host: 'evil.example' } }, resolve);
    });
  });
  assert.equal(res.statusCode, 403);
  const escape = await fetch(`${s.url}/files/..%2F..%2Fconfig.json`);
  assert.equal(escape.status, 404);
});
