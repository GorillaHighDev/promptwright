// Command line: promptwright [ui|mcp|run|translate|targets|profiles|doctor|setup]
import path from 'node:path';
import { spawn } from 'node:child_process';
import { RUNS_DIR, HOME, ROOT } from './config.js';

const HELP = `promptwright - say what you want; it writes the prompt each image/video generator understands.

Usage:
  promptwright ui [--port 7788] [--no-open]   Open the local web UI
  promptwright mcp                            Run as an MCP server (for agents)
  promptwright run "<request>" [--to <target>] [--kind image|video] [--retries N] [--no-check]
  promptwright translate "<request>" [--to <target>]   Print the prompt only
  promptwright targets [--kind image|video]   Generators and models you can use now
  promptwright profiles                       Generator profiles that ship with it
  promptwright doctor                         Check keys, local tools, language model
  promptwright setup [agent]                  How to add it to Claude Code, Codex, Cursor, Gemini CLI ...

Targets look like fal:fal-ai/flux-2/pro, replicate:black-forest-labs/flux-1.1-pro,
openai:gpt-image-2.6-flare, comfyui:<checkpoint>, a1111:<checkpoint>, or copy:<profile>
(prompt only, for tools without an API such as Midjourney). Omit --to to let it choose.

Keys are read from FAL_KEY, REPLICATE_API_TOKEN, OPENAI_API_KEY, ANTHROPIC_API_KEY,
GEMINI_API_KEY, or saved in the UI to ${path.join(HOME, 'config.json')}.`;

function flags(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--no-')) out[a.slice(5)] = false;
    else if (a.startsWith('--')) {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) out[a.slice(2)] = true;
      else out[a.slice(2)] = argv[++i];
    } else out._.push(a);
  }
  return out;
}

function openBrowser(url) {
  const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try {
    spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true }).unref();
  } catch {
    /* no browser */
  }
}

const SETUP = {
  'claude-code': 'claude mcp add promptwright -- npx -y promptwright mcp',
  codex: '# ~/.codex/config.toml\n[mcp_servers.promptwright]\ncommand = "npx"\nargs = ["-y", "promptwright", "mcp"]',
  'gemini-cli': '// ~/.gemini/settings.json\n{ "mcpServers": { "promptwright": { "command": "npx", "args": ["-y", "promptwright", "mcp"] } } }',
  cursor: '// ~/.cursor/mcp.json\n{ "mcpServers": { "promptwright": { "command": "npx", "args": ["-y", "promptwright", "mcp"] } } }',
  'claude-desktop': '// claude_desktop_config.json\n{ "mcpServers": { "promptwright": { "command": "npx", "args": ["-y", "promptwright", "mcp"] } } }',
  other: 'Any MCP client: command "npx", args ["-y", "promptwright", "mcp"] (stdio).',
};

export async function main(argv = process.argv.slice(2)) {
  const f = flags(argv);
  const cmd = f._[0] || 'ui';
  const rest = f._.slice(1).join(' ');

  if (cmd === 'help' || f.help) return console.log(HELP);

  if (cmd === 'mcp') {
    const { startMcp } = await import('./mcp.js');
    return startMcp();
  }

  if (cmd === 'ui') {
    const { startServer } = await import('./server.js');
    const { url } = await startServer({ port: Number(f.port || process.env.PORT || 7788) });
    console.log(`promptwright UI: ${url}  (Ctrl+C to stop)`);
    if (f.open !== false) openBrowser(url);
    return;
  }

  const engine = await import('./engine.js');

  if (cmd === 'doctor') {
    const s = await engine.status();
    console.log('Generators:');
    for (const c of s.connectors) console.log(`  ${c.available ? 'OK ' : '-- '} ${c.label.padEnd(26)} ${c.detail || ''}`);
    console.log(`\nLanguage model: ${s.llm ? `${s.llm.provider} (${s.llm.model})` : 'none - inside an agent that is fine; for the UI/CLI add an Anthropic, OpenAI or Gemini key, or run Ollama'}`);
    console.log(`Profiles: ${s.profiles}${s.profileErrors.length ? `\nProfile errors:\n  ${s.profileErrors.join('\n  ')}` : ''}`);
    console.log(`Runs saved in: ${RUNS_DIR}`);
    return;
  }

  if (cmd === 'targets') {
    for (const t of await engine.listTargets({ kind: f.kind })) {
      console.log(`${t.id.padEnd(52)} ${t.kind.padEnd(6)} ${t.verified ? 'verified  ' : 'unverified'} ${t.name}`);
    }
    return;
  }

  if (cmd === 'profiles') {
    const { listProfiles } = await import('./profiles.js');
    for (const p of listProfiles()) console.log(`${p.id.padEnd(22)} ${p.kind.padEnd(6)} ${p.verified ? 'verified  ' : 'unverified'} ${p.name}`);
    return;
  }

  if (cmd === 'setup') {
    const which = f._[1];
    const list = which ? { [which]: SETUP[which] || SETUP.other } : SETUP;
    for (const [k, v] of Object.entries(list)) console.log(`# ${k}\n${v}\n`);
    console.log(`# Agent Skill (Claude Code, Codex, Gemini CLI, Cursor ...): copy\n#   ${path.join(ROOT, 'skill', 'promptwright')}\n# into your agent's skills folder.`);
    return;
  }

  if (cmd === 'translate') {
    if (!rest) throw new Error('Give a request: promptwright translate "a red fox in snow"');
    let target = f.to;
    if (!target) target = (await engine.route(rest, { kind: f.kind, llm: await (await import('./llm/index.js')).getLLM() })).target;
    const t = await engine.translate(rest, { target });
    if (t.needsHost) return console.log(t.guide);
    console.log(`Target: ${t.target}${t.verified ? '' : ' (profile unverified)'}\n\nPrompt:\n${t.prompt}`);
    if (t.negative_prompt) console.log(`\nNegative prompt:\n${t.negative_prompt}`);
    if (Object.keys(t.params).length) console.log(`\nSettings: ${JSON.stringify(t.params)}`);
    if (t.assumptions.length) console.log(`\nAssumed: ${t.assumptions.join('; ')}`);
    return;
  }

  if (cmd === 'run') {
    if (!rest) throw new Error('Give a request: promptwright run "a red fox in snow"');
    const r = await engine.run(rest, {
      target: f.to,
      kind: f.kind,
      retries: f.retries,
      check: f.check,
      onEvent: (e) => {
        if (e.type === 'status') console.log(`... ${e.message}`);
        if (e.type === 'routed') console.log(`Generator: ${e.target} (${e.reason})`);
        if (e.type === 'translated') console.log(`Prompt: ${e.translation.prompt}`);
        if (e.type === 'checked') console.log(e.verdict.skipped ? `Check skipped: ${e.verdict.skipped}` : `Check: ${e.verdict.score}/10${e.verdict.issues.length ? ` - ${e.verdict.issues.join('; ')}` : ''}`);
        if (e.type === 'copy') console.log(`Paste this:\n${JSON.stringify(e.input, null, 2)}`);
        if (e.type === 'error') console.error(`Error: ${e.message}`);
      },
    });
    for (const a of r.attempts) for (const file of a.files) console.log(`Saved: ${path.join(RUNS_DIR, file.file)}`);
    process.exitCode = r.status === 'error' ? 1 : 0;
    return;
  }

  console.log(HELP);
  process.exitCode = 1;
}
