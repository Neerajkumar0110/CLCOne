import React, { useEffect, useState } from 'react';
import { Modal } from 'antd';
import { useNavigate, useLocation } from 'react-router-dom';
import dayjs from 'dayjs';
import lmsApi from '../api';

// Weekly feedback pop-up (LMS Pending Implementation PDF 2026-12-05 #1: "show
// each learner a feedback form pop-up at the configured milestone or time").
// Shows while this week's form is open (or a missed week locks the LMS) and
// the learner has not answered — at most once a day ("Later" hides it till
// tomorrow), never on the feedback page itself. Locked = it cannot be closed
// without going to the form.

const seenKey = (week) => `fbPrompt:${week}:${dayjs().format('YYYY-MM-DD')}`;

export default function FeedbackPrompt() {
  const [info, setInfo] = useState(null);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  useEffect(() => {
    let alive = true;
    const t = setTimeout(async () => {
      const r = await lmsApi.myFeedback().catch(() => null);
      if (!alive || !r || r.success === false || !r.result || !r.result.enrolled) return;
      const d = r.result;
      const win = d.window;
      const pending = win && !(d.submitted && d.submitted.weekly);
      if (!pending) return;
      const locked = !!(d.lock && d.lock.lockedWeek);
      let seen = false;
      try {
        seen = !!window.localStorage.getItem(seenKey(win.weekKey));
      } catch (e) {
        /* storage blocked */
      }
      if (seen && !locked) return;
      setInfo({ win, lock: d.lock || {}, locked });
    }, 4000); // after the page has settled
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, []);
  if (!info || pathname.startsWith('/learn/feedback')) return null;
  const { win, lock, locked } = info;
  const later = () => {
    try {
      window.localStorage.setItem(seenKey(win.weekKey), '1');
    } catch (e) {
      /* storage blocked */
    }
    setInfo(null);
  };
  const go = () => {
    setInfo(null);
    navigate('/learn/feedback');
  };
  const lockAt = lock.on && win.opensAt ? dayjs(win.opensAt).add(lock.afterDays || 7, 'day') : null;
  return (
    <Modal
      open
      centered
      width={440}
      title={locked ? 'Feedback needed to continue' : 'Your weekly feedback'}
      okText="Give feedback (2–3 min)"
      onOk={go}
      cancelText="Later"
      onCancel={locked ? go : later}
      cancelButtonProps={locked ? { style: { display: 'none' } } : undefined}
      closable={!locked}
      maskClosable={!locked}
    >
      {locked ? (
        <p>Classes, recordings, tests and projects are paused because the feedback for the week of <b>{lock.lockedWeek}</b> was not sent within {lock.afterDays} days. Send it now — access comes back at once.</p>
      ) : (
        <>
          <p>Tell us how this week went{win.dueAt ? <> — due by <b>{dayjs(win.dueAt).format('ddd D MMM, h:mm A')}</b></> : ''}. Your answers go to Support and the Project Manager only as batch averages.</p>
          {lockAt && <p style={{ color: '#9a3412', fontSize: 13 }}>If it is not sent by {lockAt.format('ddd D MMM')}, LMS access pauses until it is (per the learner policy).</p>}
        </>
      )}
    </Modal>
  );
}
