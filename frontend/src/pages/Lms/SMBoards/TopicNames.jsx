import React, { useEffect, useState } from 'react';
import { Modal, message, Spin } from 'antd';
import { request } from '@/request';
import { fmtDay, errText } from './shared';

// PDF 2026-12-05 #26 — rename classes + recordings from the curriculum topic
// and the class date. Suggestions come from the curriculum tracker (which
// chapter each class delivered); staff tick, edit and apply. Audited, the old
// title is kept.
export default function TopicNames({ batch, onClose, onDone }) {
  const [rows, setRows] = useState(null);
  const [pick, setPick] = useState({});
  const [edit, setEdit] = useState({});
  const [onlyGeneric, setOnlyGeneric] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    request.get({ entity: `lms/admin/sm/recordings/topic-names${batch ? `?batch=${encodeURIComponent(batch)}` : ''}` }).then((r) => {
      const list = (r && r.result && r.result.rows) || [];
      setRows(list);
      // tick the classes that still have the generic "<batch> — Class N" name
      setPick(Object.fromEntries(list.filter((x) => !x.same && /— Class \d+$/.test(x.current)).map((x) => [x.sessionId, true])));
    });
  }, [batch]);
  const shown = (rows || []).filter((x) => !x.same && (!onlyGeneric || /— Class \d+$/.test(x.current)));
  const chosen = shown.filter((x) => pick[x.sessionId]);
  const apply = async () => {
    setBusy(true);
    try {
      const r = await request.post({ entity: 'lms/admin/sm/recordings/topic-names', jsonData: { items: chosen.map((x) => ({ sessionId: x.sessionId, title: (edit[x.sessionId] || x.suggested).trim() })) } });
      if (!r || r.success === false) throw new Error((r && r.message) || 'Could not rename.');
      message.success(r.message);
      onDone();
      onClose();
    } catch (e) {
      message.error(errText(e, 'Could not rename.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onCancel={onClose} width={900} title={`Name classes from the curriculum${batch ? ` · ${batch}` : ''}`} okText={`Rename ${chosen.length}`} okButtonProps={{ disabled: !chosen.length }} onOk={apply} confirmLoading={busy} destroyOnClose>
      <p className="ld-muted" style={{ marginTop: 0 }}>The topic is the curriculum chapter the class delivered (from the Curriculum tracker); “contd.” = a topic taught over more than one class. Edit any name before renaming. The recordings take the same name; the old title stays in the audit log.</p>
      <label style={{ fontSize: 13, display: 'inline-flex', gap: 6, alignItems: 'center', marginBottom: 8 }}>
        <input type="checkbox" checked={onlyGeneric} onChange={(e) => setOnlyGeneric(e.target.checked)} /> Only classes still named “… — Class N”
      </label>
      {!rows ? <div style={{ padding: 30, textAlign: 'center' }}><Spin /></div> : (
        <div style={{ maxHeight: 460, overflowY: 'auto' }}>
          <table className="ld-table" style={{ fontSize: 12 }}>
            <thead><tr><th><input type="checkbox" aria-label="Select all" checked={shown.length > 0 && chosen.length === shown.length} onChange={(e) => setPick(Object.fromEntries(shown.map((x) => [x.sessionId, e.target.checked])))} /></th><th>Date</th><th>Now</th><th>New name</th><th>Rec.</th></tr></thead>
            <tbody>
              {shown.length === 0 && <tr><td colSpan={5} className="ld-muted">Every class here already has a topic name.</td></tr>}
              {shown.map((x) => (
                <tr key={x.sessionId}>
                  <td><input type="checkbox" aria-label={`Rename ${x.current}`} checked={!!pick[x.sessionId]} onChange={(e) => setPick({ ...pick, [x.sessionId]: e.target.checked })} /></td>
                  <td style={{ whiteSpace: 'nowrap' }}>{fmtDay(x.date)}</td>
                  <td>{x.current}</td>
                  <td><input className="ld-inp" style={{ width: '100%', fontSize: 12 }} value={edit[x.sessionId] ?? x.suggested} onChange={(e) => setEdit({ ...edit, [x.sessionId]: e.target.value })} aria-label="New name" /></td>
                  <td>{x.recordings || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
