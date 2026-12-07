import { useEffect, useMemo, useRef, useState } from 'react';
import Ic from './icons';
import { pub } from './api';
import { Brand, Steps, usePortalFont, useTitle } from './shared';

// /assessment — Registration (design: Student flow › Registration) and the
// "Registration Successful" screen. No header, no sidebar, no login.

const FALLBACK = {
  courses: ['B.Tech', 'B.E.', 'BCA', 'MCA', 'B.Sc', 'M.Sc', 'M.Tech', 'BBA', 'MBA', 'B.Com', 'Diploma', 'Other'],
  years: ['1st year', '2nd year', '3rd year', '4th year', 'Final year', 'Graduated'],
  semesters: ['Semester 1', 'Semester 2', 'Semester 3', 'Semester 4', 'Semester 5', 'Semester 6', 'Semester 7', 'Semester 8', 'Semester 9', 'Semester 10', 'Completed'],
  genders: ['Female', 'Male', 'Other', 'Prefer not to say'],
  states: [],
  graduationYears: [],
};
const EMPTY = { name: '', email: '', mobile: '', dob: '', gender: '', college: '', course: '', specialization: '', currentYear: '', semester: '', graduationYear: '', cgpa: '', pincode: '', city: '', state: '', linkedin: '', github: '' };
const ORDER = ['name', 'email', 'mobile', 'dob', 'gender', 'college', 'course', 'specialization', 'currentYear', 'semester', 'graduationYear', 'cgpa', 'pincode', 'city', 'state', 'resume', 'linkedin', 'github'];

const digits = (v) => String(v || '').replace(/\D/g, '');
const fmtMobile = (d) => (d.length > 5 ? `${d.slice(0, 5)} ${d.slice(5, 10)}` : d);
const fmtSize = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const isoDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// the same rules as the server (services/hr/hireAssessment.js validateRegistration)
function validate(v, file, opts) {
  const e = {};
  const name = v.name.trim().replace(/\s+/g, ' ');
  if (name.length < 2 || !/^[\p{L}][\p{L} .'-]*$/u.test(name)) e.name = 'Enter your full name (letters only)';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email.trim())) e.email = 'Enter a valid email address';
  if (!/^[6-9]\d{9}$/.test(digits(v.mobile))) e.mobile = 'Enter a valid 10-digit mobile number';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.dob)) e.dob = 'Enter your date of birth';
  else {
    const [y, m, d] = v.dob.split('-').map(Number);
    const now = new Date();
    let a = now.getFullYear() - y;
    if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) a -= 1;
    if (a < 15 || a > 45) e.dob = 'Check your date of birth';
  }
  if (!v.gender) e.gender = 'Select your gender';
  if (v.college.trim().length < 3) e.college = 'Enter your college or university name';
  if (!v.course) e.course = 'Select your course';
  if (v.specialization.trim().length < 2) e.specialization = 'Enter your specialization';
  if (!v.currentYear) e.currentYear = 'Select your current year';
  if (!v.semester) e.semester = 'Select your current semester';
  if (!v.graduationYear) e.graduationYear = 'Select your graduation year';
  if (String(v.cgpa).trim()) {
    // optional (2026-12-06) — checked only when filled
    const n = parseFloat(String(v.cgpa).replace('%', ''));
    const isPct = /%/.test(v.cgpa) || n > 10;
    if (!Number.isFinite(n) || n <= 0 || (isPct ? n > 100 : n > 10)) e.cgpa = 'Enter your CGPA (e.g. 8.4) or percentage (e.g. 78%)';
  }
  if (!/^[1-9]\d{5}$/.test(digits(v.pincode))) e.pincode = 'Enter your 6-digit PIN code';
  if (v.city.trim().length < 2) e.city = 'Enter your city';
  if (!v.state || (opts.states.length && !opts.states.includes(v.state))) e.state = 'Select your state';
  if (!file) e.resume = 'Upload your resume (PDF or DOCX)';
  if (!/^https?:\/\/([a-z0-9-]+\.)*linkedin\.com\/.+/i.test(v.linkedin.trim())) e.linkedin = 'Enter your LinkedIn profile link (https://linkedin.com/in/…)';
  if (v.github.trim() && !/^https?:\/\/(www\.)?github\.com\/[^\s]+$/i.test(v.github.trim())) e.github = 'Enter a GitHub profile link (https://github.com/…) or leave it empty';
  return e;
}
function checkFile(f) {
  if (!f) return 'Upload your resume (PDF or DOCX)';
  const ok = /\.(pdf|docx)$/i.test(f.name);
  if (!ok) return 'Upload a PDF or DOCX file';
  if (f.size > 5 * 1024 * 1024) return 'The file is larger than 5 MB';
  return '';
}

