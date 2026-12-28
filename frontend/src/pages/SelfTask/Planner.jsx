import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, DatePicker, Segmented, Checkbox, Input, Empty, message, Tooltip, Calendar, Badge } from 'antd';
import { LeftOutlined, RightOutlined, CalendarOutlined, DeleteOutlined, ArrowRightOutlined, BookOutlined, TeamOutlined, ClockCircleOutlined, CheckCircleOutlined, HourglassOutlined, RocketOutlined, CheckSquareOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import isoWeek from 'dayjs/plugin/isoWeek';
import { motion } from 'framer-motion';
import api from './api';
import RichEditor from './RichEditor';
import { useWs, useDocSaver, SaveBadge, useReducedMotion, StxEmpty } from './shared';

dayjs.extend(isoWeek);
const D = (d) => dayjs(d).format('YYYY-MM-DD');
const uid = () => Math.random().toString(36).slice(2, 10);
const LISTS = [
  { key: 'upcoming', label: 'Upcoming tasks', icon: <ClockCircleOutlined />, color: '#2563eb' },
  { key: 'completed', label: 'Completed work', icon: <CheckCircleOutlined />, color: '#16a34a' },
  { key: 'pending', label: 'Pending work', icon: <HourglassOutlined />, color: '#ea580c' },
  { key: 'tomorrow', label: "Tomorrow's plan", icon: <RocketOutlined />, color: '#7c3aed' },
];
const count = (d) => (d && d.data ? LISTS.reduce((a, l) => a + ((d.data[l.key] || []).length), 0) + (d.data.diary ? 1 : 0) + (d.data.meetings ? 1 : 0) : 0);

export default function Planner() {
  const ws = useWs();
  const [mode, setMode] = useState(() => localStorage.getItem('stx.planMode') || 'day');
  const [day, setDay] = useState(dayjs());
  const [days, setDays] = useState({}); // YYYY-MM-DD -> doc
  const [tasks, setTasks] = useState([]);
  useEffect(() => localStorage.setItem('stx.planMode', mode), [mode]);

  const range = mode === 'day' ? [day, day] : mode === 'week' ? [day.startOf('isoWeek'), day.endOf('isoWeek')] : [day.startOf('month').startOf('isoWeek'), day.endOf('month').endOf('isoWeek')];
  const from = D(range[0]);
  const to = D(range[1]);
  const load = useCallback(async () => {
    try {
      const [r, t] = await Promise.all([api.list({ owner: ws.ownerId, kind: 'planner', from, to }), api.list({ owner: ws.ownerId, kind: 'task' })]);
      setDays((x) => { const n = { ...x }; r.rows.forEach((d) => { n[d.day] = d; }); return n; });
      setTasks(t.rows);
    } catch (e) { message.error(e.message); }
  }, [ws.ownerId, from, to]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setDays({}); }, [ws.ownerId]);
  useEffect(() => ws.onLive('planner', load), [ws, load]);

  const step = (n) => setDay((d) => d.add(n, mode === 'day' ? 'day' : mode === 'week' ? 'week' : 'month'));
  return (
    <div className="stx-planner">
      <div className="stx-subbar">
        <Segmented value={mode} onChange={setMode} options={[{ value: 'day', label: 'Daily' }, { value: 'week', label: 'Weekly' }, { value: 'month', label: 'Monthly' }]} />
        <div className="stx-datenav">
          <Button size="small" shape="circle" icon={<LeftOutlined />} onClick={() => step(-1)} />
          <DatePicker size="small" allowClear={false} value={day} onChange={(v) => v && setDay(v)} picker={mode === 'month' ? 'month' : mode === 'week' ? 'week' : 'date'} format={mode === 'day' ? 'ddd, D MMM YYYY' : mode === 'week' ? '[Week of] D MMM' : 'MMMM YYYY'} />
          <Button size="small" shape="circle" icon={<RightOutlined />} onClick={() => step(1)} />
          <Button size="small" onClick={() => setDay(dayjs())}>Today</Button>
        </div>
      </div>
      {mode === 'day' && <DayView key={`${ws.ownerId}-${D(day)}`} date={D(day)} doc={days[D(day)]} tasks={tasks} onDoc={(d) => setDays((x) => ({ ...x, [d.day]: d }))} onNext={() => setDay((d) => d.add(1, 'day'))} />}
      {mode === 'week' && (
        <div className="stx-week">
          {Array.from({ length: 7 }, (_, i) => range[0].add(i, 'day')).map((d) => {
            const doc = days[D(d)];
            const dueN = tasks.filter((t) => t.data && t.data.due && dayjs(t.data.due).isSame(d, 'day')).length;
            return (
              <motion.div key={D(d)} className={`stx-wday${d.isSame(dayjs(), 'day') ? ' today' : ''}`} whileHover={{ y: -3 }} onClick={() => { setDay(d); setMode('day'); }}>
                <div className="stx-wday-h"><b>{d.format('ddd')}</b><span>{d.format('D MMM')}</span></div>
                {LISTS.map((l) => (doc && doc.data && (doc.data[l.key] || []).length ? (
                  <div key={l.key} className="stx-wl" style={{ '--c': l.color }}><i />{l.label}<em>{doc.data[l.key].length}</em>
                    <ul>{doc.data[l.key].slice(0, 3).map((x) => <li key={x.id} className={x.done ? 'done' : ''}>{x.t}</li>)}</ul>
                  </div>
                ) : null))}
                {doc && doc.data && doc.data.diary && <div className="stx-wl" style={{ '--c': '#0891b2' }}><i />Work diary ✓</div>}
                {dueN > 0 && <div className="stx-wl" style={{ '--c': '#dc2626' }}><i />Tasks due<em>{dueN}</em></div>}
                {!count(doc) && !dueN && <span className="stx-muted">Nothing planned</span>}
              </motion.div>
            );
          })}
        </div>
      )}
      {mode === 'month' && (
        <div className="stx-cal">
          <Calendar value={day} onSelect={(d, info) => { setDay(d); if (info.source === 'date') setMode('day'); }} onPanelChange={(d) => setDay(d)}
            cellRender={(d, info) => {
              if (info.type !== 'date') return info.originNode;
              const doc = days[D(d)];
              const n = count(doc);
              const done = doc && doc.data ? (doc.data.completed || []).length : 0;
              const dueN = tasks.filter((t) => t.data && t.data.due && dayjs(t.data.due).isSame(d, 'day')).length;
              return <div className="stx-mcell">{n > 0 && <Badge color="#6366f1" text={`${n} entries`} />}{done > 0 && <Badge color="#16a34a" text={`${done} done`} />}{dueN > 0 && <Badge color="#dc2626" text={`${dueN} due`} />}</div>;
            }} />
        </div>
      )}
    </div>
  );
}

