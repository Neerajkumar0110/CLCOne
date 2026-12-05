import React, { useCallback, useEffect, useState } from 'react';
import { Select, message, Popconfirm } from 'antd';
import { GithubOutlined } from '@ant-design/icons';
import { request } from '@/request';

// Pick the repository + branch from the learner's own GitHub (LMS Pending
// Implementation PDF 2026-12-05 #16). The server snapshots the exact commit
// at submission; "Disconnect" revokes the access at GitHub. Typing a link by
// hand still works — GitHub is optional.
export default function GithubPicker({ value, onChange, disabled }) {
  const [st, setSt] = useState(null);
  const [repos, setRepos] = useState(null);
  const [branches, setBranches] = useState([]);
  const load = useCallback(async () => {
    const r = await request.get({ entity: 'lms/my/github' }).catch(() => null);
    const s = (r && r.result) || { connected: false };
    setSt(s);
    if (s.connected) {
      const x = await request.get({ entity: 'lms/my/github/repos' }).catch(() => null);
      setRepos((x && x.result) || []);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    const onMsg = (e) => {
      if (e && e.data && e.data.type === 'github-oauth-success') {
        message.success('GitHub connected.');
        load();
      } else if (e && e.data && e.data.type === 'github-oauth-error') message.error(e.data.message || 'GitHub connection failed.');
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [load]);
  useEffect(() => {
    if (!value || !value.repo) {
      setBranches([]);
      return;
    }
    request.get({ entity: `lms/my/github/branches?repo=${encodeURIComponent(value.repo)}` }).then((r) => setBranches((r && r.result) || [])).catch(() => setBranches([]));
  }, [value && value.repo]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!st) return null;
  const connect = async () => {
    const r = await request.post({ entity: 'lms/my/github/connect', jsonData: {} }).catch((e) => ({ success: false, message: e.message }));
    if (!r || r.success === false) return message.error((r && r.message) || 'Could not start.');
    window.open(r.result.url, 'github-oauth', 'width=640,height=760');
  };
  const disconnect = async () => {
    const r = await request.del({ entity: 'lms/my/github' }).catch(() => null);
    if (r && r.success) {
      message.success(r.message);
      onChange(null);
      setRepos(null);
      load();
    }
  };
  if (!st.connected) {
    if (st.configured === false) return null;
    return (
      <button type="button" className="ld-btn2" disabled={disabled} onClick={connect} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 12 }}>
        <GithubOutlined /> Connect GitHub to pick the repository
      </button>
    );
  }
  const repo = repos && repos.find((r) => r.fullName === (value && value.repo));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <GithubOutlined /> Connected as <b>{st.username}</b>
        <Popconfirm title="Disconnect GitHub? The LMS loses access at once." onConfirm={disconnect}><button type="button" className="ld-link" style={{ marginLeft: 'auto', fontSize: 12 }}>Disconnect</button></Popconfirm>
      </div>
      <Select
        showSearch
        allowClear
        disabled={disabled}
        loading={!repos}
        placeholder="Pick a repository"
        value={(value && value.repo) || undefined}
        onChange={(v) => {
          const r = (repos || []).find((x) => x.fullName === v);
          onChange(v ? { repo: v, branch: r ? r.defaultBranch : '', url: r ? r.url : '' } : null);
        }}
        options={(repos || []).map((r) => ({ value: r.fullName, label: `${r.fullName}${r.private ? ' 🔒' : ''}` }))}
      />
      {value && value.repo && (
        <Select disabled={disabled} value={value.branch || (repo && repo.defaultBranch)} onChange={(b) => onChange({ ...value, branch: b })} options={branches.map((b) => ({ value: b.name, label: `${b.name}${b.sha ? ` · ${b.sha.slice(0, 7)}` : ''}` }))} placeholder="Branch" />
      )}
      {value && value.repo && <span className="ld-muted">The exact commit of this branch is saved when you submit.</span>}
    </div>
  );
}
