// HRMS 360 › People drawers (Figma "Key workflows & states"):
// Employee 360° profile · Add new employee · Bulk import (6 steps) ·
// Employee document upload · New employee movement.
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AppstoreOutlined, UserOutlined, IdcardOutlined, ScheduleOutlined, CalendarOutlined, WalletOutlined, FileTextOutlined,
  StarOutlined, ReadOutlined, LaptopOutlined, HistoryOutlined, SearchOutlined, DownloadOutlined, CloseOutlined, TeamOutlined,
} from '@ant-design/icons';
import { API_BASE_URL } from '@/config/serverApiConfig';
import storePersist from '@/redux/storePersist';
import { api, Avatar, Drawer, Field, In, Pill, dash, fmtDate, money, toast } from './ui';
import { readXlsx } from './xlsxLite';
import { recApi } from './RecordScreen';

// ------------------------------------------------------------------ Employee 360°
const TAB_ICONS = { Overview: AppstoreOutlined, Personal: UserOutlined, Employment: IdcardOutlined, Attendance: ScheduleOutlined, Leave: CalendarOutlined, Payroll: WalletOutlined, Documents: FileTextOutlined, Performance: StarOutlined, Learning: ReadOutlined, Assets: LaptopOutlined, History: HistoryOutlined };
const TABS = ['Overview', 'Personal', 'Employment', 'Attendance', 'Leave', 'Payroll', 'Documents', 'Performance', 'Learning', 'Assets', 'History'];
const PERSONAL = [
  ['name', 'Full legal name'],
  ['email', 'Official email'],
  ['personalEmail', 'Personal email'],
  ['phone', 'Phone'],
  ['dateOfBirth', 'Date of birth', 'date'],
  ['gender', 'Gender', 'enum'],
  ['address', 'Address'],
  ['emergencyContactName', 'Emergency contact'],
  ['emergencyContactPhone', 'Emergency phone'],
];
const EMPLOYMENT = [
  ['hiredFrom', 'How this person joined', 'training'],
  ['trainingStudentId', '', 'hidden'],
  ['employeeId', 'Employee ID'],
  ['department', 'Department', 'enum'],
  ['designation', 'Designation'],
  ['reportingManager', 'Manager', 'people'],
  ['employmentType', 'Employment type', 'enum'],
  ['workLocation', 'Location', 'enum'],
  ['dateOfJoining', 'Joining date', 'date'],
  ['status', 'Status', 'enum'],
  ['ctc', 'Annual CTC (₹)', 'number'],
  ['pan', 'PAN'],
  ['uan', 'UAN'],
  ['bankAccount', 'Bank account'],
  ['skills', 'Skills'],
];
const fromPerson = (p) => ({
  name: p.name,
  email: p.email,
  personalEmail: p.personalEmail,
  phone: p.phone,
  dateOfBirth: p.dateOfBirth ? String(p.dateOfBirth).slice(0, 10) : '',
  gender: p.gender,
  address: p.address,
  emergencyContactName: p.emergencyContactName,
  emergencyContactPhone: p.emergencyContactPhone,
  employeeId: p.employeeId,
  department: p.department,
  designation: p.designation,
  reportingManager: p.manager,
  employmentType: p.employmentType,
  workLocation: p.location,
  dateOfJoining: p.joinDate ? String(p.joinDate).slice(0, 10) : '',
  status: ['Active', 'On Leave', 'Notice Period', 'Suspended', 'Resigned', 'Terminated'].includes(p.status) ? p.status : '',
  ctc: typeof p.ctc === 'number' ? p.ctc : '',
  pan: p.pan,
  uan: p.uan,
  bankAccount: p.bankAccount,
  skills: p.skills,
  hiredFrom: p.hiredFrom || 'Direct hire',
  trainingStudentId: p.trainingStudentId || '',
  trainingBatch: p.trainingBatch || '',
  trainingCourse: p.trainingCourse || '',
});

