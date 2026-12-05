// Teacher header › "Raise a ticket" + "My tickets" (2026-12-04, user ask).
// A teacher raises a ticket to owner / Super Admin / Admin (same form as
// Support's), and follows their tickets in a modal: list with the admin's
// answer, click one → its detail (status, reply, files, links, notes,
// history) with "Add a note". Opens itself on /teacher?tickets=1 (the link in
// the "reply on your request" notification).
import { useCallback, useEffect, useState } from 'react';
import { Modal } from 'antd';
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
  const [data, setData] = useState(null);
  const load = useCallback(async () => {
    const r = await lmsApi.teacherRequests().catch(() => null);
    setData(r && r.success ? r.result : { rows: [], people: [] });
  }, []);
  useEffect(() => { load(); }, [load]);
  // the notification link (/teacher?tickets=1) opens the list once
  useEffect(() => {
    if (!list) return;
    try {
      const u = new URL(window.location.href);
      if (u.searchParams.has('tickets')) { u.searchParams.delete('tickets'); window.history.replaceState(null, '', u.toString()); }
    } catch (e) { /* ignore */ }
  }, [list]);
  const open = (data ? data.rows : []).filter((t) => answerOf(t) !== 'done').length;
  const fresh = (data ? data.rows : []).filter((t) => answerOf(t) === 'replied').length;

  return (
    <>
      <div className="tt-head" role="group" aria-label="Tickets">
        <button type="button" className="tt-raise" onClick={() => setRaise(true)}>
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
          Raise a ticket
        </button>
        <button type="button" className="tt-mine" onClick={() => { setList(true); load(); }} title="Tickets you raised and the admin's answer">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9a2 2 0 0 0 2-2V5h14v2a2 2 0 0 0 0 4v2a2 2 0 0 0 0 4v2H5v-2a2 2 0 0 0-2-2" /><path d="M9 9h6M9 15h6" /></svg>
          My tickets
          {open > 0 && <i className={fresh ? 'new' : ''}>{open}</i>}
        </button>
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
        <div className="tt-list">
          <header className="tt-list-hd">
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
            <ul className="tt-rows">
              {shown.map((t) => {
                const a = answerOf(t);
                const m = t.mgmt || {};
                const text = a === 'wait' ? '' : String(m.text || m.note || '').trim();
                return (
                  <li key={t.id}>
                    <button type="button" className="tt-row" onClick={() => setSel(t.id)}>
                      <span className="tt-row-main">
                        <span className="tq-code"><span className="tq-cat">{t.category}{t.area ? ` › ${t.area}` : ''}</span>{t.code}</span>
                        <b>{t.subject}</b>
                        <small>Sent {fmtDayTime(t.created)} · {t.owner ? `with ${t.owner}` : 'with owner, Super Admin & Admin'}</small>
                      </span>
                      <span className="tt-row-ans">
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
