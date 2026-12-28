import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Input, Button, Tooltip, Dropdown, Select, Checkbox, Empty, message, Popconfirm, Drawer, Skeleton } from 'antd';
import {
  PlusOutlined, SearchOutlined, MoreOutlined, EditOutlined, CopyOutlined, DeleteOutlined, HistoryOutlined, ShareAltOutlined,
  CommentOutlined, CheckCircleOutlined, CloudSyncOutlined, CloudOutlined, WarningOutlined, PushpinOutlined, SendOutlined,
  EyeOutlined, LockOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { getSocket } from '@/socket';
import api from './api';
import { InboxOutlined as EI0, TableOutlined as EI1, FileTextOutlined as EI2, HighlightOutlined as EI3, FolderOpenOutlined as EI4, HistoryOutlined as EI5, TeamOutlined as EI6, CheckSquareOutlined as EI7, CommentOutlined as EI8, ShareAltOutlined as EI9, ClockCircleOutlined as EI10 } from '@ant-design/icons';

dayjs.extend(relativeTime);

// ---------- workspace context ----------
export const WsCtx = createContext(null);
export const useWs = () => useContext(WsCtx);
export const PERM_LABEL = {
  view: 'View', create: 'Create', edit: 'Edit', comment: 'Comment', review: 'Review', approve: 'Approve', share: 'Share',
  download: 'Download', export: 'Export', delete: 'Delete', restore: 'Restore', manage: 'Manage access',
};

// ---------- live changes from other people (socket) ----------
export function useLive(ownerId, onEvent) {
  const cb = useRef(onEvent);
  cb.current = onEvent;
  useEffect(() => {
    const s = getSocket();
    if (!s || !ownerId) return undefined;
    s.emit('selftask:watch', { owner: ownerId });
    const h = (e) => cb.current && cb.current(e);
    s.on('selftask:changed', h);
    return () => {
      s.off('selftask:changed', h);
      s.emit('selftask:unwatch', { owner: ownerId });
    };
  }, [ownerId]);
}

// ---------- auto-save one document ----------
// save(patch) is debounced; rev is tracked so two people never silently overwrite each other
export function useDocSaver(doc, { delay = 1200, onSaved } = {}) {
  const [state, setState] = useState('saved'); // saved | dirty | saving | error | conflict
  const pending = useRef(null);
  const timer = useRef(null);
  const rev = useRef(doc ? doc.rev : 0);
  const id = doc ? doc.id : null;
  const saved = useRef(onSaved);
  saved.current = onSaved;
  useEffect(() => {
    rev.current = doc ? doc.rev : 0;
    setState('saved');
    pending.current = null;
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const flush = useCallback(async (extra = {}) => {
    clearTimeout(timer.current);
    if (!id || (!pending.current && !extra.snapshot)) return null;
    const patch = { ...(pending.current || {}), ...extra };
    pending.current = null;
    setState('saving');
    try {
      const r = await api.update(id, { ...patch, rev: rev.current });
      rev.current = r.rev;
      setState(pending.current ? 'dirty' : 'saved');
      if (saved.current) saved.current(r);
      return r;
    } catch (e) {
      if (e.status === 409) {
        setState('conflict');
        pending.current = { ...patch, ...(pending.current || {}) };
        return null;
      }
      pending.current = { ...patch, ...(pending.current || {}) };
      setState('error');
      message.error(e.message);
      return null;
    }
  }, [id]);

  const save = useCallback((patch) => {
    pending.current = { ...(pending.current || {}), ...patch };
    setState('dirty');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => flush(), delay);
  }, [delay, flush]);

  // keep mine anyway (after a conflict) / take theirs
  const overwrite = useCallback(async () => {
    const patch = pending.current || {};
    pending.current = null;
    setState('saving');
    try {
      const r = await api.update(id, { ...patch, force: true, snapshot: true });
      rev.current = r.rev;
      setState('saved');
      if (saved.current) saved.current(r);
    } catch (e) {
      setState('error');
      message.error(e.message);
    }
  }, [id]);
  const setRev = useCallback((r) => { rev.current = r; }, []);

  // save before the tab closes / the item changes
  useEffect(() => {
    const before = (e) => {
      if (pending.current) {
        flush();
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', before);
    return () => {
      window.removeEventListener('beforeunload', before);
      if (pending.current) flush();
    };
  }, [flush]);
  return { state, save, flush, overwrite, setRev, dirty: () => !!pending.current };
}

export function SaveBadge({ state, onOverwrite, onReload, readOnly }) {
  if (readOnly) return <span className="stx-save ro"><LockOutlined /> View only</span>;
  const map = {
    saved: [<CheckCircleOutlined key="i" />, 'Saved'],
    dirty: [<CloudOutlined key="i" />, 'Editing…'],
    saving: [<CloudSyncOutlined key="i" spin />, 'Saving…'],
    error: [<WarningOutlined key="i" />, 'Not saved — retrying on next change'],
    conflict: [<WarningOutlined key="i" />, 'Changed by someone else'],
  };
  const [ic, t] = map[state] || map.saved;
  return (
    <span className={`stx-save ${state}`}>
      {ic} {t}
      {state === 'conflict' && (
        <>
          <Button size="small" type="link" onClick={onReload}>Load theirs</Button>
          <Button size="small" type="link" danger onClick={onOverwrite}>Keep mine</Button>
        </>
      )}
    </span>
  );
}

// ---------- versions ----------
export function VersionsModal({ doc, open, onClose, onRestored, preview }) {
  const [rows, setRows] = useState(null);
  const [pick, setPick] = useState(null);
  const [view, setView] = useState(null);
  const can = doc && (doc.perms || []).includes('edit');
  useEffect(() => {
    if (!open || !doc) return;
    setRows(null);
    setPick(null);
    setView(null);
    api.versions(doc.id).then(setRows).catch((e) => { message.error(e.message); setRows([]); });
  }, [open, doc && doc.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const openV = async (v) => {
    setPick(v.id);
    setView(null);
    try { setView(await api.version(doc.id, v.id)); } catch (e) { message.error(e.message); }
  };
  const restore = async () => {
    try {
      const r = await api.restoreVersion(doc.id, pick);
      message.success('Version restored');
      onRestored && onRestored(r);
      onClose();
    } catch (e) { message.error(e.message); }
  };
  return (
    <Modal open={open} onCancel={onClose} width={980} title={<span><HistoryOutlined /> Version history — {doc && doc.title}</span>} className="stx-modal"
      footer={[<Button key="c" onClick={onClose}>Close</Button>, can && <Button key="r" type="primary" disabled={!pick} onClick={restore}>Restore this version</Button>]}>
      <div className="stx-ver">
        <ul className="stx-ver-list">
          {rows === null && <Skeleton active />}
          {rows && !rows.length && <StxEmpty kind="version" title="No earlier versions yet — a version is kept every 5 minutes while you edit." />}
          {(rows || []).map((v) => (
            <li key={v.id} className={pick === v.id ? 'on' : ''} onClick={() => openV(v)}>
              <b>{dayjs(v.at).format('D MMM YYYY, h:mm a')}</b>
              <small>{v.byName || '—'} · {dayjs(v.at).fromNow()}</small>
            </li>
          ))}
        </ul>
        <div className="stx-ver-view">
          {!pick && <StxEmpty kind="version" title="Pick a version to preview it" />}
          {pick && !view && <Skeleton active />}
          {view && (preview ? preview(view.data) : <pre>{JSON.stringify(view.data, null, 2).slice(0, 20000)}</pre>)}
        </div>
      </div>
    </Modal>
  );
}

// ---------- comments + review ----------
export function CommentsDrawer({ doc, open, onClose, onChange }) {
  const [text, setText] = useState('');
  const [list, setList] = useState([]);
  const [busy, setBusy] = useState(false);
  const perms = (doc && doc.perms) || [];
  useEffect(() => { setList((doc && doc.comments) || []); }, [doc]);
  const send = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      const r = await api.comment(doc.id, text);
      setList(r);
      setText('');
      onChange && onChange(r);
    } catch (e) { message.error(e.message); }
    setBusy(false);
  };
  const del = async (cid) => {
    try { const r = await api.deleteComment(doc.id, cid); setList(r); onChange && onChange(r); } catch (e) { message.error(e.message); }
  };
  const review = async (status) => {
    let note = '';
    Modal.confirm({
      title: status === 'approved' ? 'Approve this item' : status === 'changes' ? 'Ask for changes' : 'Mark as reviewed',
      content: <Input.TextArea rows={3} placeholder="Note for the owner (optional)" onChange={(e) => { note = e.target.value; }} />,
      okText: 'Save',
      onOk: async () => {
        try { await api.review(doc.id, { status, note }); message.success('Saved — the owner is notified'); onChange && onChange(); } catch (e) { message.error(e.message); }
      },
    });
  };
  return (
    <Drawer open={open} onClose={onClose} width={400} title={<span><CommentOutlined /> Comments & review</span>} className="stx-drawer">
      {doc && doc.review && doc.review.status && (
        <div className={`stx-review ${doc.review.status}`}>
          <b>{doc.review.status === 'approved' ? 'Approved' : doc.review.status === 'changes' ? 'Changes requested' : 'Reviewed'}</b>
          <span>by {doc.review.byName} · {dayjs(doc.review.at).fromNow()}</span>
          {doc.review.note && <p>{doc.review.note}</p>}
        </div>
      )}
      {(perms.includes('review') || perms.includes('approve')) && (
        <div className="stx-review-btns">
          {perms.includes('review') && <Button size="small" onClick={() => review('reviewed')}>Reviewed</Button>}
          {perms.includes('review') && <Button size="small" danger onClick={() => review('changes')}>Ask changes</Button>}
          {perms.includes('approve') && <Button size="small" type="primary" onClick={() => review('approved')}>Approve</Button>}
        </div>
      )}
      <div className="stx-comments">
        {!list.length && <StxEmpty kind="comment" title="No comments yet" size="sm" />}
        <AnimatePresence initial={false}>
          {list.map((c) => (
            <motion.div key={c.id || c._id} className="stx-cm" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              <i>{String(c.byName || '?').slice(0, 1)}</i>
              <div>
                <b>{c.byName}</b> <small>{dayjs(c.at).fromNow()}</small>
                <p>{c.text}</p>
              </div>
              <Popconfirm title="Delete comment?" onConfirm={() => del(c.id || c._id)}><Button size="small" type="text" icon={<DeleteOutlined />} /></Popconfirm>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
      {perms.includes('comment') && (
        <div className="stx-cm-in">
          <Input.TextArea autoSize={{ minRows: 2, maxRows: 6 }} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a comment…" onPressEnter={(e) => { if (!e.shiftKey) { e.preventDefault(); send(); } }} />
          <Button type="primary" icon={<SendOutlined />} loading={busy} onClick={send} />
        </div>
      )}
    </Drawer>
  );
}

// ---------- share ----------
const SHAREABLE = ['view', 'comment', 'edit', 'download', 'export', 'review', 'approve', 'share', 'delete', 'restore'];
export function ShareModal({ doc, open, onClose, onSaved }) {
  const [people, setPeople] = useState([]);
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open || !doc) return;
    setRows((doc.shared || []).map((s) => ({ user: String(s.user), perms: s.perms })));
    api.people({ all: 1 }).then(setPeople).catch(() => setPeople([]));
  }, [open, doc]);
  const pool = people;
  const nameOf = (id) => (pool.find((p) => p.id === id) || {}).name || 'Employee';
  const save = async () => {
    setBusy(true);
    try {
      const r = await api.share(doc.id, rows);
      message.success('Sharing saved');
      onSaved && onSaved(r);
      onClose();
    } catch (e) { message.error(e.message); }
    setBusy(false);
  };
  return (
    <Modal open={open} onCancel={onClose} onOk={save} confirmLoading={busy} okText="Save sharing" width={720} title={<span><ShareAltOutlined /> Share “{doc && doc.title}”</span>} className="stx-modal">
      <p className="stx-muted">Pick a colleague and choose exactly what they may do. They will see it under <b>Shared With Me</b>.</p>
      <Select showSearch style={{ width: '100%' }} placeholder="Add a person…" value={null} optionFilterProp="label"
        options={pool.filter((p) => !rows.find((r) => r.user === p.id) && p.id !== (doc && String(doc.owner))).map((p) => ({ value: p.id, label: `${p.name} · ${p.role}` }))}
        onChange={(v) => setRows((r) => [...r, { user: v, perms: ['view', 'comment'] }])} />
      <div className="stx-share-list">
        {!rows.length && <StxEmpty kind="share" title="Not shared with anyone" size="sm" />}
        {rows.map((r, i) => (
          <div key={r.user} className="stx-share-row">
            <b><i>{nameOf(r.user).slice(0, 1)}</i>{nameOf(r.user)}</b>
            <Checkbox.Group value={r.perms} options={SHAREABLE.map((p) => ({ value: p, label: PERM_LABEL[p], disabled: p === 'view' }))}
              onChange={(v) => setRows((x) => x.map((y, j) => (j === i ? { ...y, perms: [...new Set(['view', ...v])] } : y)))} />
            <Button type="text" danger icon={<DeleteOutlined />} onClick={() => setRows((x) => x.filter((_, j) => j !== i))} />
          </div>
        ))}
      </div>
    </Modal>
  );
}

// ---------- left list of documents (sheets / notes / boards) ----------
// designed empty state used on every Self Task screen (instead of antd's grey box)
const EMPTY_ICON = { spreadsheet: EI1, whiteboard: EI3, sheet: EI1, note: EI2, board: EI3, file: EI4, history: EI5, people: EI6, task: EI7, comment: EI8, share: EI9, version: EI10 };
const EMPTY_TONE = { spreadsheet: ['#059669', '#10b981', '#34d399'], whiteboard: ['#db2777', '#9333ea', '#c084fc'], sheet: ['#059669', '#10b981', '#34d399'], note: ['#2563eb', '#4f46e5', '#818cf8'], board: ['#db2777', '#9333ea', '#c084fc'], file: ['#d97706', '#f59e0b', '#fbbf24'], history: ['#0f766e', '#0891b2', '#22d3ee'], people: ['#4f46e5', '#7c3aed', '#06b6d4'], task: ['#4f46e5', '#7c3aed', '#06b6d4'], comment: ['#0891b2', '#2563eb', '#60a5fa'], share: ['#7c3aed', '#4f46e5', '#a78bfa'], version: ['#475569', '#4f46e5', '#94a3b8'] };
export function StxEmpty({ kind, title, text, size, children }) {
  const Ico = EMPTY_ICON[kind] || EI0;
  const [a, b, c] = EMPTY_TONE[kind] || ['#4f46e5', '#7c3aed', '#06b6d4'];
  return (
    <div className={`stx-emp${size === 'sm' ? ' sm' : ''}`} style={{ '--e1': a, '--e2': b, '--e3': c }}>
      <div className="stx-emp-art"><span /><span /><span /><Ico /></div>
      {title && <h4>{title}</h4>}
      {text && <p>{text}</p>}
      {children}
    </div>
  );
}

export function DocList({ kind, label, icon, rows, loading, activeId, onOpen, onCreate, onChanged, canCreate, extraMenu }) {
  const [q, setQ] = useState('');
  const [rename, setRename] = useState(null);
  const shown = useMemo(() => (rows || []).filter((d) => !q || d.title.toLowerCase().includes(q.toLowerCase())), [rows, q]);
  const act = async (key, d) => {
    try {
      if (key === 'rename') setRename({ id: d.id, title: d.title });
      if (key === 'duplicate') { const r = await api.duplicate(d.id); message.success('Duplicated'); onChanged && onChanged(r); }
      if (key === 'delete') { await api.remove(d.id); message.success('Moved to recycle bin (History › Recycle bin)'); onChanged && onChanged(null, d.id); }
      if (key === 'pin') { await api.update(d.id, { pinned: !d.pinned }); onChanged && onChanged(); }
    } catch (e) { message.error(e.message); }
  };
  const doRename = async () => {
    try { await api.update(rename.id, { title: rename.title }); setRename(null); onChanged && onChanged(); } catch (e) { message.error(e.message); }
  };
  return (
    <aside className="stx-list">
      <div className="stx-list-h">
        <span className="stx-list-ic">{icon}</span>
        <b>{label}</b>
        {canCreate && <Tooltip title={`New ${kind}`}><Button size="small" type="primary" shape="circle" icon={<PlusOutlined />} onClick={onCreate} /></Tooltip>}
      </div>
      <Input allowClear size="small" prefix={<SearchOutlined />} placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
      <ul>
        {loading && [1, 2, 3].map((i) => <li key={i} className="stx-shimmer" />)}
        {!loading && !shown.length && <StxEmpty kind={kind} size="sm" title={canCreate ? `No ${kind}s yet` : 'Nothing here'} />}
        {!loading && shown.map((d) => (
          <li key={d.id} className={activeId === d.id ? 'on' : ''} onClick={() => onOpen(d)}>
            <span className="stx-li-t">{d.pinned && <PushpinOutlined className="pin" />}{d.title}</span>
            <small>{dayjs(d.updated).fromNow()}{d.review && d.review.status === 'approved' ? ' · ✓ approved' : ''}{(d.shared || []).length ? ' · shared' : ''}</small>
            {canCreate && (
              <Dropdown trigger={['click']} menu={{ items: [
                { key: 'rename', icon: <EditOutlined />, label: 'Rename' },
                { key: 'duplicate', icon: <CopyOutlined />, label: 'Duplicate' },
                { key: 'pin', icon: <PushpinOutlined />, label: d.pinned ? 'Unpin' : 'Pin to top' },
                ...(extraMenu || []),
                { type: 'divider' },
                { key: 'delete', icon: <DeleteOutlined />, label: 'Delete', danger: true },
              ], onClick: ({ key, domEvent }) => { domEvent.stopPropagation(); act(key, d); } }}>
                <Button size="small" type="text" className="stx-li-more" icon={<MoreOutlined />} onClick={(e) => e.stopPropagation()} />
              </Dropdown>
            )}
          </li>
        ))}
      </ul>
      <Modal open={!!rename} title="Rename" onCancel={() => setRename(null)} onOk={doRename} okText="Save" className="stx-modal">
        <Input autoFocus value={rename ? rename.title : ''} onChange={(e) => setRename((r) => ({ ...r, title: e.target.value }))} onPressEnter={doRename} />
      </Modal>
    </aside>
  );
}

// toolbar button with a tooltip
export function TB({ title, icon, onClick, active, disabled, danger, children }) {
  return (
    <Tooltip title={title} mouseEnterDelay={0.3}>
      <button type="button" className={`stx-tb${active ? ' on' : ''}${danger ? ' danger' : ''}`} onClick={onClick} disabled={disabled} onMouseDown={(e) => e.preventDefault()}>
        {icon}{children}
      </button>
    </Tooltip>
  );
}

// doc header actions shared by editors
export function DocActions({ doc, onVersions, onComments, onShare, extra }) {
  const p = (doc && doc.perms) || [];
  const n = doc && doc.comments ? doc.comments.length : 0;
  return (
    <div className="stx-doc-actions">
      {extra}
      <TB title="Version history" icon={<HistoryOutlined />} onClick={onVersions} />
      <TB title="Comments & review" icon={<CommentOutlined />} onClick={onComments}>{n ? <em>{n}</em> : null}</TB>
      {(p.includes('share') || p.includes('manage')) && <TB title="Share" icon={<ShareAltOutlined />} onClick={onShare} />}
      {!p.includes('edit') && <span className="stx-ro-pill"><EyeOutlined /> View only</span>}
    </div>
  );
}

export const fade = (reduce) => (reduce ? {} : { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: -6 }, transition: { duration: 0.18 } });
export { useReducedMotion };
