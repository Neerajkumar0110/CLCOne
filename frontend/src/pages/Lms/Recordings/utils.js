import {
  CodeOutlined,
  DatabaseOutlined,
  ExperimentOutlined,
  ApiOutlined,
  ThunderboltOutlined,
  FileTextOutlined,
} from '@ant-design/icons';

export function fmtBytes(bytes) {
  if (!bytes) return '—';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function fmtDuration(min) {
  if (!min) return '—';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

export function fmtClock(sec) {
  const t = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

// No real thumbnail image exists for a recording (BBB/uploaded files don't
// carry a frame grab) — this is a deterministic decorative placeholder
// (same class/course always gets the same look) rather than a fabricated
// photo, the same approach already used for course cards with no
// thumbnailUrl elsewhere in the LMS.
const THUMB_PALETTE = [
  ['#2a78d6', '#1b4f9c'],
  ['#1baf7a', '#0c7a52'],
  ['#8540e0', '#5a26a3'],
  ['#eb6834', '#b84a1e'],
  ['#e87ba4', '#b84c78'],
  ['#0d9aaa', '#076873'],
];
const THUMB_ICON_RULES = [
  [/python|django|flask/i, CodeOutlined],
  [/sql|database|db\b/i, DatabaseOutlined],
  [/nlp|llm|language|transformer|agent/i, ExperimentOutlined],
  [/api|integration/i, ApiOutlined],
  [/cloud|deploy|docker|devops/i, ThunderboltOutlined],
];
function hashText(text) {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return h;
}

// Recordings are listed by batch + class date ("Sep266730PM — 21 Oct 2026")
// rather than the curriculum topic stored in className — the topic is kept
// in the database, just not shown.
export function recTitle(r) {
  const date = r.date
    ? new Date(r.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
    : '';
  return [r.batchName, date].filter(Boolean).join(' — ') || r.className || 'Recording';
}

export function fileNameFor(r) {
  return `${recTitle(r).replace(/[^\w\- ]+/g, '').trim() || 'recording'}.mp4`;
}

export function thumbFor(text) {
  const key = text || 'recording';
  const idx = hashText(key) % THUMB_PALETTE.length;
  const Icon = (THUMB_ICON_RULES.find(([re]) => re.test(key)) || [null, FileTextOutlined])[1];
  return { colors: THUMB_PALETTE[idx], Icon };
}
