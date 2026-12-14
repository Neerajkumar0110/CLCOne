import React from 'react';
import { ToastProvider } from '../ui';
import TaskManager from './TaskManager';
import '../erp.css';

// Sales › Team Tasks (user ask 2026-12-14): a Team Leader gives tasks and Sales
// targets to their own team — the same Task Manager the admin uses, limited by
// the server to the Team Leader's team (services/hr/erpTasks.js).
export default function LeaderTaskManager() {
  return (
    <ToastProvider>
      <div className="erp e-page" style={{ padding: 0 }}>
        <TaskManager noTickets leader />
      </div>
    </ToastProvider>
  );
}
