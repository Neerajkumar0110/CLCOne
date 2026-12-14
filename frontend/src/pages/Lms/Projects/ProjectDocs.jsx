// Project documents (user ask 2026-12-14): staff upload a project PDF / Word
// file, the server reads its text (OCR for scanned PDFs), and every document
// shows as an accordion — on LMS › Project assigning for staff, and on the
// learner's My Project page (text only). A document can be uploaded without
// a batch ("not shared yet") and shared with one / several / all batches later.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Collapse, Empty, Input, Modal, Popconfirm, Select, Skeleton, Space, Switch, Tag, message } from 'antd';
import { UploadOutlined, FileTextOutlined, SearchOutlined, DeleteOutlined, EditOutlined, InfoCircleOutlined, ReloadOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { request } from '@/request';
import './projectDocs.css';
import Blueprint from './Blueprint';

const api = {
  list: () => request.get({ entity: 'lms/project-docs' }),
  upload: (file, title, batches) => {
    const fd = new FormData();
    fd.append('file', file);
    if (title) fd.append('title', title);
    fd.append('batches', JSON.stringify(batches || []));
    return request.post({ entity: 'lms/project-docs/upload', jsonData: fd });
  },
  update: (id, b) => request.patch({ entity: `lms/project-docs/${id}`, jsonData: b }),
  remove: (id) => request.del({ entity: `lms/project-docs/${id}` }),
  reparse: (id) => request.post({ entity: `lms/project-docs/${id}/reparse`, jsonData: {} }),
};

const STATUS = {
  ok: ['green', 'Text read'],
  empty: ['orange', 'No text found'],
  unsupported: ['red', 'Could not read'],
  error: ['red', 'Reading failed'],
};
const baseName = (n) => String(n || '').replace(/(\.(pdf|docx?))+$/i, '');

// none = not shared yet · "All batches" = everyone · or several batches
function BatchPick({ value, onChange, batches }) {
  const change = (v) => {
    if (v.includes('*') && !value.includes('*')) return onChange(['*']);
    return onChange(v.length > 1 ? v.filter((x) => x !== '*') : v);
  };
  return (
    <Select
      mode="multiple"
      allowClear
      value={value}
      onChange={change}
      placeholder="Not shared yet — choose later"
      options={[{ value: '*', label: 'All batches' }, ...batches.map((b) => ({ value: b, label: b }))]}
      style={{ width: '100%' }}
    />
  );
}

function SharedTags({ batches }) {
  if (!batches || !batches.length) return <Tag color="orange">Not shared yet</Tag>;
  if (batches.includes('*')) return <Tag color="blue">All batches</Tag>;
  return batches.map((b) => <Tag key={b} color="blue">{b}</Tag>);
}

export default function ProjectDocs({ learner = false }) {
  const [d, setD] = useState(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(null); // { file, title, batches }
  const [edit, setEdit] = useState(null);
  const fileRef = useRef(null);
  const load = useCallback(async () => {
    const r = await api.list().catch(() => null);
    setD((r && r.result) || { rows: [], batches: [], canEdit: false });
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!d) return <Skeleton active paragraph={{ rows: 5 }} />;
  const canEdit = !learner && d.canEdit;
  const needle = q.trim().toLowerCase();
  const rows = d.rows.filter((r) => !needle || `${r.title} ${r.text} ${(r.batches || []).join(' ')}`.toLowerCase().includes(needle));

  const pick = (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!/\.(pdf|docx?)$/i.test(file.name)) return message.error('Upload a PDF or Word (.doc / .docx) file.');
    if (file.size > 25 * 1024 * 1024) return message.error('The file is larger than 25 MB.');
    setPending({ file, title: baseName(file.name), batches: [] });
  };
  const doUpload = async () => {
    setBusy(true);
    const r = await api.upload(pending.file, pending.title, pending.batches).catch(() => null);
    setBusy(false);
    if (r && r.success) {
      message[r.result.textStatus === 'ok' ? 'success' : 'warning'](r.message, 6);
      setPending(null);
      load();
    }
  };
  const save = async () => {
    const r = await api.update(edit.id, { title: edit.title, batches: edit.batches, published: edit.published, ...(edit.projectCount > 0 ? {} : { text: edit.text }) });
    if (r && r.success) {
      message.success('Saved.');
      setEdit(null);
      load();
    }
  };

  const items = rows.map((r) => {
    const st = STATUS[r.textStatus] || ['default', r.textStatus || '—'];
    return {
      key: r.id,
      label: (
        <div className="pd-row">
          <span className="pd-row-ic"><FileTextOutlined /></span>
          <div className="pd-row-main">
            <b className="pd-row-title" title={r.title}>{r.title}</b>
            <div className="pd-row-meta">
              <span>{dayjs(r.created).format('D MMM YYYY')}</span>
              {!learner && r.createdBy && <span>· by {r.createdBy}</span>}
              {r.sizeKb ? <span>· {r.sizeKb >= 1024 ? `${(r.sizeKb / 1024).toFixed(1)} MB` : `${r.sizeKb} KB`}</span> : null}
            </div>
          </div>
          {!learner && (
            <div className="pd-row-tags">
              {r.projectCount > 0 && <Tag color="purple">{r.projectCount} projects</Tag>}
              <Tag color={st[0]}>{st[1]}{r.textMethod === 'ocr' ? ' (OCR)' : ''}</Tag>
              <SharedTags batches={r.batches} />
              {!r.published && <Tag>Hidden from learners</Tag>}
            </div>
          )}
        </div>
      ),
      extra: canEdit ? (
        <div className="pd-row-act" onClick={(e) => e.stopPropagation()}>
          {r.fileUrl && <Button size="small" type="link" href={r.fileUrl} target="_blank" rel="noreferrer">Original file</Button>}
          <Button size="small" icon={<ReloadOutlined />} title="Read the file again and split it into projects" onClick={async () => { const x = await api.reparse(r.id).catch(() => null); if (x && x.success) { message.success(x.message, 6); load(); } }}>Read again</Button>
          <Button size="small" icon={<EditOutlined />} onClick={() => setEdit({ ...r, batches: r.batches || [] })}>Edit / share</Button>
          <Popconfirm title="Remove this document?" onConfirm={async () => { await api.remove(r.id); load(); }}>
            <Button size="small" danger icon={<DeleteOutlined />} aria-label="Remove document" />
          </Popconfirm>
        </div>
      ) : null,
      children: r.projectCount > 0 ? (
        <Blueprint doc={r} staff={canEdit} />
      ) : r.text ? (
        <div className="pd-text">{r.text}</div>
      ) : (
        <div className="pd-text none">{learner ? 'The text of this document is not available yet.' : `No text could be read — ${r.textMessage || 'upload a text PDF or Word file, or use Edit to type it.'}`}</div>
      ),
    };
  });

  return (
    <div className="pd-wrap">
      <div className="pd-bar">
        <Input allowClear prefix={<SearchOutlined />} placeholder="Search in project documents" value={q} onChange={(e) => setQ(e.target.value)} className="pd-search" />
        <span className="pd-count">{rows.length === d.rows.length ? `${d.rows.length} document${d.rows.length === 1 ? '' : 's'}` : `${rows.length} of ${d.rows.length}`}</span>
        {canEdit && (
          <Button type="primary" icon={<UploadOutlined />} onClick={() => fileRef.current && fileRef.current.click()} className="pd-upload">Upload project PDF / Word</Button>
        )}
        {canEdit && <input ref={fileRef} type="file" accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden onChange={pick} />}
      </div>
      {!learner && (
        <div className="pd-note">
          <InfoCircleOutlined />
          <span>The text is read from every upload (scanned PDFs through OCR). Learners see a document on <b>My Project</b> only after you share it with their batch — they see the text, never the file.</span>
        </div>
      )}
      {rows.length === 0 ? (
        <div className="pd-empty"><Empty description={d.rows.length ? 'No document matches.' : learner ? 'No project documents yet.' : 'No project documents yet — upload the first one.'} /></div>
      ) : (
        <>
          {/* a blueprint (many projects) is always open — not an accordion (2026-12-14) */}
          {items.filter((it, i) => rows[i].projectCount > 0).map((it) => (
            <section key={it.key} className="pd-card">
              <div className="pd-card-hd">
                <div className="pd-card-l">{it.label}</div>
                {it.extra}
              </div>
              <div className="pd-card-body">{it.children}</div>
            </section>
          ))}
          {rows.some((r) => !(r.projectCount > 0)) && (
            <Collapse accordion items={items.filter((it, i) => !(rows[i].projectCount > 0))} className="pd-acc" expandIconPosition="start" />
          )}
        </>
      )}

      <Modal open={!!pending} title="Upload project document" okText="Upload & read text" confirmLoading={busy} onOk={doUpload} onCancel={() => setPending(null)} destroyOnClose centered width={560} rootClassName="pd-modal">
        {pending && (
          <div className="pd-form">
            <div className="pd-file">
              <span className="pd-file-ic"><FileTextOutlined /></span>
              <div style={{ minWidth: 0 }}>
                <b>{pending.file.name}</b>
                <small>{Math.round(pending.file.size / 1024)} KB · the text is read after upload (scanned PDFs through OCR)</small>
              </div>
            </div>
            <label className="pd-label">
              Title
              <Input value={pending.title} onChange={(e) => setPending({ ...pending, title: e.target.value })} placeholder="e.g. AWS deployment project" />
            </label>
            <label className="pd-label">
              <span className="pd-label-t">Share with batches <i>(optional)</i></span>
              <BatchPick value={pending.batches} onChange={(v) => setPending({ ...pending, batches: v })} batches={d.batches} />
            </label>
            <div className="pd-hint">{pending.batches.length ? 'Learners of these batches will see the text on My Project.' : 'Not shared yet — it is uploaded and kept here. Share it with a batch any time with “Edit / share”.'}</div>
            {busy && <div className="pd-hint">Reading the text… a scanned PDF can take a little longer.</div>}
          </div>
        )}
      </Modal>

      <Modal open={!!edit} title="Edit / share project document" okText="Save" onOk={save} onCancel={() => setEdit(null)} width={780} destroyOnClose centered rootClassName="pd-modal">
        {edit && (
          <div className="pd-form">
            <label className="pd-label">
              Title
              <Input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
            </label>
            <label className="pd-label">
              <span className="pd-label-t">Share with batches</span>
              <BatchPick value={edit.batches} onChange={(v) => setEdit({ ...edit, batches: v })} batches={d.batches} />
            </label>
            <label className="pd-switch"><Switch checked={edit.published} onChange={(v) => setEdit({ ...edit, published: v })} /> Show to learners of the chosen batches</label>
            {edit.projectCount > 0 ? (
              <div className="pd-hint" style={{ marginTop: 0 }}>This document was read as <b>{edit.projectCount} projects</b>. To change them, upload the corrected file or use “Read again”.</div>
            ) : (
              <label className="pd-label">
                <span className="pd-label-t">Text <i>(fix OCR mistakes here — learners read this)</i></span>
                <Input.TextArea rows={12} value={edit.text} onChange={(e) => setEdit({ ...edit, text: e.target.value })} />
              </label>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
