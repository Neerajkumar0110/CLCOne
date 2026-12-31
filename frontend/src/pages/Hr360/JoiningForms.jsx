// HRMS › People › Joining forms (2026-12-28): the CLC Employee Onboarding Form.
// HR makes a link per joiner and shares it; the joiner fills /join/:token; the
// submission becomes the employee record, the CRM login and the HR documents, and
// the department head + HR get an email (backend services/hr360/joinForm.js).
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  PlusOutlined, LinkOutlined, CopyOutlined, WhatsAppOutlined, MailOutlined, SendOutlined, FormOutlined, UserAddOutlined, CheckCircleOutlined,
  ClockCircleOutlined, EyeOutlined, FileProtectOutlined, SafetyCertificateOutlined, KeyOutlined, BankOutlined, HomeOutlined, IdcardOutlined,
  SearchOutlined, ReloadOutlined, ExclamationCircleOutlined, FilePdfOutlined, TeamOutlined, ArrowRightOutlined, MailTwoTone,
} from '@ant-design/icons';
import { API_BASE_URL } from '@/config/serverApiConfig';
import storePersist from '@/redux/storePersist';
import { TopBar } from './ModuleScreen';
import { api, Avatar, Drawer, Field, In, Pill, Select, Toasts, toast, fmtDate, RowMenu } from './ui';
import './joining.css';

const STATE_TONE = { Sent: 'blue', Opened: 'amber', Submitted: 'purple', Approved: 'green', Rejected: 'red', Expired: 'grey', Cancelled: 'red' };
const STATE_LABEL = { Sent: 'Link sent', Opened: 'Filling', Submitted: 'Approval pending', Approved: 'Approved', Rejected: 'Rejected', Expired: 'Expired', Cancelled: 'Cancelled' };
const fileUrl = (id, key) => `${API_BASE_URL}hr360/join/${id}/file/${key}`;
const openFile = async (id, key) => {
  const w = window.open('', '_blank');
  try {
    const r = await fetch(fileUrl(id, key), { headers: authHeader(), credentials: 'include' });
    if (!r.ok) throw new Error('x');
    const u = URL.createObjectURL(await r.blob());
    if (w) w.location.href = u;
    else window.location.href = u;
    setTimeout(() => URL.revokeObjectURL(u), 60000);
  } catch (e) {
    if (w) w.close();
    toast('Could not open the file', true);
  }
};
const TABS = [
  ['all', 'All'],
  ['Submitted', 'Approval pending'],
  ['waiting', 'Waiting for joiner'],
  ['Approved', 'Approved'],
  ['closed', 'Rejected / expired'],
];
const authHeader = () => {
  const a = storePersist.get('auth');
  return a && a.current && a.current.token ? { Authorization: `Bearer ${a.current.token}` } : {};
};
const waLink = (r) => {
  const text = `Hi${r.name ? ` ${r.name}` : ''}, welcome to Career Lab Consulting! Please fill your onboarding form here: ${r.link}`;
  const ph = String(r.phone || '').replace(/\D/g, '');
  return `https://wa.me/${ph.length === 10 ? `91${ph}` : ph}?text=${encodeURIComponent(text)}`;
};
const copy = async (text) => {
  try {
    await navigator.clipboard.writeText(text);
    toast('Link copied');
  } catch (e) {
    window.prompt('Copy the link', text);
  }
};

// ------------------------------------------------------------------ how it works
function Flow() {
  const steps = [
    [LinkOutlined, 'HR shares the link', 'One link per joiner — copy, WhatsApp or email'],
    [FormOutlined, 'Joiner fills the form', 'Same questions as the Google Form + documents'],
    [SafetyCertificateOutlined, 'HR checks & approves', 'Details + every document right here — approve or reject'],
    [UserAddOutlined, 'User made + department emailed', 'Login in User Management (top of the list), employee record, documents; department head mailed'],
  ];
  return (
    <div className="h3-card h3-card-pad jn-flow">
      <div className="h3-card-title">How onboarding works</div>
      <div className="h3-card-sub">From the link HR shares to a ready employee — nothing typed twice</div>
      <ol>
        {steps.map(([Ic, t, s], i) => (
          <li key={t} style={{ animationDelay: `${i * 0.07}s` }}>
            <span className="ic">
              <Ic />
            </span>
            <b>
              <em>{i + 1}</em> {t}
            </b>
            <small>{s}</small>
            {i < steps.length - 1 && <i className="ar"><ArrowRightOutlined /></i>}
          </li>
        ))}
      </ol>
    </div>
  );
}

