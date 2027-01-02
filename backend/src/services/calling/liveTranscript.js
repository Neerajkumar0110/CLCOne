// Live call transcript in Hindi (2026-12-31).
//
// When a call connects, Plivo is asked (Audio Stream API) to stream the
// customer leg's audio to us over a WebSocket — both tracks: "inbound" is
// what the customer says, "outbound" is what the customer hears (the agent).
// Each track goes to an OpenAI realtime transcription session (g711 µ-law is
// accepted as-is, no re-encoding), every finished sentence is translated to
// Hindi (Devanagari) and pushed to the agent's call screen as
// `call:transcript`. When the stream stops the whole transcript is saved on
// the CallRecord (liveTranscript).
//
// Off unless OPENAI_API_KEY is a real key. LIVE_TRANSCRIPT=0 turns it off.
// The WebSocket path reuses /api/cloud-call/voice-stream, which nginx on the
// VPS already proxies with Upgrade headers.

const crypto = require('crypto');
const mongoose = require('mongoose');

const WS_PATH = '/api/cloud-call/voice-stream';
const OPENAI_RT = process.env.LIVE_TRANSCRIPT_RT_URL || 'wss://api.openai.com/v1/realtime?intent=transcription';
const OPENAI_CHAT = process.env.LIVE_TRANSCRIPT_CHAT_URL || 'https://api.openai.com/v1/chat/completions';
const STT_MODEL = () => process.env.LIVE_TRANSCRIPT_MODEL || 'gpt-4o-mini-transcribe';
const TR_MODEL = () => process.env.LIVE_TRANSCRIPT_TRANSLATE_MODEL || 'gpt-4o-mini';
const STT_PROMPT =
  'Phone sales call in India about IT courses, internships, AI, data science, fees and batches. Speakers mix Hindi, English and other Indian languages.';

const key = () => String(process.env.OPENAI_API_KEY || '').trim();
const realKey = (k) => k.length > 20 && !/^your/i.test(k) && !/x{6,}/i.test(k);
const dgKey = () => String(process.env.DEEPGRAM_API_KEY || '').trim();
const DG_URL = process.env.LIVE_TRANSCRIPT_DG_URL || 'wss://api.deepgram.com/v1/listen';
// Deepgram streams words WHILE the person speaks (~300 ms), so it is used
// whenever its key is set; OpenAI realtime only answers after a pause.
const useDeepgram = () => realKey(dgKey()) && process.env.LIVE_TRANSCRIPT_ENGINE !== 'openai';
function enabled() {
  if (process.env.LIVE_TRANSCRIPT === '0') return false;
  return realKey(key()) || realKey(dgKey());
}

const sign = (callId) =>
  crypto.createHmac('sha256', String(process.env.JWT_SECRET || 'clc')).update(`lt:${callId}`).digest('hex').slice(0, 32);

const started = new Map(); // crmCallId -> startedAt (no double start per call)
const sessions = new Map(); // crmCallId -> live session (for status / replay)

function emit(agentId, event, payload) {
  try {
    require('../../socket').emitCallToAgent(agentId, event, payload);
  } catch (_) {}
}

