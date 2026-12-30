import { useCallback, useEffect, useState } from 'react';
import Ic from '../icons';
import { admin } from '../api';
import { Badge, StatusBadge, Filter, Modal, Spinner, ErrorBox, useToast, useDebounced, downloadBlob, n } from './ui';

// Admin › Students (design: Admin › Students)
const RANGES = [
  ['7', 'Last 7 days'],
  ['30', 'Last 30 days'],
  ['90', 'Last 90 days'],
  ['365', 'Last 12 months'],
];
export const registrationLink = () => `${window.location.origin}/assessment`;

export default function Students({ onOpen }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim(), 300);
  const [f, setF] = useState({ status: '', college: '', course: '', eligibility: '', days: '30' });
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [resend, setResend] = useState(null); // { count } | { sending } | null
  const [del, setDel] = useState(null); // { row, busy } | null
  const doDelete = async () => {
    setDel((d) => ({ ...d, busy: true }));
    try {
      await admin.removeStudent(del.row.id);
      toast(`${del.row.name} deleted.`);
      setDel(null);
      if (data && data.rows.length === 1 && page > 1) setPage((p) => p - 1);
      else load();
    } catch (e) {
      setDel((d) => ({ ...d, busy: false }));
      toast(e.message, true);
    }
  };

  const filters = { q: dq, ...f };
  const key = JSON.stringify(filters);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await admin.students({ ...JSON.parse(key), page, limit: 10 });
      setData(r);
      setError('');
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [key, page]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => setPage(1), [key]);

  const setFilter = (k) => (v) => setF((s) => ({ ...s, [k]: v }));
  const exportCsv = async () => {
    setExporting(true);
    try {
      const { blob, name } = await admin.exportCsv(filters);
      downloadBlob(blob, name);
    } catch (e) {
      toast(e.message, true);
    } finally {
      setExporting(false);
    }
  };
  const askResend = async () => {
    try {
      const r = await admin.resendLinks(filters, true);
      setResend({ count: r.count });
    } catch (e) {
      toast(e.message, true);
    }
  };
  const doResend = async () => {
    setResend((r) => ({ ...r, sending: true }));
    try {
      const r = await admin.resendLinks(filters, false);
      setResend(null);
      toast(`Link sent to ${r.sent} student${r.sent === 1 ? '' : 's'}${r.failed ? ` · ${r.failed} failed` : ''}.`, !!r.failed);
      load();
    } catch (e) {
      setResend((r) => ({ ...r, sending: false }));
      toast(e.message, true);
    }
  };
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(registrationLink());
      toast('Registration link copied.');
    } catch (e) {
      toast(registrationLink());
    }
  };

  const o = (data && data.options) || { statuses: [], colleges: [], courses: [], eligibility: [] };
  const from = data && data.total ? (data.page - 1) * data.size + 1 : 0;
  const to = data ? Math.min(data.total, data.page * data.size) : 0;

  return (
    <div className="hpa-page hpa-wide">
      <div className="hpa-head">
        <div>
          <h1>Students</h1>
          <p>{data ? `${data.title} · ${n(data.all)} registered` : 'Loading…'}</p>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="hpa-flt" onClick={copyLink} title={registrationLink()}>
            <Ic name="link" size={16} />
            Copy registration link
          </button>
          <button type="button" className="hpa-flt" onClick={exportCsv} disabled={exporting || !data || !data.total}>
            <Ic name="download" size={16} />
            {exporting ? 'Exporting…' : 'Export CSV'}
          </button>
          <button type="button" className="hpa-flt pri" onClick={askResend} disabled={!data || !data.total}>
            Resend links
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        <label className="hpa-flt" style={{ cursor: 'text' }}>
          <Ic name="search" size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, mobile, college" aria-label="Search students" />
          {q ? (
            <button type="button" onClick={() => setQ('')} aria-label="Clear search" style={{ border: 0, background: 'none', padding: 0, cursor: 'pointer', color: '#64748B', display: 'flex' }}>
              <Ic name="x" size={14} />
            </button>
          ) : null}
        </label>
        <Filter label="Status" value={f.status} onChange={setFilter('status')} options={o.statuses} />
        <Filter label="College" value={f.college} onChange={setFilter('college')} options={o.colleges} />
        <Filter label="Course" value={f.course} onChange={setFilter('course')} options={o.courses} />
        <Filter label="Eligibility" value={f.eligibility} onChange={setFilter('eligibility')} options={o.eligibility} />
        <Filter label="Registered" value={f.days} onChange={setFilter('days')} options={RANGES} allLabel="All time" />
      </div>

      {error ? <ErrorBox message={error} onRetry={load} /> : null}

      <div className="hpa-card" style={{ overflow: 'hidden' }}>
        {!data ? (
          <Spinner />
        ) : data.rows.length === 0 ? (
          <div className="hpa-empty">
            <b>{data.all ? 'No students match these filters' : 'No students yet'}</b>
            {data.all ? (
              <span>Try another filter{f.days ? ' or set Registered to All time' : ''}.</span>
            ) : (
              <span>
                Share the registration link with colleges: <a href={registrationLink()} target="_blank" rel="noreferrer">{registrationLink()}</a>
              </span>
            )}
          </div>
        ) : (
          <div className="hpa-stu" style={{ opacity: loading ? 0.6 : 1, transition: 'opacity .15s' }} aria-busy={loading}>
            <table>
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Mobile</th>
                  <th>College / Course</th>
                  <th>Registered</th>
                  <th>Status</th>
                  <th>Score</th>
                  <th>Eligibility</th>
                  <th>Flags</th>
                  <th>Attempt</th>
                  <th className="act" aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id} className="click" onClick={() => onOpen(r.id)}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span className="hpa-av">{r.initials}</span>
                        <div style={{ display: 'flex', flexDirection: 'column' }}>
                          <button
                            type="button"
                            className="hpa-name"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpen(r.id);
                            }}
                          >
                            {r.name}
                          </button>
                          {r.source === 'Interview' && (
                            <span className="hpa-src" title={`Aptitude test sent from HRMS › Interviews${r.invitedBy ? ` by ${r.invitedBy}` : ''}`}>
                              From interview{r.invitedBy ? ` · ${r.invitedBy}` : ''}
                            </span>
                          )}
                          {r.inLeads && (
                            <span className="hpa-src lead" title="Sent to Sales › New Lead with the college">In New Lead</span>
                          )}
                          <span style={{ fontSize: 12, color: '#64748B' }}>{r.email}</span>
                        </div>
                      </div>
                    </td>
                    <td>{r.mobile}</td>
                    <td className="wrap">
                      <span className="hpa-cc">
                        <b>{r.college || '—'}</b>
                        {r.course ? <small>{r.course}</small> : null}
                      </span>
                    </td>
                    <td>{r.registered}</td>
                    <td>
                      <StatusBadge status={r.status} />
                    </td>
                    <td>
                      <b style={{ color: '#0F172A' }}>{r.score == null ? '—' : r.score}</b>
                    </td>
                    <td>{r.eligibility ? <Badge tone={r.eligibility === 'Eligible' ? 'green' : 'grey'}>{r.eligibility}</Badge> : <Badge tone="none">—</Badge>}</td>
                    <td>
                      <span style={r.flags >= 3 ? { color: '#B91C1C', fontWeight: 700 } : r.flags > 0 ? { color: '#B45309', fontWeight: 700 } : { color: '#64748B' }}>{r.flags === 0 ? 'None' : `${r.flags} event${r.flags === 1 ? '' : 's'}`}</span>
                    </td>
                    <td>{r.attempt}</td>
                    <td className="act">
                      <button
                        type="button"
                        className="hpa-del"
                        title={`Delete ${r.name}`}
                        aria-label={`Delete ${r.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setDel({ row: r, busy: false });
                        }}
                      >
                        <Ic name="trash" size={16} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total ? (
          <div className="hpa-foot">
            <span>
              Showing {from}–{to} of {n(data.total)}
            </span>
            <span style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="hpa-flt" style={{ height: 34 }} disabled={data.page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>
                Previous
              </button>
              <button type="button" className="hpa-flt" style={{ height: 34 }} disabled={data.page >= data.pages || loading} onClick={() => setPage((p) => p + 1)}>
                Next
              </button>
            </span>
          </div>
        ) : null}
      </div>

      {del ? (
        <Modal title="Delete student?" onClose={() => !del.busy && setDel(null)}>
          <p>
            <b>{del.row.name}</b> ({del.row.email}) will be removed from Students, counts and reports, and their aptitude test link will stop working{del.row.status === 'Assessment Started' ? ' — the test they have open ends too' : ''}. The same email can register again.
          </p>
          <div className="acts">
            <button type="button" className="hpa-btn" onClick={() => setDel(null)} disabled={del.busy}>
              Cancel
            </button>
            <button type="button" className="hpa-btn danger" onClick={doDelete} disabled={del.busy}>
              <Ic name="trash" size={16} />
              {del.busy ? 'Deleting…' : 'Delete'}
            </button>
          </div>
        </Modal>
      ) : null}

      {resend ? (
        <Modal title="Resend aptitude test links" onClose={() => !resend.sending && setResend(null)}>
          {resend.count ? (
            <p>
              The aptitude test link will be emailed again to <b>{n(resend.count)}</b> student{resend.count === 1 ? '' : 's'} in the current filter who have not started yet. Their earlier links keep working; expired links get a fresh validity.
            </p>
          ) : (
            <p>Every student in the current filter has already started or finished the aptitude test — there is no one to send a link to.</p>
          )}
          <div className="acts">
            <button type="button" className="hpa-btn" onClick={() => setResend(null)} disabled={resend.sending}>
              {resend.count ? 'Cancel' : 'Close'}
            </button>
            {resend.count ? (
              <button type="button" className="hpa-btn pri" onClick={doResend} disabled={resend.sending}>
                <Ic name="send" size={16} />
                {resend.sending ? 'Sending…' : `Send to ${n(resend.count)}`}
              </button>
            ) : null}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