// ------------------------------------------------------------------ new link
// quick (user ask 2026-12-31): "ek aisa bhi dena hai jisme link copy karke share kar sake only" —
// no details asked: the link is made at once (7 days, no email), copied, ready for WhatsApp
function NewLink({ meta, onClose, onMade, quick = false }) {
  const [f, setF] = useState({ days: '7', sendEmail: !quick });
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState(null);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState('');
  const set = (k, v) => setF((o) => ({ ...o, [k]: v, ...(k === 'department' ? { designation: '' } : {}) }));
  const make = async (body) => {
    setErr('');
    const b = body || f;
    if (b.sendEmail && !b.email) return setErr('Enter the joiner’s email to send the link — or untick “Email the link”.');
    setBusy(true);
    const r = await api.joinCreate({ ...b, days: Number(b.days) });
    setBusy(false);
    if (!r || !r.success) return setErr((r && r.message) || 'Could not make the link.');
    setMade(r.result);
    onMade();
    if (quick && r.result && r.result.link) {
      try {
        await navigator.clipboard.writeText(r.result.link);
        setCopied(true);
      } catch (e) {
        setCopied(false);
      }
    }
  };
  // the common link: ONE link for any number of joiners (30 days) — the running one comes back if it exists
  const makeQuick = () => make({ days: '30', sendEmail: false, multi: true });
  useEffect(() => {
    if (quick) makeQuick();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Drawer
      title={quick ? 'Common link — share with everyone' : made ? 'Link ready to share' : 'New onboarding link'}
      sub={quick ? 'One link for any number of joiners — post it in a group, WhatsApp or email. Everyone who opens it gets their own form; each one comes to you for approval.' : made ? 'Send it to the joiner — it works once and expires on its own' : 'One link per joiner. Everything here is optional — the joiner fills the rest.'}
      narrow
      onClose={onClose}
      footer={
        made ? (
          <>
            {!quick && (
              <button type="button" className="h3-btn" disabled={busy} onClick={() => (setMade(null), setF({ days: '7', sendEmail: true }))}>
                <PlusOutlined /> Another link
              </button>
            )}
            <button type="button" className="h3-btn pri" onClick={onClose}>
              Done
            </button>
          </>
        ) : (
          <>
            <button type="button" className="h3-btn" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="h3-btn pri" onClick={make} disabled={busy}>
              <LinkOutlined /> {busy ? 'Making…' : 'Make link'}
            </button>
          </>
        )
      }
    >
      {quick && !made ? (
        <div className="jn-made">
          {err ? (
            <>
              <div className="h3-note bad" style={{ marginBottom: 14 }}>{err}</div>
              <button type="button" className="h3-btn pri" onClick={makeQuick} disabled={busy}><LinkOutlined /> Try again</button>
            </>
          ) : (
            <>
              <div className="h3-skel" style={{ height: 56, width: 56, borderRadius: 18, margin: '0 auto 12px' }} />
              <p>Making the link…</p>
            </>
          )}
        </div>
      ) : made ? (
        <div className="jn-made">
          <span className="jn-made-ic">
            <CheckCircleOutlined />
          </span>
          <h4>{quick ? 'Common onboarding link' : made.name ? `${made.name}’s onboarding link` : 'Onboarding link'}</h4>
          {quick && <p>{made.forms ? `${made.forms} form${made.forms > 1 ? 's' : ''} came in through this link so far` : 'Works for everyone — share it as many times as you like'}</p>}
          {quick && <p className="jn-copied">{copied ? '✓ Copied — paste it anywhere' : 'Press Copy to take the link'}</p>}
          <p>
            Valid till {fmtDate(made.expiresAt)}
            {made.mails && made.mails.some((m) => m.kind === 'invite' && m.ok) ? ` · emailed to ${made.email}` : ''}
          </p>
          <div className="jn-linkbox">
            <LinkOutlined />
            <input readOnly value={made.link} onFocus={(e) => e.target.select()} />
            <button type="button" className="h3-btn sm" onClick={() => (copy(made.link), setCopied(true))}>
              <CopyOutlined /> Copy
            </button>
          </div>
          <div className="jn-share">
            <a className="wa" href={waLink(made)} target="_blank" rel="noreferrer">
              <WhatsAppOutlined /> WhatsApp
            </a>
            <a className="op" href={made.link} target="_blank" rel="noreferrer">
              <EyeOutlined /> Open form
            </a>
          </div>
        </div>
      ) : (
        <>
          {err && <div className="h3-note bad" style={{ marginBottom: 14 }}>{err}</div>}
          <div className="h3-grid2" style={{ gap: '0 16px' }}>
            <Field label="Joiner name">
              <In value={f.name || ''} onChange={(v) => set('name', v)} placeholder="Full name" />
            </Field>
            <Field label="Mobile number">
              <In value={f.phone || ''} onChange={(v) => set('phone', v)} placeholder="For WhatsApp" />
            </Field>
            <Field label="Email">
              <In value={f.email || ''} onChange={(v) => set('email', v)} placeholder="joiner@example.com" />
            </Field>
            <Field label="Link valid for">
              <Select value={f.days} onChange={(v) => set('days', v || '7')} options={[['3', '3 days'], ['7', '7 days'], ['14', '14 days'], ['30', '30 days']].map(([value, label]) => ({ value, label }))} clearable={false} />
            </Field>
            <Field label="Department">
              <Select value={f.department || ''} onChange={(v) => set('department', v)} options={meta.departments} placeholder="Joiner picks" />
            </Field>
            <Field label="Designation">
              <Select value={f.designation || ''} onChange={(v) => set('designation', v)} options={f.department ? meta.designations[f.department] || [] : []} placeholder={f.department ? 'Joiner picks' : 'Pick a department first'} disabled={!f.department} />
            </Field>
          </div>
          <Field label="Note for the joiner">
            <In value={f.note || ''} onChange={(v) => set('note', v)} placeholder="e.g. Report at Noida office, 10 am" />
          </Field>
          <label className="jn-toggle">
            <input type="checkbox" checked={!!f.sendEmail} onChange={(e) => set('sendEmail', e.target.checked)} />
            <span className="sw" />
            <span>
              <b>Email the link to the joiner</b>
              <small>A designed email with the button to the form</small>
            </span>
          </label>
        </>
      )}
    </Drawer>
  );
}

// ------------------------------------------------------------------ document thumbnail (authed)
function DocThumb({ d, formId }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!d.fileId || !/^image\//.test(d.mime || '')) return undefined;
    let u = '';
    let live = true;
    fetch(fileUrl(formId, d.key), { headers: authHeader(), credentials: 'include' })
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => {
        if (b && live) {
          u = URL.createObjectURL(b);
          setUrl(u);
        }
      })
      .catch(() => {});
    return () => {
      live = false;
      if (u) URL.revokeObjectURL(u);
    };
  }, [d.fileId, d.mime, d.key, formId]);
  if (url) return <img src={url} alt="" />;
  return d.uploaded ? <FilePdfOutlined /> : <ExclamationCircleOutlined />;
}