// ---------- start the Plivo stream ----------
async function startLiveTranscript(rec) {
  try {
    if (!rec || !rec._id || !rec.providerCallId || !enabled()) return;
    const id = String(rec._id);
    if (started.has(id)) return;
    started.set(id, Date.now());
    setTimeout(() => started.delete(id), 3 * 60 * 60 * 1000).unref?.();

    const { callingConfig } = require('../../config/calling');
    const p = callingConfig?.cloud?.plivo || {};
    // LIVE_TRANSCRIPT_PUBLIC_URL: laptop testing through a tunnel (ngrok)
    const base = (process.env.LIVE_TRANSCRIPT_PUBLIC_URL || p.publicBaseUrl || 'https://clcone.careerlabconsulting.com').replace(/\/+$/, '');
    if (!p.authId || !p.authToken) return;
    const wss = `${base.replace(/^http/, 'ws')}${WS_PATH}?c=${id}&k=${sign(id)}`;
    const body = new URLSearchParams({
      service_url: wss,
      bidirectional: 'false',
      audio_track: 'both',
      stream_timeout: '3600',
      content_type: 'audio/x-mulaw;rate=8000',
      extra_headers: `crmCallId=${id}`,
    });
    const r = await fetch(`${p.apiBase || 'https://api.plivo.com'}/v1/Account/${p.authId}/Call/${rec.providerCallId}/Stream/`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${p.authId}:${p.authToken}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body,
    });
    if (!r.ok) {
      const t = await r.text().catch(() => '');
      console.warn('[live-transcript] Plivo stream start failed', r.status, t.slice(0, 200));
      emit(rec.agent, 'call:transcript-status', { callId: id, state: 'error', reason: 'stream' });
      return;
    }
    emit(rec.agent, 'call:transcript-status', { callId: id, state: 'starting' });
  } catch (e) {
    console.warn('[live-transcript] start error', e.message);
  }
}

// ---------- helpers ----------
const isDevanagari = (s) => {
  const dev = (s.match(/[\u0900-\u097F]/g) || []).length;
  const lat = (s.match(/[A-Za-z]/g) || []).length;
  return dev > 0 && lat <= dev * 0.15;
};

async function toHindi(text) {
  const t = String(text || '').trim();
  if (!t) return '';
  if (isDevanagari(t)) return t;
  if (!realKey(key())) return '';
  try {
    const r = await fetch(OPENAI_CHAT, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: TR_MODEL(),
        temperature: 0,
        max_tokens: 400,
        messages: [
          {
            role: 'system',
            content:
              'Translate the line from a phone call into simple spoken Hindi written in Devanagari. Keep names, numbers, course names and money amounts as they are (course names may stay in English). If it is Hinglish or Hindi in Latin letters, write it in Devanagari. Reply with the Hindi text only.',
          },
          { role: 'user', content: t },
        ],
      }),
    });
    if (!r.ok) return '';
    const j = await r.json();
    return String(j?.choices?.[0]?.message?.content || '').trim();
  } catch (_) {
    return '';
  }
}

// 16-bit linear PCM → µ-law (only used if Plivo sends L16 instead of µ-law)
function linToMulaw(sample) {
  const BIAS = 0x84;
  const CLIP = 32635;
  let s = sample;
  const sign = (s >> 8) & 0x80;
  if (sign) s = -s;
  if (s > CLIP) s = CLIP;
  s += BIAS;
  let exp = 7;
  for (let mask = 0x4000; (s & mask) === 0 && exp > 0; exp--, mask >>= 1);
  const man = (s >> (exp + 3)) & 0x0f;
  return ~(sign | (exp << 4) | man) & 0xff;
}
function l16ToMulawB64(b64, bigEndian) {
  const buf = Buffer.from(b64, 'base64');
  const out = Buffer.alloc(buf.length >> 1);
  for (let i = 0, j = 0; i + 1 < buf.length; i += 2, j++) out[j] = linToMulaw(bigEndian ? buf.readInt16BE(i) : buf.readInt16LE(i));
  return out.toString('base64');
}

