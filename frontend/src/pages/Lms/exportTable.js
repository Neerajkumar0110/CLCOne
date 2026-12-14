// Download any LMS table as Excel / PDF / Word (LMS gaps PDF 2026-12-13 #09 / #10 / #17).
// Sends exactly the rows on screen + the applied filters to POST /lms/reports/export,
// so the file always matches the screen.
import axios from 'axios';
import { message } from 'antd';
import { API_BASE_URL } from '@/config/serverApiConfig';
import storePersist from '@/redux/storePersist';

export const EXPORT_FORMATS = [
  ['xlsx', 'Excel (.xlsx)'],
  ['pdf', 'PDF'],
  ['docx', 'Word (.docx)'],
];

export async function exportTable(format, spec, fileName) {
  const t = storePersist.get('auth')?.current?.token;
  const hide = message.loading('Preparing the file…', 0);
  try {
    const res = await axios.post(`${API_BASE_URL}lms/reports/export`, { format, spec, fileName }, { headers: t ? { Authorization: `Bearer ${t}` } : {}, responseType: 'blob', withCredentials: true });
    const ext = format === 'pdf' ? 'pdf' : format === 'docx' ? 'docx' : 'xlsx';
    const url = URL.createObjectURL(res.data);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${String(fileName || spec.title || 'report').replace(/[^\w.-]+/g, '-')}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  } catch (e) {
    message.error('Could not create the file. Please try again.');
  } finally {
    hide();
  }
}