// ------------------------------------------------------------------ submission detail
function Detail({ id, meta, ctx, onClose, onChanged }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [role, setRole] = useState('');
  const [subRole, setSubRole] = useState('');
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const navigate = useNavigate();
  const load = useCallback(() => {
    api.joinDetail(id).then((r) => {
      if (!r || !r.success) return setErr((r && r.message) || 'Could not open the form.');
      setD(r.result);
      const sg = r.result.suggested;
      if (sg && sg.role) (setRole(sg.role), setSubRole(sg.subRole || ''));
      return undefined;
    });
  }, [id]);
  const approve = async () => {
    const sg = (d && d.suggested) || {};
    if (!role && !sg.lms) return toast('Pick the CRM role first', true);
    setBusy(true);
    const r = await api.joinApprove(id, role ? { role, subRole } : {});
    setBusy(false);
    if (r && r.success) {
      toast(r.result.adminId ? 'Approved — the user is made' : 'Approved');
      setD(r.result);
      onChanged();
    }
  };
  const doReject = async () => {
    if (!reason.trim()) return toast('Write why it is rejected', true);
    setBusy(true);
    const r = await api.joinReject(id, { reason });
    setBusy(false);
    if (r && r.success) {
      toast('Rejected');
      setRejecting(false);
      load();
      onChanged();
    }
  };
  useEffect(load, [load]);
  const setDoc = async (doc, status) => {
    const r = await api.documentStatus(doc.hrDocId, status);
    if (r && r.success) {
      toast(`${doc.label.slice(0, 40)} — ${status.toLowerCase()}`);
      load();
    }
  };
  const giveLogin = async () => {
    if (!role) return toast('Pick the role first', true);
    setBusy(true);
    const r = await api.joinRole(id, { role, subRole });
    setBusy(false);
    if (r && r.success) {
      toast('Login made — welcome email sent');
      load();
      onChanged();
    }
  };
  const x = (d && d.data) || {};
  const sec = (Icon, title, rows) => (
    <section className="jn-sec">
      <header>
        <span>
          <Icon />
        </span>
        <b>{title}</b>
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
  );
  const subs = (meta.subRoles && meta.subRoles[role]) || null; // used by "Login to give"
  return (
    <Drawer
      title="Onboarding form"
      sub={d ? (d.submittedAt ? `Submitted ${fmtDate(d.submittedAt)}${d.approvedAt ? ` · approved by ${d.approvedBy} ${fmtDate(d.approvedAt)}` : ''}` : `Link sent ${fmtDate(d.created)} by ${d.createdBy || 'HR'}`) : 'Loading…'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="h3-btn" onClick={onClose}>
            Close
          </button>
          {d && d.adminId && (
            <button type="button" className="h3-btn" onClick={() => navigate('/user-management')}>
              <TeamOutlined /> User Management
            </button>
          )}
          {d && d.personKey && (
            <button type="button" className="h3-btn pri" onClick={() => (onClose(), ctx.open('profile', { personKey: d.personKey }))}>
              <IdcardOutlined /> Open 360° profile
            </button>
          )}
        </>
      }
    >
      {err && <div className="h3-note bad">{err}</div>}
      {!d && !err && <div className="h3-skel" style={{ height: 120 }} />}
      {d && (
        <>
          <div className="h3-hero">
            <Avatar name={d.name || '?'} />
            <div>
              <h4>{d.name || 'Not filled yet'}</h4>
              <p>{[d.designation, d.department, d.email].filter(Boolean).join('  ·  ') || 'Waiting for the joiner'}</p>
            </div>
            <Pill tone={STATE_TONE[d.state]}>{STATE_LABEL[d.state]}</Pill>
          </div>

          {d.state === 'Submitted' && (
            <div className="jn-approve">
              <div className="hd">
                <span className="ic">
                  <SafetyCertificateOutlined />
                </span>
                <div>
                  <b>Approve {d.name}</b>
                  <small>
                    Check the details and documents below. On approve: CRM user (shows first in User Management), employee record, documents in HRMS, and an email to the department head + the joiner.
                  </small>
                </div>
              </div>
              {d.suggested && d.suggested.lms && !role && <div className="h3-note" style={{ margin: '10px 0 0' }}>{d.suggested.why} You can still pick a CRM role.</div>}
              {d.suggested && !d.suggested.role && !d.suggested.lms && <div className="h3-note" style={{ margin: '10px 0 0' }}>{d.suggested.why} Pick the CRM role.</div>}
              {rejecting ? (
                <div className="jn-reject">
                  <In value={reason} onChange={setReason} placeholder="Why is it rejected? (e.g. PAN photo not clear — fill again)" />
                  <button type="button" className="h3-btn" onClick={() => setRejecting(false)}>
                    Back
                  </button>
                  <button type="button" className="h3-btn danger" onClick={doReject} disabled={busy}>
                    Reject form
                  </button>
                </div>
              ) : (
                <div className="jn-role">
                  <Select value={role} onChange={(v) => (setRole(v), setSubRole(''))} options={meta.assignable} placeholder="CRM role" />
                  {(meta.subRoles && meta.subRoles[role]) ? <Select value={subRole} onChange={setSubRole} options={meta.subRoles[role]} placeholder="Position" /> : <span />}
                  <button type="button" className="h3-btn danger" onClick={() => setRejecting(true)}>
                    Reject
                  </button>
                  <button type="button" className="h3-btn pri" onClick={approve} disabled={busy}>
                    <CheckCircleOutlined /> {busy ? 'Approving…' : 'Approve & make user'}
                  </button>
                </div>
              )}
            </div>
          )}

          {d.state === 'Rejected' && (
            <div className="jn-login todo">
              <span className="ic">
                <ExclamationCircleOutlined />
              </span>
              <div>
                <b>Rejected by {d.rejectedBy || 'HR'} · {fmtDate(d.rejectedAt)}</b>
                <small>{d.rejectReason}</small>
              </div>
            </div>
          )}

          {d.state === 'Approved' && (
            <div className={`jn-login ${d.adminId ? 'ok' : 'todo'}`}>
              <span className="ic">{d.adminId ? <KeyOutlined /> : <ExclamationCircleOutlined />}</span>
              {d.adminId ? (
                <div>
                  <b>User made — in User Management</b>
                  <small>
                    {d.crmRole}
                    {d.crmSubRole ? ` · ${d.crmSubRole}` : ''} · signs in with an email code (OTP)
                  </small>
                </div>
              ) : (
                <div className="grow">
                  <b>Login to give</b>
                  <small>{d.roleNote || 'Pick the CRM role for this joiner.'}</small>
                  <div className="jn-role">
                    <Select value={role} onChange={(v) => (setRole(v), setSubRole(''))} options={meta.assignable} placeholder="CRM role" />
                    {subs && <Select value={subRole} onChange={setSubRole} options={subs} placeholder="Position" />}
                    <button type="button" className="h3-btn pri" onClick={giveLogin} disabled={busy}>
                      <KeyOutlined /> {busy ? 'Making…' : 'Make login'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {!['Submitted', 'Approved', 'Rejected'].includes(d.state) ? (
            <div className="jn-wait">
              <ClockCircleOutlined />
              <div>
                <b>{d.state === 'Opened' ? 'The joiner opened the form' : d.state === 'Sent' ? 'Not opened yet' : `Link ${d.state.toLowerCase()}`}</b>
                <small>
                  {d.docs.filter((z) => z.uploaded).length} of {meta.docs.length} documents uploaded so far · valid till {fmtDate(d.expiresAt)}
                </small>
              </div>
              <button type="button" className="h3-btn sm" onClick={() => copy(d.link)}>
                <CopyOutlined /> Copy link
              </button>
            </div>
          ) : (
            <div className="jn-secs">
              {sec(TeamOutlined, 'Department & role', [
                ['Department', x.department],
                ['Designation', x.designation],
                ['Date of joining', fmtDate(x.dateOfJoining)],
              ])}
              {sec(IdcardOutlined, 'Personal', [
                ['Full name', x.name],
                ['Email', x.email],
                ['Mobile', x.phone],
                ['LinkedIn', x.linkedin ? <a href={x.linkedin} target="_blank" rel="noreferrer">Open profile</a> : ''],
                ['Followed on social media', x.socialFollowed],
              ])}
              {sec(HomeOutlined, 'Address', [
                ['Temporary', x.temporaryAddress],
                ['Permanent', x.permanentAddress],
              ])}
              {sec(BankOutlined, 'Bank', [
                ['Bank', x.bankName],
                ['A/C holder', x.accountHolder],
                ['Account number', x.accountNumber],
                ['IFSC', x.ifsc],
              ])}
            </div>
          )}

          <div className="jn-docs-h">
            <FileProtectOutlined /> Documents <em>{d.docs.filter((z) => z.uploaded).length} / {meta.docs.length}</em>
          </div>
          <div className="jn-docs">
            {d.docs.map((doc) => (
              <div key={doc.key} className={`jn-doc ${doc.uploaded ? '' : 'miss'}`}>
                <button type="button" className="th" onClick={() => doc.uploaded && openFile(id, doc.key)} disabled={!doc.uploaded} title={doc.uploaded ? 'Open' : ''}>
                  <DocThumb d={doc} formId={id} />
                </button>
                <div className="tx">
                  <b title={doc.label}>{doc.label}</b>
                  <small>{doc.uploaded ? doc.name : doc.required ? 'Required — not uploaded' : 'Not given (optional)'}</small>
                  <span className="st">
                    <Pill tone={doc.status === 'Verified' ? 'green' : doc.status === 'Rejected' ? 'red' : doc.uploaded ? 'blue' : 'grey'}>{doc.status}</Pill>
                  </span>
                </div>
                {doc.uploaded && (
                  <div className="ac">
                    <button type="button" className="h3-btn sm" onClick={() => openFile(id, doc.key)} title="Open">
                      <EyeOutlined />
                    </button>
                    {doc.hrDocId && doc.status !== 'Verified' && (
                      <button type="button" className="h3-btn sm ok" onClick={() => setDoc(doc, 'Verified')}>
                        <SafetyCertificateOutlined /> Verify
                      </button>
                    )}
                    {doc.hrDocId && doc.status !== 'Rejected' && (
                      <button type="button" className="h3-btn sm danger" onClick={() => setDoc(doc, 'Rejected')}>
                        Reject
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>

          {d.mails && d.mails.length > 0 && (
            <>
              <div className="jn-docs-h">
                <MailTwoTone twoToneColor="#5046e5" /> Emails
              </div>
              <ul className="jn-mails">
                {d.mails.map((m, i) => (
                  <li key={i} className={m.ok ? 'ok' : 'bad'}>
                    <b>{{ invite: 'Form link', welcome: 'Login details', received: 'Form received', department: 'New joiner (department / HR)' }[m.kind] || m.kind}</b>
                    <span>{m.to}</span>
                    <small>{m.ok ? 'Sent' : 'Not sent'} · {fmtDate(m.at)}</small>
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
export default function JoiningForms({ ctx, switcher }) {
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('all');
  const [q, setQ] = useState('');
  const [modal, setModal] = useState(null);
  const loc = useLocation();
  const navigate = useNavigate();
  const load = useCallback(() => {
    api.joinList().then((r) => setData(r && r.success ? r.result : { error: (r && r.message) || 'Could not load the joining forms.' }));
  }, []);
  useEffect(load, [load, ctx.reloadKey]);
  useEffect(() => {
    const id = new URLSearchParams(loc.search).get('open');
    if (id && /^[a-f0-9]{24}$/i.test(id)) setModal({ kind: 'detail', id });
  }, [loc.search]);
  const closeModal = () => {
    setModal(null);
    if (new URLSearchParams(window.location.search).has('open')) navigate({ search: '' }, { replace: true });
  };

  const rows = useMemo(() => {
    const all = (data && data.rows) || [];
    const t = all.filter((r) => (tab === 'all' ? true : tab === 'waiting' ? ['Sent', 'Opened'].includes(r.state) : tab === 'closed' ? ['Rejected', 'Expired', 'Cancelled'].includes(r.state) : r.state === tab));
    const s = q.trim().toLowerCase();
    return s ? t.filter((r) => `${r.name} ${r.email} ${r.phone} ${r.department} ${r.designation}`.toLowerCase().includes(s)) : t;
  }, [data, tab, q]);
  const c = (data && data.counts) || {};
  const tabCount = { all: c.all, waiting: (c.Sent || 0) + (c.Opened || 0), Submitted: c.Submitted, Approved: c.Approved, closed: (c.Rejected || 0) + (c.Expired || 0) + (c.Cancelled || 0) };
  const act = async (fn, okMsg) => {
    const r = await fn();
    if (r && r.success) {
      toast(okMsg);
      load();
    }
  };
  const kpis = [
    ['Links shared', c.all, LinkOutlined, ['#EEEDFF', '#5046E5'], 'all'],
    ['Waiting for joiner', tabCount.waiting, ClockCircleOutlined, ['#FFF1DA', '#A35E0B'], 'waiting'],
    ['Approval pending', c.Submitted, SafetyCertificateOutlined, ['#F1EBFF', '#6D3FE0'], 'Submitted'],
    ['Approved · users made', c.Approved, CheckCircleOutlined, ['#E6F6EF', '#087E66'], 'Approved'],
  ];

  return (
    <div className="h3">
      <Toasts />
      <TopBar crumb="TALENT ACQUISITION" people={ctx.opts ? ctx.opts.people : []} />
      {switcher}
      <div className="h3-head">
        <div>
          <div className="h3-eyebrow">Talent acquisition</div>
          <h1 className="h3-title">Onboarding & probation</h1>
          <p className="h3-sub">Share the CLC Employee Onboarding Form, check what the joiner sends, approve — the user is made in User Management</p>
        </div>
        <div className="h3-actions">
          <button type="button" className="h3-btn" onClick={load}>
            <ReloadOutlined /> Refresh
          </button>
          <button type="button" className="h3-btn jn-quick" onClick={() => setModal({ kind: 'quick' })} disabled={!data || data.error} title="One link for everyone — copy it and share it with any number of joiners">
            <CopyOutlined /> Common link
          </button>
          <button type="button" className="h3-btn pri" onClick={() => setModal({ kind: 'new' })} disabled={!data || data.error}>
            <PlusOutlined /> New onboarding link
          </button>
        </div>
      </div>

      <div className="h3-kpis">
        {kpis.map(([label, v, Ic, [bg, fg], t]) => (
          <button key={label} type="button" className="h3-kpi" onClick={() => setTab(t)}>
            <div className="h3-kpi-label">{label}</div>
            <span className="h3-kpi-icon" style={{ background: bg, color: fg }}>
              <Ic />
            </span>
            {data ? <div className="h3-kpi-val">{v || 0}</div> : <div className="h3-skel" style={{ height: 30, width: 70, marginTop: 14 }} />}
            <div className="h3-kpi-foot">{tab === t ? 'Showing below' : 'Click to show'}</div>
          </button>
        ))}
      </div>

      <Flow />

      <div className="h3-rec">
        <div className="h3-rec-head">
          <div>
            <div className="h3-card-title">Onboarding links</div>
            <div className="h3-card-sub">
              {rows.length} shown · a link works once and expires on its own
            </div>
          </div>
        </div>
        <div className="h3-tabs">
          {TABS.map(([k, l]) => (
            <button key={k} type="button" className={`h3-tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>
              {l}
              <em>{tabCount[k] || 0}</em>
            </button>
          ))}
        </div>
        <div className="h3-tools">
          <label className="h3-search">
            <SearchOutlined />
            <input placeholder="Search name, email, department…" value={q} onChange={(e) => setQ(e.target.value)} />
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
          <div className="h3-empty jn-empty">
            <b>{(data.rows || []).length ? 'Nothing in this view' : 'No onboarding links yet'}</b>
            {(data.rows || []).length ? 'Try another tab or search.' : 'Make the first link and share it with your new joiner on WhatsApp or email.'}
            {!(data.rows || []).length && (
              <div style={{ marginTop: 14 }}>
                <button type="button" className="h3-btn pri" onClick={() => setModal({ kind: 'new' })}>
                  <PlusOutlined /> New onboarding link
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="h3-tablewrap">
            <table className="h3-table">
              <thead>
                <tr>
                  <th>Joiner</th>
                  <th>Department · designation</th>
                  <th>Status</th>
                  <th>Documents</th>
                  <th>CRM login</th>
                  <th>Sent</th>
                  <th className="more">Share</th>
                  <th className="more" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="click" onClick={() => setModal({ kind: 'detail', id: r.id })}>
                    <td>
                      <span className="h3-person">
                        <Avatar name={r.multi ? 'Common link' : r.name || '?'} />
                        <span>
                          <b>
                            {r.multi ? `Common link · ${r.forms || 0} form${r.forms === 1 ? '' : 's'}` : r.name || 'Not filled yet'}
                            {r.viaCommon && <span className="jn-src jn-common" title="Filled through the common link">Common link</span>}
                            {r.source === 'Interview' && (
                              <a className="jn-src" href={`/hr/talent-acquisition/interviews?open=${r.interviewId}`} onClick={(e) => e.stopPropagation()} title="Sent after the interview selection — open the interview">
                                From interview
                              </a>
                            )}
                          </b>
                          <small>{r.email || r.phone || 'No contact given'}</small>
                        </span>
                      </span>
                    </td>
                    <td>
                      <span className="jn-dd">
                        <b>{r.designation || '—'}</b>
                        <small>{r.department || 'Joiner picks'}</small>
                      </span>
                    </td>
                    <td>
                      <Pill tone={STATE_TONE[r.state]}>{STATE_LABEL[r.state]}</Pill>
                    </td>
                    <td>
                      <span className="jn-docbar" title={`${r.docs} uploaded`}>
                        <i style={{ width: `${Math.min(100, (r.docs / 12) * 100)}%` }} />
                      </span>
                      <small className="jn-muted">{r.docs} / 12</small>
                    </td>
                    <td onClick={(e) => r.pending && e.stopPropagation()}>
                      {r.adminId ? (
                        <span className="jn-role-chip">{r.crmRole}</span>
                      ) : r.pending ? (
                        <button type="button" className="h3-btn sm pri" onClick={() => setModal({ kind: 'detail', id: r.id })}>
                          <SafetyCertificateOutlined /> Review & approve
                        </button>
                      ) : r.needsRole ? (
                        <span className="jn-role-chip todo">To give</span>
                      ) : (
                        <span className="jn-muted">—</span>
                      )}
                    </td>
                    <td className="muted">
                      {fmtDate(r.created)}
                      <small className="jn-muted" style={{ display: 'block' }}>
                        {r.createdBy}
                      </small>
                    </td>
                    <td className="more" onClick={(e) => e.stopPropagation()}>
                      {['Sent', 'Opened'].includes(r.state) && (
                        <span className="jn-share-mini">
                          <button type="button" title="Copy link" onClick={() => copy(r.link)}>
                            <CopyOutlined />
                          </button>
                          <a title="WhatsApp" href={waLink(r)} target="_blank" rel="noreferrer" className="wa">
                            <WhatsAppOutlined />
                          </a>
                        </span>
                      )}
                    </td>
                    <td className="more" onClick={(e) => e.stopPropagation()}>
                      <RowMenu
                        items={[
                          { label: 'Open', onClick: () => setModal({ kind: 'detail', id: r.id }) },
                          ...(['Sent', 'Opened', 'Expired', 'Cancelled'].includes(r.state) ? [{ label: 'Copy link', onClick: () => copy(r.link) }] : []),
                          ...(['Sent', 'Opened', 'Expired', 'Cancelled'].includes(r.state) ? [{ label: r.state === 'Expired' || r.state === 'Cancelled' ? 'Renew link (7 days)' : 'Extend by 7 days', onClick: () => act(() => api.joinResend(r.id, { days: 7 }), 'Link renewed') }] : []),
                          ...(['Sent', 'Opened', 'Expired', 'Cancelled'].includes(r.state) && r.email ? [{ label: 'Email the link again', onClick: () => act(() => api.joinResend(r.id, { days: 7, sendEmail: true }), 'Link emailed') }] : []),
                          ...(['Sent', 'Opened'].includes(r.state) ? [{ label: 'Cancel link', danger: true, onClick: () => act(() => api.joinCancel(r.id), 'Link cancelled') }] : []),
                          ...(!['Submitted', 'Approved'].includes(r.state) ? [{ label: 'Delete', danger: true, onClick: () => window.confirm('Delete this link and its uploads?') && act(() => api.joinDelete(r.id), 'Deleted') }] : []),
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modal && modal.kind === 'new' && data && <NewLink meta={data} onClose={closeModal} onMade={load} />}
      {modal && modal.kind === 'quick' && data && <NewLink quick meta={data} onClose={closeModal} onMade={load} />}
      {modal && modal.kind === 'detail' && data && <Detail id={modal.id} meta={data} ctx={ctx} onClose={closeModal} onChanged={load} />}
    </div>
  );
}
