// FranchiseX (owner / management) — every FranchiseX website form and every
// registered account, from the "FranchiseX" database.
//   API: GET /franchisex/summary, GET /franchisex/:kind?…, PATCH /franchisex/:kind/:id,
//        GET /franchisex/users/:id/profile   (backend routes/appRoutes/franchisex/franchisexApi.js)
// Tabs are in the URL (?tab=…), rows open a modal with the full record / profile.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Modal, message } from 'antd';
import {
  AppstoreOutlined,
  BankOutlined,
  CalendarOutlined,
  CheckOutlined,
  CopyOutlined,
  EnvironmentOutlined,
  FundOutlined,
  LinkOutlined,
  LockOutlined,
  MailOutlined,
  MessageOutlined,
  PhoneOutlined,
  ReloadOutlined,
  RightOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  ShopOutlined,
  SolutionOutlined,
  TagsOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import request from '@/request/request';
import './fxOwner.css';

// ── config ───────────────────────────────────────────────────────────────────
const ACCOUNT_TABS = [
  { key: 'franchisor', label: 'Franchisor', Icon: BankOutlined, color: '#7c3aed', grad: 'linear-gradient(120deg,#3b0a78,#7c3aed)' },
  { key: 'franchisee', label: 'Franchisee', Icon: ShopOutlined, color: '#2563eb', grad: 'linear-gradient(120deg,#0b1f3a,#2563eb)' },
  { key: 'collaborator', label: 'Collaborator', Icon: TeamOutlined, color: '#0f766e', grad: 'linear-gradient(120deg,#053b36,#0f766e)' },
];
const FORM_TABS = [
  { key: 'investors', one: 'Investor profile · Become a Franchisee', label: 'Become a Franchisee', Icon: FundOutlined, color: '#2563eb', grad: 'linear-gradient(120deg,#0b1f3a,#2563eb)', what: 'Investor profiles from the "Become a Franchisee" form' },
  { key: 'brands', one: 'Brand listing · List Your Business', label: 'List Your Business', Icon: TagsOutlined, color: '#7c3aed', grad: 'linear-gradient(120deg,#3b0a78,#7c3aed)', what: 'Brand listings from the "List Your Business" form' },
  { key: 'consultations', one: 'Consultation / contact enquiry', label: 'Consultation / Contact', Icon: MessageOutlined, color: '#0284c7', grad: 'linear-gradient(120deg,#062c4a,#0284c7)', what: 'Consultation and contact enquiries' },
  { key: 'referrals', one: 'Referral link', label: 'Referral links', Icon: LinkOutlined, color: '#16a34a', grad: 'linear-gradient(120deg,#05361a,#16a34a)', what: 'Referral links members created and their clicks' },
  { key: 'candidates', one: 'Candidate referral', label: 'Candidate referrals', Icon: SolutionOutlined, color: '#0f766e', grad: 'linear-gradient(120deg,#053b36,#0f766e)', what: 'Candidates referred through the "Refer a candidate" form' },
];
const TYPE_BY_KEY = Object.fromEntries([...ACCOUNT_TABS, ...FORM_TABS].map((t) => [t.key, t]));

const STATUS_TONE = {
  New: 'blue', Contacted: 'purple', Qualified: 'green', Matched: 'green', Closed: 'grey', Rejected: 'red',
  'Under Review': 'yellow', Approved: 'green', Listed: 'green', Pending: 'yellow', Registered: 'blue', Converted: 'green', 'Not Interested': 'grey',
  'New Referral': 'blue', 'Documents Pending': 'red', 'Verification Pending': 'yellow', 'Admission in Progress': 'purple', Admitted: 'green',
  Active: 'green', Onboarding: 'yellow', Inactive: 'grey', Disabled: 'red',
};
function IconTile({ t, size = 40 }) {
  const I = t.Icon;
  return (
    <span className="fxo-tile" style={{ width: size, height: size, background: t.grad, boxShadow: `0 8px 18px -6px ${t.color}99` }} aria-hidden="true">
      <I />
    </span>
  );
}
const Badge = ({ children, tone }) => <span className={`fxo-badge fxo-b-${tone || STATUS_TONE[children] || 'grey'}`}>{children}</span>;

// ── helpers ──────────────────────────────────────────────────────────────────
const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const num = (n) => (Number(n) || 0).toLocaleString('en-IN');
const day = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const dateTime = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
const ago = (d) => {
  if (!d) return 'never';
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 30 * 86400) return `${Math.round(s / 86400)} d ago`;
  return day(d);
};
const initials = (name = '') =>
  String(name)
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('') || '?';
const humanize = (k) =>
  ({ pin: 'PIN code', ifsc: 'IFSC', gstin: 'GSTIN', whatsapp: 'WhatsApp', businessExperienceYears: 'Business experience (years)', jobExperienceYears: 'Job experience (years)', royalty: 'Royalty', ownedBusiness: 'Owns a business', hasJob: 'Has a job' }[k] ||
  k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()).trim());
const show = (v) => {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.length ? v.join(', ') : '—';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return dateTime(v);
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
};
const nameOf = (kind, r) =>
  ({
    investors: [r.firstName, r.lastName].filter(Boolean).join(' '),
    brands: r.brandName,
    consultations: r.name,
    referrals: r.name,
    candidates: r.name,
    users: r.businessName || r.fullName,
  }[kind] || r.name || r.email || '—');

