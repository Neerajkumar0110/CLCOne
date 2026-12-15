import React, { useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { message } from 'antd';
import { CameraOutlined, CloseOutlined } from '@ant-design/icons';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { mergeCurrentAdmin } from '@/redux/auth/actions';
import { request } from '@/request';
import { refreshUserPhotos, usePhotoLookup } from '@/components/UserAvatar';
import './photoReminder.css';

// "Add your profile photo" (user ask 2026-12-06: every Sales person and every
// candidate should upload one). A small card, bottom-left, for anyone signed
// in without a photo. Upload right here, or "Later" hides it until tomorrow.
// The photo goes on every account of the same email (POST /admin/profile/photo).

const MAX_MB = 3;
const today = () => new Date().toISOString().slice(0, 10);
const hiddenKey = (id) => `photoReminder:${id}`;

export default function PhotoReminder() {
  const me = useSelector(selectCurrentAdmin);
  const dispatch = useDispatch();
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [closed, setClosed] = useState(() => {
    try {
      return me && window.localStorage.getItem(hiddenKey(me._id)) === today();
    } catch (e) {
      return false;
    }
  });
  // the photo may be set from the other account of this email — then the
  // login data has none yet: take it from the shared photo list instead
  const lookup = usePhotoLookup();
  const known = me ? lookup({ id: me._id, email: me.email }) : '';
  useEffect(() => {
    if (me && !me.photo && known) dispatch(mergeCurrentAdmin({ photo: known }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [known]);
  if (!me || !me._id || me.photo || known || closed) return null;

  const later = () => {
    try {
      window.localStorage.setItem(hiddenKey(me._id), today());
    } catch (e) {
      /* storage blocked — hides for this page view only */
    }
    setClosed(true);
  };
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
  };

  return (
    <div className="phr" role="dialog" aria-labelledby="phr-title">
      <button type="button" className="phr-x" onClick={later} aria-label="Remind me later"><CloseOutlined /></button>
      <span className="phr-ic" aria-hidden="true"><CameraOutlined /></span>
      <div className="phr-tx">
        <b id="phr-title">Add your profile photo</b>
        <span>So your team, trainers and managers can recognise you. JPG, PNG or WebP, up to {MAX_MB} MB.</span>
        <div className="phr-acts">
          <button type="button" className="phr-up" onClick={() => fileRef.current && fileRef.current.click()} disabled={busy}>
            <CameraOutlined /> {busy ? 'Uploading…' : 'Upload photo'}
          </button>
          <button type="button" className="phr-later" onClick={later} disabled={busy}>Later</button>
        </div>
      </div>
      <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={onFile} />
    </div>
  );
}
