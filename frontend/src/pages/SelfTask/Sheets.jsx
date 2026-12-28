import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Dropdown, Modal, Select, Input, Empty, message, Upload, Drawer, Tooltip, Segmented } from 'antd';
import {
  TableOutlined, DownloadOutlined, UploadOutlined, BarChartOutlined, PaperClipOutlined, DeleteOutlined, FileExcelOutlined,
  FilePdfOutlined, FileTextOutlined, PlusOutlined, LineChartOutlined, PieChartOutlined, AreaChartOutlined, SaveOutlined,
} from '@ant-design/icons';
import { Workbook } from '@fortune-sheet/react';
import '@fortune-sheet/react/dist/index.css';
import Chart from 'chart.js/auto';
import dayjs from 'dayjs';
import api, { fileUrl } from './api';
import { useWs, useDocSaver, SaveBadge, VersionsModal, CommentsDrawer, ShareModal, DocList, DocActions, TB, StxEmpty } from './shared';
import { blankSheet, importXlsx, importCsv, exportXlsx, toCsv, download, printSheet, rangeValues, colName } from './sheetIO';

const PALETTE = ['#4f46e5', '#0891b2', '#16a34a', '#ea580c', '#db2777', '#7c3aed', '#ca8a04', '#0f766e'];
// Fortune-sheet works on a 2-D `data` matrix; we store the light `celldata` list
function toStore(sheets, ref) {
  return (sheets || []).map((s) => {
    const { data, ...rest } = s;
    let celldata = rest.celldata || [];
    if (data && ref && ref.dataToCelldata) celldata = ref.dataToCelldata(data);
    return { ...rest, celldata: (celldata || []).filter((x) => x && x.v != null) };
  });
}

