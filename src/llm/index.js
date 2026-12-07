// Picks the language model that does translation and checking outside an agent.
// Inside an agent (MCP), the agent's own model can do this instead.
import { getKey, keySource, setting } from '../config.js';
import { createAnthropic } from './anthropic.js';
import { createOpenAI, createGemini, createOllama, ollamaModels } from './others.js';

export const LLM_PROVIDERS = ['anthropic', 'openai', 'gemini', 'ollama'];

/** Which providers look usable right now. */
export async function detectLLMs() {
  const local = await ollamaModels();
  return {
    anthropic: { available: Boolean(getKey('anthropic')) || setting('llm') === 'anthropic', source: keySource('anthropic') },
    openai: { available: Boolean(getKey('openai')), source: keySource('openai') },
    gemini: { available: Boolean(getKey('gemini')), source: keySource('gemini') },
    ollama: { available: Boolean(local?.length), models: local || [] },
  };
}

/**
 * The configured model, or the first one available in this order:
 * Anthropic, OpenAI, Gemini, Ollama. Returns null when none is available.
 * Settings: PROMPTWRIGHT_LLM (provider) and PROMPTWRIGHT_LLM_MODEL (model id).
 */
export async function getLLM() {
  const wanted = setting('llm', 'auto');
  const model = setting('llm_model', '') || undefined;
  const found = await detectLLMs();
  const order = wanted === 'auto' ? LLM_PROVIDERS : [wanted];
  for (const p of order) {
    if (!found[p]?.available && wanted === 'auto') continue;
    if (p === 'anthropic') return createAnthropic({ model });
    if (p === 'openai') return createOpenAI({ model });
    if (p === 'gemini') return createGemini({ model });
    if (p === 'ollama') {
      const m = model || found.ollama.models[0];
      if (m) return createOllama({ model: m });
    }
  }
  return null;
}
