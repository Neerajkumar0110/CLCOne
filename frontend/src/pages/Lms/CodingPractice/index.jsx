// Learner › Coding practice (LMS gaps PDF 2026-12-13 #07): Python exercises
// with an in-LMS code editor. "Run" runs the code once in the sandbox (with
// your own input); "Submit" checks it against every test case, saves the
// attempt and shows the result. Time on this page counts as coding practice
// in the Practice Tracker.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Empty, Input, Skeleton, Tag, message } from 'antd';
import { PlayCircleOutlined, SendOutlined, ArrowLeftOutlined, CheckCircleFilled, CloseCircleFilled, CodeOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { request } from '@/request';
import './codingPractice.css';

const api = {
  list: () => request.get({ entity: 'lms/practice/exercises' }),
  one: (id) => request.get({ entity: `lms/practice/exercises/${id}` }),
  run: (id, code, stdin) => request.post({ entity: `lms/practice/exercises/${id}/run`, jsonData: { code, stdin } }),
  submit: (id, code) => request.post({ entity: `lms/practice/exercises/${id}/submit`, jsonData: { code } }),
};
const DIFF = { Easy: 'green', Medium: 'orange', Hard: 'red' };

// a plain textarea that behaves like a code editor: Tab indents, Enter keeps the indent
export function CodeArea({ value, onChange, rows = 18, readOnly = false, label = 'Code' }) {
  const ref = useRef(null);
  const onKeyDown = (e) => {
    const el = e.target;
    const { selectionStart: s, selectionEnd: t } = el;
    if (e.key === 'Tab') {
      e.preventDefault();
      const next = `${value.slice(0, s)}    ${value.slice(t)}`;
      onChange(next);
      requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = s + 4; });
    } else if (e.key === 'Enter') {
      const lineStart = value.lastIndexOf('\n', s - 1) + 1;
      const indent = (value.slice(lineStart, s).match(/^\s*/) || [''])[0] + (/:\s*$/.test(value.slice(lineStart, s)) ? '    ' : '');
      if (indent) {
        e.preventDefault();
        const next = `${value.slice(0, s)}\n${indent}${value.slice(t)}`;
        onChange(next);
        requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = s + 1 + indent.length; });
      }
    }
  };
  return (
    <textarea
      ref={ref}
      className="cp-code"
      aria-label={label}
      value={value}
      readOnly={readOnly}
      rows={rows}
      spellCheck={false}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={readOnly ? undefined : onKeyDown}
    />
  );
}

