// Learner 360° — eligibility, policy acknowledgements, tickets & concerns and
// the support / communication timeline (LMS gaps PDF 2026-12-13 #10 / #17).
// Also builds the Excel / Word download of the whole 360° (same data as on screen).
import React, { useState } from 'react';
import dayjs from 'dayjs';
import { Card, Row, Chip } from './ui';
import { exportTable } from '../exportTable';

const fmt = (v) => (v ? dayjs(v).format('D MMM YYYY, h:mm A') : '—');
const td = { padding: '6px 8px', borderTop: '1px solid #e2e8f0', verticalAlign: 'top' };
const th = { padding: '6px 8px', textAlign: 'left', fontWeight: 600, color: '#475569', whiteSpace: 'nowrap' };
const ELIG = { ok: '', pending: 'Not yet', na: 'Not applicable', error: 'Couldn’t load' };

function Bars({ data, label }) {
  const max = Math.max(1, ...data.map((d) => d.n));
  return (
    <div aria-label={label} style={{ display: 'flex', gap: 6, alignItems: 'flex-end', height: 70 }}>
      {data.map((d) => (
        <div key={d.key} title={`${d.key}: ${d.n}`} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
          <span style={{ fontSize: 11, fontWeight: 700 }}>{d.n || ''}</span>
          <div style={{ width: '100%', height: `${(d.n / max) * 44}px`, minHeight: 2, background: d.n ? '#0e7490' : '#e2e8f0', borderRadius: 4 }} />
          <span style={{ fontSize: 10, color: '#64748b' }}>{d.key.length > 7 ? dayjs(d.key).format('D MMM') : dayjs(`${d.key}-01`).format('MMM')}</span>
        </div>
      ))}
    </div>
  );
}

