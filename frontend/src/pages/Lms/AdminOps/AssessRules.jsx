import React, { useEffect, useState } from 'react';
import { request } from '@/request';
import lmsApi from '../api';
import { useLoad, act, Head, Loading, fmtTime } from './shared';

// Design A11 · Readiness, assessment & attendance rules. Values shown are the
// ones the engine enforces right now (LmsSetting 'assessments' + 'live').
// Edits become a proposal; nothing changes until a different manager approves.
function Field({ label, code, children }) {
  return (
    <div className="ao-f">
      <span>{label}{code && <><br /><code>{code}</code></>}</span>
      {children}
    </div>
  );
}

// D-02 access gate: while ON, later tests open only after the readiness
// (BASIC) test is passed. Management switches it; everyone else sees it.
function ReadinessGate() {
  const [g, setG] = useState(null);
  useEffect(() => {
    lmsApi.opsReadinessGate().then((r) => r && r.success && setG(r.result)).catch(() => {});
  }, []);
  if (!g) return <Field label="Access gate" code="Readiness_Status = Passed"><select className="ao-inp full" disabled><option>Loading…</option></select></Field>;
  const change = async (e) => {
    const on = e.target.value === 'on';
    if (on && !window.confirm(`Turn the readiness gate ON?\n\n${g.learners.passed} of ${g.learners.total} active learners have passed the readiness test. The rest will not be able to START a new later test (Major, Micro, NLP, LLM) until they pass it. Tests they already attempted, and unlock exceptions, stay open.`)) return;
    const r = await act(lmsApi.opsReadinessGateSet(on), on ? 'Readiness gate is ON' : 'Readiness gate is OFF');
    if (r) setG(r);
  };
  return (
    <>
      <Field label="Access gate" code="Readiness_Status = Passed">
        <select className="ao-inp full" value={g.enforced ? 'on' : 'off'} disabled={!g.canChange} onChange={change}>
          <option value="off">Not enforced</option>
          <option value="on">Enforced — later tests need a passed readiness test</option>
        </select>
      </Field>
      <div className="ao-muted" style={{ fontSize: 12, marginBottom: 6 }}>
        Learners today: {g.learners.passed} passed · {g.learners.notPassed} not passed · {g.learners.notTaken} not taken
        {g.byName && <> · last changed by {g.byName}{g.at ? ` · ${fmtTime(g.at)}` : ''}</>}
        {!g.canChange && <> · only Management can switch it</>}
      </div>
    </>
  );
}

// Feedback lock switch (LMS testing report #10; PDF 2026-12-05 #1: lock after N
// days without feedback, default 7) — off by default, Management decides
function FeedbackLock() {
  const [st, setSt] = React.useState(null);
  const [days, setDays] = React.useState(7);
  React.useEffect(() => {
    request.get({ entity: 'lms/admin/ops/feedback-lock' }).then((r) => {
      const v = (r && r.result) || {};
      setSt({ on: !!v.on, afterDays: v.afterDays || 7 });
      setDays(v.afterDays || 7);
    });
  }, []);
  const save = async (patch) => {
    const r = await request.post({ entity: 'lms/admin/ops/feedback-lock', jsonData: patch });
    if (r && r.success) setSt({ on: !!r.result.on, afterDays: r.result.afterDays });
  };
  const on = st && st.on;
  return (
    <div className="ao-card" style={{ gap: 6 }}>
      <div className="ao-hd"><b>Weekly feedback lock</b><span className={`ao-chip ${on ? 'hai' : 'gray'}`}>{st === null ? '…' : on ? `ON · after ${st.afterDays} day(s)` : 'OFF'}</span></div>
      <div className="ao-muted" style={{ fontSize: 13 }}>When ON: a learner who has not sent a week&apos;s feedback within the days below (counted from when that week&apos;s form opened) cannot open live classes, recordings, tests or projects (Support, policies, fees and the dashboard stay open). They get a pop-up and reminders first; sending the feedback — even late — unlocks at once. Turn ON only once the rule is in the learner policy.</div>
      <label className="ao-muted" style={{ fontSize: 13, display: 'flex', gap: 8, alignItems: 'center' }}>
        Lock after
        <input type="number" min={1} max={14} value={days} onChange={(e) => setDays(e.target.value)} style={{ width: 64 }} className="ld-inp" aria-label="Days without feedback before the lock" />
        days without feedback
        {st && Number(days) !== st.afterDays && <button type="button" className="ao-btn2 md" onClick={() => save({ afterDays: Number(days) })}>Save</button>}
      </label>
      <button type="button" className={on ? 'ao-btn2 md' : 'ao-btn sm'} style={{ alignSelf: 'flex-start' }} disabled={st === null} onClick={() => save({ on: !on })}>{on ? 'Turn OFF' : 'Turn ON'}</button>
    </div>
  );
}

