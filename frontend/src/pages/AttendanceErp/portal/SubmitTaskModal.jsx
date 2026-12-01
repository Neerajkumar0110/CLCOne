import React, { useState } from 'react';
import { Select } from 'antd';
import { SendOutlined, UserOutlined, CrownOutlined, SafetyCertificateOutlined, TeamOutlined } from '@ant-design/icons';
import { Modal, ModalHead } from '../ui';
import { RECIPIENTS, progressOf } from './tasksStore';

const ICON = { owner: <CrownOutlined />, sa: <SafetyCertificateOutlined />, tl: <TeamOutlined /> };

// Submit a finished task and choose who gets it (2026-11-30, design stage).
export default function SubmitTaskModal({ task, open, onClose, onSubmit }) {
  const [to, setTo] = useState(['pm']);
  const [extra, setExtra] = useState('');
  const [note, setNote] = useState('');
  if (!task) return null;
  const p = progressOf(task);
  const emails = extra.split(/[,\s]+/).map((e) => e.trim()).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
  const names = [...RECIPIENTS.filter((r) => to.includes(r.id)).map((r) => r.name), ...emails];
  const notRun = p.total - p.done;
  return (
    <Modal open={open} onClose={onClose} label="Submit task">
      <ModalHead title="Submit task" sub={task.title} onClose={onClose} />
      <div className="st-sum">
        <div><span>Test cases</span><b>{p.total}</b></div>
        <div className="ok"><span>Pass</span><b>{p.pass || 0}</b></div>
        <div className="bad"><span>Fail</span><b>{p.fail || 0}</b></div>
        <div className={notRun ? 'warn' : ''}><span>Not run</span><b>{notRun}</b></div>
      </div>
      {notRun > 0 && <div className="e-note warn" style={{ marginTop: 10 }}>{notRun} case{notRun === 1 ? '' : 's'} not run yet — you can still submit, it will show as not run.</div>}

      <div className="st-lbl">Send to</div>
      <Select
        mode="multiple"
        className="st-select"
        popupClassName="st-select-pop"
        value={to}
        onChange={setTo}
        placeholder="Choose who gets this task"
        optionFilterProp="search"
        allowClear
        size="large"
        style={{ width: '100%' }}
        getPopupContainer={(el) => el.parentNode}
        options={RECIPIENTS.map((r) => ({
          value: r.id,
          search: `${r.name} ${r.sub}`,
          label: r.name,
          // shown in the open list; the chosen chip shows only the name
          title: r.sub,
        }))}
        optionRender={(o) => {
          const r = RECIPIENTS.find((x) => x.id === o.value) || {};
          return (
            <span className="st-opt">
              <span className={`st-av ${r.id}`}>{ICON[r.id] || <UserOutlined />}</span>
              <span><b>{r.name}</b><small>{r.sub}</small></span>
            </span>
          );
        }}
      />
      <input className="e-fld st-extra" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="Someone else? Add email(s), comma separated" />

      <div className="st-lbl">Note (optional)</div>
      <textarea className="e-fld" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What you did, what is left, any blocker…" style={{ padding: '10px 12px' }} />

      <div className="st-acts">
        <span>{names.length ? <>Goes to <b>{names.join(', ')}</b></> : 'Choose at least one person'}</span>
        <button type="button" className="e-btn" onClick={onClose}>Cancel</button>
        <button type="button" className="e-btn p" disabled={!names.length} onClick={() => onSubmit({ to: names, note: note.trim() })}>
          <SendOutlined /> Submit
        </button>
      </div>
    </Modal>
  );
}
