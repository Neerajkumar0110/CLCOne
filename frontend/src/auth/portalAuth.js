// Employee Portal login kept apart from the CRM / LMS login (2026-12-04).
//
// A browser has ONE `auth` (localStorage). One email can hold an LMS account
// (Student, password login) and a department account (e.g. AI Intern, email
// code). Without this, logging in to the LMS in the same browser replaced the
// portal login, and /employee then showed the Student account.
//
// So the portal login is also saved as `portalAuth`. At page load (before the
// redux store reads `auth`) the right one is put in `auth` for the path:
//   /employee…  → the portal login (the CRM/LMS login waits in `mainAuth`);
//                 a Student login waits too, and the portal asks for its own
//   elsewhere   → the CRM/LMS login comes back; a portal login never opens
//                 the CRM (it is outside the one-login rule)

const read = (k) => {
  try {
    const v = JSON.parse(window.localStorage.getItem(k) || 'null');
    return v && v.current && v.current.token ? v : null;
  } catch (e) {
    return null;
  }
};
const write = (k, v) => {
  try {
    if (v) window.localStorage.setItem(k, JSON.stringify(v));
    else window.localStorage.removeItem(k);
  } catch (e) {
    /* storage blocked */
  }
};
const isPortal = (a) => !!(a && a.current && a.current.portal === 'employee');

export function swapAuthForPath(path = window.location.pathname) {
  try {
    if (window.localStorage.getItem('demoSession')) return; // a task demo login handles auth itself
  } catch (e) {
    return;
  }
  const A = read('auth');
  const P = read('portalAuth');
  const Mn = read('mainAuth');
  if (path.startsWith('/employee')) {
    if (P) {
      if (A && A.current.token !== P.current.token && !isPortal(A)) write('mainAuth', A);
      write('auth', P);
    } else if (A && A.current.role === 'Student') {
      // the LMS account is not in the ERP — keep it for the LMS, ask the portal login
      write('mainAuth', A);
      write('auth', null);
    }
    return;
  }
  if (isPortal(A)) {
    write('portalAuth', A);
    write('auth', Mn);
    write('mainAuth', null);
  } else if (!A && Mn) {
    write('auth', Mn);
    write('mainAuth', null);
  }
}

export function rememberPortalAuth(authState) {
  if (isPortal(authState)) write('portalAuth', authState);
}

export function forgetPortalAuth() {
  write('portalAuth', null);
}
