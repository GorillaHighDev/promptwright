// Turns a failed HTTP answer from a generator or language model into a sentence a
// person can act on, instead of a raw JSON dump.

const SERVICES = [
  [/generativelanguage\.googleapis\.com/, 'Google Gemini'],
  [/fal\.(run|ai|media)/, 'fal.ai'],
  [/replicate\.com/, 'Replicate'],
  [/openai\.com/, 'OpenAI'],
  [/anthropic\.com/, 'Anthropic'],
];

function serviceName(host) {
  for (const [re, name] of SERVICES) if (re.test(host)) return name;
  return host;
}

/** The most specific message a service put in its error body. */
export function errorDetail(text) {
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    return String(text || '').trim().slice(0, 300);
  }
  const d = json?.error?.message || json?.detail || json?.message || json?.error || json?.title || text;
  return (typeof d === 'string' ? d : JSON.stringify(d)).trim().slice(0, 300);
}

/** What the status means for the person running promptwright. */
function advice(status, detail) {
  if (status === 401 || status === 403) return 'the key was refused; check it in Settings';
  if (status === 402 || /credit|billing|prepay|insufficient|balance|payment/i.test(detail)) return 'the account is out of credits or needs billing set up';
  if (status === 429) return 'too many requests or quota reached; wait a moment and try again';
  if (status === 404) return 'that model or endpoint was not found; it may be retired or not available to this key';
  if (status >= 500) return 'the service had a problem on its side; try again shortly';
  return '';
}

export function httpError(url, status, text) {
  let host = url;
  try {
    host = new URL(url).host;
  } catch {
    /* keep as given */
  }
  const detail = errorDetail(text);
  const hint = advice(status, detail);
  const err = new Error(`${serviceName(host)} (${status}): ${hint ? `${hint}. ` : ''}${detail}`.trim());
  err.status = status;
  err.detail = detail;
  return err;
}
