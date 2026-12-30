// Proctoring helpers for the Assessment & Hiring portal.
// The camera / microphone and screen streams are kept here (outside React)
// so they survive moving from System Check to the Assessment screen. Events
// (tab switch, screen share stopped…) go to the server with the time and the
// question number; the shared screen itself is recorded from the moment it is
// shared (screenRec below, 2026-12-30) and sent in 5-second pieces. Camera and
// microphone are not recorded.

import { pub } from './api';

const subs = new Set();
const state = { cam: null, screen: null };
const notify = () => subs.forEach((fn) => fn());

const live = (track) => !!track && track.readyState === 'live';
export const media = {
  get cam() {
    return state.cam;
  },
  get screen() {
    return state.screen;
  },
  camLive: () => live(state.cam && state.cam.getVideoTracks()[0]),
  micLive: () => live(state.cam && state.cam.getAudioTracks()[0]),
  screenLive: () => live(state.screen && state.screen.getVideoTracks()[0]),
  subscribe(fn) {
    subs.add(fn);
    return () => subs.delete(fn);
  },
  async startCam() {
    if (media.camLive() && media.micLive()) return state.cam;
    if (state.cam) state.cam.getTracks().forEach((t) => t.stop());
    const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }, audio: { echoCancellation: true, noiseSuppression: false } });
    s.getTracks().forEach((t) => t.addEventListener('ended', notify));
    state.cam = s;
    notify();
    return s;
  },
  // must be called from a click; refuses a window / tab — the whole screen is needed
  async startScreen() {
    if (media.screenLive()) return state.screen;
    const s = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'monitor' }, audio: false, selfBrowserSurface: 'exclude', surfaceSwitching: 'exclude', monitorTypeSurfaces: 'include' });
    const track = s.getVideoTracks()[0];
    const surface = track && track.getSettings ? track.getSettings().displaySurface : undefined;
    if (surface && surface !== 'monitor') {
      s.getTracks().forEach((t) => t.stop());
      throw Object.assign(new Error('not-entire-screen'), { name: 'NotEntireScreen' });
    }
    if (state.screen) state.screen.getTracks().forEach((t) => t.stop());
    s.getTracks().forEach((t) => t.addEventListener('ended', notify));
    state.screen = s;
    screenRec.start(s);
    notify();
    return s;
  },
  stopAll() {
    screenRec.stop();
    [state.cam, state.screen].forEach((s) => s && s.getTracks().forEach((t) => t.stop()));
    state.cam = null;
    state.screen = null;
    notify();
  },
};

export function camError(err) {
  switch (err && err.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Camera and microphone are blocked for this site. Click the camera icon in the address bar, choose Allow, then press Try again.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera or microphone was found. Connect one (or use a laptop with a built-in camera) and press Try again.';
    case 'NotReadableError':
    case 'AbortError':
      return 'Your camera or microphone is being used by another app (Zoom, Meet, WhatsApp…). Close it and press Try again.';
    default:
      return 'The camera and microphone could not be turned on. Check that they are connected and allowed for this site, then press Try again.';
  }
}
export function screenError(err) {
  if (err && err.name === 'NotEntireScreen') return 'Please share your Entire screen, not a window or a tab.';
  if (err && err.name === 'NotAllowedError') return 'Screen sharing was cancelled or blocked. Press Share screen, choose Entire screen and click Share.';
  return 'Screen sharing could not start. Use Google Chrome or Microsoft Edge on a laptop or desktop.';
}

