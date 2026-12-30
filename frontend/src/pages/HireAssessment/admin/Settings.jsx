import { useCallback, useEffect, useState } from 'react';
import { admin } from '../api';
import { Spinner, ErrorBox, useToast } from './ui';
import { registrationLink } from './Students';

// Admin › Settings — the assessment, the programme block of the "below the
// pass mark" email, and the contact details in every email footer.
function F({ label, hint, children }) {
  return (
    <label className="hpa-field">
      <span>{label}</span>
      {children}
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}

export default function Settings() {
  const toast = useToast();
  const [s, setS] = useState(null);
  const [orig, setOrig] = useState('');
  const [active, setActive] = useState(0);
  const [error, setError] = useState('');
  const [saveErr, setSaveErr] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const r = await admin.settings();
      setS(r.settings);
      setOrig(JSON.stringify(r.settings));
      setActive(r.activeQuestions);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (!s) return <div className="hpa-page">{error ? <ErrorBox message={error} onRetry={load} /> : <Spinner />}</div>;

  const set = (k) => (e) => setS((x) => ({ ...x, [k]: e.target.value }));
  const setP = (k) => (e) => setS((x) => ({ ...x, programme: { ...x.programme, [k]: e.target.value } }));
  const setC = (k) => (e) => setS((x) => ({ ...x, contact: { ...x.contact, [k]: e.target.value } }));
  const dirty = JSON.stringify(s) !== orig;
  const save = async () => {
    setBusy(true);
    setSaveErr('');
    try {
      const r = await admin.saveSettings(s);
      setS(r);
      setOrig(JSON.stringify(r));
      toast('Settings saved.');
    } catch (e) {
      setSaveErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  const P = s.programme;
  const C = s.contact;

  return (
    <div className="hpa-page">
      <div className="hpa-head">
        <div>
          <h1>Settings</h1>
          <p>
            Registration page: <a href={registrationLink()} target="_blank" rel="noreferrer">{registrationLink()}</a>
          </p>
        </div>
        <button type="button" className="hpa-flt pri" onClick={save} disabled={!dirty || busy}>
          {busy ? 'Saving…' : 'Save changes'}
        </button>
      </div>
      {saveErr ? <ErrorBox message={saveErr} /> : null}

      <section className="hpa-card hpa-sec">
        <h2>Aptitude test</h2>
        <p>Changes apply to attempts started after you save. Attempts already running keep their time.</p>
        <F label="Aptitude test name" hint="Shown on the test screen and in every email.">
          <input className="hpa-input" value={s.title} maxLength={120} onChange={set('title')} />
        </F>
        <div className="hpa-form3">
          <F label="Questions per attempt" hint={`${active} active question${active === 1 ? '' : 's'} in the bank.`}>
            <input className="hpa-input" type="number" min={5} max={200} value={s.questionCount} onChange={set('questionCount')} />
          </F>
          <F label="Question level" hint="Level of the paper's questions, mixed across all topics.">
            <select className="hpa-input" value={s.paperLevel || 'Easy'} onChange={set('paperLevel')}>
              {['Easy', 'Medium', 'Hard'].map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </F>
          {s.paperLevel && s.paperLevel !== 'Easy' && (
            <F label="Easy questions in each paper" hint={`${Number(s.easyCount) || 0} Easy + ${Math.max(0, (Number(s.questionCount) || 0) - (Number(s.easyCount) || 0))} ${s.paperLevel}.`}>
              <input className="hpa-input" type="number" min={0} max={200} value={s.easyCount || 0} onChange={set('easyCount')} />
            </F>
          )}
          <F label="Duration (minutes)">
            <input className="hpa-input" type="number" min={5} max={300} value={s.durationMin} onChange={set('durationMin')} />
          </F>
          <F label="Hiring eligibility (%)" hint="At or above this score = Eligible email; below = programme email.">
            <input className="hpa-input" type="number" min={1} max={100} value={s.passPct} onChange={set('passPct')} />
          </F>
          <F label="Link valid for (days)" hint="From registration, until 11:59 PM IST.">
            <input className="hpa-input" type="number" min={1} max={60} value={s.linkValidDays} onChange={set('linkValidDays')} />
          </F>
          <F label="Result link valid for (days)">
            <input className="hpa-input" type="number" min={1} max={365} value={s.resultValidDays} onChange={set('resultValidDays')} />
          </F>
          <F label="Recruiter contacts within (working days)" hint="Used in the Eligible email. Empty = “shortly”.">
            <input className="hpa-input" value={s.recruitDays} maxLength={20} onChange={set('recruitDays')} placeholder="e.g. 3" />
          </F>
        </div>
        {Number(s.questionCount) > active ? (
          <div className="hpa-alert warn">
            Only {active} question{active === 1 ? ' is' : 's are'} active, so each attempt will have {active || 'no'} question{active === 1 ? '' : 's'}. Add questions in the Question bank.
          </div>
        ) : null}
      </section>

      <section className="hpa-card hpa-sec">
        <h2>Programme (email to students below the eligibility mark)</h2>
        <p>Rows left empty are not shown in the email. Without a link, the “Explore Our Program” button is hidden.</p>
        <div className="hpa-form2">
          <F label="Programme name">
            <input className="hpa-input" value={P.name} maxLength={120} onChange={setP('name')} placeholder="Learning & Career Development Programme" />
          </F>
          <F label="Programme link (Explore Our Program)">
            <input className="hpa-input" type="url" value={P.url} maxLength={500} onChange={setP('url')} placeholder="https://…" />
          </F>
        </div>
        <F label="One-line description">
          <input className="hpa-input" value={P.blurb} maxLength={240} onChange={setP('blurb')} />
        </F>
        <div className="hpa-form2">
          <F label="Skills covered">
            <input className="hpa-input" value={P.skills} maxLength={300} onChange={setP('skills')} placeholder="e.g. Python, Data structures, React" />
          </F>
          <F label="Learning format">
            <input className="hpa-input" value={P.format} maxLength={300} onChange={setP('format')} placeholder="e.g. Live online classes and projects" />
          </F>
          <F label="Duration">
            <input className="hpa-input" value={P.duration} maxLength={300} onChange={setP('duration')} placeholder="e.g. 6 months" />
          </F>
          <F label="Mentorship">
            <input className="hpa-input" value={P.mentorship} maxLength={300} onChange={setP('mentorship')} />
          </F>
          <F label="Certification">
            <input className="hpa-input" value={P.certificate} maxLength={300} onChange={setP('certificate')} />
          </F>
          <F label="Placement & hiring support">
            <input className="hpa-input" value={P.placement} maxLength={300} onChange={setP('placement')} />
          </F>
        </div>
      </section>

      <section className="hpa-card hpa-sec">
        <h2>Contact details (email footer)</h2>
        <p>Shown at the bottom of every email. Empty fields are left out.</p>
        <div className="hpa-form2">
          <F label="Website">
            <input className="hpa-input" value={C.website} maxLength={200} onChange={setC('website')} placeholder="e.g. careerlabconsulting.com" />
          </F>
          <F label="Contact email">
            <input className="hpa-input" type="email" value={C.email} maxLength={200} onChange={setC('email')} />
          </F>
          <F label="Phone">
            <input className="hpa-input" value={C.phone} maxLength={40} onChange={setC('phone')} />
          </F>
          <F label="Office address">
            <input className="hpa-input" value={C.address} maxLength={300} onChange={setC('address')} />
          </F>
          <F label="Privacy Policy link" hint="Empty = the portal’s own page (/assessment/privacy).">
            <input className="hpa-input" type="url" value={C.privacyUrl} maxLength={500} onChange={setC('privacyUrl')} placeholder="https://…" />
          </F>
          <F label="Terms link" hint="Empty = the portal’s own page (/assessment/terms).">
            <input className="hpa-input" type="url" value={C.termsUrl} maxLength={500} onChange={setC('termsUrl')} placeholder="https://…" />
          </F>
        </div>
      </section>

      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button type="button" className="hpa-btn pri" onClick={save} disabled={!dirty || busy}>
          {busy ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </div>
  );
}
