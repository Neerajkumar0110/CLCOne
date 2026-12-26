import { useCallback, useEffect, useRef, useState } from 'react';
import api, { erpPreview } from '../api';
// My Tasks — task helpers + the server store (useTasks, 2026-12-01; was browser-only).
// Each task carries its own sheet (columns + rows), e.g. a testing sheet.
// Kept in localStorage per employee, so a sheet opened in another tab sees
// the same data (and the 'storage' event keeps both tabs in step).

export const uid = () => Math.random().toString(36).slice(2, 9);
const ist = (n = 0) => new Date(Date.now() + 5.5 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
export const todayIst = () => ist(0);

export const RESULTS = ['Not run', 'Pass', 'Fail', 'Blocked'];
export const RESULT_C = { 'Not run': '#64748B', Pass: '#16A34A', Fail: '#DC2626', Blocked: '#F59E0B' };
export const TASK_ST = ['Assigned', 'In progress', 'Submitted', 'Changes needed', 'Done'];
export const TASK_ST_C = { Assigned: '#64748B', 'In progress': '#2563EB', Submitted: '#7C3AED', 'Changes needed': '#EA580C', Done: '#16A34A' };
// who may review a submitted task (mark it done, send it back, change its status)
export const REVIEW_ROLES = ['owner', 'Super Admin', 'Admin'];
export const canReview = (u) => !!u && REVIEW_ROLES.includes(u.role);
// Submitted (waiting for review) and Done are closed: the sheet is read-only
export const isClosed = (t) => t.status === 'Submitted' || t.status === 'Done';
// given again (2026-12-24): an overdue task handed out again ("Assign again for today")
// stays Overdue for good — even if it is submitted later — and can no longer be
// started or submitted; the new copy is the one to work on. Older copies have no
// givenAgain mark, so a task some other task points to (againOf) counts too.
export const givenAgainIds = (list) => {
  const s = new Set();
  (list || []).forEach((t) => { if (t && t.againOf) s.add(t.againOf); if (t && t.givenAgain) s.add(t.id); });
  return s;
};
// Task demo login (2026-11-30): "Panel to work in" can be a role — the
// employee then gets a link that logs in as that role's demo account.
export const DEMO_ROLES = ['owner', 'Super Admin', 'Admin', 'Sales Manager', 'Team Manager', 'Senior Executive', 'Executive', 'Team Leader', 'Assistant Team Leader', 'Sales Intern', 'Support', 'Finance', 'HR', 'Web Developer', 'AI Intern', 'Teacher', 'Student'];
export const roleName = (r) => (r === 'owner' ? 'Owner' : r);
// close a task's demo link (submitted / done / deleted)
export function closeDemo(t, reason) {
  if (!t || !t.demoRole) return;
  api.post(`tasks/${encodeURIComponent(t.id)}/demo-link/revoke`, { reason }).catch(() => {});
}
// a review step — keeps a small history on the task
export function reviewTask(t, status, note, by) {
  const at = new Date().toISOString();
  return {
    ...t,
    status,
    reviewNote: note || '',
    reviewedBy: by || 'Admin',
    reviewedAt: at,
    history: [...(t.history || []), { at, by: by || 'Admin', status, note: note || '' }],
  };
}
export const PRIORITY_C = { Low: '#16A34A', Medium: '#F59E0B', High: '#DC2626' };

// fallback list of who a finished task can go to (real people come from /tasks-recipients)
export const RECIPIENTS = [
  { id: 'owner', name: 'Owner', sub: 'Company owner' },
  { id: 'sa', name: 'Super Admin', sub: 'Full access admin' },
  { id: 'pm', name: 'Project Manager', sub: 'vishakha' },
  { id: 'tl', name: 'Team Lead', sub: 'IT team' },
  { id: 'qa', name: 'QA Lead', sub: 'Testing' },
  { id: 'hr', name: 'HR', sub: 'Human resources' },
  { id: 'support', name: 'Support', sub: 'support@careerlabconsulting.com' },
];

const testingSheet = (cases) => ({
  cols: [
    { key: 'case', label: 'Test case', type: 'text', w: 220 },
    { key: 'steps', label: 'Steps', type: 'text', w: 240 },
    { key: 'expected', label: 'Expected', type: 'text', w: 200 },
    { key: 'actual', label: 'Actual', type: 'text', w: 200 },
    { key: 'result', label: 'Result', type: 'result', w: 120 },
    { key: 'notes', label: 'Notes', type: 'text', w: 180 },
  ],
  rows: cases.map(([c, steps, exp]) => ({ id: uid(), case: c, steps, expected: exp, actual: '', result: 'Not run', notes: '' })),
});

export const SAMPLE_TASKS = () => [
  {
    id: uid(),
    title: 'Test the LMS login flow',
    from: 'Project Manager',
    due: ist(2),
    priority: 'High',
    status: 'Assigned',
    desc: 'Check password login, wrong password, forgot password and the email-code rule for candidates.',
    sheet: testingSheet([
      ['Login with the right password', 'Open /login → enter email + password → Login', 'LMS opens'],
      ['Wrong password', 'Enter a wrong password', '"Incorrect email or password"'],
      ['Forgot password', 'Click Forgot password → follow the email', 'New password works'],
      ['Email code for a candidate', 'Ask for a code with a candidate email', 'Told to use the password'],
    ]),
  },
  {
    id: uid(),
    title: 'Test My Project page on mobile',
    from: 'QA Lead',
    due: ist(4),
    priority: 'Medium',
    status: 'In progress',
    desc: 'Open My Project on a phone and check the brief, submission and review cards.',
    sheet: testingSheet([
      ['Brief opens in a modal', 'Tap "Read brief"', 'Full brief, readable'],
      ['Submit a version', 'Tap Submit → add GitHub link → Submit', 'v1 shows in history'],
      ['Stepper fits the screen', 'Look at the lifecycle steps', 'No sideways scroll'],
    ]),
  },
  {
    id: uid(),
    title: 'Check the weekly report numbers',
    from: 'Team Lead',
    due: ist(-1),
    priority: 'Low',
    status: 'Assigned',
    desc: 'Compare the weekly attendance report with the raw data for 3 employees.',
    sheet: testingSheet([
      ['Employee 1 totals match', 'Open report → compare with Attendance', 'Same hours'],
      ['Employee 2 totals match', 'Same as above', 'Same hours'],
      ['Employee 3 totals match', 'Same as above', 'Same hours'],
    ]),
  },
];

// ONE key for this browser (2026-11-30 c): the list tab and the sheet tab
// must always read the same data. Older per-user keys are merged in once.
const KEY = 'erp.mytasks';
export const storeKey = () => KEY;
function readKey(k) {
  try {
    const v = JSON.parse(localStorage.getItem(k) || 'null');
    return Array.isArray(v) ? v : null;
  } catch (e) {
    return null;
  }
}
// what this tab last read from / wrote to storage. A list that was just READ
// is never written back: with two tabs open (Task Manager + My Tasks) that
// echo used to put an older list over a newer one (2026-11-30: a demo link
// got lost that way).
let lastSync = null;
// Built-in sample tasks are gone (2026-12-01, going live): only tasks an admin
// assigned are kept — any sample (no assignee) still saved in a browser is dropped.
const real = (list) => (list || []).filter((t) => t && t.assigneeId);
export function loadTasks() {
  let list = readKey(KEY);
  if (list && list.some((t) => !t || !t.assigneeId)) {
    list = real(list);
    lastSync = null;
    saveTasks(null, list);
  }
  if (list) lastSync = JSON.stringify(list);
  if (!list) {
    // first run on this key: bring over anything saved under the old keys
    const seen = new Set();
    list = [];
    try {
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        if (k && k.startsWith('erp.mytasks.')) (readKey(k) || []).forEach((t) => !seen.has(t.id) && seen.add(t.id) && list.push(t));
      }
    } catch (e) {
      /* storage blocked */
    }
    list = real(list);
    saveTasks(null, list);
  }
  return list;
}
export function saveTasks(_who, list) {
  try {
    const json = JSON.stringify(list);
    if (json === lastSync) return;
    lastSync = json;
    localStorage.setItem(KEY, json);
  } catch (e) {
    /* storage blocked — works for this visit only */
  }
}

