// MCP server (stdio): lets any MCP-capable agent use promptwright.
// The agent's own model can do the translating (promptwright_prepare), so no
// extra language-model key is needed inside an agent.
import fs from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import * as engine from './engine.js';
import { getProfile, listProfiles, profileForPrompt } from './profiles.js';
import { getLLM } from './llm/index.js';
import { hostGuide } from './prompts.js';

const VERSION = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

const text = (s) => ({ content: [{ type: 'text', text: typeof s === 'string' ? s : JSON.stringify(s, null, 2) }] });
const fail = (err) => ({ isError: true, content: [{ type: 'text', text: `Error: ${err.message || err}` }] });

function filesSummary(files) {
  return files.map((f) => `- ${f.file}${f.url ? ` (${f.url})` : ''} [${f.mime}]`).join('\n');
}

export async function startMcp() {
  const server = new McpServer({ name: 'promptwright', version: VERSION });

  server.registerTool(
    'promptwright_status',
    {
      title: 'Generators and models available',
      description: 'Lists the image/video generators promptwright can reach right now (API keys found, local ComfyUI/Forge running), every target id you can send to, and whether promptwright has its own language model. Call this first.',
      inputSchema: { kind: z.enum(['image', 'video']).optional().describe('Only list targets of this kind') },
    },
    async ({ kind }) => {
      try {
        const s = await engine.status();
        const targets = await engine.listTargets({ kind });
        return text({
          generators: s.connectors.map((c) => ({ id: c.id, available: c.available, detail: c.detail })),
          own_language_model: s.llm,
          targets: targets.map((t) => ({ id: t.id, kind: t.kind, name: t.name, profile: t.profile, verified: t.verified, copy_only: Boolean(t.copyOnly) })),
          note: 'copy:<profile> targets produce a prompt to paste into a tool without an API.',
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    'promptwright_profile',
    {
      title: 'How a generator wants to be prompted',
      description: 'Returns the prompting profile for a generator: prompt style, element order, length limit, parameters, vocabulary, tips, what to avoid, strengths, weaknesses and examples. Without an id, lists all profiles.',
      inputSchema: { id: z.string().optional().describe('Profile id, e.g. flux-2 or kling') },
    },
    async ({ id }) => {
      if (!id) return text(listProfiles().map((p) => ({ id: p.id, name: p.name, kind: p.kind, verified: Boolean(p.verified) })));
      const p = getProfile(id);
      return p ? text(profileForPrompt(p)) : fail(new Error(`No profile "${id}".`));
    },
  );

  server.registerTool(
    'promptwright_prepare',
    {
      title: 'Get instructions to write the prompt yourself',
      description: 'For agents translating with their own model: returns the target generator\'s profile, the platform\'s accepted parameters, lessons from past ratings, and step-by-step rules for turning the user\'s request into the prompt. Write the prompt from it, then call promptwright_generate.',
      inputSchema: {
        request: z.string().describe("The user's request in their own words"),
        target: z.string().describe('Target id from promptwright_status, e.g. fal:fal-ai/flux-2/pro or copy:midjourney'),
      },
    },
    async ({ request, target }) => {
      try {
        const t = await engine.resolveTarget(target);
        const schemaParams = await t.connector.schema?.(t.model).catch(() => null);
        return text(hostGuide(t.profile, request, { target: t.id, schemaParams, lessons: engine.lessonsFor(t.profile.id) }));
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    'promptwright_translate',
    {
      title: 'Translate a request into the prompt for a generator',
      description: "Uses promptwright's own language model to turn a simple request into the best prompt, negative prompt and settings for the target. If promptwright has no model configured, returns the same guide as promptwright_prepare instead.",
      inputSchema: {
        request: z.string(),
        target: z.string().optional().describe('Target id; omit to let promptwright choose'),
        kind: z.enum(['image', 'video']).optional(),
      },
    },
    async ({ request, target, kind }) => {
      try {
        let t = target;
        if (!t || t === 'auto') t = (await engine.route(request, { kind, llm: await getLLM() })).target;
        return text(await engine.translate(request, { target: t }));
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    'promptwright_generate',
    {
      title: 'Generate with a prompt',
      description: 'Sends a prompt to the target generator and saves the result. Parameter names are mapped to what the platform expects (e.g. aspect_ratio -> image_size). Returns local file paths (and URLs) to look at. Spends the user\'s credits on paid platforms.',
      inputSchema: {
        target: z.string(),
        prompt: z.string(),
        negative_prompt: z.string().optional(),
        params: z.record(z.string(), z.any()).optional().describe('Settings, e.g. {"aspect_ratio":"16:9","seed":42,"duration":5}'),
      },
    },
    async (args) => {
      try {
        const g = await engine.generate(args);
        if (g.copyOnly) return text({ copy_only: true, paste_this: g.input });
        return text(`Saved:\n${filesSummary(g.files)}\nSent: ${JSON.stringify(g.input)}${g.dropped.length ? `\nNot accepted by this platform (dropped): ${g.dropped.join(', ')}` : ''}`);
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    'promptwright_run',
    {
      title: 'Full loop: translate, generate, check, retry',
      description: "Runs promptwright's whole loop with its own language model: choose a generator (unless given), translate, generate, look at the result against the request, and fix and retry up to `retries` times. Needs promptwright to have a model configured. Spends credits on each attempt.",
      inputSchema: {
        request: z.string(),
        target: z.string().optional(),
        kind: z.enum(['image', 'video']).optional(),
        retries: z.number().int().min(0).max(5).optional().describe('Extra attempts if the check fails (default 2)'),
      },
    },
    async ({ request, target, kind, retries }) => {
      try {
        const r = await engine.run(request, { target, kind, retries });
        if (r.status === 'error') return fail(new Error(r.error));
        const last = r.attempts.at(-1);
        return text({
          run_id: r.id,
          status: r.status,
          target: r.target,
          final_prompt: last?.prompt,
          attempts: r.attempts.map((a) => ({ attempt: a.attempt, files: a.files.map((f) => f.file), verdict: a.verdict })),
          files_are_relative_to: '~/.promptwright/runs',
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    'promptwright_feedback',
    {
      title: 'Rate a result so promptwright learns',
      description: 'Records whether a run gave the user what they wanted. A note becomes a lesson for that generator and is used on every later request to it.',
      inputSchema: {
        run_id: z.string(),
        rating: z.enum(['up', 'down']),
        note: z.string().optional().describe('What worked or what to avoid next time, in one sentence'),
      },
    },
    async ({ run_id, rating, note }) => {
      try {
        return text(await engine.feedback(run_id, { rating, note }));
      } catch (err) {
        return fail(err);
      }
    },
  );

  await server.connect(new StdioServerTransport());
}
