const $ = (s, el = document) => el.querySelector(s);
const H = { 'content-type': 'application/json', 'x-promptwright': '1' };

const state = { status: null, kind: '', translation: null, translatedFor: null, runId: null, busy: false, scores: [] };

// Keys, grouped where they show up in Settings. Gemini makes images and video and can also write prompts.
const GEN_KEYS = { fal: 'fal.ai key', replicate: 'Replicate token', openai: 'OpenAI key', gemini: 'Google Gemini key' };
const LLM_KEYS = { anthropic: 'Anthropic key' };
const KEY_LABELS = { ...GEN_KEYS, ...LLM_KEYS };
// Which Settings field each status chip opens.
const CHIP_FIELD = { fal: 'key_fal', replicate: 'key_replicate', openai: 'key_openai', gemini: 'key_gemini', comfyui: 'comfyui_url', a1111: 'a1111_url' };

async function api(path, body) {
  const res = await fetch(path, body ? { method: 'POST', headers: H, body: JSON.stringify(body) } : {});
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined) e.append(kid.nodeType ? kid : String(kid));
  return e;
}

function hint(msg, err = false) {
  const h = $('#hint');
  h.textContent = msg || '';
  h.classList.toggle('err', err);
}

// ------------------------------------------------------------ status & targets
async function loadStatus() {
  const s = await api('/api/status');
  state.status = s;
  const chips = $('#chips');
  chips.replaceChildren();
  // Only what is connected; the rest lives in Settings, so the bar stays quiet.
  const connected = s.connectors.filter((c) => c.id !== 'copy' && c.available);
  if (!connected.length) chips.append(el('button', { type: 'button', class: 'chip warn', title: 'Click to connect a generator', onclick: () => openSettings('key_gemini') }, 'No generator connected'));
  for (const c of connected) {
    const tip = c.available ? `${c.label}: ${c.detail || 'connected'}` : `${c.label}: ${c.detail || 'not connected'}. Click to set it up.`;
    chips.append(el('button', { type: 'button', class: `chip ${c.available ? 'on' : ''}`, title: tip, onclick: () => openSettings(CHIP_FIELD[c.id]) }, c.label.replace(' (local)', '')));
  }
  chips.append(el('button', {
    type: 'button',
    class: `chip writer ${s.llm ? 'on' : 'warn'}`,
    title: s.llm ? `${s.llm.model} writes your prompts and checks the results. Click to change.` : 'No model to write prompts yet. Click to add a key.',
    onclick: () => openSettings('llm'),
  }, s.llm ? `Writer · ${s.llm.model}` : 'Add a writer model'));
  fillTargets();
  renderSubline();
  renderSetup();
}

// The line under the title: what will write the prompt and where it can generate.
function renderSubline() {
  const s = state.status;
  const live = s.targets.filter((t) => !t.copyOnly);
  const where = [...new Set(live.map((t) => t.connectorLabel))];
  const sub = $('#subline');
  sub.replaceChildren();
  if (!s.llm) {
    sub.append('No writer model yet. ', el('button', { type: 'button', class: 'link', onclick: () => openSettings('llm') }, 'Add an Anthropic, OpenAI or Gemini key'), ' to have prompts written for you.');
    return;
  }
  sub.append('Written by ', el('strong', {}, s.llm.model), ' · ');
  if (live.length) sub.append(el('strong', {}, `${live.length} ${live.length === 1 ? 'generator' : 'generators'}`), ` ready on ${where.join(', ')}`);
  else sub.append('no generator connected, so you get prompts to paste');
}

// First run without a generator: offer the ways to connect one, where results will appear.
function renderSetup() {
  const live = state.status.targets.filter((t) => !t.copyOnly).length;
  const copy = state.status.targets.filter((t) => t.copyOnly).length;
  $('#emptyFoot').textContent = live
    ? `${live} connected ${live === 1 ? 'model' : 'models'}, plus ${copy} more as prompts to copy and paste.`
    : `${copy} generators available as prompts to copy and paste.`;
  $('#connectMore').hidden = !live;
  $('#setup').hidden = Boolean(live);
  if (live) return;
  const box = $('#setupActions');
  box.replaceChildren(
    ...[['key_gemini', 'Add a Gemini key'], ['key_fal', 'Add a fal.ai key'], ['key_replicate', 'Add a Replicate token'], ['key_openai', 'Add an OpenAI key'], ['comfyui_url', 'Use ComfyUI']]
      .map(([field, label]) => el('button', { type: 'button', class: 'secondary small', onclick: () => openSettings(field) }, label)),
  );
}

