import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Input, Select, DatePicker, Slider, Button, Drawer, Table, Calendar, Badge, Checkbox, Tooltip, Empty, message, Segmented, Popconfirm, Upload, Progress, Modal, Dropdown } from 'antd';
import {
  PlusOutlined, TableOutlined, UnorderedListOutlined, AppstoreOutlined, CalendarOutlined, DeleteOutlined, PaperClipOutlined,
  PictureOutlined, BellOutlined, RetweetOutlined, CheckSquareOutlined, FlagOutlined, CommentOutlined, SafetyCertificateOutlined, CopyOutlined, SearchOutlined, FilterOutlined, SortAscendingOutlined, CloseCircleOutlined, CloseOutlined, FileTextOutlined, ClockCircleOutlined, CloudUploadOutlined, HistoryOutlined, DownOutlined, CheckOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { AnimatePresence, motion, LayoutGroup } from 'framer-motion';
import api, { fileUrl } from './api';
import { useWs, useDocSaver, SaveBadge, CommentsDrawer, useReducedMotion } from './shared';

export const STATUSES = [
  { key: 'todo', label: 'To do', color: '#64748b' },
  { key: 'doing', label: 'In progress', color: '#2563eb' },
  { key: 'review', label: 'In review', color: '#7c3aed' },
  { key: 'blocked', label: 'Blocked', color: '#dc2626' },
  { key: 'done', label: 'Done', color: '#16a34a' },
];
export const PRIORITIES = [
  { key: 'low', label: 'Low', color: '#64748b' },
  { key: 'medium', label: 'Medium', color: '#0891b2' },
  { key: 'high', label: 'High', color: '#ea580c' },
  { key: 'urgent', label: 'Urgent', color: '#dc2626' },
];
const sOf = (k) => STATUSES.find((s) => s.key === k) || STATUSES[0];
const pOf = (k) => PRIORITIES.find((s) => s.key === k) || PRIORITIES[1];
const uid = () => Math.random().toString(36).slice(2, 10);
const progressOf = (d) => {
  const items = [...(d.subtasks || []), ...(d.checklist || [])];
  if (d.status === 'done') return 100;
  if (items.length) return Math.round((items.filter((x) => x.done).length / items.length) * 100);
  return d.progress || 0;
};
const isOverdue = (t) => t.data && t.data.due && t.data.status !== 'done' && dayjs(t.data.due).isBefore(dayjs());

function Pill({ s }) {
  return <span className="stx-pill" style={{ '--c': s.color }}><i />{s.label}</span>;
}

// One pill that IS the picker: colour dot + label + chevron inside the same chip.
function PillPick({ list, value, onChange, title }) {
  const cur = list.find((x) => x.key === value) || list[0];
  return (
    <Dropdown
      trigger={['click']}
      overlayClassName="stx-pp-menu"
      menu={{
        selectable: true,
        selectedKeys: [cur.key],
        onClick: ({ key, domEvent }) => { domEvent.stopPropagation(); if (key !== cur.key) onChange(key); },
        items: [
          ...(title ? [{ type: 'group', label: title, children: list.map((x) => ({ key: x.key, label: <span className="stx-pp-item" style={{ '--c': x.color }}><i />{x.label}{x.key === cur.key && <CheckOutlined />}</span> })) }] : list.map((x) => ({ key: x.key, label: x.label }))),
        ],
      }}
    >
      <button type="button" className="stx-pill stx-pp" style={{ '--c': cur.color }} onClick={(e) => e.stopPropagation()}>
        <i />{cur.label}<DownOutlined className="stx-pp-ar" />
      </button>
    </Dropdown>
  );
}

export default function Tasks() {
  const ws = useWs();
  const reduce = useReducedMotion();
  const [rows, setRows] = useState(null);
  const [view, setView] = useState(() => localStorage.getItem('stx.taskView') || 'kanban');
  const [q, setQ] = useState('');
  const [fStatus, setFStatus] = useState('');
  const [fPrio, setFPrio] = useState('');
  const [fDue, setFDue] = useState('');
  const [sort, setSort] = useState(() => localStorage.getItem('stx.taskSort') || 'new');
  const [qPrio, setQPrio] = useState('medium');
  const [qDue, setQDue] = useState(null);
  const addRef = useRef(null);
  const [openId, setOpenId] = useState(null);
  const [title, setTitle] = useState('');
  const [drag, setDrag] = useState(null);
  const canCreate = ws.isOwn;
  const canEdit = ws.can('edit');

  const load = useCallback(async () => {
    try { const r = await ws.listDocs('task'); setRows(r.rows); } catch (e) { message.error(e.message); setRows([]); }
  }, [ws.ownerId]);
  useEffect(() => { setRows(null); load(); }, [load]);
  useEffect(() => ws.onLive('task', load), [ws, load]);
  useEffect(() => localStorage.setItem('stx.taskView', view), [view]);
  useEffect(() => localStorage.setItem('stx.taskSort', sort), [sort]);

  const shown = useMemo(() => {
    const now = dayjs();
    const list = (rows || []).filter((t) => {
      const d = t.data || {};
      if (fStatus && (fStatus === 'overdue' ? !isOverdue(t) : d.status !== fStatus)) return false;
      if (fPrio && (d.priority || 'medium') !== fPrio) return false;
      if (fDue === 'today' && !(d.due && dayjs(d.due).isSame(now, 'day'))) return false;
      if (fDue === 'week' && !(d.due && dayjs(d.due).isAfter(now.startOf('day').subtract(1, 'ms')) && dayjs(d.due).isBefore(now.add(7, 'day').endOf('day')))) return false;
      if (fDue === 'overdue' && !isOverdue(t)) return false;
      if (fDue === 'none' && d.due) return false;
      if (q && !`${t.title} ${d.description || ''}`.toLowerCase().includes(q.toLowerCase())) return false;
      return true;
    });
    const rank = { urgent: 0, high: 1, medium: 2, low: 3 };
    const by = {
      new: (a, b) => String(b.created || '').localeCompare(String(a.created || '')),
      due: (a, b) => (a.data.due ? 0 : 1) - (b.data.due ? 0 : 1) || String(a.data.due || '').localeCompare(String(b.data.due || '')),
      prio: (a, b) => (rank[a.data.priority || 'medium'] - rank[b.data.priority || 'medium']),
      title: (a, b) => String(a.title).localeCompare(String(b.title)),
      progress: (a, b) => progressOf(b.data || {}) - progressOf(a.data || {}),
    }[sort];
    return by ? [...list].sort(by) : list;
  }, [rows, q, fStatus, fPrio, fDue, sort]);
  const activeFilters = [fStatus, fPrio, fDue, q].filter(Boolean).length;
  const clearFilters = () => { setFStatus(''); setFPrio(''); setFDue(''); setQ(''); };

  const add = async (status = 'todo', due, prio) => {
    const t = title.trim() || 'New task';
    const dueAt = due || (title.trim() ? qDue : null);
    try {
      const r = await api.create({ kind: 'task', title: t, data: { status, priority: prio || (title.trim() ? qPrio : 'medium'), progress: 0, start: dayjs().toISOString(), due: dueAt ? dueAt.toISOString() : undefined, subtasks: [], checklist: [] } });
      setTitle('');
      setQDue(null);
      setRows((x) => [r, ...(x || [])]);
      if (!title.trim()) setOpenId(r.id);
    } catch (e) { message.error(e.message); }
  };
  const patch = async (t, dataPatch) => {
    const data = { ...(t.data || {}), ...dataPatch };
    data.progress = progressOf(data);
    setRows((x) => x.map((y) => (y.id === t.id ? { ...y, data, status: data.status } : y)));
    try {
      const r = await api.update(t.id, { data });
      setRows((x) => x.map((y) => (y.id === t.id ? r : y)));
      if (dataPatch.status === 'done' && data.recur && data.recur !== 'none') { message.success('Done — next repeat created'); load(); }
    } catch (e) { message.error(e.message); load(); }
  };
  const del = async (t) => {
    try { await api.remove(t.id); setRows((x) => x.filter((y) => y.id !== t.id)); message.success('Moved to recycle bin'); } catch (e) { message.error(e.message); }
  };

  const counts = useMemo(() => {
    const c = { all: (rows || []).length, overdue: (rows || []).filter(isOverdue).length };
    STATUSES.forEach((s) => { c[s.key] = (rows || []).filter((t) => ((t.data || {}).status || 'todo') === s.key).length; });
    PRIORITIES.forEach((p) => { c[`p-${p.key}`] = (rows || []).filter((t) => ((t.data || {}).priority || 'medium') === p.key).length; });
    c.today = (rows || []).filter((t) => t.data && t.data.due && dayjs(t.data.due).isSame(dayjs(), 'day')).length;
    return c;
  }, [rows]);
  const pctDone = counts.all ? Math.round(((counts.done || 0) / counts.all) * 100) : 0;

  const cols = [
    { title: 'Task', dataIndex: 'title', render: (v, t) => <a className="stx-task-link" onClick={() => setOpenId(t.id)}>{v}{(t.comments || []).length ? <small><CommentOutlined /> {t.comments.length}</small> : null}</a> },
    { title: 'Status', width: 150, render: (_, t) => (canEdit ? <PillPick title="Status" list={STATUSES} value={t.data.status || 'todo'} onChange={(v) => patch(t, { status: v })} /> : <Pill s={sOf(t.data.status)} />) },
    { title: 'Priority', width: 130, render: (_, t) => (canEdit ? <PillPick title="Priority" list={PRIORITIES} value={t.data.priority || 'medium'} onChange={(v) => patch(t, { priority: v })} /> : <Pill s={pOf(t.data.priority)} />) },
    { title: 'Start', width: 110, render: (_, t) => (t.data.start ? dayjs(t.data.start).format('D MMM') : '—'), sorter: (a, b) => String(a.data.start || '').localeCompare(String(b.data.start || '')) },
    { title: 'Due', width: 120, render: (_, t) => (t.data.due ? <span className={isOverdue(t) ? 'stx-over' : ''}>{dayjs(t.data.due).format('D MMM, h:mm a')}</span> : '—'), sorter: (a, b) => String(a.data.due || '').localeCompare(String(b.data.due || '')) },
    { title: 'Progress', width: 150, render: (_, t) => <Progress percent={progressOf(t.data)} size="small" strokeColor={{ from: '#6366f1', to: '#22c55e' }} /> },
    { title: '', width: 50, render: (_, t) => canEdit && <Popconfirm title="Delete task?" onConfirm={() => del(t)}><Button size="small" type="text" danger icon={<DeleteOutlined />} /></Popconfirm> },
  ];

  const card = (t) => {
    const d = t.data || {};
    const p = progressOf(d);
    return (
      <motion.div layout={!reduce} layoutId={reduce ? undefined : t.id} key={t.id} className={`stx-tcard${isOverdue(t) ? ' over' : ''}`} style={{ '--c': pOf(d.priority).color }}
        draggable={canEdit} onDragStart={(e) => { setDrag(t.id); e.dataTransfer.effectAllowed = 'move'; }} onDragEnd={() => setDrag(null)}
        onClick={() => setOpenId(t.id)} whileHover={reduce ? undefined : { y: -2 }}>
        <div className="stx-tcard-h"><Pill s={pOf(d.priority)} />{d.recur && d.recur !== 'none' && <Tooltip title={`Repeats ${d.recur}`}><RetweetOutlined /></Tooltip>}{d.reminder && <Tooltip title={`Reminder ${dayjs(d.reminder).format('D MMM h:mm a')}`}><BellOutlined /></Tooltip>}</div>
        <b>{t.title}</b>
        {d.description && <p>{d.description.slice(0, 110)}</p>}
        <div className="stx-tcard-f">
          {d.due ? <span className={isOverdue(t) ? 'stx-over' : ''}><CalendarOutlined /> {dayjs(d.due).format('D MMM')}</span> : <span />}
          <span>{[...(d.subtasks || []), ...(d.checklist || [])].length ? <><CheckSquareOutlined /> {[...(d.subtasks || []), ...(d.checklist || [])].filter((x) => x.done).length}/{[...(d.subtasks || []), ...(d.checklist || [])].length}</> : null}</span>
          {(t.comments || []).length ? <span><CommentOutlined /> {t.comments.length}</span> : null}
          {(d.attachments || []).length + (d.images || []).length ? <span><PaperClipOutlined /> {(d.attachments || []).length + (d.images || []).length}</span> : null}
        </div>
        <div className="stx-bar"><span style={{ width: `${p}%` }} /></div>
      </motion.div>
    );
  };

  return (
    <div className="stx-tasks">
      {/* hero: who, how far along, which view */}
      <div className="stx-tk-head">
        <div className="stx-tk-hero">
          <span className="stx-tk-ic"><CheckSquareOutlined /></span>
          <div className="stx-tk-t">
            <b>{ws.isOwn ? 'My Tasks' : `${ws.ownerName || 'Employee'} — tasks`}</b>
            <small>{counts.done || 0} of {counts.all} done{counts.today ? ` · ${counts.today} due today` : ''}{counts.overdue ? ` · ${counts.overdue} overdue` : ''}</small>
          </div>
          <div className="stx-tk-prog" title={`${pctDone}% done`}><span style={{ width: `${pctDone}%` }} /></div>
          <em className="stx-tk-pct">{pctDone}%</em>
        </div>
        <Segmented className="stx-views" value={view} onChange={setView} options={[
          { value: 'table', icon: <TableOutlined />, label: 'Table' },
          { value: 'list', icon: <UnorderedListOutlined />, label: 'List' },
          { value: 'kanban', icon: <AppstoreOutlined />, label: 'Kanban' },
          { value: 'calendar', icon: <CalendarOutlined />, label: 'Calendar' },
        ]} />
      </div>

      {/* filters */}
      <div className="stx-filters">
        <div className="stx-frow">
          <span className="stx-flabel"><FilterOutlined /> Status</span>
          <div className="stx-chips">
            {[['', 'All', counts.all, '#4f46e5'], ...STATUSES.map((s) => [s.key, s.label, counts[s.key], s.color]), ['overdue', 'Overdue', counts.overdue, '#dc2626']].map(([k, l, n, c]) => (
              <button key={k || 'all'} type="button" style={{ '--c': c }} className={`stx-chip${fStatus === k ? ' on' : ''}${k === 'overdue' ? ' bad' : ''}`} onClick={() => setFStatus(k)}>
                {k && <i />}{l}<em>{n || 0}</em>
              </button>
            ))}
          </div>
          <div className="stx-grow" />
          <Input className="stx-fsearch" allowClear prefix={<SearchOutlined />} placeholder="Search title or description" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="stx-frow">
          <span className="stx-flabel"><FlagOutlined /> Priority</span>
          <div className="stx-chips">
            {[['', 'Any', counts.all, '#4f46e5'], ...PRIORITIES.map((p) => [p.key, p.label, counts[`p-${p.key}`], p.color])].map(([k, l, n, c]) => (
              <button key={k || 'any'} type="button" style={{ '--c': c }} className={`stx-chip sm${fPrio === k ? ' on' : ''}`} onClick={() => setFPrio(k)}>{k && <i />}{l}<em>{n || 0}</em></button>
            ))}
          </div>
          <span className="stx-fsep" />
          <span className="stx-flabel"><CalendarOutlined /> Due</span>
          <div className="stx-chips">
            {[['', 'Any time'], ['today', 'Today'], ['week', 'Next 7 days'], ['overdue', 'Overdue'], ['none', 'No due date']].map(([k, l]) => (
              <button key={k || 'any'} type="button" style={{ '--c': k === 'overdue' ? '#dc2626' : '#0891b2' }} className={`stx-chip sm${fDue === k ? ' on' : ''}`} onClick={() => setFDue(k)}>{l}</button>
            ))}
          </div>
          <div className="stx-grow" />
          <Select className="stx-fsort" value={sort} onChange={setSort} suffixIcon={<SortAscendingOutlined />} options={[
            { value: 'new', label: 'Newest first' }, { value: 'due', label: 'Due date' }, { value: 'prio', label: 'Priority' }, { value: 'progress', label: 'Progress' }, { value: 'title', label: 'Title A–Z' },
          ]} />
          <AnimatePresence>
            {activeFilters > 0 && (
              <motion.span initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}>
                <Button className="stx-fclear" icon={<CloseCircleOutlined />} onClick={clearFilters}>Clear {activeFilters}</Button>
              </motion.span>
            )}
          </AnimatePresence>
        </div>
      </div>

      {canCreate && (
        <div className="stx-quickadd">
          <span className="stx-qa-ic"><PlusOutlined /></span>
          <input ref={addRef} value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && title.trim() && add()} placeholder="Add a task and press Enter…" />
          <span className="stx-qa-prio"><PillPick title="Priority" list={PRIORITIES} value={qPrio} onChange={setQPrio} /></span>
          <DatePicker className="stx-qa-due" variant="borderless" placeholder="Due date" showTime={{ format: 'h:mm a' }} format="D MMM, h:mm a" value={qDue} onChange={setQDue} />
          <Tooltip title="Empty title opens the full form"><Button type="primary" className="stx-qa-btn" icon={<PlusOutlined />} onClick={() => add()}>Add task</Button></Tooltip>
        </div>
      )}

      <div className="stx-tasks-body">
        {rows === null && <div className="stx-skel">{[1, 2, 3, 4].map((i) => <div key={i} className="stx-shimmer" />)}</div>}
        {rows && !rows.length && (
          <motion.div className="stx-tk-empty" {...(reduce ? {} : { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 } })}>
            <div className="stx-tk-art"><span /><span /><span /><CheckSquareOutlined /></div>
            <h3>{canCreate ? 'Plan your work, one task at a time' : 'No tasks in this workspace'}</h3>
            <p>{canCreate ? 'Add a task above — set a priority, a due date, subtasks, a checklist, a reminder or make it repeat.' : 'Tasks this person adds will show up here.'}</p>
            {canCreate && (
              <div className="stx-empty-btns">
                <Button type="primary" className="stx-qa-btn" icon={<PlusOutlined />} onClick={() => addRef.current && addRef.current.focus()}>Add your first task</Button>
                <Button onClick={() => add()}>Open the full form</Button>
              </div>
            )}
          </motion.div>
        )}
        {rows && rows.length > 0 && !shown.length && (
          <div className="stx-tk-empty sm">
            <div className="stx-tk-art"><SearchOutlined /></div>
            <h3>No task matches these filters</h3>
            <Button className="stx-fclear" icon={<CloseCircleOutlined />} onClick={clearFilters}>Clear filters</Button>
          </div>
        )}
        {rows && shown.length > 0 && view === 'table' && (
          <Table className="stx-table" rowKey="id" size="middle" columns={cols} dataSource={shown} pagination={{ pageSize: 20, showSizeChanger: true }} rowClassName={(t) => (isOverdue(t) ? 'over' : '')} />
        )}
        {rows && shown.length > 0 && view === 'list' && (
          <div className="stx-tlist">
            {[['Overdue', shown.filter(isOverdue)], ['Today', shown.filter((t) => !isOverdue(t) && t.data.due && dayjs(t.data.due).isSame(dayjs(), 'day'))], ['Upcoming', shown.filter((t) => !isOverdue(t) && t.data.due && dayjs(t.data.due).isAfter(dayjs(), 'day') && t.data.status !== 'done')], ['No due date', shown.filter((t) => !t.data.due && t.data.status !== 'done')], ['Done', shown.filter((t) => t.data.status === 'done')]].map(([h, list]) => list.length > 0 && (
              <section key={h}>
                <h4>{h} <em>{list.length}</em></h4>
                {list.map((t) => (
                  <motion.div key={t.id} className={`stx-trow${t.data.status === 'done' ? ' done' : ''}`} {...(reduce ? {} : { initial: { opacity: 0, x: -6 }, animate: { opacity: 1, x: 0 } })}>
                    <Checkbox disabled={!canEdit} checked={t.data.status === 'done'} onChange={(e) => patch(t, { status: e.target.checked ? 'done' : 'todo' })} />
                    <a onClick={() => setOpenId(t.id)}>{t.title}</a>
                    <Pill s={pOf(t.data.priority)} />
                    <span className={isOverdue(t) ? 'stx-over' : 'stx-muted'}>{t.data.due ? dayjs(t.data.due).format('D MMM, h:mm a') : ''}</span>
                    <Progress type="circle" size={26} percent={progressOf(t.data)} strokeColor="#6366f1" />
                  </motion.div>
                ))}
              </section>
            ))}
          </div>
        )}
        {rows && shown.length > 0 && view === 'kanban' && (
          <LayoutGroup>
            <div className="stx-kanban">
              {STATUSES.map((s) => {
                const list = shown.filter((t) => (t.data.status || 'todo') === s.key);
                return (
                  <div key={s.key} className={`stx-kcol${drag ? ' dropzone' : ''}`} style={{ '--c': s.color }}
                    onDragOver={(e) => { if (drag) { e.preventDefault(); e.currentTarget.classList.add('over'); } }}
                    onDragLeave={(e) => e.currentTarget.classList.remove('over')}
                    onDrop={(e) => { e.currentTarget.classList.remove('over'); const t = rows.find((x) => x.id === drag); if (t && t.data.status !== s.key) patch(t, { status: s.key }); setDrag(null); }}>
                    <div className="stx-kcol-h"><i />{s.label}<em>{list.length}</em>{canCreate && <Button size="small" type="text" icon={<PlusOutlined />} onClick={() => add(s.key)} />}</div>
                    <div className="stx-kcol-b">
                      <AnimatePresence>{list.map(card)}</AnimatePresence>
                      {!list.length && <div className="stx-kempty">Drop a task here</div>}
                    </div>
                  </div>
                );
              })}
            </div>
          </LayoutGroup>
        )}
        {rows && shown.length > 0 && view === 'calendar' && (
          <div className="stx-cal">
            <Calendar
              cellRender={(d, info) => {
                if (info.type !== 'date') return info.originNode;
                const list = shown.filter((t) => t.data.due && dayjs(t.data.due).isSame(d, 'day'));
                return (
                  <ul className="stx-cal-list">
                    {list.slice(0, 3).map((t) => <li key={t.id} style={{ '--c': sOf(t.data.status).color }} onClick={(e) => { e.stopPropagation(); setOpenId(t.id); }}><Badge color={sOf(t.data.status).color} text={t.title} /></li>)}
                    {list.length > 3 && <li className="more">+{list.length - 3} more</li>}
                  </ul>
                );
              }}
              onSelect={(d, info) => { if (info.source === 'date' && canCreate && !shown.some((t) => t.data.due && dayjs(t.data.due).isSame(d, 'day'))) { /* quick add on empty day */ } }}
            />
          </div>
        )}
      </div>

      <TaskDrawer id={openId} onClose={() => setOpenId(null)} onSaved={(r) => setRows((x) => (x || []).map((y) => (y.id === r.id ? r : y)))} onDeleted={(id) => { setRows((x) => x.filter((y) => y.id !== id)); setOpenId(null); }} />
    </div>
  );
}

