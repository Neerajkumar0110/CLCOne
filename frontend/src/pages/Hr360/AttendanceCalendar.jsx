// HRMS 360 › Attendance console → click an employee → their month calendar (2026-12-28).
// Data: GET /api/hr360/attendance-calendar?person=<key>&month=YYYY-MM (services/hr360/attCalendar.js)
// — desktop agent + dialer login + leaves + holidays + HR entries.
// HR with edit access (canDecide) approves / rejects pending leave and adds leave
// for a picked day right here (2026-12-28); both go through HRMS › Leave management.
import React, { useEffect, useMemo, useState } from 'react';
import { LeftOutlined, RightOutlined, CalendarOutlined } from '@ant-design/icons';
import { request } from '@/request';
import { Drawer, Avatar, toast } from './ui';
import './attCalendar.css';

const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const TONE = {
  Present: 'ok',
  Online: 'ok',
  Inactive: 'ok',
  Lunch: 'ok',
  Break: 'ok',
  Offline: 'ok',
  'In class': 'ok',
  Short: 'short',
  'Half Day': 'half',
  Absent: 'bad',
  Leave: 'leave',
  Holiday: 'hol',
  'Weekly Off': 'off',
  'Needs review': 'review',
  'Not logged in': 'none',
  'Not joined': 'none',
  '—': 'none',
};
const LEGEND = [
  ['ok', 'Present'],
  ['short', 'Short day'],
  ['half', 'Half day'],
  ['bad', 'Absent'],
  ['leave', 'Leave'],
  ['hol', 'Holiday'],
  ['off', 'Weekly off'],
  ['review', 'Needs review'],
];
const hm = (m) => (m ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : '0h');
const shift = (m, n) => {
  const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};
const monthName = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const dmy = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '');
const todayKey = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

const LEAVE_TYPES = ['Casual', 'Sick', 'Earned', 'Emergency', 'Comp-off', 'Half day', 'Unpaid', 'Other'];
const leaveApi = {
  status: (id, status) => request.post({ entity: `hr360/records/leave/${encodeURIComponent(`src:leave:0:${id}`)}/status`, jsonData: { status } }),
  create: (body) => request.post({ entity: 'hr360/records/leave', jsonData: body }),
};

