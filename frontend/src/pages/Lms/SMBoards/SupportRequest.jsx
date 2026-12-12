// Support › Tickets — "Raise a ticket" (2026-12-04, user ask).
// Only the Support role sees the button. A Support user raises a ticket for
// themselves: which page (category) and which part of it, details,
// screenshots / images / PDF / files, links, priority, and who it goes to
// (everyone at owner / Super Admin / Admin, or one person). It lands in the
// admins' Tickets list; the raiser follows it under "My requests".
import { useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { Modal, message } from 'antd';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { FEATURE_SECTIONS } from '@/config/featureSections';
import { request } from '@/request';
import lmsApi from '../api';
import './supportRequest.css';

// the parts of each Support page someone can point at
const AREAS = {
  dashboard: ['Summary cards / counts', 'Today’s work list', 'Charts & trends', 'Alerts'],
  tickets: ['Ticket list & filters', 'Ticket detail / reply', 'Assign & SLA timer', 'Repeated problems (PRB)', 'Staff escalations', 'Attachments'],
  attendance: ['Class attendance', 'Absence escalation queue', 'Corrections', 'Attendance dashboard', 'Absence emails'],
  comms: ['Automation rules', 'Delivery log', 'Email templates', 'WhatsApp / SMS messages'],
  certificates: ['Approval queue', 'Approve & issue', 'Roster, rules & send', 'Catalogue', 'Revoke a certificate'],
  learners: ['Learner status', 'CSV import', 'Login credentials', 'Candidates list', 'Batch assignment'],
  classes: ['Week scheduler', 'Batches', 'Change class time', 'Teacher assignment'],
  'live-classes': ['Start / join class', 'Class link (BBB)', 'Audio / video in class', 'Class list'],
  calendar: ['Calendar view', 'Postpone / reschedule', 'Holidays'],
  recordings: ['Recording library', 'Missing / failed recording', 'Rename & import', 'Recovery', 'Video / audio quality'],
  'extension-desk': ['Extension requests', 'Approve / reject', 'Deadlines'],
  inactive: ['Inactive learner list', 'Outreach / follow-up', 'Reactivation'],
};
const EXTRA = [
  { key: 'x-dashboard', label: 'Dashboard', areas: ['Summary', 'Charts', 'Page not loading'] },
  { key: 'x-whatsapp', label: 'WhatsApp', areas: ['Connect / QR scan', 'Messages not coming', 'Cannot send', 'Inbox'] },
  { key: 'x-account', label: 'Login / my account', areas: ['Cannot log in', 'Password', 'Access / permission missing'] },
  { key: 'x-other', label: 'Other', areas: [] },
];
const ALWAYS = ['Whole page / not loading', 'Something else'];
const PRIORITIES = [['Urgent', 'Critical — work is stopped'], ['High', 'High — needed today'], ['Medium', 'Normal'], ['Low', 'Low — when possible']];
const ACCEPT = '.png,.jpg,.jpeg,.webp,.gif,.pdf,.doc,.docx,.xls,.xlsx,.csv,.ppt,.pptx,.txt';
const isImgName = (n) => /\.(png|jpe?g|gif|webp)$/i.test(String(n || ''));

// every tab the Support role has in its sidebar, plus a few fixed ones
function supportPages() {
  const ok = (x) => (!x.roles || x.roles.includes('Support')) && !(x.hideFor || []).includes('Support') && !x.hideInNav;
  const out = [];
  FEATURE_SECTIONS.filter((s) => s.roles && s.roles.includes('Support') && ok(s)).forEach((s) => {
    (s.tabs || []).filter(ok).forEach((t) => {
      const sub = (t.combo || []).filter((c) => !c.roles || c.roles.includes('Support')).map((c) => c.label);
      // curated parts when we have them, else the tab's own sub-tabs
      const areas = AREAS[t.key] ? AREAS[t.key] : sub;
      out.push({ key: `${s.key}/${t.key}`, label: s.key === 'support-mgr' ? t.label : `${s.label} › ${t.label}`, areas });
    });
  });
  const seen = new Set(out.map((p) => p.label.toLowerCase()));
  EXTRA.forEach((e) => !seen.has(e.label.toLowerCase()) && out.push(e));
  return out;
}

const blank = { page: '', area: '', subject: '', description: '', priority: 'Medium', toId: '' };

export default function SupportRequestButton() {
  const me = useSelector(selectCurrentAdmin);
  const [open, setOpen] = useState(false);
  if (!me || me.role !== 'Support') return null;
  return (
    <>
      <button type="button" className="sr-btn" onClick={() => setOpen(true)}>
        <span aria-hidden="true">＋</span> Raise a ticket
      </button>
      {open && <SupportRequestModal onClose={() => setOpen(false)} />}
    </>
  );
}

// reusable: Support (defaults) and Teacher (pages / people / submit / upload passed in)
export function SupportRequestModal({ onClose, pages: pagesIn, loadPeople, submit: submitFn, uploadEntity = 'lms/admin/sm/tickets/upload', intro, onDone }) {
  const [pages] = useState(() => pagesIn || supportPages());
  const [people, setPeople] = useState([]);
  const [f, setF] = useState(blank);
  const [files, setFiles] = useState([]); // { name, url } | { name, uploading: true, id }
  const [links, setLinks] = useState([]);
  const [link, setLink] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const fileRef = useRef(null);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v, ...(k === 'page' ? { area: '' } : {}) }));
  const page = pages.find((p) => p.key === f.page);
  const areas = page ? [...page.areas, ...ALWAYS.filter((a) => !page.areas.includes(a))] : [];
  const uploading = files.some((x) => x.uploading);

  useEffect(() => {
    (loadPeople ? loadPeople() : lmsApi.smSupportPeople().then((r) => (r && r.success ? r.result || [] : []))).then((list) => setPeople(list || [])).catch(() => {});
  }, []);

  const upload = async (list) => {
    const arr = [...list].slice(0, 10 - files.length);
    for (const file of arr) {
      if (file.size > 20 * 1024 * 1024) { message.warning(`${file.name} is over 20 MB.`); continue; }
      const id = Math.random().toString(36).slice(2);
      const name = file.name && file.name !== 'image.png' ? file.name : `screenshot-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
      setFiles((x) => [...x, { id, name, uploading: true }]);
      const fd = new FormData();
      fd.append('file', file, name);
      // eslint-disable-next-line no-await-in-loop
      const r = await request.post({ entity: uploadEntity, jsonData: fd });
      setFiles((x) => (r && r.success ? x.map((y) => (y.id === id ? { ...r.result, id } : y)) : x.filter((y) => y.id !== id)));
      if (!(r && r.success)) message.error((r && r.message) || `${name} could not be attached.`);
    }
  };

  // paste a screenshot straight from the clipboard (Win + Shift + S, then Ctrl + V)
  useEffect(() => {
    const onPaste = (e) => {
      const imgs = [...((e.clipboardData && e.clipboardData.files) || [])].filter((x) => x.type.startsWith('image/'));
      if (imgs.length) {
        e.preventDefault();
        upload(imgs);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  const addLink = () => {
    let u = link.trim();
    if (!u) return;
    if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
    if (!/^https?:\/\/[^\s.]+\.[^\s]+$/i.test(u)) return setErr('That link does not look right — paste the full address.');
    if (!links.includes(u)) setLinks((x) => [...x, u].slice(0, 10));
    setLink('');
    setErr('');
  };

  const submit = async () => {
    if (!f.page) return setErr('Pick the page it is about.');
    if (!f.subject.trim()) return setErr('Write a short subject.');
    if (uploading) return setErr('Wait for the files to finish uploading.');
    setErr('');
    setBusy(true);
    const pending = link.trim() ? [...links, /^https?:\/\//i.test(link.trim()) ? link.trim() : `https://${link.trim()}`] : links;
    const r = await (submitFn || lmsApi.smSupportRequest)({
      subject: f.subject.trim(),
      description: f.description.trim(),
      category: page ? page.label : f.page,
      area: f.area,
      priority: f.priority,
      toId: f.toId || undefined,
      links: pending,
      attachments: files.filter((x) => x.url).map(({ name, url }) => ({ name, url })),
    });
    setBusy(false);
    if (!(r && r.success)) return setErr((r && r.message) || 'Could not send it — try again.');
    message.success(r.message || 'Ticket sent.');
    window.dispatchEvent(new Event('sm-tickets:reload'));
    if (onDone) onDone();
    return onClose();
  };

  const to = people.find((p) => p.id === f.toId);
  return (
    <Modal open onCancel={onClose} footer={null} width={720} centered destroyOnClose rootClassName="sr-modal-root" title={null}>
      <div className="sr">
        <header className="sr-head">
          <h2>Raise a ticket</h2>
          <p>{intro || <>For something you need from owner, Super Admin, Admin or a Teacher — a bug, an access problem, a class question, a decision. They get it in their Tickets list and you see every reply under <b>Sent to admin</b>.</>}</p>
        </header>

        <div className="sr-grid">
          <label className="ld-label">
            <span>Page (category) <em>*</em></span>
            <select className="ld-inp" value={f.page} onChange={(e) => set('page', e.target.value)} aria-required="true">
              <option value="">Choose the page…</option>
              {pages.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
          </label>
          <label className="ld-label">
            Which part of the page
            <select className="ld-inp" value={f.area} disabled={!page} onChange={(e) => set('area', e.target.value)}>
              <option value="">{page ? 'Choose the part…' : 'Pick a page first'}</option>
              {areas.map((a) => <option key={a}>{a}</option>)}
            </select>
          </label>
        </div>

        <label className="ld-label">
          <span>Subject <em>*</em></span>
          <input className="ld-inp" maxLength={200} placeholder="e.g. Recording of 3 Dec class is not showing" value={f.subject} onChange={(e) => set('subject', e.target.value)} />
        </label>
        <label className="ld-label">
          What happened
          <textarea className="ld-inp sr-ta" maxLength={5000} placeholder="Steps, batch / learner name, what you expected, what you saw…" value={f.description} onChange={(e) => set('description', e.target.value)} />
        </label>

        <div className="sr-cap">Screenshots, images, PDF or files</div>
        <div
          className={`sr-drop${drag ? ' on' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); upload(e.dataTransfer.files); }}
          onClick={() => fileRef.current && fileRef.current.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && fileRef.current && fileRef.current.click()}
        >
          <b>Drop files here, click to choose, or press Ctrl + V to paste a screenshot</b>
          <span>Images, PDF, Word, Excel, PowerPoint or text · up to 20 MB each · max 10</span>
          <input ref={fileRef} type="file" hidden multiple accept={ACCEPT} onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
        </div>
        {files.length > 0 && (
          <ul className="sr-files">
            {files.map((x) => (
              <li key={x.id} className={x.uploading ? 'up' : ''}>
                <span className="sr-ico" aria-hidden="true">{isImgName(x.name) ? '🖼' : /\.pdf$/i.test(x.name) ? '📕' : '📎'}</span>
                <span className="sr-fname" title={x.name}>{x.name}</span>
                {x.uploading ? <small>Uploading…</small> : <button type="button" aria-label={`Remove ${x.name}`} onClick={() => setFiles((l) => l.filter((y) => y.id !== x.id))}>×</button>}
              </li>
            ))}
          </ul>
        )}

        <div className="sr-cap">Links (URL)</div>
        <div className="sr-link">
          <input className="ld-inp" placeholder="Paste a link — page address, Drive, Loom video…" value={link} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLink(); } }} />
          <button type="button" className="ld-btn2" onClick={addLink} disabled={!link.trim()}>Add link</button>
        </div>
        {links.length > 0 && (
          <ul className="sr-files">
            {links.map((u) => (
              <li key={u}>
                <span className="sr-ico" aria-hidden="true">🔗</span>
                <a className="sr-fname" href={u} target="_blank" rel="noreferrer" title={u}>{u}</a>
                <button type="button" aria-label={`Remove ${u}`} onClick={() => setLinks((l) => l.filter((y) => y !== u))}>×</button>
              </li>
            ))}
          </ul>
        )}

        <div className="sr-grid">
          <label className="ld-label">
            Priority
            <select className="ld-inp" value={f.priority} onChange={(e) => set('priority', e.target.value)}>
              {PRIORITIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label className="ld-label">
            Send to
            <select className="ld-inp" value={f.toId} onChange={(e) => set('toId', e.target.value)}>
              <option value="">Owner, Super Admin & Admin (all)</option>
              {people.some((p) => p.role === 'Teacher') ? (
                <>
                  <optgroup label="Management">
                    {people.filter((p) => p.role !== 'Teacher').map((p) => <option key={p.id} value={p.id}>{p.name} — {p.role === 'owner' ? 'Owner' : p.role}</option>)}
                  </optgroup>
                  <optgroup label="Teachers">
                    {people.filter((p) => p.role === 'Teacher').map((p) => <option key={p.id} value={p.id}>{p.name} — Teacher</option>)}
                  </optgroup>
                </>
              ) : (
                people.map((p) => <option key={p.id} value={p.id}>{p.name} — {p.role === 'owner' ? 'Owner' : p.role}</option>)
              )}
            </select>
          </label>
        </div>

        {err && <div className="sr-err" role="alert">{err}</div>}

        <footer className="sr-foot">
          <span className="sr-to">{to ? `Goes to ${to.name}${to.role === 'Teacher' ? ' (Teacher — sees it in their panel)' : ''}` : 'Goes to everyone at owner, Super Admin and Admin'}</span>
          <div>
            <button type="button" className="ld-btn2" onClick={onClose} disabled={busy}>Cancel</button>
            <button type="button" className="ld-btn" onClick={submit} disabled={busy || uploading}>{busy ? 'Sending…' : 'Send ticket'}</button>
          </div>
        </footer>
      </div>
    </Modal>
  );
}