// ---------- one OpenAI realtime session per track ----------
// Deepgram nova-3: interim words while speaking + Hindi of the running
// sentence every few words, so the Hindi line grows with the speech.
function openDeepgram(session, track) {
  const WebSocket = require('ws');
  const who = track === 'outbound' ? 'agent' : 'customer';
  const qs = new URLSearchParams({
    model: process.env.LIVE_TRANSCRIPT_DG_MODEL || 'nova-3',
    language: process.env.LIVE_TRANSCRIPT_DG_LANG || 'multi',
    encoding: 'mulaw',
    sample_rate: '8000',
    channels: '1',
    interim_results: 'true',
    endpointing: '300',
    smart_format: 'true',
    punctuate: 'true',
  });
  const t = { ws: null, ready: false, queue: [], closed: false };
  let n = 0;
  let done = ''; // finalized words of the running sentence
  let cur = null; // the running line
  let trBusy = false;
  let trWords = 0;
  const words = (x) => (x.match(/\S+/g) || []).length;
  const liveHindi = (line) => {
    // translate the growing sentence every ~3 new words, one call at a time
    if (trBusy || line.final || words(line.text) - trWords < 3) return;
    trBusy = true;
    trWords = words(line.text);
    toHindi(line.text).then((hi) => {
      trBusy = false;
      if (!line.final && hi) {
        line.hi = hi;
        session.push(line);
      }
      if (!line.final) liveHindi(line);
    });
  };
  const ws = new WebSocket(`${DG_URL}?${qs}`, { headers: { Authorization: `Token ${dgKey()}` } });
  t.ws = ws;
  ws.on('open', () => {
    t.ready = true;
    for (const a of t.queue.splice(0)) ws.send(a);
    t.keep = setInterval(() => ws.readyState === 1 && ws.send(JSON.stringify({ type: 'KeepAlive' })), 8000);
  });
  ws.on('message', (raw) => {
    let e;
    try { e = JSON.parse(raw); } catch (_) { return; }
    if (e.type !== 'Results') return;
    const piece = String(e.channel?.alternatives?.[0]?.transcript || '').trim();
    if (!cur && !piece) return;
    if (!cur) {
      n += 1;
      cur = { id: `${track}-dg${n}`, who, text: '', hi: '', final: false, at: new Date() };
      trWords = 0;
    }
    if (e.is_final) done = (done + ' ' + piece).trim();
    cur.text = e.is_final ? done : (done + ' ' + piece).trim();
    if (e.is_final && e.speech_final) {
      const line = cur;
      cur = null;
      done = '';
      if (!line.text) {
        session.push({ ...line, final: true, drop: true });
        return;
      }
      line.final = true;
      session.push(line);
      toHindi(line.text).then((hi) => {
        line.hi = hi || line.hi || line.text;
        session.push(line);
      });
      return;
    }
    session.push(cur);
    liveHindi(cur);
  });
  ws.on('close', () => { t.ready = false; clearInterval(t.keep); });
  ws.on('error', (err) => console.warn('[live-transcript] deepgram ws', track, err.message));
  t.send = (b64) => {
    const buf = Buffer.from(b64, 'base64');
    if (t.ready && ws.readyState === 1) ws.send(buf);
    else if (t.queue.length < 400) t.queue.push(buf);
  };
  t.close = () => {
    t.closed = true;
    clearInterval(t.keep);
    try { if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'CloseStream' })); } catch (_) {}
    setTimeout(() => { try { ws.close(); } catch (_) {} }, 1500);
  };
  return t;
}