export default function AttendanceCalendar({ personKey, name, onClose, canDecide = false, onChanged }) {
  const [month, setMonth] = useState(todayKey().slice(0, 7));
  const [rk, setRk] = useState(0);
  const [busy, setBusy] = useState(null);
  const [add, setAdd] = useState({ type: 'Casual', reason: '' });
  const changed = () => {
    setRk((k) => k + 1);
    onChanged && onChanged();
  };
  const decide = async (l, status) => {
    setBusy(l.id);
    const r = await leaveApi.status(l.id, status);
    setBusy(null);
    if (r && r.success) {
      toast(status === 'Approved' ? 'Leave approved' : 'Leave rejected');
      changed();
    } else toast((r && r.message) || 'Could not update the leave.', true);
  };
  const addLeave = async (dayKey) => {
    setBusy('add');
    const r = await leaveApi.create({ employee: name, leaveType: add.type, startDate: dayKey, endDate: dayKey, days: add.type === 'Half day' ? 0.5 : 1, reason: add.reason || undefined, status: 'Pending' });
    setBusy(null);
    if (r && r.success) {
      toast('Leave added — waiting for approval');
      setAdd({ type: 'Casual', reason: '' });
      changed();
    } else toast((r && r.message) || 'Could not add the leave.', true);
  };
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [pick, setPick] = useState(null);

  useEffect(() => {
    let live = true;
    setData(null);
    setError('');
    request.get({ entity: `hr360/attendance-calendar?person=${encodeURIComponent(personKey)}&month=${month}` }).then((r) => {
      if (!live) return;
      if (r && r.success) {
        setData(r.result);
        const t = todayKey();
        setPick((cur) => r.result.days.find((d) => d.dayKey === (cur ? cur.dayKey : t)) || null);
      } else setError((r && r.message) || 'Could not load the calendar.');
    });
    return () => {
      live = false;
    };
  }, [personKey, month, rk]);

  const cells = useMemo(() => {
    if (!data) return [];
    const first = new Date(`${data.month}-01T00:00:00`).getDay(); // 0 = Sun
    const pad = (first + 6) % 7;
    return [...Array(pad).fill(null), ...data.days];
  }, [data]);
  const s = data && data.summary;
  const tk = todayKey();

  return (
    <Drawer title={data ? data.person.name : name || 'Attendance'} sub={data ? [data.person.designation, data.person.department, data.person.employeeId].filter(Boolean).join(' · ') || 'Attendance calendar' : 'Attendance calendar'} onClose={onClose} footer={null}>
      <div className="ac">
        <div className="ac-top">
          <div className="ac-who">
            <Avatar name={(data && data.person.name) || name || '?'} />
            <div>
              <b>{(data && data.person.name) || name}</b>
              <small>
                <CalendarOutlined /> Shift {data ? `${data.rules.workStart}–${data.rules.workEnd} · late after ${data.rules.lateAfter}${data.person.joinDate ? ` · joined ${new Date(data.person.joinDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}` : '…'}
              </small>
            </div>
          </div>
          <div className="ac-month">
            <button type="button" onClick={() => setMonth((m) => shift(m, -1))} aria-label="Previous month">
              <LeftOutlined />
            </button>
            <b>{monthName(month)}</b>
            <button type="button" onClick={() => setMonth((m) => shift(m, 1))} disabled={month >= tk.slice(0, 7)} aria-label="Next month">
              <RightOutlined />
            </button>
            {month !== tk.slice(0, 7) && (
              <button type="button" className="ac-today" onClick={() => setMonth(tk.slice(0, 7))}>
                This month
              </button>
            )}
          </div>
        </div>

        {error && <div className="ac-err">{error}</div>}
        {!data && !error && (
          <div className="ac-skel">
            {Array.from({ length: 8 }).map((_, i) => (
              <i key={i} />
            ))}
          </div>
        )}

        {data && (
          <>
            <div className="ac-kpis">
              <div className="k main">
                <span>Attendance</span>
                <b>{s.attendancePct === null ? '—' : `${s.attendancePct}%`}</b>
                <small>
                  {s.present + s.halfDays * 0.5} of {s.workingSoFar} working days so far
                </small>
              </div>
              <div className="k ok">
                <span>Present</span>
                <b>{s.present}</b>
                <small>{s.halfDays ? `+ ${s.halfDays} half day` : 'full / short days'}</small>
              </div>
              <div className="k bad">
                <span>Absent</span>
                <b>{s.absent}</b>
                <small>{s.review ? `${s.review} need review` : 'no login, no leave'}</small>
              </div>
              <div className="k leave">
                <span>Leave</span>
                <b>{s.leave}</b>
                <small>{data.leaves.filter((l) => l.status === 'Pending').length} pending request(s)</small>
              </div>
              <div className="k warn">
                <span>Late</span>
                <b>{s.late}</b>
                <small>{s.early} early logout</small>
              </div>
              <div className="k">
                <span>Work time</span>
                <b>{hm(s.workMin)}</b>
                <small>
                  avg {hm(s.avgMin)} · OT {hm(s.overtimeMin)}
                </small>
              </div>
            </div>

            <div className="ac-main">
              <div className="ac-cal">
                <div className="ac-wd">
                  {WD.map((w) => (
                    <span key={w}>{w}</span>
                  ))}
                </div>
                <div className="ac-grid">
                  {cells.map((d, i) =>
                    d ? (
                      <button
                        type="button"
                        key={d.dayKey}
                        className={`ac-day ${TONE[d.status] || 'none'} ${d.dayKey === tk ? 'today' : ''} ${pick && pick.dayKey === d.dayKey ? 'sel' : ''} ${d.dayKey > tk ? 'future' : ''}`}
                        onClick={() => setPick(d)}
                        title={`${d.dayKey} · ${d.status}`}
                      >
                        <em>{Number(d.dayKey.slice(8))}</em>
                        <span className="st">{d.holiday ? 'Holiday' : d.status === '—' ? '' : d.status}</span>
                        {d.work > 0 && <span className="wk">{hm(d.work)}</span>}
                        <span className="dots">
                          {d.tags.includes('Late') && <i className="late" title="Late" />}
                          {d.tags.includes('Early Logout') && <i className="early" title="Early logout" />}
                          {d.pending && <i className="pend" title={`${d.pending} leave pending`} />}
                          {d.leave && d.leave.part && <i className="part" title={d.leave.type} />}
                        </span>
                      </button>
                    ) : (
                      <span key={`p${i}`} className="ac-pad" />
                    )
                  )}
                </div>
                <div className="ac-legend">
                  {LEGEND.map(([t, l]) => (
                    <span key={t}>
                      <i className={t} />
                      {l}
                    </span>
                  ))}
                  <span>
                    <i className="dot late" />
                    Late
                  </span>
                  <span>
                    <i className="dot pend" />
                    Leave pending
                  </span>
                </div>
              </div>

              <div className="ac-side">
                <div className="ac-card ac-dayc">
                  {pick ? (
                    <>
                      <h4>
                        {new Date(`${pick.dayKey}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
                        <span className={`ac-pill ${TONE[pick.status] || 'none'}`}>{pick.holiday ? `Holiday · ${pick.holiday}` : pick.status}</span>
                      </h4>
                      <dl>
                        <dt>In</dt>
                        <dd>{pick.in || '—'}</dd>
                        <dt>Out</dt>
                        <dd>{pick.out || (pick.in ? 'still on' : '—')}</dd>
                        <dt>Worked</dt>
                        <dd>{hm(pick.work)}</dd>
                        <dt>Breaks</dt>
                        <dd>{hm(pick.breakMin)}</dd>
                        {pick.idle > 0 && (
                          <>
                            <dt>Idle</dt>
                            <dd>{hm(pick.idle)}</dd>
                          </>
                        )}
                        {pick.classMin > 0 && (
                          <>
                            <dt>In class</dt>
                            <dd>{hm(pick.classMin)}</dd>
                          </>
                        )}
                        <dt>Source</dt>
                        <dd>{pick.source || '—'}</dd>
                      </dl>
                      {pick.tags.length > 0 && (
                        <div className="ac-tags">
                          {pick.tags.map((t) => (
                            <span key={t}>{t}</span>
                          ))}
                        </div>
                      )}
                      {pick.leave && <div className="ac-note leave">On {pick.leave.type} leave{pick.leave.reason ? ` — ${pick.leave.reason}` : ''}</div>}
                      {pick.pending && <div className="ac-note pend">{pick.pending} leave request waiting for approval</div>}
                      {canDecide && !pick.leave && (
                        <div className="ac-add">
                          <b>Add leave on {dmy(`${pick.dayKey}T00:00:00`)}</b>
                          <div>
                            <select value={add.type} onChange={(e) => setAdd((a) => ({ ...a, type: e.target.value }))} aria-label="Leave type">
                              {LEAVE_TYPES.map((t) => (
                                <option key={t}>{t}</option>
                              ))}
                            </select>
                            <input value={add.reason} onChange={(e) => setAdd((a) => ({ ...a, reason: e.target.value }))} placeholder="Reason (optional)" aria-label="Reason" />
                            <button type="button" className="ac-btn pri" disabled={busy === 'add'} onClick={() => addLeave(pick.dayKey)}>
                              {busy === 'add' ? 'Adding…' : '+ Add'}
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="ac-hint">Click a day to see login, logout, hours and leave.</p>
                  )}
                </div>

                {data.balance.length > 0 && (
                  <div className="ac-card">
                    <h5>Leave balance · {data.month.slice(0, 4)}</h5>
                    {data.balance.map((b) => (
                      <div key={b.type} className="ac-bal">
                        <div>
                          <b>{b.type}</b>
                          <small>
                            {b.used} used{b.pending ? ` · ${b.pending} pending` : ''} · {b.left} left of {b.total}
                          </small>
                        </div>
                        <span>
                          <i style={{ width: `${b.total ? Math.min(100, (b.used / b.total) * 100) : 0}%` }} />
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="ac-card">
                  <h5>Leave requests this month</h5>
                  {data.leaves.length ? (
                    data.leaves.map((l) => (
                      <div key={l.id} className="ac-lv">
                        <span className={`ac-pill ${l.status === 'Approved' ? 'leave' : l.status === 'Pending' ? 'review' : 'bad'}`}>{l.status}</span>
                        <div>
                          <b>
                            {l.type} · {dmy(l.from)}
                            {dmy(l.to) !== dmy(l.from) ? ` – ${dmy(l.to)}` : ''} ({l.days || 1}d)
                          </b>
                          {l.reason && <small>{l.reason}</small>}
                          {l.decisionBy && l.status !== 'Pending' && <small>by {l.decisionBy}</small>}
                        </div>
                        {canDecide && l.status === 'Pending' && (
                          <span className="ac-dec">
                            <button type="button" className="ac-btn ok" disabled={busy === l.id} onClick={() => decide(l, 'Approved')}>
                              Approve
                            </button>
                            <button type="button" className="ac-btn" disabled={busy === l.id} onClick={() => decide(l, 'Rejected')}>
                              Reject
                            </button>
                          </span>
                        )}
                      </div>
                    ))
                  ) : (
                    <p className="ac-hint">No leave requests in {monthName(data.month)}.</p>
                  )}
                </div>

                <div className="ac-card ac-src">
                  <h5>Where this comes from</h5>
                  <p>
                    {data.person.tracked
                      ? 'Login / logout and hours from the desktop agent (Employee Portal) or, for Sales, the dialer login. Leaves from leave requests, holidays from the holiday list, and HR entries added here.'
                      : 'This person has no CRM login, so only HR attendance entries, holidays and weekly offs show.'}
                  </p>
                  <small>
                    Rules: {hm(data.rules.requiredMin)} = full day · late after {data.rules.lateAfter} · {s.workingDays} working days, {s.holidays} holiday, {s.weeklyOff} weekly off this month
                  </small>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </Drawer>
  );
}
