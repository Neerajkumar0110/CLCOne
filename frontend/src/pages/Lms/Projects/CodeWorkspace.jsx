import React, { useCallback, useEffect, useState } from 'react';
import { message as toast } from 'antd';
import { CodeOutlined, FolderOutlined, FolderOpenOutlined, FileOutlined, FileTextOutlined, FileImageOutlined, FileZipOutlined, FilePdfOutlined, FileMarkdownOutlined, ReloadOutlined, RightOutlined, DownOutlined, ExportOutlined, LoadingOutlined } from '@ant-design/icons';
import { request } from '@/request';

// My Project → "Open in Code Editor" (user ask 2026-12-28): the button opens the
// learner's Code Lab in this project's own folder (named after the project). Once
// the learner has made files there (e.g. `npm create vite@latest` / `pip install` in
// the terminal), the button gives way to a laptop-style file explorer of that folder;
// clicking any file or folder opens the Code Editor again.

const EXT = {
  py: ['#3776ab', 'PY'], js: ['#d4a106', 'JS'], jsx: ['#0ea5e9', 'JSX'], ts: ['#2563eb', 'TS'], tsx: ['#2563eb', 'TSX'], json: ['#64748b', '{ }'],
  html: ['#e34f26', 'HTML'], css: ['#2965f1', 'CSS'], ipynb: ['#f37626', 'NB'], sql: ['#0891b2', 'SQL'], sh: ['#16a34a', 'SH'], env: ['#a16207', 'ENV'],
  txt: ['#64748b', 'TXT'], csv: ['#15803d', 'CSV'], yml: ['#7c3aed', 'YML'], yaml: ['#7c3aed', 'YML'], toml: ['#7c3aed', 'TOML'], lock: ['#94a3b8', 'LOCK'],
};
const iconOf = (name) => {
  const e = String(name).split('.').pop().toLowerCase();
  if (['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'ico'].includes(e)) return <FileImageOutlined style={{ color: '#db2777' }} />;
  if (['zip', 'tar', 'gz', 'rar'].includes(e)) return <FileZipOutlined style={{ color: '#7c3aed' }} />;
  if (e === 'pdf') return <FilePdfOutlined style={{ color: '#dc2626' }} />;
  if (e === 'md') return <FileMarkdownOutlined style={{ color: '#0f766e' }} />;
  if (EXT[e]) return <span className="cw-ext" style={{ background: EXT[e][0] }}>{EXT[e][1]}</span>;
  if (['txt', 'log'].includes(e)) return <FileTextOutlined style={{ color: '#64748b' }} />;
  return <FileOutlined style={{ color: '#64748b' }} />;
};
const size = (b) => (b == null ? '' : b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`);
const when = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

export function useCodeEditor(projectId) {
  const [ok, setOk] = useState(null);
  const [state, setState] = useState({ loading: true, created: false, tree: [], name: '', count: 0 });
  const load = useCallback(async () => {
    const r = await request.get({ entity: `code-editor/files?project=${projectId}` }).catch(() => null);
    if (r && r.success && r.result) setState({ loading: false, ...r.result });
    else setState((s) => ({ ...s, loading: false }));
  }, [projectId]);
  useEffect(() => {
    request.get({ entity: 'code-editor/access' }).then((r) => setOk(!!(r && r.success && r.result && r.result.view))).catch(() => setOk(false));
  }, []);
  useEffect(() => {
    load();
    // the learner works in another tab — pick up new files when they come back, and every 20 s
    const iv = setInterval(load, 20000);
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => { clearInterval(iv); window.removeEventListener('focus', onFocus); };
  }, [load]);
  const open = () => {
    if (ok === false) {
      toast.warning('CLC Code is not turned on for you yet — ask your mentor or Support to give access.');
      return;
    }
    window.open(`/learn/code-editor?project=${projectId}`, '_blank', 'noopener');
    setTimeout(load, 4000);
  };
  return { ok, ...state, reload: load, open };
}

// the button in the project header — hidden once the project's files exist
export function OpenInEditorButton({ ce }) {
  if (ce.loading || ce.created) return null;
  return (
    <button type="button" className="cw-open" onClick={ce.open} title="Opens CLC Code in this project's own folder">
      <span className="cw-open-ic"><CodeOutlined /></span>
      <span className="cw-open-t"><b>Open in CLC Code</b><small>{ce.exists ? 'Folder ready · install / create your project in the terminal' : 'Creates a folder named after this project'}</small></span>
      <ExportOutlined />
    </button>
  );
}

function Node({ n, depth, onOpen, openSet, toggle }) {
  const isDir = n.type === 'dir';
  const isOpen = openSet.has(n.path);
  return (
    <>
      <div className={`cw-row${isDir ? ' dir' : ''}`} style={{ paddingLeft: 10 + depth * 18 }}>
        {isDir ? (
          <button type="button" className="cw-tw" aria-label={isOpen ? `Collapse ${n.name}` : `Expand ${n.name}`} onClick={() => !n.collapsed && toggle(n.path)} disabled={n.collapsed}>
            {n.collapsed ? <RightOutlined style={{ opacity: 0.3 }} /> : isOpen ? <DownOutlined /> : <RightOutlined />}
          </button>
        ) : (
          <span className="cw-tw" />
        )}
        <button type="button" className="cw-name" onClick={onOpen} title={`Open ${n.path} in CLC Code`}>
          <span className="cw-ic">{isDir ? isOpen ? <FolderOpenOutlined style={{ color: '#d4a106' }} /> : <FolderOutlined style={{ color: '#d4a106' }} /> : iconOf(n.name)}</span>
          <span className="cw-n">{n.name}</span>
          {isDir && <small className="cw-items">{n.items} item{n.items === 1 ? '' : 's'}{n.collapsed ? ' · not listed' : ''}</small>}
        </button>
        <span className="cw-size">{isDir ? '' : size(n.size)}</span>
        <span className="cw-when">{when(n.mtime)}</span>
      </div>
      {isDir && isOpen && (n.children || []).map((c) => <Node key={c.path} n={c} depth={depth + 1} onOpen={onOpen} openSet={openSet} toggle={toggle} />)}
    </>
  );
}

// the laptop-style explorer, shown once the learner has created files
export function ProjectFiles({ ce }) {
  const [openSet, setOpenSet] = useState(() => new Set());
  const [spin, setSpin] = useState(false);
  if (!ce.created) return null;
  const toggle = (p) => setOpenSet((s) => { const n = new Set(s); if (n.has(p)) n.delete(p); else n.add(p); return n; });
  const refresh = async () => { setSpin(true); await ce.reload(); setSpin(false); };
  return (
    <section className="lp-panel cw-panel" aria-label="Project files">
      <div className="cw-head">
        <h3><FolderOpenOutlined /> Project files</h3>
        <div className="cw-path"><span>My projects</span><RightOutlined /><b>{ce.name}</b></div>
        <div className="cw-acts">
          <button type="button" className="lp-secondary" onClick={refresh} aria-label="Refresh files">{spin ? <LoadingOutlined /> : <ReloadOutlined />} Refresh</button>
          <button type="button" className="lp-primary" onClick={ce.open}><CodeOutlined /> Open in CLC Code</button>
        </div>
      </div>
      <div className="cw-tree" role="tree">
        <div className="cw-row cw-hdr"><span className="cw-tw" /><span className="cw-name">Name</span><span className="cw-size">Size</span><span className="cw-when">Modified</span></div>
        {ce.tree.map((n) => <Node key={n.path} n={n} depth={0} onOpen={ce.open} openSet={openSet} toggle={toggle} />)}
      </div>
      <small className="cw-foot">{ce.count} item{ce.count === 1 ? '' : 's'}{ce.truncated ? ' (first 600 shown)' : ''} · updates on its own while you work · click any file or folder to open it in CLC Code</small>
    </section>
  );
}
