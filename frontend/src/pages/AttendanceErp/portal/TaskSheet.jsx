import React, { useEffect, useRef, useState } from 'react';
import { useParams, useLocation } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import {
  TableOutlined, InsertRowBelowOutlined, InsertRowRightOutlined, UploadOutlined, DownloadOutlined, SendOutlined,
  CloseOutlined, DeleteOutlined, PlusOutlined, SearchOutlined, CheckCircleFilled, LinkOutlined, RollbackOutlined, AuditOutlined,
} from '@ant-design/icons';
import { ToastProvider, useToast } from '../ui';
import SubmitTaskModal from './SubmitTaskModal';
import { RESULTS, RESULT_C, TASK_ST_C, PRIORITY_C, uid, useTasks, progressOf, parseCsv, downloadCsv, todayIst, TASK_ST, canReview, isClosed, reviewTask, roleName, closeDemo } from './tasksStore';
import { KeyOutlined } from '@ant-design/icons';
import '../erp.css';
import api from '../api';
import DeptTaskInfo from '../admin/DeptTaskInfo';
import TaskFiles, { fileUrl } from '@/components/TaskFiles';

// what a column holds — set from the small picker in its header
const COL_TYPES = [['text', 'Text'], ['long', 'Long text'], ['image', 'Image'], ['link', 'Link'], ['number', 'Number'], ['date', 'Date']];
const isUrl = (v) => /^(https?:\/\/|data:image\/)/i.test(String(v || '').trim());
const isImg = (v) => /^data:image\//i.test(v) || /\.(png|jpe?g|gif|webp|svg|bmp|avif)(\?.*)?$/i.test(String(v || '').trim());

