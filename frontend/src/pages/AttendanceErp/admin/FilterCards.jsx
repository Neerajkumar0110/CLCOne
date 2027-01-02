import React from 'react';
import {
  ReadOutlined, LaptopOutlined, SolutionOutlined, CloudServerOutlined, RocketOutlined, ShopOutlined,
  AppstoreOutlined, ApartmentOutlined, CloseOutlined,
} from '@ant-design/icons';
import './filterCards.css';

// Task Manager + Ticket Management (user ask 2027-01-02): first the 6 businesses, then every
// department, then the status cards — a click on any card shows only its data (click again = all).
// 2027-01-02 (user): Training Division is shown as "CLC One", AI Development is inside it, and
// anyone with no business set counts in CLC One too. Only the cards change — All Users keeps
// the saved names (Admin.businessName).
export const BIZ_META = {
  'CLC One': { c: '#2563EB', I: ReadOutlined, s: 'Training, LMS & AI' },
  FreelanceX: { c: '#0891B2', I: LaptopOutlined, s: 'Freelance marketplace' },
  HireX: { c: '#059669', I: SolutionOutlined, s: 'Hiring & placements' },
  'SaaS Products': { c: '#EA580C', I: CloudServerOutlined, s: 'Software products' },
  GetInternship: { c: '#7C3AED', I: RocketOutlined, s: 'Internships for students' },
  FranchiseX: { c: '#DB2777', I: ShopOutlined, s: 'Franchise network' },
};
export const BUSINESSES = ['CLC One', 'FreelanceX', 'HireX', 'SaaS Products', 'GetInternship', 'FranchiseX'];
const IN_CLC_ONE = ['Training Division', 'AI Development', 'CLC One'];
// saved business (or none) → the card it counts in
export const bizCard = (raw) => (!raw || IN_CLC_ONE.includes(raw) || !BUSINESSES.includes(raw) ? 'CLC One' : raw);

// parts: [{ key, label, value, color }] — a thin split bar (done / in work / overdue …)
function Split({ parts, total }) {
  const sum = parts.reduce((n, p) => n + p.value, 0);
  return (
    <span className="fc-split" aria-hidden="true">
      {sum > 0 ? parts.filter((p) => p.value > 0).map((p) => <i key={p.key} style={{ flexGrow: p.value, background: p.color }} />) : <i className="fc-split-0" />}
      {total > sum && sum > 0 && <i style={{ flexGrow: total - sum, background: '#E7E9F3' }} />}
    </span>
  );
}

function Head({ icon: I, title, hint, active, activeLabel, onClear }) {
  return (
    <div className="fc-head">
      <span className="fc-head-t"><i><I /></i><b>{title}</b><small>{hint}</small></span>
      {active && (
        <button type="button" className="fc-clear" onClick={onClear} title="Show all again">
          {activeLabel} <CloseOutlined />
        </button>
      )}
    </div>
  );
}

// items: [{ key, total, parts, open, over }] in BUSINESSES order; untagged = count with no business
export function BizCards({ items, active, onPick, untagged = 0, unit = 'items' }) {
  // untagged items already sit inside CLC One — never count them twice
  const all = items.reduce((n, x) => n + x.total, 0);
  return (
    <section className="fc-sec" aria-label="Businesses">
      <Head icon={AppstoreOutlined} title="Businesses" hint={`Click a business to see only its ${unit}`} active={!!active} activeLabel={active} onClear={() => onPick('')} />
      <div className="fc-biz">
        {items.map((x) => {
          const m = BIZ_META[x.key] || { c: '#635BDB', I: AppstoreOutlined, s: '' };
          const on = active === x.key;
          return (
            <button key={x.key} type="button" className={`fc-bz${on ? ' on' : ''}${active && !on ? ' dim' : ''}${x.total ? '' : ' zero'}`} style={{ '--c': m.c }} aria-pressed={on} onClick={() => onPick(on ? '' : x.key)} title={on ? 'Click again to show every business' : `Show only ${x.key}`}>
              <span className="fc-bz-top">
                <i className="fc-ic"><m.I /></i>
                <span className="fc-bz-n"><b>{x.key}</b><small>{m.s}</small></span>
              </span>
              <span className="fc-bz-num"><b>{x.total}</b><small>{all ? `${Math.round((x.total / all) * 100)}%` : '0%'}</small></span>
              <Split parts={x.parts} total={x.total} />
              <span className="fc-bz-f">
                <span><em style={{ background: '#2563EB' }} />{x.open} open</span>
                <span className={x.over ? 'hot' : ''}><em style={{ background: '#DC2626' }} />{x.over} overdue</span>
              </span>
            </button>
          );
        })}
      </div>
      {untagged > 0 && <p className="fc-note">CLC One also counts {untagged} {unit} of people with no business set in All Users.</p>}
    </section>
  );
}

// items: [{ key, label, color, total, open, over }]
export function DeptCards({ items, active, onPick, unit = 'items', scope = '' }) {
  return (
    <section className="fc-sec" aria-label="Departments">
      <Head icon={ApartmentOutlined} title="Departments" hint={scope ? `${scope} · click a department to see only its ${unit}` : `Click a department to see only its ${unit}`} active={!!active} activeLabel={(items.find((x) => x.key === active) || {}).label || active} onClear={() => onPick('')} />
      {items.length === 0 ? <div className="fc-empty">No department has {unit} here</div> : (
        <div className="fc-dep">
          {items.map((x) => {
            const on = active === x.key;
            return (
              <button key={x.key} type="button" className={`fc-dp${on ? ' on' : ''}${active && !on ? ' dim' : ''}${x.total ? '' : ' zero'}`} style={{ '--c': x.color }} aria-pressed={on} onClick={() => onPick(on ? '' : x.key)} title={on ? 'Click again to show every department' : `Show only ${x.label}`}>
                <span className="fc-dp-l"><em /><b>{x.label}</b></span>
                <span className="fc-dp-num">{x.total}</span>
                <span className="fc-dp-f">{x.open} open{x.over ? <i> · {x.over} overdue</i> : ''}</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
