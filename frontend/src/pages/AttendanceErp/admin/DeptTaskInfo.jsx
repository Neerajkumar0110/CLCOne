import React from 'react';
import { deptDetails, formOf } from './deptTaskForms';
import './deptTaskInfo.css';
import { deptName } from '@/config/roles';

// Department task details (type + the department's own fields), shown to the
// person who got the task — My Tasks, the task sheet and the Sales target card (2026-12-18).
export default function DeptTaskInfo({ task, style }) {
  const rows = deptDetails(task);
  if (!rows.length) return null;
  const c = (formOf(task.dept) || {}).color || '#64748B';
  return (
    <div className="dti" style={{ '--c': c, ...style }}>
      <span className="dti-dept">{task.dept ? deptName(task.dept) : 'Project plan'}{task.viaHead ? ' · to you as head' : ''}</span>
      {rows.map((r) => (
        <span key={r.label} className="dti-kv"><small>{r.label}</small><b>{r.value}</b></span>
      ))}
    </div>
  );
}