function openTrack(session, track) {
  if (useDeepgram()) return openDeepgram(session, track);
  const WebSocket = require('ws');
  const who = track === 'outbound' ? 'agent' : 'customer';
  const t = { ws: null, ready: false, queue: [], partial: new Map(), closed: false, fallbackTried: false };
  const connect = (beta) => {
    const headers = { Authorization: `Bearer ${key()}` };
    if (beta) headers['OpenAI-Beta'] = 'realtime=v1';
    const ws = new WebSocket(OPENAI_RT, { headers });
    t.ws = ws;
    t.ready = false;
    ws.on('open', () => {
      const turn = { type: 'server_vad', threshold: 0.5, prefix_padding_ms: 300, silence_duration_ms: 400 };
      const upd = beta
        ? {
            type: 'transcription_session.update',
            session: {
              input_audio_format: 'g711_ulaw',
              input_audio_transcription: { model: STT_MODEL(), prompt: STT_PROMPT },
              turn_detection: turn,
              input_audio_noise_reduction: { type: 'near_field' },
            },
          }
        : {
            type: 'session.update',
            session: {
              type: 'transcription',
              audio: {
                input: {
                  format: { type: 'audio/pcmu' },
                  transcription: { model: STT_MODEL(), prompt: STT_PROMPT },
                  turn_detection: turn,
                  noise_reduction: { type: 'near_field' },
                },
              },
            },
          };
      ws.send(JSON.stringify(upd));
      t.ready = true;
      for (const a of t.queue.splice(0)) ws.send(a);
    });
    ws.on('message', (raw) => {
      let e;
      try {
        e = JSON.parse(raw);
      } catch (_) {
        return;
      }
      if (e.type === 'error') {
        const msg = String(e.error?.message || '');
        // GA session shape not accepted → retry once with the beta protocol
        if (!beta && !t.fallbackTried && /session|unknown|invalid|parameter/i.test(msg)) {
          t.fallbackTried = true;
          try { ws.close(); } catch (_) {}
          connect(true);
          return;
        }
        console.warn('[live-transcript] openai error', track, msg.slice(0, 200));
        return;
      }
      if (/input_audio_transcription\.delta$/.test(e.type)) {
        const id = e.item_id;
        const text = (t.partial.get(id) || '') + (e.delta || '');
        t.partial.set(id, text);
        session.push({ id: `${track}-${id}`, who, text, hi: '', final: false });
      } else if (/input_audio_transcription\.completed$/.test(e.type)) {
        const id = e.item_id;
        const text = String(e.transcript || t.partial.get(id) || '').trim();
        t.partial.delete(id);
        if (!text) {
          session.push({ id: `${track}-${id}`, who, text: '', hi: '', final: true, drop: true });
          return;
        }
        const line = { id: `${track}-${id}`, who, text, hi: '', final: true, at: new Date() };
        session.push(line);
        toHindi(text).then((hi) => {
          line.hi = hi || text;
          session.push(line);
        });
      }
    });
    ws.on('close', () => {
      t.ready = false;
    });
    ws.on('error', (err) => console.warn('[live-transcript] openai ws', track, err.message));
  };
  connect(false);
  t.send = (b64) => {
    const msg = JSON.stringify({ type: 'input_audio_buffer.append', audio: b64 });
    if (t.ready && t.ws?.readyState === 1) t.ws.send(msg);
    else if (t.queue.length < 400) t.queue.push(msg);
  };
  t.close = () => {
    t.closed = true;
    try { t.ws?.close(); } catch (_) {}
  };
  return t;
}

// ---------- session per call ----------
async function makeSession(crmCallId) {
  const rec = await mongoose.model('CallRecord').findById(crmCallId).select('agent status').lean();
  const s = {
    id: crmCallId,
    agent: rec?.agent ? String(rec.agent) : null,
    lines: new Map(), // id -> line (final ones kept for saving)
    tracks: {},
    l16: false,
    bigEndian: false,
    async refreshAgent() {
      try {
        const r = await mongoose.model('CallRecord').findById(crmCallId).select('agent').lean();
        if (r?.agent) s.agent = String(r.agent);
      } catch (_) {}
    },
    push(line) {
      if (line.final) {
        if (line.drop) s.lines.delete(line.id);
        else s.lines.set(line.id, line);
      }
      if (!s.agent) return;
      emit(s.agent, 'call:transcript', {
        callId: crmCallId,
        line: { id: line.id, who: line.who, text: line.text, hi: line.hi, final: !!line.final, drop: !!line.drop, at: line.at || new Date() },
      });
    },
  };
  s.agentTimer = setInterval(() => s.refreshAgent(), 30000);
  return s;
}

