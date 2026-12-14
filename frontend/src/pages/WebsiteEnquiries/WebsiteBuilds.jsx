// Website builds (2026-12-14) — "Build Your Website" requests from the CLC corporate
// website. Shows everything the client entered (logo, domain, colours, contact,
// photos, the sections they arranged) and the review: nothing is public until an
// admin approves it here. API: /api/website-admin/builds (routes/appRoutes/websiteBuildApi.js).
import { Fragment, useCallback, useEffect, useState } from 'react';
import { Alert, Button, Drawer, Empty, Image, Input, Modal, Popconfirm, Spin, Table, Tag } from 'antd';
import { CheckCircleOutlined, EditOutlined, EyeOutlined, LinkOutlined, MailOutlined, PhoneOutlined, ReloadOutlined, StopOutlined, WhatsAppOutlined } from '@ant-design/icons';
import request from '@/request/request';

const STATUSES = ['Draft', 'In review', 'Changes requested', 'Live', 'Rejected'];
const STATUS_COLOR = { Draft: 'default', 'In review': 'blue', 'Changes requested': 'gold', Live: 'green', Rejected: 'red' };
const SECTION_LABEL = { hero: 'Hero banner', about: 'About us', services: 'Services', features: 'Why choose us', stats: 'Numbers', gallery: 'Gallery', team: 'Team', testimonials: 'Reviews', pricing: 'Pricing', faq: 'FAQ', cta: 'Call to action', contact: 'Contact' };
const fmt = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const waNumber = (p) => String(p || '').replace(/\D/g, '').replace(/^(\d{10})$/, '91$1');

const Label = ({ children }) => <span style={{ opacity: 0.7 }}>{children}</span>;
const Block = ({ title, children, extra }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
      <div style={{ fontWeight: 600 }}>{title}</div>
      {extra}
    </div>
    {children}
  </div>
);
const grid = { display: 'grid', gridTemplateColumns: '130px 1fr', rowGap: 8, columnGap: 12, alignItems: 'start' };
const box = { whiteSpace: 'pre-wrap', lineHeight: 1.6, padding: 12, borderRadius: 10, background: 'rgba(127,127,127,.08)' };

