import React, { useEffect, useState } from 'react';
import api from '../api';
import { Select } from 'antd';
import { SendOutlined, UserOutlined, CrownOutlined, SafetyCertificateOutlined, TeamOutlined } from '@ant-design/icons';
import { Modal, ModalHead } from '../ui';
import { RECIPIENTS, progressOf } from './tasksStore';

const ICON = { owner: <CrownOutlined />, sa: <SafetyCertificateOutlined />, tl: <TeamOutlined />, pm: <TeamOutlined /> };

// Submit a finished task and choose who gets it (2026-11-30, design stage).
export default function SubmitTaskModal({ task, open, onClose, onSubmit }) {
  // real people (owner, Super Admin, Admin, managers) from the server; the
  // fixed role list is only the fallback when that list can't load
  const [people, setPeople] = useState(null);
  const [to, setTo] = useState([]);
  useEffect(() => {
    if (!open) return;
    // owner / Super Admin / Admin / Project Managers — or, for a task a Teacher gave, only that Teacher (2026-12-07)
    api.get('tasks-recipients', task && task.id ? { task: task.id } : undefined).then((r) => {
      const list = r && r.success && Array.isArray(r.result) && r.result.length ? r.result.map((p) => ({ id: p.id, name: p.name, sub: p.role, real: true })) : RECIPIENTS;
      setPeople(list);
      setTo((cur) => (cur.length ? cur : [list.find((p) => /owner/i.test(p.sub) || p.id === 'owner')?.id || (list[0] && list[0].id)].filter(Boolean)));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const pool = people || RECIPIENTS;
  const [extra, setExtra] = useState('');
  const [note, setNote] = useState('');
  if (!task) return null;
  const p = progressOf(task);
  const emails = extra.split(/[,\s]+/).map((e) => e.trim()).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
  const chosen = pool.filter((r) => to.includes(r.id));
  const names = [...chosen.map((r) => (r.real ? `${r.name} (${r.sub})` : r.name)), ...emails];
  const toIds = chosen.filter((r) => r.real).map((r) => r.id);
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
        loading={!people}
        options={pool.map((r) => ({
          value: r.id,
          search: `${r.name} ${r.sub}`,
          label: r.name,
          // shown in the open list; the chosen chip shows only the name
          title: r.sub,
        }))}
        optionRender={(o) => {
          const r = pool.find((x) => x.id === o.value) || {};
          return (
            <span className="st-opt">
              <span className={`st-av ${/owner/i.test(r.sub || r.id) ? 'owner' : /super/i.test(r.sub || '') || r.id === 'sa' ? 'sa' : r.id}`}>{/owner/i.test(r.sub || r.id) ? ICON.owner : /super/i.test(r.sub || '') || r.id === 'sa' ? ICON.sa : ICON[r.id] || <UserOutlined />}</span>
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
        <button type="button" className="e-btn p" disabled={!names.length} onClick={() => onSubmit({ to: names, toIds, note: note.trim() })}>
          <SendOutlined /> Submit
        </button>
      </div>
    </Modal>
  );
}
