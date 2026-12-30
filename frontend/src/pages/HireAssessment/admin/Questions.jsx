import { useCallback, useEffect, useRef, useState } from 'react';
import Ic from '../icons';
import { admin } from '../api';
import { Badge, Filter, Modal, Spinner, ErrorBox, useToast, useDebounced, n } from './ui';

// Admin › Question bank — the MCQs the assessment draws from.
const KEYS = ['A', 'B', 'C', 'D'];
const BLANK = { text: '', options: ['', '', '', ''], answer: -1, topic: '', explanation: '', marks: 1, active: true, difficulty: 'Medium' };
const DIFFS = ['Hard', 'Medium', 'Easy'];
const DIFF_TONE = { Hard: 'red', Medium: 'amber', Easy: 'green' };
const CSV_SAMPLE = 'question,option A,option B,option C,option D,correct,topic,explanation,difficulty\n"What is 2 + 2?",3,4,5,22,B,Logical reasoning,"2 + 2 = 4",Easy\n';

function Editor({ initial, topics, onClose, onSaved }) {
  const toast = useToast();
  const [q, setQ] = useState(() => ({ ...BLANK, ...initial, options: [...((initial && initial.options) || BLANK.options)] }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k, v) => setQ((s) => ({ ...s, [k]: v }));
  const save = async () => {
    setErr('');
    if (q.text.trim().length < 5) return setErr('Write the question (at least 5 characters).');
    if (q.options.some((o) => !o.trim())) return setErr('Fill in all four options (A–D).');
    if (new Set(q.options.map((o) => o.trim().replace(/\s+/g, ' '))).size !== 4) return setErr('The four options must be different.');
    if (q.answer < 0) return setErr('Choose the correct option.');
    setBusy(true);
    try {
      const body = { text: q.text, options: q.options, answer: q.answer, topic: q.topic, explanation: q.explanation, marks: Number(q.marks) || 1, active: q.active, difficulty: q.difficulty || 'Medium' };
      if (initial && initial.id) await admin.updateQuestion(initial.id, body);
      else await admin.createQuestion(body);
      toast(initial && initial.id ? 'Question saved.' : 'Question added.');
      onSaved();
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
    return undefined;
  };
  return (
    <Modal title={initial && initial.id ? 'Edit question' : 'Add a question'} onClose={() => !busy && onClose()} wide>
      <label className="hpa-field">
        <span>Question</span>
        <textarea rows={3} value={q.text} maxLength={1000} onChange={(e) => set('text', e.target.value)} placeholder="Type the question" />
      </label>
      <div className="hpa-field" role="radiogroup" aria-label="Options — choose the correct one">
        <span>Options · pick the correct one</span>
        {q.options.map((o, i) => (
          <div key={i} className="hpa-opt-row">
            <input type="radio" name="hpa-correct" checked={q.answer === i} onChange={() => set('answer', i)} aria-label={`Option ${KEYS[i]} is correct`} />
            <span className="k" style={q.answer === i ? { background: '#15803D', color: '#fff' } : undefined}>
              {KEYS[i]}
            </span>
            <input
              className="hpa-input"
              value={o}
              maxLength={400}
              onChange={(e) => {
                const v = e.target.value;
                setQ((s) => ({ ...s, options: s.options.map((x, j) => (j === i ? v : x)) }));
              }}
              placeholder={`Option ${KEYS[i]}`}
              aria-label={`Option ${KEYS[i]}`}
            />
          </div>
        ))}
      </div>
      <div className="hpa-form2">
        <label className="hpa-field">
          <span>Topic</span>
          <input className="hpa-input" list="hpa-topics" value={q.topic} maxLength={60} onChange={(e) => set('topic', e.target.value)} placeholder="e.g. Data structures" />
          <datalist id="hpa-topics">
            {topics.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
          <small>Shown on the question and used for “Score by topic”.</small>
        </label>
        <label className="hpa-field">
          <span>Marks</span>
          <input className="hpa-input" type="number" min={1} max={10} value={q.marks} onChange={(e) => set('marks', e.target.value)} />
        </label>
        <label className="hpa-field">
          <span>Difficulty</span>
          <select className="hpa-input" value={q.difficulty || 'Medium'} onChange={(e) => set('difficulty', e.target.value)}>
            {DIFFS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <small>Hard questions are given first.</small>
        </label>
      </div>
      <label className="hpa-field">
        <span>Explanation (shown to the student after submitting)</span>
        <textarea rows={2} value={q.explanation} maxLength={1000} onChange={(e) => set('explanation', e.target.value)} placeholder="Why the correct answer is correct" />
      </label>
      <label className="hpa-note" style={{ cursor: 'pointer' }}>
        <input type="checkbox" checked={q.active} onChange={(e) => set('active', e.target.checked)} style={{ width: 18, height: 18, accentColor: '#1E40AF' }} />
        Active — can be picked for new attempts
      </label>
      {err ? <ErrorBox message={err} /> : null}
      <div className="acts">
        <button type="button" className="hpa-btn" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button type="button" className="hpa-btn pri" onClick={save} disabled={busy}>
          {busy ? 'Saving…' : 'Save question'}
        </button>
      </div>
    </Modal>
  );
}

function ImportCsv({ onClose, onDone }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const file = useRef(null);
  const go = async () => {
    setBusy(true);
    setRes(null);
    try {
      const r = await admin.importCsv(text);
      if (r.errors && r.errors.length) setRes(r);
      else {
        toast(`${r.added} question${r.added === 1 ? '' : 's'} added.`);
        onDone();
      }
    } catch (e) {
      setRes({ errors: [{ row: '—', message: e.message }] });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Import questions (CSV)" onClose={() => !busy && onClose()} wide>
      <p>
        One question a row: <b>question, option A, option B, option C, option D, correct (A–D), topic, explanation, difficulty (Easy / Medium / Hard — optional, Medium if empty)</b>. The first row may be a header. Nothing is added if any row has a problem.
      </p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" className="hpa-btn" onClick={() => file.current && file.current.click()}>
          <Ic name="upload" size={16} />
          Choose CSV file
        </button>
        <input
          ref={file}
          type="file"
          accept=".csv,text/csv"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files && e.target.files[0];
            if (!f) return;
            if (f.size > 1.5 * 1024 * 1024) {
              setRes({ errors: [{ row: '—', message: 'The file is larger than 1.5 MB.' }] });
              return;
            }
            setName(f.name);
            const rd = new FileReader();
            rd.onload = () => setText(String(rd.result || ''));
            rd.readAsText(f);
          }}
        />
        <span style={{ fontSize: 13, color: '#64748B' }}>{name || 'No file chosen'}</span>
        <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(CSV_SAMPLE)}`} download="question-bank-sample.csv" style={{ fontSize: 13, fontWeight: 600, marginLeft: 'auto' }}>
          Download a sample
        </a>
      </div>
      {text ? <span style={{ fontSize: 13, color: '#334155' }}>{text.split(/\r?\n/).filter((l) => l.trim()).length} lines read.</span> : null}
      {res && res.errors && res.errors.length ? (
        <div className="hpa-alert bad" role="alert" style={{ flexDirection: 'column', gap: 4 }}>
          <b>{res.failed ? `${res.failed} row${res.failed === 1 ? '' : 's'} need fixing — nothing was added.` : 'The file could not be imported.'}</b>
          {res.errors.map((e, i) => (
            <span key={i}>
              Row {e.row}: {e.message}
            </span>
          ))}
        </div>
      ) : null}
      <div className="acts">
        <button type="button" className="hpa-btn" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button type="button" className="hpa-btn pri" onClick={go} disabled={busy || !text}>
          {busy ? 'Importing…' : 'Import'}
        </button>
      </div>
    </Modal>
  );
}

export default function Questions() {
  const toast = useToast();
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim(), 300);
  const [topic, setTopic] = useState('');
  const [active, setActive] = useState('');
  const [diff, setDiff] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [edit, setEdit] = useState(null); // {} new | row
  const [importing, setImporting] = useState(false);
  const [del, setDel] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await admin.questions({ q: dq, topic, active, difficulty: diff, page, limit: 20 }));
      setError('');
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [dq, topic, active, diff, page]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => setPage(1), [dq, topic, active, diff]);

  const starter = async () => {
    setBusy(true);
    try {
      const r = await admin.loadStarter();
      toast(`${r.added} starter questions added.`);
      load();
    } catch (e) {
      toast(e.message, true);
    } finally {
      setBusy(false);
    }
  };
  const toggle = async (row) => {
    try {
      await admin.setQuestionActive(row.id, !row.active);
      setData((d) => ({ ...d, rows: d.rows.map((r) => (r.id === row.id ? { ...r, active: !row.active } : r)), active: d.active + (row.active ? -1 : 1) }));
    } catch (e) {
      toast(e.message, true);
    }
  };
  const remove = async () => {
    setBusy(true);
    try {
      await admin.removeQuestion(del.id);
      toast('Question deleted.');
      setDel(null);
      load();
    } catch (e) {
      toast(e.message, true);
    } finally {
      setBusy(false);
    }
  };

  const short = data && data.active < data.needed;
  return (
    <div className="hpa-page">
      <div className="hpa-head">
        <div>
          <h1>Question bank</h1>
          <p>{data ? `${n(data.active)} active of ${n(data.all)} · each attempt uses ${n(Math.min(data.needed, data.active))} questions of the level chosen in Settings, each from a different topic — round robin, a question goes to one student only until every question of that level has been used` : 'Loading…'}</p>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {data && data.all === 0 ? (
            <button type="button" className="hpa-flt" onClick={starter} disabled={busy}>
              {busy ? 'Loading…' : 'Load 100 starter questions'}
            </button>
          ) : null}
          <button type="button" className="hpa-flt" onClick={() => setImporting(true)}>
            <Ic name="upload" size={16} />
            Import CSV
          </button>
          <button type="button" className="hpa-flt pri" onClick={() => setEdit({})}>
            <Ic name="plus" size={16} />
            Add question
          </button>
        </div>
      </div>

      {short ? (
        <div className="hpa-alert warn">
          <Ic name="alert" size={18} style={{ flex: 'none', marginTop: 1 }} />
          <span>
            The aptitude test is set to {data.needed} questions but only {data.active} are active{data.active ? `, so each attempt will have ${data.active}` : ' — students can’t start until questions are added'}. Add questions or change the number in Settings.
          </span>
        </div>
      ) : null}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        <label className="hpa-flt" style={{ cursor: 'text' }}>
          <Ic name="search" size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search questions" aria-label="Search questions" />
        </label>
        <Filter label="Topic" value={topic} onChange={setTopic} options={(data && data.topics) || []} />
        <Filter label="Difficulty" value={diff} onChange={setDiff} options={DIFFS} />
        <Filter
          label="Status"
          value={active}
          onChange={setActive}
          options={[
            ['true', 'Active'],
            ['false', 'Inactive'],
          ]}
        />
      </div>
      {error ? <ErrorBox message={error} onRetry={load} /> : null}

      <div className="hpa-card" style={{ overflow: 'hidden' }}>
        {!data ? (
          <Spinner />
        ) : data.rows.length === 0 ? (
          <div className="hpa-empty">
            <b>{data.all ? 'No questions match these filters' : 'The question bank is empty'}</b>
            <span>{data.all ? 'Try another filter.' : 'Load the 100 starter questions, import a CSV or add questions one by one.'}</span>
          </div>
        ) : (
          <div style={{ overflowX: 'auto', opacity: loading ? 0.6 : 1 }}>
            <table>
              <thead>
                <tr>
                  <th style={{ width: 48 }}>#</th>
                  <th>Question</th>
                  <th>Topic</th>
                  <th>Level</th>
                  <th>Correct</th>
                  <th>Marks</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r, i) => (
                  <tr key={r.id}>
                    <td style={{ color: '#64748B' }}>{(data.page - 1) * data.size + i + 1}</td>
                    <td className="hpa-qtext">{r.text}</td>
                    <td>{r.topic}</td>
                    <td>
                      <Badge tone={DIFF_TONE[r.difficulty] || 'amber'}>{r.difficulty || 'Medium'}</Badge>
                      {r.served ? <small style={{ display: 'block', color: '#64748B', marginTop: 2 }}>given {r.served}×</small> : null}
                    </td>
                    <td style={{ whiteSpace: 'normal', minWidth: 160, maxWidth: 260 }}>
                      <b style={{ color: '#15803D' }}>{KEYS[r.answer]}</b> · {r.options[r.answer]}
                    </td>
                    <td>{r.marks}</td>
                    <td>
                      <button type="button" onClick={() => toggle(r)} style={{ border: 0, background: 'none', padding: 0, cursor: 'pointer' }} aria-label={r.active ? 'Active — click to turn off' : 'Inactive — click to turn on'} title={r.active ? 'Click to turn off' : 'Click to turn on'}>
                        <Badge tone={r.active ? 'green' : 'grey'} dot>
                          {r.active ? 'Active' : 'Inactive'}
                        </Badge>
                      </button>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                        <button type="button" className="hpa-iconbtn" onClick={() => setEdit(r)} aria-label="Edit question" title="Edit">
                          <Ic name="pencil" size={15} />
                        </button>
                        <button type="button" className="hpa-iconbtn danger" onClick={() => setDel(r)} aria-label="Delete question" title="Delete">
                          <Ic name="trash" size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > data.size ? (
          <div className="hpa-foot">
            <span>
              Showing {(data.page - 1) * data.size + 1}–{Math.min(data.total, data.page * data.size)} of {n(data.total)}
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

      {edit ? (
        <Editor
          initial={edit}
          topics={(data && data.topics) || []}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            load();
          }}
        />
      ) : null}
      {importing ? (
        <ImportCsv
          onClose={() => setImporting(false)}
          onDone={() => {
            setImporting(false);
            load();
          }}
        />
      ) : null}
      {del ? (
        <Modal title="Delete this question?" onClose={() => !busy && setDel(null)}>
          <p>“{del.text}”</p>
          <p>It won’t be picked for new attempts. Students who already answered it still see it in their review.</p>
          <div className="acts">
            <button type="button" className="hpa-btn" onClick={() => setDel(null)} disabled={busy}>
              Cancel
            </button>
            <button type="button" className="hpa-btn pri" style={{ background: '#B91C1C', borderColor: '#B91C1C' }} onClick={remove} disabled={busy}>
              {busy ? 'Deleting…' : 'Delete'}
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
