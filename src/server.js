// Local web UI server. Listens on 127.0.0.1 only; API calls need a custom header
// and a localhost Host, so other websites cannot drive it or spend your credits.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, RUNS_DIR, KEY_ENV, keySource, setKeys, setSettings, loadConfig } from './config.js';
import * as engine from './engine.js';
import { listProfiles, profileForPrompt, getProfile, loadProfiles } from './profiles.js';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime' };
const SETTING_NAMES = ['llm', 'llm_model', 'retries', 'pass_score', 'comfyui_url', 'a1111_url', 'ollama_url', 'fal_models', 'replicate_models', 'gemini_models'];

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > 1_000_000) throw new Error('Request too large.');
    chunks.push(c);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}

function serveFile(res, file, root) {
  const resolved = path.resolve(file);
  if (!resolved.startsWith(path.resolve(root) + path.sep) || !fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    return send(res, 404, { error: 'not found' });
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(resolved).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(resolved).pipe(res);
}

export function startServer({ port = 7788, host = '127.0.0.1' } = {}) {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const hostHeader = (req.headers.host || '').split(':')[0];
      if (!['127.0.0.1', 'localhost', '[::1]'].includes(hostHeader)) return send(res, 403, { error: 'forbidden host' });

      if (url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && req.headers['x-promptwright'] !== '1') return send(res, 403, { error: 'missing header' });
        return await api(req, res, url);
      }
      if (url.pathname.startsWith('/files/')) {
        return serveFile(res, path.join(RUNS_DIR, decodeURIComponent(url.pathname.slice('/files/'.length))), RUNS_DIR);
      }
      const uiDir = path.join(ROOT, 'ui');
      return serveFile(res, path.join(uiDir, url.pathname === '/' ? 'index.html' : url.pathname), uiDir);
    } catch (err) {
      return send(res, 500, { error: err.message });
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve({ server, url: `http://${host}:${server.address().port}` }));
  });
}

async function api(req, res, url) {
  const route = `${req.method} ${url.pathname}`;
  switch (route) {
    case 'GET /api/status': {
      const s = await engine.status();
      const targets = await engine.listTargets();
      const keys = Object.fromEntries(Object.keys(KEY_ENV).map((k) => [k, keySource(k)]));
      const settings = Object.fromEntries(SETTING_NAMES.map((n) => [n, loadConfig().settings[n] ?? '']));
      return send(res, 200, { ...s, targets, keys, settings });
    }
    case 'GET /api/profiles':
      return send(res, 200, listProfiles().map((p) => ({ id: p.id, name: p.name, kind: p.kind, vendor: p.vendor, verified: Boolean(p.verified), last_checked: p.last_checked })));
    case 'GET /api/profile': {
      const p = getProfile(url.searchParams.get('id') || '');
      return p ? send(res, 200, { id: p.id, yaml: profileForPrompt(p), sources: p.sources || [] }) : send(res, 404, { error: 'no such profile' });
    }
    case 'GET /api/runs':
      return send(res, 200, engine.listRuns(40));
    case 'POST /api/translate': {
      const b = await readBody(req);
      let target = b.target;
      if (!target || target === 'auto') target = (await engine.route(b.request, { kind: b.kind, llm: await (await import('./llm/index.js')).getLLM() })).target;
      return send(res, 200, await engine.translate(b.request, { target }));
    }
    case 'POST /api/run': {
      const b = await readBody(req);
      res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' });
      const ctrl = new AbortController();
      res.on('close', () => ctrl.abort());
      await engine.run(b.request || '', {
        target: b.target,
        kind: b.kind,
        retries: b.retries,
        check: b.check,
        translation: b.translation,
        signal: ctrl.signal,
        onEvent: (e) => {
          if (!res.writableEnded) res.write(`${JSON.stringify(e)}\n`);
        },
      });
      return res.end();
    }
    case 'POST /api/feedback': {
      const b = await readBody(req);
      return send(res, 200, await engine.feedback(b.runId, { rating: b.rating, note: b.note, attempt: b.attempt }));
    }
    case 'POST /api/config': {
      const b = await readBody(req);
      if (b.keys) setKeys(b.keys);
      if (b.settings) setSettings(Object.fromEntries(Object.entries(b.settings).filter(([k]) => SETTING_NAMES.includes(k))));
      loadProfiles({ reload: true });
      return send(res, 200, { ok: true });
    }
    default:
      return send(res, 404, { error: 'unknown endpoint' });
  }
}
