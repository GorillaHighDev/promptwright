// Non-Anthropic translation models, called over their HTTP APIs: OpenAI,
// Google Gemini and a local Ollama. Each returns parsed JSON for a schema.
import { getKey, setting } from '../config.js';

export function parseJsonLoose(text) {
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(text.slice(start, end + 1));
    throw new Error('The model did not return JSON.');
  }
}

async function post(url, body, headers = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${new URL(url).host} returned ${res.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

export function createOpenAI({ model } = {}) {
  const name = model || 'gpt-6.1-terra';
  return {
    provider: 'openai',
    model: name,
    async json({ system, user, images = [], schema }) {
      const content = [
        ...images.map((img) => ({ type: 'image_url', image_url: { url: `data:${img.mime};base64,${img.data}` } })),
        { type: 'text', text: user },
      ];
      const data = await post(
        `${setting('openai_base_url', 'https://api.openai.com/v1')}/chat/completions`,
        {
          model: name,
          messages: [{ role: 'system', content: system }, { role: 'user', content }],
          response_format: { type: 'json_schema', json_schema: { name: 'result', strict: true, schema } },
        },
        { authorization: `Bearer ${getKey('openai')}` },
      );
      return parseJsonLoose(data.choices?.[0]?.message?.content || '');
    },
  };
}

export function createGemini({ model } = {}) {
  const name = model || 'gemini-4-hydrogen';
  return {
    provider: 'gemini',
    model: name,
    async json({ system, user, images = [], schema }) {
      const parts = [
        ...images.map((img) => ({ inline_data: { mime_type: img.mime, data: img.data } })),
        { text: `${user}\n\nReply with JSON only, matching this JSON schema:\n${JSON.stringify(schema)}` },
      ];
      const data = await post(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(name)}:generateContent`,
        {
          system_instruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts }],
          generationConfig: { responseMimeType: 'application/json' },
        },
        { 'x-goog-api-key': getKey('gemini') },
      );
      const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
      return parseJsonLoose(text);
    },
  };
}

export function ollamaUrl() {
  return setting('ollama_url', 'http://127.0.0.1:11434');
}

export async function ollamaModels() {
  try {
    const res = await fetch(`${ollamaUrl()}/api/tags`, { signal: AbortSignal.timeout(1500) });
    if (!res.ok) return null;
    return ((await res.json()).models || []).map((m) => m.name);
  } catch {
    return null;
  }
}

export function createOllama({ model } = {}) {
  return {
    provider: 'ollama',
    model,
    async json({ system, user, images = [], schema }) {
      const data = await post(`${ollamaUrl()}/api/chat`, {
        model,
        stream: false,
        format: schema,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user, images: images.map((i) => i.data) },
        ],
      });
      return parseJsonLoose(data.message?.content || '');
    },
  };
}
