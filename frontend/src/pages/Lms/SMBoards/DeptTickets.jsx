// Support page for every department (user ask 2026-12-21): HR, Finance, IT,
// Sales … see the tickets that came to THEM or their team — given by Support,
// transferred on by someone, or sent to the whole department — and the tickets
// they raised themselves. Support / owner / admins keep their own screens.
// Data: GET /api/lms/assigned-tickets?raised=1 (smBoards.assignedTickets).
import { useCallback, useEffect, useMemo, useState } from 'react';
import dayjs from 'dayjs';
import { request } from '@/request';
import NewTicketModal from '@/components/NewTicketModal';
import { RequestView, SlaCell } from './Tickets';
import { AnswerBox } from './TeacherTickets';
import { fmtDayTime } from './shared';
import './tickets.css';
import './teacherTickets.css';
import './deptTickets.css';
import { deptName } from '@/config/roles';

const isDone = (t) => ['Resolved', 'Closed'].includes(t.stage);
const isOver = (t) => !isDone(t) && t.sla && t.sla.dueAt && new Date(t.sla.dueAt).getTime() < Date.now();
const ini = (n) => String(n || '?').replace(/\(.*\)/g, '').split(' ').filter((w) => /^[A-Za-z]/.test(w)).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?';
function ago(d) {
  if (!d) return '';
  const m = Math.max(0, Math.round((Date.now() - new Date(d).getTime()) / 60000));
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ${h % 24}h ago`;
}
// when it reached the current holder (the last hand-over), else when it was raised
const cameAt = (t) => (t.handover && t.handover.at) || t.created;

const IC = {
  inbox: 'M22 12h-6l-2 3h-4l-2-3H2M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z',
  wait: 'M12 6v6l4 2M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z',
  alert: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  check: 'M22 11.1V12a10 10 0 1 1-5.9-9.1M22 4 12 14l-3-3',
  send: 'm22 2-7 20-4-9-9-4zM22 2 11 13',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  team: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  plus: 'M12 5v14M5 12h14',
};
const Ic = ({ d, s = 18 }) => (
  <svg viewBox="0 0 24 24" width={s} height={s} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);

export default function DeptTickets() {
  const [data, setData] = useState(null);
  const [view, setView] = useState('forme'); // forme | raised
  const [st, setSt] = useState('open'); // open | wait | progress | over | done | all
  const [who, setWho] = useState('all'); // all | me | team
  const [from, setFrom] = useState('');
  const [period, setPeriod] = useState('');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(null);
  const [raise, setRaise] = useState(false);

  const load = useCallback(async () => {
    const r = await request.get({ entity: 'lms/assigned-tickets?raised=1' }).catch(() => null);
    setData(r && r.success ? r.result : { forMe: [], raised: [] });
  }, []);
  useEffect(() => {
    load();
    const id = setInterval(() => document.visibilityState === 'visible' && load(), 2 * 60 * 1000);
    return () => clearInterval(id);
  }, [load]);

  const dept = (data && data.dept) || '';
  const forMe = (data && data.forMe) || [];
  const raised = (data && data.raised) || [];
  const base = view === 'forme' ? forMe : raised;
  const fromOpts = useMemo(() => [...new Set(forMe.map((t) => t.raisedBy).filter(Boolean))].sort(), [forMe]);

  const inPeriod = (t) => {
    if (!period) return true;
    const d = dayjs(cameAt(t));
    if (period === 'today') return d.isSame(dayjs(), 'day');
    if (period === '7') return d.isAfter(dayjs().subtract(7, 'day'));
    if (period === '30') return d.isAfter(dayjs().subtract(30, 'day'));
    return true;
  };
  const matchQ = (t) => {
    const s = q.trim().toLowerCase();
    if (!s) return true;
    return [t.code, t.subject, t.description, t.learner, t.raisedBy, t.category, t.owner].some((v) => String(v || '').toLowerCase().includes(s));
  };
  const pre = base.filter((t) => inPeriod(t) && matchQ(t) && (view !== 'forme' || ((who === 'all' || (who === 'me' ? t.toMe : !t.toMe)) && (!from || t.raisedBy === from))));
  const stOk = (t, k) =>
    k === 'all' ? true : k === 'done' ? isDone(t) : k === 'over' ? isOver(t) : k === 'progress' ? !isDone(t) && t.stage === 'In progress' : k === 'wait' ? !isDone(t) && t.stage !== 'In progress' : !isDone(t);
  const rows = pre.filter((t) => stOk(t, st)).sort((a, b) => (isOver(b) - isOver(a)) || new Date(cameAt(b)) - new Date(cameAt(a)));
  const n = (k) => pre.filter((t) => stOk(t, k)).length;
  const cur = base.find((t) => t.id === sel);
  const clear = () => { setSt('open'); setWho('all'); setFrom(''); setPeriod(''); setQ(''); };

  const CARDS = [
    ['open', 'Open', view === 'forme' ? 'still with you / your team' : 'not solved yet', IC.inbox, 'blue'],
    ['wait', view === 'forme' ? 'Needs your answer' : 'Waiting', view === 'forme' ? 'nobody started yet' : 'not picked up yet', IC.wait, 'amber'],
    ['progress', 'In progress', 'being worked on', IC.send, 'violet'],
    ['over', 'Overdue', '48 h passed, not solved', IC.alert, 'red'],
    ['done', 'Resolved', 'closed with an answer', IC.check, 'green'],
  ];

  if (cur) {
    return (
      <div className="dtk">
        <button type="button" className="tq-back" onClick={() => setSel(null)}>
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5" /><path d="m12 19-7-7 7-7" /></svg>
          {view === 'forme' ? `${dept || 'My'} tickets` : 'Raised by me'}
        </button>
        <div className="dtk-detail">
          <RequestView
            t={{ ...cur, internalNotes: cur.internalNotes || [], history: cur.history || [], attachments: cur.attachments || [], links: cur.links || [] }}
            replyLabel={view === 'forme' ? 'Your reply' : 'Answer'}
            requestLabel={view === 'forme' ? `From ${cur.raisedBy || 'Support'}` : 'Your ticket'}
            withText={view === 'forme' ? `From ${cur.raisedBy || 'Support'} · to ${cur.toMe ? 'you' : `${deptName(dept)} team`}` : `With ${cur.owner || (cur.ownerDept ? `${deptName(cur.ownerDept)} team` : 'Support queue')}`}
            actions={view === 'forme' ? <AnswerBox t={cur} onSaved={load} /> : null}
            onSaved={load}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="dtk">
      <header className="dtk-hero">
        <div className="dtk-hero-l">
          <span className="dtk-hero-ic"><Ic d={IC.inbox} s={22} /></span>
          <div>
            <h1>{dept && dept !== 'CRM' ? `${deptName(dept)} tickets` : 'My tickets'}</h1>
            <p>Tickets given to you or your {dept && dept !== 'CRM' ? dept : ''} team — by Support or passed on by someone — and the tickets you raised. Open one to reply or mark it resolved.</p>
          </div>
        </div>
        <div className="dtk-hero-r">
          <div className="dtk-stat"><b>{forMe.filter((t) => !isDone(t)).length}</b><span>Open for you</span></div>
          <div className={`dtk-stat${forMe.some(isOver) ? ' red' : ''}`}><b>{forMe.filter(isOver).length}</b><span>Overdue</span></div>
          <div className="dtk-stat"><b>{raised.filter((t) => !isDone(t)).length}</b><span>You raised · open</span></div>
          <button type="button" className="dtk-raise" onClick={() => setRaise(true)}><Ic d={IC.plus} s={16} /> Raise ticket</button>
        </div>
      </header>

      <div className="dtk-tabs" role="tablist" aria-label="Whose tickets">
        <button type="button" role="tab" aria-selected={view === 'forme'} className={view === 'forme' ? 'on' : ''} onClick={() => { setView('forme'); setSel(null); }}>
          <Ic d={IC.team} s={16} /> For me &amp; my team <i>{forMe.length}</i>
        </button>
        <button type="button" role="tab" aria-selected={view === 'raised'} className={view === 'raised' ? 'on' : ''} onClick={() => { setView('raised'); setSel(null); setWho('all'); setFrom(''); }}>
          <Ic d={IC.send} s={16} /> Raised by me <i>{raised.length}</i>
        </button>
      </div>

      <div className="dtk-cards" role="tablist" aria-label="Status">
        {CARDS.map(([k, l, h, d, c]) => (
          <button key={k} type="button" role="tab" aria-selected={st === k} className={`dtk-card ${c}${st === k ? ' on' : ''}`} onClick={() => setSt(st === k ? 'all' : k)}>
            <span className="dtk-card-ic"><Ic d={d} /></span>
            <span className="dtk-card-tx"><b>{n(k)}</b><strong>{l}</strong><small>{h}</small></span>
          </button>
        ))}
      </div>

      <section className="dtk-panel">
        <div className="dtk-bar">
          <input className="dtk-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search ticket no., subject, message or name…" />
          {view === 'forme' && (
            <>
              <div className="dtk-seg" role="group" aria-label="Given to">
                {[['all', 'All'], ['me', 'To me'], ['team', `To ${dept && dept !== 'CRM' ? dept : 'team'}`]].map(([k, l]) => (
                  <button key={k} type="button" className={who === k ? 'on' : ''} onClick={() => setWho(k)}>{l}</button>
                ))}
              </div>
              <select className="dtk-sel" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Given by">
                <option value="">Given by anyone</option>
                {fromOpts.map((x) => <option key={x} value={x}>{x}</option>)}
              </select>
            </>
          )}
          <select className="dtk-sel" value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="When">
            <option value="">Any time</option>
            <option value="today">Came today</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
          </select>
          {(q || who !== 'all' || from || period || st !== 'open') && <button type="button" className="dtk-clear" onClick={clear}>Clear</button>}
          <span className="dtk-count">{rows.length} ticket{rows.length === 1 ? '' : 's'}</span>
        </div>

        {!data ? <div className="dtk-empty">Loading…</div> : rows.length === 0 ? (
          <div className="dtk-empty">
            <b>{base.length ? 'Nothing in this view' : view === 'forme' ? 'No tickets for you yet' : 'You have not raised a ticket'}</b>
            <span>{base.length ? 'Pick another status or clear the filters.' : view === 'forme' ? `When Support or someone gives a ticket to you or the ${dept && dept !== 'CRM' ? dept : ''} team, it shows here.` : 'Use Raise ticket for any problem — it goes to Support first.'}</span>
          </div>
        ) : (
          <table className="dtk-tbl">
            <colgroup><col style={{ width: '34%' }} /><col style={{ width: '20%' }} /><col style={{ width: '16%' }} /><col style={{ width: '15%' }} /><col style={{ width: '15%' }} /></colgroup>
            <thead>
              <tr>
                <th>Ticket</th>
                <th>{view === 'forme' ? 'Given by · to' : 'With'}</th>
                <th>Came</th>
                <th>Status</th>
                <th>Time left</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => {
                const done = isDone(t);
                const replied = !done && !!t.resolutionNote;
                return (
                  <tr key={t.id} className={`${isOver(t) ? 'over' : ''}${done ? ' done' : ''}`} onClick={() => setSel(t.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setSel(t.id)}>
                    <td>
                      <div className="dtk-t">
                        <span className="dtk-code">{t.code}<em className={`dtk-pri ${String(t.priority || '').toLowerCase()}`}>{t.priority}</em></span>
                        <b>{t.subject}</b>
                        <small>{t.category}{t.area ? ` › ${t.area}` : ''}{t.learner && view === 'forme' ? ` · raised by ${t.learner}` : ''}</small>
                      </div>
                    </td>
                    <td>
                      {view === 'forme' ? (
                        <div className="dtk-who">
                          <span className="dtk-av">{ini(t.raisedBy)}</span>
                          <span>
                            <b>{t.raisedBy || 'Support'}</b>
                            <small className={t.toMe ? 'me' : 'team'}><Ic d={t.toMe ? IC.user : IC.team} s={12} /> {t.toMe ? 'to you' : `to ${t.ownerDept || dept} team`}</small>
                          </span>
                        </div>
                      ) : (
                        <div className="dtk-who">
                          <span className="dtk-av alt">{ini(t.owner || t.ownerDept || 'Support')}</span>
                          <span><b>{t.owner || (t.ownerDept ? `${deptName(t.ownerDept)} team` : 'Support queue')}</b><small>{t.ownerRole || (t.ownerDept ? 'Department' : 'not picked yet')}</small></span>
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="dtk-came"><b>{fmtDayTime(cameAt(t))}</b><small>{ago(cameAt(t))}</small></div>
                    </td>
                    <td>
                      <span className={`dtk-st ${done ? 'done' : replied ? 'rep' : t.stage === 'In progress' ? 'prog' : 'wait'}`}>
                        {done ? 'Resolved' : replied ? 'Replied' : t.stage === 'In progress' ? 'In progress' : view === 'forme' ? 'Needs answer' : 'Waiting'}
                      </span>
                    </td>
                    <td><SlaCell sla={t.sla} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      {raise && (
        <NewTicketModal
          open={raise}
          onClose={() => setRaise(false)}
          onAdd={async (t) => {
            const r = await request.create({ entity: 'ticket', jsonData: { subject: t.subject, category: t.category, priority: t.priority, description: t.description } });
            if (r && r.success) { setView('raised'); load(); }
            return r;
          }}
        />
      )}
    </div>
  );
}