export function progressOf(task) {
  const rows = (task.sheet && task.sheet.rows) || [];
  const hasResult = ((task.sheet && task.sheet.cols) || []).some((c) => c.type === 'result');
  if (!hasResult) return { total: rows.length, done: 0, pass: 0, fail: 0, pct: 0 };
  const pass = rows.filter((r) => r.result === 'Pass').length;
  const fail = rows.filter((r) => r.result === 'Fail').length;
  const blocked = rows.filter((r) => r.result === 'Blocked').length;
  const done = pass + fail + blocked;
  return { total: rows.length, done, pass, fail, blocked, pct: rows.length ? Math.round((done / rows.length) * 100) : 0 };
}

// CSV (RFC-4180 style)
export const csvCell = (v) => {
  const s = String(v == null ? '' : v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((x) => String(x).trim() !== ''));
}
export function downloadCsv(name, cols, rows) {
  const lines = [cols.map((c) => csvCell(c.label)).join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c.key])).join(','))];
  const blob = new Blob([`﻿${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// ── server storage (2026-12-01) ──────────────────────────────────────────────
// Tasks now live on the server (/api/attendance-erp/tasks), so the admin and
// the employee see the same tasks on any browser. Screens keep using a plain
// [tasks, setTasks] pair: every change is saved a moment later (one PUT per
// changed task, DELETE for a removed one), and the list refreshes every 30 s.
// scope: 'all' (admin) · 'mine' (employee) · '<task id>' (one sheet)
const sig = (t) => {
  const { updatedAt, ...rest } = t || {};
  return JSON.stringify(rest);
};
export function useTasks(scope) {
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const synced = useRef(new Map()); // id → what the server has
  const timer = useRef(null);
  const busy = useRef(false);
  const migrated = useRef(false);
  const url = scope === 'all' ? 'tasks' : scope === 'mine' ? 'me/tasks' : `tasks/${encodeURIComponent(scope)}`;
  const readOnly = !!erpPreview.get(); // admin previewing an employee: never save

  const load = useCallback(async () => {
    if (timer.current || busy.current) return; // don't overwrite unsaved edits
    const r = await api.get(url);
    if (!r || !r.success) {
      setError((r && r.message) || 'Could not load tasks.');
      setLoading(false);
      return;
    }
    let list = Array.isArray(r.result) ? r.result : r.result ? [r.result] : [];
    synced.current = new Map(list.map((t) => [t.id, sig(t)]));
    // first time on the server: bring over the tasks this browser kept before
    if (scope === 'all' && !list.length && !migrated.current) {
      migrated.current = true;
      const local = real(readKey(KEY));
      if (local.length) list = local;
    }
    setTasks(list);
    setError('');
    setLoading(false);
  }, [url, scope]);

  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', onFocus);
    };
  }, [load]);

  // save what changed, a moment after the last edit
  useEffect(() => {
    if (loading || readOnly) return undefined;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      timer.current = null;
      busy.current = true;
      const now = new Map(tasks.map((t) => [t.id, t]));
      let failed = '';
      for (const t of tasks) {
        const s = sig(t);
        if (synced.current.get(t.id) === s) continue;
        const r = await api.put(`tasks/${encodeURIComponent(t.id)}`, t);
        if (r && r.success) synced.current.set(t.id, s);
        else failed = (r && r.message) || 'Could not save the task.';
      }
      if (scope === 'all') {
        for (const id of [...synced.current.keys()]) {
          if (now.has(id)) continue;
          const r = await api.del(`tasks/${encodeURIComponent(id)}`);
          if (r && r.success) synced.current.delete(id);
          else failed = (r && r.message) || 'Could not delete the task.';
        }
      }
      busy.current = false;
      if (failed) setError(failed);
      else {
        setError('');
        if (migrated.current) {
          try {
            localStorage.removeItem(KEY);
          } catch (e) {
            /* storage blocked */
          }
        }
      }
    }, 700);
    return undefined;
  }, [tasks, loading, readOnly, scope]);

  return [tasks, setTasks, { loading, error, reload: load }];
}