// ── browser / device / internet ──────────────────────────────────────────────
export function browserInfo() {
  const ua = navigator.userAgent || '';
  let name = 'Browser';
  let version = 0;
  let m;
  if ((m = /Edg\/(\d+)/.exec(ua))) [name, version] = ['Edge', +m[1]];
  else if ((m = /OPR\/(\d+)/.exec(ua))) [name, version] = ['Opera', +m[1]];
  else if ((m = /Firefox\/(\d+)/.exec(ua))) [name, version] = ['Firefox', +m[1]];
  else if ((m = /Chrome\/(\d+)/.exec(ua))) [name, version] = ['Chrome', +m[1]];
  else if ((m = /Version\/(\d+).*Safari/.exec(ua))) [name, version] = ['Safari', +m[1]];
  const os = /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : 'your device';
  const min = { Chrome: 100, Edge: 100, Opera: 86, Firefox: 100, Safari: 16 };
  const apis = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && navigator.mediaDevices.getDisplayMedia);
  const supported = apis && name in min && version >= min[name];
  return { name, version, os, supported, label: `${name}${version ? ` ${version}` : ''} on ${os}` };
}

export async function measureInternet(ping) {
  if (!navigator.onLine) return { ok: false, level: 'offline', ms: null };
  const times = [];
  for (let i = 0; i < 3; i += 1) {
    const t0 = performance.now();
    try {
      // eslint-disable-next-line no-await-in-loop
      await ping();
      times.push(performance.now() - t0);
    } catch (e) {
      /* counted as a failure */
    }
  }
  if (!times.length) return { ok: false, level: 'offline', ms: null };
  const ms = Math.round(times.reduce((s, x) => s + x, 0) / times.length);
  if (ms <= 600) return { ok: true, level: 'good', ms };
  if (ms <= 2000) return { ok: true, level: 'fair', ms };
  return { ok: false, level: 'slow', ms };
}

// ── microphone level (0..1) ──────────────────────────────────────────────────
export function micMeter(stream, onLevel) {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC || !stream || !stream.getAudioTracks().length) return () => {};
  const ctx = new AC();
  const src = ctx.createMediaStreamSource(stream);
  const an = ctx.createAnalyser();
  an.fftSize = 512;
  src.connect(an);
  const buf = new Uint8Array(an.fftSize);
  const id = setInterval(() => {
    an.getByteTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i += 1) {
      const x = (buf[i] - 128) / 128;
      sum += x * x;
    }
    onLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4));
  }, 120);
  return () => {
    clearInterval(id);
    try {
      src.disconnect();
      ctx.close();
    } catch (e) {
      /* closed */
    }
  };
}

