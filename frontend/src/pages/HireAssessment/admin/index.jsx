import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { admin } from '../api';
import { usePortalFont } from '../shared';
import { ToastProvider, Spinner, ErrorBox } from './ui';
import Students from './Students';
import StudentDetail from './StudentDetail';
import Analytics from './Analytics';
import Questions from './Questions';
import Emails from './Emails';
import Settings from './Settings';
import '../hire.css';

// HRMS › Assessment & Hiring — the admin of the College Student Assessment &
// Hiring Portal (design: Admin › Students / Analytics / Student detail).
// The view lives in the URL (?hire=students|analytics|questions|emails|settings&student=<id>).
const TABS = [
  ['students', 'Students'],
  ['analytics', 'Analytics'],
  ['questions', 'Question bank'],
  ['emails', 'Emails'],
  ['settings', 'Settings'],
];

export default function HireAdmin() {
  usePortalFont();
  const me = useSelector(selectCurrentAdmin);
  const [params, setParams] = useSearchParams();
  const view = TABS.some(([k]) => k === params.get('hire')) ? params.get('hire') : 'students';
  const student = params.get('student');
  const [access, setAccess] = useState(null); // null | true | message

  useEffect(() => {
    admin
      .access()
      .then(() => setAccess(true))
      .catch((e) => setAccess(e.message || 'You do not have access.'));
  }, []);

  const go = (next, id) => {
    const p = new URLSearchParams(params);
    p.set('hire', next);
    if (id) p.set('student', id);
    else p.delete('student');
    setParams(p);
    window.scrollTo(0, 0);
  };
  const name = (me && (me.name || me.email)) || 'Admin';
  const initials = String(name)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');

  let body;
  if (access === null) body = <div className="hpa-page"><Spinner /></div>;
  else if (access !== true) body = <div className="hpa-page"><ErrorBox message={access} /></div>;
  else if (view === 'students' && student) body = <StudentDetail id={student} onBack={() => go('students')} />;
  else if (view === 'students') body = <Students onOpen={(id) => go('students', id)} />;
  else if (view === 'analytics') body = <Analytics />;
  else if (view === 'questions') body = <Questions />;
  else if (view === 'emails') body = <Emails />;
  else body = <Settings />;

  return (
    <ToastProvider>
      <div className="hpa">
        <div className="hpa-bar hpa-noprint">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="hp-logo sm" aria-hidden="true" style={{ width: 32, height: 32, borderRadius: 9, background: '#1E40AF', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 13 }}>
              CL
            </div>
            <b style={{ fontSize: 15 }}>Assessment Admin</b>
          </div>
          <nav aria-label="Assessment admin">
            {TABS.map(([k, label]) => (
              <button key={k} type="button" className={`hpa-tabn${view === k ? ' on' : ''}`} aria-current={view === k ? 'page' : undefined} onClick={() => go(k)}>
                {label}
              </button>
            ))}
          </nav>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="hpa-av">{initials}</span>
            <span style={{ fontSize: 13, fontWeight: 600 }}>{name}</span>
          </div>
        </div>
        {body}
      </div>
    </ToastProvider>
  );
}
