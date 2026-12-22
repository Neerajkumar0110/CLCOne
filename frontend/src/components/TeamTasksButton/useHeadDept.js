// Which department this user heads (null = not a head) — asked once per login
// and shared by the header buttons (My tasks + Team tasks are one window for a head).
import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import erpApi from '@/pages/AttendanceErp/api';

const OWN_SCREENS = ['owner', 'Super Admin', 'Admin', 'Student', 'Teacher'];
const cache = new Map(); // admin id → Promise<dept | null>

export default function useHeadDept() {
  const admin = useSelector(selectCurrentAdmin);
  const on = !!admin && !admin.demoAccount && !OWN_SCREENS.includes(admin.role);
  const id = admin && admin._id;
  const [dept, setDept] = useState(undefined); // undefined = still asking
  useEffect(() => {
    if (!on) { setDept(null); return; }
    // a Team Leader heads their own Sales team — same Tasks window as a department head (2026-12-22)
    if (admin.role === 'Team Leader') { setDept('Sales'); return; }
    if (!cache.has(id)) cache.set(id, erpApi.get('me/head').then((r) => (r && r.success && r.result ? r.result.dept || null : null)).catch(() => null));
    let live = true;
    cache.get(id).then((d) => live && setDept(d));
    return () => { live = false; };
  }, [on, id, admin && admin.role]);
  return dept;
}
