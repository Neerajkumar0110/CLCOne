import React, { useState } from 'react';
import { Modal, message, Button, Input, Select, Tooltip } from 'antd';
import {
  SafetyOutlined, LoginOutlined, DesktopOutlined, MobileOutlined, WarningOutlined, AuditOutlined, CopyOutlined,
  FilterOutlined, SearchOutlined, UserOutlined, FieldTimeOutlined, AlertOutlined, LockOutlined, CheckCircleOutlined,
} from '@ant-design/icons';
import lmsApi from '../api';
import LearnerDevices from './LearnerDevices';
import { useLoad, Loading } from './shared';
import './mgmt.css';
import './reports.css';
import './security.css';
import { PeriodFilter, InsightPanel, usePeriod, periodQuery, STATUS as VIZ, SERIES } from '@/components/LmsUi/Insights';

const LG_GROUPS = [
  { key: 'new', label: 'New device / IP', color: VIZ.serious, test: (l) => l.newDevice || l.newIp },
  { key: 'mobile', label: 'Mobile', color: SERIES[1], test: (l) => /android|iphone|ipad|mobile/i.test(l.device || '') },
  { key: 'desktop', label: 'Desktop', color: SERIES[0], test: () => true },
];

// Design A9 · Login, device, IP & audit (LMS testing report #29): a date range,
// a user / learner filter, audit search on any text, readable labels, a
// clickable time with the full record, and copy.
// 2026-11-27 redesign: gradient hero + KPI chips, filter card, equal-height
// login / alert cards, audit rows → modal with the full record.
const iso = (d) => new Date(d).toISOString().slice(0, 10);
const when = (d) => new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' });
const copy = (text) => {
  try {
    navigator.clipboard.writeText(text);
    message.success('Copied');
  } catch (e) {
    message.error('Copy failed');
  }
};
const isMobile = (d) => /android|iphone|ipad|mobile/i.test(d || '');

// readable audit record (2026-12-14): field labels, values in words, a sentence
const labelOf = (k) => String(k).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_.-]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
function valText(v) {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return new Date(v).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  if (Array.isArray(v)) return v.map(valText).join(', ') || '—';
  if (typeof v === 'object') return Object.entries(v).map(([k, x]) => `${labelOf(k)}: ${valText(x)}`).join(' · ');
  return String(v);
}
function auditFields(r) {
  const b = r.before && typeof r.before === 'object' ? r.before : {};
  const a = r.after && typeof r.after === 'object' ? r.after : {};
  const m = r.meta && typeof r.meta === 'object' ? r.meta : {};
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])];
  const rows = keys.map((k) => [labelOf(k), valText(b[k]), r.after == null && Object.keys(b).length ? 'deleted' : valText(a[k])]);
  Object.keys(m).forEach((k) => rows.push([labelOf(k), '', valText(m[k])]));
  return rows;
}
const VERB = { delete: 'deleted', create: 'created', update: 'updated', publish: 'published', archive: 'archived', approve: 'approved', acknowledge: 'accepted', correct: 'corrected', upload: 'uploaded', reject: 'sent back' };
function auditSentence(r) {
  const last = String(r.action || '').split(/[._-]/).pop();
  const verb = VERB[last] || String(r.action || 'changed').replace(/[._-]+/g, ' ');
  const name = (r.before && (r.before.title || r.before.name)) || (r.after && (r.after.title || r.after.name)) || '';
  const what = `${r.module}${r.entityType ? ` (${labelOf(r.entityType)})` : ''}`;
  const extra = r.action === 'delete' || last === 'delete' ? ' It no longer exists, so there is no "after".' : '';
  return `${r.actor || 'Someone'} ${verb} the ${what}${name ? ` “${name}”` : ''} on ${new Date(r.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}.${extra}`;
}