async function api(entity) {
  const res = await request.get({ entity });
  if (!res || res.success === false) throw new Error(res?.message || 'Could not load.');
  return res.result;
}
async function apiPatch(entity, jsonData) {
  const res = await request.patch({ entity, jsonData });
  if (!res || res.success === false) throw new Error(res?.message || 'Could not save.');
  return res.result;
}
const qs = (p) => {
  const e = Object.entries(p).filter(([, v]) => v !== '' && v !== undefined && v !== null);
  return e.length ? `?${new URLSearchParams(e).toString()}` : '';
};
function useDebounced(v, ms = 350) {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

// ── field groups for the record modal ────────────────────────────────────────
const GROUPS = {
  investors: [
    ['Contact', ['firstName', 'lastName', 'email', 'mobile', 'whatsapp', 'address', 'city', 'state', 'country', 'pin']],
    ['Background', ['age', 'qualification', 'occupation', 'ownedBusiness', 'businessIndustry', 'businessExperienceYears', 'franchiseExperience', 'franchiseIndustry', 'hasJob', 'majorJobIndustry', 'jobExperienceYears', 'otherJobIndustries']],
    ['Franchise plan', ['investment', 'franchiseType', 'preferredState', 'preferredCity', 'timeline', 'funding', 'sectors']],
    ['More', ['notes', 'consent', 'source', 'referralCode', 'createdAt', 'updatedAt']],
  ],
  brands: [
    ['Brand', ['brandName', 'legalName', 'primaryIndustry', 'secondaryIndustry', 'businessSince', 'franchisingSince', 'companyOutlets', 'franchiseOutlets', 'regions', 'website', 'description']],
    ['Contact', ['founder', 'contactName', 'email', 'mobile', 'officePhone', 'address', 'city', 'state', 'country', 'pin']],
    ['Franchise model', ['totalInvestment', 'franchiseFee', 'royalty', 'areaRequired', 'outletModel', 'expectedBreakeven', 'workingCapital', 'setupTimeline']],
    ['Support offered', ['training', 'siteSelection', 'marketing', 'operations', 'launchSupport', 'otherSupport']],
    ['More', ['additionalInfo', 'consent', 'referralCode', 'createdAt', 'updatedAt']],
  ],
  consultations: [
    ['Enquiry', ['name', 'email', 'phone', 'pincode', 'address', 'interest', 'message', 'referralCode', 'createdAt']],
  ],
  referrals: [
    ['Referral link', ['code', 'name', 'email', 'phone', 'audience', 'opportunity', 'destination', 'clicks', 'lastClickAt', 'notes', 'createdAt']],
  ],
  candidates: [
    ['Candidate', ['code', 'name', 'email', 'phone', 'whatsapp', 'dob', 'gender']],
    ['Program', ['technology', 'program', 'durationMonths', 'division', 'state', 'district']],
    ['Referred by', ['referrerName', 'referrerType']],
    ['Identity & bank (masked)', ['aadhaar', 'pan', 'panName', 'bankName', 'bankAccount', 'ifsc']],
    ['Status', ['stage', 'payStatus', 'rejectReason', 'paidAmount', 'paidCount', 'createdAt', 'updatedAt']],
  ],
};
const MONO = new Set(['code', 'aadhaar', 'pan', 'bankAccount', 'ifsc', 'referralCode']);
const WIDE = new Set(['description', 'message', 'notes', 'additionalInfo', 'address', 'destination', 'otherSupport', 'sectors', 'regions']);
const LONG = new Set(['description', 'message', 'notes', 'additionalInfo', 'otherSupport']);
const PHONE = new Set(['mobile', 'phone', 'whatsapp', 'officePhone']);
const ENUMISH = new Set(['audience', 'opportunity', 'referrerType', 'franchiseType', 'outletModel', 'gender', 'division', 'funding', 'timeline']);

/** "personal-link" → "Personal link", "internship" → "Internship" */
const words = (v) => String(v).replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** One value, made readable and clickable where it helps. */
function Pretty({ k, v }) {
  if (typeof v === 'boolean') return <span className={`fxo-yn ${v ? 'yes' : 'no'}`}>{v ? 'Yes' : 'No'}</span>;
  if (Array.isArray(v)) return <span className="fxo-chipset">{v.map((x) => <span key={String(x)} className="fxo-chipv">{words(x)}</span>)}</span>;
  if (k === 'paidAmount') return inr(v);
  const s = String(v);
  if (/^https?:\/\//i.test(s)) {
    let label = s;
    try {
      const u = new URL(s);
      label = `${u.hostname.replace(/^www\./, '')}${u.pathname !== '/' ? u.pathname : ''}`;
    } catch {
      label = s;
    }
    return (
      <a className="fxo-link" href={s} target="_blank" rel="noopener noreferrer">
        <LinkOutlined /> {label}
      </a>
    );
  }
  if (k === 'email' && s.includes('@')) return <a className="fxo-link" href={`mailto:${s}`}><MailOutlined /> {s}</a>;
  if (PHONE.has(k) && /\d{6,}/.test(s.replace(/\D/g, ''))) return <a className="fxo-link" href={`tel:${s.replace(/[^\d+]/g, '')}`}><PhoneOutlined /> {s}</a>;
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return dateTime(s);
  if (MONO.has(k)) return <span className="fxo-mono">{s}</span>;
  if (ENUMISH.has(k)) return words(s);
  return s;
}

/** Label / value rows inside a section card. */
function DefList({ record, keys }) {
  const rows = keys.filter((k) => record[k] !== undefined && record[k] !== null && record[k] !== '' && !(Array.isArray(record[k]) && !record[k].length));
  if (!rows.length) return null;
  const long = rows.filter((k) => LONG.has(k));
  const short = rows.filter((k) => !LONG.has(k));
  return (
    <>
      {short.length > 0 && (
        <dl className="fxo-dl">
          {short.map((k) => (
            <div key={k} className={WIDE.has(k) ? 'wide' : undefined}>
              <dt>{humanize(k)}</dt>
              <dd><Pretty k={k} v={record[k]} /></dd>
            </div>
          ))}
        </dl>
      )}
      {long.map((k) => (
        <blockquote key={k} className="fxo-quote">
          <span>{humanize(k)}</span>
          {String(record[k])}
        </blockquote>
      ))}
    </>
  );
}

/** Card grid used by the profile modal. */
function Fields({ record, keys }) {
  const rows = keys.filter((k) => record[k] !== undefined && record[k] !== null && record[k] !== '' && !(Array.isArray(record[k]) && !record[k].length));
  if (!rows.length) return null;
  return (
    <div className="fxo-fields">
      {rows.map((k) => (
        <div key={k} className={`fxo-field${WIDE.has(k) ? ' wide' : ''}`}>
          <span>{humanize(k)}</span>
          <b><Pretty k={k} v={record[k]} /></b>
        </div>
      ))}
    </div>
  );
}

/** The 3–4 facts that matter most for each form, shown as cards on top. */
function highlights(kind, r) {
  const loc = (...a) => a.filter(Boolean).join(', ');
  switch (kind) {
    case 'referrals':
      return [
        { label: 'Referral code', value: r.code, mono: true, copy: r.code },
        { label: 'Clicks', value: num(r.clicks) },
        { label: 'Last click', value: r.lastClickAt ? ago(r.lastClickAt) : 'No clicks yet' },
        { label: 'Opens', value: r.opportunity ? words(r.opportunity) : '—' },
      ];
    case 'investors':
      return [
        { label: 'Investment', value: r.investment || '—' },
        { label: 'Wants', value: r.franchiseType ? words(r.franchiseType) : '—' },
        { label: 'Preferred location', value: loc(r.preferredCity, r.preferredState) || '—' },
        { label: 'Timeline', value: r.timeline ? words(r.timeline) : '—' },
      ];
    case 'brands':
      return [
        { label: 'Total investment', value: r.totalInvestment || '—' },
        { label: 'Franchise fee', value: r.franchiseFee || '—' },
        { label: 'Royalty', value: r.royalty || '—' },
        { label: 'Outlets', value: [r.companyOutlets && `${r.companyOutlets} own`, r.franchiseOutlets && `${r.franchiseOutlets} franchise`].filter(Boolean).join(' · ') || '—' },
      ];
    case 'consultations':
      return [
        { label: 'Interested in', value: r.interest || '—' },
        { label: 'PIN code', value: r.pincode || '—', mono: true },
        { label: 'Received', value: ago(r.createdAt) },
      ];
    case 'candidates':
      return [
        { label: 'Total payable', value: inr(r.fees?.finalPayable) },
        { label: 'Paid', value: inr(r.paidAmount) },
        { label: 'EMI plan', value: r.fees?.tenure ? `${r.fees.tenure} × ${inr(r.fees.emi)}` : '—' },
        { label: 'Referral incentive', value: r.incentive?.status ? `${inr(r.incentive.amount)} · ${r.incentive.status}` : '—' },
      ];
    default:
      return [];
  }
}

function CopyButton({ text }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="fxo-copy"
      aria-label="Copy"
      onClick={async (e) => {
        e.stopPropagation();
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          message.error('Copy failed.');
        }
      }}
    >
      {done ? <CheckOutlined /> : <CopyOutlined />}
    </button>
  );
}

