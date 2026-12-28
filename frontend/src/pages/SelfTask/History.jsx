import { useCallback, useEffect, useMemo, useState } from 'react';
import { Segmented, Table, Select, Input, Button, Empty, message, Popconfirm, Checkbox, Tag, Alert } from 'antd';
import { HistoryOutlined, RestOutlined, SafetyOutlined, UndoOutlined, DeleteOutlined, SearchOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import api from './api';
import { useWs, PERM_LABEL, StxEmpty } from './shared';

const ACTION = {
  create: ['Created', 'green'], edit: ['Edited by someone else', 'blue'], delete: ['Moved to recycle bin', 'orange'], 'delete-forever': ['Deleted forever', 'red'],
  restore: ['Restored', 'cyan'], 'restore-version': ['Version restored', 'cyan'], share: ['Sharing changed', 'purple'], upload: ['Uploaded', 'geekblue'],
  download: ['Downloaded', 'gold'], export: ['Exported', 'gold'], comment: ['Commented', 'blue'], review: ['Reviewed', 'purple'], approve: ['Approved', 'green'],
  'view-workspace': ['Viewed workspace', 'default'], policy: ['Access policy changed', 'magenta'],
};
const KIND = { sheet: 'Spreadsheet', note: 'Note', task: 'Task', file: 'File', folder: 'Folder', planner: 'Planner day', board: 'Whiteboard', workspace: 'Workspace' };

export default function History() {
  const ws = useWs();
  const [view, setView] = useState('activity');
  return (
    <div className="stx-history">
      <div className="stx-subbar">
        <Segmented value={view} onChange={setView} options={[
          { value: 'activity', icon: <HistoryOutlined />, label: 'Activity & audit log' },
          ...((ws.can('restore') || ws.can('delete')) ? [{ value: 'bin', icon: <RestOutlined />, label: 'Recycle bin' }] : []),
          { value: 'policy', icon: <SafetyOutlined />, label: 'Access policy' },
        ]} />
      </div>
      {view === 'activity' && <Activity />}
      {view === 'bin' && <Bin />}
      {view === 'policy' && <Policy />}
    </div>
  );
}

function Activity() {
  const ws = useWs();
  const [rows, setRows] = useState(null);
  const [act, setAct] = useState('');
  const [q, setQ] = useState('');
  const load = useCallback(() => api.history({ owner: ws.ownerId, limit: 500 }).then(setRows).catch((e) => { message.error(e.message); setRows([]); }), [ws.ownerId]);
  useEffect(() => { setRows(null); load(); }, [load]);
  const shown = useMemo(() => (rows || []).filter((r) => (!act || r.action === act) && (!q || `${r.title || ''} ${r.by || ''}`.toLowerCase().includes(q.toLowerCase()))), [rows, act, q]);
  return (
    <div className="stx-pane">
      <Alert type="info" showIcon className="stx-alert" message={ws.isOwn ? 'Everything others do in your workspace is listed here — views, edits, downloads, exports, sharing, reviews, deletes and restores.' : `Activity in ${ws.ownerName}'s workspace. Your own look at it is recorded too.`} />
      <div className="stx-row stx-hfilters">
        <Select allowClear placeholder="Action" style={{ width: 200 }} value={act || undefined} onChange={(v) => setAct(v || '')} options={Object.entries(ACTION).map(([k, [l]]) => ({ value: k, label: l }))} />
        <Input allowClear prefix={<SearchOutlined />} placeholder="Item or person" style={{ width: 220 }} value={q} onChange={(e) => setQ(e.target.value)} />
        <Button onClick={load}>Refresh</Button>
      </div>
      <Table className="stx-table" rowKey="id" size="middle" loading={rows === null} dataSource={shown} pagination={{ pageSize: 25 }}
        locale={{ emptyText: <StxEmpty kind="history" title="No activity yet" /> }}
        columns={[
          { title: 'When', dataIndex: 'at', width: 180, render: (v) => <span title={dayjs(v).format('D MMM YYYY, h:mm:ss a')}>{dayjs(v).format('D MMM, h:mm a')} <small className="stx-muted">· {dayjs(v).fromNow()}</small></span> },
          { title: 'Who', dataIndex: 'by', width: 200, render: (v, r) => <span><b>{v || '—'}</b> <small className="stx-muted">{r.role}</small></span> },
          { title: 'What', dataIndex: 'action', width: 200, render: (v) => { const [l, c] = ACTION[v] || [v, 'default']; return <Tag color={c}>{l}</Tag>; } },
          { title: 'Item', render: (_, r) => <span>{KIND[r.kind] || r.kind}{r.title ? <> · <b>{r.title}</b></> : null}{r.meta && r.meta.format ? <small className="stx-muted"> ({r.meta.format})</small> : null}{r.meta && r.meta.files ? <small className="stx-muted"> {r.meta.files.join(', ')}</small> : null}</span> },
        ]} />
    </div>
  );
}

function Bin() {
  const ws = useWs();
  const [rows, setRows] = useState(null);
  const load = useCallback(() => api.list({ owner: ws.ownerId, removed: '1' }).then((r) => setRows(r.rows)).catch((e) => { message.error(e.message); setRows([]); }), [ws.ownerId]);
  useEffect(() => { setRows(null); load(); }, [load]);
  const restore = async (d) => { try { await api.restore(d.id); message.success('Restored'); load(); } catch (e) { message.error(e.message); } };
  const purge = async (d) => { try { await api.remove(d.id, true); message.success('Deleted forever'); load(); } catch (e) { message.error(e.message); } };
  return (
    <div className="stx-pane">
      <Alert type="warning" showIcon className="stx-alert" message="Deleted spreadsheets, notes, tasks, files, folders and whiteboards wait here. Restore brings an item back exactly as it was." />
      <Table className="stx-table" rowKey="id" size="middle" loading={rows === null} dataSource={rows || []} pagination={{ pageSize: 25 }}
        locale={{ emptyText: <StxEmpty kind="history" title="Recycle bin is empty" /> }}
        columns={[
          { title: 'Item', dataIndex: 'title', render: (v, d) => <span><Tag>{KIND[d.kind]}</Tag><b>{v}</b></span> },
          { title: 'Deleted', dataIndex: 'removedAt', width: 200, render: (v) => (v ? `${dayjs(v).format('D MMM YYYY, h:mm a')}` : '—') },
          { title: '', width: 230, render: (_, d) => (
            <span className="stx-row">
              {ws.can('restore') && <Button size="small" icon={<UndoOutlined />} onClick={() => restore(d)}>Restore</Button>}
              {ws.can('delete') && <Popconfirm title="Delete forever? This cannot be undone." onConfirm={() => purge(d)}><Button size="small" danger icon={<DeleteOutlined />}>Delete forever</Button></Popconfirm>}
            </span>
          ) },
        ]} />
    </div>
  );
}

const EDITABLE = ['view', 'create', 'edit', 'comment', 'review', 'approve', 'share', 'download', 'export', 'delete', 'restore', 'manage'];
function Policy() {
  const ws = useWs();
  const [p, setP] = useState(ws.scope.policy);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { const r = await api.savePolicy(p); setP(r); ws.reloadScope(); message.success('Policy saved — shown to every employee'); } catch (e) { message.error(e.message); }
    setBusy(false);
  };
  return (
    <div className="stx-pane stx-policy">
      <div className="stx-policy-card">
        <SafetyOutlined />
        <div>
          <b>Organization policy for Self Task workspaces</b>
          {ws.scope.isAdmin ? <Input.TextArea autoSize={{ minRows: 3 }} value={p.text} onChange={(e) => setP({ ...p, text: e.target.value })} /> : <p>{p.text}</p>}
        </div>
      </div>
      <div className="stx-perm-grid">
        <div className="stx-perm-col"><h4>You (own workspace)</h4>{EDITABLE.map((k) => <Tag key={k} color="green">{PERM_LABEL[k]}</Tag>)}</div>
        <div className="stx-perm-col">
          <h4>Team Leader / department head → their team</h4>
          {ws.scope.isAdmin ? <Checkbox.Group value={p.lead} onChange={(v) => setP({ ...p, lead: v })} options={EDITABLE.filter((k) => k !== 'manage').map((k) => ({ value: k, label: PERM_LABEL[k], disabled: k === 'view' }))} /> : p.lead.map((k) => <Tag key={k} color="blue">{PERM_LABEL[k]}</Tag>)}
        </div>
        <div className="stx-perm-col">
          <h4>Owner / Super Admin / Admin → everyone</h4>
          {ws.scope.isAdmin ? <Checkbox.Group value={p.admin} onChange={(v) => setP({ ...p, admin: v })} options={EDITABLE.map((k) => ({ value: k, label: PERM_LABEL[k], disabled: k === 'view' }))} /> : p.admin.map((k) => <Tag key={k} color="purple">{PERM_LABEL[k]}</Tag>)}
        </div>
        <div className="stx-perm-col"><h4>Shared items</h4><p className="stx-muted">Exactly what the owner ticks in Share for that item (View, Comment, Edit, Download, Export, Review, Approve, Share, Delete, Restore).</p></div>
      </div>
      {ws.scope.isAdmin && <Button type="primary" loading={busy} onClick={save}>Save policy</Button>}
    </div>
  );
}
