import React, { useEffect, useState } from 'react';
import { request } from '@/request';
import { FILE_BASE_URL } from '@/config/serverApiConfig';

// One avatar for a person anywhere in the app (2026-12-06): shows their
// profile photo when they have one (GET /api/admin/photos, loaded once and
// shared), else the coloured initials the screen already used. A photo file
// that fails to load (e.g. uploaded on another server) falls back to initials.
//
//   <UserAvatar id={u._id} email={u.email} name={u.name} color={u.color} className="hub-avatar" />
//   photo= — pass a known path to skip the lookup.

let cache = null; // { byId, byEmail, byName }
let pending = null;
const listeners = new Set();
const norm = (s) => String(s || '').trim().toLowerCase();

function load(force) {
  if (pending && !force) return pending;
  pending = request
    .get({ entity: 'admin/photos' })
    .then((r) => {
      const byId = new Map();
      const byEmail = new Map();
      const byName = new Map();
      for (const p of (r && r.success && r.result) || []) {
        byId.set(String(p.id), p.photo);
        if (p.email) byEmail.set(norm(p.email), p.photo);
        if (p.name && !byName.has(norm(p.name))) byName.set(norm(p.name), p.photo);
      }
      cache = { byId, byEmail, byName };
      listeners.forEach((fn) => fn());
      return cache;
    })
    .catch(() => {
      pending = null;
      return cache;
    });
  return pending;
}

// call after a photo changes so every avatar on screen picks it up
export function refreshUserPhotos() {
  return load(true);
}

export function usePhotoLookup() {
  const [, tick] = useState(0);
  useEffect(() => {
    const fn = () => tick((n) => n + 1);
    listeners.add(fn);
    if (!cache) load();
    return () => listeners.delete(fn);
  }, []);
  return ({ id, email, name } = {}) => {
    if (!cache) return '';
    return (id && cache.byId.get(String(id))) || (email && cache.byEmail.get(norm(email))) || (name && cache.byName.get(norm(name))) || '';
  };
}

export const photoUrl = (p) => (!p ? '' : /^(https?:|data:|blob:)/.test(p) ? p : FILE_BASE_URL + p);

export const initialsOf = (name) =>
  String(name || '?')
    .trim()
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || '?';

export default function UserAvatar({ id, email, name, photo, color, size, className = 'hub-avatar', style, children, title }) {
  const lookup = usePhotoLookup();
  const src = photoUrl(photo || lookup({ id, email, name }));
  const [broken, setBroken] = useState('');
  const showImg = src && broken !== src;
  const dims = size ? { width: size, height: size, minWidth: size } : null;
  return (
    <div
      className={className}
      title={title}
      style={{ ...(dims || {}), ...(showImg ? { padding: 0, overflow: 'hidden', background: '#e2e8f0' } : { background: color || '#2563eb' }), ...(style || {}) }}
    >
      {showImg ? (
        <img src={src} alt={name || ''} loading="lazy" onError={() => setBroken(src)} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 'inherit', display: 'block' }} />
      ) : (
        children ?? initialsOf(name || email)
      )}
    </div>
  );
}
