import React, { useEffect, useState } from 'react';
import { Alert, Input, Segmented, Spin, message } from 'antd';
import { RobotOutlined } from '@ant-design/icons';
import { request } from '@/request';

// AI coding help (LMS Pending Implementation PDF 2026-12-05 #17): paste code
// (and the error), pick Explain / Find the bug / Optimise / Ask, get a
// mentor-style answer. Server-side only (the key never reaches the browser),
// daily limit per learner, closed during a test. Code written in the Code
// Editor can be pasted here.

// fenced ``` blocks as code, the rest as plain text (no HTML is rendered)
function Answer({ text }) {
  const parts = String(text || '').split(/```/);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 14, lineHeight: 1.6 }}>
      {parts.map((p, i) => {
        if (i % 2 === 0) return p.trim() ? <div key={i} style={{ whiteSpace: 'pre-wrap' }}>{p.trim()}</div> : null;
        const nl = p.indexOf('\n');
        const code = nl >= 0 ? p.slice(nl + 1) : p;
        return (
          <div key={i} style={{ position: 'relative' }}>
            <pre style={{ background: '#0f172a', color: '#e2e8f0', padding: 12, borderRadius: 8, overflowX: 'auto', margin: 0, fontSize: 12.5 }}>{code.replace(/\n$/, '')}</pre>
            <button type="button" className="ld-btn2 xs" style={{ position: 'absolute', top: 6, right: 6 }} onClick={() => { navigator.clipboard.writeText(code).then(() => message.success('Copied')); }}>Copy</button>
          </div>
        );
      })}
    </div>
  );
}

export default function AiAssistant() {
  const [st, setSt] = useState(null);
  const [mode, setMode] = useState('explain');
  const [code, setCode] = useState('');
  const [question, setQuestion] = useState('');
  const [error, setError] = useState('');
  const [language, setLanguage] = useState('Python');
  const [busy, setBusy] = useState(false);
  const [answers, setAnswers] = useState([]);
  useEffect(() => {
    request.get({ entity: 'lms/ai/status' }).then((r) => setSt((r && r.result) || { enabled: false })).catch(() => setSt({ enabled: false }));
  }, []);
  if (!st) return <Spin style={{ margin: 40 }} />;
  const ask = async () => {
    setBusy(true);
    const r = await request.post({ entity: 'lms/ai/assist', jsonData: { mode, code, question, error, language } }).catch((e) => ({ success: false, message: e.message }));
    setBusy(false);
    if (!r || r.success === false) return message.error((r && r.message) || 'Could not get an answer.');
    setAnswers((a) => [{ mode, question: question || (mode === 'ask' ? '' : { explain: 'Explain this code', debug: 'Find the bug', optimize: 'Optimise this code' }[mode]), answer: r.result.answer, at: new Date() }, ...a].slice(0, 10));
    setSt((s) => ({ ...s, remaining: r.result.remaining }));
  };
  const total = code.length + question.length + error.length;
  return (
    <div className="ld-page" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 1100 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <RobotOutlined style={{ fontSize: 26, color: '#2f5fd0' }} />
        <div>
          <h1 style={{ margin: 0, fontSize: 22 }}>AI coding help</h1>
          <div className="ld-muted" style={{ fontSize: 13 }}>Explain code, find a bug, improve it, or ask a question. It teaches the approach — for graded work it gives hints, not full solutions.</div>
        </div>
        {st.remaining != null && <span className="ld-muted" style={{ marginLeft: 'auto', fontSize: 13 }}>{st.remaining} of {st.dailyLimit} requests left today</span>}
      </div>
      {!st.enabled ? (
        <Alert type="info" showIcon message={st.configured ? 'The AI assistant is turned off right now.' : 'The AI assistant is not set up yet.'} description="It opens once Management turns it on." />
      ) : (
        <>
          <section className="ld-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <Segmented value={mode} onChange={setMode} options={[{ value: 'explain', label: 'Explain' }, { value: 'debug', label: 'Find the bug' }, { value: 'optimize', label: 'Optimise' }, { value: 'ask', label: 'Ask a question' }]} />
              <select className="ld-inp" aria-label="Language" value={language} onChange={(e) => setLanguage(e.target.value)}>
                {['Python', 'SQL', 'JavaScript', 'Java', 'C++', 'Bash', 'Other'].map((l) => <option key={l}>{l}</option>)}
              </select>
              <span className="ld-muted" style={{ marginLeft: 'auto', fontSize: 12, color: total > st.maxChars ? '#b91c1c' : undefined }}>{total}/{st.maxChars} characters</span>
            </div>
            <Input.TextArea rows={10} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Paste your code here" style={{ fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 13 }} />
            {mode === 'debug' && <Input.TextArea rows={3} value={error} onChange={(e) => setError(e.target.value)} placeholder="Paste the error message (optional)" style={{ fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12.5 }} />}
            <Input.TextArea rows={2} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={mode === 'ask' ? 'Your question' : 'Anything specific? (optional)'} />
            <div><button type="button" className="ld-btn" disabled={busy || total > st.maxChars || (!code.trim() && !question.trim())} onClick={ask}>{busy ? 'Thinking…' : 'Ask the assistant'}</button></div>
            <div className="ld-muted" style={{ fontSize: 11.5 }}>What you send here goes to the AI provider to be answered — do not paste passwords, keys or personal data.</div>
          </section>
          {busy && <Spin />}
          {answers.map((a, i) => (
            <section key={i} className="ld-card" style={{ padding: 16 }}>
              <div className="ld-muted" style={{ fontSize: 12, marginBottom: 6 }}>{a.question || 'Your question'} · {a.at.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</div>
              <Answer text={a.answer} />
            </section>
          ))}
        </>
      )}
    </div>
  );
}
