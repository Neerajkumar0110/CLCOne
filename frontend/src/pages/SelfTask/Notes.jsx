import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Dropdown, Empty, Input, message, Segmented } from 'antd';
import { FileTextOutlined, DownloadOutlined, PlusOutlined, PaperClipOutlined, SearchOutlined, FileWordOutlined, FilePdfOutlined, FileMarkdownOutlined, Html5Outlined, SaveOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import DOMPurify from 'dompurify';
import api from './api';
import RichEditor from './RichEditor';
import { useWs, useDocSaver, SaveBadge, VersionsModal, CommentsDrawer, ShareModal, DocList, DocActions, TB, StxEmpty } from './shared';
import { AttachDrawer } from './Sheets';
import { download } from './sheetIO';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function toMarkdown(html) {
  const d = document.createElement('div');
  d.innerHTML = html;
  const walk = (n, depth = 0) => {
    if (n.nodeType === 3) return n.textContent;
    const kids = [...n.childNodes].map((c) => walk(c, depth + 1)).join('');
    switch (n.nodeName) {
      case 'H1': return `# ${kids}\n\n`;
      case 'H2': return `## ${kids}\n\n`;
      case 'H3': return `### ${kids}\n\n`;
      case 'P': return `${kids}\n\n`;
      case 'STRONG': case 'B': return `**${kids}**`;
      case 'EM': case 'I': return `*${kids}*`;
      case 'S': return `~~${kids}~~`;
      case 'CODE': return n.parentNode && n.parentNode.nodeName === 'PRE' ? kids : `\`${kids}\``;
      case 'PRE': return `\n\`\`\`\n${n.textContent}\n\`\`\`\n\n`;
      case 'A': return `[${kids}](${n.getAttribute('href')})`;
      case 'IMG': return `![${n.getAttribute('alt') || ''}](${n.getAttribute('src')})`;
      case 'LI': return `${n.parentNode && n.parentNode.nodeName === 'OL' ? '1.' : n.getAttribute('data-checked') ? (n.getAttribute('data-checked') === 'true' ? '- [x]' : '- [ ]') : '-'} ${kids.trim()}\n`;
      case 'UL': case 'OL': return `${kids}\n`;
      case 'BR': return '\n';
      case 'HR': return '\n---\n\n';
      case 'TR': return `| ${[...n.children].map((c) => c.textContent.trim()).join(' | ')} |\n`;
      default: return kids;
    }
  };
  return walk(d).replace(/\n{3,}/g, '\n\n').trim();
}
function printHtml(title, html) {
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(f);
  f.contentDocument.open();
  f.contentDocument.write(`<!doctype html><html><head><title>${esc(title)}</title><style>body{font-family:Inter,Arial,sans-serif;max-width:760px;margin:32px auto;color:#0f172a;line-height:1.6}img{max-width:100%}table{border-collapse:collapse}td,th{border:1px solid #cbd5e1;padding:6px 10px}pre{background:#0f172a;color:#e2e8f0;padding:12px;border-radius:8px;white-space:pre-wrap}mark{padding:0 2px}</style></head><body><h1>${esc(title)}</h1>${html}</body></html>`);
  f.contentDocument.close();
  setTimeout(() => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 2000); }, 400);
}

