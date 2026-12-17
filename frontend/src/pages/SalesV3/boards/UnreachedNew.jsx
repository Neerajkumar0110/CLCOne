import React, { useEffect, useMemo, useState } from "react";
import { message } from "antd";
import { request } from "@/request";
import { Modal, Pager, Empty, Skel, nf, fmtWhen } from "../ui";

// Auto Dialer › "Called, never reached" (owner / Super Admin / Admin, 2026-12-17):
// leads that came in as New Lead, were called, but nobody spoke to them.
// Filter, tick, and put them back in New Lead — the dialer calls them first again.
const PER = 20;

export default function UnreachedNew({ onClose, onMoved }) {
  const [f, setF] = useState({ from: "", to: "", source: "", stage: "", minCalls: "1" });
  const [data, setData] = useState(null);
  const [sel, setSel] = useState(() => new Set());
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);

  const load = () => {
    setData(null);
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
    request.get({ entity: `calling/lead-pool/unreached-new${qs ? `?${qs}` : ""}` }).then((r) => setData(r?.success ? r.result : { rows: [], total: 0, sources: [], stages: [], error: r?.message || "Could not load." }));
  };
  useEffect(() => {
    load();
    setSel(new Set());
    setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f]);

  const rows = data?.rows || [];
  const pages = Math.max(1, Math.ceil(rows.length / PER));
  const shown = useMemo(() => rows.slice((page - 1) * PER, page * PER), [rows, page]);
  const allOnPage = shown.length > 0 && shown.every((r) => sel.has(r.id));
  const toggle = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const pageAll = () => setSel((s) => { const n = new Set(s); shown.forEach((r) => (allOnPage ? n.delete(r.id) : n.add(r.id))); return n; });

  const move = async () => {
    setBusy(true);
    const r = await request.post({ entity: "calling/lead-pool/unreached-new/requeue", jsonData: { ids: [...sel] } }).catch(() => null);
    setBusy(false);
    setAsk(false);
    if (!r?.success) return message.error(r?.message || "Could not move the leads.");
    message.success(r.message);
    setSel(new Set());
    onMoved?.();
    load();
    return null;
  };

  return (
    <Modal
      title="Called, never reached"
      sub="Came in as New Lead · called · nobody picked up or spoke (DNC and spoken-to numbers are left out)"
      onClose={onClose}
      width={1080}
      footer={
        ask ? (
          <>
            <span className="mut" style={{ marginRight: "auto" }}>Move {nf(sel.size)} lead{sel.size === 1 ? "" : "s"} back to New Lead? The dialer calls them first (still max 3 rings a day, 2 h apart).</span>
            <button type="button" className="btn g" onClick={() => setAsk(false)}>Cancel</button>
            <button type="button" className="btn p" disabled={busy} onClick={move}>{busy ? "Moving…" : "Yes, move"}</button>
          </>
        ) : (
          <>
            <span className="mut" style={{ marginRight: "auto" }}>{sel.size ? `${nf(sel.size)} selected` : "Tick leads, or select all"}</span>
            {rows.length > 0 && <button type="button" className="btn g" onClick={() => setSel(sel.size === rows.length ? new Set() : new Set(rows.map((r) => r.id)))}>{sel.size === rows.length ? "Clear all" : `Select all ${nf(rows.length)}`}</button>}
            <button type="button" className="btn p" disabled={!sel.size} onClick={() => setAsk(true)}>Move to New Lead</button>
          </>
        )
      }
    >
      <div className="fgrid">
        <label className="fld">Came in — from<input className="in" type="date" value={f.from} max={f.to || undefined} onChange={(e) => setF({ ...f, from: e.target.value })} /></label>
        <label className="fld">Came in — to<input className="in" type="date" value={f.to} min={f.from || undefined} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
        <label className="fld">Source
          <select className="sel" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}>
            <option value="">All sources</option>
            {(data?.sources || []).map((s) => <option key={s.name} value={s.name}>{s.name} · {nf(s.n)}</option>)}
          </select>
        </label>
        <label className="fld">Stage now
          <select className="sel" value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value })}>
            <option value="">All stages</option>
            {(data?.stages || []).map((s) => <option key={s.name} value={s.name}>{s.name} · {nf(s.n)}</option>)}
          </select>
        </label>
        <label className="fld">Calls made
          <select className="sel" value={f.minCalls} onChange={(e) => setF({ ...f, minCalls: e.target.value })}>
            {[["1", "Any (1+)"], ["2", "2 or more"], ["3", "3 or more"], ["5", "5 or more"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
      </div>
      {!data ? <Skel h={260} /> : data.error ? <Empty text={data.error} /> : rows.length === 0 ? <Empty text="No lead here — every called New Lead was reached." /> : (
        <>
          <div className="tw" style={{ marginTop: 12 }}>
            <table>
              <thead>
                <tr>
                  <th scope="col" style={{ width: 36 }}><input type="checkbox" aria-label="Select this page" checked={allOnPage} onChange={pageAll} /></th>
                  <th scope="col">Lead</th>
                  <th scope="col">Source</th>
                  <th scope="col">Stage now</th>
                  <th scope="col" className="num">Calls</th>
                  <th scope="col">Last call</th>
                  <th scope="col">Came in</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id} onClick={() => toggle(r.id)} style={{ cursor: "pointer" }} className={sel.has(r.id) ? "sel" : ""}>
                    <td><input type="checkbox" aria-label={`Select ${r.name}`} checked={sel.has(r.id)} onChange={() => toggle(r.id)} onClick={(e) => e.stopPropagation()} /></td>
                    <td><b>{r.name}</b><div className="mut" style={{ fontSize: 12 }}>{r.phone}{r.owner ? ` · ${r.owner}` : ""}</div></td>
                    <td>{r.source || "—"}</td>
                    <td><span className="b gy">{r.stage}</span>{r.subStatus && <div className="mut" style={{ fontSize: 12 }}>{r.subStatus}</div>}</td>
                    <td className="num">{nf(r.calls)}</td>
                    <td>{r.lastCallAt ? fmtWhen(r.lastCallAt) : "—"}<div className="mut" style={{ fontSize: 12 }}>{r.lastOutcome}</div></td>
                    <td>{fmtWhen(r.created)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={page} pages={pages} count={rows.length} per={PER} onPage={setPage} noun="leads" />
        </>
      )}
    </Modal>
  );
}