export default function WebsiteBuilds() {
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ rows: [], total: 0, counts: {} });
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(null); // full record
  const [opening, setOpening] = useState(false);
  const [notes, setNotes] = useState('');
  const [domain, setDomain] = useState('');
  const [saving, setSaving] = useState('');
  const [preview, setPreview] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const qs = new URLSearchParams({ page: String(page), items: '20', ...(status ? { status } : {}), ...(q ? { q } : {}) });
    const r = await request.get({ entity: `website-admin/builds?${qs}` });
    setLoading(false);
    if (r && r.success) setData(r.result);
  }, [page, status, q]);

  useEffect(() => {
    load();
  }, [load]);

  const openRow = async (row) => {
    setOpening(true);
    setOpen({ ...row, loading: true });
    const r = await request.get({ entity: `website-admin/builds/${row.id}` });
    setOpening(false);
    if (r && r.success) {
      setOpen(r.result);
      setNotes(r.result.adminNotes || '');
      setDomain(r.result.domain || '');
    } else setOpen(null);
  };

  const act = async (patch, label) => {
    if (!open) return;
    setSaving(label);
    const r = await request.patch({ entity: `website-admin/builds/${open.id}`, jsonData: patch });
    setSaving('');
    if (r && r.success) {
      setOpen(r.result);
      setNotes(r.result.adminNotes || '');
      setDomain(r.result.domain || '');
      load();
    }
  };

  const total = Object.values(data.counts || {}).reduce((a, b) => a + b, 0);
  const columns = [
    {
      title: 'Business',
      dataIndex: 'businessName',
      render: (_, r) => (
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <div style={{ width: 40, height: 40, borderRadius: 8, background: 'rgba(127,127,127,.12)', display: 'grid', placeItems: 'center', overflow: 'hidden', flex: 'none' }}>
            {r.logo ? <img src={r.logo} alt="" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} /> : <b>{(r.businessName || '?')[0]}</b>}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <b>{r.businessName}</b>
            <span style={{ fontSize: 12, opacity: 0.75 }}>{[r.industry, r.city].filter(Boolean).join(' · ')}</span>
          </div>
        </div>
      ),
    },
    {
      title: 'Client',
      dataIndex: 'ownerName',
      render: (_, r) => (
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <span>{r.ownerName}</span>
          <span style={{ fontSize: 12, opacity: 0.75 }}>{r.email} · {r.phone}</span>
        </div>
      ),
    },
    { title: 'Domain', dataIndex: 'domain', width: 190, render: (v, r) => (v ? <span>{v} <Tag style={{ marginLeft: 4 }}>{r.hasDomain ? 'owns' : 'wants'}</Tag></span> : <span style={{ opacity: 0.6 }}>{r.hasDomain ? '—' : 'needs one'}</span>) },
    { title: 'Status', dataIndex: 'status', width: 150, render: (v) => <Tag color={STATUS_COLOR[v]}>{v}</Tag> },
    { title: 'Updated', dataIndex: 'updatedAt', width: 170, render: (d) => <span style={{ whiteSpace: 'nowrap' }}>{fmt(d)}</span> },
  ];

  const p = open?.profile || {};
  const sections = open?.site?.sections || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }} role="group" aria-label="Status">
        {[['', `All ${total}`], ...STATUSES.map((s) => [s, `${s} ${data.counts?.[s] || 0}`])].map(([v, l]) => (
          <Button key={v || 'all'} type={status === v ? 'primary' : 'default'} onClick={() => { setStatus(v); setPage(1); }}>{l}</Button>
        ))}
        <Input.Search allowClear placeholder="Search business, client, email, phone, domain" style={{ maxWidth: 360 }} onSearch={(v) => { setQ(v.trim()); setPage(1); }} />
        <Button icon={<ReloadOutlined />} onClick={load} loading={loading} style={{ marginLeft: 'auto' }}>Refresh</Button>
      </div>

      <Table
        rowKey="id"
        loading={loading}
        columns={columns}
        dataSource={data.rows}
        scroll={{ x: 900 }}
        onRow={(r) => ({ onClick: () => openRow(r), style: { cursor: 'pointer' } })}
        pagination={{ current: page, pageSize: 20, total: data.total, onChange: setPage, showSizeChanger: false }}
        locale={{ emptyText: 'No website requests yet. They come from “Build Your Website” on the CLC website.' }}
      />

      <Drawer open={!!open} onClose={() => setOpen(null)} width={Math.min(820, window.innerWidth)} title={open ? open.businessName : ''} destroyOnClose>
        {open?.loading && opening && <div style={{ padding: 40, textAlign: 'center' }}><Spin /></div>}
        {open && !open.loading && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <Tag color={STATUS_COLOR[open.status]}>{open.status}</Tag>
              <span style={{ fontSize: 12, opacity: 0.7 }}>
                Started {fmt(open.createdAt)}{open.submittedAt ? ` · last saved for review ${fmt(open.submittedAt)}` : ' · not sent for review yet'}{open.saves ? ` · ${open.saves} save${open.saves === 1 ? '' : 's'}` : ''}
              </span>
            </div>

            {!open.siteBaseConfigured && (
              <Alert type="warning" showIcon message="WEBSITE_PUBLIC_URL is not set on the server" description="Preview links open on http://localhost:5180, and emails to the client (edit link, approved, changes) are off until it is set to the website address." />
            )}
            {open.hasLive && open.liveChangedSinceApproval && <Alert type="info" showIcon message="The client changed the site after it went live. The live site still shows the approved version until you approve again." />}

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button type="primary" icon={<EyeOutlined />} onClick={() => setPreview(true)}>Preview the website</Button>
              <Button icon={<LinkOutlined />} href={open.previewUrl} target="_blank" rel="noopener noreferrer">Preview in new tab</Button>
              {open.liveUrl && <Button icon={<LinkOutlined />} href={open.liveUrl} target="_blank" rel="noopener noreferrer">Live site</Button>}
            </div>

            <Block title="Business">
              <div style={grid}>
                <Label>Name</Label><b>{p.businessName}</b>
                {p.industry && (<><Label>Type</Label><span>{p.industry}</span></>)}
                {p.tagline && (<><Label>Tagline</Label><span>{p.tagline}</span></>)}
                {p.city && (<><Label>City</Label><span>{p.city}</span></>)}
              </div>
              {p.description && <div style={box}>{p.description}</div>}
            </Block>

            <Block title="Logo & look">
              <div style={{ display: 'flex', gap: 18, alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ width: 120, height: 90, borderRadius: 10, border: '1px solid rgba(127,127,127,.25)', display: 'grid', placeItems: 'center', overflow: 'hidden', background: 'repeating-conic-gradient(#eee 0 25%, #fff 0 50%) 50% / 14px 14px' }}>
                  {p.logo ? <Image src={p.logo} alt="Logo" style={{ maxWidth: 110, maxHeight: 80, objectFit: 'contain' }} preview /> : <span style={{ opacity: 0.6 }}>No logo</span>}
                </div>
                <div style={grid}>
                  <Label>Colours</Label>
                  <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    {[p.colors?.primary, p.colors?.accent].filter(Boolean).map((c) => (
                      <span key={c} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><span style={{ width: 18, height: 18, borderRadius: 4, background: c, border: '1px solid rgba(0,0,0,.15)' }} />{c}</span>
                    ))}
                  </span>
                  <Label>Look</Label><span>{p.theme === 'dark' ? 'Dark' : 'Light'} · {p.font || 'modern'} font</span>
                </div>
              </div>
            </Block>

            <Block title="Domain">
              <div style={{ fontSize: 13, opacity: 0.8 }}>{p.hasDomain ? 'The client says they already own this domain.' : 'The client needs a new domain (this is the one they would like).'}</div>
              <div style={{ display: 'flex', gap: 8 }}>
                <Input addonBefore="https://" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="mybusiness.com" style={{ maxWidth: 380 }} />
                <Button loading={saving === 'domain'} disabled={domain.trim().toLowerCase() === (open.domain || '')} onClick={() => act({ domain }, 'domain')}>Save domain</Button>
              </div>
              <div style={{ fontSize: 12, opacity: 0.7 }}>
                After approval the site opens at its CLC address{open.slug ? ` (/site/${open.slug})` : ''}. To open it on the client's domain, point the domain to the website server (DNS A record + SSL on the server) — the website then finds this site by its domain automatically.
              </div>
            </Block>

            <Block title="Contact">
              <div style={grid}>
                <Label>Client</Label><b>{p.ownerName}</b>
                <Label>Email</Label><a href={`mailto:${p.email}`}>{p.email}</a>
                <Label>Phone</Label><a href={`tel:${String(p.phone || '').replace(/\s/g, '')}`}>{p.phone}</a>
                {p.whatsapp && (<><Label>WhatsApp</Label><span>{p.whatsapp}</span></>)}
                {p.address && (<><Label>Address</Label><span style={{ whiteSpace: 'pre-wrap' }}>{p.address}</span></>)}
                {p.hours && (<><Label>Hours</Label><span>{p.hours}</span></>)}
                {Object.entries(p.socials || {}).filter(([, v]) => v).map(([k, v]) => (
                  <Fragment key={k}><Label>{k}</Label><a href={v} target="_blank" rel="noopener noreferrer" style={{ overflowWrap: 'anywhere' }}>{v}</a></Fragment>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Button icon={<MailOutlined />} href={`mailto:${p.email}?subject=${encodeURIComponent(`Your website — ${p.businessName}`)}`}>Email</Button>
                <Button icon={<PhoneOutlined />} href={`tel:${String(p.phone || '').replace(/\s/g, '')}`}>Call</Button>
                <Button icon={<WhatsAppOutlined />} href={`https://wa.me/${waNumber(p.whatsapp || p.phone)}`} target="_blank" rel="noopener noreferrer">WhatsApp</Button>
              </div>
            </Block>

            {p.services?.length > 0 && (
              <Block title="Services">
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{p.services.map((s, i) => <Tag key={i}>{s}</Tag>)}</div>
              </Block>
            )}

            {p.images?.length > 0 && (
              <Block title={`Photos (${p.images.length})`}>
                <Image.PreviewGroup>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {p.images.map((src, i) => <Image key={i} src={src} width={110} height={82} style={{ objectFit: 'cover', borderRadius: 8 }} />)}
                  </div>
                </Image.PreviewGroup>
              </Block>
            )}

            {p.notes && (
              <Block title="Client's notes">
                <div style={box}>{p.notes}</div>
              </Block>
            )}

            <Block title={`Website the client arranged (${sections.length} sections)`}>
              {open.sampleCount > 0 && <Alert type="warning" showIcon message={`${open.sampleCount} part${open.sampleCount === 1 ? '' : 's'} still show example text the client has not replaced (e.g. sample reviews or numbers). Ask for changes before approving.`} />}
              {sections.length ? (
                <ol style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {sections.map((s) => (
                    <li key={s.id} style={{ opacity: s.hidden ? 0.5 : 1 }}>
                      <b>{SECTION_LABEL[s.type] || s.type}</b>
                      {s.heading ? ` — ${s.heading}` : ''}
                      {s.items?.length ? ` · ${s.items.length} card${s.items.length === 1 ? '' : 's'}` : ''}
                      {s.hidden ? ' · hidden' : ''}
                    </li>
                  ))}
                </ol>
              ) : (
                <Empty description="No sections" />
              )}
            </Block>

            <Block title="Review">
              <Input.TextArea rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Note for the client — required when you ask for changes; shown in their editor and emailed." />
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Popconfirm title="Approve and make this website live?" description="The client gets the live link by email." okText="Approve" onConfirm={() => act({ action: 'approve', adminNotes: notes }, 'approve')}>
                  <Button type="primary" icon={<CheckCircleOutlined />} loading={saving === 'approve'}>{open.hasLive ? 'Approve latest version' : 'Approve & make live'}</Button>
                </Popconfirm>
                <Button icon={<EditOutlined />} loading={saving === 'changes'} disabled={!notes.trim()} onClick={() => act({ action: 'changes', adminNotes: notes }, 'changes')}>Ask for changes</Button>
                <Popconfirm title="Reject this website request?" okText="Reject" okButtonProps={{ danger: true }} onConfirm={() => act({ action: 'reject', adminNotes: notes }, 'reject')}>
                  <Button danger icon={<StopOutlined />} loading={saving === 'reject'}>Reject</Button>
                </Popconfirm>
                {open.hasLive && (
                  <Popconfirm title="Take the website offline?" description="The client's site stops opening until you approve it again." okText="Take offline" okButtonProps={{ danger: true }} onConfirm={() => act({ action: 'unpublish' }, 'unpublish')}>
                    <Button loading={saving === 'unpublish'}>Take offline</Button>
                  </Popconfirm>
                )}
                <Button loading={saving === 'notes'} disabled={notes === (open.adminNotes || '')} onClick={() => act({ adminNotes: notes }, 'notes')}>Save note only</Button>
              </div>
              {open.reviewedBy && <span style={{ fontSize: 12, opacity: 0.65 }}>Last reviewed by {open.reviewedBy} · {fmt(open.reviewedAt)}</span>}
            </Block>
          </div>
        )}
      </Drawer>

      <Modal open={preview && !!open} onCancel={() => setPreview(false)} footer={null} width="94vw" style={{ top: 20 }} title={open ? `Preview — ${open.businessName}` : ''} destroyOnClose>
        {open && <iframe title="Website preview" src={open.previewUrl} style={{ width: '100%', height: '80vh', border: 0, borderRadius: 8, background: '#fff' }} />}
      </Modal>
    </div>
  );
}
