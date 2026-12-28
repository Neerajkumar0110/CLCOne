import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DatePicker } from 'antd';
import dayjs from 'dayjs';
import { motion } from 'framer-motion';
import LineAreaChart from '@/components/charts/LineAreaChart';
import './insights.css';

// One period filter + insight panel for every LMS screen (2026-12-27, SuryaKant's
// functional-gaps PDF, user ask: "filter me today yesterday 15 day 30 day or custom
// ye sab kuch ek ke chij hona chahiye", pie chart, graph, monitoring, animation).
// Days are IST days. A screen keeps its own choice (localStorage `lmsPeriod.<key>`).

export const PERIODS = [
  ['today', 'Today'],
  ['yesterday', 'Yesterday'],
  ['7', '7 days'],
  ['15', '15 days'],
  ['30', '30 days'],
  ['week', 'This week'],
  ['month', 'This month'],
  ['custom', 'Custom'],
  ['all', 'All time'],
];

const IST = 5.5 * 3600e3;
// 'YYYY-MM-DD' of the IST day a moment falls on
export const istDay = (v) => {
  const t = v instanceof Date ? v.getTime() : typeof v === 'number' ? v : Date.parse(v);
  return Number.isFinite(t) ? new Date(t + IST).toISOString().slice(0, 10) : '';
};
const dayStart = (key) => new Date(`${key}T00:00:00+05:30`).getTime();
const addDays = (key, n) => istDay(dayStart(key) + n * 864e5);

// { from, to } in ms (to exclusive), or nulls for "all time"
export function periodRange(p) {
  const today = istDay(Date.now());
  const k = (p && p.key) || '30';
  if (k === 'all') return { from: null, to: null, days: null };
  if (k === 'today') return { from: dayStart(today), to: dayStart(addDays(today, 1)), days: [today] };
  if (k === 'yesterday') { const y = addDays(today, -1); return { from: dayStart(y), to: dayStart(today), days: [y] }; }
  if (k === 'week' || k === 'month') {
    // this week from Monday / this month from the 1st, till today
    const d = new Date(dayStart(today) + IST);
    const back = k === 'week' ? (d.getUTCDay() + 6) % 7 : d.getUTCDate() - 1;
    const days = [];
    for (let i = back; i >= 0; i -= 1) days.push(addDays(today, -i));
    return { from: dayStart(days[0]), to: dayStart(addDays(today, 1)), days };
  }
  if (k === 'custom' && p.from && p.to) {
    const a = p.from <= p.to ? p.from : p.to;
    const b = p.from <= p.to ? p.to : p.from;
    const days = [];
    for (let d = a; d <= b && days.length < 400; d = addDays(d, 1)) days.push(d);
    return { from: dayStart(a), to: dayStart(addDays(b, 1)), days };
  }
  const n = Number(k) || 30;
  const days = [];
  for (let i = n - 1; i >= 0; i -= 1) days.push(addDays(today, -i));
  return { from: dayStart(days[0]), to: dayStart(addDays(today, 1)), days };
}
// query string bits for a server list: from=YYYY-MM-DD&to=YYYY-MM-DD (inclusive IST days)
export function periodQuery(p) {
  const r = periodRange(p);
  if (!r.from) return {};
  return { from: istDay(r.from), to: istDay(r.to - 1) };
}
export function inPeriod(v, range) {
  if (!range || !range.from) return true;
  const t = v instanceof Date ? v.getTime() : typeof v === 'number' ? v : Date.parse(v);
  return Number.isFinite(t) && t >= range.from && t < range.to;
}
export function periodLabel(p) {
  if (!p) return '';
  if (p.key === 'custom' && p.from && p.to) return `${dayjs(p.from).format('D MMM')} – ${dayjs(p.to).format('D MMM YYYY')}`;
  return (PERIODS.find((x) => x[0] === p.key) || [])[1] || '';
}

export function usePeriod(storageKey, def = '30') {
  const lsKey = `lmsPeriod.${storageKey}`;
  const [p, setP] = useState(() => {
    try {
      const v = JSON.parse(localStorage.getItem(lsKey) || 'null');
      if (v && v.key) return v;
    } catch (e) { /* blocked */ }
    return { key: def };
  });
  const set = (v) => {
    setP(v);
    try { localStorage.setItem(lsKey, JSON.stringify(v)); } catch (e) { /* blocked */ }
  };
  return [p, set];
}

