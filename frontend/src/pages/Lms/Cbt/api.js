import { request } from '@/request';

// Computer Basic Test (CBT) — backend: lmsController/cbt.js, routes /api/lms/cbt*
// and /api/lms/admin/cbt*. Every call returns the { success, result, message } envelope.
const qs = (o = {}) => {
  const p = Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return p.length ? `?${p.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}` : '';
};

const cbtApi = {
  // learner
  me: () => request.get({ entity: 'lms/cbt/me' }),
  start: () => request.post({ entity: 'lms/cbt/start', jsonData: {} }),
  answer: (qid, patch) => request.post({ entity: 'lms/cbt/answer', jsonData: { qid, ...patch } }),
  submit: () => request.post({ entity: 'lms/cbt/submit', jsonData: {} }),
  proctor: (event) => request.post({ entity: 'lms/cbt/proctor', jsonData: { event } }),
  // Support / Admin
  results: (f) => request.get({ entity: `lms/admin/cbt/results${qs(f)}` }),
  attempt: (id) => request.get({ entity: `lms/admin/cbt/attempts/${id}` }),
  savePractical: (id, body) => request.post({ entity: `lms/admin/cbt/attempts/${id}/practical`, jsonData: body }),
  remind: (email) => request.post({ entity: 'lms/admin/cbt/remind', jsonData: { email } }),
  history: (email) => request.get({ entity: `lms/admin/cbt/history${qs({ email })}` }), // LMS gaps PDF 2026-12-13 #19
  settings: () => request.get({ entity: 'lms/admin/cbt/settings' }),
  saveSettings: (body) => request.post({ entity: 'lms/admin/cbt/settings', jsonData: body }),
  questions: () => request.get({ entity: 'lms/admin/cbt/questions' }),
  saveQuestion: (id, body) => request.post({ entity: `lms/admin/cbt/questions/${id}`, jsonData: body }),
};

export default cbtApi;

// shared look-up tables (same words as the design)
export const LEVEL_TONE = {
  Beginner: { bg: '#ccfbf1', fg: '#115e59' },
  Intermediate: { bg: '#e0e7ff', fg: '#3730a3' },
  Advanced: { bg: '#fce7f3', fg: '#9d174d' },
};
export const BAND_TONE = {
  'Strong proficiency': '#166534',
  Competent: '#0e7490',
  Developing: '#b45309',
  Beginner: '#b91c1c',
};
export const BAND_SHORT = { 'Strong proficiency': 'Strong', Competent: 'Competent', Developing: 'Developing', Beginner: 'Beginner' };
export const FLAG_TONE = {
  Ready: { bg: '#dcfce7', fg: '#166534' },
  'Ready with Support': { bg: '#fef3c7', fg: '#92400e' },
  'Support Required': { bg: '#fee2e2', fg: '#991b1b' },
};
export const PRACTICAL_TONE = {
  Independent: '#166534',
  'Needs minor guidance': '#b45309',
  'Needs support': '#b91c1c',
};
export const PRACTICAL_SHORT = { Independent: 'Independent', 'Needs minor guidance': 'Minor guidance', 'Needs support': 'Needs support' };