// ---------- one task, full form (auto-saves) ----------
function TaskDrawer({ id, onClose, onSaved, onDeleted }) {
  const reduce = useReducedMotion();
  const [doc, setDoc] = useState(null);
  const [d, setD] = useState({});
  const [title, setTitle] = useState('');
  const [cm, setCm] = useState(false);
  const [up, setUp] = useState(0);
  const saver = useDocSaver(doc, { onSaved: (r) => { setDoc((x) => ({ ...x, rev: r.rev, comments: r.comments, review: r.review })); onSaved(r); } });
  const canEdit = doc && (doc.perms || []).includes('edit');
  const newRef = useRef('');
  useEffect(() => {
    if (!id) { setDoc(null); return; }
    api.get(id).then((r) => { setDoc(r); setD(r.data || {}); setTitle(r.title); }).catch((e) => message.error(e.message));
  }, [id]);
  const set = (p) => {
    const next = { ...d, ...p };
    next.progress = progressOf(next);
    setD(next);
    saver.save({ data: next });
  };
  const close = async () => { await saver.flush(); onClose(); };
  const addFiles = async (files, field) => {
    if (!files.length) return;
    try {
      const r = await api.upload(files, { attachedTo: doc.id }, setUp);
      setUp(0);
      set({ [field]: [...(d[field] || []), ...r.map((f) => ({ id: f.id, name: f.title, url: f.url, mime: f.mime, size: f.size }))] });
    } catch (e) { setUp(0); message.error(e.message); }
  };
  const items = (field) => d[field] || [];
  const doneOf = (field) => items(field).filter((x) => x.done).length;
  const list = (field, label, icon, tone) => (
    <section className="stx-tm-card" style={{ '--t': tone }}>
      <div className="stx-tm-ch">
        <span className="stx-tm-ci">{icon}</span>
        <b>{label}</b>
        <em>{doneOf(field)}/{items(field).length}</em>
        <div className="stx-tm-mini"><span style={{ width: `${items(field).length ? Math.round((doneOf(field) / items(field).length) * 100) : 0}%` }} /></div>
      </div>
      <div className="stx-tm-items">
        <AnimatePresence initial={false}>
          {items(field).map((s, i) => (
            <motion.div key={s.id} layout={!reduce} {...(reduce ? {} : { initial: { opacity: 0, y: -4 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, x: 10 } })} className={`stx-tm-item${s.done ? ' done' : ''}`}>
              <Checkbox disabled={!canEdit} checked={s.done} onChange={(e) => set({ [field]: d[field].map((x, j) => (j === i ? { ...x, done: e.target.checked } : x)) })} />
              <Input variant="borderless" disabled={!canEdit} value={s.t} onChange={(e) => set({ [field]: d[field].map((x, j) => (j === i ? { ...x, t: e.target.value } : x)) })} />
              {canEdit && <Button size="small" type="text" className="stx-tm-del" icon={<DeleteOutlined />} onClick={() => set({ [field]: d[field].filter((_, j) => j !== i) })} />}
            </motion.div>
          ))}
        </AnimatePresence>
        {!items(field).length && !canEdit && <div className="stx-tm-none">Nothing here</div>}
      </div>
      {canEdit && (
        <Input className="stx-tm-add" prefix={<PlusOutlined />} placeholder={`Add ${label.toLowerCase().replace(/s$/, '')} and press Enter`}
          onPressEnter={(e) => { const v = e.target.value.trim(); if (v) { set({ [field]: [...(d[field] || []), { id: uid(), t: v, done: false }] }); e.target.value = ''; } }} />
      )}
    </section>
  );
  const files = (field, label, icon, accept, hint) => (
    <div className="stx-tm-files">
      <div className="stx-tm-fh">{icon}<b>{label}</b><em>{items(field).length}</em></div>
      <div className="stx-tm-fgrid">
        {items(field).map((f, i) => (
          <div key={f.id} className="stx-tm-file">
            <a href={fileUrl(f.url)} target="_blank" rel="noreferrer" className="stx-tm-thumb">
              {/^image\//.test(f.mime || '') ? <img src={fileUrl(f.url)} alt={f.name} /> : <FileTextOutlined />}
            </a>
            <span title={f.name}>{f.name}</span>
            {canEdit && <Button size="small" type="text" className="stx-tm-fdel" icon={<DeleteOutlined />} onClick={() => set({ [field]: d[field].filter((_, j) => j !== i) })} />}
          </div>
        ))}
        {canEdit && (
          <Upload multiple accept={accept} showUploadList={false} beforeUpload={(f, all) => { if (f === all[0]) addFiles(all, field); return false; }}>
            <button type="button" className="stx-tm-drop"><CloudUploadOutlined /><b>Add</b><small>{hint}</small></button>
          </Upload>
        )}
        {!items(field).length && !canEdit && <div className="stx-tm-none">No files</div>}
      </div>
    </div>
  );
  const st = sOf(d.status);
  const pr = pOf(d.priority);
  const pct = progressOf(d);
  const over = d.due && d.status !== 'done' && dayjs(d.due).isBefore(dayjs());
  const hasItems = items('subtasks').length + items('checklist').length > 0;
  const field = (icon, label, node) => <div className="stx-tm-f"><label>{icon} {label}</label>{node}</div>;
  return (
    <Modal open={!!id} onCancel={close} footer={null} closable={false} width={1080} centered destroyOnClose
      className="stx-modal stx-tmodal" styles={{ content: { padding: 0 }, body: { padding: 0 } }}>
      {!doc && <div className="stx-tm-load"><div className="stx-shimmer" /><div className="stx-shimmer" /><div className="stx-shimmer" /></div>}
      {doc && (
        <div className="stx-tm" style={{ '--sc': st.color, '--pc': pr.color }}>
          <header className="stx-tm-head">
            <div className="stx-tm-top">
              <span className="stx-tm-ic"><CheckSquareOutlined /></span>
              <span className="stx-tm-crumb">Task</span>
              <SaveBadge state={saver.state} readOnly={!canEdit} onOverwrite={saver.overwrite} onReload={() => api.get(id).then((r) => { setDoc(r); setD(r.data || {}); setTitle(r.title); saver.setRev(r.rev); })} />
              <div className="stx-grow" />
              <Tooltip title="Comments"><Button className="stx-tm-gb" icon={<CommentOutlined />} onClick={() => setCm(true)}>{(doc.comments || []).length || ''}</Button></Tooltip>
              {canEdit && <Tooltip title="Duplicate"><Button className="stx-tm-gb" icon={<CopyOutlined />} onClick={async () => { try { await api.duplicate(doc.id); message.success('Duplicated'); } catch (e) { message.error(e.message); } }} /></Tooltip>}
              {canEdit && <Popconfirm title="Move this task to the recycle bin?" onConfirm={async () => { try { await api.remove(doc.id); onDeleted(doc.id); } catch (e) { message.error(e.message); } }}><Tooltip title="Delete"><Button className="stx-tm-gb danger" icon={<DeleteOutlined />} /></Tooltip></Popconfirm>}
              <Tooltip title="Close (Esc)"><Button className="stx-tm-gb" icon={<CloseOutlined />} onClick={close} /></Tooltip>
            </div>
            <Input.TextArea className="stx-tm-title" variant="borderless" autoSize={{ minRows: 1, maxRows: 3 }} disabled={!canEdit} value={title}
              onChange={(e) => { setTitle(e.target.value); newRef.current = e.target.value; saver.save({ title: e.target.value }); }} placeholder="Task title" />
            <div className="stx-tm-chips">
              <span className="stx-tm-chip" style={{ '--c': st.color }}><i />{st.label}</span>
              <span className="stx-tm-chip" style={{ '--c': pr.color }}><FlagOutlined />{pr.label}</span>
              {d.due && <span className={`stx-tm-chip${over ? ' bad' : ''}`}><CalendarOutlined />{over ? 'Overdue · ' : 'Due '}{dayjs(d.due).format('D MMM, h:mm a')}</span>}
              {d.reminder && <span className="stx-tm-chip"><BellOutlined />{dayjs(d.reminder).format('D MMM, h:mm a')}</span>}
              {d.recur && d.recur !== 'none' && <span className="stx-tm-chip"><RetweetOutlined />Repeats {d.recur}</span>}
              <span className="stx-tm-prog"><span style={{ width: `${pct}%` }} /></span><b className="stx-tm-pct">{pct}%</b>
            </div>
            {doc.review && doc.review.status && (
              <div className={`stx-review ${doc.review.status}`}><b>{doc.review.status === 'approved' ? 'Approved' : doc.review.status === 'changes' ? 'Changes requested' : 'Reviewed'}</b> <span>by {doc.review.byName}</span>{doc.review.note && <p>{doc.review.note}</p>}</div>
            )}
          </header>

          <div className="stx-tm-body">
            <main className="stx-tm-main">
              <section className="stx-tm-card" style={{ '--t': '#4f46e5' }}>
                <div className="stx-tm-ch"><span className="stx-tm-ci"><FileTextOutlined /></span><b>Description</b></div>
                <Input.TextArea className="stx-tm-desc" disabled={!canEdit} autoSize={{ minRows: 4, maxRows: 14 }} value={d.description || ''} onChange={(e) => set({ description: e.target.value })} placeholder="What needs to be done, links, notes…" />
              </section>
              <div className="stx-tm-two">
                {list('subtasks', 'Subtasks', <UnorderedListOutlined />, '#2563eb')}
                {list('checklist', 'Checklist', <CheckSquareOutlined />, '#16a34a')}
              </div>
              <section className="stx-tm-card" style={{ '--t': '#d97706' }}>
                <div className="stx-tm-ch"><span className="stx-tm-ci"><PaperClipOutlined /></span><b>Files</b><small className="stx-muted">up to 50 MB each</small></div>
                <div className="stx-tm-fcols">
                {files('images', 'Images', <PictureOutlined />, 'image/*', 'PNG, JPG')}
                {files('attachments', 'Attachments', <PaperClipOutlined />, undefined, 'PDF, Word, Excel…')}
                {files('evidence', 'Completion evidence', <SafetyCertificateOutlined />, undefined, 'Proof of done')}
                </div>
                {up > 0 && <Progress percent={up} size="small" status="active" strokeColor={{ from: '#4f46e5', to: '#06b6d4' }} />}
              </section>
            </main>

            <aside className="stx-tm-side">
              <section className="stx-tm-card stx-tm-pcard">
                <Progress type="circle" size={108} percent={pct} strokeWidth={9} strokeColor={{ '0%': '#4f46e5', '100%': '#22c55e' }} format={(p) => <span className="stx-tm-ring"><b>{p}%</b><small>done</small></span>} />
                <div className="stx-tm-pinfo">
                  <b>Progress</b>
                  <small>{hasItems ? `${doneOf('subtasks') + doneOf('checklist')} of ${items('subtasks').length + items('checklist').length} items done` : 'Drag to set'}</small>
                  {!hasItems && <Slider disabled={!canEdit} value={d.progress || 0} onChange={(v) => set({ progress: v })} />}
                </div>
              </section>
              <section className="stx-tm-card">
                {field(<FlagOutlined />, 'Status', (
                  <div className="stx-tm-pick">
                    {STATUSES.map((s) => <button key={s.key} type="button" disabled={!canEdit} style={{ '--c': s.color }} className={(d.status || 'todo') === s.key ? 'on' : ''} onClick={() => set({ status: s.key })}><i />{s.label}</button>)}
                  </div>
                ))}
                {field(<FlagOutlined />, 'Priority', (
                  <div className="stx-tm-pick four">
                    {PRIORITIES.map((s) => <button key={s.key} type="button" disabled={!canEdit} style={{ '--c': s.color }} className={(d.priority || 'medium') === s.key ? 'on' : ''} onClick={() => set({ priority: s.key })}><i />{s.label}</button>)}
                  </div>
                ))}
                {field(<CalendarOutlined />, 'Start date', <DatePicker disabled={!canEdit} showTime={{ format: 'h:mm a' }} format="D MMM YYYY, h:mm a" value={d.start ? dayjs(d.start) : null} onChange={(v) => set({ start: v ? v.toISOString() : null })} />)}
                {field(<CalendarOutlined />, 'Due date', <DatePicker status={over ? 'error' : undefined} disabled={!canEdit} showTime={{ format: 'h:mm a' }} format="D MMM YYYY, h:mm a" value={d.due ? dayjs(d.due) : null} onChange={(v) => set({ due: v ? v.toISOString() : null })} />)}
                {field(<BellOutlined />, 'Reminder', <DatePicker disabled={!canEdit} showTime={{ format: 'h:mm a' }} format="D MMM YYYY, h:mm a" value={d.reminder ? dayjs(d.reminder) : null} onChange={(v) => set({ reminder: v ? v.toISOString() : null, reminded: false })} />)}
                {field(<RetweetOutlined />, 'Repeat', <Select disabled={!canEdit} value={d.recur || 'none'} onChange={(v) => set({ recur: v })} options={[{ value: 'none', label: 'Does not repeat' }, { value: 'daily', label: 'Every day' }, { value: 'weekly', label: 'Every week' }, { value: 'monthly', label: 'Every month' }]} />)}
              </section>
              <section className="stx-tm-card stx-tm-act">
                <div><ClockCircleOutlined /> Created <b>{dayjs(doc.created).format('D MMM YYYY, h:mm a')}</b></div>
                <div><HistoryOutlined /> Last change by <b>{doc.updatedByName || '—'}</b> {dayjs(doc.updated).fromNow()}</div>
                <Button block icon={<CommentOutlined />} onClick={() => setCm(true)}>Comments {(doc.comments || []).length ? `(${doc.comments.length})` : ''}</Button>
              </section>
            </aside>
          </div>
        </div>
      )}
      <CommentsDrawer doc={doc} open={cm} onClose={() => setCm(false)} onChange={() => api.get(id).then((r) => setDoc((x) => ({ ...x, comments: r.comments, review: r.review })))} />
    </Modal>
  );
}
