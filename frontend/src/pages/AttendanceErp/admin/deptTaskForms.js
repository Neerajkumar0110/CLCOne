// Department task forms (2026-12-18). When the owner / Super Admin / Admin picks a
// department in "Assign a task", the form shows that department's own task types
// and fields, and the task goes to the department head. Saved on the task as
// { dept, taskType, deptFields: { key: value } } — shown again in My Tasks and the sheet.
//
// field types: text | number | money | date | select (with options)

export const DEPT_FORMS = {
  Sales: {
    ph: "e.g. Call all December demo leads",
    color: '#EA580C',
    types: ['Calling drive', 'Follow-ups', 'Demo bookings', 'Fee collection', 'Lead clean-up'],
    fields: [],
  },
  Finance: {
    ph: "e.g. Collect pending fees of the Dec batch",
    color: '#059669',
    panel: 'CRM',
    types: ['Fee collection', 'Payment check', 'Refund', 'Invoice / receipt', 'Payout', 'Finance report'],
    fields: [
      { key: 'party', label: 'Student / party name', type: 'text', ph: 'Who is it for?' },
      { key: 'amount', label: 'Amount (₹)', type: 'money', ph: 'e.g. 25000' },
      { key: 'reference', label: 'Invoice / transaction no.', type: 'text', ph: 'e.g. INV-1042 or UTR' },
      { key: 'mode', label: 'Payment mode', type: 'select', options: ['UPI', 'Bank transfer', 'Card', 'Cash', 'Cheque', 'EMI / loan'] },
    ],
  },
  HR: {
    ph: "e.g. Hire 2 Sales Executives",
    color: '#DB2777',
    panel: 'HRMS',
    types: ['Hiring', 'Onboarding', 'Attendance / leave', 'Payroll', 'Policy / documents', 'Exit'],
    fields: [
      { key: 'person', label: 'Candidate / employee', type: 'text', ph: 'Name' },
      { key: 'position', label: 'Position / role', type: 'text', ph: 'e.g. Sales Executive' },
      { key: 'openings', label: 'Openings', type: 'number', ph: 'e.g. 3' },
      { key: 'workMode', label: 'Work mode', type: 'select', options: ['Office', 'Remote', 'Hybrid'] },
    ],
  },
  IT: {
    ph: "e.g. Fix the login page on mobile",
    color: '#334155',
    types: ['Bug fix', 'New feature', 'Testing', 'QA test cycle', 'Code review', 'Deployment', 'Website update'],
    fields: [
      { key: 'page', label: 'Page / link', type: 'text', ph: 'e.g. /leads or https://…' },
      { key: 'device', label: 'Device', type: 'select', options: ['Desktop', 'Mobile', 'Both'] },
      // bug tracking + QA (2026-12-31, the engineering manager's mail)
      { key: 'severity', label: 'Bug severity', type: 'select', options: ['Low', 'Medium', 'High', 'Critical'] },
      { key: 'steps', label: 'Steps to reproduce / test', type: 'text', ph: 'e.g. Open /leads → filter → page goes blank' },
    ],
  },
  LMS: {
    ph: "e.g. Upload this week's class recordings",
    color: '#0E7490',
    panel: 'LMS',
    types: ['Class schedule', 'Recording upload', 'Assessment / test', 'Content / curriculum', 'Learner doubts', 'Attendance'],
    fields: [
      { key: 'batch', label: 'Batch', type: 'text', ph: 'e.g. DEC262330PM' },
      { key: 'course', label: 'Course / module', type: 'text', ph: 'e.g. Python · Unit 3' },
      { key: 'classDate', label: 'Class date', type: 'date' },
    ],
  },
  Support: {
    ph: "e.g. Call back learners with open tickets",
    color: '#0891B2',
    panel: 'Support',
    types: ['Ticket follow-up', 'Learner query', 'Callback', 'Class support', 'Complaint'],
    fields: [
      { key: 'customer', label: 'Learner / customer', type: 'text', ph: 'Name' },
      { key: 'contact', label: 'Phone / email', type: 'text', ph: 'How to reach them' },
      { key: 'ticketNo', label: 'Ticket no.', type: 'text', ph: 'e.g. #1234' },
      { key: 'channel', label: 'Channel', type: 'select', options: ['Call', 'WhatsApp', 'Email', 'In class'] },
    ],
  },
};

export const formOf = (dept) => DEPT_FORMS[dept] || null;

/** [{ label, value }] for a saved task's department details (empty values dropped). */
export function deptDetails(t) {
  if (!t) return [];
  // project plan (2026-12-31): project, milestone and the task this one waits for — any task
  const plan = [
    t.project && { label: 'Project', value: String(t.project) },
    t.milestone && { label: 'Milestone', value: String(t.milestone) },
    t.dependsOn && { label: 'Waits for', value: String(t.dependsOnTitle || 'another task') },
  ].filter(Boolean);
  if (!t.dept) return plan;
  const form = formOf(t.dept);
  const vals = t.deptFields || {};
  const rows = [...plan];
  if (t.taskType) rows.push({ label: 'Type', value: t.taskType });
  (form ? form.fields : []).forEach((f) => {
    const v = vals[f.key];
    if (v === undefined || v === null || String(v).trim() === '') return;
    rows.push({ label: f.label, value: f.type === 'money' ? `₹${Number(v).toLocaleString('en-IN')}` : String(v) });
  });
  return rows;
}
