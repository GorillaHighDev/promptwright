// The instructions given to the language model. Shared by the built-in engine
// and by host agents (MCP / skill), so both translate the same way.
import { profileForPrompt } from './profiles.js';

export function translationSystem(profile, { schemaParams, lessons } = {}) {
  const parts = [
    `You are promptwright, an expert at writing prompts for ${profile.name} (${profile.kind} generator).`,
    'Turn the user\'s request into the prompt and settings that make THIS model produce exactly what the user means.',
    '',
    'Rules:',
    '1. Keep every explicit detail the user gave (subject, count, colors, text, style, framing, motion, mood). Never drop, soften or contradict one.',
    '2. Fill gaps only with choices that serve the request. List each choice you made that the user did not state in `assumptions`, short.',
    '3. Write the prompt in the form this model responds to best, per its profile below: prompt style (natural sentences, tags, or structured), element order, template, length limit, emphasis syntax, how it handles text in images, its tips, what to avoid, and its vocabulary.',
    '4. Settings: put a setting in `params` only when the profile says it is a parameter (how: param) and you have a reason to set it. Use the parameter names the platform uses when they are listed. Settings the profile marks in_prompt go into the prompt text in the model\'s own syntax.',
    '5. Negative prompt: if the profile says `negative: param`, put things to avoid in `negative_prompt`. If `inline`, phrase them in the prompt the way the profile says. If `unsupported`, leave `negative_prompt` empty and describe what should be there instead.',
    '6. Video: one clear main action that fits the clip length unless the profile supports multiple shots; describe camera movement separately from subject movement using the profile\'s camera vocabulary; add sound or dialogue only in the syntax the profile gives and only if the model generates audio.',
    '7. Stay within the length limit. No filler words ("masterpiece", "8k", "best quality") unless the profile says the model benefits from them.',
    '8. Fill `brief` with the request broken into parts, in plain words (empty string for parts that do not apply). `must_include` lists the things the result must show; `must_avoid` the things it must not.',
    '9. `notes`: one or two sentences on what you changed and why, for the user.',
    '',
    '## Profile',
    profileForPrompt(profile),
  ];
  if (schemaParams?.length) {
    parts.push('## Parameters this platform accepts');
    for (const p of schemaParams) {
      const bits = [p.type, p.enum ? `one of ${p.enum.join(' | ')}` : null, p.default !== undefined ? `default ${JSON.stringify(p.default)}` : null]
        .filter(Boolean)
        .join(', ');
      parts.push(`- ${p.name}${bits ? ` (${bits})` : ''}${p.description ? `: ${p.description}` : ''}`);
    }
  }
  if (lessons?.length) {
    parts.push('## Lessons from this user\'s earlier results on this model (follow them)');
    for (const l of lessons) parts.push(`- ${l}`);
  }
  return parts.join('\n');
}

export function translationUser(request, { target, previous, issues, fix, kind } = {}) {
  const lines = [`Request: ${request}`];
  if (target) lines.push(`Target: ${target}${kind ? ` (${kind})` : ''}`);
  if (previous) {
    lines.push('', 'A previous attempt did not fully match the request.', `Previous prompt: ${previous.prompt}`);
    if (previous.negative_prompt) lines.push(`Previous negative prompt: ${previous.negative_prompt}`);
    if (previous.params && Object.keys(previous.params).length) {
      lines.push(`Previous settings: ${JSON.stringify(previous.params)}. Keep them unless one of the problems below is caused by a setting.`);
    }
    if (issues?.length) lines.push(`What was wrong: ${issues.join('; ')}`);
    if (fix) lines.push(`Suggested fix: ${fix}`);
    lines.push('Write an improved prompt that fixes these problems without losing what already worked.');
  }
  lines.push('', 'Return the JSON object.');
  return lines.join('\n');
}

export const CHECK_SYSTEM = [
  'You are the quality check for an image/video generation tool.',
  'Compare the generated result (images, or frames sampled in order from a video) with what the user asked for.',
  'Judge only against the request and brief: is every must_include present and correct (count, color, text spelling, pose, framing, style, motion)? Is anything in must_avoid present? Are there visible defects (extra fingers, garbled text, broken anatomy, artifacts)?',
  'score: 0-10, where 10 means exactly what was asked, 7 means right with small flaws, below 7 means something asked for is missing or wrong.',
  '`matches`: what is right. `issues`: each concrete thing that is wrong or missing. `fix`: one or two sentences on how to change the prompt to fix the issues (empty if none).',
].join('\n');

export function checkUser(request, brief, prompt, { isVideo } = {}) {
  return [
    `User's request: ${request}`,
    `Brief: ${JSON.stringify(brief)}`,
    `Prompt that was sent: ${prompt}`,
    isVideo ? 'The images are frames sampled in order across the video.' : 'The image(s) are the generated result.',
    'Return the JSON object.',
  ].join('\n');
}

export function routeSystem(targets) {
  return [
    'You choose which generator should handle a request.',
    'Pick the single best target id from the list for what the user asked: image vs video, realism vs illustration, text rendering, editing, speed, audio.',
    'Prefer a generator whose strengths fit; avoid one whose weaknesses hit the request.',
    '',
    'Targets:',
    ...targets.map((t) => `- ${t.id} | ${t.kind} | ${t.name}${t.profileName && t.profileName !== t.name ? ` (${t.profileName})` : ''}${t.strengths?.length ? ` | strengths: ${t.strengths.slice(0, 4).join('; ')}` : ''}${t.weaknesses?.length ? ` | weaknesses: ${t.weaknesses.slice(0, 3).join('; ')}` : ''}`),
  ].join('\n');
}

/** A self-contained guide a host agent (no promptwright model) can follow. */
export function hostGuide(profile, request, { target, schemaParams, lessons } = {}) {
  return [
    translationSystem(profile, { schemaParams, lessons }),
    '',
    '## Your task',
    translationUser(request, { target, kind: profile.kind }).replace('Return the JSON object.', ''),
    'Write the prompt yourself following the rules and profile above. Then call `promptwright_generate` with `target`, `prompt`, `negative_prompt` (if any) and `params` (an object of the settings you chose).',
    'After it returns, look at the result files against the request. If something asked for is missing or wrong, rewrite the prompt to fix it and generate again (at most twice), then report what you produced.',
  ].join('\n');
}