for (const b of document.querySelectorAll('.example')) {
  b.addEventListener('click', () => {
    $('#request').value = b.firstElementChild.textContent;
    const seg = $(`#kindSeg [data-kind="${b.dataset.kind}"]`);
    if (seg) seg.click();
    $('#request').focus();
  });
}

function fillTargets() {
  const sel = $('#target');
  const keep = sel.value;
  sel.replaceChildren(el('option', { value: 'auto' }, 'Auto: choose the best one for me'));
  const groups = new Map();
  for (const t of state.status.targets) {
    if (state.kind && t.kind !== state.kind) continue;
    const g = t.copyOnly ? 'Prompt only, to copy and paste' : t.connectorLabel;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(t);
  }
  const byKindThenName = (a, b) => (a.kind === b.kind ? 0 : a.kind === 'image' ? -1 : 1) || a.name.localeCompare(b.name, undefined, { numeric: true });
  for (const [label, list] of groups) {
    const og = el('optgroup', { label });
    for (const t of list.sort(byKindThenName)) {
      og.append(el('option', { value: t.id, title: t.model }, `${t.name}${!state.kind && t.kind === 'video' ? ' · video' : ''}`));
    }
    sel.append(og);
  }
  if ([...sel.options].some((o) => o.value === keep)) sel.value = keep;
}

$('#kindSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  for (const x of $('#kindSeg').children) x.setAttribute('aria-checked', String(x === b));
  state.kind = b.dataset.kind;
  fillTargets();
});

// ------------------------------------------------------------ translation panel
function showTranslation(t) {
  state.translation = t;
  state.translatedFor = { request: $('#request').value.trim(), target: t.target };
  const target = state.status?.targets.find((x) => x.id === t.target);
  const tt = $('#trTarget');
  tt.replaceChildren(target ? target.name : t.target, el('span', { class: `badge ${t.verified ? 'ok' : 'unv'}`, title: t.verified ? 'Profile tested' : 'Profile from docs, not yet tested' }, t.verified ? 'verified profile' : 'unverified profile'));
  $('#trPrompt').value = t.prompt || '';
  $('#trNeg').value = t.negative_prompt || '';
  $('#negWrap').hidden = !t.negative_prompt;
  const params = $('#trParams');
  params.replaceChildren();
  for (const [k, v] of Object.entries(t.params || {})) addParamRow(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
  const ul = $('#trAssume');
  ul.replaceChildren(...(t.assumptions || []).map((a) => el('li', {}, a)));
  $('#assumeWrap').hidden = !(t.assumptions || []).length;
  $('#trNotes').textContent = t.notes || '';
  $('#translation').hidden = false;
  $('#layout').classList.remove('first-run');
}

function addParamRow(k = '', v = '') {
  const row = el('div', { class: 'param' },
    el('input', { value: k, placeholder: 'name', 'aria-label': 'Setting name' }),
    el('input', { value: v, placeholder: 'value', 'aria-label': 'Setting value' }),
    el('button', { type: 'button', 'aria-label': 'Remove setting', onclick: () => row.remove() }, '×'));
  $('#trParams').append(row);
}
$('#addParam').addEventListener('click', () => addParamRow());

function editedTranslation() {
  const params = {};
  for (const row of $('#trParams').children) {
    const [k, v] = row.querySelectorAll('input');
    if (k.value.trim()) params[k.value.trim()] = v.value.trim();
  }
  return { ...state.translation, prompt: $('#trPrompt').value.trim(), negative_prompt: $('#trNeg').value.trim(), params };
}

$('#copyBtn').addEventListener('click', async () => {
  const t = editedTranslation();
  const extra = Object.entries(t.params).map(([k, v]) => `${k}: ${v}`).join('\n');
  await navigator.clipboard.writeText([t.prompt, t.negative_prompt && `Negative: ${t.negative_prompt}`, extra].filter(Boolean).join('\n\n'));
  $('#copyBtn').textContent = 'Copied';
  setTimeout(() => ($('#copyBtn').textContent = 'Copy'), 1400);
});

// ------------------------------------------------------------ actions
function setBusy(b) {
  state.busy = b;
  $('#translateBtn').disabled = b;
  $('#generateBtn').disabled = b;
}

$('#translateBtn').addEventListener('click', async () => {
  const request = $('#request').value.trim();
  if (!request) return $('#request').focus();
  setBusy(true);
  hint('Writing the prompt…');
  try {
    const t = await api('/api/translate', { request, target: $('#target').value, kind: state.kind || undefined });
    if (t.needsHost) throw new Error('No language model is set up to write prompts. Add one in Settings.');
    showTranslation(t);
    hint('Edit anything you like, then Generate.');
  } catch (err) {
    hint(err.message, true);
  } finally {
    setBusy(false);
  }
});

$('#generateBtn').addEventListener('click', generate);
$('#request').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) generate();
});