export default function Sheets() {
  const ws = useWs();
  const [rows, setRows] = useState(null);
  const [doc, setDoc] = useState(null);
  const [mountKey, setMountKey] = useState(0);
  const [modal, setModal] = useState('');
  const [charts, setCharts] = useState([]);
  const wbRef = useRef(null);
  const sheetsRef = useRef(null);
  // the grid reports a change right after it mounts — that is not an edit
  const mountedAt = useRef(0);
  const saver = useDocSaver(doc, { onSaved: (r) => setDoc((d) => (d && d.id === r.id ? { ...d, rev: r.rev, updated: r.updated } : d)) });
  const canEdit = !!doc && (doc.perms || []).includes('edit');
  const canExport = !!doc && (doc.perms || []).includes('export');

  const load = useCallback(async () => {
    try { const r = await ws.listDocs('sheet'); setRows(r.rows); return r.rows; } catch (e) { message.error(e.message); setRows([]); return []; }
  }, [ws.ownerId]);
  const open = useCallback(async (d) => {
    if (!d) { setDoc(null); return; }
    await saver.flush();
    try {
      const full = await api.get(d.id);
      const sheets = (full.data && full.data.sheets && full.data.sheets.length ? full.data.sheets : [blankSheet()]);
      sheetsRef.current = sheets;
      setCharts((full.data && full.data.charts) || []);
      setDoc(full);
      setMountKey((k) => k + 1);
      ws.remember('sheet', full.id);
    } catch (e) { message.error(e.message); }
  }, [saver, ws]);
  useEffect(() => {
    setDoc(null);
    setRows(null);
    load().then((list) => {
      const want = ws.recall('sheet');
      const pick = list.find((x) => x.id === want) || list[0];
      if (pick) open(pick);
    });
  }, [ws.ownerId]); // eslint-disable-line react-hooks/exhaustive-deps
  // someone else saved this sheet → load it fresh unless I'm typing
  useEffect(() => ws.onLive('sheet', (e) => {
    load();
    if (doc && e && e.id === doc.id && e.by !== ws.me.id && e.type === 'changed' && !saver.dirty()) open(doc);
  }), [ws, load, doc, saver, open]);

  const create = async (sheets, title) => {
    try {
      const r = await api.create({ kind: 'sheet', title: title || `Sheet ${dayjs().format('D MMM, h:mm a')}`, data: { sheets: sheets || [blankSheet()], charts: [] } });
      await load();
      open(r);
      return r;
    } catch (e) { message.error(e.message); return null; }
  };
  useEffect(() => { mountedAt.current = Date.now(); }, [doc && doc.id, mountKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const onChange = useCallback((data) => {
    sheetsRef.current = data;
    if (!canEdit) return;
    if (Date.now() - mountedAt.current < 1500) return;
    saver.save({ data: { sheets: toStore(data, wbRef.current), charts } });
  }, [canEdit, saver, charts]);
  const currentStore = () => toStore((wbRef.current && wbRef.current.getAllSheets && wbRef.current.getAllSheets()) || sheetsRef.current, wbRef.current);
  const activeSheet = () => { const all = currentStore(); return all.find((s) => s.status === 1 || s.status === '1') || all[0]; };

  // ---------- import / export ----------
  const doImport = async (file, mode) => {
    try {
      const sheets = /\.csv$/i.test(file.name) ? await importCsv(file) : await importXlsx(file);
      if (mode === 'new' || !doc) await create(sheets, file.name.replace(/\.(xlsx|xls|csv)$/i, ''));
      else {
        const cur = currentStore();
        const names = new Set(cur.map((s) => s.name));
        const add = sheets.map((s, i) => ({ ...s, name: names.has(s.name) ? `${s.name} (${i + 2})` : s.name, order: cur.length + i, status: 0 }));
        const next = [...cur, ...add];
        sheetsRef.current = next;
        saver.save({ data: { sheets: next, charts }, snapshot: true });
        await saver.flush();
        setMountKey((k) => k + 1);
      }
      message.success(`Imported ${sheets.length} sheet${sheets.length > 1 ? 's' : ''}`);
    } catch (e) { message.error(`Could not read this file: ${e.message}`); }
    return false;
  };
  const doExport = async (fmt) => {
    if (!doc) return;
    const all = currentStore();
    const name = doc.title.replace(/[\\/:*?"<>|]/g, ' ');
    if (fmt === 'xlsx') await exportXlsx(all, name);
    if (fmt === 'csv') download(new Blob([`\uFEFF${toCsv(activeSheet())}`], { type: 'text/csv' }), `${name} - ${activeSheet().name}.csv`);
    if (fmt === 'pdf') printSheet(activeSheet(), doc.title);
    api.logExport(doc.id, fmt);
  };

  // ---------- charts ----------
  const saveCharts = (next) => {
    setCharts(next);
    if (canEdit) saver.save({ data: { sheets: currentStore(), charts: next } });
  };

  const fullPreview = (data) => <SheetPreview sheets={(data && data.sheets) || []} />;

  return (
    <div className="stx-split">
      <DocList kind="spreadsheet" label="Spreadsheets" icon={<TableOutlined />} rows={rows} loading={rows === null} activeId={doc && doc.id}
        canCreate={ws.isOwn} onOpen={open} onCreate={() => create()} onChanged={(r, removedId) => { load(); if (r && r.id) open(r); if (removedId && doc && doc.id === removedId) setDoc(null); }} />
      <section className="stx-editor stx-sheet">
        {!doc && (
          <div className="stx-empty-ed">
            <StxEmpty kind="sheet" title={ws.isOwn ? 'Create a spreadsheet or import an Excel / CSV file' : 'No spreadsheet open'} />
            {ws.isOwn && (
              <div className="stx-empty-btns">
                <Button type="primary" icon={<PlusOutlined />} onClick={() => create()}>New spreadsheet</Button>
                <Upload accept=".xlsx,.csv" showUploadList={false} beforeUpload={(f) => doImport(f, 'new')}><Button icon={<UploadOutlined />}>Import Excel / CSV</Button></Upload>
              </div>
            )}
          </div>
        )}
        {doc && (
          <>
            <div className="stx-ed-bar">
              <input className="stx-ed-title" disabled={!canEdit} value={doc.title} onChange={(e) => { setDoc({ ...doc, title: e.target.value }); saver.save({ title: e.target.value }); }} />
              <SaveBadge state={saver.state} readOnly={!canEdit} onOverwrite={saver.overwrite} onReload={() => open(doc)} />
              <div className="stx-grow" />
              {canEdit && (
                <Upload accept=".xlsx,.csv" showUploadList={false} beforeUpload={(f) => doImport(f, 'add')}>
                  <TB title="Import Excel / CSV as new sheet tabs" icon={<UploadOutlined />}>Import</TB>
                </Upload>
              )}
              {canExport && (
                <Dropdown menu={{ items: [{ key: 'xlsx', icon: <FileExcelOutlined />, label: 'Excel (.xlsx) — all sheets' }, { key: 'csv', icon: <FileTextOutlined />, label: 'CSV — this sheet' }, { key: 'pdf', icon: <FilePdfOutlined />, label: 'PDF — this sheet (print)' }], onClick: ({ key }) => doExport(key) }}>
                  <span><TB title="Export" icon={<DownloadOutlined />}>Export</TB></span>
                </Dropdown>
              )}
              <TB title="Charts from a selected range" icon={<BarChartOutlined />} onClick={() => setModal('charts')}>{charts.length ? <em>{charts.length}</em> : null}</TB>
              <TB title="Files attached to this spreadsheet" icon={<PaperClipOutlined />} onClick={() => setModal('files')} />
              {canEdit && <TB title="Save a version now" icon={<SaveOutlined />} onClick={() => saver.flush({ snapshot: true }).then(() => message.success('Version saved'))} />}
              <DocActions doc={doc} onVersions={() => setModal('versions')} onComments={() => setModal('comments')} onShare={() => setModal('share')} />
            </div>
            <div className="stx-fortune">
              <Workbook key={`${doc.id}-${mountKey}`} ref={wbRef} data={sheetsRef.current} onChange={onChange} allowEdit={canEdit}
                showToolbar showFormulaBar showSheetTabs row={100} column={26} lang="en" />
            </div>
          </>
        )}
      </section>
      <VersionsModal doc={doc} open={modal === 'versions'} onClose={() => setModal('')} preview={fullPreview} onRestored={() => open(doc)} />
      <CommentsDrawer doc={doc} open={modal === 'comments'} onClose={() => setModal('')} onChange={() => api.get(doc.id).then((r) => setDoc((d) => ({ ...d, comments: r.comments, review: r.review })))} />
      <ShareModal doc={doc} open={modal === 'share'} onClose={() => setModal('')} onSaved={(r) => setDoc((d) => ({ ...d, shared: r.shared }))} />
      <ChartsDrawer open={modal === 'charts'} onClose={() => setModal('')} charts={charts} canEdit={canEdit} wbRef={wbRef} getSheets={currentStore} onSave={saveCharts} />
      <AttachDrawer open={modal === 'files'} onClose={() => setModal('')} doc={doc} canEdit={canEdit} />
    </div>
  );
}

// read-only preview of a version
function SheetPreview({ sheets }) {
  const [i, setI] = useState(0);
  const s = sheets[i] || sheets[0];
  if (!s) return <StxEmpty kind="sheet" title="Empty" />;
  const cd = s.celldata || [];
  const maxR = Math.min(cd.reduce((a, x) => Math.max(a, x.r), 0), 199);
  const maxC = Math.min(cd.reduce((a, x) => Math.max(a, x.c), 0), 25);
  const map = new Map(cd.map((x) => [`${x.r}_${x.c}`, x.v]));
  return (
    <div className="stx-sprev">
      <Segmented size="small" value={i} onChange={setI} options={sheets.map((x, j) => ({ value: j, label: x.name }))} />
      <div className="stx-sprev-t">
        <table>
          <thead><tr><th />{Array.from({ length: maxC + 1 }, (_, c) => <th key={c}>{colName(c)}</th>)}</tr></thead>
          <tbody>
            {Array.from({ length: maxR + 1 }, (_, r) => (
              <tr key={r}><th>{r + 1}</th>{Array.from({ length: maxC + 1 }, (_, c) => { const v = map.get(`${r}_${c}`) || {}; return <td key={c} style={{ fontWeight: v.bl ? 700 : undefined, background: v.bg, color: v.fc }}>{v.m != null ? String(v.m) : v.v != null ? String(v.v) : ''}</td>; })}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------- charts ----------
function ChartCanvas({ chart, sheets }) {
  const ref = useRef(null);
  useEffect(() => {
    const sheet = sheets.find((s) => s.id === chart.sheetId) || sheets.find((s) => s.name === chart.sheetName);
    if (!sheet || !ref.current) return undefined;
    const vals = rangeValues(sheet, chart.range);
    const head = vals[0] || [];
    const body = vals.slice(1);
    const labels = body.map((r) => String(r[0] ?? ''));
    const series = head.slice(1).map((name, j) => ({ label: String(name || `Series ${j + 1}`), data: body.map((r) => Number(r[j + 1]) || 0) }));
    const pie = chart.type === 'pie' || chart.type === 'doughnut';
    const c = new Chart(ref.current, {
      type: chart.type === 'area' ? 'line' : chart.type,
      data: {
        labels,
        datasets: series.map((s, j) => ({
          ...s,
          backgroundColor: pie ? labels.map((_, k) => PALETTE[k % PALETTE.length]) : `${PALETTE[j % PALETTE.length]}${chart.type === 'area' ? '33' : 'cc'}`,
          borderColor: pie ? '#fff' : PALETTE[j % PALETTE.length],
          borderWidth: pie ? 2 : 2,
          fill: chart.type === 'area',
          tension: 0.35,
          borderRadius: chart.type === 'bar' ? 6 : 0,
        })),
      },
      options: { responsive: true, maintainAspectRatio: false, animation: { duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 600 }, plugins: { legend: { position: 'bottom' }, title: { display: !!chart.title, text: chart.title } }, scales: pie ? {} : { y: { beginAtZero: true, grid: { color: '#eef2f7' } }, x: { grid: { display: false } } } },
    });
    return () => c.destroy();
  }, [chart, sheets]);
  return <canvas ref={ref} />;
}
function ChartsDrawer({ open, onClose, charts, canEdit, wbRef, getSheets, onSave }) {
  const [sheets, setSheets] = useState([]);
  const [type, setType] = useState('bar');
  const [title, setTitle] = useState('');
  useEffect(() => { if (open) setSheets(getSheets()); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const add = () => {
    const sel = wbRef.current && wbRef.current.getSelection && wbRef.current.getSelection();
    const range = sel && sel[0];
    if (!range || range.row[1] - range.row[0] < 1 || range.column[1] - range.column[0] < 1) {
      message.info('First select a range in the sheet: first row = series names, first column = labels (at least 2 rows × 2 columns).');
      return;
    }
    const all = getSheets();
    const active = all.find((s) => s.status === 1 || s.status === '1') || all[0];
    setSheets(all);
    onSave([...charts, { id: Math.random().toString(36).slice(2, 9), type, title: title || `${active.name} ${colName(range.column[0])}${range.row[0] + 1}:${colName(range.column[1])}${range.row[1] + 1}`, sheetId: active.id, sheetName: active.name, range: { row: range.row, column: range.column } }]);
    setTitle('');
  };
  const png = (i) => {
    const c = document.querySelectorAll('.stx-chart canvas')[i];
    if (c) { const a = document.createElement('a'); a.href = c.toDataURL('image/png'); a.download = `${charts[i].title || 'chart'}.png`; a.click(); }
  };
  return (
    <Drawer open={open} onClose={onClose} width={560} title={<span><BarChartOutlined /> Charts</span>} className="stx-drawer">
      {canEdit && (
        <div className="stx-chart-new">
          <p className="stx-muted">Select cells in the sheet (row 1 = series names, column 1 = labels), pick a type and add. Charts update when the data changes.</p>
          <Segmented value={type} onChange={setType} options={[{ value: 'bar', icon: <BarChartOutlined />, label: 'Bar' }, { value: 'line', icon: <LineChartOutlined />, label: 'Line' }, { value: 'area', icon: <AreaChartOutlined />, label: 'Area' }, { value: 'pie', icon: <PieChartOutlined />, label: 'Pie' }, { value: 'doughnut', label: 'Doughnut' }]} />
          <div className="stx-row"><Input placeholder="Chart title (optional)" value={title} onChange={(e) => setTitle(e.target.value)} /><Button type="primary" icon={<PlusOutlined />} onClick={add}>Add chart</Button></div>
        </div>
      )}
      {!charts.length && <StxEmpty kind="sheet" title="No charts yet" />}
      {charts.map((c, i) => (
        <div key={c.id} className="stx-chart">
          <div className="stx-chart-h"><b>{c.title}</b><span><Tooltip title="Download PNG"><Button size="small" type="text" icon={<DownloadOutlined />} onClick={() => png(i)} /></Tooltip>{canEdit && <Button size="small" type="text" danger icon={<DeleteOutlined />} onClick={() => onSave(charts.filter((x) => x.id !== c.id))} />}</span></div>
          <div className="stx-chart-c"><ChartCanvas chart={c} sheets={sheets} /></div>
        </div>
      ))}
    </Drawer>
  );
}

// ---------- files attached to a doc ----------
export function AttachDrawer({ open, onClose, doc, canEdit }) {
  const [files, setFiles] = useState(null);
  const load = useCallback(() => doc && api.list({ owner: doc.owner, kind: 'file', attachedTo: doc.id }).then((r) => setFiles(r.rows)).catch(() => setFiles([])), [doc]);
  useEffect(() => { if (open) load(); }, [open, load]);
  const add = async (list) => { try { await api.upload(list, { attachedTo: doc.id }); message.success('Attached'); load(); } catch (e) { message.error(e.message); } };
  return (
    <Drawer open={open} onClose={onClose} width={420} title={<span><PaperClipOutlined /> Attachments</span>} className="stx-drawer">
      {canEdit && <Upload.Dragger multiple showUploadList={false} beforeUpload={(f, all) => { if (f === all[0]) add(all); return false; }}><p className="ant-upload-drag-icon"><UploadOutlined /></p><p>Drop files here or click to attach</p></Upload.Dragger>}
      <ul className="stx-attlist">
        {files === null && <li className="stx-shimmer" />}
        {files && !files.length && <StxEmpty kind="sheet" size="sm" title="No attachments" />}
        {(files || []).map((f) => (
          <li key={f.id}>
            {/^image\//.test(f.mime || '') ? <img src={fileUrl(f.url)} alt="" /> : <PaperClipOutlined />}
            <a href={fileUrl(f.url)} target="_blank" rel="noreferrer">{f.title}</a>
            <Button size="small" type="text" icon={<DownloadOutlined />} onClick={() => api.download(f.id, f.title).catch((e) => message.error(e.message))} />
            {canEdit && <Button size="small" type="text" danger icon={<DeleteOutlined />} onClick={() => api.remove(f.id).then(load)} />}
          </li>
        ))}
      </ul>
    </Drawer>
  );
}
export { useMemo };