// ── person / phone detection on the camera (TensorFlow.js COCO-SSD, in the browser) ──
const TFJS = 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js';
const COCO = 'https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js';
let modelPromise = null;
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const had = document.querySelector(`script[src="${src}"]`);
    if (had) {
      if (had.dataset.loaded) return resolve();
      had.addEventListener('load', () => resolve());
      had.addEventListener('error', () => reject(new Error(`could not load ${src}`)));
      return undefined;
    }
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.crossOrigin = 'anonymous';
    s.onload = () => {
      s.dataset.loaded = '1';
      resolve();
    };
    s.onerror = () => reject(new Error(`could not load ${src}`));
    document.head.appendChild(s);
    return undefined;
  });
}
export function loadDetector() {
  if (!modelPromise) {
    modelPromise = (async () => {
      if (!window.tf) await loadScript(TFJS);
      if (!window.cocoSsd) await loadScript(COCO);
      return window.cocoSsd.load({ base: 'lite_mobilenet_v2' });
    })().catch((e) => {
      modelPromise = null;
      throw e;
    });
  }
  return modelPromise;
}
// every `ms`: onResult({ persons, phone }) — or onResult(null) when the model can't load
export function watchCamera(video, onResult, ms = 2000) {
  let stopped = false;
  let timer = null;
  loadDetector()
    .then((model) => {
      const tick = async () => {
        if (stopped) return;
        try {
          if (video && video.readyState >= 2 && video.videoWidth) {
            const preds = await model.detect(video);
            const persons = preds.filter((p) => p.class === 'person' && p.score >= 0.6).length;
            const phone = preds.some((p) => p.class === 'cell phone' && p.score >= 0.5);
            if (!stopped) onResult({ persons, phone });
          }
        } catch (e) {
          /* a skipped frame */
        }
        if (!stopped) timer = setTimeout(tick, ms);
      };
      tick();
    })
    .catch(() => !stopped && onResult(null));
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

export const cid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

// ── evidence: camera photo + screenshot at the moment a rule is broken ───────
const MAX_SHOT = 440000; // the server keeps a JPEG data URL up to ~450 KB
function toJpeg(src, sw, sh, maxW, q) {
  const scale = Math.min(1, maxW / sw);
  const c = document.createElement('canvas');
  c.width = Math.round(sw * scale);
  c.height = Math.round(sh * scale);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  let d = c.toDataURL('image/jpeg', q);
  if (d.length > MAX_SHOT) d = c.toDataURL('image/jpeg', 0.4);
  return d.length <= MAX_SHOT ? d : undefined;
}
// the camera, from the <video> showing it
export function snapCamera(video) {
  try {
    if (!video || !video.videoWidth || !media.camLive()) return undefined;
    return toJpeg(video, video.videoWidth, video.videoHeight, 480, 0.72);
  } catch (e) {
    return undefined;
  }
}
// the shared screen — a frame straight from the screen-share track
let screenVideo = null;
export async function snapScreen() {
  const track = state.screen && state.screen.getVideoTracks()[0];
  if (!track || track.readyState !== 'live') return undefined;
  try {
    if (window.ImageCapture) {
      const bmp = await new window.ImageCapture(track).grabFrame();
      return toJpeg(bmp, bmp.width, bmp.height, 1100, 0.6);
    }
    if (!screenVideo) {
      screenVideo = document.createElement('video');
      screenVideo.muted = true;
      screenVideo.playsInline = true;
    }
    if (screenVideo.srcObject !== state.screen) {
      screenVideo.srcObject = state.screen;
      await screenVideo.play().catch(() => {});
      await new Promise((r) => setTimeout(r, 300));
    }
    if (!screenVideo.videoWidth) return undefined;
    return toJpeg(screenVideo, screenVideo.videoWidth, screenVideo.videoHeight, 1100, 0.6);
  } catch (e) {
    return undefined;
  }
}

// ── continuous talking / loud sound (same rule as the LMS tests) ─────────────
// The room's normal level is measured for the first 4 s; after that, sound
// above 4× that level (min 0.04) for 70% of any 8 s window calls onLoud once.
export function watchLoud(stream, onLoud) {
  const AC = window.AudioContext || window.webkitAudioContext;
  const track = stream && stream.getAudioTracks()[0];
  if (!AC || !track) return () => {};
  let ctx;
  try {
    ctx = new AC();
    ctx.resume().catch(() => {});
    const src = ctx.createMediaStreamSource(new MediaStream([track]));
    const an = ctx.createAnalyser();
    an.fftSize = 1024;
    src.connect(an);
    const buf = new Float32Array(an.fftSize);
    const calib = [];
    let recent = [];
    let threshold = null;
    let fired = false;
    const id = setInterval(() => {
      if (fired) return;
      an.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i += 1) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      if (threshold === null) {
        calib.push(rms);
        if (calib.length >= 20) {
          const sorted = calib.slice().sort((x, y) => x - y);
          threshold = Math.max(0.04, sorted[Math.floor(sorted.length / 2)] * 4);
        }
        return;
      }
      recent.push(rms > threshold);
      if (recent.length > 40) recent.shift();
      const loud = recent.filter(Boolean).length;
      if (recent.length === 40 && loud / 40 >= 0.7) {
        fired = true;
        recent = [];
        onLoud(Math.round((loud * 200) / 1000));
      }
    }, 200);
    return () => {
      clearInterval(id);
      ctx.close().catch(() => {});
    };
  } catch (e) {
    if (ctx) ctx.close().catch(() => {});
    return () => {};
  }
}

