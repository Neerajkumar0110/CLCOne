import { useEffect, useMemo, useRef, useState } from 'react';
import Ic from './icons';
import { pub } from './api';
import { Brand, Backdrop, usePortalFont, useTitle } from './shared';
import wordmarkUrl from './clc-logo.png';
import successCheckUrl from './assets/success-check.png';
import successMailUrl from './assets/success-mail.png';
import registerBrainUrl from './assets/register-brain.png';

// /assessment — Registration (design: Student flow › Registration) and the
// "Registration Successful" screen. No header, no sidebar, no login.

const FALLBACK = {
  courses: ['B.Tech', 'B.E.', 'BCA', 'MCA', 'B.Sc', 'M.Sc', 'M.Tech', 'BBA', 'MBA', 'B.Com', 'Diploma', 'Other'],
  years: ['1st year', '2nd year', '3rd year', '4th year', 'Final year', 'Graduated'],
  semesters: ['Semester 1', 'Semester 2', 'Semester 3', 'Semester 4', 'Semester 5', 'Semester 6', 'Semester 7', 'Semester 8', 'Completed'],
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
    <span className="hs-errmsg" id={id}>
      <Ic name="alert" size={12} />
      {msg}
    </span>
  );
}

function Field({ name, label, required = true, icon, error, help, children }) {
  return (
    <label className="hs-field" htmlFor={`hp-${name}`}>
      <span className="hs-lbl">
        {label} {required ? <span className="hs-req">*</span> : <span className="hs-optl">(optional)</span>}
      </span>
      <span className={`hs-inp${error ? ' err' : ''}`}>
        {icon ? <Ic name={icon} size={15} /> : null}
        {children}
      </span>
      {error ? <Err id={`hp-${name}-err`} msg={error} /> : help ? <span className="hs-help">{help}</span> : null}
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
      <Ic name="chevronDown" size={14} className="caret" />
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
        placeholder="e.g. Delhi University"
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
        <ul className="hs-suggest" id="hp-college-list" role="listbox" aria-label="Colleges">
          {list.map((c, i) => (
            <li key={c.name} id={`hp-col-${i}`} role="option" aria-selected={i === hi} className={i === hi ? 'on' : ''} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(c.name)}>
              {c.name}
              {c.state ? <small className="hs-suggest-sub">{c.state}</small> : null}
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
    <div className="hs-page hs-success">
      <Backdrop vivid />
      <div className="hs-top hs-success-top">
        <Brand stack sub="Talent Assessment" />
      </div>
      <main className="hs-success-main" aria-labelledby="hp-success-h">
        <img className="hs-success-medal" src={successCheckUrl} alt="" aria-hidden="true" />
        <h1 id="hp-success-h">Registration Successful!</h1>
        <p className="hs-success-sub">
          Thank you for registering. Your assessment link has been sent
          <br />
          to your registered email address.
        </p>
        <div className="hs-success-mail">
          <span className="hs-success-env" aria-hidden="true">
            <img src={successMailUrl} alt="" />
          </span>
          <span className="hs-success-to">
            <small>Sent to</small>
            <b>{email}</b>
          </span>
          <span className="hs-sent-pill">
            <Ic name="checkCircle" size={12} stroke={2.4} /> Email Sent Successfully
          </span>
        </div>
        <section className="hs-next" aria-label="What happens next">
          <span className="hs-next-head">
            <Ic name="rocket" size={12} /> What happens next?
          </span>
          <div className="hs-next-row">
            <span className="hs-next-num">1</span>
            <span className="hs-next-ic">
              <Ic name="mail" size={13} />
            </span>
            <span className="tx">Open the email from Career Lab Consulting</span>
          </div>
          <div className="hs-next-row">
            <span className="hs-next-num">2</span>
            <span className="hs-next-ic">
              <Ic name="cursor" size={13} />
            </span>
            <span className="tx">Click “Start Your Assessment” — no login needed</span>
          </div>
          <div className="hs-next-row">
            <span className="hs-next-num">3</span>
            <span className="hs-next-ic">
              <Ic name="camera" size={13} />
            </span>
            <span className="tx">Allow camera, microphone and screen sharing when asked</span>
          </div>
        </section>
        <div className="hs-resend" aria-live="polite">
          {state === 'sent' ? (
            <span className="mail-sent">
              <Ic name="checkCircle" size={13} /> A new assessment link has been sent.
            </span>
          ) : state === 'error' ? (
            <span className="err">{msg}</span>
          ) : (
            <>
              <span className="q-ic" aria-hidden="true">
                ?
              </span>
              <span>Didn’t get it? Check your spam folder or</span>
              <button type="button" onClick={resend} disabled={state === 'sending'}>
                {state === 'sending' ? 'sending…' : 'resend the link.'}
              </button>
            </>
          )}
        </div>
      </main>
      <footer className="hs-footer-min">
        <b>Career Lab Consulting</b>
        <small>Innovate · Assess · Grow</small>
      </footer>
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
  const [, setPinInfo] = useState({ status: 'idle', msg: '' });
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
  const maxDob = isoDate(today);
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
    <div className="hs-page hs-register">
      <Backdrop vivid />
      <div className="hs-top hs-register-top">
        <div className="hs-brand-official">
          <img className="hs-brand-wordmark" src={wordmarkUrl} alt="Career Lab Consulting" />
        </div>
        <span className="hs-mission">Your Career. Our Mission.</span>
      </div>

      <div className="hs-register-hero">
        <div className="hs-register-copy">
          <h1>
            Start Your
            <br />
            <span>Assessment</span> Journey
          </h1>
          <p>Complete your details below to begin your assessment process.</p>
          <i className="hs-accent-line" />
        </div>
        <img className="hs-register-art" src={registerBrainUrl} alt="" aria-hidden="true" />
      </div>

      <form className="hs-form" onSubmit={submit} noValidate aria-describedby={formErr ? 'hp-form-err' : undefined}>
        <section className="hs-sec" aria-labelledby="hp-sec-personal">
          <div className="hs-sec-head">
            <span className="hs-sec-ic">
              <Ic name="user" size={16} />
            </span>
            <div>
              <h2 id="hp-sec-personal">Personal Information</h2>
              <p>Tell us about yourself</p>
            </div>
          </div>
          <div className="hs-row2">
            <Field name="name" label="Full Name" icon="user" error={shown('name')}>
              <input id="hp-name" name="name" value={v.name} onChange={set('name')} onBlur={blur('name')} autoComplete="name" placeholder="e.g. Priya Sharma" aria-invalid={!!shown('name')} aria-describedby={shown('name') ? 'hp-name-err' : undefined} maxLength={80} />
            </Field>
            <Field name="email" label="Email Address" icon="mail" error={shown('email')} help="Your email will be used for communication">
              <input id="hp-email" name="email" type="email" value={v.email} onChange={set('email')} onBlur={blur('email')} autoComplete="email" placeholder="name@domain.com" aria-invalid={!!shown('email')} aria-describedby={shown('email') ? 'hp-email-err' : undefined} maxLength={120} />
            </Field>
          </div>
          <div className="hs-row3">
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
                placeholder="+91 98765 43210"
                aria-invalid={!!shown('mobile')}
                aria-describedby={shown('mobile') ? 'hp-mobile-err' : undefined}
              />
            </Field>
            <Field name="dob" label="Date of Birth" icon="calendar" error={shown('dob')}>
              <input id="hp-dob" name="dob" type="date" value={v.dob} min={minDob} max={maxDob} onChange={set('dob')} onBlur={blur('dob')} autoComplete="bday" aria-invalid={!!shown('dob')} aria-describedby={shown('dob') ? 'hp-dob-err' : undefined} />
            </Field>
            <Field name="gender" label="Gender" icon="user" error={shown('gender')}>
              <Select name="gender" value={v.gender} onChange={set('gender')} onBlur={blur('gender')} options={opts.genders} error={shown('gender')} />
            </Field>
          </div>
        </section>

        <section className="hs-sec" aria-labelledby="hp-sec-academic">
          <div className="hs-sec-head">
            <span className="hs-sec-ic">
              <Ic name="cap" size={16} />
            </span>
            <div>
              <h2 id="hp-sec-academic">Academic Information</h2>
              <p>Share your academic details</p>
            </div>
          </div>
          <div className="hs-row2">
            <Field name="college" label="College / University Name" icon="cap" error={shown('college')}>
              <CollegeInput value={v.college} onChange={set('college')} onBlur={blur('college')} error={shown('college')} />
            </Field>
            <Field name="course" label="Course" icon="cap" error={shown('course')}>
              <Select name="course" value={v.course} onChange={set('course')} onBlur={blur('course')} options={opts.courses} placeholder="Select Course" error={shown('course')} />
            </Field>
          </div>
          <div className="hs-row3">
            <Field name="specialization" label="Qualification" error={shown('specialization')}>
              <input id="hp-specialization" name="specialization" value={v.specialization} onChange={set('specialization')} onBlur={blur('specialization')} placeholder="Select Qualification" aria-invalid={!!shown('specialization')} aria-describedby={shown('specialization') ? 'hp-specialization-err' : undefined} maxLength={120} />
            </Field>
            <Field name="currentYear" label="Course Year" error={shown('currentYear')}>
              <Select name="currentYear" value={v.currentYear} onChange={set('currentYear')} onBlur={blur('currentYear')} options={opts.years} placeholder="Select Year" error={shown('currentYear')} />
            </Field>
            <Field name="semester" label="Current Semester" error={shown('semester')}>
              <Select name="semester" value={v.semester} onChange={set('semester')} onBlur={blur('semester')} options={opts.semesters} placeholder="Select Semester" error={shown('semester')} />
            </Field>
          </div>
          <div className="hs-row2">
            <Field name="graduationYear" label="Calculation Year" error={shown('graduationYear')}>
              <Select name="graduationYear" value={v.graduationYear} onChange={set('graduationYear')} onBlur={blur('graduationYear')} options={opts.graduationYears} placeholder="Select" error={shown('graduationYear')} />
            </Field>
            <Field name="cgpa" label="Percentage / CGPA" required={false} icon="percent" error={shown('cgpa')}>
              <input id="hp-cgpa" name="cgpa" value={v.cgpa} onChange={set('cgpa')} onBlur={blur('cgpa')} placeholder="e.g. 85% or 7.8 CGPA" aria-invalid={!!shown('cgpa')} aria-describedby={shown('cgpa') ? 'hp-cgpa-err' : undefined} maxLength={20} />
            </Field>
          </div>
        </section>

        <section className="hs-sec" aria-labelledby="hp-sec-more">
          <div className="hs-sec-head">
            <span className="hs-sec-ic">
              <Ic name="star" size={16} />
            </span>
            <div>
              <h2 id="hp-sec-more">Additional Information</h2>
              <p>Any extra details that may help us</p>
            </div>
          </div>
          <div className="hs-row3">
            <Field name="pincode" label="Pin Code" icon="mapPin" error={shown('pincode')}>
              <input id="hp-pincode" name="pincode" value={v.pincode} onChange={(e) => set('pincode')(digits(e.target.value).slice(0, 6))} onBlur={blur('pincode')} inputMode="numeric" autoComplete="postal-code" placeholder="e.g. 110001" aria-invalid={!!shown('pincode')} aria-describedby={shown('pincode') ? 'hp-pincode-err' : undefined} maxLength={6} />
            </Field>
            <Field name="city" label="City" icon="mapPin" error={shown('city')}>
              <input id="hp-city" name="city" value={v.city} onChange={set('city')} onBlur={blur('city')} autoComplete="address-level2" placeholder="e.g. Delhi" aria-invalid={!!shown('city')} aria-describedby={shown('city') ? 'hp-city-err' : undefined} maxLength={80} />
            </Field>
            <Field name="state" label="State" error={shown('state')}>
              <Select name="state" value={v.state} onChange={set('state')} onBlur={blur('state')} options={opts.states} placeholder="Select State" error={shown('state')} />
            </Field>
          </div>

          <div className="hs-field">
            <span className="hs-lbl" id="hp-resume-lbl">
              CV <span className="hs-optl">(pdf, doc or docx only, max 5MB)</span> <span className="hs-req">*</span>
            </span>
            {!file || checkFile(file) ? (
              <label
                className={`hs-drop${over ? ' over' : ''}${fileErr ? ' err' : ''}`}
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
                <span className="hs-drop-ic">
                  <Ic name="cloudUpload" size={20} />
                </span>
                <span className="hs-drop-tx">
                  <b>
                    <em>Click to upload</em> or drag and drop your resume
                  </b>
                  <small>PDF or DOC/DOCX · Max 5 MB</small>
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
              <div className="hs-file">
                <span className="hs-file-ic">
                  <Ic name="file" size={14} />
                </span>
                <span className="nm" style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                  <span style={{ fontSize: 10.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{file.name}</span>
                  {checkFile(file) ? (
                    <small style={{ color: '#B91C1C' }}>{fmtSize(file.size)} · not accepted</small>
                  ) : busy ? (
                    <small style={{ color: '#1E40AF' }}>{fmtSize(file.size)} · Uploading {progress}%</small>
                  ) : (
                    <small style={{ color: '#15803D' }}>{fmtSize(file.size)} · Ready to upload</small>
                  )}
                </span>
                <button
                  type="button"
                  className="hs-icon-btn"
                  aria-label="Remove file"
                  disabled={busy}
                  onClick={() => {
                    setFile(null);
                    if (fileRef.current) fileRef.current.value = '';
                  }}
                >
                  <Ic name="x" size={14} />
                </button>
              </div>
            ) : null}
            <Err id="hp-resume-err" msg={fileErr} />
          </div>

          <div className="hs-row2">
            <Field name="linkedin" label="LinkedIn Profile" icon="link" error={shown('linkedin')}>
              <input id="hp-linkedin" name="linkedin" type="url" value={v.linkedin} onChange={set('linkedin')} onBlur={blur('linkedin')} placeholder="https://linkedin.com/in/…" aria-invalid={!!shown('linkedin')} aria-describedby={shown('linkedin') ? 'hp-linkedin-err' : undefined} maxLength={300} />
            </Field>
            <Field name="github" label="Github Profile" required={false} icon="github" error={shown('github')}>
              <input id="hp-github" name="github" type="url" value={v.github} onChange={set('github')} onBlur={blur('github')} placeholder="https://github.com/" aria-invalid={!!shown('github')} aria-describedby={shown('github') ? 'hp-github-err' : undefined} maxLength={300} />
            </Field>
          </div>
        </section>

        <div className="hs-sep" />
        {formErr ? (
          <div className="hs-form-err" role="alert" id="hp-form-err">
            <Ic name="alert" size={15} style={{ flex: 'none', marginTop: 1 }} />
            <span>{formErr}</span>
          </div>
        ) : submitted && Object.keys(errors).length ? (
          <div className="hs-form-err" role="alert">
            <Ic name="alert" size={15} style={{ flex: 'none', marginTop: 1 }} />
            <span>Please correct the highlighted fields.</span>
          </div>
        ) : null}
        <div className="hs-form-foot">
          <span className="hs-form-secure">
            <Ic name="info" size={13} />
            Your details are encrypted and used only for this assessment.
          </span>
          <button type="submit" className={`hs-btn${busy ? ' busy' : ''}`} disabled={busy} aria-busy={busy}>
            {busy ? 'Submitting…' : 'Submit & Continue'}
            {!busy ? <Ic name="arrowRight" size={14} /> : null}
          </button>
        </div>
      </form>
    </div>
  );
}
