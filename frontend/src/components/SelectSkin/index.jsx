// SelectSkin — one designed option list for every native <select> in the app
// (user ask 2026-12-04: the browser's own blue/grey popup looked broken).
//
// It does not replace any <select>. A mouse click (or Space / Enter / Alt+↓)
// on a native select opens this list instead of the browser's; picking an
// option sets the select's value through the native setter and fires
// input + change, so every React onChange keeps working untouched.
//
// Left native on purpose: touch screens (the phone's own picker is better),
// <select multiple>, size > 1, disabled selects, and any select marked
// data-native.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './selectSkin.css';

const SEARCH_FROM = 9; // long lists get a filter box
const setNative = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;

const skinnable = (el) =>
  el && el.tagName === 'SELECT' && !el.multiple && !(el.size > 1) && !el.disabled && !el.hasAttribute('data-native') && !el.closest('[data-native-selects]');

function readOptions(sel) {
  const out = [];
  [...sel.children].forEach((node) => {
    if (node.tagName === 'OPTGROUP') {
      out.push({ group: node.label, key: 'g' + out.length });
      [...node.children].forEach((o) => out.push({ value: o.value, label: o.textContent, disabled: o.disabled || node.disabled, idx: o.index, key: 'o' + o.index }));
    } else if (node.tagName === 'OPTION') {
      if (node.hidden) return;
      out.push({ value: node.value, label: node.textContent, disabled: node.disabled, idx: node.index, key: 'o' + node.index });
    }
  });
  return out;
}

