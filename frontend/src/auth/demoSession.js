// Task demo login (2026-11-30). A task link (/employee/demo/<code>) swaps this
// browser's login for a role's demo account (real data) for the task's time.
// The employee's own login is kept aside and comes back on Exit, on logout,
// or as soon as the demo session ends.
const BK = 'auth.beforeDemo';
const DS = 'demoSession';

const read = (k) => {
  try {
    return JSON.parse(window.localStorage.getItem(k) || 'null');
  } catch (e) {
    return null;
  }
};

export const demoSession = {
  get() {
    const d = read(DS);
    return d && d.role ? d : null;
  },
  // result = the demo account's login (token, role, demoUntil, demoTask)
  start(result, back = '/employee/tasks') {
    try {
      // keep the employee's own login — but never overwrite it with a demo one
      if (!window.localStorage.getItem(BK)) {
        const own = window.localStorage.getItem('auth');
        if (own) window.localStorage.setItem(BK, own);
      }
      window.localStorage.setItem('auth', JSON.stringify({ current: result, isLoggedIn: true, isLoading: false, isSuccess: true }));
      window.localStorage.setItem(DS, JSON.stringify({ role: result.role, until: result.demoUntil, task: result.demoTask || '', back }));
      window.localStorage.removeItem('isLogout');
    } catch (e) {
      return false;
    }
    window.location.href = '/';
    return true;
  },
  // back to the employee's own login
  exit(to) {
    const d = this.get();
    try {
      const own = window.localStorage.getItem(BK);
      if (own) window.localStorage.setItem('auth', own);
      else window.localStorage.removeItem('auth');
      window.localStorage.removeItem(BK);
      window.localStorage.removeItem(DS);
      window.localStorage.removeItem('isLogout');
    } catch (e) {
      /* storage blocked */
    }
    window.location.href = to || (d && d.back) || '/employee/tasks';
  },
};

export const roleLabel = (r) => (r === 'owner' ? 'Owner' : r);
