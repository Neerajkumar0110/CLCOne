import { useCallback, useEffect, useState } from 'react';
import { admin } from '../api';
import { Badge, Spinner, ErrorBox, n } from './ui';

// Admin › Emails — the four emails a student receives, with live previews
// (sample data) and how many went out. Wording can be edited in Messenger › Email.
export default function Emails() {
  const [list, setList] = useState(null);
  const [sel, setSel] = useState('hire-assessment-link');
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      setList(await admin.emails());
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    let alive = true;
    setPreview(null);
    admin
      .emailPreview(sel)
      .then((p) => alive && setPreview(p))
      .catch((e) => alive && setPreview({ error: e.message }));
    return () => {
      alive = false;
    };
  }, [sel]);

  return (
    <div className="hpa-page">
      <div className="hpa-head">
        <div>
          <h1>Emails</h1>
          <p>What a student receives, in order. Previews use sample data and your current Settings.</p>
        </div>
        <a className="hpa-flt" href="/messenger/email">
          Edit wording in Messenger › Email
        </a>
      </div>
      {error ? <ErrorBox message={error} onRetry={load} /> : null}
      <div className="hpa-mail">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {!list ? <Spinner /> : null}
          {(list || []).map((m, i) => (
            <button key={m.key} type="button" className={`hpa-mail-item${sel === m.key ? ' on' : ''}`} onClick={() => setSel(m.key)} aria-pressed={sel === m.key}>
              <span className="hpa-mail-label" style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: '#1E40AF', fontSize: 12 }}>EMAIL {i + 1}</span>
              <b>{m.name}</b>
              <span className="hpa-mail-when">{m.when}</span>
              <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                <Badge tone="green">{n(m.sent)} sent</Badge>
                {m.failed ? <Badge tone="red">{n(m.failed)} failed</Badge> : null}
                {!m.enabled ? <Badge tone="amber">Switched off</Badge> : null}
                {m.edited ? <Badge tone="blue">Edited wording</Badge> : null}
              </span>
            </button>
          ))}
        </div>
        <section className="hpa-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
          {!preview ? (
            <Spinner label="Loading preview…" />
          ) : preview.error ? (
            <ErrorBox message={preview.error} />
          ) : (
            <>
              <span className="hpa-mail-subject-label" style={{ fontSize: 13, color: '#64748B' }}>
                Subject: <b className="hpa-mail-subject" style={{ color: '#0F172A' }}>{preview.subject}</b>
              </span>
              <iframe className="mail" title={`Preview: ${preview.subject}`} srcDoc={preview.html} sandbox="" />
            </>
          )}
        </section>
      </div>
    </div>
  );
}