function Err({ id, msg }) {
  if (!msg) return null;
  return (
    <span className="hp-errmsg" id={id}>
      <Ic name="alert" size={14} />
      {msg}
    </span>
  );
}

function Field({ name, label, required = true, icon, error, help, children }) {
  return (
    <label className="hp-f" htmlFor={`hp-${name}`}>
      <span className="hp-lbl">
        {label} {required ? <span className="hp-req">*</span> : <span className="hp-optl">(optional)</span>}
      </span>
      <span className={`hp-inp${error ? ' err' : ''}`}>
        {icon ? <Ic name={icon} size={18} /> : null}
        {children}
      </span>
      {error ? <Err id={`hp-${name}-err`} msg={error} /> : help ? <span className="hp-help">{help}</span> : null}
    </label>
  );
}

function Select({ name, value, onChange, onBlur, options, placeholder = 'Select', error }) {
  return (
    <>
      <select id={`hp-${name}`} name={name} value={value} onChange={onChange} onBlur={onBlur} className={value ? '' : 'ph'} aria-invalid={!!error} aria-describedby={error ? `hp-${name}-err` : undefined} required>
        <option value="" disabled>
          {placeholder}
        </option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
      <Ic name="chevronDown" size={16} className="caret" />
    </>
  );
}

function CollegeInput({ value, onChange, onBlur, error }) {
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(-1);
  const timer = useRef(null);
  useEffect(() => {
    clearTimeout(timer.current);
    const q = value.trim();
    if (q.length < 2) {
      setList([]);
      return undefined;
    }
    timer.current = setTimeout(() => {
      pub
        .colleges(q)
        // { name, state } (older servers sent plain names)
        .then((r) => setList((r || []).map((c) => (typeof c === 'string' ? { name: c, state: '' } : c)).filter((c) => c.name.toLowerCase() !== q.toLowerCase())))
        .catch(() => setList([]));
    }, 250);
    return () => clearTimeout(timer.current);
  }, [value]);
  const show = open && list.length > 0;
  const pick = (c) => {
    onChange(c);
    setOpen(false);
    setHi(-1);
  };
  return (
    <>
      <input
        id="hp-college"
        name="college"
        value={value}
        autoComplete="organization"
        placeholder="Start typing your college"
        role="combobox"
        aria-expanded={show}
        aria-controls="hp-college-list"
        aria-autocomplete="list"
        aria-activedescendant={show && hi >= 0 ? `hp-col-${hi}` : undefined}
        aria-invalid={!!error}
        aria-describedby={error ? 'hp-college-err' : undefined}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setHi(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setTimeout(() => setOpen(false), 150);
          onBlur();
        }}
        onKeyDown={(e) => {
          if (!show) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHi((h) => Math.min(list.length - 1, h + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHi((h) => Math.max(0, h - 1));
          } else if (e.key === 'Enter' && hi >= 0) {
            e.preventDefault();
            pick(list[hi].name);
          } else if (e.key === 'Escape') setOpen(false);
        }}
      />
      {show ? (
        <ul className="hp-suggest" id="hp-college-list" role="listbox" aria-label="Colleges">
          {list.map((c, i) => (
            <li key={c.name} id={`hp-col-${i}`} role="option" aria-selected={i === hi} className={i === hi ? 'on' : ''} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(c.name)}>
              {c.name}
              {c.state ? <small className="hp-suggest-sub">{c.state}</small> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

function Success({ email }) {
  const [state, setState] = useState('idle'); // idle | sending | sent | error
  const [msg, setMsg] = useState('');
  const resend = async () => {
    setState('sending');
    try {
      await pub.resend(email);
      setState('sent');
    } catch (e) {
      setMsg(e.message);
      setState('error');
    }
  };
  return (
    <div className="hp">
      <Brand />
      <main className="hp-card lg hp-success" aria-labelledby="hp-success-h">
        <div className="hp-halo">
          <div>
            <Ic name="checkCircle" size={32} stroke={2.2} label="Success" />
          </div>
        </div>
        <h1 id="hp-success-h" style={{ fontSize: 28, lineHeight: '36px', fontWeight: 800, letterSpacing: '-0.01em' }}>
          Registration Successful
        </h1>
        <p style={{ maxWidth: 440, fontSize: 15, lineHeight: '24px', color: '#64748B' }}>Thank you for registering. Your assessment link has been sent to your registered email address.</p>
        <div className="hp-sent">
          <span className="hp-chip s36">
            <Ic name="mailCheck" size={18} />
          </span>
          <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <span style={{ fontSize: 12, fontWeight: 500, color: '#64748B' }}>Sent to</span>
            <span style={{ fontSize: 14, fontWeight: 600, wordBreak: 'break-all' }}>{email}</span>
          </span>
        </div>
        <div className="hp-next">
          <span style={{ fontSize: 13, fontWeight: 700, color: '#334155' }}>What happens next</span>
          <div>
            <span className="n">1</span>Open the email from Career Lab Consulting
          </div>
          <div>
            <span className="n">2</span>Click “Start Your Assessment” — no login needed
          </div>
          <div>
            <span className="n">3</span>Allow camera, microphone and screen sharing when asked
          </div>
        </div>
        <div className="hp-sep" style={{ width: '100%' }} />
        <p style={{ fontSize: 13, color: '#64748B' }} aria-live="polite">
          {state === 'sent' ? (
            <>A new link is on its way. It can take a minute to arrive.</>
          ) : state === 'error' ? (
            <span style={{ color: '#B91C1C' }}>{msg}</span>
          ) : (
            <>
              Didn’t get it? Check your spam folder or{' '}
              <button type="button" className="hp-link" onClick={resend} disabled={state === 'sending'}>
                {state === 'sending' ? 'sending…' : 'resend the link'}
              </button>
              .
            </>
          )}
        </p>
      </main>
    </div>
  );
}

export default function Register() {
  usePortalFont();
  useTitle('Start your assessment');
  const [opts, setOpts] = useState(FALLBACK);
  const [v, setV] = useState(EMPTY);
  const [file, setFile] = useState(null);
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [serverErr, setServerErr] = useState({});
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [done, setDone] = useState(null);
  const [over, setOver] = useState(false);
  const fileRef = useRef(null);
  // PIN code → City + State (India Post directory via /hire-public/pincode)
  const [pinInfo, setPinInfo] = useState({ status: 'idle', msg: '' });
  const pinAsked = useRef('');
  useEffect(() => {
    const pin = digits(v.pincode);
    if (!/^[1-9]\d{5}$/.test(pin)) {
      pinAsked.current = '';
      setPinInfo({ status: 'idle', msg: '' });
      return undefined;
    }
    if (pinAsked.current === pin) return undefined;
    pinAsked.current = pin;
    let live = true;
    let done = false;
    setPinInfo({ status: 'loading', msg: 'Finding your city…' });
    pub
      .pincode(pin)
      .finally(() => {
        done = true;
      })
      .then((r) => {
        if (!live || !r) return;
        setV((s) => ({ ...s, city: r.city || s.city, state: r.state || s.state }));
        setTouched((t) => ({ ...t, city: true, state: true }));
        setServerErr((s) => ({ ...s, city: '', state: '' }));
        setPinInfo({ status: 'ok', msg: [r.city, r.state].filter(Boolean).join(', ') });
      })
      .catch((e) => live && setPinInfo({ status: 'err', msg: (e && e.message) || 'PIN code not found. Enter your city and state.' }));
    return () => {
      live = false;
      // an unfinished lookup is asked again (StrictMode re-runs effects)
      if (!done && pinAsked.current === pin) pinAsked.current = '';
    };
  }, [v.pincode]);

  useEffect(() => {
    pub
      .formOptions()
      .then((o) => o && setOpts({ ...FALLBACK, ...o }))
      .catch(() => {});
  }, []);

  const errors = useMemo(() => {
    const e = validate(v, file, opts);
    const fe = file ? checkFile(file) : '';
    if (fe) e.resume = fe;
    return e;
  }, [v, file, opts]);
  const shown = (k) => serverErr[k] || ((submitted || touched[k]) && errors[k]) || '';

  const set = (k) => (e) => {
    const val = e && e.target ? e.target.value : e;
    setV((s) => ({ ...s, [k]: val }));
    if (serverErr[k]) setServerErr((s) => ({ ...s, [k]: '' }));
  };
  const blur = (k) => () => setTouched((t) => ({ ...t, [k]: true }));
  const pickFile = (f) => {
    setTouched((t) => ({ ...t, resume: true }));
    setServerErr((s) => ({ ...s, resume: '' }));
    setFile(f || null);
  };

  const today = new Date();
  const maxDob = isoDate(new Date(today.getFullYear() - 15, today.getMonth(), today.getDate()));
  const minDob = isoDate(new Date(today.getFullYear() - 45, today.getMonth(), today.getDate()));

  const submit = async (e) => {
    e.preventDefault();
    setSubmitted(true);
    setFormErr('');
    if (Object.keys(errors).length) {
      const first = ORDER.find((k) => errors[k]);
      const el = document.getElementById(first === 'resume' ? 'hp-resume' : `hp-${first}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(() => el.focus({ preventScroll: true }), 300);
      }
      return;
    }
    const fd = new FormData();
    Object.entries(v).forEach(([k, val]) => fd.append(k, k === 'mobile' ? digits(val) : String(val).trim()));
    fd.append('resume', file);
    setBusy(true);
    setProgress(0);
    try {
      const r = await pub.register(fd, (p) => p.total && setProgress(Math.round((p.loaded / p.total) * 100)));
      setDone(r.email);
      window.scrollTo(0, 0);
    } catch (err) {
      setServerErr(err.errors || {});
      setFormErr(err.message);
      const first = ORDER.find((k) => err.errors && err.errors[k]);
      if (first) {
        const el = document.getElementById(first === 'resume' ? 'hp-resume' : `hp-${first}`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    } finally {
      setBusy(false);
    }
  };

  if (done) return <Success email={done} />;

  const fileErr = shown('resume');
  return (
    <div className="hp">
      <Brand className="reg" />
      <Steps current={0} />
      <h1 className="hp-h1 reg" style={{ marginTop: 40 }}>
        Start Your Assessment Journey
      </h1>
      <p className="hp-lead reg">Complete your details below to begin your assessment process.</p>

      <form className="hp-card hp-form" onSubmit={submit} noValidate aria-describedby={formErr ? 'hp-form-err' : undefined}>
        <section aria-labelledby="hp-sec-personal">
          <div className="hp-sec-head">
            <span className="hp-chip">
              <Ic name="user" size={20} />
            </span>
            <div>
              <h2 id="hp-sec-personal">Personal information</h2>
              <p>Tell us who you are</p>
            </div>
          </div>
          <div className="hp-row2">
            <Field name="name" label="Full Name" icon="user" error={shown('name')}>
              <input id="hp-name" name="name" value={v.name} onChange={set('name')} onBlur={blur('name')} autoComplete="name" placeholder="e.g. Priya Sharma" aria-invalid={!!shown('name')} aria-describedby={shown('name') ? 'hp-name-err' : undefined} maxLength={80} />
            </Field>
            <Field name="email" label="Email Address" icon="mail" error={shown('email')} help="Your assessment link will be sent here">
              <input id="hp-email" name="email" type="email" value={v.email} onChange={set('email')} onBlur={blur('email')} autoComplete="email" placeholder="name@college.edu" aria-invalid={!!shown('email')} aria-describedby={shown('email') ? 'hp-email-err' : undefined} maxLength={120} />
            </Field>
          </div>
          <div className="hp-row3">
            <Field name="mobile" label="Mobile Number" icon="phone" error={shown('mobile')}>
              <input
                id="hp-mobile"
                name="mobile"
                type="tel"
                inputMode="numeric"
                value={fmtMobile(digits(v.mobile).slice(0, 10))}
                onChange={(e) => set('mobile')(digits(e.target.value).slice(0, 10))}
                onBlur={blur('mobile')}
                autoComplete="tel-national"
                placeholder="10-digit mobile number"
                aria-invalid={!!shown('mobile')}
                aria-describedby={shown('mobile') ? 'hp-mobile-err' : undefined}
              />
            </Field>
            <Field name="dob" label="Date of Birth" icon="calendar" error={shown('dob')}>
              <input id="hp-dob" name="dob" type="date" value={v.dob} min={minDob} max={maxDob} onChange={set('dob')} onBlur={blur('dob')} autoComplete="bday" aria-invalid={!!shown('dob')} aria-describedby={shown('dob') ? 'hp-dob-err' : undefined} />
            </Field>
            <Field name="gender" label="Gender" error={shown('gender')}>
              <Select name="gender" value={v.gender} onChange={set('gender')} onBlur={blur('gender')} options={opts.genders} error={shown('gender')} />
            </Field>
          </div>
        </section>

        <div className="hp-sep" />

        <section aria-labelledby="hp-sec-academic">
          <div className="hp-sec-head">
            <span className="hp-chip">
              <Ic name="cap" size={20} />
            </span>
            <div>
              <h2 id="hp-sec-academic">Academic information</h2>
              <p>Your college and course details</p>
            </div>
          </div>
          <div className="hp-row2">
            <Field name="college" label="College / University Name" icon="cap" error={shown('college')}>
              <CollegeInput value={v.college} onChange={set('college')} onBlur={blur('college')} error={shown('college')} />
            </Field>
            <Field name="course" label="Course" icon="book" error={shown('course')}>
              <Select name="course" value={v.course} onChange={set('course')} onBlur={blur('course')} options={opts.courses} placeholder="Select course" error={shown('course')} />
            </Field>
          </div>
          <div className="hp-row3">
            <Field name="specialization" label="Specialization" error={shown('specialization')}>
              <input id="hp-specialization" name="specialization" value={v.specialization} onChange={set('specialization')} onBlur={blur('specialization')} placeholder="e.g. Computer Science" aria-invalid={!!shown('specialization')} aria-describedby={shown('specialization') ? 'hp-specialization-err' : undefined} maxLength={120} />
            </Field>
            <Field name="currentYear" label="Current Year" error={shown('currentYear')}>
              <Select name="currentYear" value={v.currentYear} onChange={set('currentYear')} onBlur={blur('currentYear')} options={opts.years} error={shown('currentYear')} />
            </Field>
            <Field name="semester" label="Current Semester" error={shown('semester')}>
              <Select name="semester" value={v.semester} onChange={set('semester')} onBlur={blur('semester')} options={opts.semesters} error={shown('semester')} />
            </Field>
          </div>
          <div className="hp-row2">
            <Field name="graduationYear" label="Graduation Year" error={shown('graduationYear')}>
              <Select name="graduationYear" value={v.graduationYear} onChange={set('graduationYear')} onBlur={blur('graduationYear')} options={opts.graduationYears} error={shown('graduationYear')} />
            </Field>
            <Field name="cgpa" label="Percentage / CGPA" required={false} error={shown('cgpa')}>
              <input id="hp-cgpa" name="cgpa" value={v.cgpa} onChange={set('cgpa')} onBlur={blur('cgpa')} placeholder="e.g. 8.4 CGPA or 78%" aria-invalid={!!shown('cgpa')} aria-describedby={shown('cgpa') ? 'hp-cgpa-err' : undefined} maxLength={20} />
            </Field>
          </div>
        </section>

        <div className="hp-sep" />

        <section aria-labelledby="hp-sec-more">
          <div className="hp-sec-head">
            <span className="hp-chip">
              <Ic name="mapPin" size={20} />
            </span>
            <div>
              <h2 id="hp-sec-more">Additional information</h2>
              <p>Location, resume and profiles</p>
            </div>
          </div>
          <div className="hp-row3">
            <Field
              name="pincode"
              label="PIN Code"
              icon="mapPin"
              error={shown('pincode')}
              help={pinInfo.status === 'ok' ? <span className="hp-help ok">✓ {pinInfo.msg}</span> : pinInfo.status === 'idle' ? 'City and state fill in by themselves' : pinInfo.msg}
            >
              <input id="hp-pincode" name="pincode" value={v.pincode} onChange={(e) => set('pincode')(digits(e.target.value).slice(0, 6))} onBlur={blur('pincode')} inputMode="numeric" autoComplete="postal-code" placeholder="e.g. 411001" aria-invalid={!!shown('pincode')} aria-describedby={shown('pincode') ? 'hp-pincode-err' : undefined} maxLength={6} />
            </Field>
            <Field name="city" label="City" error={shown('city')}>
              <input id="hp-city" name="city" value={v.city} onChange={set('city')} onBlur={blur('city')} autoComplete="address-level2" placeholder="e.g. Pune" aria-invalid={!!shown('city')} aria-describedby={shown('city') ? 'hp-city-err' : undefined} maxLength={80} />
            </Field>
            <Field name="state" label="State" error={shown('state')}>
              <Select name="state" value={v.state} onChange={set('state')} onBlur={blur('state')} options={opts.states} placeholder="Select state" error={shown('state')} />
            </Field>
          </div>

          <div className="hp-f">
            <span className="hp-lbl" id="hp-resume-lbl">
              Resume Upload <span className="hp-req">*</span>
            </span>
            {!file || checkFile(file) ? (
              <label
                className={`hp-drop${over ? ' over' : ''}${fileErr ? ' err' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setOver(true);
                }}
                onDragLeave={() => setOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setOver(false);
                  pickFile(e.dataTransfer.files && e.dataTransfer.files[0]);
                }}
              >
                <span className="hp-chip">
                  <Ic name="upload" size={20} />
                </span>
                <span style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 14, color: '#334155' }}>
                    <b style={{ color: '#1E40AF', fontWeight: 600 }}>Click to upload</b> or drag and drop your resume
                  </span>
                  <span style={{ fontSize: 12, color: '#64748B' }}>PDF or DOCX · up to 5 MB</span>
                </span>
                <input
                  ref={fileRef}
                  id="hp-resume"
                  type="file"
                  accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  aria-labelledby="hp-resume-lbl"
                  aria-invalid={!!fileErr}
                  aria-describedby={fileErr ? 'hp-resume-err' : undefined}
                  onChange={(e) => pickFile(e.target.files && e.target.files[0])}
                />
              </label>
            ) : null}
            {file ? (
              <div className="hp-file">
                <span className="hp-chip">
                  <Ic name="file" size={16} />
                </span>
                <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{file.name}</span>
                  {checkFile(file) ? (
                    <span style={{ fontSize: 12, color: '#B91C1C' }}>{fmtSize(file.size)} · not accepted</span>
                  ) : busy ? (
                    <span style={{ fontSize: 12, color: '#1E40AF' }}>
                      {fmtSize(file.size)} · Uploading {progress}%
                    </span>
                  ) : (
                    <span style={{ fontSize: 12, color: '#15803D' }}>{fmtSize(file.size)} · Ready to upload</span>
                  )}
                </span>
                <button
                  type="button"
                  className="hp-icon-btn"
                  aria-label="Remove file"
                  disabled={busy}
                  onClick={() => {
                    setFile(null);
                    if (fileRef.current) fileRef.current.value = '';
                  }}
                >
                  <Ic name="x" size={16} />
                </button>
              </div>
            ) : null}
            <Err id="hp-resume-err" msg={fileErr} />
          </div>

          <div className="hp-row2">
            <Field name="linkedin" label="LinkedIn Profile" icon="link" error={shown('linkedin')}>
              <input id="hp-linkedin" name="linkedin" type="url" value={v.linkedin} onChange={set('linkedin')} onBlur={blur('linkedin')} placeholder="https://linkedin.com/in/…" aria-invalid={!!shown('linkedin')} aria-describedby={shown('linkedin') ? 'hp-linkedin-err' : undefined} maxLength={300} />
            </Field>
            <Field name="github" label="GitHub Profile" required={false} icon="link" error={shown('github')}>
              <input id="hp-github" name="github" type="url" value={v.github} onChange={set('github')} onBlur={blur('github')} placeholder="https://github.com/…" aria-invalid={!!shown('github')} aria-describedby={shown('github') ? 'hp-github-err' : undefined} maxLength={300} />
            </Field>
          </div>
        </section>

        <div className="hp-sep" />
        {formErr ? (
          <div className="hp-alert bad" role="alert" id="hp-form-err">
            <Ic name="alert" size={18} style={{ flex: 'none', marginTop: 1 }} />
            <span>{formErr}</span>
          </div>
        ) : submitted && Object.keys(errors).length ? (
          <div className="hp-alert bad" role="alert">
            <Ic name="alert" size={18} style={{ flex: 'none', marginTop: 1 }} />
            <span>Please correct the highlighted fields.</span>
          </div>
        ) : null}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#64748B' }}>
            <Ic name="lock" size={16} />
            Your details are encrypted and used only for this assessment.
          </span>
          <button type="submit" className={`hp-btn${busy ? ' busy' : ''}`} disabled={busy} aria-busy={busy}>
            {busy ? 'Submitting…' : 'Submit & Continue'}
            {!busy ? <Ic name="arrowRight" size={18} /> : null}
          </button>
        </div>
      </form>
    </div>
  );
}
