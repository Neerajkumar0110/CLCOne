import { useCallback, useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { Avatar, Button, Spin, message } from 'antd';
import {
  ArrowLeftOutlined,
  CameraOutlined,
  DeleteOutlined,
  EditOutlined,
  LockOutlined,
  LogoutOutlined,
  MailOutlined,
  PhoneOutlined,
  UserOutlined,
  TeamOutlined,
  CalendarOutlined,
  ClockCircleOutlined,
  SafetyCertificateOutlined,
  LinkOutlined,
  IdcardOutlined,
  ApartmentOutlined,
  NumberOutlined,
} from '@ant-design/icons';

import { useProfileContext } from '@/context/profileContext';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { mergeCurrentAdmin } from '@/redux/auth/actions';
import { request } from '@/request';
import { FILE_BASE_URL } from '@/config/serverApiConfig';
import { refreshUserPhotos } from '@/components/UserAvatar';
import './profile.css';

// My profile (redesigned 2026-12-06): banner + photo (upload / remove — goes
// on every account of the same email), the user's own details from
// /admin/profile/me, and Edit / Password / Logout.

const MAX_MB = 3;
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const ago = (d) => {
  if (!d) return '—';
  const m = Math.round((Date.now() - new Date(d).getTime()) / 60000);
  if (m < 2) return 'Active now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return fmtDate(d);
};
const roleLabel = (r) => (r === 'owner' ? 'Owner' : r || '—');

function Row({ icon, label, value, muted }) {
  return (
    <div className="pf-row">
      <span className="pf-row-ic" aria-hidden="true">{icon}</span>
      <div className="pf-row-tx">
        <span className="pf-row-lb">{label}</span>
        <span className={`pf-row-vl${muted ? ' muted' : ''}`} title={typeof value === 'string' ? value : undefined}>{value || '—'}</span>
      </div>
    </div>
  );
}

export default function AdminInfo() {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { profileContextAction } = useProfileContext();
  const { modal, updatePanel } = profileContextAction;
  const current = useSelector(selectCurrentAdmin);
  const [me, setMe] = useState(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  const load = useCallback(async () => {
    const r = await request.get({ entity: 'admin/profile/me' });
    if (r && r.success) {
      setMe(r.result);
      // keep the header / menu photo in step (e.g. set from the other account of this email)
      if ((r.result.photo || '') !== (current?.photo || '') || r.result.name !== current?.name || (r.result.surname || '') !== (current?.surname || '')) {
        dispatch(mergeCurrentAdmin({ photo: r.result.photo || undefined, name: r.result.name, surname: r.result.surname }));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  // the Edit panel saves name / surname into the store — refresh the details after it
  useEffect(() => {
    if (me && current && (current.name !== me.name || (current.surname || '') !== (me.surname || ''))) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.name, current?.surname]);

  const d = me || { name: current?.name, surname: current?.surname, email: current?.email, role: current?.role, photo: current?.photo };
  const photo = d.photo ? FILE_BASE_URL + d.photo : undefined;
  const fullName = [d.name, d.surname].filter(Boolean).join(' ');
  const designation = (me && (me.designation || me.jobTitle)) || '';

  const pick = () => fileRef.current && fileRef.current.click();
  const onFile = async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) return message.error('Choose a JPG, PNG or WebP image.');
    if (f.size > MAX_MB * 1024 * 1024) return message.error(`The photo is larger than ${MAX_MB} MB.`);
    const fd = new FormData();
    fd.append('photo', f);
    setBusy(true);
    const r = await request.post({ entity: 'admin/profile/photo', jsonData: fd });
    setBusy(false);
    if (!r || r.success === false) return message.error((r && r.message) || 'The photo could not be uploaded.');
    message.success(r.message || 'Photo updated.');
    dispatch(mergeCurrentAdmin({ photo: r.result.photo }));
    refreshUserPhotos();
    setMe((m) => (m ? { ...m, photo: r.result.photo } : m));
  };
  const removePhoto = async () => {
    setBusy(true);
    const r = await request.post({ entity: 'admin/profile/photo/remove', jsonData: {} });
    setBusy(false);
    if (!r || r.success === false) return message.error((r && r.message) || 'Could not remove the photo.');
    message.success('Photo removed.');
    dispatch(mergeCurrentAdmin({ photo: undefined }));
    refreshUserPhotos();
    setMe((m) => (m ? { ...m, photo: '' } : m));
  };

  const linked = (me && me.linkedAccounts) || [];

  return (
    <div className="pf">
      <div className="pf-hero">
        <button type="button" className="pf-back" onClick={() => window.history.back()} aria-label="Back">
          <ArrowLeftOutlined />
        </button>
        <span className="pf-hero-tt">My Profile</span>
      </div>

      <div className="pf-head">
        <div className="pf-av-wrap">
          <Spin spinning={busy}>
            <Avatar size={112} src={photo} className="pf-av" alt={fullName}>
              {String(d.name || '?').charAt(0).toUpperCase()}
            </Avatar>
          </Spin>
          <button type="button" className="pf-cam" onClick={pick} disabled={busy} aria-label={photo ? 'Change photo' : 'Upload photo'} title={photo ? 'Change photo' : 'Upload photo'}>
            <CameraOutlined />
          </button>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={onFile} />
        </div>
        <div className="pf-id">
          <h1 className="pf-name">{fullName || 'My account'}</h1>
          {/* the designation HR set — the login role is only a chip below (2026-12-31) */}
          {me ? (
            designation ? (
              <div className="pf-desig">
                <IdcardOutlined /> {designation}
                {me.department ? <small>· {me.department}</small> : null}
              </div>
            ) : (
              <div className="pf-desig none">
                <IdcardOutlined /> Designation not set yet — HR adds it in HRMS › Employees
              </div>
            )
          ) : null}
          <div className="pf-meta">
            <span className="pf-chip role" title="Login role — what you can open in the CRM">{roleLabel(d.role)} access</span>
            {me && me.employeeCode ? <span className="pf-chip soft">{me.employeeCode}</span> : null}
            {d.subRole ? <span className="pf-chip soft">{d.subRole}</span> : null}
            {me ? <span className={`pf-dot ${me.enabled ? 'on' : ''}`}>{me.enabled ? 'Active' : 'Disabled'}</span> : null}
          </div>
          <span className="pf-email">{d.email}</span>
          <div className="pf-photo-acts">
            <button type="button" className="pf-link" onClick={pick} disabled={busy}>
              <CameraOutlined /> {photo ? 'Change photo' : 'Upload photo'}
            </button>
            {photo ? (
              <button type="button" className="pf-link danger" onClick={removePhoto} disabled={busy}>
                <DeleteOutlined /> Remove
              </button>
            ) : null}
            <span className="pf-hint">JPG, PNG or WebP · up to {MAX_MB} MB</span>
          </div>
        </div>
        <div className="pf-actions">
          <Button type="primary" icon={<EditOutlined />} onClick={() => updatePanel.open()}>
            Edit
          </Button>
          <Button icon={<LockOutlined />} onClick={() => modal.open()}>
            Update Password
          </Button>
          <Button danger icon={<LogoutOutlined />} onClick={() => navigate('/logout')}>
            Logout
          </Button>
        </div>
      </div>

      {linked.length ? (
        <div className="pf-linked">
          <LinkOutlined />
          <span>
            This email also has {linked.length === 1 ? 'another account' : `${linked.length} other accounts`} ({linked.map((l) => roleLabel(l.role)).join(', ')}). Your photo shows on all of them.
          </span>
        </div>
      ) : null}

      {!me ? (
        <div className="pf-loading"><Spin /></div>
      ) : (
        <div className="pf-grid">
          <section className="pf-card">
            <h2>Personal details</h2>
            <Row icon={<UserOutlined />} label="First name" value={me.name} />
            <Row icon={<UserOutlined />} label="Last name" value={me.surname} />
            <Row icon={<MailOutlined />} label="Email" value={me.email} />
            <Row icon={<PhoneOutlined />} label="Phone" value={me.phone} />
          </section>
          <section className="pf-card">
            <h2>Work</h2>
            <Row icon={<IdcardOutlined />} label="Designation" value={designation || 'Not set yet'} muted={!designation} />
            <Row icon={<ApartmentOutlined />} label="Department" value={me.department} />
            {me.employeeCode ? <Row icon={<NumberOutlined />} label="Employee code" value={me.employeeCode} /> : null}
            {me.joiningDate ? <Row icon={<CalendarOutlined />} label="Joined" value={fmtDate(me.joiningDate)} /> : null}
            {me.employmentType || me.workLocation ? <Row icon={<ClockCircleOutlined />} label="Employment" value={[me.employmentType, me.workLocation].filter(Boolean).join(' · ')} /> : null}
            <Row icon={<TeamOutlined />} label="Reports to" value={me.reportsTo ? [me.reportsTo.name, me.reportsTo.role ? roleLabel(me.reportsTo.role) : ''].filter(Boolean).join(' · ') : ''} />
            <Row icon={<SafetyCertificateOutlined />} label="Login role (access)" value={roleLabel(me.role)} />
            {me.businessName || me.businessSegment ? <Row icon={<TeamOutlined />} label="Business" value={[me.businessName, me.businessSegment].filter(Boolean).join(' · ')} /> : null}
          </section>
          <section className="pf-card">
            <h2>Account</h2>
            <Row icon={<CalendarOutlined />} label="Member since" value={fmtDate(me.created)} />
            <Row icon={<ClockCircleOutlined />} label="Last active" value={ago(me.lastSeenAt)} />
            <Row icon={<SafetyCertificateOutlined />} label="Status" value={me.enabled ? 'Active' : 'Disabled'} />
          </section>
        </div>
      )}
    </div>
  );
}
