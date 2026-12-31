import React, { useEffect, useState } from 'react';
import { Alert, DatePicker, Image, Modal, Popconfirm, Popover, message } from 'antd';
import dayjs from 'dayjs';
import { useSelector } from 'react-redux';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { BASE_URL } from '@/config/serverApiConfig';
import lmsApi from '../api';
import { request } from '@/request';
import { SMPage, useLoad, Loading, res, fmtDayTime, shortName, errText } from './shared';
import './tickets.css';
import { DeptStrip, TicketReport, deptOfTicket } from './TicketInsights';
import LinkedMessages from '@/pages/Communication/LinkedMessages';
import { deptName, teamName } from '@/config/roles';
import TicketDashboard, { T_PRI_C, T_PRI_L, T_STAGE_C } from './TicketDashboard';
import { Avatar } from '@/pages/AttendanceErp/admin/TaskDashboard';
import { DashHero } from '@/pages/AttendanceErp/admin/TaskDashboard';
import { AppstoreOutlined, UnorderedListOutlined, ProjectOutlined, BarChartOutlined, FolderOpenOutlined, WarningOutlined, FieldTimeOutlined, CheckCircleOutlined, SettingOutlined, DownloadOutlined } from '@ant-design/icons';
import { PeriodFilter, usePeriod, periodRange as lmsRange } from '@/components/LmsUi/Insights';

// S3 — ticket queue with SLA: filter pills (open / SLA at risk / unassigned
// / waiting / restricted), table with P-level, owner, workflow status and SLA,
// detail with the 6-step workflow, category / priority / owner / next action,
// evidence, internal note, escalate, reply and "Move to <next step>".

