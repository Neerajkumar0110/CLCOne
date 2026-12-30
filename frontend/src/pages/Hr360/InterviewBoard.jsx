// HRMS › Talent acquisition › Interviews & assessments — interview pipeline
// (user ask 2026-12-28): upload a resume in any format → details fill
// themselves → schedule a round with a meeting (CLC video room / Meet-Zoom
// link / in person / phone) → candidate + interviewers emailed → Done with
// feedback → Select / Reject (both emailed) or another round (Technical, HR …)
// → selected: onboarding form link in one click. Backend: services/hr360/interviews.js
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  CloudUploadOutlined, CalendarOutlined, VideoCameraOutlined, LinkOutlined, EnvironmentOutlined, PhoneOutlined, CheckCircleOutlined, CloseCircleOutlined,
  SearchOutlined, ReloadOutlined, PlusOutlined, FileTextOutlined, StarFilled, StarOutlined, ThunderboltOutlined, TeamOutlined, MailOutlined, ClockCircleOutlined,
  RightCircleOutlined, LinkedinOutlined, ExperimentOutlined, CheckOutlined, BankOutlined, ReadOutlined, UserOutlined, EyeOutlined, LoadingOutlined, ScheduleOutlined, TrophyOutlined, SolutionOutlined,
} from '@ant-design/icons';
import { API_BASE_URL } from '@/config/serverApiConfig';
import storePersist from '@/redux/storePersist';
import { TopBar } from './ModuleScreen';
import { api, Avatar, Drawer, Field, In, Pill, Select, Toasts, toast, fmtDate, RowMenu } from './ui';
import './joining.css';
import './interviews.css';

