// The logged-in person's name comes from the login response kept in the browser.
// If the account was renamed later (2026-12-22: the owner still showed "IDURAR Admin"),
// every task / note made from this browser carried the old name. Once per page load
// we read the profile and, if the name or photo changed, update the saved login.
import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import * as actionTypes from '@/redux/auth/types';
import { request } from '@/request';

let done = false;
export default function useFreshName() {
  const me = useSelector(selectCurrentAdmin);
  const dispatch = useDispatch();
  useEffect(() => {
    if (done || !me || !me._id || me.demoAccount) return;
    done = true;
    request.get({ entity: 'admin/profile/me' }).then((r) => {
      const p = r && r.success && r.result;
      if (!p || String(p._id) !== String(me._id)) return;
      if ((p.name || '') === (me.name || '') && (p.surname || '') === (me.surname || '')) return;
      const current = { ...me, name: p.name, surname: p.surname || '' };
      dispatch({ type: actionTypes.REQUEST_SUCCESS, payload: current });
      try {
        const saved = JSON.parse(window.localStorage.getItem('auth') || 'null');
        if (saved && saved.current) window.localStorage.setItem('auth', JSON.stringify({ ...saved, current }));
      } catch (e) {
        /* storage blocked */
      }
    }).catch(() => {});
  }, [me && me._id]); // eslint-disable-line react-hooks/exhaustive-deps
}
