// Teacher header › "Raise a ticket" + "My tickets" (2026-12-04, user ask).
// A teacher raises a ticket to owner / Super Admin / Admin (same form as
// Support's), and follows their tickets in a modal: list with the admin's
// answer, click one → its detail (status, reply, files, links, notes,
// history) with "Add a note". Opens itself on /teacher?tickets=1 (the link in
// the "reply on your request" notification).
import { useCallback, useEffect, useState } from 'react';
import { Modal, message } from 'antd';
import { useSelector } from 'react-redux';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import lmsApi from '../api';
import { SupportRequestModal } from './SupportRequest';
import { RequestView } from './Tickets';
import { fmtDayTime } from './shared';
import './tickets.css';
import './supportRequest.css';
import './teacherTickets.css';

const GENERIC = ['Page not loading', 'Data wrong or missing', 'Cannot save / submit', 'Access / permission', 'Class / BBB problem'];
const PAGES = [
  ['dashboard', 'Dashboard'], ['classes', 'Live Classes', ['Start / join class', 'Class link (BBB)', 'Audio / video in class', 'Class list']],
  ['recordings', 'Recorded Classes', ['Recording missing', 'Video / audio quality', 'Upload / rename']],
  ['attendance', 'Attendance', ['Marking attendance', 'Wrong attendance', 'Corrections']], ['calendar', 'Calendar', ['Class time wrong', 'Postpone / reschedule']],
  ['messages', 'Messages'], ['students', 'Candidates'], ['learner-360', 'Learner 360'], ['engagement', 'Engagement Alerts'],
  ['doubts', 'Doubts / Questions'], ['announcements', 'Announcements'], ['assessments', 'Assessments', ['Question bank', 'Results', 'Attempts / reset', 'Proctoring']],
  ['projects', 'Project reviews'], ['assignments', 'Projects & assignments'], ['scoring', '360° & Scoring'], ['project-dashboard', 'Project allocation & timers'],
  ['account', 'Login / my account', ['Cannot log in', 'Password', 'Access / permission missing']], ['salary', 'Salary / HR'], ['other', 'Other', []],
].map(([key, label, areas]) => ({ key, label, areas: areas || GENERIC }));

const ANSWER = { wait: ['Waiting for admin', 'wait', '⏳'], replied: ['Admin replied', 'rep', '💬'], done: ['Resolved', 'done', '✓'] };
const answerOf = (t) => (['Resolved', 'Closed'].includes(t.stage) ? 'done' : (t.mgmt && t.mgmt.state) || 'wait');

export default function TeacherTickets() {
  const [raise, setRaise] = useState(false);
  const [list, setList] = useState(() => {
    try { return new URLSearchParams(window.location.search).get('tickets') === '1'; } catch (e) { return false; }
  });
  // "Tickets for me" — tickets Support sent to this teacher (2026-12-12); the
  // notification link /teacher?forme=1 opens it
  const [forMeOpen, setForMeOpen] = useState(() => {
    try { return new URLSearchParams(window.location.search).get('forme') === '1'; } catch (e) { return false; }
  });
  const [data, setData] = useState(null);
  const load = useCallback(async () => {
    const r = await lmsApi.teacherRequests().catch(() => null);
    setData(r && r.success ? r.result : { rows: [], people: [] });
  }, []);
  useEffect(() => { load(); }, [load]);
  // the notification link (/teacher?tickets=1) opens the list once
  useEffect(() => {
    if (!list && !forMeOpen) return;
    try {
      const u = new URL(window.location.href);
      if (u.searchParams.has('tickets') || u.searchParams.has('forme')) {
        u.searchParams.delete('tickets');
        u.searchParams.delete('forme');
        window.history.replaceState(null, '', u.toString());
      }
    } catch (e) { /* ignore */ }
  }, [list, forMeOpen]);
  const forMe = (data && data.forMe) || [];
  const forMeOpenCount = forMe.filter((t) => !['Resolved', 'Closed'].includes(t.stage)).length;
  const open = (data ? data.rows : []).filter((t) => answerOf(t) !== 'done').length;
  const fresh = (data ? data.rows : []).filter((t) => answerOf(t) === 'replied').length;

  return (
    <>
      <div className="tkt-hdr" role="group" aria-label="Tickets">
        <button type="button" className="tt-raise" onClick={() => setRaise(true)}>
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
          Raise a ticket
        </button>
        <button type="button" className="tt-mine" onClick={() => { setList(true); load(); }} title="Tickets you raised and the admin's answer">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9a2 2 0 0 0 2-2V5h14v2a2 2 0 0 0 0 4v2a2 2 0 0 0 0 4v2H5v-2a2 2 0 0 0-2-2" /><path d="M9 9h6M9 15h6" /></svg>
          My tickets
          {open > 0 && <i className={fresh ? 'new' : ''}>{open}</i>}
        </button>
        {(forMe.length > 0 || forMeOpen) && (
          <button type="button" className="tt-mine" onClick={() => { setForMeOpen(true); load(); }} title="Tickets Support sent to you">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 12h-6l-2 3h-4l-2-3H2" /><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" /></svg>
            Tickets for me
            {forMeOpenCount > 0 && <i className="new">{forMeOpenCount}</i>}
          </button>
        )}
      </div>
      {raise && (
        <SupportRequestModal
          pages={PAGES}
          loadPeople={async () => (data && data.people) || ((await lmsApi.teacherRequests()).result || {}).people || []}
          submit={lmsApi.teacherRequestCreate}
          uploadEntity="lms/teacher/requests/upload"
          intro={<>Need something from owner, Super Admin or Admin — a class or recording problem, access, a decision? They get it in their Tickets list; you see every answer under <b>My tickets</b>.</>}
          onDone={load}
          onClose={() => setRaise(false)}
        />
      )}
      {list && <MyTickets data={data} reload={load} onRaise={() => { setList(false); setRaise(true); }} onClose={() => setList(false)} />}
      {forMeOpen && <TicketsForMe data={data} reload={load} onClose={() => setForMeOpen(false)} />}
    </>
  );
}