// Today · Yesterday · 7 · 15 · 30 days · Custom · All time
export function PeriodFilter({ value, onChange, compact = false, extra = null }) {
  const v = value || { key: '30' };
  return (
    <div className={`lpf${compact ? ' compact' : ''}`} role="group" aria-label="Date range">
      <div className="lpf-seg">
        {PERIODS.map(([k, l]) => (
          <button key={k} type="button" className={v.key === k ? 'on' : ''} aria-pressed={v.key === k}
            onClick={() => onChange(k === 'custom' ? { key: 'custom', from: v.from || istDay(Date.now() - 6 * 864e5), to: v.to || istDay(Date.now()) } : { key: k })}>
            {l}
          </button>
        ))}
      </div>
      {v.key === 'custom' && (
        <DatePicker.RangePicker
          className="lpf-range"
          allowClear={false}
          format="D MMM YYYY"
          value={[v.from ? dayjs(v.from) : null, v.to ? dayjs(v.to) : null]}
          disabledDate={(d) => d && d.isAfter(dayjs().endOf('day'))}
          onChange={(r) => r && r[0] && r[1] && onChange({ key: 'custom', from: r[0].format('YYYY-MM-DD'), to: r[1].format('YYYY-MM-DD') })}
        />
      )}
      {extra}
    </div>
  );
}

// a number that counts up when it changes
export function CountUp({ value, ms = 700, suffix = '' }) {
  const n = Number(value) || 0;
  const [shown, setShown] = useState(n);
  const from = useRef(n);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf;
    const step = (t) => {
      const k = Math.min(1, (t - start) / ms);
      const e = 1 - (1 - k) ** 3;
      setShown(a + (n - a) * e);
      if (k < 1) raf = requestAnimationFrame(step);
      else from.current = n;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [n, ms]);
  const dec = Number.isInteger(n) ? 0 : 1;
  return <>{Number(shown).toLocaleString('en-IN', { maximumFractionDigits: dec, minimumFractionDigits: dec })}{suffix}</>;
}

// validated palette (dataviz skill): categorical slots + reserved status colours
export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
export const STATUS = { good: '#0aac23', warning: '#fbb315', serious: '#f18a59', critical: '#dc3c3d', neutral: '#98a2b3', info: '#257de0' };

// groups from a field (category, batch…): biggest first, fixed colour order, the rest → "Other"
export function groupsBy(rows, keyOf, max = 7) {
  const n = new Map();
  (rows || []).forEach((r) => { const k = keyOf(r) || '—'; n.set(k, (n.get(k) || 0) + 1); });
  const keys = [...n.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0]);
  const top = keys.slice(0, keys.length > max ? max - 1 : max);
  const set = new Set(top);
  const out = top.map((k, i) => ({ key: `g:${k}`, label: k, color: SERIES[i], test: (r) => (keyOf(r) || '—') === k }));
  if (keys.length > top.length) out.push({ key: 'g:other', label: 'Other', color: STATUS.neutral, test: (r) => !set.has(keyOf(r) || '—') });
  return out;
}

const fade = { hidden: { opacity: 0, y: 10 }, show: (i) => ({ opacity: 1, y: 0, transition: { delay: i * 0.05, duration: 0.3 } }) };

