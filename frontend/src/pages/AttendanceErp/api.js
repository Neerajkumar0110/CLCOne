import axios from 'axios';
import { API_BASE_URL } from '@/config/serverApiConfig';
import storePersist from '@/redux/storePersist';
import errorHandler from '@/request/errorHandler';

// Attendance ERP API (/api/attendance-erp/*). Same login token as the CRM.
const token = () => storePersist.get('auth')?.current?.token;
// Admin preview of the Employee Portal AS one employee (read-only; the
// server refuses writes). Kept per browser tab.
const PKEY = 'erpPreview';
export const erpPreview = {
  get() {
    try {
      return JSON.parse(sessionStorage.getItem(PKEY) || 'null');
    } catch (e) {
      return null;
    }
  },
  set(v) {
    try {
      if (v) sessionStorage.setItem(PKEY, JSON.stringify(v));
      else sessionStorage.removeItem(PKEY);
    } catch (e) {
      /* storage blocked */
    }
  },
};
const http = () => {
  const p = erpPreview.get();
  return axios.create({ baseURL: `${API_BASE_URL}attendance-erp/`, headers: { Authorization: `Bearer ${token()}`, ...(p && p.id ? { 'X-ERP-Preview': p.id } : {}) } });
};

async function wrap(p, { quiet = true } = {}) {
  try {
    const r = await p;
    return r.data;
  } catch (e) {
    const d = e?.response?.data;
    // expired / replaced session → the app's normal logout flow
    // (the auth middleware answers a malformed token with 500 + jwtExpired) — log in again, never a "jwt malformed" banner
    if (d?.jwtExpired) return errorHandler(e);
    if (!quiet) errorHandler(e);
    return { success: false, result: null, status: e?.response?.status || 0, message: d?.message || e.message || 'Something went wrong' };
  }
}

const clean = (params) => Object.fromEntries(Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== 'All'));

const api = {
  get: (url, params) => wrap(http().get(url, { params: clean(params) })),
  post: (url, body) => wrap(http().post(url, body || {})),
  put: (url, body) => wrap(http().put(url, body || {})),
  del: (url) => wrap(http().delete(url)),
  upload: (url, form) => wrap(http().post(url, form, { headers: { 'Content-Type': 'multipart/form-data' } })),
  // file downloads (export, attachments) need the token, so fetch as a blob
  async download(url, params, filename) {
    try {
      const r = await http().get(url, { params: clean(params), responseType: 'blob' });
      const href = URL.createObjectURL(r.data);
      const a = document.createElement('a');
      a.href = href;
      a.download = filename || 'download';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 4000);
      return true;
    } catch (e) {
      return false;
    }
  },
  async openFile(url) {
    try {
      const r = await http().get(url, { responseType: 'blob' });
      window.open(URL.createObjectURL(r.data), '_blank', 'noopener');
      return true;
    } catch (e) {
      return false;
    }
  },
};

export const agentApi = {
  register: (body) => wrap(axios.post(`${API_BASE_URL}erp-agent/register`, body, { headers: { Authorization: `Bearer ${token()}` } })),
};

export default api;