const TONE = { Scheduled: 'blue', 'Interview done': 'purple', Selected: 'green', Rejected: 'red', Cancelled: 'grey' };
const LABEL = { Scheduled: 'Scheduled', 'Interview done': 'Decision pending', Selected: 'Selected', Rejected: 'Rejected', Cancelled: 'Cancelled' };
const ONB_LABEL = { Sent: 'Link sent', Opened: 'Filling', Submitted: 'Approval pending', Approved: 'Approved — joined', Rejected: 'Rejected', Expired: 'Link expired', Cancelled: 'Cancelled', Removed: 'Removed' };
const ONB_HINT = { Sent: 'Waiting for the candidate to open it.', Opened: 'The candidate is filling it.', Submitted: 'Filled — waiting for HR approval in Onboarding.', Approved: 'Approved — CRM login made.', Rejected: 'HR rejected the form.', Expired: 'The link expired — send it again.' };
const MODE_ICON = { 'CLC room': VideoCameraOutlined, 'Online link': LinkOutlined, 'In person': EnvironmentOutlined, Phone: PhoneOutlined, Assessment: ExperimentOutlined };
const TABS = [
  ['all', 'All'],
  ['Scheduled', 'Upcoming'],
  ['Interview done', 'Decision pending'],
  ['Selected', 'Selected'],
  ['Rejected', 'Rejected'],
  ['Cancelled', 'Cancelled'],
];
const ACCEPT = '.pdf,.doc,.docx,.rtf,.txt,.md,.html,.htm,.xls,.xlsx,.csv,.jpg,.jpeg,.png,.webp,.bmp,.tif,.tiff,image/*';
const authHeader = () => {
  const a = storePersist.get('auth');
  return a && a.current && a.current.token ? { Authorization: `Bearer ${a.current.token}` } : {};
};
const openAuthed = async (path) => {
  const w = window.open('', '_blank');
  try {
    const r = await fetch(`${API_BASE_URL}${path}`, { headers: authHeader(), credentials: 'include' });
    if (!r.ok) throw new Error('x');
    const u = URL.createObjectURL(await r.blob());
    if (w) w.location.href = u;
    setTimeout(() => URL.revokeObjectURL(u), 60000);
  } catch (e) {
    if (w) w.close();
    toast('Could not open the file', true);
  }
};
const when = (d) => {
  if (!d) return '—';
  const t = new Date(d);
  const day = t.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const tm = new Date(Date.now() + 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const hm = t.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
  if (day === today) return `Today, ${hm}`;
  if (day === tm) return `Tomorrow, ${hm}`;
  return `${t.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}, ${hm}`;
};
const rel = (d) => {
  const m = Math.round((new Date(d).getTime() - Date.now()) / 60000);
  if (Math.abs(m) < 1) return 'now';
  if (m > 0) return m < 60 ? `in ${m} min` : m < 1440 ? `in ${Math.round(m / 60)} h` : `in ${Math.round(m / 1440)} d`;
  return -m < 60 ? `${-m} min ago` : -m < 1440 ? `${Math.round(-m / 60)} h ago` : `${Math.round(-m / 1440)} d ago`;
};
// datetime-local value for "next round hour"
const localInput = (d) => {
  const t = d ? new Date(d) : new Date(Math.ceil((Date.now() + 3600e3) / 1800e3) * 1800e3);
  const p = (n) => String(n).padStart(2, '0');
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}T${p(t.getHours())}:${p(t.getMinutes())}`;
};

// ------------------------------------------------------------------ resume drop zone
function ResumeDrop({ onRead, busy, compact }) {
  const ref = useRef(null);
  const [over, setOver] = useState(false);
  const pick = (files) => files && files[0] && onRead(files[0]);
  return (
    <div
      className={`iv-drop ${over ? 'over' : ''} ${compact ? 'compact' : ''} ${busy ? 'busy' : ''}`}
      onDragOver={(e) => (e.preventDefault(), setOver(true))}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => (e.preventDefault(), setOver(false), pick(e.dataTransfer.files))}
      onClick={() => !busy && ref.current && ref.current.click()}
      role="button"
      tabIndex={0}
    >
      <input ref={ref} type="file" accept={ACCEPT} hidden onChange={(e) => (pick(e.target.files), (e.target.value = ''))} />
      <span className="ic">{busy ? <LoadingOutlined /> : <CloudUploadOutlined />}</span>
      <div>
        <b>{busy ? 'Reading the resume…' : 'Drop a resume to schedule an interview'}</b>
        <small>{busy ? 'Name, email, phone, skills, experience — filling them in' : 'PDF, Word, photo, text, Excel — any format, up to 8 MB. The details fill themselves.'}</small>
      </div>
      {!busy && !compact && (
        <span className="h3-btn pri">
          <CloudUploadOutlined /> Upload resume
        </span>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ round fields (schedule / next round / move)
function RoundFields({ r, set, meta, panel }) {
  const ModeIcon = MODE_ICON[r.mode] || VideoCameraOutlined;
  const test = r.mode === 'Assessment';
  // a portal test brings its own time limit — the round lasts exactly that long
  const useTest = (l) => {
    set('testLink', l.url);
    if (l.durationMin) set('durationMin', String(l.durationMin));
  };
  const portal = test && (meta.assessmentLinks || []).find((l) => l.url === r.testLink);
  const pickMode = (m) => {
    set('mode', m);
    // an assessment round is named so on its own; going back to a meeting resets that name
    if (m === 'Assessment' && (!r.type || r.type === 'HR screening')) set('type', 'Assessment / test');
    // the CLC Assessment portal link fills itself — change it for any other test
    if (m === 'Assessment' && !r.testLink && (meta.assessmentLinks || [])[0]) useTest(meta.assessmentLinks[0]);
    if (m !== 'Assessment' && r.type === 'Assessment / test') set('type', 'HR screening');
  };
  return (
    <>
      <div className="iv-grid3">
        <Field label="Round" required>
          <Combo2 value={r.type} onChange={(v) => set('type', v)} list={meta.roundTypes} />
        </Field>
        <Field label={test ? 'Start time' : 'Date & time'} required>
          <input className="h3-in" type="datetime-local" value={r.at} onChange={(e) => set('at', e.target.value)} />
        </Field>
        <Field label={test ? 'Time allowed (minutes)' : 'Duration (minutes)'}>
          <div className="iv-min">
            <In type="number" value={String(r.durationMin || '')} onChange={(v) => set('durationMin', String(v).replace(/\D/g, '').slice(0, 3))} list={['15', '30', '45', '60', '90', '120']} placeholder="45" />
            <em>min</em>
          </div>
          {portal && portal.durationMin ? (
            <small className={`iv-minhint ${Number(r.durationMin) === portal.durationMin ? 'ok' : 'warn'}`}>
              {Number(r.durationMin) === portal.durationMin ? `Same as the portal test (${portal.durationMin} min${portal.questionCount ? ` · ${portal.questionCount} questions` : ''})` : `Portal test is ${portal.durationMin} min`}
            </small>
          ) : null}
        </Field>
      </div>
      <Field label="How">
        <div className="iv-modes">
          {meta.modes.map((m) => {
            const Ic = MODE_ICON[m] || VideoCameraOutlined;
            return (
              <button key={m} type="button" className={`${r.mode === m ? 'on' : ''} ${m === 'Assessment' ? 'test' : ''}`} onClick={() => pickMode(m)}>
                <Ic /> {MODE_LABEL[m] || m}
              </button>
            );
          })}
        </div>
      </Field>
      <div className={`iv-modebox ${test ? 'test' : ''}`}>
        <ModeIcon />
        {r.mode === 'CLC room' && <span>A CLC video room is made for this round — the join link goes to the candidate and the interviewer.</span>}
        {r.mode === 'Online link' && <In value={r.meetingLink} onChange={(v) => set('meetingLink', v)} placeholder="https://meet.google.com/… or Zoom / Teams link" />}
        {r.mode === 'In person' && <In value={r.location} onChange={(v) => set('location', v)} placeholder="Office address / floor / room" />}
        {r.mode === 'Phone' && <span>The interviewer calls the candidate on their number at this time.</span>}
        {test && (
          <div className="iv-testbox">
            <span>No meeting link is sent — the candidate gets this test link with the time and instructions.</span>
            <In value={r.testLink || ''} onChange={(v) => set('testLink', v)} placeholder="Test link — e.g. https://forms.gle/… or HackerRank" />
            <div className="iv-testlinks">
              {(meta.assessmentLinks || []).map((l) => (
                <button key={l.url} type="button" className={r.testLink === l.url ? 'on' : ''} onClick={() => useTest(l)}>
                  <ExperimentOutlined /> {l.label}
                  {l.durationMin ? ` · ${l.durationMin} min` : ''}
                </button>
              ))}
              {r.testLink && (
                <a href={r.testLink} target="_blank" rel="noreferrer">
                  <EyeOutlined /> Open the test
                </a>
              )}
              {r.testLink && (
                <button type="button" onClick={() => set('testLink', '')}>
                  Clear
                </button>
              )}
            </div>
          </div>
        )}
      </div>
      <Field label={test ? 'Who reviews the result (optional)' : 'Who takes the interview'} required={!test}>
        <PeoplePicker options={panel} value={r.interviewers} onChange={(fn) => set('interviewers', fn(r.interviewers))} placeholder={test ? 'Pick a reviewer — they get an email too' : 'Pick the interviewer — they get the details by email'} />
      </Field>
      <Field label={test ? 'Instructions for the candidate' : 'Note for the candidate'}>
        <In value={r.note} onChange={(v) => set('note', v)} placeholder={test ? 'e.g. 30 MCQs + 2 coding questions, no negative marking' : 'e.g. Keep your portfolio ready'} />
      </Field>
    </>
  );
}
const MODE_LABEL = { 'CLC room': 'CLC video room', 'Online link': 'Meet / Zoom link', Assessment: 'Assessment / test' };
// a round needs someone to take it — unless it is a test
const roundErr = (r) =>
  !Number(r.durationMin) ? 'Write how many minutes the round lasts.' : r.mode !== 'Assessment' && !r.interviewers.length ? 'Pick who will take the interview — they get an email with the details.' : '';

// people picker — names with role, search, chips (interviewers)
function PeoplePicker({ options, value, onChange, placeholder }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const h = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  const byKey = useMemo(() => Object.fromEntries(options.map((o) => [o.value, o])), [options]);
  const s = q.trim().toLowerCase();
  const shown = (s ? options.filter((o) => `${o.label} ${o.sub}`.toLowerCase().includes(s)) : options).slice(0, 60);
  const toggle = (k) => onChange((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : cur.length >= 6 ? cur : [...cur, k]));
  return (
    <div className="iv-pp" ref={ref}>
      <div className={`iv-pp-box ${open ? 'open' : ''}`} onClick={() => setOpen(true)} role="button" tabIndex={0}>
        {value.length ? (
          value.map((k) => (
            <span key={k} className="iv-pp-chip">
              <Avatar name={(byKey[k] && byKey[k].label) || '?'} />
              {(byKey[k] && byKey[k].label) || 'Unknown'}
              <button type="button" aria-label="Remove" onClick={(e) => (e.stopPropagation(), toggle(k))}>
                ×
              </button>
            </span>
          ))
        ) : (
          <span className="iv-pp-ph">
            <TeamOutlined /> {placeholder}
          </span>
        )}
      </div>
      {open && (
        <div className="iv-pp-pop">
          <div className="iv-pp-search">
            <SearchOutlined />
            <input autoFocus placeholder="Search by name, role or department" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="iv-pp-list">
            {shown.map((o) => {
              const on = value.includes(o.value);
              return (
                <button key={o.value} type="button" className={on ? 'on' : ''} onClick={() => toggle(o.value)}>
                  <Avatar name={o.label} />
                  <span className="tx">
                    <b>{o.label}</b>
                    <small>{o.sub || 'Team member'}</small>
                  </span>
                  <i>{on ? <CheckOutlined /> : null}</i>
                </button>
              );
            })}
            {!shown.length && <div className="iv-pp-none">No one matches “{q}”</div>}
          </div>
          <div className="iv-pp-foot">
            <span>{value.length ? `${value.length} picked` : 'Up to 6 people'}</span>
            <button type="button" className="h3-btn sm pri" onClick={() => setOpen(false)}>
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
// free-text + suggestions (round names beyond the list are fine)
function Combo2({ value, onChange, list }) {
  return <In value={value} onChange={onChange} list={list} placeholder="HR screening, Technical …" />;
}
const newRound = (type = 'HR screening') => ({ type, at: localInput(), durationMin: '45', mode: 'CLC room', meetingLink: '', testLink: '', location: '', interviewers: [], note: '' });
const roundBody = (r) => ({ ...r, at: new Date(r.at).toISOString(), durationMin: Number(r.durationMin), interviewers: r.interviewers });

// ------------------------------------------------------------------ schedule (with resume)
const CAND_FIELDS = [
  ['name', 'Full name', UserOutlined],
  ['email', 'Email', MailOutlined],
  ['phone', 'Mobile', PhoneOutlined],
  ['experienceYears', 'Experience (years)', ClockCircleOutlined],
  ['currentCompany', 'Current company', BankOutlined],
  ['currentRole', 'Current role', SolutionOutlined],
  ['location', 'City', EnvironmentOutlined],
  ['education', 'Education', ReadOutlined],
  ['linkedin', 'LinkedIn', LinkedinOutlined],
];
function Schedule({ meta, panel, initial, onClose, onDone }) {
  const [resume, setResume] = useState(initial || null);
  const [reading, setReading] = useState(false);
  const [c, setC] = useState(() => ({ ...(initial ? initial.fields : {}), skills: initial && initial.fields.skills ? initial.fields.skills.join(', ') : '' }));
  const [auto, setAuto] = useState(() => new Set(initial ? Object.keys(initial.fields) : []));
  const [job, setJob] = useState({ department: '', position: '' });
  const [r, setR] = useState(newRound());
  const [send, setSend] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const setF = (k, v) => (setC((o) => ({ ...o, [k]: v })), setAuto((s) => (s.delete(k), new Set(s))));
  const setRound = (k, v) => setR((o) => ({ ...o, [k]: v }));
  const read = async (file) => {
    setReading(true);
    const res = await parseResume(file);
    setReading(false);
    if (!res) return;
    setResume(res);
    const f = res.fields || {};
    setC((o) => ({ ...o, ...f, skills: f.skills ? f.skills.join(', ') : o.skills }));
    setAuto(new Set(Object.keys(f)));
  };
  const save = async () => {
    setErr('');
    if (!String(c.name || '').trim()) return setErr('Write the candidate’s name.');
    if (!r.at) return setErr('Pick the interview date and time.');
    if (roundErr(r)) return setErr(roundErr(r));
    setBusy(true);
    const out = await api.ivCreate({ candidate: c, ...job, resumeFileId: resume && resume.fileId, parsedFields: [...auto], round: roundBody(r), sendEmail: send });
    setBusy(false);
    if (!out || !out.success) return setErr((out && out.message) || 'Could not schedule.');
    toast(send ? 'Scheduled — invite emailed' : 'Scheduled');
    onDone(out.result);
  };
  return (
    <Drawer
      title="Schedule interview"
      sub="Upload the resume to fill the details, check them, pick the round and meeting"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="h3-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="h3-btn pri" onClick={save} disabled={busy || reading}>
            <CalendarOutlined /> {busy ? 'Scheduling…' : send ? 'Schedule & email invite' : 'Schedule'}
          </button>
        </>
      }
    >
      {err && <div className="h3-note bad" style={{ marginBottom: 14 }}>{err}</div>}
      <div className="iv-sec-h">
        <FileTextOutlined /> Resume
      </div>
      {resume ? (
        <div className={`iv-file ${resume.status === 'ok' ? 'ok' : 'warn'}`}>
          <span className="ic">
            <FileTextOutlined />
          </span>
          <div>
            <b>{resume.name}</b>
            <small>{resume.status === 'ok' ? `${Object.keys(resume.fields || {}).length} details found · ${resume.message || ''}` : resume.message || 'Could not read text — fill the details yourself.'}</small>
          </div>
          <button type="button" className="h3-btn sm" onClick={() => openAuthed(`hr360/interviews/draft-file/${resume.fileId}`)}>
            <EyeOutlined /> View
          </button>
          <label className="h3-btn sm">
            Replace
            <input type="file" accept={ACCEPT} hidden onChange={(e) => (e.target.files[0] && read(e.target.files[0]), (e.target.value = ''))} />
          </label>
        </div>
      ) : (
        <ResumeDrop onRead={read} busy={reading} compact />
      )}

      <div className="iv-sec-h">
        <UserOutlined /> Candidate {auto.size > 0 && <em className="iv-auto-note"><ThunderboltOutlined /> {auto.size} filled from the resume — check them</em>}
      </div>
      <div className="h3-grid2" style={{ gap: '0 16px' }}>
        {CAND_FIELDS.map(([k, l]) => (
          <Field key={k} label={<span className="iv-lab">{l}{k === 'name' && <i className="req">*</i>}{auto.has(k) && <em title="Read from the resume"><ThunderboltOutlined /></em>}</span>}>
            <In value={c[k] ?? ''} onChange={(v) => setF(k, v)} type={k === 'experienceYears' ? 'number' : 'text'} />
          </Field>
        ))}
        <Field label={<span className="iv-lab">Skills{auto.has('skills') && <em><ThunderboltOutlined /></em>}</span>}>
          <In value={c.skills || ''} onChange={(v) => setF('skills', v)} placeholder="Comma separated" />
        </Field>
      </div>

      <div className="iv-sec-h">
        <SolutionOutlined /> Role
      </div>
      <div className="h3-grid2" style={{ gap: '0 16px' }}>
        <Field label="Department">
          <Select value={job.department} onChange={(v) => setJob({ department: v, position: '' })} options={meta.departments} placeholder="Pick department" />
        </Field>
        <Field label="Position">
          <In value={job.position} onChange={(v) => setJob((o) => ({ ...o, position: v }))} list={job.department ? meta.designations[job.department] || [] : []} placeholder="Designation" />
        </Field>
      </div>

      <div className="iv-sec-h">
        <ScheduleOutlined /> Round 1
      </div>
      <RoundFields r={r} set={setRound} meta={meta} panel={panel} />
      <label className="jn-toggle iv-toggle">
        <input type="checkbox" checked={send} onChange={(e) => setSend(e.target.checked)} />
        <span className="sw" />
        <span>
          <b>Email the invite</b>
          <small>Candidate gets time + join link; interviewers get the candidate details</small>
        </span>
      </label>
    </Drawer>
  );
}
async function parseResume(file) {
  if (file.size > 8 * 1024 * 1024) return toast('The resume is bigger than 8 MB', true), null;
  const fd = new FormData();
  fd.append('file', file);
  try {
    const r = await fetch(`${API_BASE_URL}hr360/interviews/parse`, { method: 'POST', body: fd, headers: authHeader(), credentials: 'include' });
    const j = await r.json();
    if (!j.success) return toast(j.message || 'Could not read the resume', true), null;
    return j.result;
  } catch (e) {
    toast('Upload failed — check the connection', true);
    return null;
  }
}

// ------------------------------------------------------------------ after the interview: done → select / reject / next round
function Outcome({ d, meta, panel, start, onClose, onDone }) {
  const open = (d.rounds || []).find((x) => x.status === 'Scheduled');
  const [rating, setRating] = useState(0);
  const [outcome, setOutcome] = useState('');
  const [feedback, setFeedback] = useState('');
  const [next, setNext] = useState(start || 'select');
  const [note, setNote] = useState('');
  const [mailNote, setMailNote] = useState('');
  const [onboard, setOnboard] = useState(true);
  const [r, setR] = useState(newRound(d.rounds && d.rounds.length >= 1 ? 'Technical' : 'HR screening'));
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (next === 'later' && !open) return onClose();
    if (next === 'round' && roundErr(r)) return toast(roundErr(r), true);
    setBusy(true);
    let res = null;
    if (open && (rating || outcome || feedback || next === 'later')) res = await api.ivDone(d.id, { no: open.no, rating, outcome, feedback });
    if (next === 'select' || next === 'reject') res = await api.ivDecide(d.id, { result: next === 'select' ? 'Selected' : 'Rejected', note, mailNote, sendOnboarding: next === 'select' && onboard });
    if (next === 'round') res = await api.ivNext(d.id, roundBody(r));
    setBusy(false);
    if (!res || !res.success) return;
    toast(next === 'select' ? 'Selected — email sent' : next === 'reject' ? 'Rejected — email sent' : next === 'round' ? 'Next round scheduled — invite sent' : 'Saved');
    onDone(res.result);
  };
  const OPTS = [
    ['select', CheckCircleOutlined, 'Select', 'Congratulations email', 'ok'],
    ['reject', CloseCircleOutlined, 'Reject', 'Polite regret email', 'bad'],
    ['round', RightCircleOutlined, 'Another round', 'Technical, HR, Managerial …', 'mid'],
    ['later', ClockCircleOutlined, 'Decide later', 'Save feedback only', 'grey'],
  ];
  return (
    <Drawer
      title={open ? `${open.type} — how did it go?` : 'Decision'}
      sub={`${d.name}${d.position ? ` · ${d.position}` : ''}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="h3-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={`h3-btn pri ${next === 'reject' ? 'danger-pri' : ''}`} onClick={go} disabled={busy}>
            {busy ? 'Saving…' : next === 'select' ? 'Select & email' : next === 'reject' ? 'Reject & email' : next === 'round' ? 'Schedule next round' : 'Save feedback'}
          </button>
        </>
      }
    >
      {open && (
        <>
          <div className="iv-sec-h">
            <StarFilled /> Interview feedback
          </div>
          <div className="iv-rate">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" onClick={() => setRating(n)} className={n <= rating ? 'on' : ''} aria-label={`${n} star`}>
                {n <= rating ? <StarFilled /> : <StarOutlined />}
              </button>
            ))}
            <span className="iv-chips">
              {['Pass', 'Hold', 'Fail'].map((o) => (
                <button key={o} type="button" className={`${o.toLowerCase()} ${outcome === o ? 'on' : ''}`} onClick={() => setOutcome(outcome === o ? '' : o)}>
                  {o}
                </button>
              ))}
            </span>
          </div>
          <Field label="Feedback">
            <textarea className="h3-in iv-ta" rows={3} value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="Strengths, gaps, communication, technical depth …" />
          </Field>
        </>
      )}
      <div className="iv-sec-h">
        <TrophyOutlined /> What next
      </div>
      <div className="iv-next">
        {OPTS.map(([k, Ic, t, s, tone]) => (
          <button key={k} type="button" className={`${tone} ${next === k ? 'on' : ''}`} onClick={() => setNext(k)}>
            <Ic />
            <b>{t}</b>
            <small>{s}</small>
          </button>
        ))}
      </div>
      {next === 'select' && (
        <>
          <Field label="Note for the record">
            <In value={note} onChange={setNote} placeholder="e.g. CTC agreed 4.2 LPA, joins 5 Jan" />
          </Field>
          <Field label="Message in the email (optional)">
            <In value={mailNote} onChange={setMailNote} placeholder="e.g. Your joining date is 5 Jan 2027" />
          </Field>
          <label className="jn-toggle iv-toggle">
            <input type="checkbox" checked={onboard} onChange={(e) => setOnboard(e.target.checked)} />
            <span className="sw" />
            <span>
              <b>Also send the onboarding form</b>
              <small>The joining form link (Onboarding & probation) goes by email — details, bank and documents</small>
            </span>
          </label>
        </>
      )}
      {next === 'reject' && (
        <>
          <Field label="Reason (HR only)">
            <In value={note} onChange={setNote} placeholder="Why — kept on record, not emailed" />
          </Field>
          <Field label="Message in the email (optional)">
            <In value={mailNote} onChange={setMailNote} placeholder="Kept polite — e.g. we will keep your profile for future roles" />
          </Field>
        </>
      )}
      {next === 'round' && (
        <div className="iv-roundbox">
          <RoundFields r={r} set={(k, v) => setR((o) => ({ ...o, [k]: v }))} meta={meta} panel={panel} />
        </div>
      )}
    </Drawer>
  );
}

