# promptwright

[![Test](https://github.com/GorillaHighDev/promptwright/actions/workflows/test.yml/badge.svg)](https://github.com/GorillaHighDev/promptwright/actions/workflows/test.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE) ![Node 22+](https://img.shields.io/badge/node-%3E%3D22-brightgreen.svg) [![npm](https://img.shields.io/npm/v/promptwright.svg)](https://www.npmjs.com/package/promptwright) [![GorillaHighDev/promptwright MCP server](https://glama.ai/mcp/servers/GorillaHighDev/promptwright/badges/score.svg)](https://glama.ai/mcp/servers/GorillaHighDev/promptwright)

**Say what you want. promptwright writes the prompt each image or video generator actually understands, generates it, checks the result, and fixes the prompt until it matches.**

Every generator reads prompts differently. FLUX wants descriptive sentences with the subject first; SDXL fine-tunes want comma-separated tags with `(weights:1.2)` and a negative prompt; Midjourney wants `--ar` and `--stylize` flags; Veo wants camera moves, timing and quoted dialogue for its audio; Kling wants one main action per shot. promptwright keeps a profile for each one and translates your plain request into its language.

- **Works inside any agent**: MCP server for Claude Code, Codex, Cursor, Gemini CLI, Claude Desktop and any MCP client, plus an Agent Skill. Inside an agent, the agent's own model does the writing, so no extra key is needed.
- **Clean local UI** if you'd rather click than type commands.
- **Connects itself** to what you have: API keys in your environment (fal, Replicate, OpenAI, Google Gemini) and open-source tools running locally (ComfyUI, Forge / Automatic1111). Where a platform publishes each model's input schema (fal, Replicate), promptwright reads it live, so new models and settings work without updates.
- **Checks its own work**: looks at the result against your request (frames sampled across videos), and if something is missing or wrong, rewrites the prompt and tries again, up to a limit you set.
- **Learns your taste**: a thumbs up or down with a note becomes a lesson for that generator, used on every later request.
- **Copy-only mode** for generators without an API (Midjourney, web-only tools): you get the prompt and settings to paste.

![promptwright: a plain request on the left becomes a detailed prompt for Nano Banana 2.1; on the right, the generated bakery sign, checked and scored 9/10](https://raw.githubusercontent.com/GorillaHighDev/promptwright/main/docs/screenshot.png)

## Quick start

Requires Node.js 22 or newer. Install it once:

```bash
npm install -g promptwright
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

## One request, written for each generator

Same plain request, translated by promptwright for four image generators. These are real outputs, not hand-written.

> A hand-painted wooden sign that says "OPEN" hanging on a bakery door, morning light

<details><summary><b>FLUX.2</b></summary>

```text
A hand-painted wooden sign hanging from a twine cord on the front door of a small bakery. The word 'OPEN' is centered on the sign as a large, slightly uneven hand-brushed serif headline in cream paint, with visible brush strokes and wood grain. The door is weathered blue-green wood with a glass pane showing shelves of fresh bread inside. Soft golden morning light falls from the side, with warm highlights and gentle shadows. Shot on Fujifilm X-T5, 35mm f/1.4, shallow depth of field, sharp focus on the sign.
```

Settings: `{"image_size":"portrait_4_3"}`

</details>

<details><summary><b>SDXL fine-tunes (tags)</b></summary>

```text
no humans, wooden sign, hanging sign, (hand-painted sign:1.2), (text "OPEN":1.3), english text, painted letters, bakery, shop door, glass door, door handle, hanging from string, bread visible through window, storefront, morning, (sunlight:1.1), soft light, warm colors, wood grain, still life, realistic, photo, depth_of_field, front view
```

Negative prompt: `misspelled text, gibberish text, extra letters, watermark, signature, logo, night, dark, people, blurry, lowres, worst quality, deformed, cartoon`

Settings: `{"image_size":"832x1216","num_inference_steps":30,"guidance_scale":7,"num_images":4}`

</details>

<details><summary><b>Midjourney</b></summary>

```text
A hand-painted wooden sign that says "OPEN" hanging from a twine cord on the front door of a small bakery, brush-painted white letters on weathered wood, glass door pane revealing shelves of fresh bread inside, soft warm morning light raking across the door, editorial photography, shallow depth of field --ar 4:5 --raw --v 8.2 --no people
```

</details>

<details><summary><b>GPT Image</b></summary>

```text
Photorealistic photo of a welcoming bakery storefront detail. Scene: early morning outside a small neighborhood bakery. Soft, low golden sunlight comes from the side and falls across the front door, with gentle shadows and a slight warm haze. Subject: a hand-painted wooden sign hanging from a short twine cord on a hook on the bakery's front door. The sign is centered at eye level, filling roughly the middle third of the frame. The door is painted wood with a glass pane, and blurred hints of bread loaves and pastries show through the glass. Details: the sign is a weathered plank of natural wood with visible grain and slightly uneven brushstrokes. Shallow depth of field keeps the sign sharp and the background soft. Colors are warm wood browns, cream and golden light. Text: the single word "OPEN" in hand-painted capital letters in cream-white paint, centered on the sign, with slightly irregular, brush-made edges. Constraints: "OPEN" is the only text in the image. No other words, logos or signage, and no printed or vinyl lettering.
```

Settings: `{"image_size":"landscape_4_3","quality":"high"}`

</details>

The screenshot above is the same request sent to Nano Banana 2.1 through the UI: the check scored it 9/10 on the first try.

And a video request, for two video generators:

> Slow push-in on a lighthouse in a storm, waves breaking over the rocks

<details><summary><b>Veo 3.1</b></summary>

```text
Slow dolly push-in, starting on a wide shot and gradually tightening: a tall white stone lighthouse stands on a jagged black rocky outcrop during a violent storm at sea. Massive dark waves surge in and break over the rocks at its base, exploding into white spray that drifts across the frame, while sheets of rain blow sideways and the lighthouse beam sweeps slowly through the downpour. Stormy dusk under heavy slate-grey clouds, a brief flash of lightning illuminating the churning sea, warm yellow lamp glow against cold blue-grey tones. Cinematic, realistic, dramatic and isolated mood, steady smooth camera movement. SFX: thunderous crashes of waves against rock, a distant rumble of thunder. Ambient noise: howling wind and heavy driving rain.
```

Negative prompt: `shaky handheld camera, fast zoom, calm water, sunny sky, people, boats, text, watermark, cartoon style`

Settings: `{"aspect_ratio":"16:9","duration":"8s","generate_audio":true}`

</details>

<details><summary><b>Kling</b></summary>

```text
10 seconds, 16:9. One continuous camera move, no cuts. Subject: a tall white-and-red-striped stone lighthouse standing on a jagged black rock outcrop at sea, its lamp lit and rotating. Location: open stormy ocean under low, heavy charcoal clouds, rain blowing sideways in strong wind. Shot: 0-5 s: wide shot from the sea, slow push-in toward the lighthouse. Huge grey-green waves roll in and break over the rocks at its base, throwing white spray high into the air, while the lamp's beam sweeps through the rain. 5-10 s: the slow push-in continues to a medium-wide framing of the lighthouse tower. A larger wave smashes against the rocks and foam streams back down the stone, while a distant flash of lightning briefly lights the clouds. Audio: no dialogue, SFX only: howling wind, thundering surf crashing on rock, heavy rain, a low distant rumble of thunder. No music. No subtitles. Look: cinematic and photorealistic, dark desaturated slate and blue-green palette, warm yellow lamp beam cutting through mist and rain, wet glistening rock, fine film grain.
```

Settings: `{"duration":10,"aspect_ratio":"16:9","resolution":"1080p"}`

</details>

<img src="https://raw.githubusercontent.com/GorillaHighDev/promptwright/main/docs/examples/lighthouse.gif" width="480" alt="A lighthouse on rocks in a storm, waves breaking, the camera slowly pushing in">

The same request on Gemini Omni. The first clip scored 7/10 (the rocks changed shape between frames), so promptwright rewrote the prompt and the second clip scored 8/10.

## Use it from your agent

```bash
promptwright setup       # prints the config for each agent
```

| Agent | Add it |
|---|---|
| Claude Code | `claude mcp add promptwright -- npx -y promptwright mcp` |
| Codex | `~/.codex/config.toml`: `[mcp_servers.promptwright]` `command = "npx"` `args = ["-y", "promptwright", "mcp"]` |
| Cursor, Gemini CLI, Claude Desktop, others | `{"mcpServers": {"promptwright": {"command": "npx", "args": ["-y", "promptwright", "mcp"]}}}` in that client's MCP config |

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
