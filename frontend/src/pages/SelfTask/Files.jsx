import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Input, Empty, Modal, message, Dropdown, Breadcrumb, Segmented, Progress, Select, Popconfirm, Tooltip } from 'antd';
import {
  FolderOutlined, FolderAddOutlined, UploadOutlined, AppstoreOutlined, BarsOutlined, SearchOutlined, MoreOutlined, DownloadOutlined, EditOutlined,
  DeleteOutlined, ShareAltOutlined, EyeOutlined, FilePdfOutlined, FileWordOutlined, FileExcelOutlined, FileImageOutlined, VideoCameraOutlined,
  AudioOutlined, FileZipOutlined, FileOutlined, HomeOutlined, DragOutlined, RestOutlined, UndoOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { AnimatePresence, motion } from 'framer-motion';
import api, { fileUrl } from './api';
import { useWs, ShareModal, useReducedMotion, StxEmpty } from './shared';

const size = (b) => (!b ? '' : b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
function iconOf(d) {
  if (d.kind === 'folder') return [<FolderOutlined key="i" />, '#f59e0b'];
  const m = d.mime || '';
  if (/^image\//.test(m)) return [<FileImageOutlined key="i" />, '#0891b2'];
  if (/pdf/.test(m)) return [<FilePdfOutlined key="i" />, '#dc2626'];
  if (/word|opendocument\.text|rtf/.test(m)) return [<FileWordOutlined key="i" />, '#2563eb'];
  if (/sheet|excel|csv/.test(m)) return [<FileExcelOutlined key="i" />, '#16a34a'];
  if (/^video\//.test(m)) return [<VideoCameraOutlined key="i" />, '#7c3aed'];
  if (/^audio\//.test(m)) return [<AudioOutlined key="i" />, '#db2777'];
  if (/zip|rar|7z/.test(m)) return [<FileZipOutlined key="i" />, '#a16207'];
  return [<FileOutlined key="i" />, '#64748b'];
}

export default function Files() {
  const ws = useWs();
  const reduce = useReducedMotion();
  const [path, setPath] = useState([]); // [{id,title}]
  const [rows, setRows] = useState(null);
  const [view, setView] = useState(() => localStorage.getItem('stx.fileView') || 'grid');
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [bin, setBin] = useState(false);
  const [prog, setProg] = useState(0);
  const [over, setOver] = useState(false);
  const [preview, setPreview] = useState(null);
  const [share, setShare] = useState(null);
  const [move, setMove] = useState(null);
  const [folders, setFolders] = useState([]);
  const folder = path.length ? path[path.length - 1].id : null;
  const canUp = ws.isOwn && !bin;
  const perms = ws.perms;

  const load = useCallback(async () => {
    try {
      const here = path.length ? path[path.length - 1] : null;
      const r = here && here.owner && ws.mode === 'shared'
        ? await api.list({ owner: here.owner, kind: 'file,folder', folder: here.id })
        : q
          ? await ws.listDocs('file,folder', { q, removed: bin ? '1' : undefined })
          : await ws.listDocs('file,folder', { folder: bin ? undefined : folder || 'root', removed: bin ? '1' : undefined });
      setRows(r.rows.filter((d) => bin || !d.attachedTo || q));
    } catch (e) { message.error(e.message); setRows([]); }
  }, [ws, folder, q, bin]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setRows(null); const t = setTimeout(load, q ? 300 : 0); return () => clearTimeout(t); }, [load, q]);
  useEffect(() => { setPath([]); setBin(false); }, [ws.ownerId]);
  useEffect(() => ws.onLive('file', load), [ws, load]);
  useEffect(() => ws.onLive('folder', load), [ws, load]);
  useEffect(() => localStorage.setItem('stx.fileView', view), [view]);

  const shown = useMemo(() => (rows || []).filter((d) => {
    if (!type) return true;
    if (d.kind === 'folder') return false;
    const m = d.mime || '';
    return ({ image: /^image\//, pdf: /pdf/, doc: /word|opendocument\.text|rtf|text\//, sheet: /sheet|excel|csv/, media: /^(video|audio)\// })[type].test(m);
  }).sort((a, b) => (a.kind === 'folder' ? -1 : 0) - (b.kind === 'folder' ? -1 : 0)), [rows, type]);

  const upload = async (list) => {
    const files = [...list];
    if (!files.length || !canUp) return;
    try {
      const r = await api.upload(files, { folder }, setProg);
      setProg(0);
      message.success(`${r.length} file${r.length > 1 ? 's' : ''} uploaded`);
      load();
    } catch (e) { setProg(0); message.error(e.message); }
  };
  const pick = () => { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.onchange = () => upload(i.files); i.click(); };
  const newFolder = () => {
    let name = 'New folder';
    Modal.confirm({ title: 'New folder', icon: <FolderAddOutlined />, content: <Input autoFocus defaultValue={name} onChange={(e) => { name = e.target.value; }} />, okText: 'Create',
      onOk: async () => { try { await api.create({ kind: 'folder', title: name || 'New folder', folder }); load(); } catch (e) { message.error(e.message); } } });
  };
  const rename = (d) => {
    let name = d.title;
    Modal.confirm({ title: 'Rename', icon: <EditOutlined />, content: <Input autoFocus defaultValue={name} onChange={(e) => { name = e.target.value; }} />, okText: 'Save',
      onOk: async () => { try { await api.update(d.id, { title: name }); load(); } catch (e) { message.error(e.message); } } });
  };
  const openMove = async (d) => {
    setMove(d);
    try { const r = await api.list({ owner: ws.ownerId, kind: 'folder' }); setFolders(r.rows.filter((f) => f.id !== d.id)); } catch (e) { setFolders([]); }
  };
  const act = async (key, d) => {
    try {
      if (key === 'open') { if (d.kind === 'folder') { setPath((p) => [...p, { id: d.id, title: d.title, owner: String(d.owner) }]); setQ(''); } else setPreview(d); }
      if (key === 'download') await api.download(d.id, d.title);
      if (key === 'rename') rename(d);
      if (key === 'move') openMove(d);
      if (key === 'share') setShare(d);
      if (key === 'delete') { await api.remove(d.id); message.success('Moved to recycle bin'); load(); }
      if (key === 'restore') { await api.restore(d.id); message.success('Restored'); load(); }
      if (key === 'purge') { await api.remove(d.id, true); message.success('Deleted forever'); load(); }
    } catch (e) { message.error(e.message); }
  };
  const menu = (d) => ({
    items: bin
      ? [{ key: 'restore', icon: <UndoOutlined />, label: 'Restore' }, ...(perms.includes('delete') ? [{ key: 'purge', icon: <DeleteOutlined />, label: 'Delete forever', danger: true }] : [])]
      : [
        { key: 'open', icon: <EyeOutlined />, label: d.kind === 'folder' ? 'Open' : 'Preview' },
        ...(d.kind === 'file' && (d.perms || perms).includes('download') ? [{ key: 'download', icon: <DownloadOutlined />, label: 'Download' }] : []),
        ...(ws.isOwn ? [{ key: 'rename', icon: <EditOutlined />, label: 'Rename' }, { key: 'move', icon: <DragOutlined />, label: 'Move to folder' }, { key: 'share', icon: <ShareAltOutlined />, label: 'Share & permissions' }, { type: 'divider' }, { key: 'delete', icon: <DeleteOutlined />, label: 'Delete', danger: true }] : []),
      ],
    onClick: ({ key, domEvent }) => { domEvent.stopPropagation(); act(key, d); },
  });

  return (
    <div className={`stx-files${over ? ' over' : ''}`}
      onDragOver={(e) => { if (canUp && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); }}
      onDrop={(e) => { if (canUp && e.dataTransfer.files.length) { e.preventDefault(); setOver(false); upload(e.dataTransfer.files); } }}
      onPaste={(e) => { if (canUp && e.clipboardData.files.length) upload(e.clipboardData.files); }} tabIndex={-1}>
      <div className="stx-subbar">
        <Breadcrumb items={[{ title: <a onClick={() => { setPath([]); setBin(false); }}><HomeOutlined /> {bin ? 'Recycle bin' : 'All files'}</a> }, ...path.map((p, i) => ({ title: <a onClick={() => setPath((x) => x.slice(0, i + 1))}>{p.title}</a> }))]} />
        <div className="stx-grow" />
        <Input size="small" allowClear prefix={<SearchOutlined />} placeholder="Search files" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 180 }} />
        <Select size="small" allowClear placeholder="Type" value={type || undefined} onChange={(v) => setType(v || '')} style={{ width: 120 }} options={[{ value: 'image', label: 'Images' }, { value: 'pdf', label: 'PDF' }, { value: 'doc', label: 'Documents' }, { value: 'sheet', label: 'Excel / CSV' }, { value: 'media', label: 'Video & audio' }]} />
        <Segmented size="small" value={view} onChange={setView} options={[{ value: 'grid', icon: <AppstoreOutlined /> }, { value: 'list', icon: <BarsOutlined /> }]} />
        {(perms.includes('restore') || perms.includes('delete')) && <Tooltip title="Recycle bin"><Button size="small" type={bin ? 'primary' : 'default'} icon={<RestOutlined />} onClick={() => { setBin((b) => !b); setPath([]); }} /></Tooltip>}
        {canUp && <Button size="small" icon={<FolderAddOutlined />} onClick={newFolder}>Folder</Button>}
        {canUp && <Button size="small" type="primary" icon={<UploadOutlined />} onClick={pick}>Upload</Button>}
      </div>
      {prog > 0 && <Progress className="stx-upprog" percent={prog} status="active" strokeColor={{ from: '#6366f1', to: '#06b6d4' }} />}
      {canUp && <div className="stx-dropnote"><UploadOutlined /> Drop files anywhere here, paste a screenshot (Ctrl+V), or use Upload. Images, PDF, Word, Excel, video, audio, zip — up to 50 MB each.</div>}
      <div className="stx-files-body">
        {rows === null && <div className={`stx-fgrid ${view}`}>{[1, 2, 3, 4, 5, 6].map((i) => <div key={i} className="stx-shimmer fcard" />)}</div>}
        {rows && !shown.length && <StxEmpty kind="file" title={bin ? 'Recycle bin is empty' : q ? 'No file matches' : canUp ? 'No files yet — drop some here' : 'No files'} />}
        {rows && shown.length > 0 && (
          <div className={`stx-fgrid ${view}`}>
            <AnimatePresence>
              {shown.map((d) => {
                const [ic, color] = iconOf(d);
                const img = d.kind === 'file' && /^image\//.test(d.mime || '') && d.url;
                return (
                  <motion.div key={d.id} layout={!reduce} className="stx-fcard" style={{ '--c': color }} onDoubleClick={() => !bin && act('open', d)} onClick={() => !bin && view === 'list' && act('open', d)}
                    {...(reduce ? {} : { initial: { opacity: 0, scale: 0.96 }, animate: { opacity: 1, scale: 1 }, exit: { opacity: 0, scale: 0.96 } })}>
                    <div className="stx-fthumb" onClick={() => !bin && act('open', d)}>{img ? <img src={fileUrl(d.url)} alt="" loading="lazy" /> : <span className="stx-fic">{ic}</span>}</div>
                    <div className="stx-fmeta">
                      <b title={d.title}>{d.title}</b>
                      <small>{d.kind === 'folder' ? 'Folder' : size(d.size)} · {dayjs(bin ? d.removedAt : d.updated).fromNow()}{(d.shared || []).length ? ' · shared' : ''}</small>
                    </div>
                    <Dropdown trigger={['click']} menu={menu(d)}><Button className="stx-fmore" size="small" type="text" icon={<MoreOutlined />} onClick={(e) => e.stopPropagation()} /></Dropdown>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        )}
      </div>
      <Modal open={!!preview} onCancel={() => setPreview(null)} width={980} footer={null} className="stx-modal stx-preview" title={preview && preview.title} destroyOnClose>
        {preview && <FilePreview d={preview} />}
        {preview && (preview.perms || perms).includes('download') && <div className="stx-prev-f"><Button type="primary" icon={<DownloadOutlined />} onClick={() => act('download', preview)}>Download</Button></div>}
      </Modal>
      <ShareModal doc={share} open={!!share} onClose={() => setShare(null)} onSaved={() => load()} />
      <Modal open={!!move} title={`Move “${move && move.title}”`} onCancel={() => setMove(null)} footer={null} className="stx-modal">
        <ul className="stx-movelist">
          <li onClick={async () => { await api.update(move.id, { folder: null }); setMove(null); load(); }}><HomeOutlined /> All files (top)</li>
          {folders.map((f) => <li key={f.id} onClick={async () => { await api.update(move.id, { folder: f.id }); setMove(null); load(); }}><FolderOutlined /> {f.title}</li>)}
        </ul>
      </Modal>
    </div>
  );
}

function FilePreview({ d }) {
  const url = fileUrl(d.url);
  const m = d.mime || '';
  const [txt, setTxt] = useState(null);
  useEffect(() => { if (/^text\//.test(m)) fetch(url).then((r) => r.text()).then((t) => setTxt(t.slice(0, 200000))).catch(() => setTxt('')); }, [url, m]);
  if (/^image\//.test(m)) return <div className="stx-pv-img"><img src={url} alt={d.title} /></div>;
  if (/pdf/.test(m)) return <iframe className="stx-pv-frame" title={d.title} src={url} />;
  if (/^video\//.test(m)) return <video className="stx-pv-media" src={url} controls autoPlay />;
  if (/^audio\//.test(m)) return <audio className="stx-pv-audio" src={url} controls autoPlay />;
  if (/^text\//.test(m)) return <pre className="stx-pre">{txt === null ? 'Loading…' : txt}</pre>;
  return <StxEmpty kind="file" title="No preview for this file type — download it to open." />;
}
export { Popconfirm };
