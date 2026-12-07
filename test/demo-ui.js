// Opens the UI against the mock generator and mock language model, with a
// throwaway home folder: try the whole flow with no keys and no credits.
//   node test/demo-ui.js [port]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startMocks } from './mock.js';

const mocks = await startMocks({ checkScores: [6, 9] });
for (const k of ['FAL_KEY', 'FAL_API_KEY', 'REPLICATE_API_TOKEN', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY']) delete process.env[k];
process.env.PROMPTWRIGHT_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-demo-'));
process.env.PROMPTWRIGHT_LLM = 'ollama';
process.env.PROMPTWRIGHT_OLLAMA_URL = mocks.url;
process.env.PROMPTWRIGHT_A1111_URL = mocks.url;
process.env.PROMPTWRIGHT_COMFYUI_URL = 'http://127.0.0.1:9';

const { startServer } = await import('../src/server.js');
const { url } = await startServer({ port: Number(process.argv[2] || 7789) });
console.log(`promptwright demo (mock generator + mock model): ${url}`);
