import React, { useMemo, useState } from 'react';
import { Alert, message, Modal } from 'antd';
import {
  AlertOutlined, ClockCircleOutlined, FireOutlined, CheckCircleOutlined, SearchOutlined, ReloadOutlined,
  DownOutlined, UserOutlined, SendOutlined, SmileOutlined, HistoryOutlined,
} from '@ant-design/icons';
import lmsApi from '../api';
import SlaTimer from '@/components/SlaTimer';
import PeoplePicker from '@/pages/AttendanceErp/admin/PeoplePicker';
import { useLoad, Loading, res, fmtDayTime, errText } from './shared';
import './escalations.css';

// Staff escalations (LMS testing report #01): Support raises a ticket against
// the office staff member responsible for an incomplete / overdue task.
// Management sees every one; the task owner is not changed. Each row keeps
// raised / resolved timestamps, the time taken and the 48 h timer.
// 2027-01-02: premium redesign — all rows load once, so the KPI cards always
// show the full counts and work as filters; people picker for the staff member.

const hrs = (h) => (h == null ? '—' : h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${h} h` : `${Math.round((h / 24) * 10) / 10} days`);
const initials = (n) => String(n || '?').split(' ').filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
const PRI = { Urgent: '#DC2626', High: '#EA580C', Medium: '#CA8A04', Low: '#16A34A' };
const FILTERS = [
  { k: 'open', l: 'Open', test: (r) => r.status !== 'Resolved' },
  { k: 'overdue', l: 'Task overdue', test: (r) => r.taskOverdue },
  { k: 'breached', l: '48 h breached', test: (r) => r.breached },
  { k: 'resolved', l: 'Resolved', test: (r) => r.status === 'Resolved' },
  { k: 'all', l: 'All', test: () => true },
];

function RaiseForm({ staff, onDone }) {
  const blank = { againstId: '', task: '', details: '', taskDueAt: '', priority: 'High' };
  const [f, setF] = useState(blank);
  const [busy, setBusy] = useState(false);
  const groups = useMemo(() => {
    const m = {};
    staff.forEach((s) => { (m[s.role || 'Staff'] = m[s.role || 'Staff'] || []).push({ _id: s.id, name: s.name, role: s.role }); });
    return Object.keys(m).sort().map((k) => ({ label: k, list: m[k] }));
  }, [staff]);
  const go = async () => {
    if (!f.againstId) return message.warning('Pick the responsible staff member.');
    if (f.task.trim().length < 3) return message.warning('Describe the pending task.');
    setBusy(true);
    try {
      const r = await lmsApi.smEscalationCreate({ ...f, taskDueAt: f.taskDueAt ? new Date(f.taskDueAt).toISOString() : undefined });
      if (r && r.success === false) throw new Error(r.message);
      message.success(r.message || 'Escalation raised.');
      setF(blank);
      onDone();
    } catch (e) {
      message.error(errText(e, 'Could not raise it.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="esc-card esc-raise" aria-label="Raise an escalation">
      <div className="esc-raise-h">
        <i><AlertOutlined /></i>
        <span><b>Raise an escalation</b><small>Visible to management · the task owner is not changed</small></span>
      </div>
      <div className="esc-raise-b">
        <div className="esc-fld"><span><UserOutlined /> Responsible staff member</span>
          <PeoplePicker groups={groups} value={f.againstId ? [f.againstId] : []} onChange={(ids) => setF({ ...f, againstId: ids[ids.length - 1] || '' })} multi={false} placeholder="Pick a staff member…" sub={(p) => p.role || ''} />
        </div>
        <label className="esc-fld"><span>Pending task</span>
          <input value={f.task} maxLength={300} onChange={(e) => setF({ ...f, task: e.target.value })} placeholder="e.g. Upload Week 6 recordings for OCT262330PM" />
        </label>
        <label className="esc-fld"><span>Details / evidence <em>(optional)</em></span>
          <textarea rows={3} value={f.details} onChange={(e) => setF({ ...f, details: e.target.value })} placeholder="What is missing, since when, what was tried" />
        </label>
        <label className="esc-fld"><span><ClockCircleOutlined /> Task was due <em>(optional)</em></span>
          <input type="datetime-local" value={f.taskDueAt} onChange={(e) => setF({ ...f, taskDueAt: e.target.value })} />
        </label>
        <div className="esc-fld"><span>Priority</span>
          <div className="esc-pri" role="group" aria-label="Priority">
            {['Urgent', 'High', 'Medium', 'Low'].map((p) => (
              <button key={p} type="button" className={f.priority === p ? 'on' : ''} style={{ '--c': PRI[p] }} onClick={() => setF({ ...f, priority: p })}><i />{p}</button>
            ))}
          </div>
        </div>
        <button type="button" className="esc-go" disabled={busy} onClick={go}><SendOutlined /> {busy ? 'Raising…' : 'Raise escalation'}</button>
      </div>
    </section>
  );
}

export default function SMEscalations() {
  const [filter, setFilter] = useState('open');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);
  const { data, loading, error, reload } = useLoad(async () => res(await lmsApi.smEscalations('all')), []);
  const rowsAll = (data && data.rows) || [];
  const counts = useMemo(() => Object.fromEntries(FILTERS.map((x) => [x.k, rowsAll.filter(x.test).length])), [rowsAll]);
  if (loading && !data) return <Loading />;
  if (error) return <Alert type="error" showIcon message={error} style={{ margin: 24 }} />;
  const fx = FILTERS.find((x) => x.k === filter) || FILTERS[0];
  const needle = q.trim().toLowerCase();
  const rows = rowsAll.filter(fx.test).filter((r) => !needle || `${r.code} ${r.against} ${r.task} ${r.raisedBy}`.toLowerCase().includes(needle));
  const act = async (r, body, ok) => {
    try {
      const out = await lmsApi.smEscalationUpdate(r.id, body);
      if (out && out.success === false) throw new Error(out.message);
      message.success(ok);
      setOpen(null);
      reload();
    } catch (e) {
      message.error(errText(e, 'Could not update.'));
    }
  };
  const resolve = (r) => {
    let note = '';
    Modal.confirm({
      title: `Resolve ${r.code}?`,
      content: <textarea className="ld-inp" style={{ width: '100%', height: 70, padding: 8 }} placeholder="What was done (kept in the history)" onChange={(e) => { note = e.target.value; }} />,
      okText: 'Resolve',
      onOk: () => act(r, { resolve: true, note }, 'Resolved.'),
    });
  };
  const KPI = [
    { k: 'open', l: 'Open', v: counts.open, hint: 'waiting for a fix', I: AlertOutlined, c: '#6366F1' },
    { k: 'overdue', l: 'Task overdue', v: counts.overdue, hint: 'past the task due time', I: ClockCircleOutlined, c: '#D97706' },
    { k: 'breached', l: '48 h breached', v: counts.breached, hint: 'open for over 48 hours', I: FireOutlined, c: '#DC2626' },
    { k: 'resolved', l: 'Resolved', v: counts.resolved, hint: 'closed with a note', I: CheckCircleOutlined, c: '#059669' },
  ];
  const maxOpen = Math.max(1, ...data.byStaff.map((s) => s.open));
  return (
    <div className="ld-page sm"><div className="esc-page">
      <header className="esc-hero">
        <i className="esc-hero-ic"><AlertOutlined /></i>
        <div>
          <h1>Staff escalations</h1>
          <p>Internal accountability — tasks that are incomplete, overdue or breached</p>
        </div>
        <button type="button" className="esc-ghost" onClick={reload} disabled={loading}><ReloadOutlined spin={loading} /> Refresh</button>
      </header>

      <div className="esc-kpis">
        {KPI.map(({ k, l, v, hint, I, c }) => (
          <button key={k} type="button" className={`esc-kpi${filter === k ? ' on' : ''}`} style={{ '--c': c }} onClick={() => setFilter(filter === k ? 'all' : k)} aria-pressed={filter === k}>
            <span className="esc-kpi-top"><i><I /></i><small>{l}</small></span>
            <b>{v}</b>
            <em>{hint}</em>
          </button>
        ))}
      </div>

      <div className="esc-grid">
        <section className="esc-card" aria-label="Escalations">
          <div className="esc-list-h">
            <div className="esc-list-t"><b>Escalations</b><span>{rows.length} shown</span></div>
            <label className="esc-search"><SearchOutlined /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search ticket, person or task…" /></label>
          </div>
          <div className="esc-tabs" role="tablist">
            {FILTERS.map((x) => (
              <button key={x.k} type="button" role="tab" aria-selected={filter === x.k} className={filter === x.k ? 'on' : ''} onClick={() => setFilter(x.k)}>{x.l}<em>{counts[x.k]}</em></button>
            ))}
          </div>

          {rows.length === 0 ? (
            <div className="esc-empty">
              <i>{filter === 'resolved' ? <HistoryOutlined /> : <SmileOutlined />}</i>
              <b>{needle ? `Nothing matches “${q}”` : filter === 'resolved' ? 'Nothing resolved yet' : filter === 'all' ? 'No escalations yet' : 'All clear — nothing to chase'}</b>
              <small>{needle ? 'Try another name, ticket number or task.' : 'When a staff task is missed, raise it from the form on the right — management sees it here with a 48 h timer.'}</small>
            </div>
          ) : (
            <div className="esc-rows">
              <div className="esc-row esc-row-h" aria-hidden="true"><span>Ticket</span><span>Against · task</span><span>Task due</span><span>Raised</span><span>Timer</span><span>Time taken</span><span /></div>
              {rows.map((r) => (
                <div key={r.id} className={`esc-item${open === r.id ? ' open' : ''}${r.status === 'Resolved' ? ' done' : r.breached ? ' hot' : ''}`}>
                  <div className="esc-row">
                    <span className="esc-code">
                      <button type="button" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}><DownOutlined className="esc-caret" />{r.code}</button>
                      <em className="esc-pri-b" style={{ '--c': PRI[r.priority] || '#64748b' }}>{r.priority}</em>
                    </span>
                    <span className="esc-who">
                      <i>{initials(r.against)}</i>
                      <span><b>{r.against}</b><small title={r.task}>{r.task}</small></span>
                    </span>
                    <span className="esc-cell">{r.taskDueAt ? <><b className={r.taskOverdue ? 'bad' : ''}>{fmtDayTime(r.taskDueAt)}</b>{r.taskOverdue && <small className="bad">overdue</small>}</> : <small>—</small>}</span>
                    <span className="esc-cell"><b>{fmtDayTime(r.raisedAt)}</b><small>by {r.raisedBy}</small></span>
                    <span className="esc-cell"><SlaTimer created={r.raisedAt} slaDueAt={r.slaDueAt} status={r.status} /></span>
                    <span className="esc-cell"><b>{hrs(r.elapsedHours)}</b>{r.resolvedAt ? <small>resolved {fmtDayTime(r.resolvedAt)}</small> : <small>still open</small>}</span>
                    <span className="esc-act">
                      {r.status === 'Resolved'
                        ? <button type="button" className="esc-ghost sm" onClick={() => act(r, { reopen: true }, 'Reopened.')}>Reopen</button>
                        : <button type="button" className="esc-solve" onClick={() => resolve(r)}><CheckCircleOutlined /> Resolve</button>}
                    </span>
                  </div>
                  {open === r.id && (
                    <div className="esc-more">
                      {r.details && <p className="esc-det">{r.details}</p>}
                      <ol className="esc-tl">
                        {r.history.map((h, i) => <li key={i}><b>{h.action}</b><span>{fmtDayTime(h.at)} · {h.by}</span>{h.note && <em>{h.note}</em>}</li>)}
                      </ol>
                      {r.resolution && <div className="esc-res"><CheckCircleOutlined /> <span><b>Resolution</b> {r.resolution}{r.resolvedBy ? ` — ${r.resolvedBy}` : ''}</span></div>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="esc-side">
          <RaiseForm staff={data.staff} onDone={reload} />
          <section className="esc-card esc-staff" aria-label="Open by staff member">
            <div className="esc-list-t"><b>Open by staff member</b><span>{data.byStaff.length} people</span></div>
            {data.byStaff.length ? data.byStaff.map((s) => (
              <div key={s.name} className="esc-st">
                <i>{initials(s.name)}</i>
                <span className="esc-st-tx">
                  <b>{s.name}</b>
                  <span className="esc-bar"><span style={{ width: `${(s.open / maxOpen) * 100}%` }} /></span>
                  <small>{s.open} open{s.overdue ? ` · ${s.overdue} overdue` : ''}{s.breached ? ` · ${s.breached} over 48 h` : ''}</small>
                </span>
              </div>
            )) : <div className="esc-mini-empty"><CheckCircleOutlined /> Nobody has an open escalation</div>}
          </section>
        </div>
      </div>
    </div></div>
  );
}