async function generate() {
  const request = $('#request').value.trim();
  if (!request) return $('#request').focus();
  const target = $('#target').value;
  const reuse = state.translation && state.translatedFor?.request === request && (target === 'auto' || target === state.translation.target);
  const body = {
    request,
    target: reuse ? state.translation.target : target,
    kind: state.kind || undefined,
    retries: Number($('#retries').value),
    check: $('#checkResult').checked,
    translation: reuse ? editedTranslation() : undefined,
  };
  setBusy(true);
  hint('');
  $('#empty').hidden = true;
  $('#layout').classList.remove('first-run');
  $('#gallery').replaceChildren();
  state.scores = [];
  renderTrack();
  const log = $('#logList');
  log.replaceChildren();
  $('#log').hidden = false;
  $('#logTitle').textContent = 'Working…';
  $('#logDetails').hidden = false;
  $('#logDetails').open = true;
  $('#logToggle').textContent = 'Steps';
  try {
    const res = await fetch('/api/run', { method: 'POST', headers: H, body: JSON.stringify(body) });
    if (!res.ok || !res.body) throw new Error(`Run failed (${res.status})`);
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (line) onEvent(JSON.parse(line));
      }
    }
  } catch (err) {
    logLine(err.message, 'error');
    $('#logTitle').textContent = 'Stopped';
    $('#logDetails').open = true;
  } finally {
    setBusy(false);
    for (const li of log.querySelectorAll('.active')) li.className = 'done';
  }
}

function logLine(text, cls = 'active') {
  const log = $('#logList');
  for (const li of log.querySelectorAll('.active')) li.className = 'done';
  const li = el('li', { class: cls }, text);
  log.append(li);
  return li;
}

let progressLine = null;
function onEvent(e) {
  state.runId = e.runId;
  switch (e.type) {
    case 'status':
      progressLine = logLine(e.message);
      break;
    case 'progress':
      if (progressLine) progressLine.textContent = `${progressLine.textContent.split(' · ')[0]} · ${e.message}`;
      break;
    case 'routed': {
      const t = state.status.targets.find((x) => x.id === e.target);
      logLine(`Chose ${t ? t.name : e.target}${e.reason ? ` - ${e.reason}` : ''}`, 'done');
      break;
    }
    case 'translated':
      showTranslation(e.translation);
      break;
    case 'generated':
      addAttempt(e.attempt, e.files);
      break;
    case 'copy':
      addCopy(e.input);
      break;
    case 'checked':
      setVerdict(e.attempt, e.verdict);
      break;
    case 'error':
      logLine(e.message, 'error');
      $('#logTitle').textContent = 'Stopped';
      $('#logDetails').open = true;
      break;
    case 'done': {
      const r = e.run;
      const msg = outcomeText(r);
      // Fold the steps away once finished; the title carries the outcome.
      $('#logTitle').textContent = msg;
      const steps = $('#logList').children.length;
      $('#logToggle').textContent = `Show the ${steps} steps`;
      $('#logDetails').open = r.status === 'error';
      markBest(r);
      break;
    }
  }
}

function outcomeText(r) {
  const tries = (r.attempts || []).length;
  const closest = tries > 1 ? `Done. The closest of ${tries} attempts is highlighted; its notes say what still differs.` : 'Done. The notes under the result say what still differs. Raise Retries to let it try again.';
  return { passed: 'Done. It matches your request.', 'best-effort': closest, done: 'Done.', copy: 'Prompt ready to paste.', error: 'Stopped' }[r.status] || 'Done.';
}

const STATUS_WORDS = { passed: 'Matched', 'best-effort': 'Closest attempt', error: 'Failed', copy: 'Prompt only', done: 'Done', running: 'Unfinished' };
function targetName(id) {
  return state.status?.targets.find((t) => t.id === id)?.name || (id || '').split(':').pop();
}

