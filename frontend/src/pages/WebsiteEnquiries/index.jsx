// Website Enquiries (2026-12-12) — Contact Us messages from the CLC corporate
// website (clc-ecosystem-website). owner / Super Admin / Admin only; the API
// (/api/website-admin, routes/appRoutes/websiteApi.js) enforces the same.
import { useCallback, useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { useSearchParams } from 'react-router-dom';
import { Button, Drawer, Input, Segmented, Select, Table, Tag } from 'antd';
import { MailOutlined, PhoneOutlined, WhatsAppOutlined, ReloadOutlined, GlobalOutlined } from '@ant-design/icons';
import request from '@/request/request';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import WebsiteBuilds from './WebsiteBuilds';

const STATUSES = ['New', 'Contacted', 'Closed'];
const INTERESTS = ['CLC One', 'FranchiseX', 'Both', 'General Enquiry'];
const STATUS_COLOR = { New: 'blue', Contacted: 'gold', Closed: 'default' };
const INTEREST_COLOR = { 'CLC One': 'geekblue', FranchiseX: 'cyan', Both: 'purple', 'General Enquiry': 'default' };
const ALLOWED = ['owner', 'Super Admin', 'Admin'];
const fmt = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const waNumber = (p) => String(p || '').replace(/\D/g, '').replace(/^(\d{10})$/, '91$1');

export default function WebsiteEnquiries() {
  const me = useSelector(selectCurrentAdmin);
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'builds' ? 'builds' : 'messages';
  const [status, setStatus] = useState('');
  const [interest, setInterest] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ rows: [], total: 0, counts: {} });
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(null);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const qs = new URLSearchParams({ page: String(page), items: '20', ...(status ? { status } : {}), ...(interest ? { interest } : {}), ...(q ? { q } : {}) });
    const r = await request.get({ entity: `website-admin/enquiries?${qs}` });
    setLoading(false);
    if (r && r.success) setData(r.result);
  }, [page, status, interest, q]);

  useEffect(() => {
    if (ALLOWED.includes(me?.role) && tab === 'messages') load();
  }, [load, me?.role, tab]);

  const openRow = (row) => {
    setOpen(row);
    setNotes(row.teamNotes || '');
  };

  const save = async (patch) => {
    if (!open) return;
    setSaving(true);
    const r = await request.patch({ entity: `website-admin/enquiries/${open.id}`, jsonData: patch });
    setSaving(false);
    // request.patch shows the success / error message itself
    if (r && r.success) {
      setOpen(r.result);
      load();
    }
  };

  if (!ALLOWED.includes(me?.role)) {
    return <div style={{ padding: 32 }}>Website enquiries are for owner, Super Admin and Admin.</div>;
  }

  const total = Object.values(data.counts || {}).reduce((a, b) => a + b, 0);
  const columns = [
    { title: 'Received', dataIndex: 'createdAt', width: 170, render: (d) => <span style={{ whiteSpace: 'nowrap' }}>{fmt(d)}</span> },
    {
      title: 'From',
      dataIndex: 'name',
      render: (_, r) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <b>{r.name}</b>
          <span style={{ fontSize: 12, opacity: 0.75 }}>{r.email} · {r.phone}</span>
          {r.company && <span style={{ fontSize: 12, opacity: 0.75 }}>{r.company}</span>}
        </div>
      ),
    },
    { title: 'Interested in', dataIndex: 'interest', width: 150, render: (v) => <Tag color={INTEREST_COLOR[v]}>{v}</Tag> },
    { title: 'Subject', dataIndex: 'subject', ellipsis: true },
    { title: 'Status', dataIndex: 'status', width: 120, render: (v) => <Tag color={STATUS_COLOR[v]}>{v}</Tag> },
  ];

  return (
    <div style={{ padding: '24px clamp(12px, 3vw, 32px)', display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 24, display: 'flex', alignItems: 'center', gap: 10 }}>
            <GlobalOutlined /> Website Enquiries
          </h1>
          <p style={{ margin: '4px 0 0', opacity: 0.75 }}>
            {tab === 'builds' ? '“Build Your Website” requests — check what the client entered and approve before it goes live.' : 'Contact Us messages from the CLC One + FranchiseX website.'}
          </p>
        </div>
        {tab === 'messages' && <Button icon={<ReloadOutlined />} onClick={load} loading={loading}>Refresh</Button>}
      </div>

      <Segmented
        value={tab}
        onChange={(v) => setParams(v === 'builds' ? { tab: 'builds' } : {}, { replace: true })}
        options={[
          { value: 'messages', label: 'Contact messages' },
          { value: 'builds', label: 'Website builds' },
        ]}
        style={{ alignSelf: 'flex-start' }}
      />

      {tab === 'builds' ? (
        <WebsiteBuilds />
      ) : (
      <>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} role="group" aria-label="Status">
        {[['', `All ${total}`], ...STATUSES.map((s) => [s, `${s} ${data.counts?.[s] || 0}`])].map(([v, l]) => (
          <Button key={v || 'all'} type={status === v ? 'primary' : 'default'} onClick={() => { setStatus(v); setPage(1); }}>{l}</Button>
        ))}
        <Select
          allowClear
          placeholder="Interested in"
          style={{ minWidth: 170 }}
          value={interest || undefined}
          onChange={(v) => { setInterest(v || ''); setPage(1); }}
          options={INTERESTS.map((i) => ({ value: i, label: i }))}
        />
        <Input.Search allowClear placeholder="Search name, email, phone, company, subject" style={{ maxWidth: 360 }} onSearch={(v) => { setQ(v.trim()); setPage(1); }} />
      </div>

      <Table
        rowKey="id"
        loading={loading}
        columns={columns}
        dataSource={data.rows}
        scroll={{ x: 820 }}
        onRow={(r) => ({ onClick: () => openRow(r), style: { cursor: 'pointer' } })}
        pagination={{ current: page, pageSize: 20, total: data.total, onChange: setPage, showSizeChanger: false }}
        locale={{ emptyText: 'No website enquiries yet.' }}
      />
      </>
      )}

      <Drawer open={!!open} onClose={() => setOpen(null)} width={Math.min(560, window.innerWidth)} title={open ? open.subject : ''} destroyOnClose>
        {open && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Tag color={INTEREST_COLOR[open.interest]}>{open.interest}</Tag>
              <Tag color={STATUS_COLOR[open.status]}>{open.status}</Tag>
              <span style={{ fontSize: 12, opacity: 0.7 }}>{fmt(open.createdAt)}{open.page ? ` · sent from ${open.page}` : ''}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', rowGap: 8, columnGap: 12 }}>
              <span style={{ opacity: 0.7 }}>Name</span><b>{open.name}</b>
              <span style={{ opacity: 0.7 }}>Email</span><a href={`mailto:${open.email}`}>{open.email}</a>
              <span style={{ opacity: 0.7 }}>Phone</span><a href={`tel:${open.phone.replace(/\s/g, '')}`}>{open.phone}</a>
              {open.company && (<><span style={{ opacity: 0.7 }}>Company</span><span>{open.company}</span></>)}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button icon={<MailOutlined />} href={`mailto:${open.email}?subject=${encodeURIComponent(`Re: ${open.subject}`)}`}>Reply by email</Button>
              <Button icon={<PhoneOutlined />} href={`tel:${open.phone.replace(/\s/g, '')}`}>Call</Button>
              <Button icon={<WhatsAppOutlined />} href={`https://wa.me/${waNumber(open.phone)}`} target="_blank" rel="noopener noreferrer">WhatsApp</Button>
            </div>
            <div>
              <div style={{ fontWeight: 600, marginBottom: 6 }}>Message</div>
              <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.6, padding: 14, borderRadius: 10, background: 'rgba(127,127,127,.08)' }}>{open.message}</div>
            </div>
            <div>
              <div style={{ fontWeight: 600, marginBottom: 6 }}>Status</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {STATUSES.map((s) => (
                  <Button key={s} type={open.status === s ? 'primary' : 'default'} disabled={saving} onClick={() => open.status !== s && save({ status: s })}>{s}</Button>
                ))}
              </div>
            </div>
            <div>
              <div style={{ fontWeight: 600, marginBottom: 6 }}>Team notes</div>
              <Input.TextArea rows={4} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What was done, next step, who follows up…" />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, gap: 8 }}>
                <span style={{ fontSize: 12, opacity: 0.65 }}>{open.handledBy ? `Last updated by ${open.handledBy}` : ''}</span>
                <Button type="primary" loading={saving} disabled={notes === (open.teamNotes || '')} onClick={() => save({ teamNotes: notes })}>Save notes</Button>
              </div>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}