export default function Security() {
  // 2026-12-27: one period filter (Today … Custom) instead of From / To boxes
  const [per, setPerRaw] = usePeriod('security', '7');
  const toFT = (p) => { const q = periodQuery(p); return q.from ? q : { from: '2024-01-01', to: iso(Date.now()) }; };
  const [f, setF] = useState(() => ({ ...toFT(per), user: '', q: '', module: 'all' }));
  const [applied, setApplied] = useState(f);
  const setPer = (p) => { setPerRaw(p); const n = { ...f, ...toFT(p) }; setF(n); setApplied(n); };
  const [open, setOpen] = useState(null);
  const [loginF, setLoginF] = useState('all');
  const { data, loading, err, reload } = useLoad(() => lmsApi.opsSecurity(applied), [JSON.stringify(applied)]);
  const [review, setReview] = useState(null); // alert being reviewed (LMS gaps PDF 2026-12-13 #11)
  const saveReview = async () => {
    if (!review.outcome) return message.error('Pick the outcome.');
    const r = await lmsApi.opsSecurityReview({ key: review.key, kind: review.kind, text: review.text, outcome: review.outcome, note: review.note });
    if (!r || r.success === false) return message.error((r && r.message) || 'Could not save the review.');
    message.success(r.message || 'Review saved.');
    setReview(null);
    reload();
  };
  const apply = (e) => {
    if (e) e.preventDefault();
    setApplied(f);
  };
  const auditText = (a) => `${when(a.at)} | ${a.eventId} | ${a.label} | ${a.change} | ${a.reason || ''}`;

  const logins = (data && data.logins) || [];
  const openN = logins.filter((l) => l.open).length;
  const newN = logins.filter((l) => l.newDevice || l.newIp).length;
  const shownLogins = logins.filter((l) => loginF === 'all' || (loginF === 'new' ? l.newDevice || l.newIp : l.open));

  return (
    <div className="mg sc">
      <div className="mg-hero sc-hero">
        <div className="mg-hero-l">
          <span className="mg-hero-ic"><SafetyOutlined /></span>
          <div style={{ minWidth: 0 }}>
            <span className="mg-kicker">Security · spec §18 · authorised roles only</span>
            <h1>Login monitoring &amp; audit</h1>
            <p>Who signed in, from which device and IP, and every recorded change. Signals are for review, not proof · scope / retention = D-09, D-15.</p>
          </div>
        </div>
        {data && (
          <div className="rp-hero-stats">
            <span><b>{(data && data.loginsTotal) || logins.length}</b><small>logins</small></span>
            <span><b>{openN}</b><small>open now</small></span>
            <span><b>{newN}</b><small>new device / IP</small></span>
            <span><b>{data.alerts.length}</b><small>alerts</small></span>
          </div>
        )}
      </div>
      <LearnerDevices />

      <PeriodFilter value={per} onChange={setPer} />
      {data && <InsightPanel title={data.loginsTotal > logins.length ? `Logins · latest ${logins.length} of ${data.loginsTotal}` : "Logins"} live rows={logins} dateOf={(l) => l.at} period={per} groups={LG_GROUPS} trend={['new']} onPick={(k) => setLoginF(k === 'new' ? 'new' : 'all')} picked={loginF === 'new' ? 'new' : null} donutTitle="Login devices" trendTitle="Logins per day"
        kpis={[{ label: 'Open now', value: openN, hint: 'active sessions' }, { label: 'Alerts', value: data.alerts.length, hint: 'to review', tone: data.alerts.length ? 'bad' : 'good' }, { label: 'Audit changes', value: (data.audit || []).length, hint: 'recorded' }]} />}
      <form className="rp-filters" onSubmit={apply}>
        <span className="mg-hd-ic g2"><FilterOutlined /></span>
        <div className="rp-f"><small>User / learner</small><Input prefix={<UserOutlined />} style={{ width: 210 }} placeholder="Name or email" value={f.user} onChange={(e) => setF({ ...f, user: e.target.value })} aria-label="User filter" /></div>
        <div className="rp-f"><small>Audit search</small><Input prefix={<SearchOutlined />} style={{ width: 240 }} placeholder="Actor, action, reason, event ID" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} aria-label="Audit search" /></div>
        <div className="rp-f"><small>Object</small><Select style={{ minWidth: 150 }} value={f.module} onChange={(v) => setF({ ...f, module: v })} options={[{ value: 'all', label: 'All objects' }, ...((data && data.modules) || []).map((m) => ({ value: m, label: m }))]} /></div>
        <Button type="primary" htmlType="submit" className="sc-apply">Apply</Button>
      </form>

      <Loading loading={loading} err={err} data={data}>
        {data && (
          <>
            <div className="mg-row sc-row">
              <section className="mg-card" aria-label="Login activity">
                <div className="mg-hd">
                  <span className="mg-hd-ic g3"><LoginOutlined /></span>
                  <div><b>Login activity · {logins.length}</b><small>Device + IP per session · “new” = not used in the last 30 days</small></div>
                  <span className="sc-seg">
                    {[['all', 'All'], ['new', `New · ${newN}`], ['open', `Open · ${openN}`]].map(([k, l]) => (
                      <button key={k} type="button" className={loginF === k ? 'on' : ''} onClick={() => setLoginF(k)}>{l}</button>
                    ))}
                  </span>
                </div>
                <div className="mg-card-body" style={{ padding: 0, gap: 0 }}>
                  {shownLogins.length === 0 && <div className="mg-empty">No logins here.</div>}
                  {shownLogins.map((l, i) => {
                    const flag = l.newDevice || l.newIp;
                    return (
                      <div className={`sc-login${flag ? ' new' : ''}`} key={i}>
                        <span className="mg-actor"><i>{String(l.user || '?').trim()[0]}</i></span>
                        <span className="sc-login-u"><b>{l.user}</b><small>{l.role || '—'} · {when(l.at)}</small></span>
                        <span className="sc-login-d">
                          <span className="sc-dev">{isMobile(l.device) ? <MobileOutlined /> : <DesktopOutlined />} {l.device || 'Unknown device'}</span>
                          {l.ip && <code>{l.ip}</code>}
                        </span>
                        <span className="sc-login-r">
                          {flag ? <span className="mg-pill mid">{l.newDevice ? 'New device' : 'New IP'}</span> : <span className="mg-pill ok">OK</span>}
                          <small className={l.open ? 'live' : ''}>{l.open ? <><i /> still open</> : l.minutes !== null ? `${l.minutes} min` : 'closed'}</small>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="mg-card" aria-label="Suspicious-pattern alerts">
                <div className="mg-hd">
                  <span className="mg-hd-ic g6"><AlertOutlined /></span>
                  <div><b>Suspicious-pattern alerts</b><small>Concurrent sessions and new devices / IPs</small></div>
                  {(() => {
                    const left = data.alerts.filter((a) => !a.review).length;
                    return <span className={`mg-pill ${left ? 'mid' : 'ok'}`}>{left ? `${left} to review` : data.alerts.length ? 'All reviewed' : 'All clear'}</span>;
                  })()}
                </div>
                <div className="mg-card-body">
                  {data.alerts.length === 0 ? (
                    <div className="mg-clear"><SafetyOutlined /><b>No alerts</b><span>No concurrent sessions or new devices in this range.</span></div>
                  ) : data.alerts.map((a) => (
                    <div className={`sc-alert ${/concurrent/i.test(a.kind) ? 'conc' : ''}`} key={a.key || a.text}>
                      <span className="sc-alert-ic">{/concurrent/i.test(a.kind) ? <WarningOutlined /> : isMobile(a.text) ? <MobileOutlined /> : <DesktopOutlined />}</span>
                      <span className="sc-alert-t">
                        <small>{a.kind}</small>
                        <b>{a.text}</b>
                        {a.review && <small style={{ color: '#047857' }}><CheckCircleOutlined /> {a.review.label} · {a.review.by}{a.review.role ? ` (${a.review.role})` : ''} · {when(a.review.at)}{a.review.note ? ` — ${a.review.note}` : ''}</small>}
                      </span>
                      {/* LMS gaps PDF 2026-12-13 #11: the Review button opens the review (Management / Support only) */}
                      {data.canReview ? (
                        <button type="button" className={`mg-pill ${a.review ? 'ok' : 'mid'}`} style={{ cursor: 'pointer', border: 0 }} onClick={() => setReview({ ...a, outcome: (a.review && a.review.outcome) || '', note: '' })}>
                          {a.review ? 'Reviewed' : 'Review'}
                        </button>
                      ) : (
                        <Tooltip title="Only Management or Support can review alerts"><span className="mg-pill">{a.review ? 'Reviewed' : 'Not reviewed'}</span></Tooltip>
                      )}
                    </div>
                  ))}
                </div>
                <div className="mg-foot">A new-device sign-in also emails the account owner · Ops reviews alerts, the decision is logged</div>
              </section>
            </div>

            <section className="mg-card mg-audit" aria-label="Audit log">
              <div className="mg-hd">
                <span className="mg-hd-ic g1"><AuditOutlined /></span>
                <div><b>Audit log · {data.audit.length}{data.auditTotal > data.audit.length ? ` of ${data.auditTotal}` : ''}</b><small>Append-only · nobody can edit or delete · click a row for the full record</small></div>
                <Button icon={<CopyOutlined />} onClick={() => copy(data.audit.map(auditText).join('\n'))}>Copy all</Button>
              </div>
              <div className="mg-tbl">
                <div className="mg-tr sc-tr mg-th"><span>Time</span><span>What happened</span><span>Old → new</span><span>Reason</span><span>Source</span><span>Event ID</span><span /></div>
                {data.audit.length === 0 && <div className="mg-empty">No matching events.</div>}
                {data.audit.map((a) => (
                  <div className="mg-tr sc-tr" key={a.id} role="button" tabIndex={0} onClick={() => setOpen(a)} onKeyDown={(e) => { if (e.key === 'Enter') setOpen(a); }}>
                    <span className="mg-time">{when(a.at)}</span>
                    <span className="mg-obj" title={a.label}>{a.label}</span>
                    <span className="mg-chg" title={a.change}>{a.change || '—'}</span>
                    <span className="mg-rsn" title={a.reason}>{a.reason || '—'}</span>
                    <span><span className={`sc-src ${a.source === 'job' ? 'job' : ''}`}>{a.source}</span></span>
                    <span><code className="sc-ev">{a.eventId}</code></span>
                    <span><Tooltip title="Copy this event"><Button size="small" type="text" icon={<CopyOutlined />} onClick={(e) => { e.stopPropagation(); copy(auditText(a)); }} /></Tooltip></span>
                  </div>
                ))}
              </div>
            </section>

            <section className="mg-card sc-ret" aria-label="Notice and retention">
              <div className="mg-hd">
                <span className="mg-hd-ic g4"><FieldTimeOutlined /></span>
                <div><b>Notice &amp; retention</b><small>How long each kind of record is kept</small></div>
                <span className="mg-pill none">D-09 · D-15</span>
              </div>
              <div className="sc-ret-grid">
                {data.retention.map((r) => (
                  (() => {
                  const [Ic, g] = /login/i.test(r.label) ? [LoginOutlined, 'g3'] : /audit/i.test(r.label) ? [AuditOutlined, 'g1'] : /record/i.test(r.label) ? [FieldTimeOutlined, 'g4'] : /proctor/i.test(r.label) ? [SafetyOutlined, 'g5'] : [LockOutlined, 'g2'];
                  return (
                    <div className="sc-ret-i" key={r.label}>
                      <span className={`sc-ret-ic ${g}`}><Ic /></span>
                      <div className="sc-ret-t"><small>{r.label}</small><b>{r.value}</b></div>
                    </div>
                  );
                })()
                ))}
              </div>
            </section>
          </>
        )}
      </Loading>

      <Modal open={!!open} onCancel={() => setOpen(null)} footer={null} width={680} centered destroyOnClose rootClassName="mg-modal">
        {open && (
          <div className="mg-m" style={{ userSelect: 'text' }}>
            <div className="mg-m-head sc-m-head">
              <span className="mg-act">{open.module}</span> <span className="mg-act2">{open.action}</span>
              <h3>{open.label}</h3>
              <span>{new Date(open.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST · by <b>{open.actor}</b>{open.role ? ` (${open.role})` : ''}</span>
            </div>
            <div className="mg-m-body">
              <div className="sc-m-kv">
                <span><small>Event ID</small><code>{open.eventId}</code></span>
                <span><small>Source</small><b>{open.source}</b></span>
              </div>
              {/* 2026-12-14: a plain sentence + a field table instead of "text, draft, 1, 0 → —" */}
              <div className="mg-m-cap">What happened</div>
              <div className="mg-m-box">{auditSentence(open)}</div>
              {(() => {
                const fields = auditFields(open);
                return fields.length ? (
                  <>
                    <div className="mg-m-cap">Details</div>
                    <table className="sc-diff">
                      <thead><tr><th>Field</th><th>Before</th><th>After</th></tr></thead>
                      <tbody>
                        {fields.map(([k, b, a]) => (
                          <tr key={k} className={b !== a ? 'chg' : ''}><td>{k}</td><td>{b}</td><td>{a}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                ) : null;
              })()}
              {open.reason && <><div className="mg-m-cap">Reason</div><div className="mg-m-box">{open.reason}</div></>}
              <details>
                <summary className="mg-m-cap" style={{ cursor: 'pointer' }}>Full record (technical)</summary>
                <pre className="sc-pre">{JSON.stringify({ before: open.before, after: open.after, meta: open.meta }, null, 2)}</pre>
              </details>
            </div>
            <div className="mg-m-foot" style={{ justifyContent: 'space-between' }}>
              <Button icon={<CopyOutlined />} onClick={() => copy(JSON.stringify(open, null, 2))}>Copy record</Button>
              <Button type="primary" icon={<CheckCircleOutlined />} onClick={() => setOpen(null)}>Close</Button>
            </div>
          </div>
        )}
      </Modal>
      <Modal open={!!review} title={review ? `Review · ${review.kind}` : ''} okText="Save review" onOk={saveReview} onCancel={() => setReview(null)} destroyOnClose>
        {review && (
          <div style={{ display: 'grid', gap: 10 }}>
            <div style={{ fontSize: 13 }}>{review.text}</div>
            {review.review && <div style={{ fontSize: 12, color: '#64748b' }}>Last review: {review.review.label} by {review.review.by} · {when(review.review.at)}</div>}
            <Select value={review.outcome || undefined} placeholder="Outcome" onChange={(v) => setReview({ ...review, outcome: v })} options={[{ value: 'genuine', label: 'Genuine — no action needed' }, { value: 'false_alarm', label: 'False alarm' }, { value: 'action_taken', label: 'Action taken' }]} />
            <Input.TextArea rows={3} value={review.note} onChange={(e) => setReview({ ...review, note: e.target.value })} placeholder={review.outcome === 'action_taken' ? 'What was done (required)' : 'Note (optional)'} />
            <div style={{ fontSize: 12, color: '#64748b' }}>Your name, role and the time are saved with the review in the audit log.</div>
          </div>
        )}
      </Modal>
    </div>
  );
}