export default function AssessRules() {
  const { data, loading, err, setData } = useLoad(() => lmsApi.opsRules());
  const [v, setV] = useState(null);
  useEffect(() => {
    if (!data) return;
    const src = data.proposal || {};
    setV({
      assessment: { ...{ passMark: data.current.assessment.passMark, attempts: data.current.assessment.attempts, cooldownDays: data.current.assessment.cooldownDays }, ...(src.assessment || {}) },
      attendance: { ...{ graceMin: data.current.attendance.graceMin, presentPct: data.current.attendance.presentPct }, ...(src.attendance || {}) },
    });
  }, [data]);
  const set = (g, k) => (e) => setV({ ...v, [g]: { ...v[g], [k]: e.target.value } });
  const changed = data && v && (['passMark', 'attempts', 'cooldownDays'].some((k) => Number(v.assessment[k]) !== data.current.assessment[k]) || ['graceMin', 'presentPct'].some((k) => Number(v.attendance[k]) !== data.current.attendance[k]));
  const propose = async () => {
    const values = { assessment: Object.fromEntries(Object.entries(v.assessment).map(([k, x]) => [k, Number(x)])), attendance: Object.fromEntries(Object.entries(v.attendance).map(([k, x]) => [k, Number(x)])) };
    const r = await act(lmsApi.opsRulesPropose(values), 'Sent to Management for approval');
    if (r) setData(r);
  };
  const approve = async () => {
    const r = await act(lmsApi.opsRulesApprove(), 'Approved — new rules enforced');
    if (r) setData(r);
  };
  const discard = async () => {
    const r = await act(lmsApi.opsRulesDiscard(), 'Proposal discarded');
    if (r) setData(r);
  };

  const proposed = data && data.proposal;
  return (
    <>
      <Head
        title="Readiness, assessment & attendance rules"
        sub="Spec §6.2, §5.4, §7.3 · proposed values are not enforced until management approves them"
        right={
          data && (
            <>
              <span className={`ao-chip ${proposed ? 'adh' : 'hai'}`}>{proposed ? `Proposed by ${data.proposedByName} · not enforced` : `Approved · v${data.version} enforced`}</span>
              {proposed ? (
                <>
                  {data.canApprove && <button type="button" className="ao-btn" onClick={approve}>Approve (Management)</button>}
                  <button type="button" className="ao-btn2" onClick={discard}>Discard</button>
                </>
              ) : (
                <button type="button" className="ao-btn" disabled={!changed} onClick={propose}>Propose change</button>
              )}
            </>
          )
        }
      />
      <Loading loading={loading} err={err} data={data}>
        {data && v && (
          <div className="ao-grid-2" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
            <div className="ao-card">
              <div className="ao-hd"><b>Readiness test · D-02</b><span className="ao-chip gray">Same engine</span></div>
              <Field label="Pass threshold" code="Readiness_Pass_Percentage"><input className="ao-inp full" readOnly value={`${data.current.readiness.passPct}%`} /></Field>
              <Field label="Attempts" code="Maximum_Attempts"><input className="ao-inp full" readOnly value={data.current.readiness.attempts} /></Field>
              <Field label="Cooldown" code="Retake_Cooldown_Days"><input className="ao-inp full" readOnly value={`${data.current.readiness.cooldownDays} days`} /></Field>
              <ReadinessGate />
              <div className="ao-muted" style={{ fontSize: 12 }}>The BASIC readiness test uses the same pass %, attempts and cooldown as the assessment rules — change them there.</div>
            </div>
            <div className="ao-card">
              <div className="ao-hd"><b>Assessment rules · D-03</b><span className="ao-chip hai">Engine live</span></div>
              <Field label="Total marks"><input className="ao-inp full" readOnly value={data.current.assessment.totalMarks} /></Field>
              <Field label="Pass mark (out of 50)"><input className="ao-inp full" type="number" min={1} max={50} disabled={!!proposed} value={v.assessment.passMark} onChange={set('assessment', 'passMark')} /></Field>
              <Field label="Attempts"><input className="ao-inp full" type="number" min={1} max={10} disabled={!!proposed} value={v.assessment.attempts} onChange={set('assessment', 'attempts')} /></Field>
              <Field label="Interval between attempts (days)"><input className="ao-inp full" type="number" min={0} max={60} disabled={!!proposed} value={v.assessment.cooldownDays} onChange={set('assessment', 'cooldownDays')} /></Field>
              <div className="ao-muted" style={{ fontSize: 12 }}>Pass mark is stored as a % ({Math.round((Number(v.assessment.passMark) / 50) * 100)}%) and applies to every test type.</div>
            </div>
            <div className="ao-card">
              <div className="ao-hd"><b>Attendance rules · D-01</b><span className="ao-chip hai">Calc live</span></div>
              <Field label="Joining grace (min)"><input className="ao-inp full" type="number" min={0} max={60} disabled={!!proposed} value={v.attendance.graceMin} onChange={set('attendance', 'graceMin')} /></Field>
              <Field label="Present if attended ≥ (%)"><input className="ao-inp full" type="number" min={1} max={100} disabled={!!proposed} value={v.attendance.presentPct} onChange={set('attendance', 'presentPct')} /></Field>
              <Field label="Overall threshold"><input className="ao-inp full" readOnly value={`${data.current.attendance.overallPct}% (eligibility rule)`} /></Field>
              <Field label="Dropped in denominator?"><select className="ao-inp full" disabled><option>Excluded</option></select></Field>
              <Field label="Cancelled sessions"><select className="ao-inp full" disabled><option>Excluded</option></select></Field>
              <div className="ao-muted" style={{ fontSize: 12, marginTop: 'auto' }}>Change = new rule version · {data.proposedAt ? `proposed ${fmtTime(data.proposedAt)}` : 'old results stay on their old version'}</div>
            </div>
          </div>
        )}
      </Loading>
      <FeedbackLock />
    </>
  );
}