// Reopen a past run from History: its request, the prompt it last used, and every attempt with its score.
function openRun(r) {
  $('#request').value = r.request;
  state.runId = r.id;
  const target = state.status?.targets.find((t) => t.id === r.target);
  if (target && [...$('#target').options].some((o) => o.value === r.target)) $('#target').value = r.target;
  const last = r.attempts?.at(-1);
  if (last) showTranslation({ target: r.target, prompt: last.prompt, negative_prompt: last.negative_prompt, params: last.params, assumptions: [], notes: '', verified: target?.verified });
  $('#empty').hidden = true;
  $('#layout').classList.remove('first-run');
  $('#gallery').replaceChildren();
  state.scores = [];
  for (const a of r.attempts || []) {
    if (!a.files?.length) continue;
    addAttempt(a.attempt, a.files);
    const card = attemptCard(a.attempt);
    if (card) $('.sent pre', card).textContent = a.prompt || '';
    if (a.verdict) setVerdict(a.attempt, a.verdict);
  }
  renderTrack();
  $('#log').hidden = false;
  $('#logList').replaceChildren();
  $('#logDetails').hidden = true;
  $('#logTitle').textContent = `${outcomeText(r)} From ${new Date(r.created).toLocaleString()}.`;
  markBest(r);
}

function attemptCard(n) {
  return $(`#gallery [data-attempt="${n}"]`);
}

function addAttempt(n, files) {
  const node = $('#attemptTpl').content.firstElementChild.cloneNode(true);
  node.dataset.attempt = n;
  const media = $('.media', node);
  for (const f of files) {
    const src = `/files/${f.file.split(/[\\/]/).map(encodeURIComponent).join('/')}`;
    media.append(f.mime.startsWith('video/') ? el('video', { src, controls: true, loop: true, playsinline: true, muted: true, autoplay: true }) : el('img', { src, alt: `Attempt ${n}`, loading: 'lazy' }));
  }
  $('.attempt-n', node).textContent = `Attempt ${n}`;
  $('.sent pre', node).textContent = $('#trPrompt').value;
  wireRating(node, n);
  $('#gallery').prepend(node);
}

function addCopy(input) {
  const node = $('#attemptTpl').content.firstElementChild.cloneNode(true);
  node.dataset.attempt = 1;
  const { prompt, ...rest } = input;
  const extra = Object.entries(rest).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join('\n');
  $('.media', node).append(el('div', { class: 'copybox' }, el('pre', {}, [prompt, extra].filter(Boolean).join('\n\n'))));
  $('.attempt-n', node).textContent = 'Paste into the generator';
  $('.sent', node).remove();
  wireRating(node, 1);
  $('#gallery').prepend(node);
}

function setVerdict(n, v) {
  const card = attemptCard(n);
  if (!card) return;
  const score = $('.score', card);
  if (v.skipped) {
    score.textContent = 'Not checked';
    score.className = 'score skip';
    score.title = v.skipped;
    return;
  }
  state.scores.push({ attempt: n, score: v.score, pass: v.pass });
  renderTrack();
  const word = v.pass ? 'matches' : v.score >= 6 ? 'close' : 'missed';
  score.textContent = `${v.score}/10 · ${word}`;
  score.className = `score ${v.pass ? 'pass' : v.score >= 6 ? 'near' : 'fail'}`;
  score.title = v.pass ? 'The checker found it matches your request.' : 'What the checker found different is listed below.';
  $('.issues', card).replaceChildren(...(v.issues || []).map((i) => el('li', {}, i)));
}

// The score track: one bar per checked attempt on a 0-10 scale, with the pass mark dashed across.
function renderTrack() {
  const track = $('#track');
  const passAt = Number(state.status?.settings?.pass_score) || 8;
  const H = 32;
  track.replaceChildren(
    el('div', { class: 'pass', style: `bottom: ${(passAt / 10) * H}px` }, el('span', {}, `pass ${passAt}`)),
    ...state.scores.map((s) => el('div', { class: `bar ${s.pass ? '' : 'miss'}`, style: `height: ${Math.max(2, (s.score / 10) * H)}px`, title: `Attempt ${s.attempt}: ${s.score}/10` })),
    el('span', { class: 'track-label' }, state.scores.map((s) => s.score).join(' → ')),
  );
  track.hidden = !state.scores.length;
}

function markBest(run) {
  let best = null;
  for (const a of run.attempts || []) if (!best || (a.verdict?.score ?? -1) >= (best.verdict?.score ?? -1)) best = a;
  if (best && run.attempts.length > 1) {
    const card = attemptCard(best.attempt);
    card?.classList.add('best');
    if (card) $('.attempt-n', card).textContent = `Attempt ${best.attempt} · best`;
  }
}