// KPI tiles + donut (part of whole) + daily trend, for the rows inside the period.
//   rows:   all loaded records
//   dateOf: row → date used for the period / trend
//   groups: [{ key, label, color, test(row) }] — the donut slices + tiles (first match wins)
//   trend:  group keys drawn as lines besides "All" (max 2)
//   kpis:   extra tiles [{ label, value, suffix, hint, tone }]
//   side:   { title, node } — own chart in the wide card when showTrend is false
//   onPick: tile click → (groupKey | null) for the screen's own filter; picked = current
export function InsightPanel({ title = 'Overview', rows = [], dateOf, period, groups = [], trend = [], kpis = [], onPick, picked = null, donutTitle = 'Status split', trendTitle = 'Per day', live = false, showTrend = true, side = null }) {
  const range = useMemo(() => periodRange(period), [period]);
  const inRange = useMemo(() => rows.filter((r) => inPeriod(dateOf(r), range)), [rows, range, dateOf]);
  const groupOf = (r) => (groups.find((g) => g.test(r)) || {}).key || null;
  const counts = useMemo(() => {
    const c = Object.fromEntries(groups.map((g) => [g.key, 0]));
    inRange.forEach((r) => { const k = groupOf(r); if (k) c[k] += 1; });
    return c;
  }, [inRange, groups]); // eslint-disable-line react-hooks/exhaustive-deps
  const days = useMemo(() => {
    if (range.days) return range.days;
    // all time: the last 30 days that have data
    const ks = [...new Set(inRange.map((r) => istDay(dateOf(r))).filter(Boolean))].sort();
    const last = ks.length ? ks[ks.length - 1] : istDay(Date.now());
    const out = [];
    for (let i = 29; i >= 0; i -= 1) out.push(addDays(last, -i));
    return out;
  }, [range, inRange, dateOf]);
  // 'All' is a neutral slate line so it never clashes with a group's own colour (2026-12-27)
  const series = [{ key: 'all', label: 'All', color: '#64748b' }, ...trend.slice(0, 2).map((k, i) => { const g = groups.find((x) => x.key === k) || {}; return { key: k, label: g.label || k, color: g.color || SERIES[i + 1] }; })];
  const trendData = useMemo(() => {
    const m = Object.fromEntries(days.map((d) => [d, { all: 0, ...Object.fromEntries(trend.map((k) => [k, 0])) }]));
    inRange.forEach((r) => {
      const d = istDay(dateOf(r));
      if (!m[d]) return;
      m[d].all += 1;
      const g = groupOf(r);
      if (g && m[d][g] !== undefined) m[d][g] += 1;
    });
    return days.map((d) => ({ day: dayjs(d).format(days.length > 1 ? 'D MMM' : 'D MMM'), ...m[d] }));
  }, [days, inRange, trend]); // eslint-disable-line react-hooks/exhaustive-deps

  const tiles = [
    { key: null, label: 'Total', value: inRange.length, tone: 'info', hint: showTrend ? periodLabel(period) : 'right now' },
    ...groups.map((g) => ({ key: g.key, label: g.label, value: counts[g.key], color: g.color, hint: inRange.length ? `${Math.round((counts[g.key] / inRange.length) * 100)}%` : '' })),
  ];
  return (
    <section className="lin" aria-label={title}>
      <div className="lin-head">
        <b>{title}</b>
        {live && <span className="lin-live"><i />Live</span>}
        <span className="lin-sub">{showTrend ? periodLabel(period) + ' · ' : ''}{inRange.length.toLocaleString('en-IN')} record{inRange.length === 1 ? '' : 's'}</span>
      </div>
      <div className="lin-tiles">
        {tiles.map((t, i) => (
          <motion.button key={t.label} type="button" custom={i} variants={fade} initial="hidden" animate="show"
            className={`lin-tile${onPick ? ' click' : ''}${picked === t.key && onPick ? ' on' : ''}`}
            style={t.color ? { '--c': t.color } : undefined}
            onClick={() => onPick && onPick(picked === t.key ? null : t.key)} disabled={!onPick}>
            <span className="lin-tile-l">{t.color && <i className="lin-dot" />}{t.label}</span>
            <b className="lin-tile-v"><CountUp value={t.value} /></b>
            <small>{t.hint}</small>
          </motion.button>
        ))}
        {kpis.map((k, i) => (
          <motion.div key={k.label} custom={tiles.length + i} variants={fade} initial="hidden" animate="show" className={`lin-tile kpi ${k.tone || ''}`}>
            <span className="lin-tile-l">{k.label}</span>
            <b className="lin-tile-v">{typeof k.value === 'number' ? <CountUp value={k.value} suffix={k.suffix || ''} /> : k.value}</b>
            <small>{k.hint || ''}</small>
          </motion.div>
        ))}
      </div>
      {groups.length > 0 && (
        <div className={`lin-charts${showTrend || side ? "" : " solo"}`}>
          <motion.div className="lin-card" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.35 }}>
            <div className="lin-card-h">{donutTitle}</div>
            <InsightDonut segments={groups.map((g) => ({ key: g.key, label: g.label, value: counts[g.key], color: g.color }))} onPick={onPick} picked={picked} />
          </motion.div>
          {showTrend && <motion.div className="lin-card wide" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.35, delay: 0.08 }}>
            <div className="lin-card-h">{trendTitle}</div>
            <LineAreaChart data={trendData} seriesKeys={series} xKey="day" />
          </motion.div>}
          {!showTrend && side && <motion.div className="lin-card wide" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.35, delay: 0.08 }}>
            <div className="lin-card-h">{side.title}</div>
            {side.node}
          </motion.div>}
        </div>
      )}
    </section>
  );
}

