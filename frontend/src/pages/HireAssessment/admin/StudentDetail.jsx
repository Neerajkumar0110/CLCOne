import { useCallback, useEffect, useRef, useState } from 'react';
import { API_BASE_URL } from '@/config/serverApiConfig';
import Ic from '../icons';
import { admin } from '../api';
import { Badge, StatusBadge, Modal, Spinner, ErrorBox, useToast, fmtDT } from './ui';

// Admin › Student detail + proctoring log (design: Admin › Student detail)
const TONE = { red: '#B91C1C', amber: '#B45309' };
const fmtSize = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((b || 0) / 1024))} KB`);
const shortUrl = (u) => String(u || '').replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');

// one camera photo / screenshot, loaded with the admin login (an <img> can't send it)
function Shot({ id, eid, kind, label }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let u = '';
    let alive = true;
    admin
      .evidence(id, eid, kind)
      .then((b) => {
        if (!alive) return;
        u = URL.createObjectURL(b);
        setUrl(u);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      if (u) URL.revokeObjectURL(u);
    };
  }, [id, eid, kind]);
  return (
    <figure style={{ margin: 0, display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      <figcaption style={{ fontSize: 12, fontWeight: 600, color: '#64748B' }}>{label}</figcaption>
      {url ? (
        <a href={url} target="_blank" rel="noreferrer" title="Open full size">
          <img src={url} alt={label} style={{ width: '100%', borderRadius: 10, border: '1px solid #E2E8F0', display: 'block', background: '#0F172A' }} />
        </a>
      ) : (
        <div style={{ height: 120, borderRadius: 10, border: '1px solid #E2E8F0', background: '#F8FAFC', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, color: '#64748B' }}>{failed ? 'Could not load' : 'Loading…'}</div>
      )}
    </figure>
  );
}

const clockOf = (sec) => {
  const s = Math.max(0, Math.round(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const x = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
};

// the full screen recording: one video per screen share, from the moment the
// student shared the screen until the test was over (services/hr/hireRecording.js).
// Every proctoring event inside it is a jump-to button.
function ScreenRecording({ list, events, running }) {
  const [pick, setPick] = useState(0);
  const [err, setErr] = useState('');
  const ref = useRef(null);
  const fixing = useRef(false);
  const parts = list || [];
  const cur = parts[Math.min(pick, parts.length - 1)];
  useEffect(() => setErr(''), [pick]);
  // a browser-made WebM has no length in its header: run to the end once so the bar can seek
  const onMeta = () => {
    const v = ref.current;
    if (v && v.duration === Infinity) {
      fixing.current = true;
      v.currentTime = 1e101;
    }
  };
  const onTime = () => {
    const v = ref.current;
    if (v && fixing.current && v.duration !== Infinity) {
      fixing.current = false;
      v.currentTime = 0;
    }
  };
  const jump = (sec) => {
    const v = ref.current;
    if (!v) return;
    v.currentTime = Math.max(0, sec - 3);
    v.play().catch(() => {});
  };
  const inPart = cur ? (events || []).filter((e) => e.atMs && e.atMs >= cur.startMs - 2000 && e.atMs <= cur.startMs + cur.seconds * 1000 + 10000) : [];
  return (
    <section className="hpa-card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <b style={{ fontSize: 15 }}>Screen recording</b>
        <span style={{ fontSize: 12, color: '#64748B' }}>{parts.length ? `${parts.length} recording${parts.length > 1 ? 's' : ''} · ${clockOf(parts.reduce((t, p) => t + p.seconds, 0))} in all` : ''}</span>
      </div>
      {!parts.length ? (
        <div style={{ fontSize: 13, color: '#64748B' }}>The recording starts when the student shares the entire screen in the system check, and appears here as it arrives.</div>
      ) : (
        <>
          {parts.length > 1 ? (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {parts.map((p, i) => (
                <button key={p.part} type="button" className={`hpa-chip${i === pick ? ' on' : ''}`} onClick={() => setPick(i)} style={{ padding: '6px 12px', borderRadius: 999, border: `1px solid ${i === pick ? '#4F46E5' : '#E2E8F0'}`, background: i === pick ? '#EEF2FF' : '#fff', color: i === pick ? '#3730A3' : '#334155', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>
                  {`Share ${p.no}`} · {fmtDT(p.startedAt)} · {clockOf(p.seconds)}
                  {p.attemptNo > 1 ? ` · attempt ${p.attemptNo}` : ''}
                </button>
              ))}
            </div>
          ) : null}
          {cur ? (
            <>
              <video
                key={cur.url}
                ref={ref}
                src={`${API_BASE_URL}${cur.url}`}
                controls
                preload="metadata"
                onLoadedMetadata={onMeta}
                onTimeUpdate={onTime}
                onError={() => setErr('The recording could not be played. Reload the page and try again.')}
                style={{ width: '100%', maxHeight: 520, borderRadius: 12, background: '#0F172A', display: 'block' }}
              />
              <div style={{ fontSize: 12.5, color: '#64748B' }}>
                Started {fmtDT(cur.startedAt)} · last piece {fmtDT(cur.endedAt)} · {clockOf(cur.seconds)} · {fmtSize(cur.bytes)}
                {cur.stopped ? ' · complete' : running ? ' · still recording — reload to see the latest' : ' · the browser was closed before the last piece'}
              </div>
              {err ? <div style={{ fontSize: 13, color: '#B91C1C' }}>{err}</div> : null}
              {inPart.length ? (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span style={{ fontSize: 12, fontWeight: 600, color: '#64748B' }}>Jump to event:</span>
                  {inPart.map((e, i) => {
                    const sec = (e.atMs - cur.startMs) / 1000;
                    return (
                      <button key={i} type="button" onClick={() => jump(sec)} title={e.detail || e.label} style={{ padding: '4px 10px', borderRadius: 999, border: `1px solid ${e.ended ? '#FECACA' : '#FDE68A'}`, background: e.ended ? '#FEF2F2' : '#FFFBEB', color: TONE[e.tone] || '#334155', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
                        {clockOf(sec)} · {e.label}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </>
          ) : null}
        </>
      )}
    </section>
  );
}

function Evidence({ id, list }) {
  if (!list || !list.length) return null;
  return (
    <section className="hpa-card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <b style={{ fontSize: 15 }}>Evidence · camera photo and screenshot at each event</b>
        <span style={{ fontSize: 12, color: '#64748B' }}>Click an image to open it full size</span>
      </div>
      {list.map((e) => (
        <div key={e.id} style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 14, borderRadius: 14, border: `1px solid ${e.ended ? '#FECACA' : '#E2E8F0'}`, background: e.ended ? '#FFFBFB' : '#fff' }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 13 }}>
            <b style={{ color: e.ended ? '#B91C1C' : '#0F172A' }}>{e.label}</b>
            <span style={{ color: '#64748B' }}>
              · {fmtDT(e.at)}
              {e.q ? ` · Q ${e.q}` : ''}
            </span>
            {e.ended ? <Badge tone="red">Ended the test</Badge> : null}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: e.camera && e.screen ? 'minmax(0,1fr) minmax(0,1.6fr)' : 'minmax(0,1fr)', gap: 12, maxWidth: e.camera && e.screen ? 'none' : 420 }}>
            {e.camera ? <Shot id={id} eid={e.id} kind="camera" label="Camera photo" /> : null}
            {e.screen ? <Shot id={id} eid={e.id} kind="screen" label="Screenshot" /> : null}
          </div>
        </div>
      ))}
    </section>
  );
}

export default function StudentDetail({ id, onBack }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(null); // 'reattempt' | 'resend'
  const [acting, setActing] = useState(false);
  const [opening, setOpening] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await admin.student(id);
      setD(r);
      setNote(r.reviewerNote || '');
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);
  // a running attempt: refresh the log every 20 s
  useEffect(() => {
    if (!d || !d.running) return undefined;
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [d, load]);

  const saveNote = async () => {
    setSaving(true);
    try {
      const r = await admin.note(id, note);
      setD((x) => ({ ...x, ...r }));
      toast('Note saved.');
    } catch (e) {
      toast(e.message, true);
    } finally {
      setSaving(false);
    }
  };
  const act = async () => {
    setActing(true);
    try {
      const r = confirm === 'reattempt' ? await admin.reattempt(id) : await admin.resendOne(id);
      setD(r);
      setNote(r.reviewerNote || '');
      toast(confirm === 'reattempt' ? 'Re-attempt allowed — a new link was emailed.' : 'Link emailed again.');
      setConfirm(null);
    } catch (e) {
      toast(e.message, true);
    } finally {
      setActing(false);
    }
  };
  const openResume = async () => {
    setOpening(true);
    const win = window.open('', '_blank');
    try {
      const blob = await admin.resume(id);
      const url = URL.createObjectURL(blob);
      if (win) win.location.href = url;
      else window.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      if (win) win.close();
      toast(e.message, true);
    } finally {
      setOpening(false);
    }
  };

  if (error && !d)
    return (
      <div className="hpa-page">
        <button type="button" className="hpa-name" style={{ color: '#1E40AF', fontWeight: 600 }} onClick={onBack}>
          ← All students
        </button>
        <ErrorBox message={error} onRetry={load} />
      </div>
    );
  if (!d)
    return (
      <div className="hpa-page">
        <Spinner />
      </div>
    );

  const r = d.result;
  const ev = d.eventCount;
  const s = d.summary;
  const attempted = d.status === 'Evaluated' || d.running || d.attempts.used > 0;
  const preStart = !attempted;

  return (
    <div className="hpa-page" style={{ paddingTop: 24 }}>
      <button type="button" className="hpa-noprint" onClick={onBack} style={{ alignSelf: 'flex-start', border: 0, background: 'none', padding: 0, fontSize: 13, fontWeight: 600, color: '#1E40AF', cursor: 'pointer', fontFamily: 'inherit' }}>
        ← All students
      </button>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
          <span className="hpa-av" style={{ width: 52, height: 52, fontSize: 16, fontWeight: 800 }}>
            {d.initials}
          </span>
          <div style={{ minWidth: 0 }}>
            <h1 style={{ fontSize: 24, fontWeight: 800 }}>{d.name}</h1>
            <p style={{ marginTop: 2, fontSize: 13, color: '#64748B' }}>{[d.email, d.mobile, d.college, [d.course, d.specialization].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}</p>
          </div>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <StatusBadge status={d.status} />
          {ev ? (
            <Badge tone="red" style={{ padding: '6px 12px' }}>
              {ev} proctoring event{ev === 1 ? '' : 's'}
            </Badge>
          ) : attempted ? (
            <Badge tone="green" style={{ padding: '6px 12px' }}>
              No proctoring events
            </Badge>
          ) : null}
          <span className="hpa-noprint" style={{ display: 'flex', gap: 8 }}>
            {preStart && d.status !== 'Link Expired' ? (
              <button type="button" className="hpa-btn" onClick={() => setConfirm('resend')}>
                <Ic name="send" size={15} />
                Resend link
              </button>
            ) : null}
            {preStart && d.status === 'Link Expired' ? (
              <button type="button" className="hpa-btn" onClick={() => setConfirm('resend')}>
                <Ic name="send" size={15} />
                Send a new link
              </button>
            ) : null}
            {attempted && !d.running ? (
              <button type="button" className="hpa-btn" onClick={() => setConfirm('reattempt')}>
                <Ic name="rotate" size={15} />
                Allow re-attempt
              </button>
            ) : null}
            <button type="button" className="hpa-btn" onClick={() => window.print()}>
              <Ic name="download" size={15} />
              Download report
            </button>
          </span>
        </div>
      </div>

      {d.ended ? (
        <div className="hpa-alert bad" style={{ alignItems: 'flex-start' }}>
          <Ic name="alert" size={18} style={{ flex: 'none', marginTop: 1 }} />
          <span>
            <b>Aptitude test ended for breaking a proctoring rule</b> — {d.ended.reason} {fmtDT(d.ended.at)}
            {d.ended.q ? ` · Question ${d.ended.q}` : ''}. The student was emailed the reason with the camera photo and screenshot, and is not eligible. Use Allow re-attempt if the review finds it was a mistake.
          </span>
        </div>
      ) : null}
      {d.running ? (
        <div className="hpa-alert info">
          <Ic name="timer" size={18} style={{ flex: 'none', marginTop: 1 }} />
          <span>The student is taking the aptitude test now. It ends at {fmtDT(d.endsAt)}; this page refreshes every 20 seconds.</span>
        </div>
      ) : null}

      <div className="hpa-cols">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
          <section className="hpa-card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <b style={{ fontSize: 15 }}>Score</b>
            {r ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
                <div className="hpa-st">
                  <span>Total</span>
                  <b>
                    {r.score} / {r.total}
                  </b>
                </div>
                <div className="hpa-st">
                  <span>Percentage</span>
                  <b>{r.pct}%</b>
                </div>
                <div className="hpa-st">
                  <span>Correct</span>
                  <b style={{ color: '#15803D' }}>{r.correct}</b>
                </div>
                <div className="hpa-st">
                  <span>Incorrect</span>
                  <b>{r.incorrect}</b>
                </div>
                <div className="hpa-st">
                  <span>Unanswered</span>
                  <b>{r.unanswered}</b>
                </div>
                <div className="hpa-st" style={r.eligible ? { background: '#F0FDF4', borderColor: '#BBF7D0' } : undefined}>
                  <span>Eligibility</span>
                  <b style={{ fontSize: 15, color: r.eligible ? '#15803D' : '#334155' }}>{r.eligible ? 'Eligible' : 'Not eligible'}</b>
                </div>
              </div>
            ) : (
              <span style={{ fontSize: 13, color: '#64748B' }}>{d.running ? 'The aptitude test is in progress.' : 'Not taken yet.'}</span>
            )}
            {r && r.topics && r.topics.length ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 4 }}>
                {r.topics.map((t) => (
                  <div key={t.name} className="hpa-hl" style={{ gridTemplateColumns: '130px minmax(0,1fr) 44px' }}>
                    <span>{t.name}</span>
                    <div className="hpa-track" style={{ height: 8 }}>
                      <div className="hpa-fill" style={{ height: 8, width: `${t.pct}%` }} />
                    </div>
                    <b>{t.pct}%</b>
                  </div>
                ))}
              </div>
            ) : null}
            {r ? <span style={{ fontSize: 12, color: '#64748B' }}>Time taken {r.timeTakenMin} min</span> : null}
          </section>

          <section className="hpa-card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <b style={{ fontSize: 15 }}>Journey</b>
            {d.journey.map((j) => (
              <div key={j.label} className="hpa-tl">
                <span className={`hpa-dot ${j.at ? 'done' : 'todo'}`}>{j.at ? <Ic name="check" size={12} stroke={3} /> : <i style={{ width: 6, height: 6, borderRadius: 999, background: 'currentColor', display: 'block' }} />}</span>
                <span style={{ flex: 1, color: j.at ? '#0F172A' : '#94A3B8' }}>{j.label}</span>
                <span style={{ color: '#64748B' }}>{j.when || '—'}</span>
              </div>
            ))}
            {d.previousAttempts.length ? (
              <div style={{ marginTop: 6, paddingTop: 12, borderTop: '1px solid #F1F5F9', display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12, color: '#64748B' }}>
                <b style={{ fontSize: 13, color: '#334155' }}>Earlier attempts</b>
                {d.previousAttempts.map((p, i) => (
                  <span key={i}>
                    Attempt {i + 1}: {p.endedReason ? `ended — ${p.endedReason}` : p.pct == null ? '—' : `${p.pct}%`} {p.eligible ? '(eligible)' : ''} · submitted {fmtDT(p.submittedAt)} · re-attempt allowed by {p.resetBy || '—'}
                  </span>
                ))}
              </div>
            ) : null}
          </section>

          <section className="hpa-card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <b style={{ fontSize: 15, marginBottom: 6 }}>Registration details</b>
            <div className="hpa-kv">
              <span>Student ID</span>
              <b>{d.studentId}</b>
            </div>
            <div className="hpa-kv">
              <span>Course</span>
              <b>{[[d.course, d.specialization].filter(Boolean).join(' '), d.currentYear, d.semester].filter(Boolean).join(' · ')}</b>
            </div>
            <div className="hpa-kv">
              <span>Graduation year</span>
              <b>{d.graduationYear}</b>
            </div>
            <div className="hpa-kv">
              <span>CGPA / %</span>
              <b>{d.cgpa}</b>
            </div>
            <div className="hpa-kv">
              <span>Date of birth</span>
              <b>{d.dob ? new Date(`${d.dob}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</b>
            </div>
            <div className="hpa-kv">
              <span>Gender</span>
              <b>{d.gender}</b>
            </div>
            <div className="hpa-kv">
              <span>City, State</span>
              <b>{[d.city, d.state].filter(Boolean).join(', ')}{d.pincode ? ` – ${d.pincode}` : ''}</b>
            </div>
            <div className="hpa-kv">
              <span>Resume</span>
              {d.resume ? (
                <button type="button" onClick={openResume} disabled={opening} style={{ border: 0, background: 'none', padding: 0, font: 'inherit', fontWeight: 600, color: '#1E40AF', cursor: 'pointer', textAlign: 'right', wordBreak: 'break-all' }}>
                  {opening ? 'Opening…' : `${d.resume.name} (${fmtSize(d.resume.size)})`}
                </button>
              ) : (
                <b>—</b>
              )}
            </div>
            <div className="hpa-kv">
              <span>LinkedIn</span>
              {d.linkedin ? (
                <a href={d.linkedin} target="_blank" rel="noopener noreferrer" style={{ fontWeight: 600 }}>
                  {shortUrl(d.linkedin)}
                </a>
              ) : (
                <b>—</b>
              )}
            </div>
            <div className="hpa-kv">
              <span>GitHub</span>
              {d.github ? (
                <a href={d.github} target="_blank" rel="noopener noreferrer" style={{ fontWeight: 600 }}>
                  {shortUrl(d.github)}
                </a>
              ) : (
                <b style={{ color: '#64748B', fontWeight: 500 }}>Not given</b>
              )}
            </div>
            {d.systemCheck && d.systemCheck.browser ? (
              <div className="hpa-kv">
                <span>Device</span>
                <b>{[d.systemCheck.browser, d.systemCheck.screen].filter(Boolean).join(' · ')}</b>
              </div>
            ) : null}
          </section>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
          <ScreenRecording list={d.recordings} events={d.events} running={d.running} />

          <section className="hpa-card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <b style={{ fontSize: 15 }}>Proctoring summary</b>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
              {[
                ['tabs', 'Tab switches', s.tabSwitches, 'red'],
                ['screenUp', 'Screen-share stops', s.screenShareStops, 'amber'],
                ['maximize', 'Full-screen exits', s.fullscreenExits, 'amber'],
                ['camera', 'Camera interruptions', s.cameraOff, 'amber'],
                ['micSmall', 'Mic interruptions', s.micOff, 'amber'],
                ['alert', 'Suspicious', s.suspicious, 'red'],
              ].map(([icon, label, v, tone]) => (
                <div key={label} className="hpa-pc">
                  <Ic name={icon} size={16} color="#334155" />
                  {label}
                  <b style={v ? { color: TONE[tone] } : undefined}>{v}</b>
                </div>
              ))}
            </div>
          </section>

          <section className="hpa-card" style={{ overflow: 'hidden' }}>
            <div style={{ padding: '18px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <b style={{ fontSize: 15 }}>Proctoring event log</b>
              <span style={{ fontSize: 12, color: '#64748B' }}>
                {d.assessmentId ? `Aptitude ID ${d.assessmentId} · ` : ''}Student ID {d.studentId}
              </span>
            </div>
            {d.events.length ? (
              <div style={{ overflowX: 'auto' }}>
                <table className="hpa-detail">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Event</th>
                      <th>Question</th>
                      <th>Duration</th>
                      <th>Rule</th>
                      <th>Warning shown</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.events.map((e, i) => (
                      <tr key={i}>
                        <td style={{ whiteSpace: 'nowrap' }}>{e.time}</td>
                        <td>
                          <b style={{ color: TONE[e.tone] || '#334155' }}>{e.label}</b>
                          {e.detail ? ` — ${e.detail}` : ''}
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>{e.q}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>{e.duration}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <Badge tone={e.ended ? 'red' : e.rule === 'Ends test' ? 'red' : 'amber'}>{e.rule}</Badge>
                        </td>
                        <td>{e.warned}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div style={{ padding: '6px 20px 18px', fontSize: 13, color: '#64748B' }}>{attempted ? 'No events were recorded.' : 'Events appear here once the student starts the aptitude test.'}</div>
            )}
            <div style={{ padding: '14px 20px', display: 'flex', gap: 10, alignItems: 'center', fontSize: 13, color: '#334155', borderTop: '1px solid #E2E8F0' }}>
              <Ic name="info" size={16} color="#1E40AF" style={{ flex: 'none' }} />
              Tab switch, camera or screen share off, another person, a phone or loud talking end the test at once; any other event is a warning and the 3rd ends it.
            </div>
          </section>

          <Evidence id={d.id} list={d.evidence} />

          <section className="hpa-card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <label htmlFor="hpa-note" style={{ fontSize: 15, fontWeight: 700 }}>
              Reviewer note
            </label>
            <textarea id="hpa-note" rows={3} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Short tab switches, no other concerns. OK for programme offer." />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12, color: '#64748B' }}>{d.reviewerNoteAt ? `Last saved by ${d.reviewerNoteBy || '—'} · ${fmtDT(d.reviewerNoteAt)}` : ''}</span>
              <button type="button" className="hpa-btn pri hpa-noprint" onClick={saveNote} disabled={saving || note === (d.reviewerNote || '')}>
                {saving ? 'Saving…' : 'Save note'}
              </button>
            </div>
          </section>
        </div>
      </div>

      {confirm ? (
        <Modal title={confirm === 'reattempt' ? 'Allow a re-attempt?' : 'Send the link again?'} onClose={() => !acting && setConfirm(null)}>
          <p>
            {confirm === 'reattempt'
              ? `${d.name} gets one more attempt. The current result${r ? ` (${r.pct}%)` : ''} is kept under Earlier attempts, the proctoring log starts fresh, and a new aptitude test link is emailed to ${d.email}.`
              : `A new aptitude test link will be emailed to ${d.email}. Earlier links keep working${d.status === 'Link Expired' ? ', and the link gets a fresh validity' : ''}.`}
          </p>
          <div className="acts">
            <button type="button" className="hpa-btn" onClick={() => setConfirm(null)} disabled={acting}>
              Cancel
            </button>
            <button type="button" className="hpa-btn pri" onClick={act} disabled={acting}>
              {acting ? 'Working…' : confirm === 'reattempt' ? 'Allow re-attempt' : 'Send link'}
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