function MyTickets({ data, reload, onRaise, onClose }) {
  const [sel, setSel] = useState(null);
  const [st, setSt] = useState('all');
  const rows = (data && data.rows) || [];
  const cur = rows.find((t) => t.id === sel);
  const shown = rows.filter((t) => st === 'all' || answerOf(t) === st);
  const count = (k) => rows.filter((t) => k === 'all' || answerOf(t) === k).length;
  return (
    <Modal open onCancel={onClose} footer={null} width={cur ? 1040 : 820} centered rootClassName={cur ? 'tk-modal-root' : 'sr-modal-root'} styles={{ body: { padding: 0 } }} destroyOnClose>
      {cur ? (
        <div className="tt-detail">
          <button type="button" className="tq-back tt-back" onClick={() => setSel(null)}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5" /><path d="m12 19-7-7 7-7" /></svg>
            My tickets
          </button>
          <RequestView t={{ ...cur, internalNotes: cur.internalNotes || [], history: cur.history || [], attachments: cur.attachments || [], links: cur.links || [] }} addNote={lmsApi.teacherRequestNote} onSaved={reload} />
        </div>
      ) : (
        <div className="tkt-list">
          <header className="tkt-list-hd">
            <div>
              <h2>My tickets</h2>
              <p>Tickets you raised to owner, Super Admin or Admin — click one to see the answer.</p>
            </div>
            <button type="button" className="tt-raise" onClick={onRaise}>
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
              Raise a ticket
            </button>
          </header>
          <div className="tq-seg" role="tablist" aria-label="Answer">
            {[['all', 'All'], ['wait', 'Waiting'], ['replied', 'Replied'], ['done', 'Resolved']].map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={st === k} className={st === k ? 'on' : ''} onClick={() => setSt(k)}>{l} <i>{count(k)}</i></button>
            ))}
          </div>
          {!data ? <div className="tq-empty">Loading…</div> : shown.length === 0 ? (
            <div className="tq-empty"><b>{rows.length ? 'Nothing in this list.' : 'You have not raised a ticket yet.'}</b>{rows.length ? 'Pick another filter.' : 'Use “Raise a ticket” when you need help from the admin team.'}</div>
          ) : (
            <ul className="tkt-rows">
              {shown.map((t) => {
                const a = answerOf(t);
                const m = t.mgmt || {};
                const text = a === 'wait' ? '' : String(m.text || m.note || '').trim();
                return (
                  <li key={t.id}>
                    <button type="button" className="tkt-row" onClick={() => setSel(t.id)}>
                      <span className="tkt-row-main">
                        <span className="tq-code"><span className="tq-cat">{t.category}{t.area ? ` › ${t.area}` : ''}</span>{t.code}</span>
                        <b>{t.subject}</b>
                        <small>Sent {fmtDayTime(t.created)} · {t.owner ? `with ${t.owner}` : 'with owner, Super Admin & Admin'}</small>
                      </span>
                      <span className="tkt-row-ans">
                        <span className={`tq-ans-st ${ANSWER[a][1]}`}>{ANSWER[a][2]} {ANSWER[a][0]}</span>
                        {text && <span className="tq-ans-txt">“{text.length > 110 ? `${text.slice(0, 110)}…` : text}”</span>}
                        {a !== 'wait' && m.by && <small>by {m.by}{m.at ? ` · ${fmtDayTime(m.at)}` : ''}</small>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </Modal>
  );
}

// tickets Support sent to this teacher: list → detail with reply / note /
// "I'm on it" / resolve. Support sees the answer under "Sent to admin".
const FORME_ST = [['open', 'Open'], ['done', 'Resolved'], ['all', 'All']];
const isDone = (t) => ['Resolved', 'Closed'].includes(t.stage);
export function TicketsForMe({ data, reload, onClose }) {
  const [sel, setSel] = useState(null);
  const [st, setSt] = useState('open');
  const rows = (data && data.forMe) || [];
  const cur = rows.find((t) => t.id === sel);
  const shown = rows.filter((t) => st === 'all' || (st === 'done' ? isDone(t) : !isDone(t)));
  const count = (k) => rows.filter((t) => k === 'all' || (k === 'done' ? isDone(t) : !isDone(t))).length;
  return (
    <Modal open onCancel={onClose} footer={null} width={cur ? 1040 : 820} centered rootClassName={cur ? 'tk-modal-root' : 'sr-modal-root'} styles={{ body: { padding: 0 } }} destroyOnClose>
      {cur ? (
        <div className="tt-detail">
          <button type="button" className="tq-back tt-back" onClick={() => setSel(null)}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5" /><path d="m12 19-7-7 7-7" /></svg>
            Tickets for me
          </button>
          <RequestView
            t={{ ...cur, internalNotes: cur.internalNotes || [], history: cur.history || [], attachments: cur.attachments || [], links: cur.links || [] }}
            replyLabel="Your reply"
            requestLabel={`From ${cur.raisedBy || 'Support'}`}
            withText={`From ${cur.raisedBy || 'Support'} (${cur.raisedByRole || 'Support'}) · to you`}
            actions={<AnswerBox t={cur} onSaved={reload} />}
            onSaved={reload}
          />
        </div>
      ) : (
        <div className="tkt-list">
          <header className="tkt-list-hd">
            <div>
              <h2>Tickets for me</h2>
              <p>Tickets the Support team sent to you — open one to reply or mark it resolved.</p>
            </div>
          </header>
          <div className="tq-seg" role="tablist" aria-label="Status">
            {FORME_ST.map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={st === k} className={st === k ? 'on' : ''} onClick={() => setSt(k)}>{l} <i>{count(k)}</i></button>
            ))}
          </div>
          {!data ? <div className="tq-empty">Loading…</div> : shown.length === 0 ? (
            <div className="tq-empty"><b>{rows.length ? 'Nothing in this list.' : 'No tickets for you.'}</b>{rows.length ? 'Pick another filter.' : 'When Support sends you a ticket it shows here.'}</div>
          ) : (
            <ul className="tkt-rows">
              {shown.map((t) => {
                const done = isDone(t);
                const replied = !done && !!t.resolutionNote;
                return (
                  <li key={t.id}>
                    <button type="button" className="tkt-row" onClick={() => setSel(t.id)}>
                      <span className="tkt-row-main">
                        <span className="tq-code"><span className="tq-cat">{t.category}{t.area ? ` › ${t.area}` : ''}</span>{t.code}</span>
                        <b>{t.subject}</b>
                        <small>From {t.raisedBy || 'Support'} · {fmtDayTime(t.created)} · {t.priority}</small>
                      </span>
                      <span className="tkt-row-ans">
                        <span className={`tq-ans-st ${done ? 'done' : replied ? 'rep' : 'wait'}`}>{done ? '✓ Resolved' : replied ? '💬 You replied' : t.stage === 'In progress' ? '⏳ In progress' : '⏳ Needs your answer'}</span>
                        {t.resolutionNote && <span className="tq-ans-txt">“{t.resolutionNote.length > 110 ? `${t.resolutionNote.slice(0, 110)}…` : t.resolutionNote}”</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </Modal>
  );
}

export function AnswerBox({ t, onSaved }) {
  const isTeacher = (useSelector(selectCurrentAdmin) || {}).role === 'Teacher';
  const [reply, setReply] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const done = isDone(t);
  const send = async (kind, body) => {
    setBusy(kind);
    const r = await lmsApi.teacherAssignedUpdate(t.id, body).catch((e) => ({ success: false, message: (e && e.message) || 'Could not save.' }));
    setBusy('');
    if (!(r && r.success)) return message.error((r && r.message) || 'Could not save.');
    message.success(r.message || 'Saved.');
    if (body.reply) setReply('');
    if (body.note) setNote('');
    return onSaved();
  };
  return (
    <section className="tk-box">
      <label className="ld-label">
        Reply to Support
        <textarea className="ld-inp tk-ta sm" maxLength={2000} placeholder="What you checked or did, and what Support should tell the learner…" value={reply} onChange={(e) => setReply(e.target.value)} />
      </label>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="ld-btn" disabled={!!busy || !reply.trim()} onClick={() => send('reply', { reply: reply.trim() })}>{busy === 'reply' ? 'Sending…' : 'Send reply'}</button>
        {!done && <button type="button" className="ld-btn" disabled={!!busy || (!reply.trim() && !t.resolutionNote)} title={!reply.trim() && !t.resolutionNote ? 'Write your reply first' : ''} onClick={() => send('resolve', { reply: reply.trim() || undefined, stage: 'Resolved' })}>{busy === 'resolve' ? 'Saving…' : '✓ Reply & mark resolved'}</button>}
        {!done && t.stage !== 'In progress' && <button type="button" className="ld-btn2" disabled={!!busy} onClick={() => send('start', { stage: 'In progress' })}>{busy === 'start' ? 'Saving…' : "I'm on it"}</button>}
        {done && <button type="button" className="ld-btn2" disabled={!!busy} onClick={() => send('start', { stage: 'In progress' })}>{busy === 'start' ? 'Saving…' : 'Reopen'}</button>}
      </div>
      <label className="ld-label" style={{ marginTop: 12 }}>
        Note (for Support only)
        <textarea className="ld-inp tk-ta sm" maxLength={1000} placeholder="Ask for more detail, a learner name, a screenshot…" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div><button type="button" className="ld-btn2" disabled={!!busy || !note.trim()} onClick={() => send('note', { note: note.trim() })}>{busy === 'note' ? 'Adding…' : 'Add note'}</button></div>
      {isTeacher && !done && t.toMe !== false && <PassOn t={t} onSaved={onSaved} />}
    </section>
  );
}

// a Teacher passes a ticket they hold on to anyone — a person or a whole
// department (user ask 2026-12-21: after Support's transfer is approved)
function PassOn({ t, onSaved }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState(null);
  const [toId, setToId] = useState('');
  const [q, setQ] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open || list) return;
    lmsApi.transferPeople().then((r) => setList(r && r.success ? r.result : { people: [], depts: [] })).catch(() => setList({ people: [], depts: [] }));
  }, [open, list]);
  const go = async () => {
    if (!toId) return;
    setBusy(true);
    const r = await lmsApi.teacherTransfer(t.id, { toId, note: note.trim() }).catch((e) => ({ success: false, message: (e && e.message) || 'Could not pass it on.' }));
    setBusy(false);
    if (!(r && r.success)) return message.error((r && r.message) || 'Could not pass it on.');
    message.success(r.message || 'Passed on.');
    setOpen(false);
    return onSaved();
  };
  const needle = q.trim().toLowerCase();
  const people = ((list && list.people) || []).filter((x) => !needle || `${x.name} ${x.role} ${x.dept}`.toLowerCase().includes(needle));
  const groups = [...new Set(people.map((x) => x.dept))].sort();
  return (
    <div className="tk-pass">
      {!open ? (
        <button type="button" className="ld-btn2 tk-pass-btn" onClick={() => setOpen(true)}>↪ Pass it on to someone else</button>
      ) : (
        <>
          <b className="tk-pass-t">↪ Pass this ticket on — to anyone</b>
          <div className="tk-pass-row">
            <input className="ld-inp" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a name, role or department…" />
            <select className="ld-inp" value={toId} onChange={(e) => setToId(e.target.value)}>
              <option value="">{list ? 'Choose who gets it…' : 'Loading…'}</option>
              {list && list.depts.length > 0 && <optgroup label="A whole department">{list.depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</optgroup>}
              {groups.map((g) => <optgroup key={g} label={g}>{people.filter((x) => x.dept === g).map((x) => <option key={x.id} value={x.id}>{x.name} ({x.role})</option>)}</optgroup>)}
            </select>
          </div>
          <input className="ld-inp" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Why / what they should do (optional)" />
          <div className="tk-pass-row">
            <button type="button" className="ld-btn" disabled={!toId || busy} onClick={go}>{busy ? 'Passing…' : 'Pass it on'}</button>
            <button type="button" className="ld-btn2" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </>
      )}
    </div>
  );
}