function DayView({ date, doc: initial, tasks, onDoc, onNext }) {
  const ws = useWs();
  const reduce = useReducedMotion();
  const [doc, setDoc] = useState(initial || null);
  const [data, setData] = useState((initial && initial.data) || {});
  const creating = useRef(null);
  const saver = useDocSaver(doc, { onSaved: (r) => { setDoc((d) => ({ ...d, rev: r.rev })); onDoc(r); } });
  const canEdit = ws.isOwn || (doc && (doc.perms || []).includes('edit'));
  useEffect(() => {
    if (initial && (!doc || initial.id !== doc.id)) {
      api.get(initial.id).then((r) => { setDoc(r); setData(r.data || {}); latest.current = r.data || {}; }).catch(() => {});
    }
  }, [initial && initial.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const latest = useRef(data);
  // the day's document is made on the first change, with that change in it; edits typed
  // while it is being made are sent right after (the saver only knows the doc once it exists)
  const ensure = (first) => {
    if (!creating.current) {
      creating.current = api.create({ kind: 'planner', day: date, title: date, data: first }).then(async (r) => {
        let d = r;
        if (latest.current !== first) d = await api.update(r.id, { data: latest.current }).catch(() => r);
        setDoc(d);
        onDoc(d);
        return d;
      });
      creating.current.catch((e) => { creating.current = null; message.error(e.message); });
    }
    return creating.current;
  };
  const set = (patch) => {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    setData(next);
    if (!doc) ensure(next);
    else saver.save({ data: next });
  };
  const moveToTomorrow = async () => {
    const left = [...(data.pending || []), ...(data.tomorrow || [])].filter((x) => !x.done);
    if (!left.length) { message.info('Nothing pending to move'); return; }
    try {
      const nextDay = D(dayjs(date).add(1, 'day'));
      const nd = await api.create({ kind: 'planner', day: nextDay, title: nextDay, data: {} });
      const full = await api.get(nd.id);
      const upcoming = [...((full.data && full.data.upcoming) || []), ...left.map((x) => ({ ...x, id: uid(), done: false, from: date }))];
      await api.update(nd.id, { data: { ...(full.data || {}), upcoming } });
      message.success(`${left.length} item${left.length > 1 ? 's' : ''} moved to ${dayjs(nextDay).format('D MMM')}`);
      onNext();
    } catch (e) { message.error(e.message); }
  };
  const due = tasks.filter((t) => t.data && t.data.due && dayjs(t.data.due).isSame(dayjs(date), 'day'));
  const card = (k, title, icon, color, body) => (
    <motion.section key={k} className="stx-pcard" style={{ '--c': color }} {...(reduce ? {} : { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 } })}>
      <header><span className="stx-pcard-ic">{icon}</span><b>{title}</b></header>
      {body}
    </motion.section>
  );
  const list = (l) => card(l.key, l.label, l.icon, l.color, (
    <div className="stx-plist">
      {(data[l.key] || []).map((x, i) => (
        <div key={x.id} className={`stx-sub${x.done ? ' done' : ''}`}>
          <Checkbox disabled={!canEdit} checked={x.done} onChange={(e) => set({ [l.key]: data[l.key].map((y, j) => (j === i ? { ...y, done: e.target.checked } : y)) })} />
          <Input variant="borderless" disabled={!canEdit} value={x.t} onChange={(e) => set({ [l.key]: data[l.key].map((y, j) => (j === i ? { ...y, t: e.target.value } : y)) })} />
          {x.from && <Tooltip title={`Moved from ${dayjs(x.from).format('D MMM')}`}><small className="stx-muted">↪</small></Tooltip>}
          {canEdit && <Button size="small" type="text" icon={<DeleteOutlined />} onClick={() => set({ [l.key]: data[l.key].filter((_, j) => j !== i) })} />}
        </div>
      ))}
      {canEdit && <Input size="small" placeholder="+ Add and press Enter" onPressEnter={(e) => { const v = e.target.value.trim(); if (v) { set({ [l.key]: [...(data[l.key] || []), { id: uid(), t: v, done: false }] }); e.target.value = ''; } }} />}
      {!canEdit && !(data[l.key] || []).length && <span className="stx-muted">—</span>}
    </div>
  ));
  return (
    <div className="stx-day">
      <div className="stx-day-h">
        <div><b>{dayjs(date).format('dddd, D MMMM YYYY')}</b>{dayjs(date).isSame(dayjs(), 'day') && <span className="stx-today">Today</span>}</div>
        <SaveBadge state={saver.state} readOnly={!canEdit} onOverwrite={saver.overwrite} onReload={() => doc && api.get(doc.id).then((r) => { setDoc(r); setData(r.data || {}); saver.setRev(r.rev); })} />
        {canEdit && <Button size="small" icon={<ArrowRightOutlined />} onClick={moveToTomorrow}>Move pending to tomorrow</Button>}
      </div>
      <div className="stx-day-grid">
        {card('diary', 'Work diary', <BookOutlined />, '#0891b2', <RichEditor key={`d-${date}`} compact html={data.diary || ''} editable={canEdit} onChange={(h) => set({ diary: h })} placeholder="What did you work on today?" attachTo={doc && doc.id} />)}
        {card('meetings', 'Meeting notes', <TeamOutlined />, '#db2777', <RichEditor key={`m-${date}`} compact html={data.meetings || ''} editable={canEdit} onChange={(h) => set({ meetings: h })} placeholder="Meetings, decisions, action items…" attachTo={doc && doc.id} />)}
        {LISTS.map(list)}
        {card('due', `My Tasks due this day (${due.length})`, <CheckSquareOutlined />, '#dc2626', due.length ? (
          <ul className="stx-duelist">{due.map((t) => <li key={t.id} className={t.data.status === 'done' ? 'done' : ''}><i style={{ background: t.data.status === 'done' ? '#16a34a' : '#dc2626' }} />{t.title}<small>{dayjs(t.data.due).format('h:mm a')}</small></li>)}</ul>
        ) : <StxEmpty kind="task" size="sm" title="No task due" />)}
      </div>
    </div>
  );
}
export { CalendarOutlined };
