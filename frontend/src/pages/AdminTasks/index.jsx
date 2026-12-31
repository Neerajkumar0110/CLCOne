import React from 'react';
import { useSelector } from 'react-redux';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { ToastProvider } from '@/pages/AttendanceErp/ui';
import TaskManager from '@/pages/AttendanceErp/admin/TaskManager';
import useHeadDept from '@/components/TeamTasksButton/useHeadDept';
import TeamTasksPage from '@/components/TeamTasksButton/TeamTasksPage';
import '@/pages/AttendanceErp/erp.css';

// Sidebar › Tasks for owner / Super Admin / Admin (user ask 2026-12-17): the
// same Task Manager that sat inside HRMS › Work & Leave Tracker, in its own
// sidebar tab. Same screen, same data, same server rules.
// 2026-12-31 (user ask): a department head / the team manager (e.g. Support) gets
// their Tasks here too as a full page — it used to be a window over the screen.
const ADMINS = ['owner', 'Super Admin', 'Admin'];
export default function AdminTasks() {
  const me = useSelector(selectCurrentAdmin);
  const isAdmin = !!me && ADMINS.includes(me.role) && !me.demoAccount;
  const dept = useHeadDept();
  if (!isAdmin && dept === undefined) return <div style={{ padding: 40, textAlign: 'center' }}>Loading…</div>;
  return (
    <ToastProvider>
      <div className="erp e-page" style={{ padding: 16 }}>
        {/* a head / the team manager gets the SAME Task Manager design as the admin (2026-12-31, user ask) — their own
            tasks are in it too (the server sends their team's + their own); someone who heads nothing sees their own tasks */}
        {isAdmin ? <TaskManager /> : dept ? <TaskManager noTickets head /> : <TeamTasksPage dept="" />}
      </div>
    </ToastProvider>
  );
}