// links / image URLs anywhere in a cell's text (2026-12-22)
const urlsIn = (v) => (String(v || '').match(/(https?:\/\/[^\s<>"']+|data:image\/[^\s]+)/gi) || []);
// a pasted / dropped image (screenshot) uploads to the server — up to 25 MB — and its link goes in the cell
async function uploadImage(f, toast) {
  if (!f) return '';
  if (!/^image\//.test(f.type)) {
    toast.res({ success: false, message: 'Only images can be pasted into a cell — use the task Attachments for other files.' });
    return '';
  }
  const fd = new FormData();
  fd.append('file', f, f.name && f.name !== 'image.png' ? f.name : `screenshot-${Date.now()}.png`);
  const r = await api.post('tasks/upload', fd).catch(() => null);
  if (!r || !r.success) {
    toast.res({ success: false, message: (r && r.message) || 'Could not upload the image.' });
    return '';
  }
  return fileUrl(r.result.url);
}
const firstImage = (list) => [...(list || [])].find((f) => /^image\//.test(f.type));

// what a cell holds beside its text: image thumbnails (click = big) and link buttons
function CellLinks({ v, onBig }) {
  const list = urlsIn(v);
  if (!list.length) return null;
  return (
    <span className="xl-links">
      {list.slice(0, 4).map((u, i) => (isImg(u)
        ? <button key={u + i} type="button" className="xl-thumb sm" onClick={(e) => { e.stopPropagation(); onBig(u); }} title="View image"><img src={u} alt="" loading="lazy" /></button>
        : <a key={u + i} className="xl-mini" href={u} target="_blank" rel="noopener noreferrer" title={u} onClick={(e) => e.stopPropagation()}><LinkOutlined /></a>))}
      {list.length > 4 && <em className="xl-more">+{list.length - 4}</em>}
    </span>
  );
}

// one cell — text, long text, image (url or upload), link, number or date.
// 2026-12-22: in ANY text cell you can paste (Ctrl+V) or drop a screenshot — it uploads and its
// link goes in the cell, shown as a thumbnail; links anywhere in the text open with one click.
function Cell({ col, value, locked, strong, onFocus, onChange, onBig, toast }) {
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const t = col.type || 'text';
  const v = String(value);
  const cls = `xl-in${strong ? ' strong' : ''}`;
  const addImage = async (f, replace = false) => {
    if (!f || locked) return;
    setBusy(true);
    const url = await uploadImage(f, toast);
    setBusy(false);
    if (url) onChange(replace || !v.trim() ? url : `${v.trim()}\n${url}`);
  };
  const imgEvents = locked ? {} : {
    onPaste: (e) => { const f = firstImage(e.clipboardData && e.clipboardData.files); if (f) { e.preventDefault(); addImage(f, t === 'image'); } },
    onDragOver: (e) => { if (e.dataTransfer && [...(e.dataTransfer.items || [])].some((x) => x.kind === 'file')) e.preventDefault(); },
    onDrop: (e) => { const f = firstImage(e.dataTransfer && e.dataTransfer.files); if (f) { e.preventDefault(); addImage(f, t === 'image'); } },
  };

  if (t === 'image') {
    return (
      <div className={`xl-img${busy ? ' busy' : ''}`} onFocus={onFocus} {...imgEvents}>
        {v && isUrl(v) ? (
          <button type="button" className="xl-thumb" onClick={() => onBig(v)} title="View big"><img src={v} alt="" /></button>
        ) : null}
        <input className={cls} readOnly={locked} value={busy ? 'Uploading…' : v.startsWith('data:') ? '(uploaded image)' : v} placeholder={locked ? '' : 'Paste a screenshot or image URL'} onFocus={onFocus} onChange={(e) => onChange(e.target.value)} />
        {!locked && (
          <>
            <button type="button" className="xl-mini" title="Upload an image" onClick={() => fileRef.current && fileRef.current.click()}><UploadOutlined /></button>
            {v && <button type="button" className="xl-mini" title="Clear" onClick={() => onChange('')}><CloseOutlined /></button>}
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { addImage(e.target.files[0], true); e.target.value = ''; }} />
          </>
        )}
      </div>
    );
  }

  if (t === 'long') {
    return (
      <div className={`xl-cellw xl-long${busy ? ' busy' : ''}`} {...imgEvents}>
        <textarea
          className={`${cls} xl-ta`}
          readOnly={locked}
          rows={Math.min(6, Math.max(1, v.split('\n').length))}
          value={v}
          placeholder={locked ? '' : 'Type, paste a link or a screenshot'}
          onFocus={onFocus}
          onChange={(e) => onChange(e.target.value)}
        />
        <CellLinks v={v} onBig={onBig} />
      </div>
    );
  }

  return (
    <div className={`xl-cellw${busy ? ' busy' : ''}`} {...imgEvents}>
      <input
        className={cls}
        type={t === 'number' ? 'number' : t === 'date' ? 'date' : 'text'}
        readOnly={locked}
        value={busy ? 'Uploading image…' : v}
        placeholder={t === 'link' && !locked ? 'https://…' : ''}
        onFocus={onFocus}
        onChange={(e) => onChange(e.target.value)}
        title={v}
      />
      {(t === 'text' || t === 'link') && <CellLinks v={v} onBig={onBig} />}
      {!locked && (t === 'text' || t === 'link') && (
        <>
          <button type="button" className="xl-mini xl-addimg" title="Add an image (or paste a screenshot with Ctrl+V)" onClick={() => fileRef.current && fileRef.current.click()}><UploadOutlined /></button>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { addImage(e.target.files[0]); e.target.value = ''; }} />
        </>
      )}
    </div>
  );
}

// /employee/tasks/:id — one task's sheet, full screen in its own tab
// (2026-11-30, design stage). Edit cells, add rows / columns, import or
// export CSV, then Submit and choose who it goes to.
function Sheet() {
  // rendered straight from EmployeePortal (no ":id" route), so read the id from the URL
  const params = useParams();
  const loc = useLocation();
  const id = params.id || decodeURIComponent(loc.pathname.replace(/\/+$/, '').split('/').pop() || '');
  const toast = useToast();
  const [tasks, setTasks, tq] = useTasks(id);
  const [q, setQ] = useState('');
  const [colOpen, setColOpen] = useState(false);
  const [colName, setColName] = useState('');
  const [submitOpen, setSubmitOpen] = useState(false);
  const [active, setActive] = useState(null); // { r: rowId, c: colIndex }
  const [previewSrc, setPreviewSrc] = useState(''); // image shown big
  const me = useSelector(selectCurrentAdmin);
  const reviewer = canReview(me);
  const myName = me ? `${me.name || ''} ${me.surname || ''}`.trim() || me.role : 'Admin';
  const [rvNote, setRvNote] = useState('');
  const [rvSt, setRvSt] = useState('');
  // Teacher → send a submitted task on to the owner / Super Admin / Admin (2026-12-07)
  const [fwdOpen, setFwdOpen] = useState(false);
  const [fwdNote, setFwdNote] = useState('');
  const [fwdBusy, setFwdBusy] = useState(false);
  // who to send it to — owner / Super Admin / Admin (picked; none = all of them)
  const [fwdPeople, setFwdPeople] = useState(null);
  const [fwdTo, setFwdTo] = useState([]);
  useEffect(() => {
    if (!fwdOpen || fwdPeople) return;
    api.get('tasks-recipients').then((r) => {
      const list = (r && r.success && Array.isArray(r.result) ? r.result : []).filter((p) => p.role !== 'Project Manager');
      setFwdPeople(list);
    });
  }, [fwdOpen, fwdPeople]);
  const fileRef = useRef(null);
  const task = tasks.find((t) => t.id === id);

  useEffect(() => {
    if (task) document.title = `${task.title} · My tasks`;
  }, [task]);

  if (!task) {
    return (
      <div className="ts-missing">
        <TableOutlined />
        <b>{tq.loading ? 'Opening the sheet…' : 'Task not found'}</b>
        {!tq.loading && <span>{tq.error || 'It may have been deleted, or it was given to someone else.'}</span>}
        {!tq.loading && <a className="ts-go" href="/employee/tasks">Go to My Tasks</a>}
      </div>
    );
  }

  const locked = isClosed(task);
  // only the person who gave the task checks and completes it (2027-01-02 rule)
  const giverId = String(task.passedById || task.createdById || '');
  const isGiver = !!me && (!giverId || giverId === String(me._id) || (!!task.forwardedAt && reviewer));
  // the Teacher who created this task (not the employee doing it)
  const creatorTeacher = !!me && me.role === 'Teacher' && String(task.assigneeId || '') !== String(me._id) && (!task.createdById || task.createdById === String(me._id));
  const review = (status, note) => {
    if (status === 'Changes needed' && !String(note || '').trim()) return toast.res({ success: false, message: 'Write what needs to change, then send it back.' });
    update((t) => reviewTask(t, status, String(note || '').trim(), myName));
    setRvNote('');
    setRvSt('');
    toast.res({ success: true }, status === 'Done' ? 'Marked done' : status === 'Changes needed' ? 'Sent back for changes' : `Status: ${status}`);
    return null;
  };
  const update = (fn) => setTasks((list) => list.map((t) => (t.id === id ? fn(t) : t)));
  const setSheet = (fn) => update((t) => ({ ...t, status: t.status === 'Assigned' ? 'In progress' : t.status, sheet: fn(t.sheet) }));
  const cols = task.sheet.cols;
  const setCell = (rid, key, v) => setSheet((s) => ({ ...s, rows: s.rows.map((r) => (r.id === rid ? { ...r, [key]: v } : r)) }));
  const addRow = () => setSheet((s) => ({ ...s, rows: [...s.rows, Object.fromEntries([['id', uid()], ...s.cols.map((c) => [c.key, c.type === 'result' ? 'Not run' : ''])])] }));
  const delRow = (rid) => setSheet((s) => ({ ...s, rows: s.rows.filter((r) => r.id !== rid) }));
  const addCol = () => {
    const label = colName.trim();
    if (!label) return;
    setSheet((s) => ({ ...s, cols: [...s.cols, { key: `c_${uid()}`, label, type: 'text', w: 180, custom: true }] }));
    setColName('');
    setColOpen(false);
  };
  const renameCol = (key, label) => setSheet((s) => ({ ...s, cols: s.cols.map((c) => (c.key === key ? { ...c, label } : c)) }));
  const delCol = (key) => {
    const c = cols.find((x) => x.key === key);
    if (cols.length <= 1) return;
    const used = task.sheet.rows.some((r) => String(r[key] || '').trim() && !(c && c.type === 'result' && r[key] === 'Not run'));
    // eslint-disable-next-line no-alert
    if (used && !window.confirm(`Delete column "${(c && c.label) || ''}" and what is written in it?`)) return;
    setSheet((s) => ({ ...s, cols: s.cols.filter((x) => x.key !== key) }));
    setActive(null);
  };
  const setColType = (key, type) => setSheet((s) => ({ ...s, cols: s.cols.map((c) => (c.key === key ? { ...c, type, w: type === 'image' ? Math.max(c.w || 0, 200) : c.w } : c)) }));
  // + in the header: a new column right away, named "Column N" (rename it in place)
  const quickCol = () => {
    let n = cols.length + 1;
    while (cols.some((c) => c.label === `Column ${n}`)) n += 1;
    setSheet((s) => ({ ...s, cols: [...s.cols, { key: `c_${uid()}`, label: `Column ${n}`, type: 'text', w: 180, custom: true }] }));
  };
  // a new row right under the selected one (or at the end)
  const insertRow = () => setSheet((s) => {
    const blank = Object.fromEntries([['id', uid()], ...s.cols.map((c) => [c.key, c.type === 'result' ? 'Not run' : ''])]);
    const at = active ? s.rows.findIndex((r) => r.id === active.r) : -1;
    if (at < 0) return { ...s, rows: [...s.rows, blank] };
    return { ...s, rows: [...s.rows.slice(0, at + 1), blank, ...s.rows.slice(at + 1)] };
  });
  const importCsv = (file) => {
    if (!file) return;
    const rd = new FileReader();
    rd.onload = () => {
      const data = parseCsv(String(rd.result || '').replace(/^﻿/, ''));
      if (!data.length) return toast.res({ success: false, message: 'That CSV is empty.' });
      const head = data[0].map((h) => String(h).trim());
      const nextCols = [...cols];
      const keys = head.map((h) => {
        const hit = nextCols.find((c) => c.label.toLowerCase() === h.toLowerCase());
        if (hit) return hit.key;
        if (!h) return null;
        const c = { key: `c_${uid()}`, label: h, type: 'text', w: 180, custom: true };
        nextCols.push(c);
        return c.key;
      });
      const rows = data.slice(1).map((line) => {
        const r = { id: uid() };
        keys.forEach((k, i) => k && (r[k] = line[i] == null ? '' : line[i]));
        nextCols.filter((c) => c.type === 'result').forEach((c) => !RESULTS.includes(r[c.key]) && (r[c.key] = 'Not run'));
        return r;
      });
      setSheet(() => ({ cols: nextCols, rows }));
      toast.res({ success: true }, `Imported ${rows.length} row${rows.length === 1 ? '' : 's'}`);
      return null;
    };
    rd.readAsText(file);
  };

  const p = progressOf(task);
  const sq = q.trim().toLowerCase();
  const shown = task.sheet.rows.filter((r) => !sq || cols.some((c) => String(r[c.key] || '').toLowerCase().includes(sq)));

  const colLetter = (i) => {
    let n = i + 1;
    let out = '';
    while (n > 0) {
      const m = (n - 1) % 26;
      out = String.fromCharCode(65 + m) + out;
      n = Math.floor((n - 1) / 26);
    }
    return out;
  };
  const ac = active && cols[active.c];
  const ar = active && task.sheet.rows.find((r) => r.id === active.r);
  const arIndex = ar ? task.sheet.rows.indexOf(ar) : -1;
  const cellRef = ac && arIndex >= 0 ? `${colLetter(active.c)}${arIndex + 2}` : '';
  const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`);

  return (
    <div className="xl">
      {/* title bar — like a spreadsheet app, with Submit on the right */}
      <header className="xl-top">
        <span className="xl-logo"><TableOutlined /></span>
        <div className="xl-file">
          <b>{task.title}.xlsx</b>
          <span>
            From {task.from} · due {task.due}
            {task.panel ? ` · Panel: ${task.panel}` : ''}
            {task.timeMin ? ` · Time: ${fmtMin(task.timeMin)}` : ''}
            {' · '}{task.priority} priority · {task.status}
          </span>
        </div>
        <div className="xl-prog" title={`${p.done} of ${p.total} rows done`}>
          <div className="ts-prog-bar"><i style={{ width: `${p.pct}%` }} /></div>
          <span><b>{p.pass || 0}</b> pass · <b className="bad">{p.fail || 0}</b> fail · {p.total - p.done} not run</span>
        </div>
        {task.status === 'Done' ? (
          <span className="xl-sent done"><CheckCircleFilled /> Done{task.reviewedBy ? ` · by ${task.reviewedBy}` : ''}</span>
        ) : creatorTeacher ? (
          // the Teacher who gave this task: send the sheet on to the admins (any time before Done) — not "Submit"
          <>
            {locked && <span className="xl-sent"><CheckCircleFilled /> Submitted to {(task.submittedTo || []).join(', ')}</span>}
            {task.forwardedAt ? (
              <span className="xl-sent fwd" title={task.forwardedNote || undefined}><SendOutlined /> Sent to {task.forwardedToIds && task.forwardedToIds.length ? task.forwardedTo : 'Admin'}{task.forwardedBy ? ` · by ${task.forwardedBy}` : ''}</span>
            ) : (
              <button type="button" className="xl-submit fwd" onClick={() => setFwdOpen((v) => !v)}><SendOutlined /> Send to Admin</button>
            )}
          </>
        ) : locked ? (
          <>
            <span className="xl-sent"><CheckCircleFilled /> Submitted to {(task.submittedTo || []).join(', ')}</span>
            {task.forwardedAt && <span className="xl-sent fwd" title={task.forwardedNote || undefined}><SendOutlined /> Sent to {task.forwardedToIds && task.forwardedToIds.length ? task.forwardedTo : 'Admin'}{task.forwardedBy ? ` · by ${task.forwardedBy}` : ''}</span>}
          </>
        ) : (
          <>
            {task.demoRole && task.demoUrl && <a className="xl-demo" href={task.demoUrl} target="_blank" rel="noopener noreferrer" title="Logs this browser in to the demo account — real data"><KeyOutlined /> Login as {roleName(task.demoRole)}</a>}
          <button type="button" className="xl-submit" onClick={() => setSubmitOpen(true)}><SendOutlined /> {task.status === 'Changes needed' ? 'Submit again' : 'Submit'}</button>
          </>
        )}
      </header>

      {fwdOpen && !task.forwardedAt && (
        <div className="xl-review xl-fwd">
          <span className="xl-rv-l"><SendOutlined /> Send to</span>
          <div className="xl-fwd-to" role="group" aria-label="Send to">
            {fwdPeople === null && <span style={{ fontSize: 12.5, color: '#4338ca' }}>Loading…</span>}
            {(fwdPeople || []).map((p) => {
              const on = fwdTo.includes(p.id);
              return (
                <label key={p.id} className={on ? 'on' : ''}>
                  <input type="checkbox" checked={on} onChange={() => setFwdTo((x) => (on ? x.filter((i) => i !== p.id) : [...x, p.id]))} />
                  {p.name} <small>· {p.role}</small>
                </label>
              );
            })}
          </div>
          <input className="xl-rv-note" value={fwdNote} onChange={(e) => setFwdNote(e.target.value)} placeholder="Note for the admin (optional) — e.g. checked, looks good" maxLength={300} />
          <button
            type="button"
            className="xl-rv-btn ok"
            disabled={fwdBusy || !fwdTo.length}
            title={fwdTo.length ? undefined : 'Choose who gets it'}
            onClick={async () => {
              setFwdBusy(true);
              const r = await api.post(`tasks/${encodeURIComponent(task.id)}/forward`, { note: fwdNote.trim(), toIds: fwdTo });
              setFwdBusy(false);
              if (!r || r.success === false) return toast.res({ success: false, message: (r && r.message) || 'Could not send it.' });
              setFwdOpen(false);
              toast.res({ success: true }, `Sent to ${(fwdPeople || []).filter((p) => fwdTo.includes(p.id)).map((p) => p.name).join(', ')}`);
              if (tq && tq.reload) tq.reload();
              return null;
            }}
          >
            <SendOutlined /> {fwdBusy ? 'Sending…' : 'Send'}
          </button>
          <button type="button" className="xl-rv-btn" onClick={() => setFwdOpen(false)}>Cancel</button>
        </div>
      )}

      {/* who sent this task on to the admins (2026-12-07) */}
      {task.forwardedAt && (
        <div className="xl-rv-msg" style={{ background: '#eef2ff', color: '#312e81', borderColor: '#c7d2fe' }}>
          <SendOutlined />
          <span>
            <b>Sent by {task.forwardedBy || 'the Project Manager'} (Project Manager)</b> to {task.forwardedTo || 'the admins'} · {new Date(task.forwardedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
            {task.forwardedNote ? <> — {task.forwardedNote}</> : null}
          </span>
        </div>
      )}

      {/* admin review — owner / Super Admin / Admin */}
      {(reviewer || (me && giverId === String(me._id))) && isGiver && task.status !== 'Assigned' && (
        <div className="xl-review">
          <span className="xl-rv-l"><AuditOutlined /> Review</span>
          {task.status !== 'Done' && <button type="button" className="xl-rv-btn ok" onClick={() => review('Done', rvNote)}><CheckCircleFilled /> Mark done</button>}
          {task.status !== 'Changes needed' && <button type="button" className="xl-rv-btn back" onClick={() => review('Changes needed', rvNote)}><RollbackOutlined /> Send back</button>}
          <input className="xl-rv-note" value={rvNote} onChange={(e) => setRvNote(e.target.value)} placeholder="Note for the employee (needed to send back)" maxLength={300} />
          <select className="xl-rv-sel" value={rvSt || task.status} onChange={(e) => setRvSt(e.target.value)} title="Set any status">
            {TASK_ST.map((s) => <option key={s}>{s}</option>)}
          </select>
          {rvSt && rvSt !== task.status && <button type="button" className="xl-rv-btn" onClick={() => review(rvSt, rvNote)}>Save status</button>}
        </div>
      )}
      {(task.status === 'Changes needed' || task.status === 'Done') && task.reviewNote && (
        <div className={`xl-rv-msg${task.status === 'Done' ? ' ok' : ''}`}>
          {task.status === 'Done' ? <CheckCircleFilled /> : <RollbackOutlined />}
          <span><b>{task.status === 'Done' ? 'Done' : 'Sent back'} by {task.reviewedBy}:</b> {task.reviewNote}</span>
        </div>
      )}

      {/* ribbon */}
      <div className="xl-ribbon">
        {!locked && (
          <>
            <button type="button" onClick={insertRow} title="Adds a row under the selected cell (or at the end)"><InsertRowBelowOutlined /><span>Add row</span></button>
            {colOpen ? (
              <span className="xl-colnew">
                <input autoFocus value={colName} onChange={(e) => setColName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addCol(); if (e.key === 'Escape') setColOpen(false); }} placeholder="New column name" maxLength={40} />
                <button type="button" onClick={addCol} title="Add"><PlusOutlined /></button>
                <button type="button" onClick={() => setColOpen(false)} title="Cancel"><CloseOutlined /></button>
              </span>
            ) : (
              <button type="button" onClick={() => setColOpen(true)}><InsertRowRightOutlined /><span>Add column</span></button>
            )}
            <button type="button" onClick={() => fileRef.current && fileRef.current.click()}><UploadOutlined /><span>Import CSV</span></button>
            <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => { importCsv(e.target.files[0]); e.target.value = ''; }} />
            <i className="xl-sep" />
          </>
        )}
        <button type="button" onClick={() => downloadCsv(`${task.title.replace(/[^\w-]+/g, '-').toLowerCase()}-${todayIst()}.csv`, cols, task.sheet.rows)}><DownloadOutlined /><span>Export CSV</span></button>
        <i className="xl-sep" />
        <label className="xl-find"><SearchOutlined /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find in sheet" /></label>
      </div>

      {/* name box + formula bar */}
      <div className="xl-fbar">
        <span className="xl-name">{cellRef || 'A1'}</span>
        <span className="xl-fx">fx</span>
        <input
          className="xl-formula"
          value={ar && ac ? (String(ar[ac.key] || '').startsWith('data:') ? '(uploaded image)' : String(ar[ac.key] == null ? '' : ar[ac.key])) : ''}
          readOnly={locked || !ar || !ac || ac.type === 'result' || String(ar[ac.key] || '').startsWith('data:')}
          placeholder={ar && ac ? '' : 'Click a cell'}
          onChange={(e) => ar && ac && setCell(ar.id, ac.key, e.target.value)}
        />
      </div>

      {task.desc && <div className="xl-desc"><b>Task:</b> {task.desc}</div>}
      <DeptTaskInfo task={task} style={{ margin: '0 0 10px' }} />
      <TaskFiles task={task} style={{ margin: '0 0 12px' }} />

      <div className="xl-grid">
        <table className="xl-table">
          <thead>
            <tr className="xl-letters">
              <th className="xl-corner" />
              {cols.map((c, ci) => <th key={c.key} className={active && active.c === ci ? 'on' : ''}>{colLetter(ci)}</th>)}
              {!locked && <th className="xl-tail" />}
            </tr>
            <tr className="xl-head">
              <th className="xl-rn">1</th>
              {cols.map((c) => (
                <th key={c.key} style={{ minWidth: c.w }}>
                  {!locked ? (
                    <span className="xl-th">
                      <input value={c.label} onChange={(e) => renameCol(c.key, e.target.value)} aria-label="Column name" placeholder="Column name" />
                      {c.type !== 'result' && (
                        <select value={c.type || 'text'} onChange={(e) => setColType(c.key, e.target.value)} title="What goes in this column">
                          {COL_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                        </select>
                      )}
                      <button type="button" title="Delete column" onClick={() => delCol(c.key)}><CloseOutlined /></button>
                    </span>
                  ) : c.label}
                </th>
              ))}
              {!locked && <th className="xl-tail"><button type="button" className="xl-addcol" title="Add a column" onClick={quickCol}><PlusOutlined /></button></th>}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && <tr><td className="xl-rn">2</td><td colSpan={cols.length + 1} className="mt-empty">No rows. Use <b>Add row</b> or <b>Import CSV</b>.</td></tr>}
            {shown.map((r) => {
              const rn = task.sheet.rows.indexOf(r) + 2;
              return (
                <tr key={r.id} className={r.result === 'Pass' ? 'pass' : r.result === 'Fail' ? 'fail' : ''}>
                  <td className={`xl-rn${active && active.r === r.id ? ' on' : ''}`}>{rn}</td>
                  {cols.map((c, ci) => (
                    <td key={c.key} className={active && active.r === r.id && active.c === ci ? 'sel' : ''} onClick={() => setActive({ r: r.id, c: ci })}>
                      {c.type === 'result' ? (
                        <select className="mt-pill" disabled={locked} style={{ '--c': RESULT_C[r[c.key]] || '#64748B' }} value={r[c.key] || 'Not run'} onFocus={() => setActive({ r: r.id, c: ci })} onChange={(e) => setCell(r.id, c.key, e.target.value)}>
                          {RESULTS.map((x) => <option key={x}>{x}</option>)}
                        </select>
                      ) : (
                        <Cell
                          col={c}
                          value={r[c.key] || ''}
                          locked={locked}
                          strong={c.key === 'case' || c.key === 'item'}
                          onFocus={() => setActive({ r: r.id, c: ci })}
                          onChange={(v) => setCell(r.id, c.key, v)}
                          onBig={(src) => setPreviewSrc(src)}
                          toast={toast}
                        />
                      )}
                    </td>
                  ))}
                  {!locked && <td className="xl-tail"><button type="button" className="mt-del" title="Delete row" onClick={() => delRow(r.id)}><DeleteOutlined /></button></td>}
                </tr>
              );
            })}
            {!locked && (
              <tr className="xl-addrow">
                <td className="xl-rn">{task.sheet.rows.length + 2}</td>
                <td colSpan={cols.length + 1}><button type="button" onClick={addRow}><PlusOutlined /> Add a row</button></td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* sheet tab + status bar */}
      <footer className="xl-foot">
        <span className="xl-tab">{(task.sheet.cols.some((c) => c.key === 'case') ? 'Test cases' : 'Work')}</span>
        <span className="xl-status">
          {task.sheet.rows.length} rows · {cols.length} columns · {locked ? `submitted ${new Date(task.submittedAt).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}${task.submitNote ? ` · note: ${task.submitNote}` : ''}` : 'saved automatically'}
        </span>
      </footer>

      {previewSrc && (
        <div className="xl-view" role="dialog" aria-label="Image" onClick={() => setPreviewSrc('')}>
          <img src={previewSrc} alt="" onClick={(e) => e.stopPropagation()} />
          <button type="button" title="Close" onClick={() => setPreviewSrc('')}><CloseOutlined /></button>
        </div>
      )}
      <SubmitTaskModal
        task={task}
        open={submitOpen}
        onClose={() => setSubmitOpen(false)}
        onSubmit={({ to, toIds, note }) => {
          closeDemo(task, 'submitted');
          update((t) => ({ ...t, status: 'Submitted', submittedTo: to, submittedToIds: toIds || [], submitNote: note, submittedAt: new Date().toISOString() }));
          setSubmitOpen(false);
          toast.res({ success: true }, `Submitted to ${to.join(', ')}`);
        }}
      />
    </div>
  );
}

export default function TaskSheet() {
  return (
    <ToastProvider>
      <Sheet />
    </ToastProvider>
  );
}