// ── full screen recording (2026-12-30) ───────────────────────────────────────
// Each screen share is recorded as one WebM "part" (screen only, no audio),
// cut into 5-second pieces that are sent in order to
// /api/hire-public/session/<token>/recording (services/hr/hireRecording.js).
// Pieces wait here while there is no token yet or the internet is down, and
// keep uploading after submit while this page stays open. Staff watch the
// whole recording in Admin › Students › the student.
const REC_SLICE_MS = 5000;
const REC_BPS = 350000; // ~0.2 MB a piece, ~120 MB for 45 minutes
const rec = { mr: null, part: '', token: '', queue: [], sending: false, wait: 0, timer: null, dead: new Set(), closed: false };
const recMime = () => {
  if (!window.MediaRecorder || !window.MediaRecorder.isTypeSupported) return '';
  return ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) => window.MediaRecorder.isTypeSupported(m)) || '';
};
const recSend = (item) => pub.recording(rec.token, item);
async function recPump() {
  if (rec.sending || !rec.token || rec.closed) return;
  rec.sending = true;
  try {
    while (rec.queue.length && !rec.closed) {
      const item = rec.queue[0];
      if (rec.dead.has(item.part)) {
        rec.queue.shift();
        continue;
      }
      try {
        // eslint-disable-next-line no-await-in-loop
        await recSend(item);
        rec.queue.shift();
        rec.wait = 0;
      } catch (e) {
        const code = e && e.code;
        if (code === 'closed' || code === 'full' || e.status === 404 || e.status === 413) {
          // the test is over / the link is gone / the space is used up — stop sending
          rec.closed = code === 'closed' || e.status === 404;
          if (!rec.closed) rec.dead.add(item.part);
          if (rec.closed) rec.queue = [];
          continue;
        }
        if (code === 'gap' || (e.status === 400 && code !== 'consent')) {
          // the server lost this part's order — the rest of it can't be joined; start a fresh part
          rec.dead.add(item.part);
          if (item.part === rec.part && media.screenLive()) screenRec.start(state.screen);
          continue;
        }
        // offline / server busy / not agreed yet: try again a little later
        rec.wait = Math.min(30000, rec.wait ? rec.wait * 2 : 2000);
        clearTimeout(rec.timer);
        rec.timer = setTimeout(recPump, rec.wait);
        break;
      }
    }
  } finally {
    rec.sending = false;
  }
}
export const screenRec = {
  // the email link's token — pieces recorded before it is known wait in the queue
  attach(token) {
    if (!token || token === rec.token) return;
    rec.token = token;
    rec.closed = false;
    recPump();
  },
  start(stream) {
    screenRec.stop();
    const track = stream && stream.getVideoTracks()[0];
    if (!window.MediaRecorder || !track) return;
    const mime = recMime();
    let mr;
    try {
      mr = new window.MediaRecorder(new MediaStream([track]), { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: REC_BPS });
    } catch (e) {
      return;
    }
    const part = cid().toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24);
    const startedAt = Date.now();
    let seq = 0;
    mr.ondataavailable = (e) => {
      if (!e.data || !e.data.size) return;
      rec.queue.push({ part, seq: seq++, blob: e.data, startedAt, mime: mr.mimeType || mime || 'video/webm', last: mr.state === 'inactive' });
      recPump();
    };
    try {
      mr.start(REC_SLICE_MS);
    } catch (e) {
      return;
    }
    rec.mr = mr;
    rec.part = part;
  },
  stop() {
    const mr = rec.mr;
    rec.mr = null;
    if (mr && mr.state !== 'inactive') {
      try {
        mr.stop(); // the last piece arrives in ondataavailable
      } catch (e) {
        /* already stopped */
      }
    }
  },
  recording: () => !!(rec.mr && rec.mr.state === 'recording'),
  pending: () => rec.queue.length,
};