// ── record modal (a form submission / referral link / candidate) ─────────────
function RecordModal({ kind, record: initial, statuses, statusField, readOnly, onClose, onSaved, openProfile }) {
  const [record, setRecord] = useState(initial);
  const field = statusField || 'status';
  const [status, setStatus] = useState(initial[field] || '');
  const [teamNotes, setTeamNotes] = useState(initial.teamNotes || '');
  const [busy, setBusy] = useState(false);
  const cfg = TYPE_BY_KEY[kind];
  const name = nameOf(kind, record);
  const groups = GROUPS[kind] || [['Details', Object.keys(record)]];
  const known = new Set(groups.flatMap((g) => g[1]).concat(['_id', '__v', 'removed', 'enabled', 'user', 'owner', 'status', 'stage', 'teamNotes', 'ip', 'docs', 'fees', 'timeline', 'notes', 'incentive', 'createdAt', 'updatedAt', 'referralCode', 'source', 'consent']));
  const extra = Object.keys(record).filter((k) => !known.has(k) && typeof record[k] !== 'object');
  const linkedUser = kind === 'referrals' ? record.owner : record.user;
  const linkedId = linkedUser ? String(linkedUser._id || linkedUser) : '';
  const dirty = (status && status !== initial[field]) || (kind !== 'referrals' && teamNotes !== (initial.teamNotes || ''));
  // empty highlight cards are dropped; what they show is not repeated below
  const hl = highlights(kind, record).filter((h) => h.value && h.value !== '—');
  const inHighlights = new Set({ referrals: ['clicks', 'lastClickAt', 'opportunity'], consultations: ['pincode', 'interest'] }[kind] || []);
  // contact-ish keys already in the header are left out of the sections
  const shownInHead = new Set(['code', 'name', 'brandName', 'firstName', 'lastName']);
  const save = async () => {
    setBusy(true);
    try {
      const body = {};
      if (status && status !== initial[field]) body.status = status;
      if (kind !== 'referrals' && teamNotes !== (initial.teamNotes || '')) body.teamNotes = teamNotes;
      if (!Object.keys(body).length) return message.info('Nothing changed.');
      const saved = await apiPatch(`franchisex/${kind}/${record._id}`, body);
      setRecord({ ...record, ...saved, owner: record.owner, user: record.user });
      message.success('Saved.');
      onSaved?.();
    } catch (e) {
      message.error(e.message);
    } finally {
      setBusy(false);
    }
    return undefined;
  };
  const phone = record.mobile || record.phone;
  return (
    <Modal open onCancel={onClose} footer={null} width={1040} className="fxo-modal" destroyOnClose>
      <div className="fxo-m-head" style={{ background: cfg.grad }}>
        <span className="fxo-m-ic"><cfg.Icon /></span>
        <div style={{ minWidth: 0 }}>
          <span className="fxo-m-kicker">{cfg.one || cfg.label}</span>
          <h3>{name || '—'}</h3>
          <div className="fxo-m-meta">
            {(record[field] || record.stage) && <span className="fxo-m-status">{record[field] || record.stage}</span>}
            <span><CalendarOutlined /> {dateTime(record.createdAt)}</span>
            {record.email && <a href={`mailto:${record.email}`}><MailOutlined /> {record.email}</a>}
            {phone && <a href={`tel:${String(phone).replace(/[^\d+]/g, '')}`}><PhoneOutlined /> {phone}</a>}
          </div>
        </div>
      </div>

      <div className="fxo-rm">
        <div className="fxo-rm-main">
          {hl.length > 0 && (
            <div className="fxo-hl" style={{ '--hl': cfg.color }}>
              {hl.map((h) => (
                <div key={h.label}>
                  <span>{h.label}</span>
                  <b className={h.mono ? 'fxo-mono' : undefined}>
                    {h.value}
                    {h.copy && <CopyButton text={h.copy} />}
                  </b>
                </div>
              ))}
            </div>
          )}
          {groups.map(([title, keys]) => {
            const k2 = keys.filter((k) => (!shownInHead.has(k) || kind === 'investors' || kind === 'candidates') && !inHighlights.has(k));
            const has = k2.some((k) => record[k] !== undefined && record[k] !== null && record[k] !== '' && !(Array.isArray(record[k]) && !record[k].length));
            return has ? (
              <section className="fxo-rm-card" key={title}>
                <h4>{title}</h4>
                <DefList record={record} keys={k2.filter((k) => !['createdAt', 'updatedAt'].includes(k))} />
              </section>
            ) : null;
          })}
          {extra.length > 0 && (
            <section className="fxo-rm-card">
              <h4>Other answers</h4>
              <DefList record={record} keys={extra} />
            </section>
          )}
          {kind === 'candidates' && (
            <>
              <section className="fxo-rm-card">
                <h4>Documents</h4>
                <dl className="fxo-dl">
                  {Object.entries(record.docs || {}).map(([k, v]) => (
                    <div key={k}><dt>{humanize(k)}</dt><dd><Badge tone={v === 'Verified' ? 'green' : v === 'Uploaded' ? 'yellow' : 'red'}>{v === 'Uploaded' ? 'To check' : v}</Badge></dd></div>
                  ))}
                </dl>
              </section>
              {record.timeline?.length > 0 && (
                <section className="fxo-rm-card">
                  <h4>Timeline</h4>
                  <div className="fxo-timeline">
                    {record.timeline.slice().reverse().map((t, i) => (
                      <div key={i}><b>{t.stage}</b><small>{dateTime(t.at)}{t.by ? ` · ${t.by}` : ''}{t.note ? ` · ${t.note}` : ''}</small></div>
                    ))}
                  </div>
                </section>
              )}
              {record.notes?.length > 0 && (
                <section className="fxo-rm-card">
                  <h4>Notes</h4>
                  {record.notes.slice().reverse().map((n, i) => (
                    <blockquote key={i} className="fxo-quote"><span>{n.by} · {dateTime(n.at)}</span>{n.text}</blockquote>
                  ))}
                </section>
              )}
            </>
          )}
        </div>

        <aside className="fxo-rm-side">
          <section className="fxo-side-card">
            <h4>Status</h4>
            {readOnly ? (
              <>
                <Badge>{record[field] || record.stage}</Badge>
                <p className="fxo-side-note">Change candidate status in the FranchiseX CRM — the referrer is notified and the change is audited.</p>
              </>
            ) : statuses?.length ? (
              <>
                <div className="fxo-seg" role="radiogroup" aria-label="Status">
                  {statuses.map((s) => (
                    <button key={s} type="button" role="radio" aria-checked={status === s} className={status === s ? 'on' : ''} onClick={() => setStatus(s)}>
                      <span className={`fxo-dot fxo-b-${STATUS_TONE[s] || 'grey'}`} />
                      {s}
                    </button>
                  ))}
                </div>
                {kind !== 'referrals' && (
                  <>
                    <label htmlFor="fxo-tn" className="fxo-side-label">Team notes (internal)</label>
                    <textarea id="fxo-tn" className="fxo-textarea" rows={4} value={teamNotes} onChange={(e) => setTeamNotes(e.target.value)} placeholder="Call outcome, next step…" />
                  </>
                )}
                <button type="button" className="fxo-btn primary block" disabled={busy || !dirty} onClick={save}>
                  {busy ? 'Saving…' : dirty ? 'Save changes' : 'Saved'}
                </button>
              </>
            ) : (
              <Badge>{record[field]}</Badge>
            )}
          </section>

          <section className="fxo-side-card">
            <h4>{kind === 'referrals' ? 'Created by' : 'Sent by'}</h4>
            {linkedId ? (
              <button type="button" className="fxo-who" onClick={() => openProfile(linkedId)}>
                <span className="fxo-avatar" style={{ backgroundColor: (TYPE_BY_KEY[linkedUser.accountType] || cfg).color }}>{initials(linkedUser.fullName || 'R A')}</span>
                <span className="fxo-who-main">
                  <b>{linkedUser.fullName || 'Registered account'}</b>
                  <small>{[linkedUser.accountType && words(linkedUser.accountType), linkedUser.email].filter(Boolean).join(' · ') || 'Signed in when sending'}</small>
                </span>
                <RightOutlined className="fxo-who-go" />
              </button>
            ) : (
              <p className="fxo-side-note">Sent without signing in.</p>
            )}
          </section>

          <section className="fxo-side-card">
            <h4>Record</h4>
            <dl className="fxo-dl compact">
              <div><dt>Received</dt><dd>{dateTime(record.createdAt)}</dd></div>
              {record.updatedAt && record.updatedAt !== record.createdAt && <div><dt>Updated</dt><dd>{dateTime(record.updatedAt)}</dd></div>}
              {record.referralCode && <div><dt>Referral code</dt><dd className="fxo-mono">{record.referralCode}</dd></div>}
              {record.source && <div><dt>Source</dt><dd>{words(record.source)}</dd></div>}
              {record.consent !== undefined && <div><dt>Consent</dt><dd><span className={`fxo-yn ${record.consent ? 'yes' : 'no'}`}>{record.consent ? 'Yes' : 'No'}</span></dd></div>}
              {record.ip && <div><dt>IP</dt><dd className="fxo-mono">{record.ip}</dd></div>}
            </dl>
          </section>
        </aside>
      </div>
    </Modal>
  );
}

