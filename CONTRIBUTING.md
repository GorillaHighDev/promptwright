# Contributing

## Profiles (most wanted)

A profile is one YAML file in `profiles/image/` or `profiles/video/`. The format is in
[`profiles/SCHEMA.md`](profiles/SCHEMA.md).

**Verify a profile.** Run each example in it on the real generator, look at the results,
fix anything the profile gets wrong, then set `verified: true` and today's `last_checked`.
In the PR, say which model ids you used and attach or link the results.

**Add a generator.** Copy the closest existing profile, rewrite it from the vendor's own
documentation, and list every source in `sources`. Keep `verified: false` until it is tested.
Add the exact model ids for each platform to `match` (fal `fal-ai/...`, Replicate
`owner/name`, local `comfyui:...` / `a1111:...`).

**Update a profile.** Models change. Update the facts and `last_checked`, and add the new
model ids to `match`.

Rules: only write what a source supports or a test showed; concrete, model-specific tips
beat general advice; keep files under about 250 lines.

## Code

```bash
npm install
npm test          # unit tests plus a full run against mock servers
npm run demo      # the UI against a mock generator and mock language model
```

Connectors live in `src/connectors/` and share one shape: `detect()`, `models()`,
`schema(model)`, `generate({ model, input })`. Language models live in `src/llm/` and
expose `json({ system, user, images, schema })`.

No new dependencies without a strong reason: promptwright should stay small and start fast.