export function Support360({ r }) {
  const [per, setPer] = useState('weekly');
  const s = r.support;
  if (!s && !(r.eligibility || []).length) return null;
  const tc = s ? s.ticketCounts : null;
  return (
    <>
      {(r.eligibility || []).length > 0 && (
        <Row className="g-rm">
          <Card title="Eligibility" i="target" sub="Same engine as the Eligibility page" style={{ flex: 1 }}>
            {r.eligibility.map((e) => (
              <div key={e.course} style={{ display: 'grid', gap: 6 }}>
                <b>{e.course} · {e.score}% of {e.threshold}% · {e.state}</b>
                <table style={{ width: '100%', fontSize: 12.5, borderCollapse: 'collapse' }}>
                  <thead><tr><th style={th}>Criterion</th><th style={th}>Achieved</th><th style={th}>Required</th><th style={th}>Note</th></tr></thead>
                  <tbody>
                    {e.items.map((i) => (
                      <tr key={i.label}>
                        <td style={td}>{i.label}</td>
                        <td style={td}>{i.status === 'ok' ? `${i.achieved}%` : ELIG[i.status] || '—'}</td>
                        <td style={td}>{i.required}%</td>
                        <td style={{ ...td, color: '#64748b' }}>{i.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </Card>
        </Row>
      )}
      {s && (
        <Row className="g-rm">
          <Card title="Policy acknowledgements" i="checkc" sub={`${s.policyCounts.acknowledged} of ${s.policyCounts.total} acknowledged`} style={{ flex: 1 }}>
            {s.policies.length === 0 ? <div className="g-empty">No policy has been assigned to this learner.</div> : (
              <table style={{ width: '100%', fontSize: 12.5, borderCollapse: 'collapse' }}>
                <thead><tr><th style={th}>Policy</th><th style={th}>Version</th><th style={th}>Status</th><th style={th}>Acknowledged</th></tr></thead>
                <tbody>
                  {s.policies.map((p, k) => (
                    <tr key={k}>
                      <td style={td}>{p.title}{p.kind !== 'Policy' ? <span style={{ color: '#64748b' }}> · {p.kind}</span> : ''}{p.mandatory ? '' : <span style={{ color: '#64748b' }}> · optional</span>}</td>
                      <td style={td}>v{p.version}</td>
                      <td style={td}><Chip tone={p.status === 'Acknowledged' ? 'ok' : 'wa'} dot>{p.status}</Chip></td>
                      <td style={td}>{fmt(p.acknowledgedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </Row>
      )}
      {s && (
        <Row className="g-rm">
          <Card title="Tickets & concerns" i="msg" sub="Every support ticket this learner raised" style={{ flex: 1 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 }}>
              {[['Total tickets', tc.total], ['Open', tc.open], ['Resolved', tc.resolved], ['Concerns raised', s.concernCounts.total]].map(([k, v]) => (
                <div key={k} style={{ background: '#f8fafc', borderRadius: 10, padding: 10 }}>
                  <div style={{ fontSize: 20, fontWeight: 700 }}>{v}</div>
                  <div style={{ fontSize: 12, color: '#64748b' }}>{k}</div>
                </div>
              ))}
            </div>
            {Object.keys(tc.byCategory).length > 0 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', fontSize: 12 }}>
                {Object.entries(tc.byCategory).map(([k, v]) => <Chip key={k}>{k} · {v}</Chip>)}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8 }} role="tablist" aria-label="Period">
              {[['weekly', 'Weekly (8 weeks)'], ['monthly', 'Monthly (6 months)']].map(([k, l]) => (
                <button key={k} type="button" role="tab" aria-selected={per === k} onClick={() => setPer(k)} style={{ border: `1px solid ${per === k ? '#0e7490' : '#e2e8f0'}`, background: per === k ? '#ecfeff' : '#fff', borderRadius: 8, padding: '4px 10px', cursor: 'pointer', fontSize: 12 }}>{l}</button>
              ))}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              <div><div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Tickets</div><Bars data={tc[per]} label={`Tickets ${per}`} /></div>
              <div><div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Concerns</div><Bars data={s.concernCounts[per]} label={`Concerns ${per}`} /></div>
            </div>
            {s.tickets.length > 0 && (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', fontSize: 12.5, borderCollapse: 'collapse', minWidth: 760 }}>
                  <thead><tr><th style={th}>Ticket</th><th style={th}>Raised</th><th style={th}>Category</th><th style={th}>Concern</th><th style={th}>Status</th><th style={th}>Owner</th><th style={th}>Resolution</th><th style={th}>Closed</th></tr></thead>
                  <tbody>
                    {s.tickets.map((t) => (
                      <tr key={t.id}>
                        <td style={td}><b>{t.code}</b></td>
                        <td style={td}>{fmt(t.created)}</td>
                        <td style={td}>{t.category}</td>
                        <td style={td}><b>{t.subject}</b>{t.description ? <div style={{ color: '#64748b' }}>{t.description}</div> : null}</td>
                        <td style={td}><Chip tone={['Resolved', 'Closed'].includes(t.status) ? 'ok' : 'wa'} dot>{t.status}</Chip></td>
                        <td style={td}>{t.owner || '—'}</td>
                        <td style={td}>{t.resolution || '—'}{t.resolvedBy ? <div style={{ color: '#64748b' }}>by {t.resolvedBy}</div> : null}</td>
                        <td style={td}>{fmt(t.resolvedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </Row>
      )}
      {s && s.timeline.length > 0 && (
        <Row className="g-rm">
          <Card title="Support & communication history" i="activity" sub="Tickets, replies, emails and concerns — newest first" style={{ flex: 1 }}>
            <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6, maxHeight: 360, overflow: 'auto' }}>
              {s.timeline.map((x, k) => (
                <li key={k} style={{ display: 'grid', gridTemplateColumns: '150px 150px 1fr', gap: 8, fontSize: 12.5, borderTop: k ? '1px solid #f1f5f9' : 0, paddingTop: k ? 6 : 0 }}>
                  <span style={{ color: '#64748b' }}>{fmt(x.at)}</span>
                  <b>{x.kind}{x.ref ? <span style={{ color: '#64748b', fontWeight: 400 }}> · {x.ref}</span> : null}</b>
                  <span>{x.text}{x.by ? <span style={{ color: '#64748b' }}> — {x.by}</span> : null}</span>
                </li>
              ))}
            </ol>
          </Card>
        </Row>
      )}
    </>
  );
}

// whole 360° as Excel / Word — the same data the screen shows
export function export360(r, format) {
  const L = r.learner;
  const s = r.support || {};
  const sections = [];
  sections.push({ title: 'Scores', columns: [{ key: 'k', label: 'Component', width: 24 }, { key: 'v', label: 'Score', width: 10, type: 'number' }, { key: 'b', label: 'Batch average', width: 12, type: 'number' }], rows: Object.keys(r.scores || {}).map((k) => ({ k, v: r.scores[k], b: r.batchAvg ? r.batchAvg[k] : '' })).concat([{ k: 'Total (hire-readiness)', v: r.total, b: r.batchAvg ? r.batchAvg.total : '' }]) });
  (r.eligibility || []).forEach((e) => sections.push({ title: `Eligibility — ${e.course} (${e.state})`, columns: [{ key: 'label', label: 'Criterion', width: 26 }, { key: 'a', label: 'Achieved', width: 12 }, { key: 'required', label: 'Required %', width: 10, type: 'number' }, { key: 'detail', label: 'Note', width: 30 }], rows: e.items.map((i) => ({ ...i, a: i.status === 'ok' ? `${i.achieved}%` : ELIG[i.status] || '' })) }));
  if (s.policies) sections.push({ title: 'Policy acknowledgements', columns: [{ key: 'title', label: 'Policy', width: 30 }, { key: 'kind', label: 'Type', width: 14 }, { key: 'version', label: 'Version', width: 8, type: 'number' }, { key: 'status', label: 'Status', width: 12 }, { key: 'acknowledgedAt', label: 'Acknowledged', width: 18, type: 'date' }], rows: s.policies });
  if (s.tickets) {
    sections.push({ title: `Tickets — total ${s.ticketCounts.total}, open ${s.ticketCounts.open}, resolved ${s.ticketCounts.resolved}; concerns ${s.concernCounts.total}`, columns: [{ key: 'code', label: 'Ticket', width: 11 }, { key: 'created', label: 'Raised', width: 17, type: 'date' }, { key: 'category', label: 'Category', width: 14 }, { key: 'subject', label: 'Concern', width: 26 }, { key: 'status', label: 'Status', width: 10 }, { key: 'owner', label: 'Owner', width: 14 }, { key: 'resolution', label: 'Resolution', width: 26 }, { key: 'resolvedAt', label: 'Closed', width: 17, type: 'date' }], rows: s.tickets });
    sections.push({ title: 'Tickets & concerns per week', columns: [{ key: 'key', label: 'Week from', width: 14 }, { key: 'n', label: 'Tickets', width: 10, type: 'number' }, { key: 'c', label: 'Concerns', width: 10, type: 'number' }], rows: s.ticketCounts.weekly.map((w, i) => ({ ...w, c: (s.concernCounts.weekly[i] || {}).n || 0 })) });
    sections.push({ title: 'Tickets & concerns per month', columns: [{ key: 'key', label: 'Month', width: 14 }, { key: 'n', label: 'Tickets', width: 10, type: 'number' }, { key: 'c', label: 'Concerns', width: 10, type: 'number' }], rows: s.ticketCounts.monthly.map((m, i) => ({ ...m, c: (s.concernCounts.monthly[i] || {}).n || 0 })) });
    sections.push({ title: 'Support & communication history', columns: [{ key: 'at', label: 'When', width: 17, type: 'date' }, { key: 'kind', label: 'What', width: 16 }, { key: 'ref', label: 'Ticket', width: 12 }, { key: 'text', label: 'Details', width: 44 }, { key: 'by', label: 'By', width: 14 }], rows: s.timeline });
  }
  const profile = [
    { k: 'Name', v: L.name }, { k: 'Email', v: L.email }, { k: 'Learner ID', v: L.learnerId }, { k: 'Course', v: L.course }, { k: 'Batch', v: L.batch }, { k: 'Mentor', v: L.mentor }, { k: 'Hire-readiness', v: r.total == null ? '—' : `${r.total} (${r.level ? r.level.label : ''})` }, { k: 'Rank', v: r.standing && r.standing.rank ? `${r.standing.rank} of ${r.standing.of}` : '—' },
  ];
  return exportTable(format, { title: `Learner 360° — ${L.name}`, sheetName: 'Profile', filters: [['Learner', L.name], ['Batch', L.batch || '—']], columns: [{ key: 'k', label: 'Field', width: 18 }, { key: 'v', label: 'Value', width: 50 }], rows: profile, sections }, `${L.name} - 360 report`);
}
