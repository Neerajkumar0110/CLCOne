// Sidebar › Tasks as a full page for a department head / the team manager / a Team Leader
// (user ask 2026-12-31: "like the admin's" — no window over the screen any more).
// Same two tabs the window had: Given to me (their own tasks) and Given by me
// (the Task Manager, limited by the server to their team).
import React, { Suspense, lazy, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CheckSquareOutlined, InboxOutlined, SendOutlined } from '@ant-design/icons';
import erpApi from '@/pages/AttendanceErp/api';
import { useMyTasks, MyTasksBody } from '@/components/TaskTargets';
import { deptName } from '@/config/roles';
import '@/components/TaskTargets/taskTargets.css';
import '@/pages/AttendanceErp/erp.css';
import './teamTasks.css';

const HeadTaskManager = lazy(() => import('@/pages/AttendanceErp/admin/HeadTaskManager'));

export default function TeamTasksPage({ dept }) {
  const location = useLocation();
  const navigate = useNavigate();
  const q0 = new URLSearchParams(location.search).get('tab');
  const [tab, setTab] = useState(q0 === 'given' ? 'given' : 'mine');
  const my = useMyTasks(tab === 'mine');
  const [team, setTeam] = useState(null);
  useEffect(() => {
    my.load();
    erpApi.get('me/pass-team').then((r) => setTeam(r && r.success ? r.result.list || [] : [])).catch(() => setTeam([]));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // ?tab=given | mine from the bell / dashboard links
  useEffect(() => {
    if (q0 === 'given' || q0 === 'mine') setTab(q0);
  }, [q0]);
  const pick = (t) => {
    setTab(t);
    if (t === 'mine') my.load();
    navigate({ pathname: location.pathname, search: `?tab=${t}` }, { replace: true });
  };
  const who = dept === 'All' ? 'every team' : `your ${deptName(dept)} team`;
  return (
    <div className="tmh-page">
      <div className="tmh-top">
        <div className="tmh-title">
          <span className="tt-head-ic"><CheckSquareOutlined /></span>
          <div>
            <h3>Tasks</h3>
            <p>What you got, and what you gave {who} — with their progress and reports.</p>
          </div>
        </div>
        <div className="tmh-tabs" role="tablist" aria-label="Whose tasks">
          <button type="button" role="tab" aria-selected={tab === 'mine'} className={tab === 'mine' ? 'on' : ''} onClick={() => pick('mine')}>
            <InboxOutlined /> Given to me <i>{my.openRows.length}</i>
          </button>
          {dept ? <button type="button" role="tab" aria-selected={tab === 'given'} className={tab === 'given' ? 'on' : ''} onClick={() => pick('given')}>
            <SendOutlined /> Given by me
          </button> : null}
        </div>
      </div>
      {tab === 'mine' || !dept ? (
        <div className="tmh-mine2">
          <MyTasksBody my={my} compactHead team={team} />
        </div>
      ) : (
        <Suspense fallback={<div style={{ padding: 40, textAlign: 'center' }}>Loading…</div>}>
          <HeadTaskManager />
        </Suspense>
      )}
    </div>
  );
}
