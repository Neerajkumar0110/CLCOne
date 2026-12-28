// HRMS › Talent acquisition › Onboarding & probation (2026-12-28): one screen.
// Tab 1 = joining forms (HR shares the link → joiner submits → HR approves → CRM user
// is made), tab 2 = the probation / onboarding tracker on the record engine.
import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { SafetyCertificateOutlined, FieldTimeOutlined } from '@ant-design/icons';
import JoiningForms from './JoiningForms';
import RecordScreen from './RecordScreen';

export default function OnboardingHub({ ctx }) {
  const loc = useLocation();
  const [tab, setTab] = useState('forms');
  // a link from an email / notification (?open=<form id>) always lands on the forms
  useEffect(() => {
    if (new URLSearchParams(loc.search).get('open')) setTab('forms');
  }, [loc.search]);
  const switcher = (
    <div className="jn-hubswitch" role="tablist">
      <button type="button" role="tab" aria-selected={tab === 'forms'} className={tab === 'forms' ? 'on' : ''} onClick={() => setTab('forms')}>
        <SafetyCertificateOutlined /> Joining forms & approval
      </button>
      <button type="button" role="tab" aria-selected={tab === 'tracker'} className={tab === 'tracker' ? 'on' : ''} onClick={() => setTab('tracker')}>
        <FieldTimeOutlined /> Probation tracker
      </button>
    </div>
  );
  if (tab === 'forms') return <JoiningForms ctx={ctx} switcher={switcher} />;
  return <RecordScreen key="onboarding" ctx={ctx} screen="onboarding" topSlot={switcher} />;
}