export default function SelectSkin() {
  const [st, setSt] = useState(null); // { sel, opts, rect }
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(-1);
  const boxRef = useRef(null);
  const listRef = useRef(null);
  const stRef = useRef(null);
  stRef.current = st;

  const close = (refocus = true) => {
    const cur = stRef.current;
    setSt(null);
    setQ('');
    if (cur && refocus) cur.sel.focus({ preventScroll: true });
  };

  const open = (sel) => {
    const opts = readOptions(sel);
    if (!opts.some((o) => !o.group)) return;
    setQ('');
    setHi(sel.selectedIndex);
    // inside a modal / drawer the list stays within it (2027-01-02: "Depends on" ran off the modal)
    const host = sel.closest('[role="dialog"], .e-modal, .ant-modal-content, .ant-drawer-content');
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const hb = host ? host.getBoundingClientRect() : null;
    const bounds = hb ? { l: Math.max(8, hb.left + 8), r: Math.min(vw - 8, hb.right - 8) } : { l: 8, r: vw - 8 };
    setSt({ sel, opts, rect: sel.getBoundingClientRect(), bounds });
  };

  const pick = (o) => {
    const cur = stRef.current;
    if (!cur || !o || o.group || o.disabled) return;
    const { sel } = cur;
    if (sel.value !== o.value || sel.selectedIndex !== o.idx) {
      setNative.call(sel, o.value);
      sel.selectedIndex = o.idx;
      sel.dispatchEvent(new Event('input', { bubbles: true }));
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    close();
  };

  // open on mouse / keyboard, instead of the browser's popup
  useEffect(() => {
    let touch = false;
    const onPointer = (e) => { touch = e.pointerType === 'touch' || e.pointerType === 'pen'; };
    const onDown = (e) => {
      if (e.button !== 0 || touch) return;
      const sel = e.target.closest && e.target.closest('select');
      if (!skinnable(sel)) return;
      e.preventDefault(); // stops the native list
      sel.focus({ preventScroll: true });
      if (stRef.current && stRef.current.sel === sel) close();
      else open(sel);
    };
    const onKey = (e) => {
      const sel = e.target;
      if (stRef.current || !skinnable(sel)) return;
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'F4' || (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp'))) {
        e.preventDefault();
        open(sel);
      }
    };
    document.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, []);

  const shown = st ? (q.trim() ? st.opts.filter((o) => !o.group && o.label.toLowerCase().includes(q.trim().toLowerCase())) : st.opts) : [];
  const choosable = shown.filter((o) => !o.group && !o.disabled);

  // while open: outside click, Esc, arrows, Enter, scroll / resize
  useEffect(() => {
    if (!st) return undefined;
    const onDown = (e) => {
      if (boxRef.current && boxRef.current.contains(e.target)) return;
      if (e.target === st.sel) return; // handled by the opener (toggle)
      close(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape' || e.key === 'Tab') {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); }
        close(e.key === 'Escape');
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End' || e.key === 'PageDown' || e.key === 'PageUp') {
        e.preventDefault();
        e.stopPropagation();
        if (!choosable.length) return;
        const pos = choosable.findIndex((o) => o.idx === hi);
        let n;
        if (e.key === 'Home') n = 0;
        else if (e.key === 'End') n = choosable.length - 1;
        else {
          const step = e.key === 'PageDown' ? 6 : e.key === 'PageUp' ? -6 : e.key === 'ArrowDown' ? 1 : -1;
          n = pos < 0 ? (step > 0 ? 0 : choosable.length - 1) : Math.min(choosable.length - 1, Math.max(0, pos + step));
        }
        setHi(choosable[n].idx);
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        pick(choosable.find((o) => o.idx === hi) || (q.trim() ? choosable[0] : null));
        return;
      }
      // type-to-jump when there is no filter box
      if (st.opts.length < SEARCH_FROM && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const k = e.key.toLowerCase();
        const hit = choosable.find((o) => o.label.trim().toLowerCase().startsWith(k) && o.idx > hi) || choosable.find((o) => o.label.trim().toLowerCase().startsWith(k));
        if (hit) { e.preventDefault(); setHi(hit.idx); }
      }
    };
    const onScroll = (e) => {
      if (boxRef.current && boxRef.current.contains(e.target)) return;
      close(false);
    };
    const onResize = () => close(false);
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  });

  // a wide list near the right edge: line its right side up with the select's right side
  // (so it opens "under" the field, not somewhere else), always fully on screen.
  // offsetWidth, not getBoundingClientRect: the open animation scales the box, which made
  // the measured width too small and left the list hanging off the screen edge.
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!st || !el) return;
    const w = el.offsetWidth;
    const { rect, bounds } = st;
    let left = rect.left;
    if (left + w > bounds.r) left = rect.right - w; // right-align with the select
    left = Math.max(bounds.l, Math.min(left, bounds.r - w));
    el.style.left = left + "px";
  }, [st]);

  // keep the highlighted row in view
  useLayoutEffect(() => {
    if (!st || !listRef.current) return;
    const el = listRef.current.querySelector(`[data-idx="${hi}"]`);
    if (el) el.scrollIntoView({ block: 'nearest' });
  }, [st, hi, q]);

  if (!st) return null;

  // place under the select, or above when there is no room below
  const { rect } = st;
  const vw = document.documentElement.clientWidth || window.innerWidth;
  const vh = window.innerHeight;
  // at least as wide as the select, wider (up to 560px) for long option names;
  // the layout effect below pulls it back inside the screen
  const room = Math.max(160, st.bounds.r - st.bounds.l);
  const minW = Math.min(Math.max(rect.width, 220), room, vw - 16);
  const maxW = Math.max(minW, Math.min(560, room));
  const left = Math.max(st.bounds.l, Math.min(rect.left, st.bounds.r - minW));
  const below = vh - rect.bottom - 8;
  const above = rect.top - 8;
  const up = below < 260 && above > below;
  const maxH = Math.max(140, Math.min(340, up ? above - 6 : below - 6));
  const pos = up ? { left, minWidth: minW, maxWidth: maxW, bottom: vh - rect.top + 6, maxHeight: maxH } : { left, minWidth: minW, maxWidth: maxW, top: rect.bottom + 6, maxHeight: maxH };
  const search = st.opts.filter((o) => !o.group).length >= SEARCH_FROM;
  const label = st.sel.getAttribute('aria-label') || (st.sel.closest('label') && st.sel.closest('label').firstChild && st.sel.closest('label').firstChild.textContent) || 'Options';

  return createPortal(
    <div ref={boxRef} className={`ss-pop${up ? ' up' : ''}`} style={pos} role="presentation">
      {search && (
        <div className="ss-search">
          <input autoFocus value={q} placeholder="Type to search…" aria-label={`Search ${label}`} onChange={(e) => { setQ(e.target.value); setHi(-1); }} />
        </div>
      )}
      <ul ref={listRef} className="ss-list" role="listbox" aria-label={label}>
        {shown.length === 0 && <li className="ss-none">Nothing matches “{q}”</li>}
        {shown.map((o) => (o.group ? (
          <li key={o.key} className="ss-group" role="presentation">{o.group}</li>
        ) : (
          <li
            key={o.key}
            data-idx={o.idx}
            role="option"
            aria-selected={o.idx === st.sel.selectedIndex}
            aria-disabled={o.disabled || undefined}
            className={`ss-opt${o.idx === st.sel.selectedIndex ? ' sel' : ''}${o.idx === hi ? ' hi' : ''}${o.disabled ? ' dis' : ''}${o.value === '' ? ' ph' : ''}`}
            onMouseEnter={() => !o.disabled && setHi(o.idx)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pick(o)}
            title={o.label.length > 60 ? o.label : undefined}
          >
            {(() => {
              const parts = String(o.label).split(' · ');
              if (parts.length < 2 || !parts[0].trim()) return <span className="ss-txt">{o.label}</span>;
              return <span className="ss-txt two"><span className="ss-main">{parts[0]}</span><small className="ss-sub">{parts.slice(1).join(' · ')}</small></span>;
            })()}
            {o.idx === st.sel.selectedIndex && (
              <svg className="ss-tick" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M20 6 9 17l-5-5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
            )}
          </li>
        )))}
      </ul>
    </div>,
    document.body,
  );
}
