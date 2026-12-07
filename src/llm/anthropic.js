// Claude via the official Anthropic SDK.
import Anthropic from '@anthropic-ai/sdk';
import { getKey } from '../config.js';

// Models that accept server-side refusal fallbacks ("default" routing).
const FALLBACK_MODELS = /^claude-(opus-5-5|opus-5|sonnet-5-5|fable-5-[12])$/;

export function createAnthropic({ model } = {}) {
  // With no key set, the SDK also picks up an `ant auth login` profile.
  const client = new Anthropic({ apiKey: getKey('anthropic') || undefined });
  const name = model || 'claude-opus-5-5';

  return {
    provider: 'anthropic',
    model: name,
    async json({ system, user, images = [], schema, effort = 'medium' }) {
      const content = [
        ...images.map((img) => ({
          type: 'image',
          source: { type: 'base64', media_type: img.mime, data: img.data },
        })),
        { type: 'text', text: user },
      ];
      const params = {
        model: name,
        max_tokens: 16000,
        system,
        messages: [{ role: 'user', content }],
        output_config: { effort, format: { type: 'json_schema', schema } },
      };
      let res;
      try {
        res = FALLBACK_MODELS.test(name)
          ? await client.beta.messages.create({
              ...params,
              betas: ['server-side-fallback-2026-07-01'],
              fallbacks: 'default',
            })
          : await client.messages.create(params);
      } catch (err) {
        if (err instanceof Anthropic.AuthenticationError) {
          throw new Error('Anthropic rejected the API key. Check ANTHROPIC_API_KEY or run `ant auth login`.');
        }
        if (err instanceof Anthropic.RateLimitError) throw new Error('Anthropic rate limit hit; try again shortly.');
        if (err instanceof Anthropic.APIError) throw new Error(`Anthropic API error ${err.status}: ${err.message}`);
        throw err;
      }
      if (res.stop_reason === 'refusal') {
        const why = res.stop_details?.explanation ? `: ${res.stop_details.explanation}` : '';
        throw new Error(`Claude declined this request${why}`);
      }
      if (res.stop_reason === 'max_tokens') throw new Error('Claude ran out of output tokens.');
      const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
      return JSON.parse(text);
    },
  };
}
