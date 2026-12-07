import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gemini } from '../src/connectors/api.js';
import { mapToSchema } from '../src/params.js';

// Replaces fetch for one test; records requests and answers from `reply(url, body)`.
function mockFetch(reply) {
  const calls = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url: String(url), method: init.method || 'GET', headers: init.headers, body });
    const out = reply(String(url), body);
    const status = out?.__status || 200;
    return new Response(JSON.stringify(out), { status });
  };
  return { calls, restore: () => (globalThis.fetch = real) };
}

test('gemini image: settings go into response_format and the image comes back', async () => {
  process.env.GEMINI_API_KEY ||= 'test-key';
  const schema = await gemini.schema('gemini-nano-banana-2.1');
  const { input, dropped } = mapToSchema({
    prompt: 'A red fox in snow',
    negative_prompt: 'blurry',
    params: { aspect_ratio: '16:9', resolution: '2k' },
    schema,
  });
  assert.deepEqual(dropped, ['negative_prompt']);
  const m = mockFetch(() => ({
    id: 'v1_x',
    status: 'completed',
    steps: [{ type: 'model_output', content: [{ type: 'image', mime_type: 'image/png', data: 'iVBORw0KGgo=' }] }],
  }));
  try {
    const res = await gemini.generate({ model: 'gemini-nano-banana-2.1', input });
    assert.equal(m.calls[0].url, 'https://generativelanguage.googleapis.com/v1beta/interactions');
    assert.deepEqual(m.calls[0].body, {
      model: 'gemini-nano-banana-2.1',
      input: 'A red fox in snow',
      response_format: { type: 'image', aspect_ratio: '16:9', image_size: '2K' },
    });
    assert.deepEqual(res.outputs, [{ data: 'iVBORw0KGgo=', mime: 'image/png' }]);
  } finally {
    m.restore();
  }
});

test('gemini video: duration becomes "Ns" and a pending interaction is polled', async () => {
  process.env.GEMINI_API_KEY ||= 'test-key';
  let polls = 0;
  const m = mockFetch((url) => {
    if (url.endsWith('/interactions')) return { id: 'v1_y', status: 'in_progress' };
    polls += 1;
    return { id: 'v1_y', status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'video', mime_type: 'video/mp4', data: 'AAAA' }] }] };
  });
  try {
    const res = await gemini.generate({ model: 'gemini-omni-1.2-flash', input: { prompt: 'waves', duration: 20, aspect_ratio: '9:16' } });
    assert.deepEqual(m.calls[0].body.response_format, { type: 'video', aspect_ratio: '9:16', duration: '15s' });
    assert.equal(polls, 1);
    assert.equal(res.outputs[0].mime, 'video/mp4');
  } finally {
    m.restore();
  }
});

test('gemini: a text-only answer is reported as an error', async () => {
  process.env.GEMINI_API_KEY ||= 'test-key';
  const m = mockFetch(() => ({ id: 'v1_z', status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: 'I cannot draw that.' }] }] }));
  try {
    await assert.rejects(gemini.generate({ model: 'gemini-3-pro-image', input: { prompt: 'x' } }), /text only: I cannot draw that/);
  } finally {
    m.restore();
  }
});

test("gemini image: a refused size is retried once at the default size", async () => {
  process.env.GEMINI_API_KEY ||= "test-key";
  const m = mockFetch((url, body) =>
    body?.response_format?.image_size
      ? { __status: 404, error: { message: "Requested entity was not found." } }
      : { id: "v1_w", status: "completed", steps: [{ type: "model_output", content: [{ type: "image", mime_type: "image/jpeg", data: "/9j/" }] }] },
  );
  const notes = [];
  try {
    const res = await gemini.generate({ model: "gemini-3-pro-image", input: { prompt: "x", resolution: "4K" }, onStatus: (s) => notes.push(s) });
    assert.equal(m.calls.length, 2);
    assert.equal(m.calls[1].body.response_format.image_size, undefined);
    assert.equal(res.outputs[0].mime, "image/jpeg");
    assert.ok(notes.some((n) => /4K was refused/.test(n)));
  } finally {
    m.restore();
  }
});

test("gemini: Lite only offers 1K, 2.5 Flash Image has no size setting", async () => {
  const lite = await gemini.schema("gemini-3.1-flash-lite-image");
  assert.deepEqual(lite.find((p) => p.name === "resolution").enum, ["1K"]);
  const old = await gemini.schema("gemini-2.5-flash-image");
  assert.equal(old.find((p) => p.name === "resolution"), undefined);
});
