import React, { useEffect, useState } from "react";
import dayjs from "dayjs";
import { silentGet } from "@/request/silent";
import "./AptitudeCard.css";

// Call window: the caller's Aptitude & Hiring test — registered, test given or not, score,
// eligible or not (user ask 2027-01-02). Shows only when the number / lead / email is on the
// Aptitude portal; nothing at all for any other call.
const when = (d) => (d ? dayjs(d).format("DD MMM, h:mm A") : "—");

export default function AptitudeCard({ leadId, phone, email }) {
  const [info, setInfo] = useState(null);

  useEffect(() => {
    let live = true;
    setInfo(null);
    if (!leadId && !phone && !email) return undefined;
    const qs = new URLSearchParams();
    if (leadId) qs.set("leadId", leadId);
    if (phone) qs.set("phone", phone);
    if (email) qs.set("email", email);
    silentGet(`calling/agent/lead-aptitude?${qs.toString()}`).then((r) => {
      if (live && r?.success && r.result) setInfo(r.result);
    });
    return () => {
      live = false;
    };
  }, [leadId, phone, email]);

  if (!info) return null;
  const v = info.verdict || {};
  const r = info.result;
  const steps = [
    ["Registered", info.registeredAt],
    ["Link opened", info.linkOpenedAt],
    ["Test started", info.startedAt],
    ["Submitted", info.submittedAt],
  ];

  return (
    <section className={`apt-card tone-${v.tone || "gray"}`} aria-label="Aptitude test">
      <header className="apt-head">
        <div>
          <span className="apt-kicker">Aptitude &amp; Hiring · {info.studentId || "Student"}</span>
          <h4>{v.label || info.status}</h4>
        </div>
        {r && typeof r.pct === "number" && (
          <div className="apt-score" title={`${r.score ?? "—"} of ${r.total ?? "—"} marks`}>
            <b>{Math.round(r.pct)}%</b>
            <span>{r.score ?? "—"}/{r.total ?? "—"}</span>
          </div>
        )}
      </header>

      {(info.college || info.course) && (
        <p className="apt-line">
          <strong>{info.college || "College not given"}</strong>
          {info.course ? ` · ${info.course}` : ""}
          {info.year ? ` · ${info.year}` : ""}
          {info.cgpa ? ` · CGPA ${info.cgpa}` : ""}
        </p>
      )}

      <ol className="apt-steps">
        {steps.map(([label, at]) => (
          <li key={label} className={at ? "done" : ""}>
            <i aria-hidden="true" />
            <span>{label}</span>
            <small>{at ? when(at) : "not yet"}</small>
          </li>
        ))}
      </ol>

      {r && (
        <div className="apt-result">
          <span><b>{r.correct ?? 0}</b> correct</span>
          <span><b>{r.incorrect ?? 0}</b> wrong</span>
          <span><b>{r.unanswered ?? 0}</b> skipped</span>
          {r.timeTakenMin ? <span><b>{r.timeTakenMin}</b> min</span> : null}
          <span className={`apt-elig ${r.eligible ? "yes" : "no"}`}>{r.eligible ? "Eligible" : r.eligible === false ? "Not eligible" : "Result pending"}</span>
        </div>
      )}

      {info.endedReason && <p className="apt-warn">Test was ended: {info.endedReason}</p>}
      {!r && !info.startedAt && info.linkExpires && (
        <p className="apt-hint">
          Test link valid till {dayjs(info.linkExpires).format("DD MMM")} — ask the student to open the email from Career Lab Consulting and give the test.
        </p>
      )}
      {r && r.eligible === false && <p className="apt-hint">Not eligible in this test ({info.attemptsUsed}/{info.attemptsAllowed} attempt used).</p>}
    </section>
  );
}
