// Learner › My deadlines (LMS gaps PDF 2026-12-13 #08): every open deadline
// that affects a submission or eligibility — test first attempts / re-attempts,
// assignments, projects — nearest first, with time left.
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Tag } from 'antd';
import dayjs from 'dayjs';
import { request } from '@/request';

const ACT = { test: 'Test', assignment: 'Assignment', project: 'Project' };
function left(due) {
  const ms = new Date(due).getTime() - Date.now();
  const abs = Math.abs(ms);
  const d = Math.floor(abs / 86400000);
  const h = Math.floor((abs % 86400000) / 3600000);
  const m = Math.floor((abs % 3600000) / 60000);
  const t = d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
  return ms >= 0 ? `${t} left` : `overdue by ${t}`;
}

export default function MyDeadlines({ limit = 6 }) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    request.get({ entity: 'lms/my/deadlines' }).then((r) => setRows((r && r.result) || [])).catch(() => setRows([]));
  }, []);
  if (!rows || !rows.length) return null;
  return (
    <section className="ld-card" aria-label="My deadlines" style={{ padding: 16, display: 'grid', gap: 8 }}>
      <b style={{ fontSize: 15 }}>My deadlines</b>
      {rows.slice(0, limit).map((r, i) => {
        const over = new Date(r.dueAt).getTime() < Date.now();
        const soon = !over && new Date(r.dueAt).getTime() - Date.now() < 86400000;
        return (
          <Link key={i} to={r.link} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', color: 'inherit', textDecoration: 'none', borderTop: i ? '1px solid #f1f5f9' : 0, paddingTop: i ? 8 : 0 }}>
            <Tag>{ACT[r.activity] || r.activity}</Tag>
            <span style={{ fontWeight: 600, flex: 1, minWidth: 160 }}>{r.title}</span>
            <span style={{ fontSize: 13, color: '#475569' }}>{dayjs(r.dueAt).format('D MMM, h:mm A')}</span>
            <Tag color={over ? 'red' : soon ? 'orange' : 'blue'}>{r.status === 'Missed' ? 'Missed' : left(r.dueAt)}</Tag>
            {r.note && <small style={{ color: '#64748b', flexBasis: '100%' }}>{r.note}</small>}
          </Link>
        );
      })}
      {rows.length > limit && <small style={{ color: '#64748b' }}>+ {rows.length - limit} more</small>}
    </section>
  );
}
