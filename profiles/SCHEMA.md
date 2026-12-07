# Generator profile format

Each generator (or model family that is prompted the same way) gets one YAML file in
`profiles/image/` or `profiles/video/`, named `<id>.yaml`. A profile is everything the
translator needs to turn a plain request into the prompt and settings that generator
responds to best. Profiles are data, not code: fixing or adding one never needs a code
change, and most contributions to promptwright are profile PRs.

Keep each profile under ~250 lines. Say what is true of the model, not marketing.

```yaml
id: flux-2                       # kebab-case, equals the file name
name: FLUX.2                     # full name, with the versions it covers
short: FLUX.2                    # short name for menus (optional; defaults to name)
vendor: Black Forest Labs
kind: image                      # image | video
modes: [text-to-image, image-edit]   # text-to-image, image-to-image, image-edit,
                                     # text-to-video, image-to-video, video-to-video
verified: false                  # true only after someone ran the examples and checked them
last_checked: 2026-12-06         # date the facts below were checked against sources
sources:                         # official docs / prompting guides the facts came from
  - https://docs.bfl.ai/...

match:                           # glob patterns of model ids on each platform this profile
  - "fal-ai/flux-2*"             # covers; connectors use these to pick the profile.
  - "black-forest-labs/flux-2*"  # Use the real id formats: fal "fal-ai/...", Replicate
  - "comfyui:flux2*"             # "owner/model", local "comfyui:<checkpoint>", "a1111:<ckpt>"

catalog:                         # exact, current model ids per platform: these fill the
  fal:                           # model menus once the user has that platform's key.
    - fal-ai/flux-2/pro          # Only real ids copied from the platform (no wildcards).
  replicate:                     # Platforms: fal, replicate, openai, gemini
    - black-forest-labs/flux-2-pro
  openai: []
hide: []                         # ids a platform still lists but that are superseded
                                 # (previews of released models, retired versions):
                                 # left out of menus, still usable as explicit targets

prompt:
  style: natural                 # natural (sentences) | tags (comma-separated keywords)
                                 # | structured (labelled sections or JSON)
  max_length: 2000               # practical limit in characters; text past it is ignored
  order:                         # the order the model weights best, first = strongest
    - subject
    - action
    - setting
    - style
    - lighting
    - camera
  template: >                    # optional skeleton with {slots}
    {subject} {action} in {setting}. {style}. {lighting}. Shot on {camera}.
  negative: param                # param (separate negative_prompt field) | inline
                                 # (write "no X" in the prompt) | unsupported
  weights: none                  # syntax for emphasis, e.g. "(word:1.3)", or none
  text_in_image: >               # how to get legible text, or "poor" if it can't
    Put the exact words in double quotes and say where they appear.
  tips:                          # concrete, model-specific advice
    - ...
  avoid:                         # things that hurt results on this model
    - ...
  vocabulary:                    # terms this model is known to respond to
    camera: [...]                # (video: camera moves; image: lens/framing)
    lighting: [...]
    style: [...]

params:                          # settings that are NOT in the prompt text
  aspect_ratio: { how: param, name: aspect_ratio, values: ["1:1", "16:9", "9:16"] }
  seed: { how: param, name: seed }
  steps: { how: param, name: num_inference_steps, default: 28 }
  guidance: { how: param, name: guidance_scale, default: 3.5 }
  # how: param | in_prompt | unsupported. Names are the common ones; connectors
  # remap them when a platform's schema uses different names.

video:                           # video profiles only
  durations: [5, 10]             # seconds
  fps: 24
  audio: none                    # none | generated (model makes sound) | prompted
                                 # (describe sounds/dialogue in the prompt)
  camera_control: prompt         # prompt | param | both
  structure: >                   # how to describe motion over time
    One main action. Describe camera movement separately from subject movement.
  references: >                  # how start/end frames or reference images are used
    ...

strengths: [...]
weaknesses: [...]                # known failure modes

examples:                        # 1-3 pairs; `simple` is what a user types
  - simple: a cat on a windowsill at sunset
    prompt: >
      ...
    params: { aspect_ratio: "4:3" }
```

Rules:

- Only write what a source supports or what was tested. Unknown → leave the field out.
- `verified: true` needs a test run; doc-based profiles stay `false`.
- Prefer one profile per family when models are prompted the same way (list every
  model id in `match`); split when the prompting genuinely differs.
