import React from 'react';
import { ToastProvider } from '@/pages/AttendanceErp/ui';
import TaskManager from '@/pages/AttendanceErp/admin/TaskManager';
import '@/pages/AttendanceErp/erp.css';

// Sidebar › Tasks for owner / Super Admin / Admin (user ask 2026-12-17): the
// same Task Manager that sat inside HRMS › Work & Leave Tracker, in its own
// sidebar tab. Same screen, same data, same server rules.
export default function AdminTasks() {
  return (
    <ToastProvider>
      <div className="erp e-page" style={{ padding: 16 }}>
        <TaskManager />
      </div>
    </ToastProvider>
  );
}
