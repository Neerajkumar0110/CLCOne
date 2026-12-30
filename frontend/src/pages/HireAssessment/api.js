import axios from 'axios';
import { API_BASE_URL } from '@/config/serverApiConfig';
import storePersist from '@/redux/storePersist';

// College Student Assessment & Hiring Portal.
//   pub   — /api/hire-public (student pages, no login; the email-link token is the access)
//   admin — /api/hire (HRMS › Assessment & Hiring, the CRM login)

const pubHttp = axios.create({ baseURL: `${API_BASE_URL}hire-public/`, timeout: 30000 });

// → result, or throws an Error with .status, .code, .errors (field → message)
async function call(p) {
  try {
    const r = await p;
    return r.data && r.data.result;
  } catch (e) {
    const d = (e && e.response && e.response.data) || {};
    const status = e && e.response ? e.response.status : 0;
    const message = d.message || (status ? 'Something went wrong. Please try again.' : 'You seem to be offline. Check your internet connection and try again.');
    throw Object.assign(new Error(message), { status, code: d.code, errors: d.errors || null });
  }
}

const t = (token) => `session/${encodeURIComponent(token)}`;
export const pub = {
  ping: () => call(pubHttp.get('ping', { params: { _: Date.now() } })),
  formOptions: () => call(pubHttp.get('form-options')),
  colleges: (q) => call(pubHttp.get('colleges', { params: { q } })),
  pincode: (pin) => call(pubHttp.get(`pincode/${encodeURIComponent(pin)}`)),
  register: (form, onUploadProgress) => call(pubHttp.post('register', form, { onUploadProgress })),
  resend: (email) => call(pubHttp.post('resend', { email })),
  session: (token, open) => call(pubHttp.get(t(token), { params: open ? { open: 1 } : {} })),
  instructions: (token) => call(pubHttp.post(`${t(token)}/instructions`)),
  consent: (token) => call(pubHttp.post(`${t(token)}/consent`)),
  systemCheck: (token, info) => call(pubHttp.post(`${t(token)}/system-check`, info)),
  start: (token) => call(pubHttp.post(`${t(token)}/start`)),
  attempt: (token) => call(pubHttp.get(`${t(token)}/attempt`)),
  answer: (token, body) => call(pubHttp.put(`${t(token)}/answer`, body)),
  event: (token, body) => call(pubHttp.post(`${t(token)}/event`, body)),
  submit: (token) => call(pubHttp.post(`${t(token)}/submit`)),
  result: (token) => call(pubHttp.get(`${t(token)}/result`)),
  // designed result PDF (logo + watermark) — opened as a plain download link
  resultPdfUrl: (token) => `${API_BASE_URL}hire-public/${t(token)}/result.pdf`,
  review: (token, params) => call(pubHttp.get(`${t(token)}/review`, { params })),
  // one 5-second piece of the screen recording (proctor.js · screenRec)
  recording: (token, { part, seq, blob, startedAt, mime, last }) =>
    call(pubHttp.post(`${t(token)}/recording`, blob, { params: { part, seq, startedAt, mime, last: last ? 1 : undefined }, headers: { 'Content-Type': 'application/octet-stream' }, timeout: 60000 })),
  resendSession: (token) => call(pubHttp.post(`${t(token)}/resend`)),
};

const authToken = () => storePersist.get('auth')?.current?.token;
const adminHttp = () => axios.create({ baseURL: `${API_BASE_URL}hire/`, headers: { Authorization: `Bearer ${authToken()}` }, timeout: 60000 });
export const admin = {
  access: () => call(adminHttp().get('access')),
  students: (params) => call(adminHttp().get('students', { params })),
  exportCsv: async (params) => {
    const r = await adminHttp()
      .get('students/export.csv', { params, responseType: 'blob' })
      .catch((e) => {
        throw Object.assign(new Error(e?.response?.status === 403 ? 'You do not have access to export.' : 'Could not export. Please try again.'), {});
      });
    const name = (/filename="([^"]+)"/.exec(r.headers['content-disposition'] || '') || [])[1] || 'assessment-students.csv';
    return { blob: r.data, name };
  },
  resendLinks: (filters, dry) => call(adminHttp().post('students/resend-links', { filters, dry })),
  student: (id) => call(adminHttp().get(`students/${id}`)),
  resume: async (id) => {
    const r = await adminHttp()
      .get(`students/${id}/resume`, { responseType: 'blob' })
      .catch((e) => {
        throw new Error(e?.response?.status === 404 ? 'The resume file was not found.' : 'Could not open the resume.');
      });
    return r.data;
  },
  evidence: async (id, eid, kind) => {
    const r = await adminHttp()
      .get(`students/${id}/evidence/${eid}/${kind}`, { responseType: 'blob' })
      .catch(() => {
        throw new Error('Could not load the image.');
      });
    return r.data;
  },
  note: (id, note) => call(adminHttp().post(`students/${id}/note`, { note })),
  reattempt: (id) => call(adminHttp().post(`students/${id}/reattempt`)),
  removeStudent: (id) => call(adminHttp().delete(`students/${id}`)),
  resendOne: (id) => call(adminHttp().post(`students/${id}/resend`)),
  analytics: (params) => call(adminHttp().get('analytics', { params })),
  questions: (params) => call(adminHttp().get('questions', { params })),
  createQuestion: (body) => call(adminHttp().post('questions', body)),
  updateQuestion: (id, body) => call(adminHttp().put(`questions/${id}`, body)),
  setQuestionActive: (id, active) => call(adminHttp().post(`questions/${id}/active`, { active })),
  removeQuestion: (id) => call(adminHttp().delete(`questions/${id}`)),
  loadStarter: () => call(adminHttp().post('questions/starter')),
  importCsv: (csv) => call(adminHttp().post('questions/import', { csv })),
  emails: () => call(adminHttp().get('emails')),
  emailPreview: (key) => call(adminHttp().get(`emails/${key}/preview`)),
  settings: () => call(adminHttp().get('settings')),
  saveSettings: (body) => call(adminHttp().put('settings', body)),
};