function wireRating(node, attempt) {
  const note = $('.note', node);
  const send = $('.send', node);
  let rating = null;
  const save = async () => {
    try {
      await api('/api/feedback', { runId: state.runId, rating, note: note.value.trim() || undefined, attempt });
      send.hidden = true;
      note.placeholder = note.value ? 'Saved - used next time' : 'Thanks';
    } catch (err) {
      hint(err.message, true);
    }
  };
  for (const b of node.querySelectorAll('.icon')) {
    b.addEventListener('click', () => {
      rating = b.classList.contains('up') ? 'up' : 'down';
      for (const x of node.querySelectorAll('.icon')) x.setAttribute('aria-pressed', String(x === b));
      send.hidden = false;
      if (!note.value) note.focus();
      save();
    });
  }
  note.addEventListener('input', () => (send.hidden = !rating));
  note.addEventListener('keydown', (e) => e.key === 'Enter' && rating && save());
  send.addEventListener('click', save);
}

// ------------------------------------------------------------ settings
function keyRows(container, labels) {
  container.replaceChildren();
  for (const [k, label] of Object.entries(labels)) {
    const src = state.status.keys[k];
    container.append(el('label', { class: 'keyrow' },
      el('span', { class: 'keyname' }, label, src ? el('span', { class: 'src' }, `connected · ${src}`) : null),
      el('input', { name: `key_${k}`, type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: src ? 'Leave blank to keep' : 'Paste key' })));
  }
}

// Appearance: light by default; stored in this browser only.
function applyTheme(choice) {
  const dark = choice === 'dark' || (choice === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
$('#themeSelect').addEventListener('change', (e) => {
  localStorage.setItem('pw-theme', e.target.value);
  applyTheme(e.target.value);
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme(localStorage.getItem('pw-theme') || 'light'));

function openSettings(focusName) {
  const s = state.status;
  if (!s) return;
  $('#themeSelect').value = localStorage.getItem('pw-theme') || 'light';
  keyRows($('#keyFields'), GEN_KEYS);
  keyRows($('#llmKeyFields'), LLM_KEYS);
  const form = $('#settingsForm');
  for (const [k, v] of Object.entries(s.settings)) if (form.elements[k]) form.elements[k].value = v ?? '';
  $('#settings').showModal();
  const field = focusName && form.elements[focusName];
  if (field) {
    field.scrollIntoView({ block: 'center' });
    field.focus({ preventScroll: true });
  }
}
$('#settingsBtn').addEventListener('click', () => openSettings());
$('#connectMore').addEventListener('click', () => openSettings('key_fal'));

$('#settings').addEventListener('close', async () => {
  if ($('#settings').returnValue !== 'save') return;
  const form = $('#settingsForm');
  const keys = {};
  for (const k of Object.keys(KEY_LABELS)) {
    const v = form.elements[`key_${k}`].value.trim();
    if (v) keys[k] = v;
  }
  const settings = {};
  for (const name of Object.keys(state.status.settings)) if (form.elements[name]) settings[name] = form.elements[name].value.trim();
  try {
    await api('/api/config', { keys, settings });
    await loadStatus();
    hint('Settings saved.');
  } catch (err) {
    hint(err.message, true);
  }
});

// ------------------------------------------------------------ history
$('#historyBtn').addEventListener('click', async () => {
  const list = $('#historyList');
  list.replaceChildren(el('p', { class: 'muted' }, 'Loading…'));
  $('#history').showModal();
  const runs = await api('/api/runs').catch(() => []);
  list.replaceChildren();
  if (!runs.length) list.append(el('p', { class: 'muted' }, 'No runs yet.'));
  for (const r of runs) {
    const f = r.attempts?.at(-1)?.files?.find((x) => x.mime?.startsWith('image/'));
    const thumb = f ? el('img', { src: `/files/${f.file.split(/[\\/]/).map(encodeURIComponent).join('/')}`, alt: '' }) : el('div', { class: 'ph' });
    list.append(el('button', {
      class: 'hist', type: 'button',
      onclick: () => {
        $('#history').close();
        openRun(r);
      },
    }, thumb, el('div', {}, el('div', { class: 't' }, r.request), el('div', { class: 'm' }, [targetName(r.target), STATUS_WORDS[r.status] || r.status, new Date(r.created).toLocaleString()].filter(Boolean).join(' · ')))));
  }
});

loadStatus().catch((err) => hint(`Could not reach promptwright: ${err.message}`, true));