function Exercise({ id, onBack }) {
  const [d, setD] = useState(null);
  const [code, setCode] = useState('');
  const [stdin, setStdin] = useState('');
  const [out, setOut] = useState(null);
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState('');
  const load = useCallback(async () => {
    const r = await api.one(id);
    const x = r && r.result;
    setD(x || false);
    if (x) setCode((c) => c || (x.attempts[0] && x.attempts[0].code) || x.starterCode || '');
  }, [id]);
  useEffect(() => { load(); }, [load]);
  if (d === null) return <Skeleton active paragraph={{ rows: 8 }} />;
  if (d === false) return <Empty description="This exercise is not available." />;
  const doRun = async () => {
    setBusy('run');
    const r = await api.run(id, code, stdin);
    setBusy('');
    if (r && r.success) setOut(r.result);
  };
  const doSubmit = async () => {
    setBusy('submit');
    const r = await api.submit(id, code);
    setBusy('');
    if (r && r.success) {
      setRes(r.result);
      message[r.result.solved ? 'success' : 'info'](r.message);
      load();
    }
  };
  return (
    <div className="cp-ex">
      <button type="button" className="cp-back" onClick={onBack}><ArrowLeftOutlined /> All exercises</button>
      <div className="cp-ex-grid">
        <section className="cp-card">
          <div className="cp-ex-head">
            <h2>{d.title}</h2>
            <span><Tag color={DIFF[d.difficulty]}>{d.difficulty}</Tag>{d.topic && <Tag>{d.topic}</Tag>}</span>
          </div>
          <div className="cp-prompt">{d.prompt || 'No instructions.'}</div>
          {d.tests.length > 0 && (
            <>
              <b className="cp-sub">Sample tests</b>
              {d.tests.map((t, i) => (
                <div key={i} className="cp-test">
                  <div><small>Input</small><pre>{t.stdin || '(none)'}</pre></div>
                  <div><small>Expected output</small><pre>{t.expected}</pre></div>
                </div>
              ))}
            </>
          )}
          <p className="cp-note">{d.testCount} test{d.testCount === 1 ? '' : 's'} in total{d.testCount > d.tests.length ? ` (${d.testCount - d.tests.length} hidden)` : ''}. Read input with <code>input()</code> and print the answer.</p>
          {d.attempts.length > 0 && (
            <>
              <b className="cp-sub">Your attempts</b>
              <ul className="cp-atts">
                {d.attempts.map((a) => (
                  <li key={a.id}>
                    {a.solved ? <CheckCircleFilled style={{ color: '#16a34a' }} /> : <CloseCircleFilled style={{ color: '#dc2626' }} />} {a.passed}/{a.total} tests · {a.score}%{a.codeScore != null ? ` · code score ${a.codeScore}/100` : ''} · {dayjs(a.at).format('D MMM, h:mm A')}
                    <button type="button" className="cp-link" onClick={() => setCode(a.code || '')}>Load this code</button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
        <section className="cp-card">
          <div className="cp-ex-head"><b><CodeOutlined /> Python editor</b><button type="button" className="cp-link" onClick={() => setCode(d.starterCode || '')}>Reset to starter code</button></div>
          <CodeArea value={code} onChange={setCode} label="Your Python code" />
          <label className="cp-sub" htmlFor="cp-stdin">Custom input (for Run)</label>
          <Input.TextArea id="cp-stdin" rows={2} value={stdin} onChange={(e) => setStdin(e.target.value)} placeholder="Typed lines are given to input()" />
          <div className="cp-actions">
            <Button icon={<PlayCircleOutlined />} loading={busy === 'run'} disabled={!!busy} onClick={doRun}>Run</Button>
            <Button type="primary" icon={<SendOutlined />} loading={busy === 'submit'} disabled={!!busy} onClick={doSubmit}>Submit</Button>
          </div>
          {out && (
            <div className="cp-out">
              <small>Output</small>
              <pre className={out.error ? 'err' : ''}>{out.error || out.output || '(no output)'}</pre>
            </div>
          )}
          {res && (
            <div className="cp-out">
              <small>Result · {res.passed}/{res.total} tests passed{res.codeScore != null ? ` · code score ${res.codeScore}/100` : ''}</small>
              <ol className="cp-results">
                {res.results.map((r, i) => (
                  <li key={i} className={r.passed ? 'ok' : 'bad'}>
                    {r.passed ? '✓' : '✕'} Test {i + 1}{r.hidden ? ' (hidden)' : ''}
                    {!r.hidden && !r.passed && (r.error || r.output) ? <pre>{r.error || r.output}</pre> : null}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default function CodingPractice() {
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState('');
  const [q, setQ] = useState('');
  const load = useCallback(async () => {
    const r = await api.list().catch(() => null);
    setRows((r && r.result) || []);
  }, []);
  useEffect(() => { if (!open) load(); }, [open, load]);
  if (open) return <div className="ld-page cp"><Exercise id={open} onBack={() => setOpen('')} /></div>;
  if (!rows) return <Skeleton active paragraph={{ rows: 6 }} style={{ padding: 24 }} />;
  const needle = q.trim().toLowerCase();
  const shown = rows.filter((r) => !needle || `${r.title} ${r.topic} ${r.difficulty}`.toLowerCase().includes(needle));
  const solved = rows.filter((r) => r.mine.solved).length;
  return (
    <div className="ld-page cp">
      <div className="cp-hero">
        <div>
          <h1><CodeOutlined /> Coding practice</h1>
          <p>Solve Python exercises in the editor. Run your code, then submit to check it against the tests.</p>
        </div>
        <div className="cp-kpis">
          <span><b>{rows.length}</b> exercises</span>
          <span><b>{solved}</b> solved</span>
          <span><b>{rows.reduce((s, r) => s + r.mine.tries, 0)}</b> attempts</span>
        </div>
      </div>
      <Input.Search allowClear placeholder="Search exercises" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 360 }} />
      {shown.length === 0 ? (
        <Empty description={rows.length ? 'No exercise matches.' : 'No practice exercises yet — your Project Manager will add them.'} />
      ) : (
        <div className="cp-list">
          {shown.map((r) => (
            <button key={r.id} type="button" className="cp-item" onClick={() => setOpen(r.id)}>
              <span className="cp-item-t">{r.title}</span>
              <span className="cp-item-m"><Tag color={DIFF[r.difficulty]}>{r.difficulty}</Tag>{r.topic && <Tag>{r.topic}</Tag>}</span>
              <span className="cp-item-s">
                {r.mine.solved ? <Tag color="green">Solved</Tag> : r.mine.tries ? <Tag color="orange">Best {r.mine.best}%</Tag> : <Tag>Not tried</Tag>}
                {r.mine.tries > 0 && <small>{r.mine.tries} attempt{r.mine.tries === 1 ? '' : 's'}</small>}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
