import React from 'react';
import { ToastProvider } from '../ui';
import TaskManager from './TaskManager';
import '../erp.css';

// Teacher panel › Task Manager (user ask 2026-12-07): the same Task Manager the
// admin uses in HRMS › Work & Leave Tracker, in its own sidebar tab. The
// server lets a Teacher create / assign tasks and change or delete only the
// ones they created (services/hr/erpTasks.js).
export default function TeacherTaskManager() {
  return (
    <ToastProvider>
      <div className="erp e-page" style={{ padding: 16 }}>
        <TaskManager noTickets teacher />
      </div>
    </ToastProvider>
  );
}
