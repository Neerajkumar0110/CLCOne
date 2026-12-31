// Header › "Tasks" for every department head (user ask 2026-12-21): ONE window
// with two tabs —
//   Given to me: the head's own tasks (same cards as My tasks)
//   Given by me: the tasks they gave their team (Task Manager, their department only,
//                limited by the server — services/hr/erpTasks.js)
// Teachers (LMS panel) and Team Leaders (Sales › Team Tasks) have their own
// screens; owner / Super Admin / Admin use HRMS › Task Manager.
// Bell links: ?mytasks=1 opens "Given to me", ?teamtasks=1 opens "Given by me".
import React, { Suspense, lazy, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import erpApi from '@/pages/AttendanceErp/api';
import { Modal } from 'antd';
import { CheckSquareOutlined, InboxOutlined, SendOutlined } from '@ant-design/icons';
import { useMyTasks, MyTasksBody } from '@/components/TaskTargets';
import useHeadDept from './useHeadDept';
import '@/components/TaskTargets/taskTargets.css';
import '@/pages/AttendanceErp/erp.css';
import './teamTasks.css';
import { deptName } from '@/config/roles';

const HeadTaskManager = lazy(() => import('@/pages/AttendanceErp/admin/HeadTaskManager'));

// headless: no header button — the sidebar "Tasks" tab opens the window (event clc:open-tasks, 2026-12-31)
export default function TeamTasksButton({ headless = false }) {
  const dept = useHeadDept();
  const me = useSelector(selectCurrentAdmin);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState('mine'); // mine | given
  const my = useMyTasks(open && tab === 'mine');
  // the head's team (their department, not themself) — for "Give to my team"
  const [team, setTeam] = useState(null);
  useEffect(() => {
    if (!open || team || !dept) return;
    // the people I may give a task to — only below me (server rule, 2026-12-22): a TL never sees the Sales Manager or another TL
    erpApi.get('me/pass-team').then((r) => setTeam(r && r.success ? (r.result.list || []) : [])).catch(() => setTeam([]));
  }, [open, dept]); // eslint-disable-line react-hooks/exhaustive-deps
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (!dept) return;
    const q = new URLSearchParams(location.search);
    const which = q.get('teamtasks') === '1' ? 'given' : q.get('mytasks') === '1' ? 'mine' : null;
    if (!which) return;
    // bell links open the Tasks PAGE (2026-12-31), not a window
    navigate(`/tasks?tab=${which}`, { replace: location.pathname === '/tasks' });
  }, [dept, location.search]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!dept) return undefined;
    const openIt = () => navigate('/tasks?tab=mine');
    window.addEventListener('clc:open-tasks', openIt);
    return () => window.removeEventListener('clc:open-tasks', openIt);
  }, [dept]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!dept) return null;
  const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const late = my.openRows.filter((r) => r.due && r.due < today).length;
  return (
    <>
      {!headless && <button type="button" className={`tt-btn ${late ? 'low' : 'plain'}`} onClick={() => { setOpen(true); my.load(); }} title={dept === 'All' ? 'Your tasks and the tasks you gave every team' : `Your tasks and the tasks you gave the ${deptName(dept)} team`}>
        <CheckSquareOutlined />
        <span>Tasks</span>
        <b>{my.openRows.length}</b>
      </button>}
      <Modal open={open} onCancel={() => setOpen(false)} footer={null} width="min(1180px, 94vw)" centered rootClassName="tt-modal tmh-modal wide" title={null}>
        <div className="tmh-top">
          <div className="tmh-title">
            <span className="tt-head-ic"><CheckSquareOutlined /></span>
            <div>
              <h3>Tasks</h3>
              <p>{dept === 'All' ? 'What you got, and what you gave every team — with their progress and reports.' : <>What you got, and what you gave your {deptName(dept)} team — in one place.</>}</p>
            </div>
          </div>
          <div className="tmh-tabs" role="tablist" aria-label="Whose tasks">
            <button type="button" role="tab" aria-selected={tab === 'mine'} className={tab === 'mine' ? 'on' : ''} onClick={() => { setTab('mine'); my.load(); }}>
              <InboxOutlined /> Given to me <i>{my.openRows.length}</i>
            </button>
            <button type="button" role="tab" aria-selected={tab === 'given'} className={tab === 'given' ? 'on' : ''} onClick={() => setTab('given')}>
              <SendOutlined /> Given by me
            </button>
          </div>
        </div>
        {tab === 'mine' ? (
          // same look as "Given by me" (user ask 2026-12-21): the Task Manager banner + stats, then the cards
          <div className="tmh-mine2">
            {/* same as the My Tasks window (2026-12-22): filter tabs, one column, accordion — today's first */}
            <MyTasksBody my={my} compactHead team={team} />
          </div>
        ) : (
          <Suspense fallback={<div style={{ padding: 40, textAlign: 'center' }}>Loading…</div>}>
            <HeadTaskManager />
          </Suspense>
        )}
      </Modal>
    </>
  );
}
