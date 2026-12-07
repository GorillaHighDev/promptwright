---
name: promptwright
description: Turn a plain request into the right prompt and settings for a specific image or video generator (FLUX, GPT image, Imagen, Ideogram, Midjourney, SDXL, Veo, Kling, Runway, Wan and others), generate it, check the result against the request, and retry until it matches. Use when the user wants an image or video generated, a prompt written for a particular generator, or a prompt adapted from one generator to another.
license: MIT
---

# promptwright

Each generator reads prompts differently: sentences or tags, what comes first,
how long, whether negative prompts work, which camera words it knows, how text
and audio are written. promptwright keeps a profile per generator and turns the
user's plain request into what that generator responds to.

## If the promptwright MCP server is connected

1. `promptwright_status` - see which generators are reachable and their target ids.
   If the user named a generator, use its target; otherwise pick the one whose
   strengths fit the request (or call `promptwright_translate` without a target).
2. Translate:
   - `promptwright_prepare` with the request and target returns the profile and
     the rules. Write the prompt yourself from it (works with no extra keys), or
   - `promptwright_translate` lets promptwright's own model write it.
3. `promptwright_generate` with target, prompt, negative_prompt and params.
   This spends the user's credits on paid platforms: generate once, then retry
   only if the result is wrong.
4. Look at the saved files against the request: every requested element present
   and correct, nothing the user excluded, no visible defects. If something is
   off, rewrite the prompt to fix exactly that and generate again, at most twice.
5. Show the user the result and the final prompt. If they say what was wrong or
   right, call `promptwright_feedback` with a one-sentence note: it becomes a
   lesson used on every later request to that generator.

For a tool with no API (e.g. Midjourney), use target `copy:<profile>`: you get the
prompt and settings to paste.

`promptwright_run` does steps 1-4 in one call when promptwright has its own
language model configured.

## Without the MCP server

Run the CLI with `npx -y promptwright` (or `promptwright` if installed globally):

- `promptwright targets` - what can be used now
- `promptwright translate "<request>" --to <target>` - prompt only
- `promptwright run "<request>" [--to <target>]` - full loop; prints saved file paths

Profiles are plain YAML in the package's `profiles/` folder; read the one for the
target generator if you need its rules directly.
