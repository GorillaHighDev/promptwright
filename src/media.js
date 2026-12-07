// Saving generated files and preparing them for the visual check.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const EXT = {
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif',
  'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov',
};

export function mimeFromName(name = '') {
  const ext = path.extname(String(name).split('?')[0]).toLowerCase();
  return Object.keys(EXT).find((m) => EXT[m] === ext) || (ext === '.jpeg' ? 'image/jpeg' : null);
}

function sniff(buf) {
  if (buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  if (buf.subarray(0, 3).toString() === 'GIF') return 'image/gif';
  if (buf.subarray(4, 8).toString() === 'ftyp') return 'video/mp4';
  if (buf.subarray(0, 4).toString('hex') === '1a45dfa3') return 'video/webm';
  return null;
}

/**
 * Saves connector outputs ({url} | {data: Buffer|base64, mime}) into dir.
 * Returns [{file, url, mime}].
 */
export async function saveOutputs(outputs, dir, prefix = 'out') {
  fs.mkdirSync(dir, { recursive: true });
  const saved = [];
  let i = 0;
  for (const o of outputs) {
    i += 1;
    let buf;
    let mime = o.mime || null;
    if (o.data) {
      buf = Buffer.isBuffer(o.data) ? o.data : Buffer.from(o.data, 'base64');
    } else if (o.url) {
      const res = await fetch(o.url);
      if (!res.ok) throw new Error(`Could not download the result (${res.status}).`);
      buf = Buffer.from(await res.arrayBuffer());
      mime ||= res.headers.get('content-type')?.split(';')[0] || mimeFromName(o.url);
    } else continue;
    mime = sniff(buf) || mime || 'application/octet-stream';
    const file = path.join(dir, `${prefix}-${i}${EXT[mime] || '.bin'}`);
    fs.writeFileSync(file, buf);
    saved.push({ file, url: o.url || null, mime });
  }
  return saved;
}

let ffmpegChecked = null;
export function hasFfmpeg() {
  if (ffmpegChecked === null) {
    ffmpegChecked = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
  }
  return ffmpegChecked;
}

const MAX_IMAGE_BYTES = 4.5 * 1024 * 1024;

/**
 * Images the checker can look at: stills as they are (shrunk if too big), and
 * for videos up to 4 frames spread across the clip. Needs ffmpeg for videos
 * and oversized stills; without it those are skipped and the reason returned.
 */
export function framesForCheck(saved, workDir) {
  const images = [];
  const skipped = [];
  for (const s of saved) {
    if (s.mime.startsWith('image/')) {
      const size = fs.statSync(s.file).size;
      if (size <= MAX_IMAGE_BYTES && s.mime !== 'image/gif') {
        images.push({ mime: s.mime, data: fs.readFileSync(s.file).toString('base64') });
      } else if (hasFfmpeg()) {
        const out = path.join(workDir, `${path.basename(s.file)}.check.jpg`);
        spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', s.file, '-vf', 'scale=1280:-2', '-frames:v', '1', out]);
        if (fs.existsSync(out)) images.push({ mime: 'image/jpeg', data: fs.readFileSync(out).toString('base64') });
      } else skipped.push(`${path.basename(s.file)} is too large to check without ffmpeg`);
    } else if (s.mime.startsWith('video/')) {
      if (!hasFfmpeg()) {
        skipped.push('videos need ffmpeg on PATH to be checked');
        continue;
      }
      const pattern = path.join(workDir, `${path.basename(s.file)}.frame-%02d.jpg`);
      // Duration first, so 4 frames spread across the whole clip.
      const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', s.file], { encoding: 'utf8' });
      const dur = parseFloat(probe.stdout) || 5;
      spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', s.file, '-vf', `fps=${(4 / dur).toFixed(3)},scale=768:-2`, '-frames:v', '4', pattern]);
      for (let k = 1; k <= 4; k++) {
        const f = pattern.replace('%02d', String(k).padStart(2, '0'));
        if (fs.existsSync(f)) images.push({ mime: 'image/jpeg', data: fs.readFileSync(f).toString('base64') });
      }
    }
  }
  return { images, skipped };
}

/** Finds media URLs anywhere in a platform's JSON response. */
export function collectMedia(obj, found = [], seen = new Set()) {
  if (!obj || typeof obj !== 'object' || seen.has(obj)) return found;
  seen.add(obj);
  if (typeof obj.url === 'string' && /^https?:/.test(obj.url)) {
    const mime = obj.content_type || mimeFromName(obj.url);
    if (!mime || /^(image|video)\//.test(mime)) found.push({ url: obj.url, mime });
  }
  for (const v of Object.values(obj)) {
    if (typeof v === 'string' && /^https?:\/\/\S+\.(png|jpe?g|webp|gif|mp4|webm|mov)(\?\S*)?$/i.test(v)) {
      if (!found.some((f) => f.url === v)) found.push({ url: v, mime: mimeFromName(v) });
    } else if (v && typeof v === 'object') collectMedia(v, found, seen);
  }
  return found;
}
