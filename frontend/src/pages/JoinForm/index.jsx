// CLC Employee Onboarding Form — public page /join/:token (no CRM login).
// Same questions, same wording as the HR team's Google Form "CLC Employee
// Onboarding Form · Career Lab Consulting Pvt Ltd" (backend config/onboardingForm.js),
// laid out as 6 steps. On submit the backend makes the employee record, the CRM
// login and the HR documents only when HR approves (HRMS › Onboarding & probation).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import {
  ApartmentOutlined, UserOutlined, HomeOutlined, BankOutlined, FileProtectOutlined, CheckCircleOutlined, CloudUploadOutlined,
  FilePdfOutlined, DeleteOutlined, EyeOutlined, LinkedinOutlined, MailOutlined, PhoneOutlined, CalendarOutlined, SafetyCertificateOutlined,
  ArrowLeftOutlined, ArrowRightOutlined, LockOutlined, ClockCircleOutlined, ExclamationCircleOutlined, IdcardOutlined, LoadingOutlined, CheckOutlined,
} from '@ant-design/icons';
import { API_BASE_URL } from '@/config/serverApiConfig';
import { Select } from '@/pages/Hr360/ui';
import '@/pages/Hr360/hr360.css';
import './joinForm.css';

const client = axios.create({ baseURL: API_BASE_URL });
const api = {
  view: (t) => client.get(`hr-join-public/${t}`).then((r) => r.data),
  upload: (t, key, file, onProgress) => {
    const fd = new FormData();
    fd.append('file', file);
    return client.post(`hr-join-public/${t}/upload/${key}`, fd, { onUploadProgress: (e) => e.total && onProgress(Math.round((e.loaded / e.total) * 100)) }).then((r) => r.data);
  },
  remove: (t, key) => client.post(`hr-join-public/${t}/remove/${key}`).then((r) => r.data),
  submit: (t, body) => client.post(`hr-join-public/${t}/submit`, body).then((r) => r.data),
};
const fileUrl = (t, key, v) => `${API_BASE_URL}hr-join-public/${t}/file/${key}?v=${v || 0}`;
const msgOf = (e, fb) => (e && e.response && e.response.data && e.response.data.message) || fb;
const kb = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

const STEPS = [
  { key: 'role', title: 'Department & role', sub: 'Where you will work', Icon: ApartmentOutlined },
  { key: 'personal', title: 'Personal details', sub: 'Name, contact, joining', Icon: UserOutlined },
  { key: 'identity', title: 'Identity & address', sub: 'Aadhar, PAN, address', Icon: IdcardOutlined },
  { key: 'bank', title: 'Bank details', sub: 'Salary account', Icon: BankOutlined },
  { key: 'docs', title: 'Documents', sub: 'Certificates & letters', Icon: FileProtectOutlined },
  { key: 'review', title: 'Review & declare', sub: 'Check and submit', Icon: SafetyCertificateOutlined },
];
// which fields belong to which step (for the "fix this" jump after a server check)
const STEP_OF = {
  department: 0, designation: 0,
  name: 1, email: 1, phone: 1, dateOfJoining: 1, linkedin: 1, socialFollowed: 1,
  doc_aadhaar: 2, temporaryAddress: 2, permanentAddress: 2, doc_pan: 2,
  bankName: 3, accountHolder: 3, accountNumber: 3, ifsc: 3, doc_bankProof: 3,
  declaration: 5,
};

function Q({ label, required, help, error, children, icon }) {
  return (
    <div className={`jf-q ${error ? 'bad' : ''}`}>
      <label>
        {icon && <span className="jf-q-ic">{icon}</span>}
        <span>
          {label}
          {required && <i> *</i>}
        </span>
      </label>
      {help && <p className="jf-help">{help}</p>}
      {children}
      {error && (
        <div className="jf-err">
          <ExclamationCircleOutlined /> {error}
        </div>
      )}
    </div>
  );
}

