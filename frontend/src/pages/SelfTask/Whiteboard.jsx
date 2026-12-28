import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Empty, message, Dropdown } from 'antd';
import { HighlightOutlined, PlusOutlined, DownloadOutlined, SaveOutlined, ApartmentOutlined, PartitionOutlined, BorderOutlined } from '@ant-design/icons';
import { Excalidraw, convertToExcalidrawElements, exportToBlob, exportToSvg } from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import dayjs from 'dayjs';
import api from './api';
import { useWs, useDocSaver, SaveBadge, VersionsModal, CommentsDrawer, ShareModal, DocList, DocActions, TB, StxEmpty } from './shared';
import { download } from './sheetIO';

// Whiteboard (Excalidraw, MIT): shapes, freehand, text, arrows, images (paste / drop),
// plus our sticky notes, mind map and flowchart starters.
const STICKY = ['#fef08a', '#bbf7d0', '#bae6fd', '#fbcfe8', '#fed7aa', '#e9d5ff'];
const clean = (elements, appState, files) => ({
  elements: (elements || []).filter((e) => !e.isDeleted),
  appState: { viewBackgroundColor: appState.viewBackgroundColor, gridSize: appState.gridSize, gridModeEnabled: appState.gridModeEnabled },
  files: files || {},
});

export default function Whiteboard() {
  const ws = useWs();
  const [rows, setRows] = useState(null);
  const [doc, setDoc] = useState(null);
  const [scene, setScene] = useState(null);
  const [modal, setModal] = useState('');
  const apiRef = useRef(null);
  const lastSig = useRef('');
  const saver = useDocSaver(doc, { delay: 1500, onSaved: (r) => setDoc((d) => (d && d.id === r.id ? { ...d, rev: r.rev } : d)) });
  const canEdit = !!doc && (doc.perms || []).includes('edit');
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';

  const load = useCallback(async () => {
    try { const r = await ws.listDocs('board'); setRows(r.rows); return r.rows; } catch (e) { message.error(e.message); setRows([]); return []; }
  }, [ws.ownerId]);
  const open = useCallback(async (d) => {
    await saver.flush();
    if (!d) { setDoc(null); return; }
    try {
      const full = await api.get(d.id);
      const s = full.data || {};
      lastSig.current = '';
      setScene({ elements: s.elements || [], appState: { ...(s.appState || {}), collaborators: new Map() }, files: s.files || {} });
      setDoc(full);
      ws.remember('board', full.id);
    } catch (e) { message.error(e.message); }
  }, [saver, ws]);
  useEffect(() => {
    setDoc(null);
    setRows(null);
    load().then((list) => { const want = ws.recall('board'); const p = list.find((x) => x.id === want) || list[0]; if (p) open(p); });
  }, [ws.ownerId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => ws.onLive('board', (e) => {
    load();
    if (doc && e && e.id === doc.id && e.by !== ws.me.id && e.type === 'changed' && !saver.dirty()) open(doc);
  }), [ws, load, doc, saver, open]);

  const create = async (tpl) => {
    try {
      const r = await api.create({ kind: 'board', title: `Whiteboard — ${dayjs().format('D MMM, h:mm a')}`, data: { elements: tpl ? convertToExcalidrawElements(tpl) : [], appState: { viewBackgroundColor: '#ffffff' }, files: {} } });
      await load();
      open(r);
    } catch (e) { message.error(e.message); }
  };
  const onChange = (elements, appState, files) => {
    if (!canEdit) return;
    // Excalidraw fires on every pointer move — save only when the drawing really changed
    const sig = `${elements.length}:${elements.reduce((a, e) => a + e.version, 0)}:${Object.keys(files || {}).length}:${appState.viewBackgroundColor}`;
    if (sig === lastSig.current) return;
    const first = !lastSig.current;
    lastSig.current = sig;
    if (first) return;
    saver.save({ data: clean(elements, appState, files) });
  };
  const insert = (skeleton) => {
    const a = apiRef.current;
    if (!a) return;
    const st = a.getAppState();
    const cx = -st.scrollX + st.width / 2 / st.zoom.value - 120;
    const cy = -st.scrollY + st.height / 2 / st.zoom.value - 80;
    const els = convertToExcalidrawElements(skeleton.map((e) => ({ ...e, x: (e.x || 0) + cx, y: (e.y || 0) + cy })));
    a.updateScene({ elements: [...a.getSceneElements(), ...els] });
    a.scrollToContent(els, { fitToContent: false, animate: true });
  };
  const sticky = (c) => insert([{ type: 'rectangle', x: 0, y: 0, width: 200, height: 150, backgroundColor: c, fillStyle: 'solid', strokeColor: '#ca8a04', roundness: { type: 3 }, label: { text: 'Note…', fontSize: 18, textAlign: 'left', verticalAlign: 'top' } }]);
  const mindMap = () => {
    const kids = ['Idea 1', 'Idea 2', 'Idea 3', 'Idea 4'];
    const pos = [[-300, -150], [300, -150], [-300, 170], [300, 170]];
    insert([
      { type: 'ellipse', id: 'mm-root', x: 0, y: 0, width: 220, height: 100, backgroundColor: '#c7d2fe', fillStyle: 'solid', strokeColor: '#4338ca', label: { text: 'Main topic', fontSize: 22 } },
      ...kids.flatMap((t, i) => [
        { type: 'rectangle', id: `mm-${i}`, x: pos[i][0], y: pos[i][1], width: 180, height: 70, backgroundColor: STICKY[i], fillStyle: 'solid', roundness: { type: 3 }, label: { text: t, fontSize: 18 } },
        { type: 'arrow', x: 110, y: 50, start: { id: 'mm-root' }, end: { id: `mm-${i}` }, strokeColor: '#64748b' },
      ]),
    ]);
  };
  const flow = () => insert([
    { type: 'ellipse', id: 'f1', x: 0, y: 0, width: 180, height: 70, backgroundColor: '#bbf7d0', fillStyle: 'solid', label: { text: 'Start' } },
    { type: 'rectangle', id: 'f2', x: 0, y: 140, width: 180, height: 80, backgroundColor: '#bae6fd', fillStyle: 'solid', roundness: { type: 3 }, label: { text: 'Do the work' } },
    { type: 'diamond', id: 'f3', x: -10, y: 290, width: 200, height: 130, backgroundColor: '#fef08a', fillStyle: 'solid', label: { text: 'Done?' } },
    { type: 'ellipse', id: 'f4', x: 0, y: 490, width: 180, height: 70, backgroundColor: '#fecdd3', fillStyle: 'solid', label: { text: 'End' } },
    { type: 'arrow', x: 90, y: 70, start: { id: 'f1' }, end: { id: 'f2' } },
    { type: 'arrow', x: 90, y: 220, start: { id: 'f2' }, end: { id: 'f3' } },
    { type: 'arrow', x: 90, y: 420, start: { id: 'f3' }, end: { id: 'f4' }, label: { text: 'Yes' } },
  ]);
  const exp = async (fmt) => {
    const a = apiRef.current;
    if (!a) return;
    const opts = { elements: a.getSceneElements(), appState: { ...a.getAppState(), exportBackground: true }, files: a.getFiles() };
    const name = doc.title.replace(/[\\/:*?"<>|]/g, ' ');
    if (fmt === 'png') download(await exportToBlob({ ...opts, mimeType: 'image/png' }), `${name}.png`);
    if (fmt === 'svg') { const svg = await exportToSvg(opts); download(new Blob([svg.outerHTML], { type: 'image/svg+xml' }), `${name}.svg`); }
    if (fmt === 'json') download(new Blob([JSON.stringify({ type: 'excalidraw', version: 2, source: 'CLC One', ...clean(opts.elements, opts.appState, opts.files) })], { type: 'application/json' }), `${name}.excalidraw`);
    api.logExport(doc.id, fmt);
  };

  return (
    <div className="stx-split">
      <DocList kind="whiteboard" label="Whiteboards" icon={<HighlightOutlined />} rows={rows} loading={rows === null} activeId={doc && doc.id} canCreate={ws.isOwn}
        onOpen={open} onCreate={() => create()} onChanged={(r, removedId) => { load(); if (r && r.id) open(r); if (removedId && doc && doc.id === removedId) setDoc(null); }} />
      <section className="stx-editor stx-board">
        {!doc && (
          <div className="stx-empty-ed">
            <StxEmpty kind="board" title={ws.isOwn ? 'Sketch ideas, flowcharts and mind maps' : 'No whiteboard open'} />
            {ws.isOwn && <div className="stx-empty-btns"><Button type="primary" icon={<PlusOutlined />} onClick={() => create()}>Blank board</Button></div>}
          </div>
        )}
        {doc && scene && (
          <>
            <div className="stx-ed-bar">
              <input className="stx-ed-title" disabled={!canEdit} value={doc.title} onChange={(e) => { setDoc({ ...doc, title: e.target.value }); saver.save({ title: e.target.value }); }} />
              <SaveBadge state={saver.state} readOnly={!canEdit} onOverwrite={saver.overwrite} onReload={() => open(doc)} />
              <div className="stx-grow" />
              {canEdit && (
                <>
                  <Dropdown menu={{ items: STICKY.map((c) => ({ key: c, label: <span className="stx-sticky-opt" style={{ background: c }}>Sticky note</span> })), onClick: ({ key }) => sticky(key) }}>
                    <span><TB title="Sticky note" icon={<BorderOutlined />}>Sticky</TB></span>
                  </Dropdown>
                  <TB title="Mind map starter" icon={<ApartmentOutlined />} onClick={mindMap}>Mind map</TB>
                  <TB title="Flowchart starter" icon={<PartitionOutlined />} onClick={flow}>Flowchart</TB>
                </>
              )}
              {(doc.perms || []).includes('export') && (
                <Dropdown menu={{ items: [{ key: 'png', label: 'PNG image' }, { key: 'svg', label: 'SVG vector' }, { key: 'json', label: 'Excalidraw file' }], onClick: ({ key }) => exp(key) }}>
                  <span><TB title="Export" icon={<DownloadOutlined />}>Export</TB></span>
                </Dropdown>
              )}
              {canEdit && <TB title="Save a version now" icon={<SaveOutlined />} onClick={() => saver.flush({ snapshot: true }).then(() => message.success('Version saved'))} />}
              <DocActions doc={doc} onVersions={() => setModal('versions')} onComments={() => setModal('comments')} onShare={() => setModal('share')} />
            </div>
            <div className="stx-excali">
              <Excalidraw key={doc.id} excalidrawAPI={(a) => { apiRef.current = a; }} initialData={{ ...scene, scrollToContent: true }} onChange={onChange}
                viewModeEnabled={!canEdit} theme={dark ? 'dark' : 'light'} name={doc.title}
                UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, export: false, saveAsImage: false } }} />
            </div>
          </>
        )}
      </section>
      <VersionsModal doc={doc} open={modal === 'versions'} onClose={() => setModal('')} onRestored={() => open(doc)} preview={(data) => <p className="stx-muted">{((data && data.elements) || []).length} shapes on this version. Restore it to see it on the board.</p>} />
      <CommentsDrawer doc={doc} open={modal === 'comments'} onClose={() => setModal('')} onChange={() => api.get(doc.id).then((r) => setDoc((d) => ({ ...d, comments: r.comments, review: r.review })))} />
      <ShareModal doc={doc} open={modal === 'share'} onClose={() => setModal('')} onSaved={(r) => setDoc((d) => ({ ...d, shared: r.shared }))} />
    </div>
  );
}