async function saveSession(s) {
  clearInterval(s.agentTimer);
  for (const t of Object.values(s.tracks)) t.close();
  // give the last translations a moment to land
  await new Promise((r) => setTimeout(r, 2500));
  const lines = [...s.lines.values()]
    .filter((l) => l.text)
    .sort((a, b) => new Date(a.at) - new Date(b.at))
    .map((l) => ({ who: l.who, text: l.text, hi: l.hi || l.text, at: l.at }));
  sessions.delete(s.id);
  if (s.agent) emit(s.agent, 'call:transcript-status', { callId: s.id, state: 'ended' });
  if (!lines.length) return;
  try {
    await mongoose.model('CallRecord').updateOne({ _id: s.id }, { $set: { liveTranscript: lines } });
  } catch (e) {
    console.warn('[live-transcript] save failed', e.message);
  }
}

// ---------- WebSocket server (Plivo connects here) ----------
function initLiveTranscript(server) {
  const { WebSocketServer } = require('ws');
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1 << 20 });
  server.on('upgrade', (req, socket, head) => {
    let url;
    try {
      url = new URL(req.url, 'http://x');
    } catch (_) {
      return;
    }
    if (url.pathname !== WS_PATH) return; // socket.io and others handle their own
    const c = url.searchParams.get('c') || '';
    const k = url.searchParams.get('k') || '';
    if (!/^[0-9a-f]{24}$/i.test(c) || k !== sign(c)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => onStream(ws, c));
  });
}

async function onStream(ws, crmCallId) {
  if (!enabled()) return ws.close();
  // handlers go on at once — Plivo's first frames (start + audio) arrive
  // while the session is still loading, so they wait in a small queue
  const early = [];
  let s = null;
  let done = false;
  let ended = false;
  const finish = () => {
    if (!s) { ended = true; return; }
    if (done) return;
    done = true;
    saveSession(s).catch(() => {});
  };
  ws.on('message', (raw) => (s ? handle(raw) : early.length < 500 && early.push(raw)));
  ws.on('close', finish);
  ws.on('error', finish);
  s = sessions.get(crmCallId);
  if (!s) {
    s = await makeSession(crmCallId);
    sessions.set(crmCallId, s);
  }
  if (s.agent) emit(s.agent, 'call:transcript-status', { callId: crmCallId, state: 'live' });
  for (const raw of early.splice(0)) handle(raw);
  if (ended) finish();
  function handle(raw) {
    let m;
    try {
      m = JSON.parse(raw);
    } catch (_) {
      return;
    }
    if (m.event === 'start') {
      const enc = String(m.start?.mediaFormat?.encoding || '').toLowerCase();
      if (enc.includes('l16')) s.l16 = true;
      return;
    }
    if (m.event === 'media' && m.media?.payload) {
      const track = m.media.track === 'outbound' ? 'outbound' : 'inbound';
      if (!s.tracks[track]) s.tracks[track] = openTrack(s, track);
      s.tracks[track].send(s.l16 ? l16ToMulawB64(m.media.payload, s.bigEndian) : m.media.payload);
      return;
    }
    if (m.event === 'stop') finish();
  }
}

// lines saved on the record, for re-opening the call screen
async function savedTranscript(callId) {
  const live = sessions.get(String(callId));
  if (live) return { state: 'live', lines: [...live.lines.values()] };
  const r = await mongoose.model('CallRecord').findById(callId).select('liveTranscript agent status providerCallId').lean();
  // Laptop testing only (LIVE_TRANSCRIPT_START_ON_OPEN=1): the call screen
  // opening on a live call starts the stream here, since the call itself is
  // run by the server, which does not have this code yet.
  if (process.env.LIVE_TRANSCRIPT_START_ON_OPEN === '1' && r && ['connected', 'onhold'].includes(r.status) && enabled()) {
    startLiveTranscript(r).catch(() => {});
    return { state: 'starting', lines: r.liveTranscript || [] };
  }
  return { state: r?.liveTranscript?.length ? 'saved' : enabled() ? 'idle' : 'off', lines: r?.liveTranscript || [] };
}

module.exports = { initLiveTranscript, startLiveTranscript, savedTranscript, enabled, WS_PATH };
