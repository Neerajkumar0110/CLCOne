import axios from 'axios';
import { API_BASE_URL, BASE_URL } from '@/config/serverApiConfig';
import storePersist from '@/redux/storePersist';

// Self Task (2026-12-27) — backend: services/selfTask + routes/appRoutes/selfTaskApi.js.
// Own axios instance so a 409 (someone else saved first) keeps its body.
const http = axios.create({ baseURL: `${API_BASE_URL}selftask/` });
http.interceptors.request.use((cfg) => {
  const t = storePersist.get('auth')?.current?.token;
  if (t) cfg.headers.Authorization = `Bearer ${t}`;
  return cfg;
});

const qs = (o = {}) => {
  const p = Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return p.length ? `?${p.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}` : '';
};
async function call(p) {
  try {
    const r = await p;
    return r.data.result;
  } catch (e) {
    const d = (e.response && e.response.data) || {};
    const x = new Error(d.message || e.message || 'Request failed');
    x.status = e.response ? e.response.status : 0;
    x.latest = d.result || null;
    throw x;
  }
}

export const fileUrl = (u) => (!u ? '' : /^https?:/i.test(u) ? u : `${BASE_URL.replace(/\/$/, '')}${u}`);

const api = {
  scope: () => call(http.get('scope')),
  people: (f) => call(http.get(`people${qs(f)}`)),
  overview: (f) => call(http.get(`overview${qs(f)}`)),
  policy: () => call(http.get('policy')),
  savePolicy: (b) => call(http.put('policy', b)),
  shared: (f) => call(http.get(`shared${qs(f)}`)),
  history: (f) => call(http.get(`history${qs(f)}`)),
  list: (f) => call(http.get(`docs${qs(f)}`)),
  get: (id) => call(http.get(`docs/${id}`)),
  create: (b) => call(http.post('docs', b)),
  update: (id, b) => call(http.put(`docs/${id}`, b)),
  remove: (id, hard) => call(http.delete(`docs/${id}${hard ? '?hard=1' : ''}`)),
  restore: (id) => call(http.post(`docs/${id}/restore`)),
  duplicate: (id) => call(http.post(`docs/${id}/duplicate`)),
  versions: (id) => call(http.get(`docs/${id}/versions`)),
  version: (id, vid) => call(http.get(`docs/${id}/versions/${vid}`)),
  restoreVersion: (id, vid) => call(http.post(`docs/${id}/versions/${vid}/restore`)),
  comment: (id, text) => call(http.post(`docs/${id}/comments`, { text })),
  deleteComment: (id, cid) => call(http.delete(`docs/${id}/comments/${cid}`)),
  review: (id, b) => call(http.post(`docs/${id}/review`, b)),
  share: (id, shares) => call(http.put(`docs/${id}/share`, { shares })),
  logExport: (id, format) => call(http.post(`docs/${id}/export`, { format })).catch(() => null),
  upload: (files, extra = {}, onProgress) => {
    const fd = new FormData();
    [...files].forEach((f) => fd.append('files', f, f.name || 'pasted.png'));
    Object.entries(extra).forEach(([k, v]) => v && fd.append(k, v));
    return call(http.post('files', fd, { onUploadProgress: (e) => onProgress && e.total && onProgress(Math.round((e.loaded / e.total) * 100)) }));
  },
  download: async (id, name) => {
    const r = await http.get(`files/${id}/download`, { responseType: 'blob' }).catch((e) => {
      throw new Error(e.response && e.response.status === 403 ? 'You do not have download permission.' : 'Download failed.');
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(r.data);
    a.download = name || 'file';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  },
};

export default api;