function Upload({ conf, token, up, onDone, onRemove, error, disabled }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(0);
  const [drag, setDrag] = useState(false);
  const [bad, setBad] = useState('');
  const [ver, setVer] = useState(Date.now());
  const pick = async (file) => {
    if (!file) return;
    setBad('');
    if (file.size > 5 * 1024 * 1024) return setBad('The file is bigger than 5 MB.');
    if (!/^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)$/i.test(file.type)) return setBad('Upload a PDF or a photo (JPG / PNG).');
    setBusy(1);
    try {
      const r = await api.upload(token, conf.key, file, (p) => setBusy(Math.max(1, p)));
      setVer(Date.now());
      onDone(r.result);
    } catch (e) {
      setBad(msgOf(e, 'Upload failed. Please try again.'));
    } finally {
      setBusy(0);
    }
  };
  const isImg = up && /^image\//.test(up.mime || '');
  return (
    <Q label={conf.label} required={conf.required} help={conf.help} error={bad || error}>
      {up ? (
        <div className="jf-file">
          <a className="jf-thumb" href={fileUrl(token, conf.key, ver)} target="_blank" rel="noreferrer" title="Open">
            {isImg ? <img src={fileUrl(token, conf.key, ver)} alt="" /> : <FilePdfOutlined />}
          </a>
          <div className="jf-file-tx">
            <b>{up.name}</b>
            <small>
              <CheckCircleOutlined /> Uploaded · {kb(up.size || 0)}
            </small>
          </div>
          <a className="jf-ibtn" href={fileUrl(token, conf.key, ver)} target="_blank" rel="noreferrer" title="View">
            <EyeOutlined />
          </a>
          <button type="button" className="jf-ibtn" title="Replace" onClick={() => input.current && input.current.click()} disabled={disabled}>
            <CloudUploadOutlined />
          </button>
          <button type="button" className="jf-ibtn danger" title="Remove" onClick={onRemove} disabled={disabled}>
            <DeleteOutlined />
          </button>
        </div>
      ) : (
        <button
          type="button"
          className={`jf-drop ${drag ? 'over' : ''} ${busy ? 'busy' : ''}`}
          onClick={() => input.current && input.current.click()}
          onDragOver={(e) => (e.preventDefault(), setDrag(true))}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            pick(e.dataTransfer.files && e.dataTransfer.files[0]);
          }}
          disabled={disabled || !!busy}
        >
          <span className="jf-drop-ic">{busy ? <LoadingOutlined /> : <CloudUploadOutlined />}</span>
          <span className="jf-drop-tx">
            <b>{busy ? `Uploading… ${busy}%` : 'Click to upload or drag the file here'}</b>
            <small>PDF, JPG or PNG · up to 5 MB</small>
          </span>
          {busy ? <i className="jf-bar" style={{ width: `${busy}%` }} /> : null}
        </button>
      )}
      <input ref={input} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" hidden onChange={(e) => (pick(e.target.files && e.target.files[0]), (e.target.value = ''))} />
    </Q>
  );
}

function Shell({ children, side }) {
  return (
    <div className="jf h3-portal">
      <div className="jf-bg" aria-hidden>
        <i className="b1" />
        <i className="b2" />
        <i className="b3" />
      </div>
      <div className="jf-wrap">
        <aside className="jf-side">
          <div className="jf-brand">
            <span className="jf-logo">CLC</span>
            <div>
              <b>Career Lab Consulting Pvt Ltd</b>
              <small>People team</small>
            </div>
          </div>
          {side}
          <div className="jf-secure">
            <LockOutlined /> Your documents are stored privately and seen only by HR.
          </div>
        </aside>
        <main className="jf-main">{children}</main>
      </div>
    </div>
  );
}

function Message({ icon, tone, title, text }) {
  return (
    <Shell side={<div className="jf-side-msg">CLC Employee Onboarding Form</div>}>
      <div className={`jf-card jf-msg ${tone || ''}`}>
        <span className="jf-msg-ic">{icon}</span>
        <h1>{title}</h1>
        <p>{text}</p>
      </div>
    </Shell>
  );
}

