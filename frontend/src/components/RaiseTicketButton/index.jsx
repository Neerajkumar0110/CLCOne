// Header › "Raise ticket" for every employee and head (user ask 2026-12-21):
// anyone in the CRM can raise a ticket from any page. It lands in the Support
// queue (Support moves it on to the right department / person); the raiser gets
// the confirmation and sees replies in their bell. Support, Teacher and the
// learner portal have their own raise flows.
import React, { useState } from 'react';
import { useSelector } from 'react-redux';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { request } from '@/request';
import NewTicketModal from '@/components/NewTicketModal';
import './raiseTicket.css';

const OWN_FLOW = ['Student', 'Support', 'Teacher'];

export default function RaiseTicketButton() {
  const admin = useSelector(selectCurrentAdmin);
  const [open, setOpen] = useState(false);
  if (!admin || admin.demoAccount || OWN_FLOW.includes(admin.role)) return null;
  const add = (t) =>
    request.create({
      entity: 'ticket',
      jsonData: { subject: t.subject, category: t.category, priority: t.priority, description: t.description, ...(t.onBehalfOf ? { onBehalfOf: t.onBehalfOf } : {}) },
    });
  return (
    <>
      <button type="button" className="rt-btn" onClick={() => setOpen(true)} title="Raise a ticket — any problem, to any department">
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 9V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z" />
          <path d="M12 9v4M10 11h4" />
        </svg>
        <span>Raise ticket</span>
      </button>
      {open && <NewTicketModal open={open} onClose={() => setOpen(false)} onAdd={add} />}
    </>
  );
}