// ------------------------------------------------------------------ move a round
function Move({ d, round, meta, panel, onClose, onDone }) {
  const [r, setR] = useState({ type: round.type, at: localInput(round.at), durationMin: String(round.durationMin || 45), mode: round.mode, meetingLink: round.meetingLink || '', testLink: round.testLink || '', location: round.location || '', interviewers: (round.interviewers || []).map((x) => `a:${x.id}`), note: round.note || '' });
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (roundErr(r)) return toast(roundErr(r), true);
    setBusy(true);
    const res = await api.ivReschedule(d.id, { no: round.no, ...roundBody(r) });
    setBusy(false);
    if (res && res.success) toast('New time emailed'), onDone(res.result);
  };
  return (
    <Drawer title={`Move round ${round.no}`} sub={d.name} onClose={onClose} footer={<><button type="button" className="h3-btn" onClick={onClose}>Cancel</button><button type="button" className="h3-btn pri" onClick={go} disabled={busy}><CalendarOutlined /> {busy ? 'Saving…' : 'Save & email new time'}</button></>}>
      <RoundFields r={r} set={(k, v) => setR((o) => ({ ...o, [k]: v }))} meta={meta} panel={panel} />
    </Drawer>
  );
}

// ------------------------------------------------------------------ candidate detail
// one round's CLC-room recording: the full player (slides, cameras, screen, chat)
// opens in a new tab; when the server also gives a single video file it plays here
function RoundRecording({ recs, loading, onReload }) {
  const [open, setOpen] = useState(-1);
  if (loading) return <div className="iv-rec muted"><LoadingOutlined /> Checking for a recording…</div>;
  if (recs && recs.error) return <div className="iv-rec muted">{recs.error} <button type="button" className="h3-btn sm" onClick={onReload}><ReloadOutlined /></button></div>;
  const list = Array.isArray(recs) ? recs : [];
  if (!list.length) return <div className="iv-rec muted"><VideoCameraOutlined /> Recording starts when someone joins the CLC room and shows here once the room ends.</div>;
  return (
    <div className="iv-rec">
      {list.map((x, i) => (
        <div key={i} className="iv-rec-row">
          <div className="iv-rec-h">
            <VideoCameraOutlined />
            <b>Recording{list.length > 1 ? ` ${i + 1}` : ''}</b>
            <small>
              {x.startTime ? when(new Date(x.startTime)) : ''}
              {x.durationMin != null ? ` · ${x.durationMin} min` : ''}
              {!x.ready ? ' · processing — ready in a few minutes' : ''}
            </small>
            {!x.ready && (
              <button type="button" className="h3-btn sm" onClick={onReload} title="Check again">
                <ReloadOutlined />
              </button>
            )}
          </div>
          {x.ready && (
            <div className="acts">
              {x.playbackUrl && (
                <a className="h3-btn sm pri" href={x.playbackUrl} target="_blank" rel="noreferrer">
                  <EyeOutlined /> Watch full recording
                </a>
              )}
              {x.downloadUrl && (
                <button type="button" className="h3-btn sm" onClick={() => setOpen(open === i ? -1 : i)}>
                  <VideoCameraOutlined /> {open === i ? 'Hide video' : 'Play here'}
                </button>
              )}
              {x.downloadUrl && (
                <a className="h3-btn sm" href={x.downloadUrl} target="_blank" rel="noreferrer" download>
                  <CloudUploadOutlined rotate={180} /> Download
                </a>
              )}
            </div>
          )}
          {open === i && x.downloadUrl && <video className="iv-rec-video" src={x.downloadUrl} controls preload="metadata" />}
        </div>
      ))}
    </div>
  );
}