// "How did this person join?" — hired directly, or one of our own training candidates
// (an LMS learner). Batch + course come from the learner record (2026-12-27).
export function TrainingPick({ form, set, onLearner, disabled }) {
  const training = form.hiredFrom === 'CLC training candidate';
  const [q, setQ] = useState('');
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState(false);
  // Esc closes only this picker, not the drawer/modal behind it
  useEffect(() => {
    if (!open) return undefined;
    const k = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [open]);
  const [picked, setPicked] = useState(form.trainingStudentId ? { id: form.trainingStudentId, name: form.trainingName || form.name, batch: form.trainingBatch, course: form.trainingCourse } : null);
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    const t = setTimeout(() => api.learners(q).then((r) => live && setRows(r && r.success ? r.result : [])), 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, open]);
  const choose = (kind) => {
    if (disabled) return;
    set('hiredFrom', kind);
    if (kind !== 'Direct hire' && !picked) setOpen(true);
    if (kind === 'Direct hire') {
      set('trainingStudentId', '');
      setPicked(null);
    }
  };
  const pick = (l) => {
    setPicked(l);
    setQ('');
    setOpen(false);
    set('trainingStudentId', l.id);
    set('trainingBatch', l.batch);
    set('trainingCourse', l.course);
    onLearner && onLearner(l);
  };
  return (
    <div className="h3-tp">
      <div className="h3-tp-q">How did this person join?</div>
      <div className="h3-tp-cards">
        {[
          ['Direct hire', '🧑‍💼', 'Hired directly', 'Interview, referral, job portal…'],
          ['CLC training candidate', '🎓', 'From our training', 'A candidate who trained with us (LMS learner)'],
        ].map(([k, ic, t, sub]) => (
          <button key={k} type="button" disabled={disabled} className={`h3-tp-card ${(form.hiredFrom || 'Direct hire') === k ? 'on' : ''}`} onClick={() => choose(k)}>
            <span className="ic">{ic}</span>
            <b>{t}</b>
            <small>{sub}</small>
            <i className="dot" />
          </button>
        ))}
      </div>
      {training && (
        <div className="h3-tp-pick">
          {picked ? (
            <div className="h3-tp-sel">
              <Avatar name={picked.name} />
              <div>
                <b>{picked.name}</b>
                <small>{[picked.batch && `Batch ${picked.batch}`, picked.course].filter(Boolean).join(' · ') || 'Training candidate'}</small>
              </div>
              {!disabled && (
                <button type="button" className="h3-btn sm" onClick={() => setOpen(true)}>
                  Change
                </button>
              )}
            </div>
          ) : (
            <button type="button" className="h3-tp-open" onClick={() => setOpen(true)} disabled={disabled}>
              <span className="ic">
                <SearchOutlined />
              </span>
              <span className="tx">
                <b>Choose the training candidate</b>
                <small>Search our LMS learners by name, email, batch or course</small>
              </span>
              <i className="go">›</i>
            </button>
          )}
        </div>
      )}
      {open &&
        createPortal(
          <div className="h3-portal">
            <div className="h3-scrim top" onClick={() => setOpen(false)} />
            <div className="h3-pm" role="dialog" aria-modal="true" aria-label="Choose training candidate">
              <div className="h3-pm-head">
                <span className="h3-pm-ic">
                  <TeamOutlined />
                </span>
                <div>
                  <h4>Choose training candidate</h4>
                  <p>{rows ? `${rows.length} learner${rows.length === 1 ? '' : 's'} shown` : 'Loading learners…'}</p>
                </div>
                <button type="button" className="h3-pm-x" onClick={() => setOpen(false)} aria-label="Close">
                  <CloseOutlined />
                </button>
              </div>
              <label className="h3-tp-search">
                <SearchOutlined />
                <input autoFocus placeholder="Search candidate by name, email, batch or course" value={q} onChange={(e) => setQ(e.target.value)} />
              </label>
              <div className="h3-tp-list">
                {!rows ? (
                  [0, 1, 2, 3].map((i) => <div key={i} className="h3-skel" style={{ height: 46 }} />)
                ) : rows.length ? (
                  rows.map((l) => (
                    <button key={l.id} type="button" className={`h3-tp-row ${picked && picked.id === l.id ? 'on' : ''}`} onClick={() => pick(l)}>
                      <Avatar name={l.name} />
                      <span className="tx">
                        <b>{l.name}</b>
                        <small>{[l.batch && `Batch ${l.batch}`, l.course, l.status].filter(Boolean).join(' · ')}</small>
                      </span>
                      {l.hired && <em>Already an employee</em>}
                    </button>
                  ))
                ) : (
                  <div className="h3-tp-empty">
                    <span>🎓</span>
                    <b>No training candidate matches</b>
                    <small>Try another name, email, batch or course.</small>
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

// positions of a department (all positions when none is picked)
const desigList = (opts, dept) => {
  const d = (opts && opts.designations) || {};
  return dept && d[dept] ? d[dept] : [...new Set(Object.values(d).flat())];
};

function FormFields({ list, form, set, opts, masked }) {
  return (
    <div className="h3-grid2" style={{ gap: '0 16px' }}>
      {list.map(([k, label, type]) => {
        const locked = masked && masked.includes(k);
        if (type === 'hidden') return null;
        if (type === 'training') return <div key={k} style={{ gridColumn: '1 / -1' }}><TrainingPick form={form} set={set} /></div>;
        return (
          <Field key={k} label={label}>
            {type === 'enum' ? (
              <In options={(opts && opts.enums && opts.enums[k === 'workLocation' ? 'workLocation' : k]) || []} value={form[k]} onChange={(v) => set(k, v)} placeholder={`Select ${label.toLowerCase()}`} />
            ) : k === 'designation' ? (
              <In value={form[k]} onChange={(v) => set(k, v)} placeholder="Select or enter designation" list={desigList(opts, form.department)} />
            ) : type === 'people' ? (
              <In value={form[k]} onChange={(v) => set(k, v)} placeholder={`Select or enter ${label.toLowerCase()}`} list={opts ? opts.people.map((p) => p.name) : []} />
            ) : (
              <In type={type === 'date' ? 'date' : type === 'number' ? 'number' : 'text'} value={form[k]} onChange={(v) => set(k, v)} placeholder={locked ? 'Restricted' : `Select or enter ${label.toLowerCase()}`} disabled={locked} />
            )}
          </Field>
        );
      })}
    </div>
  );
}

function Mini({ head, rows, empty }) {
  if (!rows || !rows.length) return <div className="h3-empty">{empty}</div>;
  return (
    <table className="h3-mini">
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((c, j) => (
              <td key={j}>{c}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Employee360({ personKey, opts, onClose, onSaved, startTab = 'Overview' }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const [tab, setTab] = useState(startTab);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deciding, setDeciding] = useState(null);
  const canDecide = !!(opts && opts.access && opts.access.edit);
  // a pending leave request is decided right here (same flow as HRMS › Leave management)
  const decide = async (id, leaveId, status) => {
    setDeciding(leaveId);
    const r = await recApi.status('leave', id, status);
    setDeciding(null);
    if (r && r.success) {
      toast(status === 'Approved' ? 'Leave approved' : 'Leave rejected');
      load();
      onSaved && onSaved();
    } else toast((r && r.message) || 'Could not update the leave.', true);
  };
  const load = () =>
    api.person(personKey).then((r) => {
      if (r && r.success) {
        setD(r.result);
        setForm(fromPerson(r.result.person));
      } else setErr((r && r.message) || 'Could not load the profile.');
    });
  useEffect(() => {
    load();
  }, [personKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const p = d && d.person;
  const editable = opts && opts.access && opts.access.edit;
  const masked = p ? [p.ctc === 'Restricted' && 'ctc', /•/.test(p.pan) && 'pan', /•/.test(p.uan) && 'uan', /•/.test(p.bankAccount) && 'bankAccount'].filter(Boolean) : [];
  const editing = ['Personal', 'Employment'].includes(tab);
  const save = async () => {
    const list = tab === 'Personal' ? PERSONAL : EMPLOYMENT;
    const body = {};
    list.forEach(([k]) => !masked.includes(k) && (body[k] = form[k]));
    setSaving(true);
    const r = await api.updatePerson(personKey, body);
    setSaving(false);
    if (r && r.success) {
      toast('Saved');
      load();
      onSaved && onSaved();
    }
  };
  return (
    <Drawer
      title="Employee 360° profile"
      sub="Complete employee history and role-scoped data"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="h3-btn" onClick={onClose}>
            Cancel
          </button>
          {editing && editable ? (
            <button type="button" className="h3-btn pri" onClick={save} disabled={saving}>
              {saving ? 'Saving…' : 'Apply / Continue'}
            </button>
          ) : (
            editable && (
              <button type="button" className="h3-btn pri" onClick={() => setTab('Employment')}>
                Edit record
              </button>
            )
          )}
        </>
      }
    >
      {err && <div className="h3-note bad">{err}</div>}
      {!d && !err && <div className="h3-skel" style={{ height: 106 }} />}
      {p && (
        <>
          <div className="h3-hero">
            <Avatar name={p.name} />
            <div>
              <h4>{p.name}</h4>
              <p>{[p.employeeId || 'No employee ID', p.designation, p.location || p.company].filter(Boolean).join('  ·  ')}</p>
            </div>
            <Pill>{p.status}</Pill>
          </div>
          <div className="h3-ptabs" role="tablist">
            {TABS.map((t) => {
              const Ic = TAB_ICONS[t] || AppstoreOutlined;
              return (
                <button key={t} type="button" role="tab" aria-selected={tab === t} className={`h3-ptab ${tab === t ? 'on' : ''}`} onClick={() => setTab(t)}>
                  <Ic />
                  <span>{t}</span>
                </button>
              );
            })}
          </div>
          {tab === 'Overview' && (
            <>
              <div className="h3-facts">
                {[
                  ['Department', p.department],
                  ['Manager', p.manager],
                  ['Location', p.location],
                  ['Joining date', fmtDate(p.joinDate) + (p.joinDateSource === 'login' ? ' (login)' : '')],
                  ['Employment type', p.employmentType],
                  ['Joined as', p.hiredFrom === 'CLC training candidate' ? `Our training candidate${p.trainingBatch ? ` · batch ${p.trainingBatch}` : ''}` : 'Direct hire'],
                  ...(p.batches && p.batches.length ? [['Batches', `${p.batches.length} batch${p.batches.length > 1 ? 'es' : ''} · ${p.batches.map((b) => b.name).join(', ')}`]] : []),
                  ['Attendance', p.attendance === null ? 'Not tracked' : `${p.attendance}% · ${p.daysPresent}/${p.workdays} days`],
                  ['Leave taken this year', `${d.summary.leaveTaken} days`],
                  ['Document status', d.summary.docStatus],
                  ['Monthly CTC', typeof p.ctc === 'number' ? (p.ctc ? money(p.ctc / 12) : '—') : 'Restricted'],
                ].map(([k, v]) => (
                  <div key={k}>
                    <small>{k}</small>
                    <b>{dash(v)}</b>
                  </div>
                ))}
              </div>
              <h3 className="h3-card-title" style={{ marginTop: 40 }}>
                Employee lifecycle activity
              </h3>
              <ul className="h3-timeline">
                {d.history.slice(0, 6).map((h, i) => (
                  <li key={i}>
                    {h.text} · {fmtDate(h.at)}
                  </li>
                ))}
                {!d.history.length && <li>No activity yet</li>}
              </ul>
              {!p.hasHrRecord && <div className="h3-note warn" style={{ marginTop: 18 }}>This person has a CRM login but no HR record yet. Saving any detail creates it.</div>}
            </>
          )}
          {tab === 'Personal' && form && <FormFields list={PERSONAL} form={form} set={(k, v) => setForm((f) => ({ ...f, [k]: v }))} opts={opts} masked={masked} />}
          {tab === 'Employment' && form && <FormFields list={EMPLOYMENT} form={form} set={(k, v) => setForm((f) => ({ ...f, [k]: v }))} opts={opts} masked={masked} />}
          {editing && !editable && <div className="h3-note">You can view HRMS but not change it.</div>}
          {tab === 'Attendance' && (
            <Mini
              head={['Day', 'Login', 'Logout', 'Breaks']}
              rows={d.attendance.map((s) => [s.dayKey, s.loginAt ? new Date(s.loginAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '—', s.logoutAt ? new Date(s.logoutAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '—', s.breaks])}
              empty="No dialer or Attendance ERP sessions for this person."
            />
          )}
          {tab === 'Leave' && (
            <Mini
              head={canDecide ? ['Type', 'From', 'To', 'Days', 'Status', ''] : ['Type', 'From', 'To', 'Days', 'Status']}
              rows={d.leaves.map((l) => {
                const row = [l.leaveType, fmtDate(l.fromDate), fmtDate(l.toDate), dash(l.days), <Pill key="s">{l.status}</Pill>];
                if (!canDecide) return row;
                const id = l.source === 'HRMS 360' ? l._id : `src:leave:0:${l._id}`;
                row.push(
                  l.status === 'Pending' ? (
                    <span key="a" style={{ display: 'inline-flex', gap: 6 }}>
                      <button type="button" className="h3-btn sm pri" disabled={deciding === l._id} onClick={() => decide(id, l._id, 'Approved')}>
                        Approve
                      </button>
                      <button type="button" className="h3-btn sm" disabled={deciding === l._id} onClick={() => decide(id, l._id, 'Rejected')}>
                        Reject
                      </button>
                    </span>
                  ) : (
                    <span key="a" />
                  )
                );
                return row;
              })}
              empty="No leave requests."
            />
          )}
          {tab === 'Payroll' &&
            (d.payslips === null ? (
              <div className="h3-note">Payroll is restricted for your role.</div>
            ) : (
              <Mini head={['Period', 'Gross', 'Deductions', 'Net pay', 'Status']} rows={d.payslips.map((s) => [s.payPeriod, money(s.grossEarnings), money(s.totalDeductions), money(s.netPay), <Pill key="s">{s.status}</Pill>])} empty="No payslips yet." />
            ))}
          {tab === 'Documents' && (
            <Mini
              head={['Document', 'Category', 'Version', 'Expiry', 'Status']}
              rows={d.documents.map((x) => [x.title || x.docType, x.docType, x.version || 'v1.0', fmtDate(x.expiryDate), <Pill key="s">{x.status}</Pill>])}
              empty="No documents uploaded. Use Document vault › New record."
            />
          )}
          {tab === 'Performance' && <Mini head={['Cycle', 'Manager', 'Final rating', 'Status']} rows={d.appraisals.map((a) => [a.cycle, dash(a.manager), dash(a.ratingLabel || a.finalRating), <Pill key="s">{a.status}</Pill>])} empty="No appraisals yet." />}
          {tab === 'Learning' &&
            (p.batches && p.batches.length ? (
              <Mini head={['Batch', 'Status', 'Role']} rows={p.batches.map((b) => [b.name, <Pill key="s">{b.status || 'Running'}</Pill>, 'Trainer'])} empty="" />
            ) : (
              <div className="h3-empty">No LMS batches for this person. A teacher's batches show here on their own (Batch trainer = this name).</div>
            ))}
          {tab === 'Assets' && <Mini head={['Asset', 'Category', 'Issued', 'Condition', 'Status']} rows={d.assets.map((a) => [a.assetTag || a.model, a.category, fmtDate(a.issueDate), dash(a.condition), <Pill key="s">{a.status}</Pill>])} empty="No assets assigned." />}
          {tab === 'History' && (
            <ul className="h3-timeline">
              {d.history.map((h, i) => (
                <li key={i}>
                  {fmtDate(h.at)} · {h.text}
                </li>
              ))}
              {!d.history.length && <li>No history yet</li>}
            </ul>
          )}
        </>
      )}
    </Drawer>
  );
}

// ------------------------------------------------------------------ Add new employee (3 steps)
const STEPS = ['personal and organization details', 'compensation and statutory details', 'review'];
export function AddEmployee({ opts, onClose, onSaved }) {
  const [step, setStep] = useState(0);
  const [f, setF] = useState({ employmentType: 'Probation', workLocation: 'Office', status: 'Active', hiredFrom: 'Direct hire' });
  const [errs, setErrs] = useState({});
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const e = opts ? opts.enums : {};
  const check = () => {
    const x = {};
    if (step === 0) {
      if (f.hiredFrom === 'CLC training candidate' && !f.trainingStudentId) x.trainingStudentId = 'Pick the training candidate';
      if (!f.name) x.name = 'Required';
      if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) x.email = 'Not a valid email';
      if (f.employeeId && opts && opts.people.some((p) => p.employeeId === f.employeeId)) x.employeeId = 'Already used';
    }
    if (step === 1 && f.ctc && Number(f.ctc) < 0) x.ctc = 'Must be positive';
    setErrs(x);
    return !Object.keys(x).length;
  };
  const submit = async () => {
    setSaving(true);
    const r = await api.createPerson(f);
    setSaving(false);
    if (r && r.success) {
      toast(`${f.name} added`);
      onSaved && onSaved(r.result.key);
    }
  };
  const fld = (k, label, el, req) => (
    <Field label={label} required={req} error={errs[k]}>
      {el}
    </Field>
  );
  return (
    <Drawer
      title="Add new employee"
      sub={`Step ${step + 1} of ${STEPS.length} · ${STEPS[step]}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="h3-btn" onClick={step ? () => setStep(step - 1) : onClose}>
            {step ? 'Back' : 'Cancel'}
          </button>
          <button type="button" className="h3-btn pri" disabled={saving} onClick={() => (step < 2 ? check() && setStep(step + 1) : submit())}>
            {step < 2 ? 'Apply / Continue' : saving ? 'Saving…' : 'Create employee'}
          </button>
        </>
      }
    >
      {step === 0 && (
        <>
          <TrainingPick
            form={f}
            set={set}
            onLearner={(l) => setF((x) => ({ ...x, name: x.name || l.name, email: x.email || l.email, phone: x.phone || l.phone, trainingName: l.name }))}
          />
          {errs.trainingStudentId && <div className="h3-ferr" style={{ margin: '-6px 0 12px' }}>{errs.trainingStudentId}</div>}
          <div className="h3-grid2" style={{ gap: '0 6px' }}>
            {fld('employeeId', 'Employee ID', <In value={f.employeeId} onChange={(v) => set('employeeId', v)} placeholder="Select or enter employee id" bad={errs.employeeId} />)}
            {fld('name', 'Full legal name', <In value={f.name} onChange={(v) => set('name', v)} placeholder="Select or enter full legal name" bad={errs.name} />, true)}
            {fld('skills', 'Preferred name', <In value={f.preferred} onChange={(v) => set('preferred', v)} placeholder="Select or enter preferred name" />)}
            {fld('email', 'Official email', <In type="email" value={f.email} onChange={(v) => set('email', v)} placeholder="Select or enter official email" bad={errs.email} />)}
            {fld('phone', 'Phone', <In value={f.phone} onChange={(v) => set('phone', v)} placeholder="Select or enter phone" />)}
            {fld('company', 'Company', <In value={f.company} onChange={(v) => set('company', v)} placeholder="Select or enter company" list={opts ? opts.companies : []} />)}
            {fld('department', 'Department', <In options={e.department || []} value={f.department} onChange={(v) => set('department', v)} placeholder="Select or enter department" />)}
            {fld('workLocation', 'Location', <In options={e.workLocation || []} value={f.workLocation} onChange={(v) => set('workLocation', v)} placeholder="Select or enter location" />)}
            {fld('designation', 'Designation', <In value={f.designation} onChange={(v) => set('designation', v)} placeholder="Select or enter designation" list={desigList(opts, f.department)} />)}
            {fld('reportingManager', 'Manager', <In value={f.reportingManager} onChange={(v) => set('reportingManager', v)} placeholder="Select or enter manager" list={opts ? opts.people.map((p) => p.name) : []} />)}
            {fld('dateOfJoining', 'Joining date', <In type="date" value={f.dateOfJoining} onChange={(v) => set('dateOfJoining', v)} />)}
            {fld('employmentType', 'Employment type', <In options={e.employmentType || []} value={f.employmentType} onChange={(v) => set('employmentType', v)} placeholder="Select or enter employment type" />)}
          </div>
          <div className="h3-note">Review changes, verify permissions and retain approval evidence.</div>
        </>
      )}
      {step === 1 && (
        <div className="h3-grid2" style={{ gap: '0 6px' }}>
          {fld('ctc', 'Annual CTC (₹)', <In type="number" value={f.ctc} onChange={(v) => set('ctc', v)} placeholder="Enter annual CTC" bad={errs.ctc} />)}
          {fld('pan', 'PAN', <In value={f.pan} onChange={(v) => set('pan', v.toUpperCase())} placeholder="Enter PAN" />)}
          {fld('uan', 'UAN', <In value={f.uan} onChange={(v) => set('uan', v)} placeholder="Enter UAN" />)}
          {fld('bankAccount', 'Bank account', <In value={f.bankAccount} onChange={(v) => set('bankAccount', v)} placeholder="Enter bank account" />)}
          {fld('dateOfBirth', 'Date of birth', <In type="date" value={f.dateOfBirth} onChange={(v) => set('dateOfBirth', v)} />)}
          {fld('gender', 'Gender', <In options={e.gender || []} value={f.gender} onChange={(v) => set('gender', v)} />)}
          {fld('emergencyContactName', 'Emergency contact', <In value={f.emergencyContactName} onChange={(v) => set('emergencyContactName', v)} />)}
          {fld('emergencyContactPhone', 'Emergency phone', <In value={f.emergencyContactPhone} onChange={(v) => set('emergencyContactPhone', v)} />)}
        </div>
      )}
      {step === 2 && (
        <>
          <div className="h3-facts">
            {[
              ['Name', f.name],
              ['Joined as', f.hiredFrom === 'CLC training candidate' ? `Our training candidate${f.trainingBatch ? ` · batch ${f.trainingBatch}` : ''}` : 'Direct hire'],
              ['Employee ID', f.employeeId],
              ['Email', f.email],
              ['Department', f.department],
              ['Designation', f.designation],
              ['Manager', f.reportingManager],
              ['Location', f.workLocation],
              ['Joining date', f.dateOfJoining && fmtDate(f.dateOfJoining)],
              ['Employment type', f.employmentType],
              ['Annual CTC', f.ctc ? money(f.ctc) : ''],
              ['PAN', f.pan],
              ['Bank account', f.bankAccount],
            ].map(([k, v]) => (
              <div key={k}>
                <small>{k}</small>
                <b>{dash(v)}</b>
              </div>
            ))}
          </div>
          <div className="h3-note" style={{ marginTop: 26 }}>Creating the record adds this person to the Employee directory, Data quality and every HRMS screen.</div>
        </>
      )}
    </Drawer>
  );
}

// ------------------------------------------------------------------ Bulk import
const IMPORT_TARGETS = [
  ['name', 'Employee name', /name|full/i],
  ['employeeId', 'Employee ID', /emp.*id|employee.?id|code/i],
  ['email', 'Official email', /e-?mail/i],
  ['phone', 'Phone', /phone|mobile/i],
  ['department', 'Department', /dep/i],
  ['designation', 'Designation', /desig|title|role/i],
  ['reportingManager', 'Manager', /manager|report/i],
  ['workLocation', 'Location', /loc|office/i],
  ['dateOfJoining', 'Joining date', /join|doj/i],
  ['employmentType', 'Employment type', /type/i],
  ['status', 'Status', /status/i],
  ['ctc', 'Annual CTC', /ctc|salary/i],
];
const WSTEPS = ['Template', 'Upload', 'Mapping', 'Validation', 'Review', 'Result'];
const TITLES = ['Template', 'Upload', 'Column mapping', 'Validation & duplicate resolution', 'Review & approval', 'Result'];

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',' || c === '\t') row.push(cell), (cell = '');
    else if (c === '\n') row.push(cell), rows.push(row), (row = []), (cell = '');
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) row.push(cell), rows.push(row);
  return rows.filter((r) => r.some((x) => String(x).trim()));
}

export function BulkImport({ onClose, onDone }) {
  const [step, setStep] = useState(0);
  const [file, setFile] = useState(null);
  const [head, setHead] = useState([]);
  const [body, setBody] = useState([]);
  const [map, setMap] = useState({});
  const [checked, setChecked] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [err, setErr] = useState('');

  const readFile = async (f) => {
    setErr('');
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) return setErr('File is larger than 5 MB.');
    let rows;
    if (/\.xls$/i.test(f.name)) return setErr('Old .xls files are not supported. Save it as .xlsx or CSV and try again.');
    if (/\.xlsx$/i.test(f.name)) {
      try {
        rows = await readXlsx(f);
      } catch (e) {
        return setErr('Could not read this Excel file. Save it as CSV and try again.');
      }
    } else rows = parseCsv(await f.text());
    rows = (rows || []).filter((r) => r && r.some((x) => String(x ?? '').trim()));
    if (rows.length < 2) return setErr('The file needs a header row and at least one data row.');
    const h = rows[0].map((x) => String(x ?? '').trim());
    setFile(f);
    setHead(h);
    setBody(rows.slice(1, 5001));
    const m = {};
    IMPORT_TARGETS.forEach(([k, , re]) => {
      const i = h.findIndex((x, idx) => re.test(x) && !Object.values(m).includes(idx));
      if (i >= 0) m[k] = i;
    });
    setMap(m);
    setStep(2);
  };
  const records = useMemo(() => body.map((r) => Object.fromEntries(Object.entries(map).filter(([, i]) => i !== '' && i !== undefined).map(([k, i]) => [k, r[i] === undefined ? '' : String(r[i]).trim()]))), [body, map]);
  const validate = async () => {
    setBusy(true);
    const r = await api.importValidate(records);
    setBusy(false);
    if (r && r.success) {
      setChecked(r.result.rows);
      setStep(3);
    }
  };
  const commit = async () => {
    setBusy(true);
    const ok = checked.filter((r) => !r.errors.length).map((r) => records[r.row - 1]);
    const r = await api.importCommit(ok);
    setBusy(false);
    if (r && r.success) {
      setResult(r.result);
      setStep(5);
      onDone && onDone();
    }
  };
  const sample = () => {
    const csv = 'Employee name,Employee ID,Official email,Phone,Department,Designation,Manager,Location,Joining date,Employment type,Status,Annual CTC\nAarav Example,EMP-9001,aarav.example@example.com,9000000001,Sales,Sales Executive,,Office,2026-12-01,Probation,Active,360000\n';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'employee-import-template.csv';
    a.click();
  };
  const valid = checked ? checked.filter((r) => !r.errors.length).length : 0;
  const next = () => {
    if (step === 0) setStep(1);
    else if (step === 1) document.getElementById('h3-import-file').click();
    else if (step === 2) map.name !== undefined && map.name !== '' ? validate() : setErr('Map the Employee name column first.');
    else if (step === 3) setStep(4);
    else if (step === 4) commit();
    else onClose();
  };
  return (
    <Drawer
      title={`Bulk import — ${TITLES[step]}`}
      sub="Excel / CSV · mapping, validation, preview and maker-checker"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="h3-btn" onClick={step && step < 5 ? () => setStep(step === 2 ? 1 : step - 1) : onClose}>
            {step && step < 5 ? 'Back' : 'Cancel'}
          </button>
          <button type="button" className="h3-btn pri" disabled={busy || (step === 4 && !valid)} onClick={next}>
            {busy ? 'Working…' : step === 4 ? `Approve & import ${valid}` : step === 5 ? 'Done' : 'Apply / Continue'}
          </button>
        </>
      }
    >
      <div className="h3-wsteps">
        {WSTEPS.map((s, i) => (
          <div key={s} className={`h3-wstep ${i <= step ? 'on' : ''} ${i === step ? 'cur' : ''}`}>
            <i />
            <span>
              {i + 1}. {s}
            </span>
          </div>
        ))}
      </div>
      {err && <div className="h3-note bad" style={{ marginTop: 20, minHeight: 0 }}>{err}</div>}
      <input id="h3-import-file" type="file" accept=".csv,.xlsx,.xls,.txt" hidden onChange={(e) => readFile(e.target.files[0])} />
      {step === 0 && (
        <div className="h3-maptable">
          <div className="h3-note">
            Download the template, fill one employee per row and upload it. Columns: {IMPORT_TARGETS.map((t) => t[1]).join(', ')}. Only “Employee name” is required. Existing employee IDs and emails are flagged as duplicates and are not imported.
          </div>
          <button type="button" className="h3-btn" style={{ marginTop: 16 }} onClick={sample}>
            <DownloadOutlined /> Download template
          </button>
        </div>
      )}
      {step === 1 && (
        <div
          className={`h3-drop ${over ? 'over' : ''}`}
          onDragOver={(e) => (e.preventDefault(), setOver(true))}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => (e.preventDefault(), setOver(false), readFile(e.dataTransfer.files[0]))}
        >
          <div style={{ fontSize: 24, color: '#5046E5' }}>⇧</div>
          <h4>Drop employee Excel or CSV file here</h4>
          <p>Choose file · template download · file scanning</p>
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" className="h3-btn pri" style={{ width: 142 }} onClick={() => document.getElementById('h3-import-file').click()}>
              Choose file
            </button>
            <button type="button" className="h3-btn" style={{ width: 140 }} onClick={sample}>
              Download sample
            </button>
          </div>
        </div>
      )}
      {step === 2 && (
        <div className="h3-maptable">
          <div style={{ fontSize: 12, color: '#64748B', marginBottom: 14 }}>
            {file && file.name} · {body.length} rows
          </div>
          <div className="hd">
            <span>Source column</span>
            <span>Target field</span>
            <span>Mapping</span>
          </div>
          {IMPORT_TARGETS.map(([k, label]) => (
            <div className="h3-maprow" key={k}>
              <span>{label}</span>
              <select className="h3-in" value={map[k] ?? ''} onChange={(e) => setMap((m) => ({ ...m, [k]: e.target.value === '' ? '' : Number(e.target.value) }))} aria-label={`Column for ${label}`}>
                <option value="">— not mapped —</option>
                {head.map((h, i) => (
                  <option key={i} value={i}>
                    {h || `Column ${i + 1}`}
                  </option>
                ))}
              </select>
              <span>{map[k] !== undefined && map[k] !== '' ? <Pill tone="green">Verified</Pill> : k === 'name' ? <Pill tone="red">Required</Pill> : <Pill tone="grey">Skipped</Pill>}</span>
            </div>
          ))}
        </div>
      )}
      {(step === 3 || step === 4) && checked && (
        <>
          <div className="h3-stat3">
            <div>
              <small>Total records</small>
              <b>{checked.length.toLocaleString('en-IN')}</b>
            </div>
            <div>
              <small>Valid records</small>
              <b>{valid.toLocaleString('en-IN')}</b>
            </div>
            <div>
              <small>Invalid / duplicate</small>
              <b>{(checked.length - valid).toLocaleString('en-IN')}</b>
            </div>
          </div>
          <div className="h3-vrows">
            {(step === 3 ? checked : checked.filter((r) => !r.errors.length)).slice(0, 200).map((r) => (
              <div className="h3-maprow" key={r.row} style={{ height: 'auto', minHeight: 51, padding: '10px 14px' }}>
                <b>{r.data.employeeId || `Row ${r.row}`}</b>
                <span>
                  {r.data.name || 'Missing name'}
                  {r.errors.length > 0 && <div style={{ color: '#BA4141', fontSize: 10, marginTop: 3 }}>{r.errors.join(' ')}</div>}
                </span>
                <span>
                  <Pill tone={r.errors.length ? 'red' : 'green'}>{r.errors.length ? 'Rejected' : 'Verified'}</Pill>
                </span>
              </div>
            ))}
          </div>
          <div className={`h3-note ${step === 3 ? 'warn' : ''}`} style={{ marginTop: 22 }}>
            {step === 3
              ? checked.length - valid
                ? 'Invalid and duplicate rows require correction before release. Fix them in the file and upload again, or continue to import only the valid rows.'
                : 'All rows are valid.'
              : `Approving creates ${valid} HR employee records. Rejected rows are not imported.`}
          </div>
        </>
      )}
      {step === 5 && result && (
        <>
          <div className="h3-stat3">
            <div>
              <small>Imported</small>
              <b>{result.created}</b>
            </div>
            <div>
              <small>Failed</small>
              <b>{result.failed.length}</b>
            </div>
            <div>
              <small>Rows sent</small>
              <b>{result.total}</b>
            </div>
          </div>
          {result.failed.map((f) => (
            <div key={f.row} className="h3-note bad" style={{ minHeight: 0, marginBottom: 6 }}>
              Row {f.row}: {f.errors.join(' ')}
            </div>
          ))}
        </>
      )}
    </Drawer>
  );
}

// ------------------------------------------------------------------ Employee document upload
export function DocumentUpload({ opts, onClose, onSaved, personKey, docType }) {
  const [f, setF] = useState({ personKey: personKey || '', docType: docType || '', title: docType || '', version: 'v1.0' });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const submit = async () => {
    if (!f.personKey || !f.docType) return setErr('Pick the employee and the category.');
    if (f.issueDate && f.expiryDate && f.expiryDate < f.issueDate) return setErr('Expiry date is before the issue date.');
    setErr('');
    setBusy(true);
    const fd = new FormData();
    Object.entries(f).forEach(([k, v]) => v && fd.append(k, v));
    if (file) fd.append('file', file);
    try {
      const token = (storePersist.get('auth') || {}).current;
      const res = await fetch(`${API_BASE_URL}hr360/documents`, { method: 'POST', body: fd, credentials: 'include', headers: token && token.token ? { Authorization: `Bearer ${token.token}` } : {} });
      const j = await res.json();
      if (!j.success) throw new Error(j.message);
      toast('Document saved');
      onSaved && onSaved();
    } catch (e) {
      setErr(e.message || 'Could not save the document.');
    }
    setBusy(false);
  };
  return (
    <Drawer
      title="Employee document upload"
      sub="Detailed workflow · configuration, validation and evidence"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="h3-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="h3-btn pri" disabled={busy} onClick={submit}>
            {busy ? 'Saving…' : 'Apply / Continue'}
          </button>
        </>
      }
    >
      <div className="h3-grid2" style={{ gap: '0 6px' }}>
        <Field label="Employee" required>
          <In options={opts ? opts.people.map((p) => ({ value: p.key, label: `${p.name}${p.employeeId ? ` · ${p.employeeId}` : ''}` })) : []} value={f.personKey} onChange={(v) => set('personKey', v)} placeholder="Select or enter employee" />
        </Field>
        <Field label="Category" required>
          <In options={opts ? opts.docTypes : []} value={f.docType} onChange={(v) => set('docType', v)} placeholder="Select or enter category" />
        </Field>
        <Field label="Issue date">
          <In type="date" value={f.issueDate} onChange={(v) => set('issueDate', v)} />
        </Field>
        <Field label="Expiry date">
          <In type="date" value={f.expiryDate} onChange={(v) => set('expiryDate', v)} />
        </Field>
        <Field label="Document version">
          <In value={f.version} onChange={(v) => set('version', v)} placeholder="Select or enter document version" />
        </Field>
        <Field label="Verification owner">
          <In value={f.verifier} onChange={(v) => set('verifier', v)} placeholder="Select or enter verification owner" list={opts ? opts.people.map((p) => p.name) : []} />
        </Field>
      </div>
      <Field label="Document title">
        <In value={f.title} onChange={(v) => set('title', v)} placeholder="e.g. Offer letter — Dec 2026" />
      </Field>
      <Field label="File attachment">
        <label className="h3-in" style={{ display: 'flex', alignItems: 'center', cursor: 'pointer', color: file ? '#172339' : '#94A3B8' }}>
          {file ? `${file.name} · ${Math.round(file.size / 1024)} KB` : 'Select or enter file attachment (PDF / image, ≤ 5 MB)'}
          <input type="file" hidden accept=".pdf,.png,.jpg,.jpeg,.doc,.docx" onChange={(e) => setFile(e.target.files[0] || null)} />
        </label>
      </Field>
      {err ? <div className="h3-note bad">{err}</div> : <div className="h3-note">Review changes, verify permissions and retain approval evidence. A new document starts as Pending until someone verifies it.</div>}
    </Drawer>
  );
}

// ------------------------------------------------------------------ New movement
export function MovementDrawer({ opts, onClose, onSaved, personKey }) {
  const [f, setF] = useState({ personKey: personKey || '', movementType: '', toValue: '', effectiveDate: new Date().toISOString().slice(0, 10) });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const field = opts && f.movementType ? opts.moveField[f.movementType] : null;
  const person = opts && opts.people.find((p) => p.key === f.personKey);
  const current = person && field ? { department: person.department, designation: person.designation }[field] : null;
  const enumOpts = field && opts && opts.enums[field];
  const submit = async () => {
    if (!f.personKey || !f.movementType || !f.toValue) return setErr('Pick the employee, the movement type and the new assignment.');
    setErr('');
    setBusy(true);
    const r = await api.createMovement(f);
    setBusy(false);
    if (r && r.success) {
      toast('Movement sent for approval');
      onSaved && onSaved();
    }
  };
  return (
    <Drawer
      title="New employee movement"
      sub="Effective-dated transfer, promotion, contract or confirmation · needs a second person to approve"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="h3-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="h3-btn pri" disabled={busy} onClick={submit}>
            {busy ? 'Saving…' : 'Apply / Continue'}
          </button>
        </>
      }
    >
      <div className="h3-grid2" style={{ gap: '0 6px' }}>
        <Field label="Employee" required>
          <In options={opts ? opts.people.map((p) => ({ value: p.key, label: p.name })) : []} value={f.personKey} onChange={(v) => set('personKey', v)} placeholder="Select employee" />
        </Field>
        <Field label="Movement type" required>
          <In options={opts ? opts.movementTypes : []} value={f.movementType} onChange={(v) => (set('movementType', v), set('toValue', ''))} placeholder="Select movement type" />
        </Field>
        <Field label="Current assignment">
          <In value={current || (field ? '—' : '')} onChange={() => {}} disabled placeholder="Picked from the record" />
        </Field>
        <Field label={`New assignment${field ? ` (${field})` : ''}`} required>
          {enumOpts ? (
            <In options={enumOpts} value={f.toValue} onChange={(v) => set('toValue', v)} placeholder="Select new value" />
          ) : (
            <In value={f.toValue} onChange={(v) => set('toValue', v)} placeholder="Enter new value" list={field === 'reportingManager' && opts ? opts.people.map((p) => p.name) : undefined} />
          )}
        </Field>
        <Field label="Effective date" required>
          <In type="date" value={f.effectiveDate} onChange={(v) => set('effectiveDate', v)} />
        </Field>
        <Field label="Approver">
          <In value={f.approver} onChange={(v) => set('approver', v)} placeholder="Select or enter approver" list={opts ? opts.people.map((p) => p.name) : []} />
        </Field>
      </div>
      <Field label="Reason">
        <In value={f.reason} onChange={(v) => set('reason', v)} placeholder="Why this change" />
      </Field>
      {err ? <div className="h3-note bad">{err}</div> : <div className="h3-note">The change is written to the employee record on the effective date, after someone other than you approves it.</div>}
    </Drawer>
  );
}