const STAGES = ['New', 'Triaged', 'Assigned', 'In progress', 'Resolved', 'Closed'];
const PCHIP = { P0: 'red', P1: 'red', P2: 'gray', P3: 'gray' };
const PRIORITIES = [['Urgent', 'P0 — Critical'], ['High', 'P1 — High'], ['Medium', 'P2 — Normal'], ['Low', 'P3 — Low']];
const CATEGORIES = ['Live class / join', 'Camera issue', 'Login / Technical', 'Attendance', 'Assessment', 'Recording / material', 'Project', 'Payment / Fees', 'Certificate', 'How-to', 'Other'];
const statusLabel = (t) => (t.waiting ? `Waiting · ${t.waiting}` : t.stage);
// live SLA clock: the server sends dueAt; the browser counts it down every
// second (state flips to risk / breached on its own, no reload needed)
const SLA_TOTAL_MS = 48 * 3600 * 1000;
const p2 = (n) => String(n).padStart(2, '0');
const clock = (ms) => {
  const sec = Math.floor(Math.abs(ms) / 1000);
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  return `${d ? `${d}d ` : ''}${p2(h)}h ${p2(Math.floor((sec % 3600) / 60))}m ${p2(sec % 60)}s`;
};
function liveSla(sla, now) {
  if (!sla || !sla.dueAt || ['done', 'paused'].includes(sla.state)) return sla;
  const left = new Date(sla.dueAt).getTime() - now;
  if (left < 0) return { ...sla, state: 'breached', label: `Breached ${clock(left)}` };
  return { ...sla, state: left < SLA_TOTAL_MS * 0.25 ? 'risk' : 'ok', label: `${clock(left)} left` };
}
function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}
const slaColor = (st) => (st === 'breached' ? '#991b1b' : st === 'risk' ? '#9a3412' : undefined);
// stored as "public/uploads/tickets/…" — relative to the backend, not the page
const fileUrl = (u) => (!u ? '' : /^(https?:|blob:|data:)/.test(u) ? u : `${BASE_URL}${String(u).replace(/^\//, '')}`);
const isImg = (a) => /\.(png|jpe?g|gif|webp|bmp)(\?|$)/i.test(String(a.url || '')) || /\.(png|jpe?g|gif|webp|bmp)$/i.test(String(a.name || ''));
const toLocal = (v) => {
  if (!v) return '';
  const d = new Date(v);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

// §13.4 problem record on one ticket: linked PRB, or link to an open one /
// open a new one from this ticket
function ProblemLink({ t, problems, onSaved }) {
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState(false);
  const open = problems.filter((p) => p.status !== 'Resolved');
  const run = async (fn, ok) => {
    setBusy(true);
    try {
      const r = await fn();
      if (r && r.success === false) throw new Error(r.message);
      message.success((r && r.message) || ok);
      onSaved();
    } catch (e) {
      message.error(errText(e, 'Failed.'));
    } finally {
      setBusy(false);
    }
  };
  if (t.problem) {
    const p = problems.find((x) => x.id === t.problem.id);
    return (
      <div style={{ fontSize: 13, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        Problem record <b>{t.problem.code}</b>{p ? ` · ${p.title} · ${p.status}` : ''}
        <button type="button" className="ld-btn2 xs" disabled={busy} onClick={() => run(() => lmsApi.smProblemUpdate(t.problem.id, { unlinkTicket: t.id }), 'Unlinked.')}>Unlink</button>
      </div>
    );
  }
  return (
    <div className="tq-prb">
      <span className="tq-prb-help">Same issue as other tickets? Link it, and one answer goes to all of them.</span>
      <div className="tq-prb-row">
        <select className="ld-inp" aria-label="Repeated problem" value={pick} disabled={!open.length} onChange={(e) => setPick(e.target.value)}>
          <option value="">{open.length ? 'Choose a repeated problem…' : 'No open repeated problem yet'}</option>
          {open.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.title}</option>)}
        </select>
        <button type="button" className="ld-btn" disabled={busy || !pick} onClick={() => run(() => lmsApi.smProblemUpdate(pick, { linkTicket: t.id }), 'Linked.')}>Link</button>
      </div>
      <button type="button" className="tq-prb-new" disabled={busy} onClick={() => run(() => lmsApi.smProblemCreate({ title: t.subject, category: t.category, ticketIds: [t.id] }), 'Problem opened.')}>+ Start a new repeated problem from this ticket</button>
    </div>
  );
}

// §13.4 problems view: records, linked tickets, "3+ tickets same category"
// suggestions, and Resolve — which answers every linked open ticket
function Problems({ data, reload }) {
  const [sel, setSel] = useState('');
  const [f, setF] = useState({});
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState('');
  const cur = data.rows.find((p) => p.id === sel) || data.rows.find((p) => p.status !== 'Resolved') || data.rows[0];
  useEffect(() => {
    if (cur) setF({ rootCause: cur.rootCause, workaround: cur.workaround });
    setAnswer('');
  }, [cur && cur.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (key, fn, ok) => {
    setBusy(key);
    try {
      const r = await fn();
      if (r && r.success === false) throw new Error(r.message);
      message.success((r && r.message) || ok);
      reload();
    } catch (e) {
      message.error(errText(e, 'Failed.'));
    } finally {
      setBusy('');
    }
  };
  return (
    <div className="sm-g" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 460px', gap: 14, flex: 1, minHeight: 0 }}>
      <section className="ld-card" aria-label="Problem records">
        {data.suggestions.length > 0 && (
          <div className="ld-warn" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <b>Suggested problems (3+ open tickets, same category, 72h)</b>
            {data.suggestions.map((s) => (
              <span key={s.category} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                {s.category} · {s.count} tickets ({s.subjects.join(' / ').slice(0, 80)})
                <button type="button" className="ld-btn2 xs" disabled={!!busy} onClick={() => run('sug', () => lmsApi.smProblemCreate({ title: `${s.category}: ${s.subjects[0] || 'repeated issue'}`.slice(0, 200), category: s.category, ticketIds: s.ticketIds }), 'Problem opened.')}>Open PRB + link {s.count}</button>
              </span>
            ))}
          </div>
        )}
        <div style={{ overflowX: 'auto' }}>
          <table className="ld-table">
            <thead><tr><th>PRB</th><th>Problem</th><th>Category</th><th>Tickets</th><th>Status</th></tr></thead>
            <tbody>
              {data.rows.length === 0 && <tr><td colSpan={5} className="ld-muted">No problem record yet · click "New problem from this ticket" on a ticket.</td></tr>}
              {data.rows.map((p) => (
                <tr key={p.id} className={`click${cur && cur.id === p.id ? ' sm-rowsel' : ''}`} onClick={() => setSel(p.id)}>
                  <td><b>{p.code}</b></td>
                  <td>{p.title}</td>
                  <td>{p.category || '—'}</td>
                  <td>{p.tickets.length} · {p.tickets.filter((x) => x.status !== 'Resolved').length} open</td>
                  <td><span className={`ld-chip ${p.status === 'Resolved' ? 'hai' : p.status === 'Known error' ? 'adh' : 'naya'}`}>{p.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="ld-muted" style={{ fontSize: 12, marginTop: 'auto' }}>One root cause, many tickets · resolving the PRB sends the same answer to every linked open ticket — the learner can still confirm / reopen</div>
      </section>
      {cur ? (
        <section className="ld-card" aria-label="Problem detail">
          <div className="ld-hd"><b style={{ fontSize: 15 }}>{cur.code} · {cur.title}</b><span className="ld-chip gray">{cur.status}</span></div>
          <label className="ld-label">Root cause<textarea className="ld-inp" style={{ height: 56, padding: 8, resize: 'none' }} disabled={cur.status === 'Resolved'} value={f.rootCause || ''} onChange={(e) => setF({ ...f, rootCause: e.target.value })} /></label>
          <label className="ld-label">Workaround (goes into the linked tickets' internal note)<textarea className="ld-inp" style={{ height: 56, padding: 8, resize: 'none' }} disabled={cur.status === 'Resolved'} value={f.workaround || ''} onChange={(e) => setF({ ...f, workaround: e.target.value })} /></label>
          {cur.status !== 'Resolved' && (
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="ld-btn2" disabled={!!busy} onClick={() => run('save', () => lmsApi.smProblemUpdate(cur.id, f), 'Saved.')}>Save</button>
              <button type="button" className="ld-btn2" disabled={!!busy || cur.status === 'Known error'} onClick={() => run('ke', () => lmsApi.smProblemUpdate(cur.id, { ...f, status: 'Known error' }), 'Marked known error.')}>Mark known error</button>
            </div>
          )}
          <div className="sm-cap">Linked tickets · {cur.tickets.length}</div>
          <div style={{ fontSize: 13, display: 'flex', flexDirection: 'column', gap: 3 }}>
            {cur.tickets.length === 0 && <span className="ld-muted">No ticket linked.</span>}
            {cur.tickets.map((x) => <span key={x.id}><b>{x.code}</b> · {shortName(x.learner)} · {x.subject} · <span className="ld-muted">{x.status}</span></span>)}
          </div>
          {cur.status === 'Resolved' ? (
            <div className="ld-soft"><b>Resolution:</b> {cur.resolution}<div className="ld-muted" style={{ fontSize: 12 }}>{fmtDayTime(cur.resolvedAt)}</div></div>
          ) : (
            <>
              <label className="ld-label">Answer to learners (sab linked tickets par)<textarea className="ld-inp" style={{ height: 64, padding: 8, resize: 'none' }} placeholder="Fixed: BBB server update — please rejoin with Chrome." value={answer} onChange={(e) => setAnswer(e.target.value)} /></label>
              <button type="button" className="ld-btn" style={{ marginTop: 'auto' }} disabled={!!busy || answer.trim().length < 5} onClick={() => run('res', () => lmsApi.smProblemUpdate(cur.id, { resolve: answer.trim() }), 'Resolved.')}>Resolve {cur.code} + {cur.tickets.filter((x) => x.status !== 'Resolved').length} linked tickets</button>
            </>
          )}
        </section>
      ) : <section className="ld-card"><div className="ld-empty">Pick a problem.</div></section>}
    </div>
  );
}


// owner / Super Admin / Admin can delete a ticket (user ask 2026-12-15)
const ADMIN_ROLES = ['owner', 'Super Admin', 'Admin'];
const canDelete = (me) => !!me && ADMIN_ROLES.includes(me.role);
async function deleteTicket(t, done) {
  const r = await lmsApi.smTicketRemove(t.id).catch((e) => ({ success: false, message: errText(e, 'Could not delete the ticket.') }));
  if (!r || r.success === false) return message.error((r && r.message) || 'Could not delete the ticket.');
  message.success(`${t.code} deleted.`);
  if (done) done();
}
function DeleteTicket({ t, onDone, small }) {
  return (
    <Popconfirm
      title={`Delete ${t.code}?`}
      description="It leaves every ticket list. This cannot be undone here."
      okText="Delete"
      okButtonProps={{ danger: true }}
      cancelText="Keep"
      onConfirm={() => deleteTicket(t, onDone)}
    >
      <button type="button" className={`tq-del${small ? ' sm' : ''}`} title="Delete ticket" aria-label={`Delete ticket ${t.code}`} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6M14 11v6" /></svg>
        {!small && <span>Delete</span>}
      </button>
    </Popconfirm>
  );
}

// Support → Teacher transfer waits for owner / Super Admin / Admin approval (2026-12-21)
const APPROVERS = ['owner', 'Super Admin', 'Admin'];

// Edit / Update a ticket from the list (user ask 2026-12-31): Support, owner, Super Admin, Admin.
// Subject, description, category, priority and stage in one window.
const EDITORS = ['Support', 'owner', 'Super Admin', 'Admin'];
const canEdit = (me, t) => !!me && EDITORS.includes(me.role) && (!t.toMgmt || APPROVERS.includes(me.role));
function EditTicket({ t, onDone }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  const start = (e) => {
    e.stopPropagation();
    setF({ subject: t.subject || '', description: t.description || '', category: t.category || '', priority: t.priority || 'Medium', stage: t.stage || 'New' });
    setOpen(true);
  };
  const save = async () => {
    if (!f.subject.trim()) return message.error('Write a subject.');
    const body = {};
    if (f.subject.trim() !== (t.subject || '')) body.subject = f.subject.trim();
    if (f.description.trim() !== (t.description || '').trim()) body.description = f.description.trim();
    if (f.category !== t.category) body.category = f.category;
    if (f.priority !== t.priority) body.priority = f.priority;
    if (f.stage !== t.stage) body.stage = f.stage;
    if (!Object.keys(body).length) return setOpen(false);
    setBusy(true);
    const r = await lmsApi.smTicketUpdate(t.id, body).catch((e) => ({ success: false, message: errText(e, 'Could not update the ticket.') }));
    setBusy(false);
    if (!r || r.success === false) return message.error((r && r.message) || 'Could not update the ticket.');
    message.success(`${t.code} updated.`);
    setOpen(false);
    if (onDone) onDone();
  };
  return (
    <>
      <button type="button" className="tq-edit" title="Edit / update ticket" aria-label={`Edit ticket ${t.code}`} onClick={start} onKeyDown={(e) => e.stopPropagation()}>
        <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
      </button>
      {open && f && (
        <Modal open onCancel={() => setOpen(false)} title={null} footer={null} width={620} centered destroyOnClose rootClassName="tk-edit-root" modalRender={(n) => <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>{n}</div>}>
          <div className="tk-edit">
            <div className="tk-edit-h">
              <span className="ic" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg></span>
              <div><b>Edit / update ticket</b><small>{t.code} · raised by {t.learner || '—'} · {fmtDayTime(t.created)}</small></div>
            </div>
            <label className="ld-label">Subject<input className="ld-inp" maxLength={200} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></label>
            <label className="ld-label">Description<textarea className="ld-inp" rows={5} maxLength={5000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="What the ticket is about" /></label>
            <div className="tk-edit-row">
              <label className="ld-label">Category<select className="ld-inp" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{[...new Set([t.category, ...CATEGORIES].filter(Boolean))].map((c) => <option key={c}>{c}</option>)}</select></label>
              <label className="ld-label">Priority<select className="ld-inp" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>{['Low', 'Medium', 'High', 'Urgent'].map((p) => <option key={p} value={p}>{PRI_LABEL[p] || p}</option>)}</select></label>
              <label className="ld-label">Status<select className="ld-inp" value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value })}>{STAGES.map((s) => <option key={s}>{s}</option>)}</select></label>
            </div>
            <p className="tk-edit-note">The old subject stays in the ticket's history. Moving to Resolved closes it for the person who raised it.</p>
            <div className="tk-edit-f">
              <button type="button" className="ld-btn2" onClick={() => setOpen(false)}>Cancel</button>
              <button type="button" className="ld-btn" disabled={busy} onClick={save}>{busy ? 'Updating…' : 'Update ticket'}</button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

// owner / Super Admin / Admin comments — everyone who opens the ticket reads them,
// a new comment moves the ticket to the top of the list (2026-12-21)
export function TicketComments({ t, onSaved, pop }) {
  const me = useSelector(selectCurrentAdmin) || {};
  const can = APPROVERS.includes(me.role);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const list = t.comments || [];
  if (!can && !list.length) return null;
  const post = async () => {
    if (!text.trim()) return;
    setBusy(true);
    const r = await lmsApi.smTicketComment(t.id, text.trim()).catch((e) => ({ success: false, message: errText(e, 'Could not save the comment.') }));
    setBusy(false);
    if (!r || r.success === false) return message.error((r && r.message) || 'Could not save the comment.');
    message.success(r.message || 'Comment added.');
    setText('');
    return onSaved && onSaved();
  };
  return (
    <section className={`tk-box tk-cm${pop ? ' pop' : ''}`} aria-label="Comments" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <div className="tk-cap">💬 Comments{list.length ? ` · ${list.length}` : ''}</div>
      {list.length > 0 && (
        <div className="tk-cm-list">
          {[...list].reverse().slice(0, pop ? 4 : 20).map((c, k) => (
            <div key={k} className="tk-cm-item">
              <i aria-hidden="true">{String(c.by || '?').trim().charAt(0).toUpperCase()}</i>
              <div><b>{c.by}</b>{c.role && <span className="tk-cm-role">{c.role}</span>}<small>{fmtDayTime(c.at)}</small><p>{c.text}</p></div>
            </div>
          ))}
        </div>
      )}
      {can && (
        <div className="tk-cm-new">
          <textarea className="ld-inp" rows={2} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a comment — the person who has this ticket gets a bell notice" onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) post(); }} />
          <button type="button" className="ld-btn" disabled={busy || !text.trim()} onClick={post}>{busy ? 'Saving…' : 'Comment'}</button>
        </div>
      )}
    </section>
  );
}
function CommentButton({ t, onSaved }) {
  const [open, setOpen] = useState(false);
  const n = (t.comments || []).length;
  return (
    <Popover open={open} onOpenChange={setOpen} trigger="click" placement="leftTop" destroyTooltipOnHide overlayClassName="tk-cm-popover" content={<TicketComments t={t} pop onSaved={() => { setOpen(false); if (onSaved) onSaved(); }} />}>
      <button type="button" className={`tq-cmbtn${n ? ' has' : ''}`} title="Comment on this ticket" aria-label={`Comment on ticket ${t.code}`} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" /></svg>
        {n > 0 && <span>{n}</span>}
      </button>
    </Popover>
  );
}
export function PendingTransfer({ t, onSaved }) {
  const me = useSelector(selectCurrentAdmin) || {};
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const p = t.pendingTransfer;
  if (!p) return null;
  const can = APPROVERS.includes(me.role);
  const decide = async (approve) => {
    setBusy(approve ? 'ok' : 'no');
    const r = await lmsApi.smTransferDecide(t.id, { approve, note: note.trim() }).catch((e) => ({ success: false, message: errText(e, 'Could not save.') }));
    setBusy('');
    if (!r || r.success === false) return message.error((r && r.message) || 'Could not save.');
    message.success(r.message || 'Saved.');
    setNote('');
    return onSaved && onSaved();
  };
  return (
    <section className="tk-appr" aria-label="Transfer waiting for approval">
      <div className="tk-appr-hd">
        <span className="tk-appr-ic" aria-hidden="true">⏳</span>
        <div>
          <b>Transfer to {p.toName} (Teacher) is waiting for approval</b>
          <small>Asked by {p.by || 'Support'}{p.at ? ` · ${fmtDayTime(p.at)}` : ''} — the ticket stays where it is until the owner, Super Admin or Admin approves.</small>
          {p.note && <em>“{p.note}”</em>}
        </div>
      </div>
      {can ? (
        <div className="tk-appr-acts">
          <input className="ld-inp" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Note (optional)" />
          <button type="button" className="ld-btn2 tk-appr-no" disabled={!!busy} onClick={() => decide(false)}>{busy === 'no' ? 'Saving…' : '✖ Turn down'}</button>
          <button type="button" className="ld-btn tk-appr-ok" disabled={!!busy} onClick={() => decide(true)}>{busy === 'ok' ? 'Saving…' : `✓ Approve — give it to ${p.toName}`}</button>
        </div>
      ) : <div className="tk-appr-wait">You will get a bell notice when it is approved or turned down.</div>}
    </section>
  );
}

function Detail({ t, owners, admins = [], isSupport, problems, onSaved, onDeleted }) {
  const me = useSelector(selectCurrentAdmin);
  const [f, setF] = useState({});
  const [note, setNote] = useState('');
  const [reply, setReply] = useState('');
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState('');
  useEffect(() => {
    setF({ category: t.category, priority: t.priority, ownerId: t.ownerId || '', nextActionAt: toLocal(t.nextActionAt), waiting: t.waiting || '' });
    setNote('');
    setReply(t.resolutionNote || '');
    setFiles([]);
    // only when another ticket opens or the saved ticket comes back — `t` is a
    // new object on every list render, which used to wipe the picked date,
    // the reply and the note every 30 s (fixed 2026-12-04)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t.id, t.updated]);
  const attach = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    setBusy('upload');
    const r = await request.post({ entity: 'lms/admin/sm/tickets/upload', jsonData: fd });
    setBusy('');
    if (r && r.success) setFiles((x) => [...x, r.result]);
  };
  const i = STAGES.indexOf(t.stage);
  const next = i >= STAGES.length - 1 ? null : STAGES[i + 1];
  const save = async (key, extra, ok) => {
    setBusy(key);
    try {
      const body = { ...extra };
      if (f.category !== t.category) body.category = f.category;
      if (f.priority !== t.priority) body.priority = f.priority;
      if ((f.ownerId || '') !== (t.ownerId || '')) body.ownerId = f.ownerId || null;
      if (f.nextActionAt !== toLocal(t.nextActionAt)) body.nextActionAt = f.nextActionAt ? new Date(f.nextActionAt).toISOString() : null;
      if ((f.waiting || '') !== (t.waiting || '')) {
        body.waiting = f.waiting || null;
        if (f.waiting === 'learner') {
          if (!String(f.ask || '').trim()) throw new Error('Write what you need from the learner — they get it in the LMS and by email.');
          body.waitNote = String(f.ask).trim();
        } else if (f.waiting === 'tech' && String(f.ask || '').trim()) body.waitNote = String(f.ask).trim();
      }
      if (note.trim()) body.note = note.trim();
      if (files.length && (body.reply || key === 'files')) body.files = files;
      const r = await lmsApi.smTicketUpdate(t.id, body);
      if (r && r.success === false) throw new Error(r.message);
      message.success(ok);
      onSaved();
    } catch (e) {
      message.error(errText(e, 'Could not update.'));
    } finally {
      setBusy('');
    }
  };
  const move = () => {
    if (!next) return save('move', { stage: 'In progress' }, 'Reopened.');
    if (next === 'Assigned' && !f.ownerId) return message.warning('Pick an owner first.');
    if (next === 'Resolved' && !reply.trim()) return message.warning(t.toMgmt ? 'Write a reply to the Support person before resolving.' : 'Write a reply to the learner before resolving.');
    return save('move', { stage: next, ...(next === 'Resolved' ? { reply: reply.trim() } : {}) }, `Moved to ${next}.`);
  };
  // the Support person who raised a request to management follows it here
  if (t.toMgmt && isSupport) return <RequestView t={t} onSaved={onSaved} />;
  const ownerList = t.toMgmt ? admins : owners;
  return (
    <div className="tk-modal tk-v2" aria-label="Ticket detail">
      <header className="tk-head">
        <div className="tk-head-main">
          <div className="tk-tags">
            <span className="tk-code">{t.code}</span>
            <span className="tk-chip2" style={{ '--c': T_PRI_C[t.priority] || '#64748B' }}>{t.p} · {T_PRI_L[t.priority] || t.priority}</span>
            <span className="tk-chip2" style={{ '--c': '#635BDB' }}>{t.category}</span>
            <span className="tk-chip2" style={{ '--c': t.waiting ? '#D97706' : T_STAGE_C[t.stage] || '#64748B' }}>{statusLabel(t)}</span>
            {t.restricted && <span className="tk-chip2" style={{ '--c': '#334155' }}>🔒 Restricted</span>}
          </div>
          <h2 className="tk-title">{t.subject || '(no subject)'}</h2>
          <div className="tk-meta2">
            <span className="tk-mi"><Avatar name={t.learner} size={26} /><span><small>Raised by</small><b>{t.learner}</b></span></span>
            {t.batch && <span className="tk-mi"><i>🎓</i><span><small>Batch</small><b>{t.batch}</b></span></span>}
            <span className="tk-mi"><i>🕒</i><span><small>Raised on</small><b>{fmtDayTime(t.created)}</b></span></span>
            <span className="tk-mi">{t.owner ? <Avatar name={teamName(t.owner)} size={26} /> : <i>👤</i>}<span><small>Assigned to</small><b>{t.owner ? teamName(t.owner) : 'Nobody yet'}</b></span></span>
            {t.handover && t.handover.by && <span className="tk-mi" title="Who transferred this ticket"><i>↪</i><span><small>Transferred by</small><b>{t.handover.by}{t.handover.from && t.handover.from !== t.owner && t.handover.from !== t.handover.by ? ` · from ${t.handover.from}` : ''}{t.handover.at ? ` · ${fmtDayTime(t.handover.at)}` : ''}</b></span></span>}
          </div>
        </div>
        <div className="tk-head-side">
          <SlaBadge sla={t.sla} withName={t.slaWith} />
          {canDelete(me) && <DeleteTicket t={t} onDone={() => { if (onDeleted) onDeleted(); onSaved(); }} />}
        </div>
      </header>

      <div className="tk-steps">
        {STAGES.map((s, k) => (
          <div key={s} className={`tk-step${k < i ? ' done' : ''}${k === i ? ' on' : ''}`}>
            <span className="tk-dot">{k < i ? '✓' : k + 1}</span>
            <span className="tk-step-l">{s}</span>
          </div>
        ))}
      </div>
      <Journey t={t} />
      <PendingTransfer t={t} onSaved={onSaved} />

      <div className="tk-grid">
        <div className="tk-col">
          <TicketComments t={t} onSaved={onSaved} />
          <section className="tk-box">
            <div className="tk-cap">{t.toMgmt ? `Request from ${t.learner} (${t.raisedByRole || 'Support'})` : "Learner's issue"}</div>
            {t.area && <div className="tq-area">Part of the page: <b>{t.area}</b></div>}
            {t.description ? <div className="tk-desc">{t.description}</div> : <div className="ld-muted">No description.</div>}
            {t.links.length > 0 && <LinkList links={t.links} />}
            {t.attachments.some(isImg) && (
              <div className="tk-shots">
                <Image.PreviewGroup>
                  {t.attachments.filter(isImg).map((a, k) => (
                    <figure key={k} className="tk-shot">
                      <Image src={fileUrl(a.url)} alt={a.name || 'Screenshot'} />
                      <figcaption title={a.name}>{a.name}</figcaption>
                    </figure>
                  ))}
                </Image.PreviewGroup>
              </div>
            )}
            <div className="tk-files">
              {t.attachments.filter((a) => !isImg(a)).map((a, k) => <a key={k} className="tk-file" href={fileUrl(a.url)} target="_blank" rel="noreferrer">📎 {a.name}</a>)}
              {!t.attachments.length && <span className="ld-muted" style={{ fontSize: 12 }}>No attachment</span>}
              {t.reference && <span className="tk-ref">{t.reference}</span>}
            </div>
          </section>

          {((t.learnerReplies || []).length > 0 || (t.emailLog || []).length > 0) && (
            <section className="tk-box" aria-label="Conversation with the learner">
              <div className="tk-cap">Conversation with the learner</div>
              <div className="tk-notes">
                {[
                  ...(t.learnerReplies || []).map((r) => ({ at: r.at, who: shortName(t.learner), via: r.via === 'email' ? 'email' : 'LMS', text: r.text })),
                  ...(t.emailLog || []).filter((m) => m.direction === 'out').map((m) => ({ at: m.at, who: 'Support', via: 'email', text: m.text, files: m.attachments })),
                ]
                  .sort((a, b) => new Date(a.at) - new Date(b.at))
                  .slice(-8)
                  .map((m, k) => (
                    <div key={k} className="tk-note"><b>{m.who}</b><span className="ld-muted"> · {m.via} · {fmtDayTime(m.at)}</span><div style={{ whiteSpace: 'pre-wrap' }}>{m.text}</div></div>
                  ))}
                {(t.emailLog || []).filter((m) => m.direction === 'in').slice(0, 1).map((m, k) => (
                  <div key={'e' + k} className="ld-muted" style={{ fontSize: 12 }}>📧 Came in by email from {m.from}{(m.attachments || []).length ? ` · ${m.attachments.length} attachment(s)` : ''}</div>
                ))}
              </div>
            </section>
          )}

          <LinkedMessages kind="ticket" id={t.id} />

          {t.internalNotes.length > 0 && (
            <section className="tk-box">
              <div className="tk-cap">Internal notes</div>
              <div className="tk-notes">
                {t.internalNotes.slice(-3).map((n, k) => (
                  <div key={k} className="tk-note"><b>{n.byName}</b><span className="ld-muted"> · {fmtDayTime(n.at)}</span><div>{n.text}</div></div>
                ))}
              </div>
            </section>
          )}

          <section className="tk-box">
            <label className="ld-label">{t.toMgmt ? `Reply to ${shortName(t.learner)}` : 'Reply to learner'}<textarea className="ld-inp tk-ta" placeholder={t.toMgmt ? 'The Support person sees this (with Resolve or separately)' : 'The learner sees this (with Resolve or separately)'} value={reply} onChange={(e) => setReply(e.target.value)} /></label>
            <div className="tk-files">
              <label className="ld-btn2 tk-attach" style={{ cursor: busy === 'upload' ? 'wait' : 'pointer' }}>
                {busy === 'upload' ? 'Uploading…' : '📎 Attach file'}
                <input type="file" hidden accept=".pdf,.doc,.docx,.png,.jpg,.jpeg" disabled={!!busy} onChange={attach} />
              </label>
              {files.map((x, k) => (
                <span key={k} className="ld-chip gray">{x.name} <button type="button" onClick={() => setFiles(files.filter((_, j) => j !== k))} style={{ border: 0, background: 'none', cursor: 'pointer' }} aria-label={`Remove ${x.name}`}>×</button></span>
              ))}
              {files.length > 0 && !reply.trim() && <button type="button" className="ld-btn2 tk-attach" disabled={!!busy} onClick={() => save('files', {}, 'File sent to the learner.')}>Send file</button>}
              {(t.supportFiles || []).length > 0 && <span className="ld-muted" style={{ fontSize: 12 }}>Already shared: {t.supportFiles.map((x) => x.name).join(', ')}</span>}
            </div>
            <label className="ld-label">Internal note<textarea className="ld-inp tk-ta sm" placeholder={t.toMgmt ? 'Note on this request (the Support person sees notes too)' : 'Staff only, not shown to the learner'} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          </section>
        </div>

        <aside className="tk-col">
          <section className="tk-box">
            <div className="tk-cap">Ticket details</div>
            <label className="ld-label">Category<select className="ld-inp" value={f.category || ''} onChange={(e) => setF({ ...f, category: e.target.value })}>{[...new Set([t.category, ...CATEGORIES])].map((c) => <option key={c}>{c}</option>)}</select></label>
            <label className="ld-label">Priority<select className="ld-inp" value={f.priority || ''} onChange={(e) => setF({ ...f, priority: e.target.value })}>{PRIORITIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label className="ld-label">{t.toMgmt ? 'Transfer to' : 'Owner'}<select className="ld-inp" value={f.ownerId || ''} onChange={(e) => setF({ ...f, ownerId: e.target.value })}><option value="">— Unassigned</option>{t.ownerId && !ownerList.some((o) => o.id === t.ownerId) && <option value={t.ownerId}>{t.owner || "Current owner"} (current)</option>}{/* every department, grouped (2026-12-15) */}{ownerList.some((o) => o.dept) ? [...new Set(ownerList.map((o) => o.dept))].map((d) => <optgroup key={d} label={deptName(d)}>{ownerList.filter((o) => o.dept === d).map((o) => <option key={o.id} value={o.id}>{o.role === 'Department' ? o.name : `${o.name} (${o.role})`}</option>)}</optgroup>) : ownerList.map((o) => <option key={o.id} value={o.id}>{o.name} ({o.role})</option>)}</select>{isSupport && !t.toMgmt && f.ownerId && f.ownerId !== t.ownerId && (ownerList.find((o) => o.id === f.ownerId) || {}).role === 'Teacher' && <small className="tk-appr-hint">⏳ A Teacher gets it after the owner, Super Admin or Admin approves.</small>}</label>
            <label className="ld-label">
              Next action due
              <DatePicker
                className="tq-dp"
                popupClassName="tq-dp-pop"
                showTime={{ format: 'hh:mm a', minuteStep: 5, use12Hours: true }}
                format="DD MMM YYYY, hh:mm a"
                placeholder="Pick date & time"
                value={f.nextActionAt ? dayjs(f.nextActionAt) : null}
                onChange={(d) => setF((x) => ({ ...x, nextActionAt: d ? d.format('YYYY-MM-DDTHH:mm') : '' }))}
                presets={[
                  { label: 'In 1 hour', value: () => dayjs().add(1, 'hour').startOf('minute') },
                  { label: 'In 4 hours', value: () => dayjs().add(4, 'hour').startOf('minute') },
                  { label: 'Tomorrow 11 am', value: () => dayjs().add(1, 'day').hour(11).minute(0).second(0) },
                  { label: 'In 2 days', value: () => dayjs().add(2, 'day').hour(11).minute(0).second(0) },
                ]}
                disabledDate={(d) => d && d.isBefore(dayjs().startOf('day'))}
                getPopupContainer={() => document.body}
                style={{ width: '100%' }}
              />
              {(f.nextActionAt || '') !== (toLocal(t.nextActionAt) || '') && <small className="tq-unsaved">Not saved yet — press Save below</small>}
            </label>
            <label className="ld-label">Waiting on<select className="ld-inp" value={f.waiting || ''} onChange={(e) => setF({ ...f, waiting: e.target.value })}><option value="">— Not waiting (SLA running)</option><option value="learner">Learner</option><option value="tech">Tech team</option></select></label>
            {(f.waiting || '') !== (t.waiting || '') && f.waiting && (
              <label className="ld-label">
                {f.waiting === 'learner' ? 'What do you need from the learner?' : 'What is the tech team checking? (optional)'}
                <textarea className="ld-inp tk-ta sm" placeholder={f.waiting === 'learner' ? 'e.g. Please send a screenshot of the error and your browser name' : 'Short note for the record'} value={f.ask || ''} onChange={(e) => setF({ ...f, ask: e.target.value })} />
                <small className="tq-unsaved">{f.waiting === 'learner' ? 'Sent to the learner (LMS + email) on Save · the SLA pauses until they answer' : 'Saved on Save · the SLA pauses'}</small>
              </label>
            )}
            {t.escalatedTo && <div className="tk-esc">⚠ Escalated to <b>{t.escalatedTo}</b></div>}
          </section>
          {!t.toMgmt && (
            <section className="tk-box" aria-label="Acknowledgement and delay">
              <div className="tk-cap">Acknowledgement &amp; delay</div>
              <div className="tk-kv">
                <span>Acknowledged</span>
                <b style={{ color: t.ack ? '#166534' : t.ackState === 'missed' ? '#991b1b' : undefined }}>
                  {t.ack ? `${fmtDayTime(t.ack.at)} · ${t.ack.by}` : t.ackState === 'missed' ? `Missed (due ${fmtDayTime(t.ackDueAt)})` : t.ackDueAt ? `Due by ${fmtDayTime(t.ackDueAt)}` : 'Not yet'}
                </b>
              </div>
              {t.delay && (
                <>
                  <div className="tk-kv"><span>Support-side time</span><b>{t.delay.supportH} h</b></div>
                  <div className="tk-kv"><span>Waiting for learner</span><b>{t.delay.learnerH} h</b></div>
                  {t.delay.techH > 0 && <div className="tk-kv"><span>With tech team</span><b>{t.delay.techH} h</b></div>}
                </>
              )}
              {(t.waitLog || []).length > 0 && (
                <ul className="tk-waitlog">
                  {t.waitLog.slice(-5).map((w, k) => (
                    <li key={k}>
                      <b>{w.kind === 'learner' ? 'Asked learner' : 'Tech team'}</b> · {fmtDayTime(w.from)} → {w.to ? fmtDayTime(w.to) : 'now'}{w.by ? ` · ${w.by}` : ''}
                      {w.note && <div className="ld-muted">“{w.note}”</div>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
          {!t.toMgmt && (
            <section className="tk-box">
              <div className="tk-cap">Problem record</div>
              <ProblemLink t={t} problems={problems} onSaved={onSaved} />
            </section>
          )}
        </aside>
      </div>

      <footer className="tk-foot">
        <div className="tk-foot-l">
          <button type="button" className="ld-btn2" disabled={!!busy} onClick={() => save('save', {}, 'Saved.')}>Save</button>
          {!t.toMgmt && <button type="button" className="ld-btn2" disabled={!!busy || t.escalatedTo === 'LMS tech'} onClick={() => save('esc', { escalateTo: 'LMS tech', waiting: 'tech' }, 'Escalated to LMS tech.')}>Escalate to LMS tech</button>}
        </div>
        <div className="tk-foot-l">
          <button type="button" className="ld-btn2" disabled={!!busy || !reply.trim()} onClick={() => save('reply', { reply: reply.trim() }, t.toMgmt ? 'Reply sent.' : 'Reply sent to the learner.')}>Send reply</button>
          <button type="button" className="ld-btn" disabled={!!busy} onClick={move}>{next ? `Move to ${next} →` : 'Reopen'}</button>
        </div>
      </footer>
    </div>
  );
}

// Ticket journey (2026-12-21): who held the ticket, when it came to them, how long
// it stayed, who handed it on — the current holder's time keeps running
const span = (ms) => {
  const m = Math.max(0, Math.round(ms / 60000));
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m % 60}m` : `${m}m`;
};
export function Journey({ t }) {
  const now = useNow(30000);
  const [open, setOpen] = useState(false);
  const list = t.journey || [];
  if (!list.length) return null;
  const total = (list[list.length - 1].to ? new Date(list[list.length - 1].to).getTime() : now) - new Date(list[0].from).getTime();
  const longest = Math.max(...list.map((x) => (x.to ? new Date(x.to).getTime() : now) - new Date(x.from).getTime()));
  const msOf = (x) => (x.to ? new Date(x.to).getTime() : now) - new Date(x.from).getTime();
  return (
    <section className={`tk-jr${open ? ' open' : ' mini'}`} aria-label="Ticket journey">
      <header>
        <b>Ticket journey</b>
        <small>{list.length === 1 ? 'Still with the first holder' : `${list.length} hands`} · {t.journey[list.length - 1].to ? 'closed after' : 'open for'} <b>{span(total)}</b></small>
        {!open && (
          <span className="tk-jr-chain">
            {list.map((x, k) => (
              <span key={k} className={`tk-jr-chip${!x.to ? ' live' : ''}${msOf(x) === longest && list.length > 1 ? ' slow' : ''}`} title={`${x.who} · came ${fmtDayTime(x.from)}${x.by ? ` · by ${x.by}` : ''}`}>
                {k > 0 && <em aria-hidden="true">→</em>}
                <b>{shortName(String(x.who || '').replace(/\s*\([^)]*\)?/g, ' ').trim() || x.who)}</b> {span(msOf(x))}
              </span>
            ))}
          </span>
        )}
        <button type="button" className="tk-jr-tog" onClick={() => setOpen((v) => !v)} aria-expanded={open}>{open ? 'Hide details ▲' : 'Details ▼'}</button>
      </header>
      {open && <ol>
        {list.map((x, k) => {
          const ms = (x.to ? new Date(x.to).getTime() : now) - new Date(x.from).getTime();
          const live = !x.to;
          const slow = ms === longest && list.length > 1;
          return (
            <li key={k} className={`${live ? 'live' : ''}${slow ? ' slow' : ''}${x.queue ? ' queue' : ''}`}>
              {k > 0 && (
                <span className="tk-jr-arrow" title={x.by ? `Transferred by ${x.by}` : x.auto ? 'Auto-assigned' : ''}>
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                  <small>{x.auto ? 'auto' : x.by ? `by ${shortName(x.by)}` : ''}</small>
                </span>
              )}
              <div className="tk-jr-card">
                <div className="tk-jr-top">
                  <i>{String(x.who).trim().charAt(0).toUpperCase()}</i>
                  <span><b title={x.who}>{x.who}</b><small>{k === 0 ? (x.how === 'raised' ? `Raised by ${x.by || t.learner}` : x.auto ? 'Auto-assigned' : `Assigned by ${x.by || '—'}`) : x.auto ? 'Auto-assigned' : `From ${list[k - 1].who}`}</small></span>
                </div>
                <div className="tk-jr-time">
                  <span><em>Came</em>{fmtDayTime(x.from)}</span>
                  <span><em>{live ? 'Now' : 'Left'}</em>{live ? 'still with them' : fmtDayTime(x.to)}</span>
                </div>
                <div className="tk-jr-dur">
                  <b>{span(ms)}</b>
                  <small>{live ? 'with them so far' : 'held it'}{slow ? ' · longest' : ''}</small>
                  <span className="tk-jr-bar"><i style={{ width: `${Math.max(4, (ms / Math.max(1, total)) * 100)}%` }} /></span>
                </div>
              </div>
            </li>
          );
        })}
      </ol>}
    </section>
  );
}

function LinkList({ links }) {
  return (
    <ul className="tq-links">
      {links.map((u) => (
        <li key={u}><a href={u} target="_blank" rel="noreferrer" title={u}>🔗 {u}</a></li>
      ))}
    </ul>
  );
}

// what a Support user sees on a request they sent to management: status,
// who has it, the reply, files, links, history — and a box to add a note
// replyLabel / requestLabel / withText / actions: the Teacher's "Tickets for me"
// view reuses this for a ticket Support sent them (2026-12-12)
export function RequestView({ t, onSaved, addNote, replyLabel = 'Reply from management', requestLabel = 'Your request', withText, actions }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const i = STAGES.indexOf(t.stage);
  const add = async () => {
    if (!note.trim()) return;
    setBusy(true);
    const r = await (addNote ? addNote(t.id, note.trim()) : lmsApi.smTicketUpdate(t.id, { note: note.trim() })).catch((e) => ({ success: false, message: errText(e, 'Could not add the note.') }));
    setBusy(false);
    if (r && r.success === false) return message.error(r.message || 'Could not add the note.');
    setNote('');
    message.success('Note added.');
    return onSaved();
  };
  return (
    <div className="tk-modal" aria-label="My request">
      <header className="tk-head">
        <div className="tk-head-main">
          <div className="tk-tags">
            <span className="tk-code">{t.code}</span>
            <span className="ld-chip naya">{t.category}</span>
            {t.area && <span className="ld-chip gray">{t.area}</span>}
            <span className="ld-chip gray">{t.stage}</span>
          </div>
          <h2 className="tk-title">{t.subject}</h2>
          <div className="tk-meta">
            <span>🕒 Sent {fmtDayTime(t.created)}</span>
            <span>🧑‍💼 {withText || (t.owner ? `With ${t.owner}` : 'With owner, Super Admin & Admin')}</span>
            <span>Priority: {PRI_LABEL[t.priority] || t.priority}</span>
          </div>
        </div>
      </header>
      <div className="tk-steps">
        {STAGES.map((st, k) => (
          <div key={st} className={`tk-step${k < i ? ' done' : ''}${k === i ? ' on' : ''}`}>
            <span className="tk-dot">{k < i ? '✓' : k + 1}</span>
            <span className="tk-step-l">{st}</span>
          </div>
        ))}
      </div>
      <Journey t={t} />
      <div className="tk-grid">
        <div className="tk-col">
          <TicketComments t={t} onSaved={onSaved} />
          {t.resolutionNote && (
            <section className="tk-box tq-reply">
              <div className="tk-cap">{replyLabel}</div>
              <div className="tk-desc">{t.resolutionNote}</div>
            </section>
          )}
          <section className="tk-box">
            <div className="tk-cap">{requestLabel}</div>
            {t.description ? <div className="tk-desc">{t.description}</div> : <div className="ld-muted">No description.</div>}
            {t.attachments.some(isImg) && (
              <div className="tk-shots">
                <Image.PreviewGroup>
                  {t.attachments.filter(isImg).map((a, k) => (
                    <figure key={k} className="tk-shot">
                      <Image src={fileUrl(a.url)} alt={a.name || 'Screenshot'} />
                      <figcaption title={a.name}>{a.name}</figcaption>
                    </figure>
                  ))}
                </Image.PreviewGroup>
              </div>
            )}
            <div className="tk-files">
              {t.attachments.filter((a) => !isImg(a)).map((a, k) => <a key={k} className="tk-file" href={fileUrl(a.url)} target="_blank" rel="noreferrer">📎 {a.name}</a>)}
              {(t.supportFiles || []).map((a, k) => <a key={`s${k}`} className="tk-file" href={fileUrl(a.url)} target="_blank" rel="noreferrer">📎 {a.name} (from {a.byName || 'admin'})</a>)}
            </div>
            {t.links.length > 0 && <LinkList links={t.links} />}
          </section>
          {actions || (<section className="tk-box">
            <label className="ld-label">Add a note<textarea className="ld-inp tk-ta sm" placeholder="More detail, a new screenshot link, “still happening”…" value={note} onChange={(e) => setNote(e.target.value)} /></label>
            <div><button type="button" className="ld-btn" disabled={busy || !note.trim()} onClick={add}>{busy ? 'Adding…' : 'Add note'}</button></div>
          </section>)}
        </div>
        <aside className="tk-col">
          {t.internalNotes.length > 0 && (
            <section className="tk-box">
              <div className="tk-cap">Notes</div>
              <div className="tk-notes">
                {t.internalNotes.map((n, k) => (
                  <div key={k} className="tk-note"><b>{n.byName}</b><span className="ld-muted"> · {fmtDayTime(n.at)}</span><div>{n.text}</div></div>
                ))}
              </div>
            </section>
          )}
          <section className="tk-box">
            <div className="tk-cap">History</div>
            <ol className="tq-hist">
              {[...t.history].reverse().map((h, k) => (
                <li key={k}><b>{h.note || h.status || h.action}</b><span>{h.byName ? `${h.byName} · ` : ''}{fmtDayTime(h.at)}</span></li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </div>
  );
}

// big live SLA pill for the modal header
// withName: the ticket was transferred out of Support — for the Support team the
// timer is no longer theirs, it runs for that person (2026-12-07)
const supportViewer = () => {
  try {
    const a = JSON.parse(window.localStorage.getItem('auth') || 'null');
    return !!(a && a.current && a.current.role === 'Support');
  } catch (e) {
    return false;
  }
};
// SLA timer (2026-12-21 redesign): a 48 h window from when the ticket came in
// (waiting time not counted). When it runs out the ticket is Overdue — it moves
// to the Overdue card on its own, the clock then counts how late it is.
const clockParts = (ms) => {
  const sec = Math.floor(Math.abs(ms) / 1000);
  const d = Math.floor(sec / 86400);
  return [...(d ? [[d, 'd']] : []), [p2(Math.floor((sec % 86400) / 3600)), 'h'], [p2(Math.floor((sec % 3600) / 60)), 'm'], [p2(sec % 60), 's']];
};
const SLA_IC = {
  ok: 'M12 6v6l4 2M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z',
  risk: 'M12 6v6l4 2M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z',
  breached: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z',
  paused: 'M10 4H6v16h4ZM18 4h-4v16h4Z',
  done: 'M20 6 9 17l-5-5',
};
function SlaIcon({ st }) {
  return <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={SLA_IC[st] || SLA_IC.ok} /></svg>;
}
// compact "watch" (2026-12-21): a ring that fills over the 48 h, the clock beside it,
// Delete sits in the same row
function SlaRing({ pct, st }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  return (
    <span className="tk-ring" aria-hidden="true">
      <svg viewBox="0 0 36 36" width="36" height="36">
        <circle cx="18" cy="18" r={r} className="bg" />
        <circle cx="18" cy="18" r={r} className="fg" strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} />
      </svg>
      <SlaIcon st={st} />
    </span>
  );
}
export function SlaBadge({ sla, withName }) {
  const now = useNow(1000);
  const v = liveSla(sla, now) || {};
  const st = withName && supportViewer() && v.state !== 'done' ? 'paused' : v.state || 'ok';
  if (st === 'paused' || st === 'done' || !v.dueAt) {
    const cap = withName && supportViewer() && v.state !== 'done' ? 'Timer moved' : st === 'done' ? 'Solved' : 'Paused';
    const txt = withName && supportViewer() && v.state !== 'done' ? `With ${withName}` : st === 'done' ? (v.label === 'confirmed' ? 'Confirmed' : 'Awaiting confirm') : 'Clock stopped';
    return (
      <div className={`tk-sla3 ${st}`} role="status">
        <SlaRing pct={100} st={st} />
        <span className="tk-sla3-tx"><small>{cap}</small><b className="sm">{txt}</b></span>
      </div>
    );
  }
  const left = new Date(v.dueAt).getTime() - now;
  const used = Math.min(100, Math.max(0, ((SLA_TOTAL_MS - left) / SLA_TOTAL_MS) * 100));
  const parts = clockParts(left);
  return (
    <div className={`tk-sla3 ${st}`} role="timer" aria-live="off" title={st === 'breached' ? `48 h SLA — was due ${fmtDayTime(v.dueAt)}, now Overdue` : `48 h SLA — due ${fmtDayTime(v.dueAt)} · ${Math.round(used)}% used`}>
      <SlaRing pct={st === 'breached' ? 100 : used} st={st} />
      <span className="tk-sla3-tx">
        <small>{st === 'breached' ? 'Overdue by' : st === 'risk' ? 'Due soon' : 'Time left'}</small>
        <b>{parts.map(([n, u], k) => <React.Fragment key={u}>{k ? <i className="sep">{u === 'h' && parts[0][1] === 'd' ? ' ' : ':'}</i> : null}{n}{u === 'd' ? <i>d</i> : null}</React.Fragment>)}</b>
      </span>
    </div>
  );
}

// ── One list of every ticket (2026-12-03) ─────────────────────────────────
// The owner side had the same tickets twice (SLA queue + All tickets) and the
// queue showed no subject — nothing was readable. Now: summary cards that
// filter, search + dropdowns, and a table that says in plain words what the
// ticket is, who raised it, how urgent, where it stands and how long is left.
const PRI_LABEL = { Urgent: 'Critical', High: 'High', Medium: 'Normal', Low: 'Low' };
const ST_CLS = { New: 'new', Triaged: 'tri', Assigned: 'tri', 'In progress': 'prog', Resolved: 'done', Closed: 'done' };
const WAIT_LABEL = { learner: 'Waiting for the learner', tech: 'With the tech team' };
const isDone = (t) => ['Resolved', 'Closed'].includes(t.stage);
// card filters get (ticket, my admin id) — 'mine' = My tickets (LMS gaps PDF 2026-12-13 #01)
const CARDS = [
  ['open', 'c-open', 'Open', 'not resolved yet', (t) => !isDone(t)],
  ['mine', 'c-mine', 'My tickets', 'assigned to me, open', (t, myId) => !isDone(t) && !!myId && t.ownerId === myId],
  // tickets I raised myself, open or solved (user ask 2026-12-15)
  ['raised', 'c-raised', 'Raised by me', 'tickets you raised', (t, myId) => !!myId && t.createdById === myId],
  ['late', 'c-late', 'Overdue', '48 h passed, not solved', (t) => !isDone(t) && t.live.state === 'breached'],
  ['ackm', 'c-late', 'Not acknowledged', 'owner has not acted in time', (t) => !isDone(t) && t.ackState === 'missed'],
  ['soon', 'c-soon', 'Due soon', 'SLA ends in the next few hours', (t) => !isDone(t) && t.live.state === 'risk'],
  ['unas', 'c-unas', 'Not assigned', 'nobody owns it yet', (t) => !isDone(t) && !t.owner],
  ['wait', 'c-wait', 'Waiting', 'on the learner or tech — SLA paused', (t) => !isDone(t) && !!t.waiting],
  ['done', 'c-done', 'Resolved', 'answered or closed', (t) => isDone(t)],
];

// "Assigned to": the owner, then who handed it to them, from whom and when
// (user ask 2026-12-18: a transferred ticket must say who transferred it)
const ROLE_TAG = { Department: 'Department', owner: 'Owner', 'Super Admin': 'Super Admin', Admin: 'Admin', Support: 'Support', Teacher: 'Teacher' };
function AssignedCell({ t }) {
  const pend = t.pendingTransfer ? <div className="tq-pend" title={`Asked by ${t.pendingTransfer.by || 'Support'} — waiting for owner / Super Admin / Admin`}>⏳ To <b>{t.pendingTransfer.toName}</b> · waiting approval</div> : null;
  if (!t.owner) return <>{<span className="tq-asg-none">Nobody yet</span>}{pend}</>;
  const h = t.handover;
  const role = t.ownerDept ? 'Department' : t.ownerRole;
  const from = h && h.from && h.from !== t.owner && h.from !== h.by ? h.from : '';
  return (
    <div className="tq-asg">
      <div className="tq-asg-top">
        <i className="tq-av" aria-hidden="true">{String(t.owner).trim().charAt(0).toUpperCase()}</i>
        <div className="tq-asg-id">
          <b title={teamName(t.owner)}>{teamName(t.owner)}</b>
          {role && <small>{ROLE_TAG[role] || role}</small>}
        </div>
      </div>
      {h && h.by && (
        <div className="tq-xfer2" title={`Transferred by ${h.by}${from ? ` from ${from}` : ''}${h.at ? ` · ${fmtDayTime(h.at)}` : ''}`}>
          <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 10l5 5-5 5" /><path d="M4 4v7a4 4 0 0 0 4 4h12" /></svg>
          <span>Transferred by <b>{h.by}</b>{from ? <> · from {from}</> : null}{h.at ? <> · {dayjs(h.at).format('D MMM')}</> : null}</span>
        </div>
      )}
      {pend}
    </div>
  );
}

export function SlaCell({ sla, withName }) {
  const now = useNow(1000);
  const v = liveSla(sla, now) || {};
  if (withName && supportViewer() && v.state !== 'done') return <span className="tq-sla3 paused" title="Transferred — the 48 h timer runs for them"><SlaRing pct={100} st="paused" /><span className="tq-sla3-tx"><small>Timer with</small><b className="sm">{withName}</b></span></span>;
  if (v.state === 'done') return <span className="tq-sla3 done"><SlaRing pct={100} st="done" /><span className="tq-sla3-tx"><small>Status</small><b className="sm">Solved</b></span></span>;
  if (v.state === 'paused') return <span className="tq-sla3 paused"><SlaRing pct={100} st="paused" /><span className="tq-sla3-tx"><small>Clock</small><b className="sm">Paused</b></span></span>;
  // two units are enough to read ("8d 03h", "23m 10s") and keep the column narrow
  const text = String(v.label || '').replace(/^Breached\s+/, '').replace(/\s+left$/, '').split(/\s+/).slice(0, 2).join(' ');
  const used = v.dueAt ? Math.min(100, Math.max(0, ((SLA_TOTAL_MS - (new Date(v.dueAt).getTime() - now)) / SLA_TOTAL_MS) * 100)) : 0;
  const st = v.state || 'ok';
  return (
    <span className={`tq-sla3 ${st}`} title={v.dueAt ? `48 h SLA — ${st === 'breached' ? 'was due' : 'due'} ${fmtDayTime(v.dueAt)}` : undefined}>
      <SlaRing pct={st === 'breached' ? 100 : used} st={st} />
      <span className="tq-sla3-tx"><small>{st === 'breached' ? 'Overdue' : st === 'risk' ? 'Due soon' : 'Left'}</small><b>{text}</b></span>
    </span>
  );
}

// one ticket's detail in a modal, loaded by id — opened from outside the
// Tickets board (Task Manager › Incoming tickets, 2026-12-04)
export function TicketModal({ id, onClose, onChanged }) {
  const me = useSelector(selectCurrentAdmin);
  const isSupport = !!me && me.role === 'Support';
  const { data, loading, error, reload } = useLoad(async () => res(await lmsApi.smTickets()), []);
  const prb = useLoad(async () => res(await lmsApi.smProblems().catch(() => null)) || { rows: [], suggestions: [] }, []);
  const row = data && (data.rows || []).find((r) => r.id === String(id));
  const t = row ? { ...row, live: liveSla(row.sla, Date.now()) || {} } : null;
  return (
    <Modal open onCancel={onClose} footer={null} width={1040} centered rootClassName="tk-modal-root" styles={{ body: { padding: 0 } }} destroyOnClose>
      {loading && !data ? <div style={{ padding: 32 }}><Loading /></div>
        : error ? <Alert type="error" showIcon message={error} style={{ margin: 24 }} />
          : !t ? <div className="tq-empty"><b>This ticket is no longer in the list.</b>It may have been removed.</div>
            : <Detail t={t} owners={data.owners} admins={data.admins || []} isSupport={isSupport} problems={(prb.data && prb.data.rows) || []} onDeleted={onClose} onSaved={() => { reload(); prb.reload(); if (onChanged) onChanged(); }} />}
    </Modal>
  );
}

// what management did with a ticket Support sent them
function answerOf(t) {
  if (['Resolved', 'Closed'].includes(t.stage)) return 'done';
  return (t.mgmt && t.mgmt.state) || 'wait';
}
const ANSWER = { wait: ['Waiting for admin', 'wait'], replied: ['Admin replied', 'rep'], done: ['Resolved', 'done'] };

// one row of the "Sent to admin" view
function SentRow({ t, isSupport, onOpen, me, onDone }) {
  const a = answerOf(t);
  const m = t.mgmt || {};
  const reply = String((a === 'wait' ? '' : m.text) || '').trim();
  const note = String(m.note || '').trim();
  return (
    <tr className={a === 'done' ? 'done' : ''} tabIndex={0} onClick={onOpen} onKeyDown={(e) => e.key === 'Enter' && onOpen()} aria-label={`${t.code} ${t.subject}`}>
      <td>
        <div className="tq-subj">
          <span className="tq-code"><span className="tq-cat">{t.category}{t.area ? ` › ${t.area}` : ''}</span>{t.code}</span>
          <b>{t.subject || '(no subject)'}</b>
          {t.description && <span className="tq-desc">{t.description}</span>}
          {canEdit(me, t) && <span className="tq-edit-wrap"><EditTicket t={t} onDone={onDone} /></span>}
        </div>
      </td>
      <td>
        <div className="tq-who">
          {t.toMgmt
            ? <><span className="tq-tag req">Raised</span><small>{isSupport ? 'by you' : `by ${shortName(t.learner)} (${t.raisedByRole || 'Support'})`} · {fmtDayTime(t.created)}</small></>
            : <><span className="tq-tag staff">Transferred</span><small>{`by ${(t.transferred && t.transferred.by) || 'Support'}`}{t.transferred && t.transferred.at ? ` · ${fmtDayTime(t.transferred.at)}` : ''}</small><small>Learner: {shortName(t.learner)}</small></>}
        </div>
      </td>
      <td>{t.owner || <span className="ld-muted">Owner, SA & Admin</span>}</td>
      <td>
        <div className="tq-ans">
          <span className={`tq-ans-st ${ANSWER[a][1]}`}>{a === 'done' ? '✓ ' : a === 'replied' ? '💬 ' : '⏳ '}{ANSWER[a][0]}</span>
          {reply
            ? <span className="tq-ans-txt">“{reply.length > 140 ? `${reply.slice(0, 140)}…` : reply}”</span>
            : note ? <span className="tq-ans-txt">Note: {note.length > 120 ? `${note.slice(0, 120)}…` : note}</span> : null}
          <small>
            {a === 'done'
              ? `Solved${t.resolvedBy ? ` by ${t.resolvedBy}` : ''}${t.resolvedAt ? ` · ${fmtDayTime(t.resolvedAt)}` : ''}`
              : a === 'replied' ? `By ${m.by || 'admin'}${m.at ? ` · ${fmtDayTime(m.at)}` : ''}` : `Sent ${fmtDayTime(t.toMgmt ? t.created : (t.transferred && t.transferred.at) || t.created)} · ${t.stage}`}
          </small>
        </div>
      </td>
    </tr>
  );
}

// PDF 2026-12-05 #2 — who gets new tickets (initial owner + per category) and
// the acknowledge / resolve hours
function RoutingPanel({ data, onClose, onSaved }) {
  const r = data.routing || {};
  const [f, setF] = useState({ defaultOwnerId: r.defaultOwnerId || '', byCategory: { ...(r.byCategory || {}) }, ackHours: r.ackHours || 24, resolveHours: r.resolveHours || 48 });
  const [busy, setBusy] = useState(false);
  const owners = data.routingOwners || (data.owners || []).filter((o) => o.role !== 'Department'); // routing picks one person
  const save = async () => {
    setBusy(true);
    try {
      const x = await request.post({ entity: 'lms/admin/sm/tickets-routing', jsonData: f });
      if (!x || x.success === false) throw new Error((x && x.message) || 'Could not save.');
      message.success('Routing & SLA saved.');
      onSaved();
      onClose();
    } catch (e) {
      message.error(errText(e, 'Could not save.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onCancel={onClose} title="Ticket routing & SLA" okText="Save" onOk={save} confirmLoading={busy} width={620} destroyOnClose className="tk-routing-modal">
      <p className="ld-muted tk-rt-intro">Every new ticket (learner, staff or email) gets an owner at once. The owner must acknowledge it (first reply, note or step) within the acknowledge time — after that the owner and Support get a reminder. Time spent waiting for the learner does not count.</p>
      <label className="ld-label">Initial owner of every new ticket
        <select className="ld-inp" value={f.defaultOwnerId} onChange={(e) => setF({ ...f, defaultOwnerId: e.target.value })}>
          <option value="">— pick —</option>
          {owners.map((o) => <option key={o.id} value={o.id}>{o.name} ({o.role})</option>)}
        </select>
      </label>
      <div className="tk-rt-two">
        <label className="ld-label">Acknowledge within (hours, max 48)<input className="ld-inp" type="number" min={1} max={48} value={f.ackHours} onChange={(e) => setF({ ...f, ackHours: e.target.value })} /></label>
        <label className="ld-label">Overdue after (hours)<input className="ld-inp" type="number" min={1} max={168} value={f.resolveHours} onChange={(e) => setF({ ...f, resolveHours: e.target.value })} /></label>
      </div>
      <div className="tk-cap tk-rt-cap">Owner by category (optional)</div>
      {CATEGORIES.map((c) => (
        <label key={c} className="ld-label tk-rt-row">
          <span>{c}</span>
          <select className="ld-inp" value={f.byCategory[c] || ''} onChange={(e) => setF({ ...f, byCategory: { ...f.byCategory, [c]: e.target.value } })}>
            <option value="">Same as initial owner</option>
            {owners.map((o) => <option key={o.id} value={o.id}>{o.name} ({o.role})</option>)}
          </select>
        </label>
      ))}
    </Modal>
  );
}

// overdue / filtered list as a CSV — with the delay split (PDF #2 report)
function exportCsv(list) {
  const cols = [['Ticket', (t) => t.code], ['Subject', (t) => t.subject], ['Category', (t) => t.category], ['Raised by', (t) => t.learner], ['Email', (t) => t.email], ['Batch', (t) => t.batch], ['Raised', (t) => fmtDayTime(t.created)], ['Status', (t) => t.stage], ['Waiting', (t) => t.waiting || ''], ['Owner', (t) => t.owner || ''], ['Acknowledged', (t) => (t.ack ? fmtDayTime(t.ack.at) : t.ackState === 'missed' ? 'MISSED' : '')], ['SLA', (t) => t.live.label || ''], ['Total h', (t) => (t.delay ? t.delay.totalH : '')], ['Support h', (t) => (t.delay ? t.delay.supportH : '')], ['Learner wait h', (t) => (t.delay ? t.delay.learnerH : '')], ['Resolved', (t) => (t.resolvedAt ? fmtDayTime(t.resolvedAt) : '')]];
  const q = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
  const csv = [cols.map((c) => q(c[0])).join(','), ...list.map((t) => cols.map((c) => q(c[1](t))).join(','))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
  a.download = `tickets-${dayjs().format('YYYY-MM-DD')}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// 1 … 4 5 6 … 12 — first, last and two around the current page
function pageList(cur, total) {
  const out = [];
  for (let p = 1; p <= total; p += 1) {
    if (p === 1 || p === total || Math.abs(p - cur) <= 1) out.push(p);
    else if (out[out.length - 1] !== '…') out.push('…');
  }
  return out;
}

// LMS gaps PDF 2026-12-13 #01 — weekly / monthly / custom period: the list
// shows tickets raised in the period, the strip counts what happened in it.
// one period filter for every LMS screen (2026-12-27): Today · Yesterday · 7/15/30 days · This week/month · Custom · All
function periodRange(p) {
  const r = lmsRange(p);
  return r.from ? [dayjs(r.from), dayjs(r.to - 1)] : null;
}
const inRange = (at, r) => !!at && (!r || (dayjs(at).valueOf() >= r[0].valueOf() && dayjs(at).valueOf() <= r[1].valueOf()));
// assigned in the period: an 'assigned' step in its history, or an owner given at creation (auto routing)
const assignedIn = (t, r) => (t.history || []).some((h) => h.action === 'assigned' && inRange(h.at, r)) || (!!t.ownerId && !(t.history || []).some((h) => h.action === 'assigned') && inRange(t.created, r));
const PENDING_STAGES = ['New', 'Triaged', 'Assigned'];
function PeriodCounts({ rows, range }) {
  const made = rows.filter((t) => inRange(t.created, range));
  const items = [
    ['Created', made.length, 'raised in this period'],
    ['Assigned', rows.filter((t) => assignedIn(t, range)).length, 'given an owner in this period'],
    ['Pending', made.filter((t) => PENDING_STAGES.includes(t.stage)).length, 'raised now, work not started'],
    ['In progress', made.filter((t) => t.stage === 'In progress').length, 'raised now, being worked'],
    ['Closed', rows.filter((t) => isDone(t) && inRange(t.resolvedAt || t.updated, range)).length, 'resolved / closed in this period'],
  ];
  return (
    <div className="tq-period-counts" aria-label="Ticket counts for the selected period">
      {items.map(([l, n, h]) => (
        <div key={l} className="tq-pc" title={h}>
          <b>{n}</b>
          <span>{l}</span>
        </div>
      ))}
    </div>
  );
}

export default function SMTickets() {
  const [filter, setFilter] = useState('open');
  const [period, setPeriod] = usePeriod('sm.tickets', 'all');
  // "Sent to admin" view: which kind and which answer state
  const [reqKind, setReqKind] = useState('all');
  const [reqState, setReqState] = useState('all');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [pri, setPri] = useState('');
  const [src, setSrc] = useState('');
  const [sel, setSel] = useState('');
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(10);
  const [routing, setRouting] = useState(false);
  // ticket management (2026-12-21): department, assigned-to and raised-by filters + a report view
  const [dept, setDept] = useState('');
  const [ownerF, setOwnerF] = useState('');
  const [raiser, setRaiser] = useState('');
  // dashboard views (2026-12-21, same design as Task Manager): overview / list / board / report
  const [view, setViewS] = useState(() => { try { return localStorage.getItem('tk.view') || 'overview'; } catch (e) { return 'overview'; } });
  const setView = (v) => { setViewS(v); try { localStorage.setItem('tk.view', v); } catch (e) { /* blocked */ } };
  // any filter / search change starts again at page 1
  useEffect(() => setPage(1), [filter, q, cat, pri, src, per, reqKind, reqState, period, dept, ownerF, raiser]);
  const now = useNow(30000); // card counts follow the live SLA clock
  const me = useSelector(selectCurrentAdmin);
  const isSupport = !!me && me.role === 'Support';
  const { data, loading, error, reload } = useLoad(async () => res(await lmsApi.smTickets()), []);
  const prb = useLoad(async () => res(await lmsApi.smProblems().catch(() => null)) || { rows: [], suggestions: [] }, []);
  const problems = (prb.data && prb.data.rows) || [];
  const reloadAll = () => {
    reload();
    prb.reload();
  };
  // a new Support request from the "Raise a ticket" button
  useEffect(() => {
    const h = () => { reload(); prb.reload(); };
    window.addEventListener('sm-tickets:reload', h);
    return () => window.removeEventListener('sm-tickets:reload', h);
  });
  if (loading && !data) return <Loading />;
  if (error) return <Alert type="error" showIcon message={error} style={{ margin: 24 }} />;
  const myId = me ? String(me._id || me.id || '') : '';
  const range = periodRange(period);
  const allRows = ((data && data.rows) || []).map((t) => ({ ...t, live: liveSla(t.sla, now) || {} }));
  // sent to management: raised by Support (toMgmt) + queue tickets Support
  // transferred to an owner / Super Admin / Admin (transferred)
  const reqRows = allRows.filter((t) => t.toMgmt || t.transferred);
  const rows = isSupport ? allRows.filter((t) => !t.toMgmt) : allRows;
  const reqKindRows = reqRows.filter((t) => reqKind === 'all' || (reqKind === 'raised' ? t.toMgmt : !t.toMgmt));
  const reqCount = (st) => reqKindRows.filter((t) => st === 'all' || answerOf(t) === st).length;
  const who = (t) => (!dept || deptOfTicket(t) === dept) && (!ownerF || t.ownerId === ownerF) && (!raiser || (t.email || t.learner) === raiser);
  const cardRows = (k) => (k === 'raised' ? allRows : rows).filter(who);
  const periodRows = rows.filter((t) => !range || inRange(t.created, range));
  const ownerOpts = [...new Map(rows.filter((t) => t.ownerId && (!dept || deptOfTicket(t) === dept)).map((t) => [t.ownerId, t.owner])).entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  const raiserOpts = [...new Map(rows.map((t) => [t.email || t.learner, t.learner])).entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  const apprRows = rows.filter((t) => t.pendingTransfer).filter(who);
  const base = filter === 'appr' ? apprRows : filter === 'req' ? reqKindRows.filter((t) => reqState === 'all' || answerOf(t) === reqState).filter(who) : cardRows(filter);
  const cats = [...new Set(rows.map((t) => t.category).filter(Boolean))].sort();
  const card = CARDS.find((c) => c[0] === filter);
  const needle = q.trim().toLowerCase();
  const list = base
    .filter((t) => !range || inRange(t.created, range))
    .filter((t) => !card || card[4](t, myId))
    .filter((t) => !cat || t.category === cat)
    .filter((t) => !pri || t.priority === pri)
    .filter((t) => !src || (src === 'student' ? t.source === 'student' : t.source !== 'student'))
    .filter((t) => !needle || [t.code, t.subject, t.learner, t.email, t.batch, t.category, t.owner].some((x) => String(x || '').toLowerCase().includes(needle)))
    // a ticket with a new admin comment goes on top (latest comment first), then newest ticket (2026-12-21)
    .sort((a, b) => (b.lastCommentAt ? new Date(b.lastCommentAt).getTime() : 0) - (a.lastCommentAt ? new Date(a.lastCommentAt).getTime() : 0) || new Date(b.created) - new Date(a.created));
  const pages = Math.max(1, Math.ceil(list.length / per));
  const pg = Math.min(page, pages);
  const shown = list.slice((pg - 1) * per, pg * per);
  const cur = allRows.find((t) => t.id === sel); // My requests too
  const openPrb = problems.filter((p) => p.status !== 'Resolved').length;
  const show = (id) => {
    setSel(id);
    setOpen(true);
  };
  const filtered = !!(q || cat || pri || src || dept || ownerF || raiser);
  const clearAll = () => { setQ(''); setCat(''); setPri(''); setSrc(''); setDept(''); setOwnerF(''); setRaiser(''); };
  const goList = (fn) => (v) => { fn(v); setView('list'); };
  return (
    <SMPage>
      <div className="tq td-page">
        <DashHero
          title="Ticket Management"
          subtitle="Raise, assign, track and resolve tickets—across departments, learners and staff."
          chips={[
            { label: 'Open', value: rows.filter((t) => !isDone(t)).length, color: '#2563EB', icon: <FolderOpenOutlined /> },
            { label: 'Overdue', value: rows.filter((t) => !isDone(t) && t.live.state === 'breached').length, color: '#DC2626', icon: <WarningOutlined /> },
            { label: 'Due Soon', value: rows.filter((t) => !isDone(t) && t.live.state === 'risk').length, color: '#D97706', icon: <FieldTimeOutlined /> },
            { label: 'Resolved', value: rows.filter(isDone).length, color: '#059669', icon: <CheckCircleOutlined /> },
          ]}
          actions={<>
            {list.length > 0 && <button type="button" className="td-btn ghost" onClick={() => exportCsv(list)} title="Download the ticket list (with acknowledgement and delay split) as CSV"><DownloadOutlined /> Export</button>}
            <button type="button" className="td-btn primary" onClick={() => setRouting(true)} title="Initial owner, owner by category, acknowledge and overdue hours"><SettingOutlined /> Routing &amp; SLA</button>
          </>}
          views={[
            ['overview', 'Overview', AppstoreOutlined],
            ['list', 'Ticket List', UnorderedListOutlined, rows.filter((t) => !isDone(t) && t.live.state === 'breached').length],
            ['board', 'Status Board', ProjectOutlined],
            ['report', 'Reports', BarChartOutlined],
          ]}
          view={view}
          setView={(v) => { setView(v); if (v === 'report' && (filter === 'prb' || filter === 'req')) setFilter('open'); }}
        />
        {(view === 'overview' || view === 'board') && (
          <TicketDashboard view={view} rows={rows} myId={myId} onOpen={show} onList={(k) => { setFilter(k === 'all' ? 'open' : k); setView('list'); }} />
        )}
        {(view === 'list' || view === 'report') && <>
        {filter === 'req' ? (
          <div className="tq-sent">
            <div className="tq-sent-hd">
              <div>
                <h3>{isSupport ? 'Sent to admin' : 'From Support & teachers'}</h3>
                <p>{isSupport ? 'Tickets you raised to owner, Super Admin or Admin, and tickets you transferred to them — with their answer.' : 'Tickets Support raised to management or transferred to an owner, Super Admin or Admin.'}</p>
              </div>
              <button type="button" className="tq-back" onClick={() => setFilter('open')}>
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5" /><path d="m12 19-7-7 7-7" /></svg>
                All tickets
              </button>
            </div>
            <div className="tq-seg" role="tablist" aria-label="Kind">
              {[['all', 'All'], ['raised', isSupport ? 'Raised by me' : 'Raised by Support'], ['transferred', isSupport ? 'Transferred by me' : 'Transferred by Support']].map(([k, l]) => (
                <button key={k} type="button" role="tab" aria-selected={reqKind === k} className={reqKind === k ? 'on' : ''} onClick={() => setReqKind(k)}>
                  {l} <i>{reqRows.filter((t) => k === 'all' || (k === 'raised' ? t.toMgmt : !t.toMgmt)).length}</i>
                </button>
              ))}
            </div>
            <div className="tq-cards four" role="tablist" aria-label="Admin answer">
              {[['all', 'c-open', 'All', 'sent to admin'], ['wait', 'c-soon', 'Waiting for admin', 'no reply yet'], ['replied', 'c-unas', 'Admin replied', 'answered, not closed yet'], ['done', 'c-done', 'Resolved', 'solved & closed']].map(([k, cls, l, h]) => (
                <button key={k} type="button" role="tab" aria-selected={reqState === k} className={`tq-card ${cls}${reqState === k ? ' on' : ''}`} onClick={() => setReqState(k)}>
                  <b>{reqCount(k)}</b>
                  <span>{l}</span>
                  <small>{h}</small>
                </button>
              ))}
            </div>
          </div>
        ) : (
        <>
        <p className="tq-intro">Every ticket raised by learners and staff, in one list. Pick a department, click a card to filter, click a ticket to reply, assign or resolve it.</p>
        <DeptStrip rows={periodRows} dept={dept} onPick={(d) => { setDept(d); setOwnerF(''); }} />
        <div className="tq-cards nine" role="tablist" aria-label="Ticket filters">
          {CARDS.map(([k, cls, label, help, fn]) => (
            <button key={k} type="button" role="tab" aria-selected={filter === k} className={`tq-card ${cls}${filter === k ? ' on' : ''}`} onClick={() => setFilter(k)}>
              <b>{cardRows(k).filter((t) => fn(t, myId) && (!range || inRange(t.created, range))).length}</b>
              <span>{label}</span>
              <small>{help}</small>
            </button>
          ))}
        </div>
        <div className="tq-period">
          <PeriodFilter value={period} onChange={setPeriod} />
          {range && <span className="ld-muted tq-period-lbl">{range[0].format('DD MMM YYYY')} – {range[1].format('DD MMM YYYY')}</span>}
        </div>
        {range && <PeriodCounts rows={rows} range={range} />}
        </>
        )}

        <div className="tq-bar">
          <input className="ld-inp tq-search" type="search" placeholder="Search tickets…" title="Ticket no., subject, name, email or batch" aria-label="Search tickets by number, subject, name, email or batch" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="ld-inp" aria-label="Category" value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="">All categories</option>
            {cats.map((c) => <option key={c}>{c}</option>)}
          </select>
          <select className="ld-inp" aria-label="Priority" value={pri} onChange={(e) => setPri(e.target.value)}>
            <option value="">All priorities</option>
            {PRIORITIES.map(([v]) => <option key={v} value={v}>{PRI_LABEL[v]}</option>)}
          </select>
          <select className="ld-inp" aria-label="Raised by" value={src} onChange={(e) => setSrc(e.target.value)}>
            <option value="">Learners & staff</option>
            <option value="student">Learners</option>
            <option value="crm">Staff</option>
          </select>
          <select className="ld-inp" aria-label="Assigned to" value={ownerF} onChange={(e) => setOwnerF(e.target.value)}>
            <option value="">Anyone assigned</option>
            {ownerOpts.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
          </select>
          <select className="ld-inp" aria-label="Raised by person" value={raiser} onChange={(e) => setRaiser(e.target.value)}>
            <option value="">Raised by anyone</option>
            {raiserOpts.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
          </select>
          {filtered && <button type="button" className="ld-btn2" onClick={clearAll}>Clear</button>}
          <button type="button" className={`ld-pill${filter === 'prb' ? ' on' : ''}`} onClick={() => setFilter(filter === 'prb' ? 'open' : 'prb')} title="One root cause behind many tickets — answer them all at once">
            Repeated problems · {openPrb}{prb.data && prb.data.suggestions.length ? ' · ⚠ new' : ''}
          </button>
          {(isSupport || reqRows.length > 0) && (
            <button type="button" className={`tq-sentbtn${filter === 'req' ? ' on' : ''}`} onClick={() => setFilter(filter === 'req' ? 'open' : 'req')} title={isSupport ? 'Tickets you raised or transferred to owner, Super Admin or Admin, and their answer' : 'Tickets the Support team raised or transferred to management'}>
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 2 11 13" /><path d="M22 2 15 22l-4-9-9-4 20-7Z" /></svg> {isSupport ? 'Sent to admin' : 'From Support & teachers'}
              <i>{reqRows.filter((t) => answerOf(t) === 'wait').length} waiting</i>
            </button>
          )}
          {apprRows.length > 0 && (
            <button type="button" className={`tq-apprbtn${filter === 'appr' ? ' on' : ''}`} onClick={() => setFilter(filter === 'appr' ? 'open' : 'appr')} title="Support asked to give these tickets to a Teacher — owner, Super Admin or Admin approves">
              ⏳ Teacher transfers <i>{apprRows.length} waiting</i>
            </button>
          )}
          {filter !== 'prb' && filter !== 'req' && <button type="button" className="ld-btn2" onClick={() => setRouting(true)} title="Initial owner, owner by category, acknowledge and overdue hours">⚙ Routing &amp; SLA</button>}
          {filter !== 'prb' && filter !== 'req' && list.length > 0 && <button type="button" className="ld-btn2" onClick={() => exportCsv(list)} title="Download this list (with acknowledgement and delay split) as CSV">⬇ Export</button>}
          {filter !== 'prb' && <span className="tq-count">{list.length !== base.length ? `${list.length} of ${base.length}` : `${list.length} ${list.length === 1 ? 'ticket' : 'tickets'}`}</span>}
        </div>

        {view === 'report' && filter !== 'prb' && filter !== 'req' ? (
          <TicketReport rows={periodRows.filter(who)} onDept={goList((d) => { setDept(d); setOwnerF(''); })} onOwner={goList(setOwnerF)} onRaiser={goList(setRaiser)} />
        ) : filter === 'prb' ? (
          <Problems data={prb.data || { rows: [], suggestions: [] }} reload={reloadAll} />
        ) : (
          <section className="ld-card" aria-label={`${card ? card[2] : ''} tickets`} style={{ padding: 0, overflow: 'hidden' }}>
            <div>
              <table className="tq-table">
                {filter === 'req'
                  ? <colgroup><col style={{ width: '34%' }} /><col style={{ width: '16%' }} /><col style={{ width: '14%' }} /><col style={{ width: '36%' }} /></colgroup>
                  : <colgroup><col style={{ width: '31%' }} /><col style={{ width: '15%' }} /><col style={{ width: '16%' }} /><col style={{ width: '18%' }} /><col style={{ width: '20%' }} /></colgroup>}
                <thead>
                  {filter === 'req'
                    ? <tr><th>Ticket</th><th>How it went</th><th>With</th><th>Admin response</th></tr>
                    : <tr><th>Ticket</th><th>Raised by</th><th>Status</th><th>Assigned to</th><th>Time left</th></tr>}
                </thead>
                <tbody>
                  {list.length === 0 && (
                    <tr><td colSpan={5} className="tq-empty"><b>{filtered ? 'No ticket matches your search.' : filter === 'req' ? (isSupport ? 'Nothing here — use “Raise a ticket”, or transfer a ticket to an admin from its detail.' : 'No ticket from the Support team.') : `No ${card ? card[2].toLowerCase() : ''} ticket.`}</b>{filtered ? 'Clear the search or pick another card.' : 'Nothing waiting here right now.'}</td></tr>
                  )}
                  {shown.map((t) => {
                    const step = STAGES.indexOf(t.stage);
                    const rowCls = isDone(t) ? 'done' : t.live.state === 'breached' ? 'late' : t.live.state === 'risk' ? 'soon' : '';
                    if (filter === 'req') return <SentRow key={t.id} t={t} isSupport={isSupport} onOpen={() => show(t.id)} me={me} onDone={reloadAll} />;
                    return (
                      <tr key={t.id} className={rowCls} tabIndex={0} onClick={() => show(t.id)} onKeyDown={(e) => e.key === 'Enter' && show(t.id)} aria-label={`${t.code} ${t.subject}`}>
                        <td>
                          <div className="tq-subj">
                            <span className="tq-code"><span className="tq-cat">{t.category}{t.area ? ` › ${t.area}` : ''}</span>{t.code}{t.restricted ? ' · 🔒 restricted' : ''}{t.escalatedTo ? ` · ⚠ escalated to ${t.escalatedTo}` : ''}</span>
                            <b>{t.subject || '(no subject)'}</b>
                            {t.description && <span className="tq-desc">{t.description}</span>}
                            {(t.comments || []).length > 0 && (() => { const c = t.comments[t.comments.length - 1]; return <span className="tq-lastcm" title={c.text}>💬 <b>{shortName(c.by)}</b> · {fmtDayTime(c.at)}: {c.text}</span>; })()}
                          </div>
                        </td>
                        <td>
                          <div className="tq-who">
                            <b>{t.createdById && t.createdById === myId ? 'You' : shortName(t.learner)}</b>
                            {t.createdById && t.createdById === myId && <small><span className="tq-tag mine">✎ You raised this</span></small>}
                            <small><span className={`tq-tag${t.source === 'student' ? '' : t.toMgmt ? ' req' : ' staff'}`}>{t.source === 'student' ? 'Learner' : t.toMgmt ? `${t.raisedByRole || 'Support'} request` : 'Staff'}</span>{t.batch ? ` · ${t.batch}` : ''}</small>
                            <small>{fmtDayTime(t.created)}</small>
                          </div>
                        </td>
                        <td>
                          <div className="tq-st">
                            <div className="tq-strow"><span className={ST_CLS[t.stage] || ''}>{t.stage}</span><span className={`tq-pri ${t.priority}`}><i />{PRI_LABEL[t.priority] || t.priority}</span></div>
                            <div className="tq-steps" aria-hidden="true">{STAGES.map((s, k) => <i key={s} className={k <= step ? 'on' : ''} />)}</div>
                            {t.waiting && !isDone(t) && <small>{WAIT_LABEL[t.waiting] || `Waiting · ${t.waiting}`}</small>}
                          </div>
                        </td>
                        <td><AssignedCell t={t} /></td>
                        <td><div className="tq-tl"><SlaCell sla={t.sla} withName={t.slaWith} />{canEdit(me, t) && <EditTicket t={t} onDone={reloadAll} />}{APPROVERS.includes((me || {}).role) && <CommentButton t={t} onSaved={reloadAll} />}{canDelete(me) && <DeleteTicket t={t} small onDone={reloadAll} />}</div></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {list.length > 0 && (
              <nav className="tq-pager" aria-label="Ticket pages">
                <span>Showing {(pg - 1) * per + 1}–{Math.min(pg * per, list.length)} of {list.length}</span>
                <div className="tq-pages">
                  <button type="button" disabled={pg <= 1} onClick={() => setPage(pg - 1)} aria-label="Previous page">‹ Prev</button>
                  {pageList(pg, pages).map((p, i) => (p === '…'
                    ? <span key={'g' + i} className="tq-gap">…</span>
                    : <button key={p} type="button" className={p === pg ? 'on' : ''} aria-current={p === pg ? 'page' : undefined} onClick={() => setPage(p)}>{p}</button>))}
                  <button type="button" disabled={pg >= pages} onClick={() => setPage(pg + 1)} aria-label="Next page">Next ›</button>
                </div>
                <select className="ld-inp" aria-label="Tickets per page" value={per} onChange={(e) => setPer(+e.target.value)}>
                  {[10, 20, 50, 100].map((n) => <option key={n} value={n}>{n} per page</option>)}
                </select>
              </nav>
            )}
          </section>
        )}
        {filter !== 'prb' && (
          <div className="tq-help">
            <span><b>Acknowledge</b> within {(data.routing && data.routing.ackHours) || 24}h · <b>overdue</b> after {(data.routing && data.routing.resolveHours) || 48}h</span>
            <span>“Waiting” pauses the clock</span>
            {data.delay30 && data.delay30.resolved > 0 && <span><b>Last 30 days</b> ({data.delay30.resolved} solved): avg {data.delay30.avgTotalH}h total = {data.delay30.avgSupportH}h Support + {data.delay30.avgLearnerH}h waiting for the learner</span>}
            {data.counts && data.counts.cameraLong > 0 && <span style={{ color: '#991b1b' }}>📷 {data.counts.cameraLong} camera issue(s) open for 2+ days</span>}
            <span>Steps: New → Triaged → Assigned → In progress → Resolved → Closed</span>
          </div>
        )}
        </>}
        <Modal open={open && !!cur} onCancel={() => setOpen(false)} footer={null} width={1040} centered rootClassName="tk-modal-root" styles={{ body: { padding: 0 } }}>
          {cur && <Detail t={cur} owners={data.owners} admins={data.admins || []} isSupport={isSupport} problems={problems} onDeleted={() => setOpen(false)} onSaved={reloadAll} />}
        </Modal>
        {routing && <RoutingPanel data={data} onClose={() => setRouting(false)} onSaved={reload} />}
      </div>
    </SMPage>
  );
}