function Detail({ id, meta, panel, onClose, onChanged }) {
  const [d, setD] = useState(null);
  const [sub, setSub] = useState(null);
  const [sending, setSending] = useState(false);
  const navigate = useNavigate();
  const load = useCallback(() => api.ivDetail(id).then((r) => r && r.success && setD(r.result)), [id]);
  useEffect(() => {
    load();
  }, [load]);
  // CLC-room recordings, per round (BigBlueButton keeps processing them for a few minutes after the room ends)
  const [recs, setRecs] = useState(null);
  const loadRecs = useCallback(() => api.ivRecordings(id).then((r) => setRecs(r && r.success ? r.result || {} : {})), [id]);
  const hasRoom = !!(d && d.rounds.some((x) => x.mode === 'CLC room'));
  useEffect(() => {
    if (hasRoom) loadRecs();
  }, [hasRoom, loadRecs]);
  const updated = (x) => (setD(x), setSub(null), onChanged());
  const join = async (no) => {
    const w = window.open('', '_blank');
    const r = await api.ivJoin(id, no);
    if (r && r.success && r.result.url) w.location.href = r.result.url;
    else if (w) w.close();
  };
  if (sub && sub.kind === 'outcome') return <Outcome d={d} meta={meta} panel={panel} start={sub.start} onClose={() => setSub(null)} onDone={updated} />;
  if (sub && sub.kind === 'move') return <Move d={d} round={sub.round} meta={meta} panel={panel} onClose={() => setSub(null)} onDone={updated} />;
  const c = (d && d.candidate) || {};
  const live = d && ['Scheduled', 'Interview done'].includes(d.status);
  // every round over and not rejected → the onboarding form can go from here
  const onbGone = d && d.onboarding && !['Expired', 'Cancelled', 'Removed'].includes(d.onboarding.state);
  const canOnboard = d && !onbGone && !['Rejected', 'Cancelled'].includes(d.status) && d.rounds.length > 0 && !d.rounds.some((x) => x.status === 'Scheduled');
  const sendOnb = async () => {
    if (d.status !== 'Selected' && !window.confirm(`This marks ${d.name} as Selected, sends the congratulations email and the onboarding form. Go ahead?`)) return;
    setSending(true);
    const r = await api.ivOnboarding(d.id);
    setSending(false);
    if (r && r.success) toast('Onboarding form sent — it shows in Onboarding & probation'), setD(r.result), onChanged();
  };
  return (
    <Drawer
      title="Candidate"
      sub={d ? `Added ${fmtDate(d.created)} by ${d.createdBy || 'HR'}` : 'Loading…'}
      onClose={onClose}
      footer={
        d && (
          <>
            <button type="button" className="h3-btn" onClick={onClose}>
              Close
            </button>
            <span className="iv-footgrp">

            {live && (
              <>
                <button type="button" className="h3-btn" onClick={() => setSub({ kind: 'outcome', start: 'round' })}>
                  <RightCircleOutlined /> Next round
                </button>
                <button type="button" className="h3-btn danger" onClick={() => setSub({ kind: 'outcome', start: 'reject' })}>
                  <CloseCircleOutlined /> Reject
                </button>
                <button type="button" className="h3-btn pri" onClick={() => setSub({ kind: 'outcome', start: 'select' })}>
                  <CheckCircleOutlined /> {d.status === 'Scheduled' ? 'Done & decide' : 'Select'}
                </button>
              </>
            )}
            </span>
          </>
        )
      }
    >
      {!d ? (
        <div className="h3-skel" style={{ height: 140 }} />
      ) : (
        <>
          <div className="h3-hero">
            <Avatar name={d.name} />
            <div>
              <h4>{d.name}</h4>
              <p>{[d.position, d.department].filter(Boolean).join(' · ') || 'Position not set'}</p>
            </div>
            <Pill tone={TONE[d.status]}>{LABEL[d.status]}</Pill>
          </div>
          {d.decision && d.decision.result && (
            <div className={`iv-decision ${d.decision.result === 'Selected' ? 'ok' : 'bad'}`}>
              {d.decision.result === 'Selected' ? <TrophyOutlined /> : <CloseCircleOutlined />}
              <div>
                <b>
                  {d.decision.result} by {d.decision.by} · {fmtDate(d.decision.at)}
                </b>
                <small>{d.decision.note || (d.decision.result === 'Selected' ? 'Congratulations email sent.' : 'Regret email sent.')}</small>
              </div>
            </div>
          )}
          {d.onboarding && onbGone ? (
            <div className={`iv-onb s-${d.onboarding.state.toLowerCase()}`}>
              <SolutionOutlined />
              <div>
                <b>Onboarding form · {ONB_LABEL[d.onboarding.state] || d.onboarding.state}</b>
                <small>{ONB_HINT[d.onboarding.state] || ''} Sent {fmtDate(d.onboarding.sentAt)}.</small>
              </div>
              <button type="button" className="h3-btn sm" onClick={() => navigate(`/hr/talent-acquisition/onboarding?open=${d.onboarding.id}`)}>
                Open in Onboarding
              </button>
            </div>
          ) : canOnboard ? (
            <div className="iv-onb ready">
              <SolutionOutlined />
              <div>
                <b>All rounds are done</b>
                <small>{d.status === 'Selected' ? 'Send the onboarding form — details, bank and documents.' : 'Selected? Send the onboarding form straight from here — the candidate is marked Selected too.'}</small>
              </div>
              <button type="button" className="h3-btn sm pri" onClick={sendOnb} disabled={sending}>
                <MailOutlined /> {sending ? 'Sending…' : 'Send onboarding form'}
              </button>
            </div>
          ) : null}
          <div className="iv-facts">
            {[
              [MailOutlined, 'Email', c.email],
              [PhoneOutlined, 'Mobile', c.phone],
              [ClockCircleOutlined, 'Experience', c.experienceYears != null ? `${c.experienceYears} yrs` : ''],
              [BankOutlined, 'Company', [c.currentCompany, c.currentRole].filter(Boolean).join(' · ')],
              [EnvironmentOutlined, 'City', c.location],
              [ReadOutlined, 'Education', c.education],
            ].map(([Ic, k, v]) => (
              <div key={k}>
                <Ic />
                <span>{k}</span>
                <b title={v || ''}>{v || '—'}</b>
              </div>
            ))}
          </div>
          {(c.skills || []).length > 0 && (
            <div className="iv-skills">
              {c.skills.map((s) => (
                <span key={s}>{s}</span>
              ))}
            </div>
          )}
          <div className="iv-links">
            {d.resume && (
              <button type="button" className="h3-btn sm" onClick={() => openAuthed(`hr360/interviews/${d.id}/resume`)}>
                <FileTextOutlined /> Resume · {d.resume.name}
              </button>
            )}
            {c.linkedin && (
              <a className="h3-btn sm" href={c.linkedin} target="_blank" rel="noreferrer">
                <LinkedinOutlined /> LinkedIn
              </a>
            )}
          </div>

          <div className="iv-sec-h">
            <ScheduleOutlined /> Rounds
          </div>
          <ol className="iv-timeline">
            {d.rounds.map((r) => {
              const Ic = MODE_ICON[r.mode] || VideoCameraOutlined;
              return (
                <li key={r.no} className={r.status.toLowerCase().replace(/\s/g, '')}>
                  <span className="dot">{r.no}</span>
                  <div className="card">
                    <div className="top">
                      <b>{r.type}</b>
                      <Pill tone={r.status === 'Done' ? 'green' : r.status === 'Scheduled' ? 'blue' : 'grey'}>{r.status}</Pill>
                    </div>
                    <div className="meta">
                      <span>
                        <CalendarOutlined /> {when(r.at)}
                        {r.status === 'Scheduled' && <em> · {rel(r.at)}</em>}
                      </span>
                      <span>
                        <Ic /> {r.mode === 'In person' ? r.location : r.mode}
                      </span>
                      {(r.interviewers || []).length > 0 && (
                        <span>
                          <TeamOutlined /> {r.interviewers.map((x) => x.name).join(', ')}
                        </span>
                      )}
                    </div>
                    {d.assessments && d.assessments[r.no] && (
                      <div className={`iv-portal ${d.assessments[r.no].pct != null ? (d.assessments[r.no].eligible ? 'ok' : 'bad') : ''}`}>
                        <ExperimentOutlined />
                        <span>
                          <b>CLC Assessment · {d.assessments[r.no].status}</b>
                          <small>
                            {d.assessments[r.no].pct != null
                              ? `Score ${d.assessments[r.no].score}/${d.assessments[r.no].total} · ${d.assessments[r.no].pct}% · ${d.assessments[r.no].eligible ? 'Eligible' : 'Not eligible'}`
                              : 'Shows in Aptitude Admin › Students — the score comes here once submitted.'}
                          </small>
                        </span>
                        <a className="h3-btn sm" href="/hr/talent-acquisition/aptitude-hiring">
                          Open
                        </a>
                      </div>
                    )}
                    {r.status === 'Done' && (r.rating || r.outcome || r.feedback) && (
                      <div className="fb">
                        {r.rating ? (
                          <span className="stars">
                            {[1, 2, 3, 4, 5].map((n) => (n <= r.rating ? <StarFilled key={n} /> : <StarOutlined key={n} />))}
                          </span>
                        ) : null}
                        {r.outcome && <i className={r.outcome.toLowerCase()}>{r.outcome}</i>}
                        {r.feedback && <p>{r.feedback}</p>}
                        <small>
                          by {r.doneBy} · {fmtDate(r.doneAt)}
                        </small>
                      </div>
                    )}
                    {r.mode === 'CLC room' && <RoundRecording recs={recs ? recs[r.no] : undefined} loading={!recs} onReload={loadRecs} />}
                    {r.status === 'Scheduled' && (
                      <div className="acts">
                        {(r.mode === 'CLC room' || r.meetingLink) && (
                          <button type="button" className="h3-btn sm pri" onClick={() => join(r.no)}>
                            <VideoCameraOutlined /> Join
                          </button>
                        )}
                        {r.joinLink && (
                          <button type="button" className="h3-btn sm" onClick={() => navigator.clipboard.writeText(r.joinLink).then(() => toast(r.mode === 'Assessment' ? 'Test link copied' : 'Candidate link copied'))}>
                            <LinkOutlined /> {r.mode === 'Assessment' ? 'Test link' : 'Candidate link'}
                          </button>
                        )}
                        <button type="button" className="h3-btn sm" onClick={() => setSub({ kind: 'move', round: r })}>
                          <CalendarOutlined /> Move
                        </button>
                        <button type="button" className="h3-btn sm" onClick={() => setSub({ kind: 'outcome', start: 'select' })}>
                          <CheckCircleOutlined /> Mark done
                        </button>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>

          {d.mails && d.mails.length > 0 && (
            <>
              <div className="iv-sec-h">
                <MailOutlined /> Emails
              </div>
              <ul className="jn-mails">
                {d.mails.map((m, i) => (
                  <li key={i} className={m.ok ? 'ok' : 'bad'}>
                    <b>{m.kind}</b>
                    <span>{m.to}</span>
                    <small>
                      {m.ok ? 'Sent' : 'Not sent'} · {fmtDate(m.at)}
                    </small>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </Drawer>
  );
}

// ------------------------------------------------------------------ screen
export default function InterviewBoard({ ctx }) {
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('all');
  const [q, setQ] = useState('');
  const [modal, setModal] = useState(null);
  const [reading, setReading] = useState(false);
  const loc = useLocation();
  const navigate = useNavigate();
  const load = useCallback(() => api.ivList().then((r) => setData(r && r.success ? r.result : { error: (r && r.message) || 'Could not load interviews.' })), []);
  useEffect(() => {
    load();
  }, [load, ctx.reloadKey]);
  useEffect(() => {
    const id = new URLSearchParams(loc.search).get('open');
    if (id && /^[a-f0-9]{24}$/i.test(id)) setModal({ kind: 'detail', id });
  }, [loc.search]);
  const close = () => {
    setModal(null);
    if (new URLSearchParams(window.location.search).has('open')) navigate({ search: '' }, { replace: true });
  };
  const panel = useMemo(() => ((ctx.opts && ctx.opts.people) || []).filter((p) => String(p.key).startsWith('a:')).map((p) => ({ value: p.key, label: p.name, sub: [p.designation, p.department].filter(Boolean).join(' · ') })), [ctx.opts]);
  const meta = data && !data.error ? data : { roundTypes: [], modes: [], departments: [], designations: {} };
  const rows = useMemo(() => {
    const all = (data && data.rows) || [];
    const t = tab === 'all' ? all : all.filter((r) => r.status === tab);
    const s = q.trim().toLowerCase();
    const f = s ? t.filter((r) => `${r.name} ${r.email} ${r.phone} ${r.position} ${r.department} ${(r.skills || []).join(' ')}`.toLowerCase().includes(s)) : t;
    // upcoming first by time, then the rest newest first
    return f.slice().sort((a, b) => {
      const sa = a.status === 'Scheduled' ? 0 : 1;
      const sb = b.status === 'Scheduled' ? 0 : 1;
      if (sa !== sb) return sa - sb;
      if (!sa) return new Date(a.round && a.round.at) - new Date(b.round && b.round.at);
      return new Date(b.created) - new Date(a.created);
    });
  }, [data, tab, q]);
  const c = (data && data.counts) || {};
  const readResume = async (file) => {
    setReading(true);
    const res = await parseResume(file);
    setReading(false);
    if (res) setModal({ kind: 'schedule', initial: res });
  };
  const act = async (fn, msg) => {
    const r = await fn();
    if (r && r.success) toast(msg), load();
  };
  const join = async (r) => {
    const w = window.open('', '_blank');
    const out = await api.ivJoin(r.id, r.round.no);
    if (out && out.success && out.result.url) w.location.href = out.result.url;
    else if (w) w.close();
  };
  const kpis = [
    ['Today’s interviews', c.today, CalendarOutlined, ['#EEEDFF', '#5046E5'], 'Scheduled'],
    ['Upcoming', c.Scheduled, ClockCircleOutlined, ['#E7F2FF', '#2777A7'], 'Scheduled'],
    ['Decision pending', c.done, TrophyOutlined, ['#F1EBFF', '#6D3FE0'], 'Interview done'],
    ['Selected', c.Selected, CheckCircleOutlined, ['#E6F6EF', '#087E66'], 'Selected'],
    ['Rejected', c.Rejected, CloseCircleOutlined, ['#FDECEC', '#C0293B'], 'Rejected'],
  ];
  return (
    <div className="h3">
      <Toasts />
      <TopBar crumb="TALENT ACQUISITION" people={ctx.opts ? ctx.opts.people : []} />
      <div className="h3-head">
        <div>
          <div className="h3-eyebrow">Talent acquisition</div>
          <h1 className="h3-title">Interviews & assessments</h1>
          <p className="h3-sub">Upload a resume, schedule rounds with a meeting link, mark done — select, reject or take another round</p>
        </div>
        <div className="h3-actions">
          <button type="button" className="h3-btn" onClick={load}>
            <ReloadOutlined /> Refresh
          </button>
          <button type="button" className="h3-btn pri" onClick={() => setModal({ kind: 'schedule' })} disabled={!data || data.error}>
            <PlusOutlined /> Schedule interview
          </button>
        </div>
      </div>
      <div className="h3-kpis iv-kpis">
        {kpis.map(([label, v, Ic, [bg, fg], t]) => (
          <button key={label} type="button" className="h3-kpi" onClick={() => setTab(t)}>
            <div className="h3-kpi-label">{label}</div>
            <span className="h3-kpi-icon" style={{ background: bg, color: fg }}>
              <Ic />
            </span>
            {data ? <div className="h3-kpi-val">{v || 0}</div> : <div className="h3-skel" style={{ height: 30, width: 70, marginTop: 14 }} />}
            <div className="h3-kpi-foot">Click to show</div>
          </button>
        ))}
      </div>

      {data && !data.error && <ResumeDrop onRead={readResume} busy={reading} />}

      <div className="h3-rec">
        <div className="h3-rec-head">
          <div>
            <div className="h3-card-title">Candidates</div>
            <div className="h3-card-sub">{rows.length} shown · upcoming first</div>
          </div>
        </div>
        <div className="h3-tabs">
          {TABS.map(([k, l]) => (
            <button key={k} type="button" className={`h3-tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>
              {l}
              <em>{k === 'all' ? c.all || 0 : k === 'Interview done' ? c.done || 0 : k === 'Cancelled' ? ((data && data.rows) || []).filter((r) => r.status === 'Cancelled').length : c[k] || 0}</em>
            </button>
          ))}
        </div>
        <div className="h3-tools">
          <label className="h3-search">
            <SearchOutlined />
            <input placeholder="Search name, email, skill, position…" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
        </div>
        {data && data.error ? (
          <div className="h3-err">{data.error}</div>
        ) : !data ? (
          <div style={{ padding: 17 }}>
            {[0, 1, 2].map((i) => (
              <div key={i} className="h3-skel" style={{ height: 46, marginBottom: 8 }} />
            ))}
          </div>
        ) : !rows.length ? (
          <div className="h3-empty jn-empty iv-empty">
            <span className="iv-empty-ic"><ScheduleOutlined /></span>
            <b>{(data.rows || []).length ? 'Nothing in this view' : 'No interviews yet'}</b>
            {(data.rows || []).length ? 'Try another tab or search.' : 'Drop a resume above — the details fill themselves — and schedule the first interview.'}
          </div>
        ) : (
          <div className="h3-tablewrap">
            <table className="h3-table">
              <thead>
                <tr>
                  <th>Candidate</th>
                  <th>Position</th>
                  <th>Round</th>
                  <th>When</th>
                  <th>Interviewers</th>
                  <th>Status</th>
                  <th className="more">Action</th>
                  <th className="more" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const Ic = (r.round && MODE_ICON[r.round.mode]) || VideoCameraOutlined;
                  const live = ['Scheduled', 'Interview done'].includes(r.status);
                  return (
                    <tr key={r.id} className="click" onClick={() => setModal({ kind: 'detail', id: r.id })}>
                      <td>
                        <span className="h3-person">
                          <Avatar name={r.name} />
                          <span>
                            <b>{r.name}</b>
                            <small>{r.email || r.phone || '—'}</small>
                          </span>
                        </span>
                      </td>
                      <td>
                        <span className="jn-dd">
                          <b>{r.position || '—'}</b>
                          <small>{r.experienceYears != null ? `${r.experienceYears} yrs` : r.department || ''}</small>
                        </span>
                      </td>
                      <td>
                        {r.round ? (
                          <span className="iv-roundchip">
                            <Ic /> {r.round.type} <em>#{r.round.no}</em>
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        {r.round ? (
                          <span className="jn-dd">
                            <b>{when(r.round.at)}</b>
                            <small>{r.status === 'Scheduled' ? rel(r.round.at) : r.round.status}</small>
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="muted">{r.round && r.round.interviewers.length ? r.round.interviewers.join(', ') : '—'}</td>
                      <td>
                        <Pill tone={TONE[r.status]}>{LABEL[r.status]}</Pill>
                        {r.test && r.status !== 'Cancelled' && (
                          <small style={{ display: 'block', marginTop: 4 }}>
                            Test: {r.test.status}
                            {r.test.pct != null ? ` · ${r.test.pct}%` : ''}
                          </small>
                        )}
                        {r.onboarding && <small className={`iv-onbmini s-${r.onboarding.state.toLowerCase()}`}>Onboarding: {ONB_LABEL[r.onboarding.state] || r.onboarding.state}</small>}
                      </td>
                      <td className="more" onClick={(e) => e.stopPropagation()}>
                        {r.status === 'Scheduled' && r.round && (r.round.mode === 'CLC room' || r.round.mode === 'Online link') && (
                          <button type="button" className="h3-btn sm pri" onClick={() => join(r)}>
                            <VideoCameraOutlined /> Join
                          </button>
                        )}
                        {r.status === 'Interview done' && (
                          <button type="button" className="h3-btn sm pri" onClick={() => setModal({ kind: 'detail', id: r.id })}>
                            <TrophyOutlined /> Decide
                          </button>
                        )}
                      </td>
                      <td className="more" onClick={(e) => e.stopPropagation()}>
                        <RowMenu
                          items={[
                            { label: 'Open', onClick: () => setModal({ kind: 'detail', id: r.id }) },
                            ...(live ? [{ label: 'Cancel interview', danger: true, onClick: () => window.confirm('Cancel this interview?') && act(() => api.ivCancel(r.id), 'Cancelled') }] : []),
                            { label: 'Delete', danger: true, onClick: () => window.confirm('Delete this candidate?') && act(() => api.ivDelete(r.id), 'Deleted') },
                          ]}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modal && modal.kind === 'schedule' && (
        <Schedule
          meta={meta}
          panel={panel}
          initial={modal.initial}
          onClose={close}
          onDone={(d) => (load(), setModal({ kind: 'detail', id: d.id }))}
        />
      )}
      {modal && modal.kind === 'detail' && <Detail id={modal.id} meta={meta} panel={panel} onClose={close} onChanged={load} />}
    </div>
  );
}
