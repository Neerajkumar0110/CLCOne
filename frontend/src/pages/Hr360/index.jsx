// HRMS 360 entry: picks the Figma screen for a /hr/<group>/<tab> route and owns
// the shared drawers (360° profile, add employee, import, document, movement).
import React, { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { API_BASE_URL } from '@/config/serverApiConfig';
import storePersist from '@/redux/storePersist';
import { usePeopleOptions } from './ModuleScreen';
import { Dashboard, Workforce, Analytics, Directory, Org, Movements, Documents, Quality } from './Screens';
import { Employee360, AddEmployee, BulkImport, DocumentUpload, MovementDrawer } from './PeopleDrawers';
import { toast } from './ui';
import RecordScreen from './RecordScreen';
import OnboardingHub from './OnboardingHub';
import InterviewBoard from './InterviewBoard';
import { HR360_RECORD_SCREENS } from '@/config/hr360Nav';
import './hr360.css';

export const HR360_SCREENS = {
  dashboard: Dashboard,
  workforce: Workforce,
  analytics: Analytics,
  employees: Directory,
  org: Org,
  movements: Movements,
  documents: Documents,
  quality: Quality,
  // Onboarding & probation = joining forms (link → submit → HR approve → user) + the probation tracker
  onboarding: OnboardingHub,
  // Interviews & assessments = resume → schedule with meeting → done → select / reject / next round
  interviews: InterviewBoard,
};

const authHeader = () => {
  const a = storePersist.get('auth');
  return a && a.current && a.current.token ? { Authorization: `Bearer ${a.current.token}` } : {};
};

// every HRMS.pdf blueprint screen on the record engine (2026-12-27)
const RecordView = ({ ctx, screen }) => <RecordScreen key={screen} ctx={ctx} screen={screen} />;

export default function Hr360({ screen }) {
  const Screen = HR360_SCREENS[screen] || (HR360_RECORD_SCREENS.includes(screen) ? RecordView : null);
  const loc = useLocation();
  const navigate = useNavigate();
  const [optsKey, setOptsKey] = useState(0);
  const opts = usePeopleOptions(optsKey);
  const [reloadKey, setReloadKey] = useState(0);
  const [drawer, setDrawer] = useState(null);

  const refresh = useCallback(() => {
    setReloadKey((k) => k + 1);
    setOptsKey((k) => k + 1);
  }, []);
  const open = useCallback((kind, props = {}) => setDrawer({ kind, props }), []);
  const close = useCallback(() => {
    setDrawer(null);
    const qs = new URLSearchParams(window.location.search);
    if (qs.has('open')) {
      qs.delete('open');
      navigate({ search: qs.toString() ? `?${qs}` : '' }, { replace: true });
    }
  }, [navigate]);

  // ?open=<personKey> (from the top-bar search) opens the 360° profile
  useEffect(() => {
    const key = new URLSearchParams(loc.search).get('open');
    // joining forms use ?open=<form id> for their own modal; only person keys open the 360
    if (key && /^(a|e):/.test(key)) setDrawer({ kind: 'profile', props: { personKey: key } });
  }, [loc.search]);

  const ctx = {
    opts,
    canEdit: !!(opts && opts.access && opts.access.edit),
    reloadKey,
    refresh,
    open,
    openByName: (name) => {
      const p = opts && opts.people.find((x) => x.name === name);
      if (p) open('profile', { personKey: p.key });
    },
    download: async (fileId) => {
      try {
        const res = await fetch(`${API_BASE_URL}hr360/files/${fileId}`, { headers: authHeader(), credentials: 'include' });
        if (!res.ok) throw new Error();
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank', 'noopener');
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } catch (e) {
        toast('Could not open the file.', true);
      }
    },
  };

  if (!Screen) return <div className="h3">This HRMS screen is not built yet.</div>;
  const saved = () => {
    close();
    refresh();
  };
  const p = drawer ? drawer.props : {};
  return (
    <>
      <Screen ctx={ctx} screen={screen} />
      {drawer && drawer.kind === 'profile' && <Employee360 key={p.personKey + (p.startTab || '')} personKey={p.personKey} startTab={p.startTab} opts={opts} onClose={close} onSaved={refresh} />}
      {drawer && drawer.kind === 'add' && (
        <AddEmployee
          opts={opts}
          onClose={close}
          onSaved={(key) => {
            refresh();
            key ? open('profile', { personKey: key }) : close();
          }}
        />
      )}
      {drawer && drawer.kind === 'import' && <BulkImport onClose={close} onDone={refresh} />}
      {drawer && drawer.kind === 'document' && <DocumentUpload opts={opts} personKey={p.personKey} docType={p.docType} onClose={close} onSaved={saved} />}
      {drawer && drawer.kind === 'movement' && <MovementDrawer opts={opts} personKey={p.personKey} onClose={close} onSaved={saved} />}
    </>
  );
}