// Part-of-whole ring for LMS screens (2026-12-27 redesign, user ask: chart design +
// data + no empty gap left/right). Flat slice ends with a 2px surface gap (rounded
// caps overlapped the next slice), animated draw, hover → centre shows that slice,
// click → onPick. Legend sits beside the ring (wraps under it on narrow cards) with
// count, share and a thin bar, so the card fills its width.
//   segments: [{ key, label, value, color }]   picked: segment key or null
const DN = 168;
const DN_STROKE = 22;
const DN_R = (DN - DN_STROKE) / 2;
const DN_C = 2 * Math.PI * DN_R;
export function InsightDonut({ segments = [], onPick, picked = null, centerLabel = 'Total' }) {
  const [hover, setHover] = useState(null);
  const total = segments.reduce((s, x) => s + (Number(x.value) || 0), 0);
  const live = segments.filter((s) => (Number(s.value) || 0) > 0);
  const gap = live.length > 1 ? 2.5 : 0;
  let at = 0;
  const arcs = total > 0 ? live.map((s) => {
    const raw = (s.value / total) * DN_C;
    const a = { ...s, dash: Math.max(raw - gap, 1.5), off: at };
    at += raw;
    return a;
  }) : [];
  const focus = hover || picked;
  const fs = focus ? segments.find((s) => s.key === focus) : null;
  const pct = (v) => (total ? Math.round(((Number(v) || 0) / total) * 100) : 0);
  const click = (k) => onPick && onPick(picked === k ? null : k);
  return (
    <div className="lid">
      <div className="lid-ring" style={{ width: DN, height: DN }}>
        <svg viewBox={`0 0 ${DN} ${DN}`} width={DN} height={DN} role="img" aria-label={segments.map((s) => `${s.label} ${s.value || 0}`).join(', ')}>
          <circle cx={DN / 2} cy={DN / 2} r={DN_R} fill="none" className="lid-track" strokeWidth={DN_STROKE} />
          {arcs.map((a, i) => (
            <motion.circle key={a.key} cx={DN / 2} cy={DN / 2} r={DN_R} fill="none" stroke={a.color} strokeWidth={focus === a.key ? DN_STROKE + 4 : DN_STROKE}
              transform={`rotate(-90 ${DN / 2} ${DN / 2})`} strokeDashoffset={-a.off}
              initial={{ strokeDasharray: `0 ${DN_C}` }} animate={{ strokeDasharray: `${a.dash} ${DN_C - a.dash}` }}
              transition={{ duration: 0.7, delay: 0.08 * i, ease: 'easeOut' }}
              style={{ cursor: onPick ? 'pointer' : 'default', opacity: focus && focus !== a.key ? 0.3 : 1, transition: 'opacity .15s, stroke-width .15s' }}
              onMouseEnter={() => setHover(a.key)} onMouseLeave={() => setHover(null)} onClick={() => click(a.key)} />
          ))}
        </svg>
        <div className="lid-center">
          <b><CountUp value={fs ? Number(fs.value) || 0 : total} /></b>
          <span>{fs ? `${fs.label} · ${pct(fs.value)}%` : total ? centerLabel : 'No data yet'}</span>
        </div>
      </div>
      <ul className="lid-legend">
        {segments.map((s) => {
          const v = Number(s.value) || 0;
          return (
            <li key={s.key} className={`${v ? '' : 'zero'}${focus === s.key ? ' on' : ''}${onPick ? ' click' : ''}`} style={{ '--c': s.color }}
              onMouseEnter={() => setHover(s.key)} onMouseLeave={() => setHover(null)} onClick={() => click(s.key)}>
              <i className="lid-dot" />
              <span className="lid-l">{s.label}</span>
              <b className="lid-v">{v.toLocaleString('en-IN')}</b>
              <small className="lid-p">{pct(v)}%</small>
              <span className="lid-bar"><motion.span initial={{ width: 0 }} animate={{ width: `${pct(v)}%` }} transition={{ duration: 0.6 }} /></span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
