import React, { useEffect, useRef, useState } from 'react';
import {
  PaperClipOutlined, CloudUploadOutlined, CloseOutlined, LoadingOutlined, EyeOutlined, DownloadOutlined,
  FilePdfOutlined, FileWordOutlined, FileExcelOutlined, FilePptOutlined, FileZipOutlined, FileTextOutlined,
  FileImageOutlined, VideoCameraOutlined, AudioOutlined, FileOutlined,
} from '@ant-design/icons';
import { request } from '@/request';
import { BASE_URL } from '@/config/serverApiConfig';
import './taskFiles.css';

// Task attachments (2026-12-21): whoever gives a task attaches any file (image, PDF,
// Word, Excel, PPT, zip, video…); the person who gets it sees and opens them in
// My Tasks, the task sheet, the header Targets card and the learner's My tasks.
// Saved on the task as attachments: [{ name, url, size, type }].

export const MAX_FILES = 10;
const MAX_MB = 25;
const BLOCKED = ['html', 'htm', 'xhtml', 'svg', 'js', 'mjs', 'cjs', 'exe', 'msi', 'bat', 'cmd', 'com', 'sh', 'ps1', 'php', 'jsp', 'asp', 'aspx', 'vbs', 'scr', 'jar', 'dll'];

export const fileUrl = (u) => (!u ? '' : /^(https?:|blob:|data:)/.test(u) ? u : `${BASE_URL}${String(u).replace(/^\//, '')}`);
const extOf = (n) => (String(n || '').match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';
const isImg = (f) => /^(png|jpe?g|gif|webp|bmp|avif)$/.test(extOf(f.name || f.url)) || /^image\//.test(f.type || '');
const fmtSize = (b) => (!b ? '' : b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

const KIND = [
  [/^pdf$/, FilePdfOutlined, '#DC2626'],
  [/^(docx?|odt|rtf)$/, FileWordOutlined, '#2563EB'],
  [/^(xlsx?|csv|ods)$/, FileExcelOutlined, '#059669'],
  [/^(pptx?|odp|key)$/, FilePptOutlined, '#EA580C'],
  [/^(zip|rar|7z|tar|gz)$/, FileZipOutlined, '#7C3AED'],
  [/^(mp4|mov|avi|mkv|webm|m4v)$/, VideoCameraOutlined, '#DB2777'],
  [/^(mp3|wav|m4a|ogg|aac)$/, AudioOutlined, '#0891B2'],
  [/^(txt|md|json|log)$/, FileTextOutlined, '#475569'],
  [/^(png|jpe?g|gif|webp|bmp|avif)$/, FileImageOutlined, '#635BDB'],
];
function kindOf(f) {
  const e = extOf(f.name || f.url);
  const k = KIND.find(([re]) => re.test(e));
  return k ? { Icon: k[1], color: k[2], ext: e } : { Icon: FileOutlined, color: '#64748B', ext: e };
}

const open = (f) => window.open(fileUrl(f.url), '_blank', 'noopener');
// a span, not a link: My Tasks cards are one big button, and a link inside a button is not allowed
const act = (fn) => ({
  role: 'link',
  tabIndex: 0,
  onClick: (e) => { e.preventDefault(); e.stopPropagation(); fn(); },
  onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); fn(); } },
});
function download(f) {
  const a = document.createElement('a');
  a.href = fileUrl(f.url);
  a.download = f.name || '';
  a.target = '_blank';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function FileChip({ f, onRemove }) {
  const k = kindOf(f);
  return (
    <div className="tf-item" style={{ '--fc': k.color }} title={f.name}>
      {isImg(f) && f.url ? (
        <span className="tf-thumb" {...act(() => open(f))}><img src={fileUrl(f.url)} alt="" loading="lazy" /></span>
      ) : (
        <span className="tf-ic" {...act(() => open(f))}><k.Icon /><em>{k.ext || 'file'}</em></span>
      )}
      <div className="tf-txt">
        <b {...(f.url ? act(() => open(f)) : {})}>{f.name}</b>
        <small>{f.busy ? 'Uploading…' : [k.ext.toUpperCase(), fmtSize(f.size)].filter(Boolean).join(' · ')}</small>
      </div>
      {f.busy ? <LoadingOutlined className="tf-spin" /> : onRemove ? (
        <button type="button" className="tf-x" onClick={onRemove} aria-label={`Remove ${f.name}`}><CloseOutlined /></button>
      ) : (
        <span className="tf-acts">
          <span className="tf-a" title="Open" {...act(() => open(f))}><EyeOutlined /></span>
          <span className="tf-a" title="Download" {...act(() => download(f))}><DownloadOutlined /></span>
        </span>
      )}
    </div>
  );
}

// The Assign Task form: drop / pick files, each uploads at once.
export function TaskFilesPicker({ value, onChange, onError, onBusy }) {
  const files = Array.isArray(value) ? value : [];
  const [busy, setBusy] = useState([]);
  const [over, setOver] = useState(false);
  const inp = useRef(null);
  const latest = useRef(files);
  latest.current = files;
  useEffect(() => { if (onBusy) onBusy(busy.length > 0); }, [busy.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async (list) => {
    const room = MAX_FILES - files.length - busy.length;
    const picked = Array.from(list || []).slice(0, Math.max(0, room));
    if (list && list.length > picked.length) onError && onError(`Up to ${MAX_FILES} files on one task.`);
    for (const file of picked) {
      if (BLOCKED.includes(extOf(file.name))) { onError && onError(`${file.name}: web pages and programs can't be attached.`); continue; }
      if (file.size > MAX_MB * 1024 * 1024) { onError && onError(`${file.name} is larger than ${MAX_MB} MB.`); continue; }
      const tmp = { key: `${Date.now()}-${Math.random()}`, name: file.name, size: file.size, busy: true };
      setBusy((b) => [...b, tmp]);
      const fd = new FormData();
      fd.append('file', file);
      // eslint-disable-next-line no-await-in-loop
      const r = await request.post({ entity: 'attendance-erp/tasks/upload', jsonData: fd });
      setBusy((b) => b.filter((x) => x.key !== tmp.key));
      if (r && r.success && r.result) onChange([...latest.current, r.result]);
      else onError && onError((r && r.message) || `Could not upload ${file.name}.`);
    }
  };

  return (
    <div className="tf-pick">
      <div
        className={`tf-drop${over ? ' over' : ''}`}
        role="button"
        tabIndex={0}
        onClick={() => inp.current && inp.current.click()}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inp.current && inp.current.click(); } }}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}
      >
        <span className="tf-drop-ic"><CloudUploadOutlined /></span>
        <div>
          <b>Drop files here or <u>browse</u></b>
          <small>Images, PDF, Word, Excel, PowerPoint, zip, video, audio… · up to {MAX_MB} MB each · max {MAX_FILES}</small>
        </div>
        <input ref={inp} type="file" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      </div>
      {(files.length > 0 || busy.length > 0) && (
        <div className="tf-list">
          {files.map((f, i) => <FileChip key={f.url || i} f={f} onRemove={() => onChange(files.filter((_, j) => j !== i))} />)}
          {busy.map((f) => <FileChip key={f.key} f={f} />)}
        </div>
      )}
    </div>
  );
}

// What the person who got the task sees: open / download each file.
export default function TaskFiles({ task, files, title = 'Attachments', style, compact = false }) {
  const list = (Array.isArray(files) ? files : task && Array.isArray(task.attachments) ? task.attachments : []).filter((f) => f && f.url);
  if (!list.length) return null;
  return (
    <div className={`tf-view${compact ? ' compact' : ''}`} style={style}>
      <span className="tf-hd"><PaperClipOutlined /> {title} <i>{list.length}</i></span>
      <div className="tf-list">{list.map((f, i) => <FileChip key={f.url || i} f={f} />)}</div>
    </div>
  );
}