export default function Notes() {
  const ws = useWs();
  const [rows, setRows] = useState(null);
  const [doc, setDoc] = useState(null);
  const [html, setHtml] = useState('');
  const [plain, setPlain] = useState('');
  const [modal, setModal] = useState('');
  const [q, setQ] = useState('');
  const qTimer = useRef(null);
  const saver = useDocSaver(doc, { onSaved: (r) => setDoc((d) => (d && d.id === r.id ? { ...d, rev: r.rev, updated: r.updated } : d)) });
  const canEdit = !!doc && (doc.perms || []).includes('edit');
  const mode = (doc && doc.data && doc.data.mode) || 'rich';

  const load = useCallback(async (search = q) => {
    try { const r = await ws.listDocs('note', { q: search || undefined }); setRows(r.rows); return r.rows; } catch (e) { message.error(e.message); setRows([]); return []; }
  }, [ws.ownerId, q]);
  const open = useCallback(async (d) => {
    await saver.flush();
    if (!d) { setDoc(null); return; }
    try {
      const full = await api.get(d.id);
      setDoc(full);
      setHtml((full.data && full.data.html) || '');
      setPlain((full.data && full.data.text) || '');
      ws.remember('note', full.id);
    } catch (e) { message.error(e.message); }
  }, [saver, ws]);
  useEffect(() => {
    setDoc(null);
    setRows(null);
    load('').then((list) => { const want = ws.recall('note'); const p = list.find((x) => x.id === want) || list[0]; if (p) open(p); });
  }, [ws.ownerId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => ws.onLive('note', (e) => {
    load();
    if (doc && e && e.id === doc.id && e.by !== ws.me.id && e.type === 'changed' && !saver.dirty()) open(doc);
  }), [ws, load, doc, saver, open]);

  const create = async (m = 'rich') => {
    try {
      const r = await api.create({ kind: 'note', title: `Note — ${dayjs().format('D MMM YYYY, h:mm a')}`, data: { mode: m, html: '', text: '' } });
      await load('');
      open(r);
    } catch (e) { message.error(e.message); }
  };
  const onRich = (h) => { setHtml(h); saver.save({ data: { mode: 'rich', html: h } }); };
  const onPlain = (t) => { setPlain(t); saver.save({ data: { mode: 'plain', text: t, html: `<p>${esc(t).replace(/\n/g, '<br>')}</p>` } }); };
  const switchMode = (m) => {
    if (m === mode || !doc) return;
    const data = m === 'plain' ? { mode: 'plain', text: (new DOMParser().parseFromString(html, 'text/html').body.innerText || ''), html } : { mode: 'rich', html: plain ? `<p>${esc(plain).replace(/\n/g, '<br>')}</p>` : html };
    setDoc({ ...doc, data });
    if (m === 'plain') setPlain(data.text); else setHtml(data.html);
    saver.save({ data });
  };
  const exp = (fmt) => {
    const name = doc.title.replace(/[\\/:*?"<>|]/g, ' ');
    const body = mode === 'plain' ? `<pre style="white-space:pre-wrap;font-family:inherit">${esc(plain)}</pre>` : html;
    if (fmt === 'html') download(new Blob([`<!doctype html><meta charset="utf-8"><title>${esc(doc.title)}</title><h1>${esc(doc.title)}</h1>${body}`], { type: 'text/html' }), `${name}.html`);
    if (fmt === 'md') download(new Blob([mode === 'plain' ? plain : `# ${doc.title}\n\n${toMarkdown(html)}`], { type: 'text/markdown' }), `${name}.md`);
    if (fmt === 'txt') download(new Blob([mode === 'plain' ? plain : new DOMParser().parseFromString(html, 'text/html').body.innerText], { type: 'text/plain' }), `${name}.txt`);
    if (fmt === 'doc') download(new Blob([`<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${esc(doc.title)}</title></head><body><h1>${esc(doc.title)}</h1>${body}</body></html>`], { type: 'application/msword' }), `${name}.doc`);
    if (fmt === 'pdf') printHtml(doc.title, body);
    api.logExport(doc.id, fmt);
  };
  const search = (v) => { setQ(v); clearTimeout(qTimer.current); qTimer.current = setTimeout(() => load(v), 300); };

  return (
    <div className="stx-split">
      <div className="stx-list-wrap">
        <Input className="stx-fts" allowClear size="small" prefix={<SearchOutlined />} placeholder="Search inside all notes…" value={q} onChange={(e) => search(e.target.value)} />
        <DocList kind="note" label="Notes" icon={<FileTextOutlined />} rows={rows} loading={rows === null} activeId={doc && doc.id} canCreate={ws.isOwn}
          onOpen={open} onCreate={() => create()} onChanged={(r, removedId) => { load(); if (r && r.id) open(r); if (removedId && doc && doc.id === removedId) setDoc(null); }} />
      </div>
      <section className="stx-editor stx-note">
        {!doc && (
          <div className="stx-empty-ed">
            <StxEmpty kind="note" title={ws.isOwn ? 'Write meeting notes, plans, ideas and daily updates' : 'No note open'} />
            {ws.isOwn && <div className="stx-empty-btns"><Button type="primary" icon={<PlusOutlined />} onClick={() => create('rich')}>New rich note</Button><Button onClick={() => create('plain')}>New plain text note</Button></div>}
          </div>
        )}
        {doc && (
          <>
            <div className="stx-ed-bar">
              <input className="stx-ed-title" disabled={!canEdit} value={doc.title} onChange={(e) => { setDoc({ ...doc, title: e.target.value }); saver.save({ title: e.target.value }); }} />
              <SaveBadge state={saver.state} readOnly={!canEdit} onOverwrite={saver.overwrite} onReload={() => open(doc)} />
              <div className="stx-grow" />
              {canEdit && <Segmented size="small" value={mode} onChange={switchMode} options={[{ value: 'rich', label: 'Rich text' }, { value: 'plain', label: 'Plain text' }]} />}
              {(doc.perms || []).includes('export') && (
                <Dropdown menu={{ items: [{ key: 'pdf', icon: <FilePdfOutlined />, label: 'PDF (print)' }, { key: 'doc', icon: <FileWordOutlined />, label: 'Word (.doc)' }, { key: 'md', icon: <FileMarkdownOutlined />, label: 'Markdown (.md)' }, { key: 'html', icon: <Html5Outlined />, label: 'Web page (.html)' }, { key: 'txt', icon: <FileTextOutlined />, label: 'Text (.txt)' }], onClick: ({ key }) => exp(key) }}>
                  <span><TB title="Export" icon={<DownloadOutlined />}>Export</TB></span>
                </Dropdown>
              )}
              <TB title="Attachments" icon={<PaperClipOutlined />} onClick={() => setModal('files')} />
              {canEdit && <TB title="Save a version now" icon={<SaveOutlined />} onClick={() => saver.flush({ snapshot: true }).then(() => message.success('Version saved'))} />}
              <DocActions doc={doc} onVersions={() => setModal('versions')} onComments={() => setModal('comments')} onShare={() => setModal('share')} />
            </div>
            <div className="stx-note-page">
              {mode === 'plain'
                ? <textarea className="stx-plain" disabled={!canEdit} value={plain} onChange={(e) => onPlain(e.target.value)} placeholder="Type anything…" />
                : <RichEditor key={doc.id} html={html} onChange={onRich} editable={canEdit} attachTo={doc.id} placeholder="Write here… type, paste a screenshot, drop files, record a voice note." />}
            </div>
          </>
        )}
      </section>
      <VersionsModal doc={doc} open={modal === 'versions'} onClose={() => setModal('')} onRestored={() => open(doc)} preview={(data) => (data && data.mode === 'plain' ? <pre className="stx-pre">{data.text}</pre> : <div className="stx-rich-body ProseMirror stx-prev" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize((data && data.html) || '') }} />)} />
      <CommentsDrawer doc={doc} open={modal === 'comments'} onClose={() => setModal('')} onChange={() => api.get(doc.id).then((r) => setDoc((d) => ({ ...d, comments: r.comments, review: r.review })))} />
      <ShareModal doc={doc} open={modal === 'share'} onClose={() => setModal('')} onSaved={(r) => setDoc((d) => ({ ...d, shared: r.shared }))} />
      <AttachDrawer open={modal === 'files'} onClose={() => setModal('')} doc={doc} canEdit={canEdit} />
    </div>
  );
}
