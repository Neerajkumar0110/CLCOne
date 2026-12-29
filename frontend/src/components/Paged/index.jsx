import React, { useEffect, useState } from "react";
import "./paged.css";

// One pager for every client-side list (user ask 2026-12-29: "jaha bhi pagination nhi hai sabhi
// jagah add karo"). Render-prop, so it can wrap any table without hooks in the caller:
//   <Paged items={rows} noun="days">{(page) => <table>…{page.map(…)}…</table>}</Paged>
// Goes back to page 1 when the list length changes (a filter was applied). Hidden when ≤ the
// smallest page size so short lists stay clean.
const SIZES = [10, 25, 50, 100];

export function PagerBar({ page, pages, total, per, onPage, onPer, noun = "rows", sizes = SIZES }) {
  if (!total) return null;
  const from = (page - 1) * per + 1;
  const to = Math.min(page * per, total);
  const nums = [];
  for (let n = 1; n <= pages; n += 1) {
    if (n === 1 || n === pages || Math.abs(n - page) <= 1) nums.push(n);
    else if (nums[nums.length - 1] !== "…") nums.push("…");
  }
  return (
    <nav className="pgd" aria-label="Pages">
      <span className="pgd-info">
        <b>{from.toLocaleString("en-IN")}–{to.toLocaleString("en-IN")}</b> of <b>{total.toLocaleString("en-IN")}</b> {noun}
      </span>
      <div className="pgd-right">
        {onPer && (
          <label className="pgd-per">
            Rows
            <select value={per} onChange={(e) => onPer(Number(e.target.value))} aria-label="Rows per page">
              {sizes.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        )}
        <div className="pgd-nums">
          <button type="button" className="pgd-b arr" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">‹</button>
          {nums.map((n, i) =>
            n === "…" ? (
              <span key={`e${i}`} className="pgd-gap" aria-hidden="true">…</span>
            ) : (
              <button key={n} type="button" className={n === page ? "pgd-b on" : "pgd-b"} aria-current={n === page ? "page" : undefined} onClick={() => onPage(n)}>{n}</button>
            )
          )}
          <button type="button" className="pgd-b arr" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page">›</button>
        </div>
      </div>
    </nav>
  );
}

export default function Paged({ items, per: per0 = 10, noun, children, sizes = SIZES }) {
  const list = Array.isArray(items) ? items : [];
  const [per, setPer] = useState(per0);
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [list.length]);
  const pages = Math.max(1, Math.ceil(list.length / per));
  const pg = Math.min(page, pages);
  const rows = list.slice((pg - 1) * per, pg * per);
  return (
    <>
      {children(rows, (pg - 1) * per)}
      {list.length > sizes[0] && (
        <PagerBar page={pg} pages={pages} total={list.length} per={per} noun={noun} sizes={sizes} onPage={setPage} onPer={(n) => { setPer(n); setPage(1); }} />
      )}
    </>
  );
}
