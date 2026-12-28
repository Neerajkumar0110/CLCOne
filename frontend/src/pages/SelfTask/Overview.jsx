import { useEffect, useMemo, useState } from 'react';
import { Table, Input, Select, Empty, message, Progress, Tooltip } from 'antd';
import { StxEmpty } from './shared';
import { SearchOutlined, TableOutlined, FileTextOutlined, CheckSquareOutlined, FolderOutlined, HighlightOutlined, CalendarOutlined, WarningOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import api from './api';

// consolidated team / department / organization view: one row per employee, real data
export default function Overview({ filter, onOpen, title }) {
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('updated');
  const [only, setOnly] = useState('');
  useEffect(() => {
    setRows(null);
    api.overview(filter).then(setRows).catch((e) => { message.error(e.message); setRows([]); });
  }, [JSON.stringify(filter)]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => {
    let r = (rows || []).filter((x) => !q || `${x.name} ${x.role} ${x.email || ''}`.toLowerCase().includes(q.toLowerCase()));
    if (only === 'overdue') r = r.filter((x) => x.tasksOverdue > 0);
    if (only === 'inactive') r = r.filter((x) => !x.lastUpdated || dayjs(x.lastUpdated).isBefore(dayjs().subtract(3, 'day')));
    const by = { updated: (a, b) => new Date(b.lastUpdated || 0) - new Date(a.lastUpdated || 0), name: (a, b) => a.name.localeCompare(b.name), overdue: (a, b) => b.tasksOverdue - a.tasksOverdue, tasks: (a, b) => b.tasks - a.tasks };
    return [...r].sort(by[sort]);
  }, [rows, q, sort, only]);
  const tot = useMemo(() => (rows || []).reduce((a, x) => ({ tasks: a.tasks + x.tasks, done: a.done + x.tasksDone, over: a.over + x.tasksOverdue, docs: a.docs + x.sheets + x.notes + x.files + x.boards }), { tasks: 0, done: 0, over: 0, docs: 0 }), [rows]);
  const num = (v, ic) => <span className={`stx-num${v ? '' : ' zero'}`}>{ic} {v}</span>;
  return (
    <div className="stx-overview">
      <div className="stx-subbar">
        <b className="stx-ov-title">{title}</b>
        <span className="stx-ov-sum">{(rows || []).length} people · {tot.tasks} tasks ({tot.done} done{tot.over ? `, ${tot.over} overdue` : ''}) · {tot.docs} documents</span>
        <div className="stx-grow" />
        <Select size="small" value={only} onChange={setOnly} style={{ width: 170 }} options={[{ value: '', label: 'Everyone' }, { value: 'overdue', label: 'With overdue tasks' }, { value: 'inactive', label: 'No update in 3 days' }]} />
        <Select size="small" value={sort} onChange={setSort} style={{ width: 150 }} options={[{ value: 'updated', label: 'Last active' }, { value: 'name', label: 'Name' }, { value: 'overdue', label: 'Most overdue' }, { value: 'tasks', label: 'Most tasks' }]} />
        <Input size="small" allowClear prefix={<SearchOutlined />} placeholder="Search people" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 180 }} />
      </div>
      <Table className="stx-table stx-ov-table" rowKey="id" size="middle" loading={rows === null} dataSource={shown} pagination={{ pageSize: 25, showSizeChanger: true }}
        onRow={(r) => ({ onClick: () => onOpen(r), style: { cursor: 'pointer' } })}
        locale={{ emptyText: <StxEmpty kind="people" title="No employee in this view" /> }}
        columns={[
          { title: 'Employee', render: (_, r) => <div className="stx-who"><i>{r.name.slice(0, 1)}</i><span><b>{r.name}</b><small>{r.jobTitle || r.role} · {r.dept}</small></span></div> },
          { title: 'Tasks', width: 210, render: (_, r) => (
            <div className="stx-ov-task">
              <Progress percent={r.tasks ? Math.round((r.tasksDone / r.tasks) * 100) : 0} size="small" strokeColor={{ from: '#6366f1', to: '#22c55e' }} format={() => `${r.tasksDone}/${r.tasks}`} />
              {r.tasksOverdue > 0 && <Tooltip title="Overdue tasks"><span className="stx-over"><WarningOutlined /> {r.tasksOverdue}</span></Tooltip>}
            </div>
          ) },
          { title: 'Sheets', width: 80, render: (_, r) => num(r.sheets, <TableOutlined />) },
          { title: 'Notes', width: 80, render: (_, r) => num(r.notes, <FileTextOutlined />) },
          { title: 'Files', width: 80, render: (_, r) => num(r.files, <FolderOutlined />) },
          { title: 'Boards', width: 80, render: (_, r) => num(r.boards, <HighlightOutlined />) },
          { title: 'Planner', width: 90, render: (_, r) => num(r.plannerDays, <CalendarOutlined />) },
          { title: 'Last active', width: 150, render: (_, r) => (r.lastUpdated ? <span title={dayjs(r.lastUpdated).format('D MMM YYYY, h:mm a')}>{dayjs(r.lastUpdated).fromNow()}</span> : <span className="stx-muted">Not started</span>) },
        ]} />
    </div>
  );
}