export default function JoinForm() {
  const { token } = useParams();
  const navigate = useNavigate();
  const [info, setInfo] = useState(null);
  const [fail, setFail] = useState(null);
  const [step, setStep] = useState(0);
  const [f, setF] = useState({ socialFollowed: '', declaration: '' });
  const [docs, setDocs] = useState({});
  const [errors, setErrors] = useState({});
  const [sameAddr, setSameAddr] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const [acctConfirm, setAcctConfirm] = useState('');
  const top = useRef(null);

  useEffect(() => {
    // common link (2026-12-31): this browser's own form for it, if one was made already
    const ownKey = `clc-join-${token}`;
    let own = '';
    try { own = window.localStorage.getItem(ownKey) || ''; } catch (e) { own = ''; }
    if (own && own !== token) {
      navigate(`/join/${own}`, { replace: true });
      return;
    }
    api
      .view(token)
      .then((r) => {
        const x = r.result;
        if (x && x.redirect) {
          try { window.localStorage.setItem(ownKey, x.redirect); } catch (e) { /* storage blocked */ }
          navigate(`/join/${x.redirect}`, { replace: true });
          return;
        }
        setInfo(x);
        const p = x.prefill || {};
        setF((o) => ({ ...o, name: p.name || '', email: p.email || '', phone: p.phone || '', department: p.department || '', designation: p.designation || '' }));
        setDocs(Object.fromEntries((x.uploaded || []).map((u) => [u.key, u])));
      })
      .catch((e) => setFail({ status: (e.response && e.response.status) || 0, message: msgOf(e, 'This onboarding link could not be opened.') }));
  }, [token]);

  const set = (k, v) => {
    setF((o) => {
      const n = { ...o, [k]: v };
      if (k === 'department' && o.department !== v && info && !(info.designations[v] || []).includes(o.designation)) n.designation = '';
      if (sameAddr && k === 'temporaryAddress') n.permanentAddress = v;
      return n;
    });
    setErrors((e) => (e[k] ? { ...e, [k]: '' } : e));
  };
  const designations = useMemo(() => (info && f.department ? info.designations[f.department] || [] : []), [info, f.department]);
  const docConf = (info && info.docs) || [];
  const docOf = (section) => docConf.filter((d) => d.section === section);

  // the same checks the server makes, per step, so the joiner fixes things where they are
  const check = (i) => {
    const e = {};
    const need = (k, m) => !String(f[k] || '').trim() && (e[k] = m);
    if (i === 0) {
      need('department', 'Pick your department.');
      need('designation', 'Pick your designation.');
    }
    if (i === 1) {
      if (String(f.name || '').trim().length < 2) e.name = 'Enter your full name.';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(f.email || '').trim())) e.email = 'Enter a valid email.';
      if (!/^(\+?91)?[6-9]\d{9}$/.test(String(f.phone || '').replace(/[\s-]/g, ''))) e.phone = 'Enter a valid 10-digit mobile number.';
      need('dateOfJoining', 'Pick your date of joining.');
      if (f.linkedin && !/^https?:\/\/([a-z0-9-]+\.)*linkedin\.com\//i.test(f.linkedin)) e.linkedin = 'Paste your LinkedIn profile link (https://www.linkedin.com/in/…).';
      if (!['Yes', 'No'].includes(f.socialFollowed)) e.socialFollowed = 'Choose Yes or No.';
    }
    if (i === 2) {
      if (!docs.aadhaar) e.doc_aadhaar = 'Upload your Aadhar.';
      if (!docs.pan) e.doc_pan = 'Upload your PAN.';
      if (String(f.temporaryAddress || '').trim().length < 5) e.temporaryAddress = 'Enter your temporary address.';
      if (String(f.permanentAddress || '').trim().length < 5) e.permanentAddress = 'Enter your permanent address.';
    }
    if (i === 3) {
      need('bankName', 'Enter the bank name.');
      need('accountHolder', 'Enter the account holder name.');
      const acct = String(f.accountNumber || '').replace(/\s/g, '');
      if (!/^\d{6,20}$/.test(acct)) e.accountNumber = 'Enter the account number (digits only).';
      else if (acctConfirm.replace(/\s/g, '') !== acct) e.accountConfirm = 'The two account numbers do not match.';
      if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(String(f.ifsc || '').trim().toUpperCase())) e.ifsc = 'Enter a valid IFSC (e.g. SBIN0001234).';
      if (!docs.bankProof) e.doc_bankProof = 'Upload the bank statement or a cancelled cheque.';
    }
    if (i === 5 && f.declaration !== 'I agree') e.declaration = f.declaration === 'I disagree' ? 'You must agree to the declaration to submit the form.' : 'Choose I agree to submit.';
    return e;
  };
  const go = (i) => {
    setStep(i);
    if (top.current) top.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const next = () => {
    const e = check(step);
    setErrors(e);
    if (Object.keys(e).length) return;
    go(Math.min(STEPS.length - 1, step + 1));
  };
  const submit = async () => {
    for (let i = 0; i < STEPS.length; i++) {
      const e = check(i);
      if (Object.keys(e).length) {
        setErrors(e);
        return go(i);
      }
    }
    setBusy(true);
    try {
      const r = await api.submit(token, { ...f, ifsc: String(f.ifsc || '').toUpperCase() });
      setDone(r.result);
      // common link: sent — the next person on this device gets a fresh form from it
      try {
        Object.keys(window.localStorage).filter((k) => k.startsWith('clc-join-') && window.localStorage.getItem(k) === token).forEach((k) => window.localStorage.removeItem(k));
      } catch (e) { /* storage blocked */ }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      const errs = (e.response && e.response.data && e.response.data.errors) || null;
      if (errs) {
        setErrors(errs);
        const first = Object.keys(errs).map((k) => STEP_OF[k]).filter((x) => x !== undefined);
        if (first.length) go(Math.min(...first));
      } else setErrors({ _form: msgOf(e, 'The form could not be submitted. Please try again.') });
    } finally {
      setBusy(false);
    }
  };

  if (fail)
    return fail.status === 409 ? (
      <Message icon={<CheckCircleOutlined />} tone="ok" title="Form already submitted" text="This onboarding form has already been submitted. HR will contact you if anything is missing." />
    ) : (
      <Message icon={<ClockCircleOutlined />} tone="warn" title="Link not available" text={fail.message} />
    );
  if (!info)
    return (
      <Shell side={<div className="jf-side-msg">Loading…</div>}>
        <div className="jf-card">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="jf-skel" style={{ height: i ? 54 : 30, marginBottom: 16, width: i ? '100%' : '50%' }} />
          ))}
        </div>
      </Shell>
    );
  if (info.state === 'Submitted' || done)
    return (
      <Message
        icon={<CheckCircleOutlined />}
        tone="ok"
        title={`Thank you${(done && done.name) || info.submittedName ? `, ${(done && done.name) || info.submittedName}` : ''}!`}
        text={
          done && done.loginMade
            ? 'Your onboarding form is submitted. Your CRM account is ready — check your email for the login details. HR will verify your documents.'
            : 'Your onboarding form is submitted. HR will check your details and documents — once HR approves, you will get an email with your login.'
        }
      />
    );

  const side = (
    <>
      <h2 className="jf-side-title">{info.title}</h2>
      <p className="jf-side-sub">{info.company}</p>
      <ol className="jf-steps">
        {STEPS.map((s, i) => (
          <li key={s.key} className={i === step ? 'cur' : i < step ? 'done' : ''}>
            <button type="button" onClick={() => i < step && go(i)} disabled={i > step}>
              <span className="n">{i < step ? <CheckOutlined /> : <s.Icon />}</span>
              <span className="t">
                <b>{s.title}</b>
                <small>{s.sub}</small>
              </span>
            </button>
          </li>
        ))}
      </ol>
      {info.expiresAt && (
        <div className="jf-exp">
          <ClockCircleOutlined /> Link valid till {new Date(info.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
        </div>
      )}
    </>
  );
  const S = STEPS[step];
  const pct = Math.round(((step + 1) / STEPS.length) * 100);
  const docBox = (c) => (
    <Upload
      key={c.key}
      conf={c}
      token={token}
      up={docs[c.key]}
      error={errors[`doc_${c.key}`]}
      disabled={busy}
      onDone={(u) => (setDocs((d) => ({ ...d, [c.key]: u })), setErrors((e) => ({ ...e, [`doc_${c.key}`]: '' })))}
      onRemove={() => api.remove(token, c.key).then(() => setDocs((d) => { const n = { ...d }; delete n[c.key]; return n; }))}
    />
  );
  const inp = (k, props = {}) => <input className={`jf-in ${errors[k] ? 'bad' : ''}`} value={f[k] || ''} onChange={(e) => set(k, e.target.value)} {...props} />;

  return (
    <Shell side={side}>
      <div ref={top} className="jf-card" key={step}>
        <div className="jf-head">
          <span className="jf-head-ic">
            <S.Icon />
          </span>
          <div>
            <small>
              Step {step + 1} of {STEPS.length}
            </small>
            <h1>{S.title}</h1>
          </div>
          <div className="jf-pct">
            <svg viewBox="0 0 36 36">
              <circle cx="18" cy="18" r="15.5" className="tr" />
              <circle cx="18" cy="18" r="15.5" className="fg" style={{ strokeDasharray: `${pct * 0.974} 100` }} />
            </svg>
            <b>{pct}%</b>
          </div>
        </div>
        <div className="jf-progress">
          <i style={{ width: `${pct}%` }} />
        </div>

        {step === 0 && (
          <div className="jf-grid1">
            <Q label="Department" required error={errors.department} icon={<ApartmentOutlined />}>
              <Select cls="jf-in" value={f.department || ''} onChange={(v) => set('department', v)} options={info.departments} placeholder="Choose" bad={!!errors.department} />
            </Q>
            <Q label="Designation" required error={errors.designation} icon={<IdcardOutlined />} help={f.department ? null : 'Pick your department first — the positions of that department show here.'}>
              <Select cls="jf-in" value={f.designation || ''} onChange={(v) => set('designation', v)} options={designations} placeholder={f.department ? 'Choose' : 'Pick the department first'} disabled={!f.department} bad={!!errors.designation} />
            </Q>
            {info.prefill && info.prefill.note && <div className="jf-note">{info.prefill.note}</div>}
          </div>
        )}

        {step === 1 && (
          <div className="jf-grid2">
            <Q label="Full Name" required error={errors.name} icon={<UserOutlined />}>
              {inp('name', { placeholder: 'As on your Aadhar', autoComplete: 'name' })}
            </Q>
            <Q label="Email" required error={errors.email} icon={<MailOutlined />}>
              {inp('email', { type: 'email', placeholder: 'you@example.com', autoComplete: 'email' })}
            </Q>
            <Q label="Mobile Number" required error={errors.phone} icon={<PhoneOutlined />}>
              {inp('phone', { inputMode: 'tel', placeholder: '10-digit mobile number', autoComplete: 'tel' })}
            </Q>
            <Q label="Date of Joining" required error={errors.dateOfJoining} icon={<CalendarOutlined />}>
              {inp('dateOfJoining', { type: 'date' })}
            </Q>
            <div className="jf-span">
              <Q label="LinkedIn Profile Link" help="For Trainer / Instructor" error={errors.linkedin} icon={<LinkedinOutlined />}>
                {inp('linkedin', { placeholder: 'https://www.linkedin.com/in/your-name' })}
              </Q>
            </div>
            <div className="jf-span">
              <Q label="Have you followed on all Social Media Channels Including LinkedIn...?" required help="Verification Required for Linkedin." error={errors.socialFollowed}>
                <div className="jf-choice">
                  {['Yes', 'No'].map((o) => (
                    <button key={o} type="button" className={f.socialFollowed === o ? 'on' : ''} onClick={() => set('socialFollowed', o)}>
                      <i />
                      {o}
                    </button>
                  ))}
                </div>
              </Q>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="jf-grid1">
            {docOf('identity')
              .filter((c) => c.key === 'aadhaar')
              .map(docBox)}
            <Q label="Temporary Address" required error={errors.temporaryAddress} icon={<HomeOutlined />}>
              <textarea className={`jf-in ${errors.temporaryAddress ? 'bad' : ''}`} rows={3} value={f.temporaryAddress || ''} onChange={(e) => set('temporaryAddress', e.target.value)} placeholder="House no., street, city, PIN" />
            </Q>
            <Q label="Permanent Address" required error={errors.permanentAddress} icon={<HomeOutlined />}>
              <label className="jf-same">
                <input
                  type="checkbox"
                  checked={sameAddr}
                  onChange={(e) => {
                    setSameAddr(e.target.checked);
                    if (e.target.checked) set('permanentAddress', f.temporaryAddress || '');
                  }}
                />
                Same as temporary address
              </label>
              <textarea className={`jf-in ${errors.permanentAddress ? 'bad' : ''}`} rows={3} value={f.permanentAddress || ''} onChange={(e) => (setSameAddr(false), set('permanentAddress', e.target.value))} placeholder="House no., street, city, PIN" />
            </Q>
            {docOf('identity')
              .filter((c) => c.key === 'pan')
              .map(docBox)}
          </div>
        )}

        {step === 3 && (
          <div className="jf-grid2">
            <Q label="Bank Name" required error={errors.bankName} icon={<BankOutlined />}>
              {inp('bankName', { placeholder: 'e.g. State Bank of India' })}
            </Q>
            <Q label="A/C Holder Name" required error={errors.accountHolder} icon={<UserOutlined />}>
              {inp('accountHolder', { placeholder: 'Name as in the bank' })}
            </Q>
            <Q label="Account Number" required error={errors.accountNumber} icon={<LockOutlined />}>
              {inp('accountNumber', { inputMode: 'numeric', placeholder: 'Account number', autoComplete: 'off' })}
            </Q>
            <Q label="Confirm Account Number" required error={errors.accountConfirm}>
              <input className={`jf-in ${errors.accountConfirm ? 'bad' : ''}`} value={acctConfirm} onChange={(e) => (setAcctConfirm(e.target.value), setErrors((x) => ({ ...x, accountConfirm: '' })))} inputMode="numeric" placeholder="Type it again" autoComplete="off" onPaste={(e) => e.preventDefault()} />
            </Q>
            <Q label="IFSC Number" required error={errors.ifsc} icon={<SafetyCertificateOutlined />}>
              {inp('ifsc', { placeholder: 'e.g. SBIN0001234', style: { textTransform: 'uppercase' }, maxLength: 11 })}
            </Q>
            <div className="jf-span">{docOf('bank').map(docBox)}</div>
          </div>
        )}

        {step === 4 && (
          <>
            <div className="jf-info">
              <FileProtectOutlined /> Applicable only for full time employees — skip these if you are a freelancer.
            </div>
            <div className="jf-docgrid">{docOf('docs').map(docBox)}</div>
          </>
        )}

        {step === 5 && (
          <>
            <div className="jf-review">
              {[
                ['Department & role', 0, [['Department', f.department], ['Designation', f.designation]]],
                ['Personal details', 1, [['Full Name', f.name], ['Email', f.email], ['Mobile Number', f.phone], ['Date of Joining', f.dateOfJoining && new Date(f.dateOfJoining).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })], ['LinkedIn', f.linkedin || '—'], ['Followed on social media', f.socialFollowed]]],
                ['Identity & address', 2, [['Temporary Address', f.temporaryAddress], ['Permanent Address', f.permanentAddress]]],
                ['Bank details', 3, [['Bank Name', f.bankName], ['A/C Holder Name', f.accountHolder], ['Account Number', f.accountNumber ? `•••• ${String(f.accountNumber).slice(-4)}` : ''], ['IFSC Number', String(f.ifsc || '').toUpperCase()]]],
              ].map(([t, i, rows]) => (
                <section key={t}>
                  <header>
                    <b>{t}</b>
                    <button type="button" onClick={() => go(i)}>
                      Edit
                    </button>
                  </header>
                  <dl>
                    {rows.map(([k, v]) => (
                      <React.Fragment key={k}>
                        <dt>{k}</dt>
                        <dd>{v || '—'}</dd>
                      </React.Fragment>
                    ))}
                  </dl>
                </section>
              ))}
              <section className="wide">
                <header>
                  <b>Documents</b>
                  <button type="button" onClick={() => go(4)}>
                    Edit
                  </button>
                </header>
                <div className="jf-chips">
                  {docConf.map((c) => (
                    <span key={c.key} className={docs[c.key] ? 'ok' : c.required ? 'bad' : ''} title={c.label}>
                      {docs[c.key] ? <CheckCircleOutlined /> : <ExclamationCircleOutlined />} {c.label.length > 42 ? `${c.label.slice(0, 40)}…` : c.label}
                    </span>
                  ))}
                </div>
              </section>
            </div>
            <Q label="Declaration" required help="I hereby declare that the information provided in this application is true and complete to the best of my knowledge and belief." error={errors.declaration}>
              <div className="jf-choice">
                {['I agree', 'I disagree'].map((o) => (
                  <button key={o} type="button" className={f.declaration === o ? 'on' : ''} onClick={() => set('declaration', o)}>
                    <i className="sq" />
                    {o}
                  </button>
                ))}
              </div>
            </Q>
          </>
        )}

        {errors._form && (
          <div className="jf-formerr">
            <ExclamationCircleOutlined /> {errors._form}
          </div>
        )}
        <div className="jf-foot">
          <button type="button" className="jf-btn ghost" onClick={() => go(step - 1)} disabled={step === 0 || busy}>
            <ArrowLeftOutlined /> Back
          </button>
          {step < STEPS.length - 1 ? (
            <button type="button" className="jf-btn pri" onClick={next}>
              Next <ArrowRightOutlined />
            </button>
          ) : (
            <button type="button" className="jf-btn pri" onClick={submit} disabled={busy}>
              {busy ? <LoadingOutlined /> : <CheckCircleOutlined />} {busy ? 'Submitting…' : 'Submit form'}
            </button>
          )}
        </div>
      </div>
    </Shell>
  );
}