// ── profile modal (one registered account) ───────────────────────────────────
function ProfileModal({ id, onClose, onChanged }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('profile');
  const [busy, setBusy] = useState(false);
  const [record, setRecord] = useState(null);
  const load = useCallback(() => {
    setError('');
    api(`franchisex/users/${id}/profile`).then(setData).catch((e) => setError(e.message));
  }, [id]);
  useEffect(load, [load]);
  const u = data?.user;
  const cfg = TYPE_BY_KEY[u?.accountType] || ACCOUNT_TABS[1];
  const formsCount = data ? data.forms.investor.length + data.forms.brand.length + data.forms.consultation.length : 0;
  const toggle = async () => {
    if (!u) return;
    if (u.enabled && !window.confirm(`Disable ${u.fullName}? They are signed out at once and cannot sign in.`)) return;
    setBusy(true);
    try {
      await apiPatch(`franchisex/users/${u._id}`, { enabled: !u.enabled });
      message.success(u.enabled ? 'Account disabled.' : 'Account enabled.');
      load();
      onChanged?.();
    } catch (e) {
      message.error(e.message);
    } finally {
      setBusy(false);
    }
  };
  const TABS = [
    ['profile', 'Profile'],
    ['forms', `Forms (${formsCount})`],
    ['candidates', `Candidates (${data?.candidatesTotal || 0})`],
    ['links', `Referral links (${data?.links.length || 0})`],
    ...(u?.accountType === 'franchisor' ? [['franchisees', `Franchisees (${data.franchisees.length})`]] : []),
    ['activity', 'Sign-ins'],
  ];
  return (
    <Modal open onCancel={onClose} footer={null} width={980} className="fxo-modal" destroyOnClose>
      {!data && !error && <div className="fxo-empty"><b>Loading profile…</b></div>}
      {error && <div className="fxo-empty"><b>Could not load</b>{error}</div>}
      {u && (
        <>
          <div className="fxo-m-head" style={{ background: cfg.grad }}>
            <span className="fxo-avatar">{initials(u.businessName || u.fullName)}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <h3>{u.businessName || u.fullName}</h3>
              <p>{u.businessName ? `${u.fullName} · ` : ''}{u.email}{u.phone ? ` · ${u.phone}` : ''}</p>
              <div className="fxo-m-tags">
                <span><cfg.Icon /> {cfg.label}</span>
                {u.role && u.role !== 'user' && <span><SafetyCertificateOutlined /> {u.role}</span>}
                <span>{u.enabled === false ? 'Disabled' : u.partnerStatus || 'Onboarding'}</span>
                {(u.district || u.state) && <span><EnvironmentOutlined /> {[u.district, u.state].filter(Boolean).join(', ')}</span>}
                <span><CalendarOutlined /> Joined {day(u.createdAt)}</span>
              </div>
            </div>
          </div>
          <div className="fxo-m-stats">
            <div><span>Referred</span><b>{num(u.stats.referred)}</b></div>
            <div><span>Admitted</span><b>{num(u.stats.admitted)}</b></div>
            <div><span>Fees collected</span><b>{inr(u.stats.collected)}</b></div>
            {u.accountType === 'collaborator' ? <div><span>Incentives</span><b>{inr(data.earnings.earned)}</b></div> : <div><span>Districts</span><b>{num(u.districts.length)}</b></div>}
            <div><span>Last sign-in</span><b style={{ fontSize: 15 }}>{ago(u.lastLoginAt)}</b></div>
          </div>
          <div className="fxo-m-tabs" role="tablist">
            {TABS.map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
            ))}
          </div>
          <div className="fxo-m-body">
            {tab === 'profile' && (
              <>
                <div className="fxo-section">
                  <h4>Account</h4>
                  <Fields
                    record={{ fullName: u.fullName, email: u.email, username: u.username, phone: u.phone, accountType: cfg.label, role: { superadmin: 'Super Admin', admin: 'Admin' }[u.role] || 'Member', status: u.partnerStatus, enabled: u.enabled !== false, emailVerified: u.emailVerifiedAt, joined: u.createdAt, lastLogin: u.lastLoginAt, activeSessions: u.activeSessions }}
                    keys={['fullName', 'email', 'username', 'phone', 'accountType', 'role', 'status', 'enabled', 'emailVerified', 'joined', 'lastLogin', 'activeSessions']}
                  />
                </div>
                <div className="fxo-section">
                  <h4>Area</h4>
                  <Fields record={{ pin: u.pincode, location: u.location, state: u.state, district: u.district, franchisor: u.franchisorName, districtsManaged: u.districts }} keys={['pin', 'location', 'state', 'district', 'franchisor', 'districtsManaged']} />
                </div>
                <div className="fxo-section">
                  <h4>Business</h4>
                  <Fields record={{ businessName: u.businessName, collaboratesAs: u.collabType, existingWork: u.existingWork, gstin: u.gstin, about: u.bio }} keys={['businessName', 'collaboratesAs', 'existingWork', 'gstin', 'about']} />
                  {!u.businessName && !u.existingWork && !u.gstin && !u.bio && <p style={{ margin: 0, color: 'var(--hub-muted)', fontSize: 13 }}>No business details added yet.</p>}
                </div>
                {u.payoutBank && (
                  <div className="fxo-section">
                    <h4>Payout bank (masked)</h4>
                    <Fields record={{ bankName: u.payoutBank.bankName, holder: u.payoutBank.holder, account: u.payoutBank.account, ifsc: u.payoutBank.ifsc }} keys={['bankName', 'holder', 'account', 'ifsc']} />
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button type="button" className={`fxo-btn${u.enabled === false ? ' primary' : ' danger'}`} disabled={busy} onClick={toggle}>
                    {u.enabled === false ? 'Enable account' : 'Disable account'}
                  </button>
                </div>
              </>
            )}
            {tab === 'forms' && (
              <>
                {[
                  ['investors', 'Become a Franchisee', data.forms.investor],
                  ['brands', 'List Your Business', data.forms.brand],
                  ['consultations', 'Consultation / Contact', data.forms.consultation],
                ].map(([kind, title, rows]) => (
                  <div className="fxo-section" key={kind}>
                    <h4>{title} · {rows.length}</h4>
                    {rows.length ? (
                      <div className="fxo-list">
                        {rows.map((r) => (
                          <div key={r._id} className="fxo-list-row click" role="button" tabIndex={0} onClick={() => setRecord({ kind, r })} onKeyDown={(e) => e.key === 'Enter' && setRecord({ kind, r })}>
                            <span><b>{nameOf(kind, r)}</b><small>{[r.city, r.state, r.interest, r.primaryIndustry, r.investment].filter(Boolean).join(' · ') || r.email}</small></span>
                            <span style={{ display: 'flex', gap: 10, alignItems: 'center' }}><Badge>{r.status}</Badge><small>{day(r.createdAt)}</small></span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p style={{ margin: 0, color: 'var(--hub-muted)', fontSize: 13 }}>Nothing sent.</p>
                    )}
                  </div>
                ))}
              </>
            )}
            {tab === 'candidates' &&
              (data.candidates.length ? (
                <div className="fxo-list">
                  {data.candidates.map((c) => (
                    <div key={c._id} className="fxo-list-row click" role="button" tabIndex={0} onClick={() => setRecord({ kind: 'candidates', r: c })} onKeyDown={(e) => e.key === 'Enter' && setRecord({ kind: 'candidates', r: c })}>
                      <span><b>{c.name}</b><small>{c.code} · {c.technology} · {c.durationMonths} mo · {[c.district, c.state].filter(Boolean).join(', ')}</small></span>
                      <span style={{ display: 'flex', gap: 10, alignItems: 'center' }}><Badge>{c.stage}</Badge><small>{day(c.createdAt)}</small></span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="fxo-empty"><b>No candidates yet</b>Candidates this account referred or manages appear here.</div>
              ))}
            {tab === 'links' &&
              (data.links.length ? (
                <div className="fxo-list">
                  {data.links.map((l) => (
                    <div key={l._id} className="fxo-list-row">
                      <span><b>{l.name}</b><small className="fxo-mono">{l.code} · {l.opportunity} · {l.audience || '—'}</small></span>
                      <span style={{ display: 'flex', gap: 10, alignItems: 'center' }}><small>{num(l.clicks)} clicks</small><Badge>{l.status}</Badge></span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="fxo-empty"><b>No referral links</b></div>
              ))}
            {tab === 'franchisees' &&
              (data.franchisees.length ? (
                <div className="fxo-list">
                  {data.franchisees.map((f) => (
                    <div key={f.id} className="fxo-list-row">
                      <span><b>{f.name}</b><small>{f.owner} · {f.email} · {f.district || '—'}</small></span>
                      <span style={{ display: 'flex', gap: 10, alignItems: 'center' }}><Badge>{f.status}</Badge><small>since {day(f.joinedAt)}</small></span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="fxo-empty"><b>No franchisees yet</b>Franchisees who sign up in this franchisor's districts appear here.</div>
              ))}
            {tab === 'activity' &&
              (data.sessions.length ? (
                <div className="fxo-list">
                  {data.sessions.map((s, i) => (
                    <div key={i} className="fxo-list-row">
                      <span><b>Signed in {dateTime(s.startedAt)}</b><small>{s.device || 'Unknown device'}</small></span>
                      <span style={{ display: 'flex', gap: 10, alignItems: 'center' }}><small>last used {ago(s.lastUsedAt)}</small>{s.ended ? <Badge tone="grey">{s.ended === 'rotated' ? 'renewed' : s.ended}</Badge> : <Badge tone="green">active</Badge>}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="fxo-empty"><b>No sign-ins recorded yet</b>Sign-ins are recorded since the new session system.</div>
              ))}
          </div>
        </>
      )}
      {record && (
        <RecordModal
          kind={record.kind}
          record={record.r}
          statuses={record.kind === 'candidates' ? [] : undefined}
          readOnly={record.kind === 'candidates'}
          statusField={record.kind === 'candidates' ? 'stage' : 'status'}
          onClose={() => setRecord(null)}
          openProfile={() => setRecord(null)}
        />
      )}
    </Modal>
  );
}

// ── list tab (accounts or forms) ─────────────────────────────────────────────
const COLUMNS = {
  users: (type) => [
    ['Account', (u) => <Person name={u.businessName || u.fullName} sub={`${u.businessName ? `${u.fullName} · ` : ''}${u.email}`} color={TYPE_BY_KEY[type].color} />],
    ['Area', (u) => [u.district, u.state].filter(Boolean).join(', ') || '—'],
    ...(type === 'franchisor' ? [['Districts', (u) => (u.districts.length ? `${u.districts.length}: ${u.districts.slice(0, 3).join(', ')}${u.districts.length > 3 ? '…' : ''}` : 'Not assigned')]] : []),
    ...(type === 'franchisee' ? [['Franchisor', (u) => u.franchisorName || '—']] : []),
    ['Referred', (u) => num(u.stats.referred), 'num'],
    ['Admitted', (u) => num(u.stats.admitted), 'num'],
    ['Collected', (u) => inr(u.stats.collected), 'num'],
    ['Status', (u) => (u.enabled === false ? <Badge>Disabled</Badge> : <Badge>{u.partnerStatus || 'Onboarding'}</Badge>)],
    ['Joined', (u) => day(u.createdAt)],
    ['Last sign-in', (u) => ago(u.lastLoginAt)],
  ],
  investors: () => [
    ['Investor', (r) => <Person name={nameOf('investors', r)} sub={r.email} color="#2563eb" />],
    ['Mobile', (r) => r.mobile || '—'],
    ['City', (r) => [r.city, r.state].filter(Boolean).join(', ') || '—'],
    ['Investment', (r) => r.investment || '—'],
    ['Preferred', (r) => [r.franchiseType, r.preferredCity || r.preferredState].filter(Boolean).join(' · ') || '—'],
    ['Status', (r) => <Badge>{r.status}</Badge>],
    ['Received', (r) => day(r.createdAt)],
  ],
  brands: () => [
    ['Brand', (r) => <Person name={r.brandName} sub={r.primaryIndustry || r.legalName} color="#7c3aed" />],
    ['Contact', (r) => <span>{r.contactName || r.founder || '—'}<br /><small style={{ color: 'var(--hub-muted)' }}>{r.email}</small></span>],
    ['Mobile', (r) => r.mobile || '—'],
    ['Outlets', (r) => [r.companyOutlets && `${r.companyOutlets} own`, r.franchiseOutlets && `${r.franchiseOutlets} franchise`].filter(Boolean).join(' · ') || '—'],
    ['Investment', (r) => r.totalInvestment || '—'],
    ['Status', (r) => <Badge>{r.status}</Badge>],
    ['Received', (r) => day(r.createdAt)],
  ],
  consultations: () => [
    ['Name', (r) => <Person name={r.name} sub={r.email} color="#0284c7" />],
    ['Phone', (r) => r.phone || '—'],
    ['Interest', (r) => r.interest || '—'],
    ['Message', (r) => <span style={{ display: 'block', maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.message || '—'}</span>],
    ['Status', (r) => <Badge>{r.status}</Badge>],
    ['Received', (r) => day(r.createdAt)],
  ],
  referrals: () => [
    ['Referred person', (r) => <Person name={r.name} sub={r.email || r.phone} color="#16a34a" />],
    ['Created by', (r) => (r.owner ? <span>{r.owner.fullName}<br /><small style={{ color: 'var(--hub-muted)' }}>{r.owner.accountType}</small></span> : '—')],
    ['Code', (r) => <span style={{ fontFamily: 'ui-monospace, monospace' }}>{r.code}</span>],
    ['Opportunity', (r) => r.opportunity || '—'],
    ['Clicks', (r) => num(r.clicks), 'num'],
    ['Status', (r) => <Badge>{r.status}</Badge>],
    ['Created', (r) => day(r.createdAt)],
  ],
  candidates: () => [
    ['Candidate', (r) => <Person name={r.name} sub={`${r.code} · ${r.email || ''}`} color="#0f766e" />],
    ['Referred by', (r) => <span>{r.referrerName}<br /><small style={{ color: 'var(--hub-muted)', textTransform: 'capitalize' }}>{r.referrerType}</small></span>],
    ['Program', (r) => `${r.technology || '—'} · ${r.durationMonths || '—'} mo`],
    ['District', (r) => [r.district, r.state].filter(Boolean).join(', ') || '—'],
    ['Payable', (r) => inr(r.fees?.finalPayable), 'num'],
    ['Status', (r) => <Badge>{r.stage}</Badge>],
    ['Referred', (r) => day(r.createdAt)],
  ],
};

function Person({ name, sub, color }) {
  return (
    <span className="fxo-person">
      <span className="fxo-avatar" style={{ backgroundColor: color }}>{initials(name)}</span>
      <span style={{ minWidth: 0 }}>
        <b>{name || '—'}</b>
        {sub && <small>{sub}</small>}
      </span>
    </span>
  );
}

function ListTab({ kind, type, onOpenProfile, refreshKey, onChanged }) {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);
  const dq = useDebounced(q);
  const cfg = TYPE_BY_KEY[type || kind];
  const load = useCallback(() => {
    setError('');
    const params = { q: dq, page, limit: 20, ...(kind === 'users' ? { type, enabled: status === 'Disabled' ? 'false' : '' } : { status }) };
    api(`franchisex/${kind}${qs(params)}`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [kind, type, dq, status, page]);
  useEffect(load, [load, refreshKey]);
  useEffect(() => setPage(1), [dq, status, kind, type]);
  const cols = COLUMNS[kind](type);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
  const chips = kind === 'users' ? [] : data?.statuses || [];
  const all = chips.reduce((a, s) => a + (data?.counts?.[s] || 0), 0);
  return (
    <section className="fxo-card">
      <div className="fxo-card-head">
        <div>
          <h2 className="fxo-h2"><IconTile t={cfg} size={34} /> {kind === 'users' ? `${cfg.label} accounts` : cfg.label}</h2>
          <span className="fxo-sub">{kind === 'users' ? `People registered on the FranchiseX website as ${cfg.label}. Click anyone for the full profile.` : `${cfg.what}. Click a row for every answer.`}</span>
        </div>
        <div className="fxo-tools">
          <label htmlFor={`fxo-q-${kind}`} style={{ position: 'absolute', left: -9999 }}>Search</label>
          <span className="fxo-searchbox">
            <SearchOutlined className="fxo-search-ic" aria-hidden="true" />
            <input id={`fxo-q-${kind}`} className="fxo-search" placeholder="Search name, email, phone, city…" value={q} onChange={(e) => setQ(e.target.value)} />
          </span>
          {kind === 'users' && (
            <select aria-label="Account state" className="fxo-search" style={{ minWidth: 150, paddingLeft: 12, background: 'var(--hub-surface)' }} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All accounts</option>
              <option value="Disabled">Disabled only</option>
            </select>
          )}
          <button type="button" className="fxo-btn" onClick={load}><ReloadOutlined /> Refresh</button>
        </div>
      </div>
      {chips.length > 0 && (
        <div className="fxo-chips">
          <button type="button" className={`fxo-chip${!status ? ' on' : ''}`} onClick={() => setStatus('')}>All · {num(all)}</button>
          {chips.map((s) => (
            <button key={s} type="button" className={`fxo-chip${status === s ? ' on' : ''}`} onClick={() => setStatus(s)}>
              {s} · {num(data?.counts?.[s] || 0)}
            </button>
          ))}
        </div>
      )}
      {error && <div className="fxo-empty"><b>Could not load</b>{error}</div>}
      {!data && !error && <div className="fxo-empty">Loading…</div>}
      {data && (
        <div className="fxo-tablewrap" style={{ marginTop: chips.length ? 12 : 0 }}>
          <table className="fxo-table">
            <thead>
              <tr>{cols.map(([h, , c]) => <th key={h} className={c}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {data.items.map((r) => (
                <tr
                  key={r._id}
                  tabIndex={0}
                  onClick={() => (kind === 'users' ? onOpenProfile(String(r._id)) : setOpen(r))}
                  onKeyDown={(e) => e.key === 'Enter' && (kind === 'users' ? onOpenProfile(String(r._id)) : setOpen(r))}
                >
                  {cols.map(([h, render, c]) => <td key={h} className={c}>{render(r)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          {!data.items.length && (
            <div className="fxo-empty">
              <span className="fxo-empty-ic" style={{ background: cfg.grad }}><cfg.Icon /></span>
              <b>{q || status ? 'Nothing matches' : 'Nothing yet'}</b>
              {q || status ? 'Try another search or filter.' : kind === 'users' ? `No one has registered as ${cfg.label} yet.` : 'Nobody has sent this form yet.'}
            </div>
          )}
        </div>
      )}
      {data && data.total > 0 && (
        <div className="fxo-pager">
          <span>Showing {num((data.page - 1) * data.limit + 1)}–{num(Math.min(data.total, data.page * data.limit))} of {num(data.total)}</span>
          <span style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="fxo-btn" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>‹ Prev</button>
            <span style={{ alignSelf: 'center' }}>Page {page} / {pages}</span>
            <button type="button" className="fxo-btn" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next ›</button>
          </span>
        </div>
      )}
      {open && (
        <RecordModal
          kind={kind}
          record={open}
          statuses={data?.statuses}
          statusField={data?.statusField}
          readOnly={data?.readOnly}
          onClose={() => setOpen(null)}
          onSaved={() => {
            load();
            onChanged?.();
          }}
          openProfile={(id) => {
            setOpen(null);
            onOpenProfile(id);
          }}
        />
      )}
    </section>
  );
}

// ── overview ─────────────────────────────────────────────────────────────────
function Overview({ summary, go, onOpenProfile, refreshKey }) {
  const [recent, setRecent] = useState(null);
  const [open, setOpen] = useState(null);
  useEffect(() => {
    Promise.all(['investors', 'brands', 'consultations', 'candidates'].map((k) => api(`franchisex/${k}?limit=5`).then((r) => r.items.map((x) => ({ kind: k, r: x, statuses: r.statuses, statusField: r.statusField, readOnly: r.readOnly })))))
      .then((lists) => setRecent(lists.flat().sort((a, b) => String(b.r.createdAt).localeCompare(String(a.r.createdAt))).slice(0, 10)))
      .catch(() => setRecent([]));
  }, [refreshKey]);
  if (!summary) return <div className="fxo-empty">Loading…</div>;
  const at = summary.accountTypes || {};
  const totalUsers = Object.values(at).reduce((a, x) => a + x.total, 0);
  const max = Math.max(1, ...ACCOUNT_TABS.map((t) => at[t.key]?.total || 0));
  return (
    <>
      <div className="fxo-kpis">
        {ACCOUNT_TABS.map((t) => (
          <button key={t.key} type="button" className="fxo-kpi" onClick={() => go(t.key)}>
            <span className="fxo-kpi-top"><span className="fxo-kpi-label">{t.label}s</span><IconTile t={t} /></span>
            <span className="fxo-kpi-value">{num(at[t.key]?.total)}</span>
            <span className="fxo-kpi-note"><b>+{num(at[t.key]?.week)}</b> this week</span>
          </button>
        ))}
        {FORM_TABS.map((t) => (
          <button key={t.key} type="button" className="fxo-kpi" onClick={() => go(t.key)}>
            <span className="fxo-kpi-top"><span className="fxo-kpi-label">{t.label}</span><IconTile t={t} /></span>
            <span className="fxo-kpi-value">{num(summary[t.key]?.total)}</span>
            <span className="fxo-kpi-note"><b>{num(summary[t.key]?.new)}</b> new · {num(summary[t.key]?.week)} this week</span>
          </button>
        ))}
      </div>
      <div className="fxo-grid2">
        <section className="fxo-card">
          <div className="fxo-card-head"><h2>Registered accounts</h2><span className="fxo-sub">{num(totalUsers)} in total</span></div>
          <div className="fxo-bars">
            {ACCOUNT_TABS.map((t) => (
              <div className="fxo-bar" key={t.key}>
                <span className="fxo-bar-label"><IconTile t={t} size={26} /> {t.label}</span>
                <i><span style={{ width: `${((at[t.key]?.total || 0) / max) * 100}%`, background: t.color }} /></i>
                <b>{num(at[t.key]?.total)}</b>
              </div>
            ))}
          </div>
        </section>
        <section className="fxo-card">
          <div className="fxo-card-head"><h2>Latest submissions</h2><span className="fxo-sub">All forms, newest first</span></div>
          <div className="fxo-recent">
            {!recent && <div className="fxo-empty">Loading…</div>}
            {recent && !recent.length && <div className="fxo-empty"><b>No submissions yet</b></div>}
            {recent?.map((x) => (
              <button key={`${x.kind}-${x.r._id}`} type="button" onClick={() => setOpen(x)}>
                <span className="fxo-avatar" style={{ backgroundColor: TYPE_BY_KEY[x.kind].color }}>{initials(nameOf(x.kind, x.r))}</span>
                <span className="fxo-r-main"><b>{nameOf(x.kind, x.r)}</b><small>{TYPE_BY_KEY[x.kind].label} · {x.r.email || x.r.mobile || x.r.phone || ''}</small></span>
                <Badge>{x.r.status || x.r.stage}</Badge>
                <time>{ago(x.r.createdAt)}</time>
              </button>
            ))}
          </div>
        </section>
      </div>
      {open && (
        <RecordModal
          kind={open.kind}
          record={open.r}
          statuses={open.statuses}
          statusField={open.statusField}
          readOnly={open.readOnly}
          onClose={() => setOpen(null)}
          openProfile={(id) => {
            setOpen(null);
            onOpenProfile(id);
          }}
        />
      )}
    </>
  );
}

// ── page ─────────────────────────────────────────────────────────────────────
export default function FranchiseX() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'overview';
  const [summary, setSummary] = useState(null);
  const [profile, setProfile] = useState(params.get('profile') || '');
  const [refreshKey, setRefreshKey] = useState(0);
  const loadSummary = useCallback(() => api('franchisex/summary').then(setSummary).catch(() => setSummary({})), []);
  useEffect(() => {
    loadSummary();
  }, [loadSummary, refreshKey]);
  const go = (k) => setParams((p) => { const n = new URLSearchParams(p); n.set('tab', k); return n; }, { replace: true });
  const openProfile = (id) => {
    setProfile(id);
    setParams((p) => { const n = new URLSearchParams(p); n.set('profile', id); return n; }, { replace: true });
  };
  const closeProfile = () => {
    setProfile('');
    setParams((p) => { const n = new URLSearchParams(p); n.delete('profile'); return n; }, { replace: true });
  };
  const count = useMemo(() => {
    const at = summary?.accountTypes || {};
    return (k) => (TYPE_BY_KEY[k] && ACCOUNT_TABS.includes(TYPE_BY_KEY[k]) ? at[k]?.total : summary?.[k]?.total) || 0;
  }, [summary]);
  const active = TYPE_BY_KEY[tab];
  return (
    <div className="fxo">
      <header className="fxo-hero">
        <div>
          <h1>FranchiseX</h1>
          <p>Every form from the FranchiseX website and everyone registered on it — franchisors, franchisees and collaborators.</p>
        </div>
        <span className="fxo-hero-badge"><LockOutlined /> Aadhaar, PAN and bank numbers stay masked</span>
      </header>
      <nav className="fxo-tabs" aria-label="FranchiseX sections">
        <div className="fxo-tabrow">
          <span className="fxo-tabrow-label">Accounts</span>
          <div className="fxo-tabgroup">
            <button type="button" className={`fxo-tab${tab === 'overview' ? ' on' : ''}`} onClick={() => go('overview')} style={{ '--c': 'var(--hub-blue)' }}>
              <AppstoreOutlined className="fxo-tab-ic" /> Overview
            </button>
            {ACCOUNT_TABS.map((t) => (
              <button key={t.key} type="button" className={`fxo-tab${tab === t.key ? ' on' : ''}`} onClick={() => go(t.key)} style={{ '--c': t.color }}>
                <t.Icon className="fxo-tab-ic" /> {t.label} <span className="fxo-count">{num(count(t.key))}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="fxo-tabrow">
          <span className="fxo-tabrow-label">Forms</span>
          <div className="fxo-tabgroup">
            {FORM_TABS.map((t) => (
              <button key={t.key} type="button" className={`fxo-tab${tab === t.key ? ' on' : ''}`} onClick={() => go(t.key)} style={{ '--c': t.color }}>
                <t.Icon className="fxo-tab-ic" /> {t.label} <span className="fxo-count">{num(count(t.key))}</span>
              </button>
            ))}
          </div>
        </div>
      </nav>
      {tab === 'overview' && <Overview summary={summary} go={go} onOpenProfile={openProfile} refreshKey={refreshKey} />}
      {active && ACCOUNT_TABS.includes(active) && <ListTab key={tab} kind="users" type={tab} onOpenProfile={openProfile} refreshKey={refreshKey} onChanged={() => setRefreshKey((k) => k + 1)} />}
      {active && FORM_TABS.includes(active) && <ListTab key={tab} kind={tab} onOpenProfile={openProfile} refreshKey={refreshKey} onChanged={() => setRefreshKey((k) => k + 1)} />}
      {profile && <ProfileModal id={profile} onClose={closeProfile} onChanged={() => setRefreshKey((k) => k + 1)} />}
    </div>
  );
}
