// Header › "Tickets for me" for every department (user ask 2026-12-15): when
// Support gives a ticket to someone in Sales, Finance, HR, IT … it shows here —
// open it, reply, mark it resolved or add a note for Support. The same view the
// Teacher panel has (pages/Lms/SMBoards/TeacherTickets). The bell link ?forme=1
// opens it. Hidden while nobody has given this person a ticket.
import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { useLocation, useNavigate } from 'react-router-dom';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { request } from '@/request';
import '@/pages/Lms/SMBoards/teacherTickets.css';

const TicketsForMe = lazy(() => import('@/pages/Lms/SMBoards/TeacherTickets').then((m) => ({ default: m.TicketsForMe })));
// they have their own Tickets screens
const OWN_SCREENS = ['owner', 'Super Admin', 'Admin', 'Support', 'Teacher', 'Student'];

export default function AssignedTickets() {
  const admin = useSelector(selectCurrentAdmin);
  const on = !!admin && !OWN_SCREENS.includes(admin.role);
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const load = useCallback(async () => {
    const r = await request.get({ entity: 'lms/assigned-tickets' }).catch(() => null);
    setData(r && r.success ? r.result : { forMe: [] });
  }, []);
  useEffect(() => {
    if (!on) return undefined;
    load();
    const id = setInterval(() => document.visibilityState === 'visible' && load(), 3 * 60 * 1000);
    return () => clearInterval(id);
  }, [on, load]);
  // the bell's ?forme=1 opens it
  useEffect(() => {
    if (!on) return;
    const q = new URLSearchParams(location.search);
    if (q.get('forme') !== '1') return;
    setOpen(true);
    load();
    q.delete('forme');
    navigate({ pathname: location.pathname, search: q.toString() ? `?${q}` : '' }, { replace: true });
  }, [on, location.search]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!on) return null;
  const rows = (data && data.forMe) || [];
  const openN = rows.filter((t) => !['Resolved', 'Closed'].includes(t.stage)).length;
  if (!rows.length && !open) return null;
  return (
    <>
      <button type="button" className="at-btn" onClick={() => { setOpen(true); load(); }} title="Tickets the Support team gave you">
        <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 12h-6l-2 3h-4l-2-3H2" /><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" /></svg>
        <span>Tickets for me</span>
        {openN > 0 && <b>{openN}</b>}
      </button>
      {open && (
        <Suspense fallback={null}>
          <TicketsForMe data={data} reload={load} onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
