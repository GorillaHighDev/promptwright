// Mock servers for tests and demos: a fake Ollama (language model) and a fake
// SD WebUI (generator). No network, no credits.
import http from 'node:http';
import zlib from 'node:zlib';

// A small solid-colour PNG, built at runtime.
export function png(w = 64, h = 64, rgb = [91, 91, 214]) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = y * (w * 3 + 1) + 1 + x * 3;
      const shade = (x + y) / (w + h);
      raw[o] = Math.round(rgb[0] * (0.6 + 0.4 * shade));
      raw[o + 1] = Math.round(rgb[1] * (0.6 + 0.4 * shade));
      raw[o + 2] = Math.round(rgb[2] * (0.6 + 0.4 * shade));
    }
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Starts both mocks on random ports. `checkScores` are the scores the fake
 * checker gives, in order (default: first attempt fails, second passes).
 */
export async function startMocks({ checkScores = [5, 9] } = {}) {
  const log = { chats: [], txt2img: [] };
  let checks = 0;
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const json = body ? JSON.parse(body) : {};
    const send = (o) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(o));
    };
    if (req.url === '/api/tags') return send({ models: [{ name: 'mock-model' }] });
    if (req.url === '/api/chat') {
      log.chats.push(json);
      const system = json.messages[0].content;
      let out;
      if (system.includes('quality check')) {
        const score = checkScores[Math.min(checks, checkScores.length - 1)];
        checks += 1;
        out = score >= 8
          ? { score, matches: ['fox', 'snow', 'dawn light'], issues: [], fix: '' }
          : { score, matches: ['fox'], issues: ['the snow is missing'], fix: 'Say "deep fresh snow covering the ground" early in the prompt.' };
      } else if (system.includes('choose which generator')) {
        out = { target: 'a1111:sdxl_base.safetensors', reason: 'only local model' };
      } else {
        const user = json.messages[1].content;
        const retry = user.includes('previous attempt');
        out = {
          brief: { subject: 'red fox', action: 'standing', setting: 'snowy field', style: 'photo', mood: 'calm', lighting: 'dawn', camera: '', composition: '', text_in_image: '', colors: 'red, white', motion: '', audio: '', must_include: 'fox, snow', must_avoid: '' },
          prompt: retry ? 'red fox, deep fresh snow covering the ground, dawn light, photo' : 'red fox, snowy field, dawn light, photo',
          negative_prompt: 'blurry, extra legs',
          params: [{ name: 'aspect_ratio', value: '16:9' }, { name: 'steps', value: '20' }],
          assumptions: ['photographic style'],
          notes: retry ? 'Moved the snow earlier.' : 'Tag style for SDXL.',
        };
      }
      return send({ message: { role: 'assistant', content: JSON.stringify(out) } });
    }
    if (req.url === '/sdapi/v1/sd-models') return send([{ title: 'sdxl_base.safetensors', model_name: 'sdxl_base' }]);
    if (req.url === '/sdapi/v1/txt2img') {
      log.txt2img.push(json);
      const colour = log.txt2img.length % 2 ? [214, 91, 60] : [91, 91, 214];
      return send({ images: [png(96, 64, colour).toString('base64')], info: '{}' });
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  return { url, log, close: () => server.close() };
}
