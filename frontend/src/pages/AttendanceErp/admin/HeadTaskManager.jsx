import React from 'react';
import { ToastProvider } from '../ui';
import TaskManager from './TaskManager';
import '../erp.css';

// Header › Team tasks (user ask 2026-12-21): a department head gives tasks to
// anyone in their department — the same Task Manager the admin uses, limited by
// the server to that department (services/hr/erpTasks.js + deptHead.js).
export default function HeadTaskManager() {
  return (
    <ToastProvider>
      <div className="erp e-page" style={{ padding: 0 }}>
        <TaskManager noTickets head />
      </div>
    </ToastProvider>
  );
}
