# promptwright

**Say what you want. promptwright writes the prompt each image or video generator actually understands, generates it, checks the result, and fixes the prompt until it matches.**

Every generator reads prompts differently. FLUX wants descriptive sentences with the subject first; SDXL fine-tunes want comma-separated tags with `(weights:1.2)` and a negative prompt; Midjourney wants `--ar` and `--stylize` flags; Veo wants camera moves, timing and quoted dialogue for its audio; Kling wants one main action per shot. promptwright keeps a profile for each one and translates your plain request into its language.

- **Works inside any agent**: MCP server for Claude Code, Codex, Cursor, Gemini CLI, Claude Desktop and any MCP client, plus an Agent Skill. Inside an agent, the agent's own model does the writing, so no extra key is needed.
- **Clean local UI** if you'd rather click than type commands.
- **Connects itself** to what you have: API keys in your environment (fal, Replicate, OpenAI, Google Gemini) and open-source tools running locally (ComfyUI, Forge / Automatic1111). Where a platform publishes each model's input schema (fal, Replicate), promptwright reads it live, so new models and settings work without updates.
- **Checks its own work**: looks at the result against your request (frames sampled across videos), and if something is missing or wrong, rewrites the prompt and tries again, up to a limit you set.
- **Learns your taste**: a thumbs up or down with a note becomes a lesson for that generator, used on every later request.
- **Copy-only mode** for generators without an API (Midjourney, web-only tools): you get the prompt and settings to paste.

![The promptwright UI: a request box on the left, examples and results on the right](docs/screenshot.png)

## Quick start

Requires Node.js 20 or newer. Install it once from GitHub:

```bash
npm install -g github:GorillaHighDev/promptwright
```

Then:

```bash
promptwright ui          # opens the UI at http://127.0.0.1:7788
promptwright doctor      # shows what it found: keys, local tools, language model
```

Or from a clone of this repository:

```bash
npm install
npm run ui                   # same UI, from source
npm run demo                 # a demo with a mock generator: no keys, no credits (http://127.0.0.1:7789)
```

The cheapest way to try it for real is a Google Gemini key from [Google AI Studio](https://aistudio.google.com/apikey): one key both writes the prompts and makes the images (Nano Banana) and video (Gemini Omni).

## Use it from your agent

```bash
promptwright setup       # prints the config for each agent
```

| Agent | Add it |
|---|---|
| Claude Code | `claude mcp add promptwright -- promptwright mcp` |
| Codex | `~/.codex/config.toml`: `[mcp_servers.promptwright]` `command = "promptwright"` `args = ["mcp"]` |
| Cursor, Gemini CLI, Claude Desktop, others | `{"mcpServers": {"promptwright": {"command": "promptwright", "args": ["mcp"]}}}` in that client's MCP config |

Then ask your agent for an image or video in plain words. For agents that use Agent Skills, also copy [`skill/promptwright`](skill/promptwright) into the agent's skills folder: it tells the agent when and how to use the tools.

MCP tools:

| Tool | What it does |
|---|---|
| `promptwright_status` | Generators reachable now and every target id |
| `promptwright_profile` | How a generator wants to be prompted |
| `promptwright_prepare` | The rules and profile, so the agent writes the prompt with its own model |
| `promptwright_translate` | promptwright's own model writes the prompt |
| `promptwright_generate` | Sends a prompt; maps settings to the platform's names; saves the files |
| `promptwright_run` | The whole loop: choose, write, generate, check, retry |
| `promptwright_feedback` | Rate a result; a note becomes a lesson |

## Command line

```bash
promptwright run "a red fox in fresh snow at dawn"
promptwright run "a hand-painted OPEN sign on a bakery door" --to gemini:gemini-nano-banana-2.1
promptwright run "slow push-in on a lighthouse in a storm" --kind video --to fal:fal-ai/veo3.1
promptwright translate "a neon ramen shop sign" --to copy:midjourney
promptwright targets
```

## Generators

| Connects to | How it's found | Notes |
|---|---|---|
| fal.ai | `FAL_KEY` | Hundreds of image and video models; live input schemas |
| Replicate | `REPLICATE_API_TOKEN` | Any public model as `owner/name`; live input schemas |
| OpenAI images | `OPENAI_API_KEY` | GPT image models |
| Google Gemini | `GEMINI_API_KEY` or `GOOGLE_API_KEY` | Nano Banana image models and Gemini Omni video; the model list is read live from your key |
| ComfyUI | running at `127.0.0.1:8188` | Checkpoints work out of the box; any other pipeline (FLUX, Wan, LTX video ...) by saving its API-format workflow to `~/.promptwright/comfyui/<name>.json` with `{{prompt}}`, `{{negative_prompt}}`, `{{seed}}`, `{{width}}`, `{{height}}` placeholders |
| Forge / Automatic1111 / SD.Next | running at `127.0.0.1:7860` with `--api` | txt2img |
| Anything else | `copy:<profile>` | Prompt and settings to paste |

Models beyond those named in the profiles: add ids in Settings (or `PROMPTWRIGHT_FAL_MODELS`, `PROMPTWRIGHT_REPLICATE_MODELS`, `PROMPTWRIGHT_GEMINI_MODELS`), or pass any id as a target, e.g. `fal:fal-ai/some-new-model`. Models without a profile get a safe generic one plus the platform's live schema.

## The language model that writes prompts

Inside an agent you don't need one. For the UI and CLI, promptwright uses the first it finds: Anthropic (`ANTHROPIC_API_KEY`, or an `ant auth login` profile), OpenAI (`OPENAI_API_KEY`), Google Gemini (`GEMINI_API_KEY`), or a local Ollama. Choose one in Settings or with `PROMPTWRIGHT_LLM` and `PROMPTWRIGHT_LLM_MODEL`. Checking results needs a vision-capable model.

## Profiles

Profiles are plain YAML in [`profiles/`](profiles), one per generator family: prompt style, element order, length limit, negative prompts, emphasis syntax, text rendering, vocabulary (camera moves, lighting), parameters, video timing and audio, strengths, known failures, and worked examples. The format is in [`profiles/SCHEMA.md`](profiles/SCHEMA.md).

Each profile says whether it is **verified** (someone ran its examples and checked them) or written from the vendor's documentation. Most start unverified. **Testing a profile and sending a PR is the most valuable contribution**; see [CONTRIBUTING.md](CONTRIBUTING.md). Your own overrides go in `~/.promptwright/profiles/` and win over the shipped ones.

## Privacy and safety

- Keys stay on your machine: environment variables, or `~/.promptwright/config.json` (owner-only permissions) if you save them in the UI. The UI never displays a saved key.
- The UI listens on `127.0.0.1` only and rejects requests from other sites, so a web page can't drive it or spend your credits.
- Requests go only to the generators and language model you configured. Results and run logs are saved in `~/.promptwright/runs/`.
- Every generation on a paid platform spends your credits; the retry limit (default 2) caps how many.
- promptwright does not bypass any generator's content rules.

## Limits

- It gets you much closer, not guaranteed: generators are random, and a short request leaves room for guesses. That's why it checks and retries, and why your ratings matter.
- Video checks need `ffmpeg` on your PATH (to sample frames).
- Profiles describe models as documented on their `last_checked` date; models change, so check dates and verified flags.

## License

MIT
