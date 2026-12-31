// HRMS 360 › Phase 1 screens (Figma: Overview + People & organization).
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { DownloadOutlined, UploadOutlined, PlusOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import SPEC from './spec.generated';
import ModuleScreen, { Kpi, Bars, TopBar } from './ModuleScreen';
import { api, Pill, Person, Toasts, dash, fmtDate, money, toast } from './ui';
import './hr360.css';

const byKey = (opts) => Object.fromEntries(((opts && opts.people) || []).map((p) => [p.key, p]));
const personCol = (label = 'Employee', sub) => ({
  label,
  value: (r) => r.name,
  render: (r) => <Person name={r.name || '—'} sub={sub ? sub(r) : r.email} />,
});
const statusCol = { label: 'Status', value: (r) => r.statusLabel || r.status, render: (r) => <Pill>{r.statusLabel || r.status}</Pill>, type: 'enum' };
const moneyCol = (label, get) => ({ label, value: get, render: (r) => (typeof get(r) === 'number' ? money(get(r)) : dash(get(r))), csv: get, type: 'number' });

// ---------------------------------------------------------------- Executive overview
export function Dashboard({ ctx }) {
  const spec = SPEC.dashboard;
  const navigate = useNavigate();
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const load = useCallback(() => {
    setErr(null);
    api.screen('overview').then((r) => (r && r.success ? setD(r.result) : setErr((r && r.message) || 'Could not load the overview.')));
  }, []);
  useEffect(() => {
    load();
  }, [load, ctx.reloadKey]);
  const max = d ? Math.max(4, ...d.growth.flatMap((g) => [g.current, g.previous])) : 4;
  const top = Math.ceil(max / 4) * 4;
  const range = d && d.growth.length ? `${d.growth[0].label} – ${d.growth[d.growth.length - 1].label} ${new Date().getFullYear()}` : '';
  const ICON = { payroll: '✓', probation: '◷', documents: '▤', approvals: '!' };
  return (
    <div className="h3">
      <Toasts />
      <TopBar crumb="OVERVIEW" people={ctx.opts ? ctx.opts.people : []} />
      <div className="h3-head">
        <div>
          <div className="h3-eyebrow">OVERVIEW</div>
          <h1 className="h3-title">{spec.title}</h1>
          <p className="h3-sub">{spec.subtitle}</p>
        </div>
        <div className="h3-actions">
          <button type="button" className="h3-btn" onClick={() => navigate('/hr/people/employees')}>
            <DownloadOutlined /> Export
          </button>
          <button type="button" className="h3-btn" onClick={() => ctx.open('import')}>
            <UploadOutlined /> Import
          </button>
          <button type="button" className="h3-btn pri" onClick={() => ctx.open('add')}>
            <PlusOutlined /> New record
          </button>
        </div>
      </div>
      <div className="h3-kpis">
        {spec.kpis.map((k, i) => (
          <Kpi key={k.label} spec={k} data={d && d.kpis[i]} onClick={[() => navigate('/hr/people/employees'), null, null, null][i] || undefined} />
        ))}
      </div>
      {err && (
        <div className="h3-err">
          {err}
          <button type="button" className="h3-btn sm" onClick={load}>
            Retry
          </button>
        </div>
      )}
      <div className="h3-row2" style={{ gridTemplateColumns: 'minmax(0,674fr) minmax(0,462fr)' }}>
        <div className="h3-card h3-card-pad">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div>
              <h3 className="h3-card-title">Workforce growth</h3>
              <div className="h3-card-sub">Monthly headcount trend · {range}</div>
            </div>
            <button type="button" className="h3-btn" style={{ width: 125 }} onClick={() => navigate('/hr/overview/analytics')}>
              View analytics
            </button>
          </div>
          <div className="h3-legend">
            <span className="cur">Current period</span>
            <span className="prev">Previous period</span>
          </div>
          {d ? (
            <div className="h3-chart">
              <div className="h3-chart-y">
                {[top, (top * 3) / 4, top / 2, top / 4, 0].map((v) => (
                  <span key={v}>{Math.round(v)}</span>
                ))}
              </div>
              <div className="h3-chart-plot">
                {d.growth.map((g) => (
                  <div className="h3-chart-grp" key={g.label}>
                    <i style={{ height: `${(g.current / top) * 100}%` }} data-v={`${g.label}: ${g.current}`} />
                    <i className="prev" style={{ height: `${(g.previous / top) * 100}%` }} data-v={`${g.label} last year: ${g.previous}`} />
                    <span>{g.label}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="h3-skel" style={{ height: 230, marginTop: 18 }} />
          )}
        </div>
        <div className="h3-card h3-card-pad">
          <h3 className="h3-card-title">Workforce distribution</h3>
          <div className="h3-card-sub">Share by department</div>
          {d ? <Bars rows={d.distribution.slice(0, 6)} /> : <div className="h3-skel" style={{ height: 230, marginTop: 18 }} />}
        </div>
      </div>
      <div className="h3-row2" style={{ gridTemplateColumns: 'minmax(0,674fr) minmax(0,462fr)' }}>
        <div className="h3-card h3-card-pad">
          <h3 className="h3-card-title">Attendance this month</h3>
          <div className="h3-card-sub">{d ? `Daily scheduled employee-days · ${d.attendanceNote}` : 'Daily scheduled employee-days'}</div>
          {d ? <Bars rows={d.attendance} /> : <div className="h3-skel" style={{ height: 180, marginTop: 18 }} />}
        </div>
        <div className="h3-card h3-card-pad">
          <h3 className="h3-card-title">Needs your attention</h3>
          <div className="h3-card-sub">Approval and lifecycle exceptions</div>
          <div style={{ marginTop: 12 }}>
            {(d ? d.attention : []).map((a) => (
              <div className="h3-att-item" key={a.key}>
                <span className="h3-att-ic">{ICON[a.key]}</span>
                <div>
                  <b>{a.title}</b>
                  <small>{a.sub}</small>
                </div>
                <button type="button" className="h3-btn" onClick={() => navigate(a.to)}>
                  View
                </button>
              </div>
            ))}
            {!d && [0, 1, 2, 3].map((i) => <div key={i} className="h3-skel" style={{ height: 34, margin: '12px 0' }} />)}
          </div>
        </div>
      </div>
      <div className="h3-foot" style={{ padding: '18px 0 0' }}>
        <span className="h3-count">© HRMS 360 · Live CRM data</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Workforce planning
export function Workforce({ ctx }) {
  const navigate = useNavigate();
  const columns = useMemo(
    () => [
      { label: 'Position', value: (r) => r.position, render: (r) => <b>{r.position}</b> },
      { label: 'Department', value: (r) => r.department, type: 'enum' },
      { label: 'Location', value: (r) => r.location },
      moneyCol('Budgeted', (r) => r.budgeted),
      { label: 'Filled', value: (r) => r.filled, type: 'number' },
      { label: 'Vacancies', value: (r) => r.vacancies, type: 'number' },
      statusCol,
    ],
    []
  );
  return (
    <ModuleScreen
      specId="workforce"
      load={useCallback(() => api.screen('workforce'), [])}
      columns={columns}
      filters={{ Department: (r) => r.department, Location: (r) => r.location }}
      tabMatch={(r, t) => (t === 'Pending' || t === 'In progress' ? r.vacancies > 0 : t === 'Active' || t === 'Approved' ? !r.vacancies : false)}
      onPrimary={() => ctx.open('add')}
      primaryLabel="+ Add employee"
      onRowClick={(r) => navigate(`/hr/people/employees?q=${encodeURIComponent(r.position)}`)}
      rowMenu={(r) => [
        { label: 'View employees', onClick: () => navigate(`/hr/people/employees?q=${encodeURIComponent(r.position)}`) },
        { label: 'Open hiring pipeline', onClick: () => navigate('/hr/talent-acquisition/recruitment') },
      ]}
      reloadKey={ctx.reloadKey}
      people={ctx.opts ? ctx.opts.people : []}
    />
  );
}

// ---------------------------------------------------------------- People analytics
export function Analytics({ ctx }) {
  const columns = useMemo(
    () => [
      { label: 'Metric', value: (r) => r.metric, render: (r) => <b>{r.metric}</b> },
      { label: 'Current', value: (r) => r.current, type: 'number' },
      { label: 'Previous', value: (r) => r.previous, type: 'number' },
      { label: 'Change', value: (r) => r.change, render: (r) => (r.change === null ? '—' : `${r.change > 0 ? '+' : ''}${r.change}`), type: 'number' },
      { label: 'Owner', value: (r) => r.owner },
      statusCol,
    ],
    []
  );
  return (
    <ModuleScreen
      specId="analytics"
      load={useCallback(() => api.screen('analytics'), [])}
      columns={columns}
      tabMatch={(r, t) => (t === 'Active' || t === 'Approved' ? r.status === 'Active' : t === 'Pending' ? r.status === 'Pending' : t === 'In progress' ? r.statusLabel === 'Rising' || r.statusLabel === 'Falling' : false)}
      reloadKey={ctx.reloadKey}
      people={ctx.opts ? ctx.opts.people : []}
    />
  );
}

// ---------------------------------------------------------------- Employee directory
export function Directory({ ctx }) {
  const columns = useMemo(
    () => [
      personCol('Employee'),
      { label: 'Employee ID', value: (r) => r.employeeId },
      { label: 'Department', value: (r) => r.department, type: 'enum' },
      { label: 'Designation', value: (r) => r.designation, render: (r) => (r.batches && r.batches.length ? (
          <span style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.3, fontSize: 11 }}>
            {r.designation || '—'}
            <small style={{ color: '#5046e5', fontWeight: 600, fontSize: 10 }} title={r.batches.map((b) => b.name).join(', ')}>{r.batches.length} batch{r.batches.length > 1 ? 'es' : ''}</small>
          </span>
        ) : (r.designation || '—')) },
      { label: 'Location', value: (r) => r.location, type: 'enum' },
      { label: 'Batches', value: (r) => (r.batches || []).map((b) => b.name).join(', '), hidden: true },
      { label: 'Employment type', value: (r) => r.employmentType, type: 'enum' },
      { label: 'Attendance', value: (r) => (r.attendance === null ? '' : `${r.attendance}%`), sortValue: (r) => (r.attendance === null ? -1 : r.attendance), type: 'number', render: (r) => (r.attendance === null ? <span style={{ color: '#94A3B8' }}>Not tracked</span> : `${r.attendance}%`) },
      statusCol,
      { label: 'Company', value: (r) => r.company, hidden: true },
      { label: 'Manager', value: (r) => r.manager, hidden: true },
      { label: 'Joining date', value: (r) => r.joinDate, render: (r) => fmtDate(r.joinDate), type: 'date', hidden: true },
      { label: 'Email', value: (r) => r.email, hidden: true },
      { label: 'Phone', value: (r) => r.phone, hidden: true },
    ],
    []
  );
  return (
    <ModuleScreen
      specId="employees"
      load={useCallback(() => api.screen('directory'), [])}
      columns={columns}
      filters={{ Company: (r) => r.company, Department: (r) => r.department, Location: (r) => r.location }}
      searchExtra={(r) => [r.jobTitle, r.role, ...(r.batches || []).map((b) => b.name)].join(' ')}
      tabMatch={(r, t) => (t === 'Probation' ? !!r.probation && r.status === 'Active' : t === 'Notice period' ? r.status === 'Notice Period' : t === 'On leave' ? r.status === 'On Leave' : r.status === t)}
      kpiTabs={['All', 'Active', 'Probation', 'Notice period']}
      onPrimary={() => ctx.open('add')}
      onImport={() => ctx.open('import')}
      onRowClick={(r) => ctx.open('profile', { personKey: r.key })}
      rowMenu={(r) => [
        { label: 'Open 360° profile', onClick: () => ctx.open('profile', { personKey: r.key }) },
        { label: 'Edit record', disabled: !ctx.canEdit, onClick: () => ctx.open('profile', { personKey: r.key, startTab: 'Employment' }) },
        { label: 'Upload document', disabled: !ctx.canEdit, onClick: () => ctx.open('document', { personKey: r.key }) },
        { label: 'New movement', disabled: !ctx.canEdit, onClick: () => ctx.open('movement', { personKey: r.key }) },
      ]}
      cardOf={(r) => <Person name={r.name} sub={r.designation} />}
      reloadKey={ctx.reloadKey}
      people={ctx.opts ? ctx.opts.people : []}
    />
  );
}

// ---------------------------------------------------------------- Organization structure
export function Org({ ctx }) {
  const navigate = useNavigate();
  const columns = useMemo(
    () => [
      { label: 'Organization unit', value: (r) => r.unit, render: (r) => <b>{r.unit}</b> },
      { label: 'Parent unit', value: (r) => r.parent },
      { label: 'Department head', value: (r) => r.head, render: (r) => (r.head && r.head !== '—' ? <Person name={r.head} sub="" /> : '—') },
      { label: 'Location', value: (r) => r.location },
      { label: 'Headcount', value: (r) => r.headcount, type: 'number' },
      moneyCol('Cost centre', (r) => r.costCentre),
      statusCol,
    ],
    []
  );
  const renderMid = (data) => {
    const rows = (data && data.rows) || [];
    const units = rows.length;
    const headed = rows.filter((r) => r.head && r.head !== '—').length;
    const hiring = rows.filter((r) => r.vacancies).length;
    const steps = [
      { label: 'Legal entities', state: 'done', count: data ? data.kpis[0].value : undefined },
      { label: 'Departments', state: units ? 'done' : 'todo', count: units },
      { label: 'Department heads', state: headed === units && units ? 'done' : 'current', count: `${headed}/${units}` },
      { label: 'Positions', state: hiring ? 'current' : 'done', count: hiring ? `${hiring} hiring` : undefined },
      { label: 'Cost centres', state: 'todo' },
      { label: 'Publish chart', state: 'todo' },
    ];
    return (
      <div className="h3-card h3-card-pad" style={{ marginTop: 19 }}>
        <h3 className="h3-card-title">{(SPEC.org.mid && SPEC.org.mid[0] && SPEC.org.mid[0].title) || 'Organization setup'}</h3>
        <div className="h3-card-sub">{(SPEC.org.mid && SPEC.org.mid[0] && SPEC.org.mid[0].sub) || 'Review, approval and evidence tracking'}</div>
        <div className="h3-steps">
          {steps.map((s, j) => (
            <div key={s.label} className={`h3-step ${s.state}`}>
              <b>{j + 1}</b>
              {s.label}
              {s.count !== undefined ? ` · ${s.count}` : ''}
            </div>
          ))}
        </div>
      </div>
    );
  };
  return (
    <ModuleScreen
      specId="org"
      load={useCallback(() => api.screen('org'), [])}
      columns={columns}
      filters={{ Company: (r) => r.parent, 'Legal entity': (r) => r.parent, Department: (r) => r.unit }}
      tabMatch={(r, t) => (t === 'Active' || t === 'Approved' ? r.status === 'Active' : t === 'Pending' || t === 'In progress' ? r.status === 'In progress' : false)}
      renderMid={renderMid}
      onRowClick={(r) => navigate(`/hr/people/employees?q=${encodeURIComponent(r.q || r.unit)}`)}
      rowMenu={(r) => [
        { label: 'View employees', onClick: () => navigate(`/hr/people/employees?q=${encodeURIComponent(r.q || r.unit)}`) },
        ...(r.head && r.head !== '—' ? [{ label: 'Open head profile', onClick: () => ctx.openByName(r.head) }] : []),
      ]}
      reloadKey={ctx.reloadKey}
      people={ctx.opts ? ctx.opts.people : []}
    />
  );
}

// ---------------------------------------------------------------- Employee movements
export function Movements({ ctx }) {
  const map = byKey(ctx.opts);
  const columns = useMemo(
    () => [
      personCol('Employee', (r) => r.field),
      { label: 'Movement type', value: (r) => r.movementType, type: 'enum' },
      { label: 'Current assignment', value: (r) => r.fromValue },
      { label: 'New assignment', value: (r) => r.toValue, render: (r) => <b>{r.toValue}</b> },
      { label: 'Effective date', value: (r) => r.effectiveDate, render: (r) => fmtDate(r.effectiveDate), type: 'date' },
      { label: 'Approver', value: (r) => r.approver },
      statusCol,
    ],
    []
  );
  const decide = async (r, decision, reload) => {
    const res = await api.decideMovement(r.id, decision);
    if (res && res.success) {
      toast(`Movement ${decision.toLowerCase()}`);
      reload();
      ctx.refresh();
    } else if (res && res.message) toast(res.message, true);
  };
  return (
    <ModuleScreen
      specId="lifecycle"
      load={useCallback(() => api.screen('movements'), [])}
      columns={columns}
      filters={{ Company: (r) => (map[r.personKey] || {}).company, Department: (r) => (map[r.personKey] || {}).department, 'Movement type': (r) => r.movementType }}
      tabMatch={(r, t) => (t === 'Approved' ? ['Approved', 'Completed'].includes(r.rawStatus) : r.status === t)}
      kpiTabs={['Pending']}
      onPrimary={ctx.canEdit ? () => ctx.open('movement') : undefined}
      primaryLabel="+ New movement"
      onRowClick={(r) => r.personKey && ctx.open('profile', { personKey: r.personKey, startTab: 'History' })}
      rowMenu={(r, reload) => [
        { label: 'Open 360° profile', disabled: !r.personKey, onClick: () => ctx.open('profile', { personKey: r.personKey }) },
        ...(r.rawStatus === 'Pending' && ctx.canEdit
          ? [
              { label: 'Approve', onClick: () => decide(r, 'Approved', reload) },
              { label: 'Reject', danger: true, onClick: () => decide(r, 'Rejected', reload) },
            ]
          : []),
      ]}
      personRow="Use + New movement for a transfer, promotion, confirmation or contract renewal. It is applied to the record on its effective date after approval."
      reloadKey={ctx.reloadKey}
      people={ctx.opts ? ctx.opts.people : []}
    />
  );
}

// ---------------------------------------------------------------- Document vault
// 2026-12-28 (user ask: one name kept repeating): one row per employee. Every document they
// have — and every required one still missing — is a chip inside the row. Click a chip to open
// that file (or upload the missing one); the row menu verifies / rejects each document.
const DOC_TONE = { Verified: 'ok', Pending: 'wait', 'Expiring soon': 'warn', Expired: 'bad', Rejected: 'bad', Missing: 'miss' };
function DocChips({ r, onOpen, onUpload, canEdit }) {
  return (
    <div className="h3-dchips">
      {r.docs.map((d) => (
        <button key={d.id} type="button" className={`h3-dchip ${DOC_TONE[d.status] || 'wait'}`} title={`${d.document} · ${d.status}${d.expiryDate ? ` · expires ${fmtDate(d.expiryDate)}` : ''}${d.fileId || d.fileUrl ? ' — click to open' : ''}`} onClick={(e) => { e.stopPropagation(); onOpen(d); }}>
          <i />
          {d.document}
        </button>
      ))}
      {r.missingDocs.map((t) => (
        <button key={t} type="button" className="h3-dchip miss" disabled={!canEdit} title={`${t} is missing${canEdit ? ' — click to upload' : ''}`} onClick={(e) => { e.stopPropagation(); onUpload(t); }}>
          <i />
          {t}
        </button>
      ))}
      {!r.docs.length && !r.missingDocs.length ? <span className="h3-dnone">No documents</span> : null}
    </div>
  );
}
export function Documents({ ctx }) {
  const map = byKey(ctx.opts);
  const upload = (r, docType) => ctx.canEdit && ctx.open('document', { personKey: r.personKey, docType });
  const openFile = (d) => {
    if (d.fileUrl) window.open(d.fileUrl, '_blank', 'noopener');
    else if (d.fileId) ctx.download(d.fileId);
    else toast('No file attached to this document');
  };
  const columns = useMemo(
    () => [
      personCol('Employee', (r) => (map[r.personKey] || {}).designation || (map[r.personKey] || {}).department || `${r.uploaded} document${r.uploaded === 1 ? '' : 's'}`),
      { label: 'Documents', value: (r) => r.document, render: (r) => <DocChips r={r} canEdit={ctx.canEdit} onOpen={openFile} onUpload={(t) => upload(r, t)} />, csv: (r) => r.document },
      {
        label: 'Verified',
        value: (r) => `${r.verified}/${r.uploaded + r.missingDocs.length}`,
        render: (r) => {
          const total = r.uploaded + r.missingDocs.length;
          const pct = total ? Math.round((r.verified / total) * 100) : 0;
          return (
            <div className="h3-dprog" title={`${r.verified} verified · ${r.pendingDocs} pending · ${r.missingDocs.length} missing`}>
              <b>{r.verified}/{total} verified</b>
              <span><i style={{ width: `${pct}%` }} /></span>
            </div>
          );
        },
      },
      { label: 'Missing', value: (r) => r.missingDocs.length, render: (r) => (r.missingDocs.length ? <span className="h3-dmiss">{r.missingDocs.length} missing</span> : <span className="h3-dfull">All required</span>), type: 'number' },
      { label: 'Next expiry', value: (r) => r.expiryDate, render: (r) => fmtDate(r.expiryDate), type: 'date' },
      { label: 'Verifier', value: (r) => r.verifier },
      statusCol,
    ],
    [map, ctx.canEdit]
  );
  const setStatus = async (d, status, reload) => {
    const res = await api.documentStatus(d.id, status);
    if (res && res.success) {
      toast(`${d.document} marked ${status.toLowerCase()}`);
      reload();
    }
  };
  return (
    <ModuleScreen
      specId="documents"
      load={useCallback(() => api.screen('documents'), [])}
      columns={columns}
      filters={{ Employee: (r) => r.name, Department: (r) => (map[r.personKey] || {}).department, 'Document type': (r) => r.docs.map((d) => d.category).concat(r.missingDocs) }}
      tabMatch={(r, t) => (t === 'Pending' ? r.pendingDocs > 0 : t === 'Missing' ? r.missing : t === 'Expiring soon' ? r.expiringDocs > 0 : t === 'Verified' ? r.uploaded > 0 && r.verified === r.uploaded && !r.missing : r.status === t)}
      kpiTabs={['All', 'Pending', 'Expiring soon', 'Missing']}
      onPrimary={ctx.canEdit ? () => ctx.open('document') : undefined}
      primaryLabel="+ Upload document"
      onRowClick={(r) => (r.personKey ? ctx.open('profile', { personKey: r.personKey, startTab: 'Documents' }) : r.missing && upload(r, r.missingDocs[0]))}
      rowMenu={(r, reload) => [
        ...(r.personKey ? [{ label: 'Open all documents (360° profile)', onClick: () => ctx.open('profile', { personKey: r.personKey, startTab: 'Documents' }) }] : []),
        ...r.missingDocs.map((t) => ({ label: `Upload ${t}`, disabled: !ctx.canEdit, onClick: () => upload(r, t) })),
        ...r.docs.flatMap((d) => [
          { label: `Open ${d.document}`, disabled: !d.fileId && !d.fileUrl, onClick: () => openFile(d) },
          ...(d.rawStatus !== 'Verified' ? [{ label: `Verify ${d.document}`, disabled: !ctx.canEdit, onClick: () => setStatus(d, 'Verified', reload) }] : []),
          ...(d.rawStatus !== 'Rejected' ? [{ label: `Reject ${d.document}`, danger: true, disabled: !ctx.canEdit, onClick: () => setStatus(d, 'Rejected', reload) }] : []),
        ]),
      ]}
      reloadKey={ctx.reloadKey}
      people={ctx.opts ? ctx.opts.people : []}
    />
  );
}

// ---------------------------------------------------------------- Data quality centre
// 2026-12-28: one row per employee — every open issue is a chip inside it (red = high).
const SEV_TONE = { High: 'bad', Medium: 'warn', Low: 'wait', Normal: 'wait' };
export function Quality({ ctx }) {
  const map = byKey(ctx.opts);
  const fixTab = (field) => (field === 'Phone' ? 'Personal' : 'Employment');
  const columns = useMemo(
    () => [
      personCol('Employee', (r) => (map[r.personKey] || {}).designation || `${r.issues} issue${r.issues === 1 ? '' : 's'}`),
      {
        label: 'Issues',
        value: (r) => r.issue,
        csv: (r) => r.issue,
        render: (r) => (
          <div className="h3-dchips">
            {r.items.slice(0, 4).map((x) => (
              <button key={x.issue} type="button" className={`h3-dchip ${SEV_TONE[x.severity] || 'wait'}`} title={`${x.severity} — click to fix in the 360° profile`} onClick={(e) => { e.stopPropagation(); ctx.open('profile', { personKey: r.personKey, startTab: fixTab(x.field) }); }}>
                <i />
                {x.issue}
              </button>
            ))}
            {r.items.length > 4 && (
              <span className="h3-dchip more" title={r.items.slice(4).map((x) => x.issue).join('\n')}>
                +{r.items.length - 4} more
              </span>
            )}
          </div>
        ),
      },
      { label: 'Open', value: (r) => r.issues, render: (r) => <span className={r.severity === 'High' ? 'h3-dmiss' : 'h3-dwarn'}>{r.issues} open</span>, type: 'number' },
      { label: 'Severity', value: (r) => r.severity, render: (r) => <Pill>{r.severity}</Pill>, type: 'enum' },
      { label: 'Owner', value: (r) => r.owner },
      { label: 'Last updated', value: (r) => r.updated, render: (r) => fmtDate(r.updated), type: 'date' },
      statusCol,
    ],
    [map]
  );
  return (
    <ModuleScreen
      specId="quality"
      load={useCallback(() => api.screen('quality'), [])}
      columns={columns}
      filters={{ Company: (r) => (map[r.personKey] || {}).company, Department: (r) => (map[r.personKey] || {}).department, Field: (r) => r.fields }}
      tabMatch={(r, t) => (t === 'Ready' ? false : t === 'In progress' ? r.severity === 'Medium' : r.status === t)}
      onRowClick={(r) => ctx.open('profile', { personKey: r.personKey, startTab: fixTab(r.items[0] && r.items[0].field) })}
      rowMenu={(r) => r.items.map((x) => ({ label: `Fix: ${x.issue}`, onClick: () => ctx.open('profile', { personKey: r.personKey, startTab: fixTab(x.field) }) }))}
      personRow="No data quality issues. Every record is complete."
      reloadKey={ctx.reloadKey}
      people={ctx.opts ? ctx.opts.people : []}
    />
  );
}
