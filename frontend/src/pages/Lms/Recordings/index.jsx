import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { useLocation, useNavigate } from 'react-router-dom';
import { Input, Select, Button, Space, Alert, message, Modal, DatePicker, Tooltip, Pagination, Dropdown } from 'antd';
import {
  ReloadOutlined, PlaySquareOutlined, PlayCircleOutlined, DeleteOutlined, SearchOutlined, UploadOutlined,
  FullscreenOutlined, ExportOutlined, LinkOutlined, CheckCircleOutlined, CloseCircleOutlined, DownloadOutlined,
  LockOutlined, ClockCircleOutlined, UserOutlined, MoreOutlined, CodeOutlined, DatabaseOutlined,
  ExperimentOutlined, ApiOutlined, ThunderboltOutlined, FileTextOutlined, CloudDownloadOutlined,
  SoundOutlined, CaretRightOutlined, BookOutlined, RightOutlined,
} from '@ant-design/icons';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { LMS_TEACHER_ROLES } from '@/config/roles';
import { request } from '@/request';
import lmsApi from '../api';
import DriveImportModal from './DriveImportModal';
import TranscriptPanel, { withStartTime } from './TranscriptPanel';
import { videoSourceFor, useCaptions, useTrackMode, ccState } from './captions';
import TranscriptQueueCard from './TranscriptQueueCard';
import TranscriptSearch from './TranscriptSearch';
import { useContentProgress } from '../Growth/tracker';
import './driveImport.css';
import './Recordings.css';
import '../components/LearnerDesign.css';
import './recLearner.css';

const MGR = ['owner', 'Super Admin', 'Admin', 'Sales Manager', 'Support'];
const STATUS_LABEL = { AWAITING_UPLOAD: 'AWAITING UPLOAD', NOT_STARTED: 'NOT STARTED' };

function fmtBytes(bytes) {
  if (!bytes) return '—';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function fmtDuration(min) {
  if (!min) return '—';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

// No real thumbnail image exists for a recording (BBB/uploaded files don't
// carry a frame grab) — this is a deterministic decorative placeholder
// (same class/course always gets the same look) rather than a fabricated
// photo, the same approach already used for course cards with no
// thumbnailUrl elsewhere in the LMS.
const THUMB_PALETTE = [
  ['#2a78d6', '#1b4f9c'],
  ['#1baf7a', '#0c7a52'],
  ['#8540e0', '#5a26a3'],
  ['#eb6834', '#b84a1e'],
  ['#e87ba4', '#b84c78'],
  ['#0d9aaa', '#076873'],
];
const THUMB_ICON_RULES = [
  [/python|django|flask/i, CodeOutlined],
  [/sql|database|db\b/i, DatabaseOutlined],
  [/nlp|llm|language|transformer|agent/i, ExperimentOutlined],
  [/api|integration/i, ApiOutlined],
  [/cloud|deploy|docker|devops/i, ThunderboltOutlined],
];
function hashText(text) {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return h;
}
// Recordings are listed by batch + class date ("Sep266730PM — 21 Oct 2026")
// rather than the curriculum topic stored in className — the topic is kept
// in the database, just not shown.
function recTitle(r) {
  const date = r.date ? new Date(r.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
  return [r.batchName, date].filter(Boolean).join(' — ') || r.className || 'Recording';
}
function fileNameFor(r) {
  return `${recTitle(r).replace(/[^\w\- ]+/g, '').trim() || 'recording'}.mp4`;
}
function thumbFor(text) {
  const key = text || 'recording';
  const idx = hashText(key) % THUMB_PALETTE.length;
  const Icon = (THUMB_ICON_RULES.find(([re]) => re.test(key)) || [, FileTextOutlined])[1];
  return { colors: THUMB_PALETTE[idx], Icon };
}

export default function Recordings() {
  const admin = useSelector(selectCurrentAdmin) || {};
  const isManager = MGR.includes(admin.role);
  const navigate = useNavigate();
  // Learners in the panel get a way to report a missing / wrong recording
  // straight to Support (design L5) and a link to the study material.
  const isLearnerPanel = useLocation().pathname.startsWith('/learn');
  const reportRecording = () =>
    navigate('/learn/support', {
      state: { raise: { category: 'Recording / material', subject: 'Recording missing or wrong topic', description: 'Class date / batch:\nWhat is wrong:' } },
    });
  const canFilterStatus = isManager || LMS_TEACHER_ROLES.includes(admin.role);

  const [rows, setRows] = useState([]);
  const [recordingCourseOptions, setRecordingCourseOptions] = useState([]);
  const [recordingBatchOptions, setRecordingBatchOptions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState(null);
  const [f, setF] = useState({ status: undefined, courseTitle: '', batchName: '', student: '', from: null, to: null });
  const [playing, setPlaying] = useState(null);
  const [uploadingId, setUploadingId] = useState(null);
  const [importingId, setImportingId] = useState(null);
  const [downloadingId, setDownloadingId] = useState(null);
  const [bulkImporting, setBulkImporting] = useState(false);
  const [driveOpen, setDriveOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [lFilter, setLFilter] = useState('All');
  const [lMonth, setLMonth] = useState(''); // learner board's date dropdown — 'YYYY-MM'
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const fileInputRef = useRef(null);
  const uploadTargetRef = useRef(null);
  // The BBB playback iframe has its own tiny internal fullscreen control
  // (easy to miss, and it only fullscreens once BBB's player has finished
  // loading) — calling requestFullscreen() on the <iframe>/<video> element
  // itself instead gives one reliable, always-visible Fullscreen button,
  // and works cross-origin as long as the element carries allowFullScreen
  // (already set below), regardless of what's rendered inside it.
  const mediaRef = useRef(null);
  const [showTranscript, setShowTranscript] = useState(true);
  // learner Fullscreen → the full-window player the support side uses (2026-11-27)
  const [theater, setTheater] = useState(false);
  const theaterAt = useRef(0);
  // transcript search → "play from this moment" (PDF 2026-12-05 #26)
  const pendingSeek = useRef(0);
  const playingId = playing && playing.id;
  useEffect(() => { theaterAt.current = 0; }, [playingId]);
  // Subtitles / CC — its own switch: the Transcript panel and CC never turn
  // each other on or off (spec §7 "independent controls").
  const [ccOn, setCcOn] = useState(false);
  // 'video' = native player (CC + synced transcript), 'frame' = BBB's own
  // playback page (slides / chat as BBB shows them; no CC possible there)
  const [playerMode, setPlayerMode] = useState('video');
  const [queueOpen, setQueueOpen] = useState(false);
  const videoSrc = videoSourceFor(playing);
  const useVideo = !!(playing && videoSrc && playerMode === 'video');
  const captions = useCaptions(playing && playing.id);
  const cc = ccState(captions.info, !!videoSrc);
  useTrackMode(mediaRef, captions.src, ccOn && useVideo, setCcOn, `${playing && playing.id}:${useVideo}`);
  // 3B content progress: watch %, pauses, rewatches (learners only; the server ignores staff)
  useContentProgress({
    kind: 'recording',
    ref: playing && playing.id,
    title: playing ? [playing.className, playing.batchName].filter(Boolean).join(' · ') || 'Recording' : '',
    course: playing && playing.courseTitle,
    module: playing && playing.className,
    videoRef: mediaRef,
    enabled: !!playing,
  });
  const toggleCc = () => {
    if (!cc.ready) return message.info(cc.note);
    if (!useVideo) setPlayerMode('video'); // CC only exists in the video player
    setCcOn((v) => !v);
  };
  const captionTrack = captions.src ? (
    <track kind="captions" src={captions.src} srcLang={(captions.info && captions.info.language) || 'hi'} label={(captions.info && captions.info.languageLabel) || 'Captions'} />
  ) : null;
  // BBB player is another origin — a transcript click re-opens it at that second
  const seekFrame = (sec) => setPlaying((p) => (p ? { ...p, baseUrl: p.baseUrl || p.url, url: withStartTime(p.baseUrl || p.url, sec) } : p));
  // Video player ⇄ BBB player (2026-11-27). BBB's page is another origin, so
  // subtitles can't be drawn there — switching turns CC off (instead of it
  // looking stuck "on") and opens BBB at the moment you were watching.
  const switchPlayer = () => {
    if (playerMode === 'video') {
      const el = mediaRef.current;
      const t = el && el.tagName === 'VIDEO' ? Math.floor(el.currentTime || 0) : 0;
      if (ccOn) message.info('Subtitles show only in the Video player — the BBB player shows slides and chat.', 4);
      setCcOn(false);
      setPlaying((p) => (p ? { ...p, baseUrl: p.baseUrl || p.url, url: t > 1 ? withStartTime(p.baseUrl || p.url, t) : p.baseUrl || p.url } : p));
      setPlayerMode('frame');
    } else {
      setPlayerMode('video');
    }
  };
  const goFullscreen = () => {
    const el = mediaRef.current;
    if (!el) return;
    const req = el.requestFullscreen || el.webkitRequestFullscreen || el.msRequestFullscreen;
    if (req) req.call(el);
  };

  const fetcher = isManager ? lmsApi.adminRecordings : lmsApi.recordings;

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const res = await fetcher({
        status: f.status,
        courseTitle: f.courseTitle || undefined,
        batchName: f.batchName || undefined,
        from: f.from ? f.from.toISOString() : undefined,
        to: f.to ? f.to.toISOString() : undefined,
      });
      const nextRows = (res && res.result) || [];
      setRows(nextRows);
      setRecordingCourseOptions((current) => [...new Set([...current, ...nextRows.map((r) => r.courseTitle).filter(Boolean)])]);
      setRecordingBatchOptions((current) => [...new Set([...current, ...nextRows.map((r) => r.batchName).filter(Boolean)])]);
    } catch (e) {
      setErr('Could not load recordings.');
    } finally {
      setLoading(false);
    }
  }, [f, fetcher]);

  useEffect(() => {
    load();
  }, [load]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      [recTitle(r), r.courseTitle, r.batchName, r.teacherName].some((v) => (v || '').toLowerCase().includes(q))
    );
  }, [rows, search]);

  useEffect(() => {
    setPage(1);
  }, [search, f]);
  useEffect(() => {
    const lastPage = Math.max(1, Math.ceil(filteredRows.length / pageSize));
    setPage((current) => Math.min(current, lastPage));
  }, [filteredRows.length, pageSize]);

  const pagedRows = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, page, pageSize]);

  const playAt = async (rec, sec) => {
    const at = Math.max(0, Number(sec) || 0);
    pendingSeek.current = at;
    await play(rec);
    // no video file (BBB player page only) — open that player at the second instead
    setPlaying((p) => {
      if (!p || p.downloadUrl || !at || p.provider !== 'bigbluebutton') return p;
      pendingSeek.current = 0;
      return { ...p, baseUrl: p.baseUrl || p.url, url: withStartTime(p.baseUrl || p.url, at) };
    });
  };
  const play = async (rec) => {
    try {
      const res = await lmsApi.recordingPlay(rec.id);
      const url = res && res.result && res.result.url;
      if (url) {
        setPlayerMode('video');
        setCcOn(false);
        setPlaying({ ...rec, url, provider: res.result.provider, downloadUrl: (res.result && res.result.downloadUrl) || null });
      }
      else message.info(`Recording is ${rec.status.toLowerCase()}.`);
    } catch (e) {
      message.error('Not available.');
    }
  };

  // A pasted Google Drive/YouTube link (provider 'external') is never a raw
  // video file, so never downloadable. A BigBlueButton recording's
  // playbackUrl is its HTML "presentation" player page, not a raw file
  // either — downloadable only when the BBB server also exported a
  // video/podcast format (hasDownload, set by the backend off a separate
  // downloadUrl — see liveScope.js's listRecordings). 'mock'/Drive-import
  // rows are always downloadable once playable.
  const canDownload = (r) => r.canPlay && r.provider !== 'external' && (r.provider !== 'bigbluebutton' || r.hasDownload);
  const downloadRecording = async (rec) => {
    setDownloadingId(rec.id);
    try {
      const res = await lmsApi.recordingPlay(rec.id);
      const url = res && res.result && (res.result.downloadUrl || res.result.url);
      if (!url) {
        message.error(`Recording is ${rec.status.toLowerCase()}.`);
        return;
      }
      const a = document.createElement('a');
      a.href = url;
      a.download = fileNameFor(rec);
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (e) {
      message.error('Download failed.');
    } finally {
      setDownloadingId(null);
    }
  };
  // Manual upload only makes sense when there's no recorder doing it
  // automatically: AWAITING_UPLOAD (the mock provider's "class ended, no
  // recorder of its own" state) or FAILED (any provider, incl. BigBlueButton,
  // as a recovery fallback) or a stale AVAILABLE-with-no-video row that
  // pre-dates this flow. NOT_STARTED/RECORDING/PROCESSING mean either the
  // class hasn't happened yet or BBB is already recording/processing it —
  // showing "Upload recording" there would just be confusing.
  // An 'external' row (a pasted Drive/YouTube/etc. link) always stays
  // upload-eligible too, regardless of hasVideo — that link can go stale or
  // turn out to be unshared/unplayable, and uploading a real file straight
  // to the CRM's own storage (native <video>, no iframe/permissions
  // dependency) is the reliable fix, not re-pasting another external link.
  const canUpload = (r) =>
    (r.status === 'AWAITING_UPLOAD' || r.status === 'FAILED' || r.provider === 'external' || (r.status === 'AVAILABLE' && !r.hasVideo)) &&
    (isManager || (r.teacherName || '').toLowerCase() === (admin.name || '').toLowerCase());
  const askUpload = (rec) => {
    uploadTargetRef.current = rec;
    fileInputRef.current && fileInputRef.current.click();
  };
  const onFileChosen = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    const rec = uploadTargetRef.current;
    if (!file || !rec) return;
    setUploadingId(rec.id);
    try {
      const res = await lmsApi.recordingUpload(rec.id, file);
      if (res && res.success === false) message.error(res.message || 'Upload failed.');
      else {
        message.success((res && res.result && res.result.message) || 'Uploaded — compressing now.');
        load();
      }
    } catch (err) {
      message.error('Upload failed.');
    } finally {
      setUploadingId(null);
    }
  };
  const del = (rec) =>
    Modal.confirm({
      title: 'Delete this recording?',
      content: 'The video is removed at the provider; attendance + metadata are kept.',
      okButtonProps: { danger: true },
      onOk: async () => {
        await lmsApi.recordingDelete(rec.id);
        message.success('Recording deleted.');
        load();
      },
    });

  // Re-hosts a Drive-linked recording on the CRM's own server instead of
  // relying on Drive's /preview iframe (the "No preview available" failure
  // mode — depends on the viewer's own Google session/cookies, not actually
  // fixable from the sharing dialog alone). Background job on the backend;
  // this just kicks it off and lets the status column reflect PROCESSING.
  const importFromDrive = async (rec) => {
    setImportingId(rec.id);
    try {
      const res = await lmsApi.recordingImportDrive(rec.id);
      if (res && res.success === false) message.error(res.message || 'Import failed.');
      else {
        message.success((res && res.result && res.result.message) || 'Importing from Google Drive…');
        load();
      }
    } catch (e) {
      message.error('Import failed.');
    } finally {
      setImportingId(null);
    }
  };

  const canImportFromDrive = (r) => r.provider === 'external' && r.status !== 'PROCESSING';

  // Confirm modal for "Import all from Drive" — lists the linked classes it
  // will pull in before anything starts.
  const [importAllTargets, setImportAllTargets] = useState(null);
  const importAllFromDrive = () => {
    const targets = rows.filter(canImportFromDrive);
    if (!targets.length) return message.info('Nothing to import — no Drive-linked recordings here.');
    setImportAllTargets(targets);
  };
  const runImportAll = async () => {
    const targets = importAllTargets || [];
    setBulkImporting(true);
    let ok = 0;
    for (const r of targets) {
      try {
        await lmsApi.recordingImportDrive(r.id);
        ok += 1;
      } catch (e) {
        // keep going — report the tally at the end, per-row status still shows FAILED for any that don't make it
      }
    }
    setBulkImporting(false);
    setImportAllTargets(null);
    message.success(`Started import for ${ok} of ${targets.length} recordings — watch the Status column.`);
    load();
  };

  // Backfill old recordings (Google Drive, etc.) a whole batch at a time —
  // paste "YYYY-MM-DD, <link>" one per line, each matched to that batch's
  // class scheduled on that date.
  const [bulkOpen, setBulkOpen] = useState(false);
  const [batchOptions, setBatchOptions] = useState([]);
  const [bulkBatchId, setBulkBatchId] = useState(null);
  const [bulkText, setBulkText] = useState('');
  const [bulkSaving, setBulkSaving] = useState(false);
  const [bulkResults, setBulkResults] = useState(null);

  const openBulk = async () => {
    setBulkResults(null);
    setBulkText('');
    setBulkOpen(true);
    try {
      const res = await request.list({ entity: 'batch', options: { items: 500, sortBy: 'name', sortValue: 1 } });
      setBatchOptions(((res && res.result) || []).map((b) => ({ value: b._id, label: b.name })));
    } catch (e) {
      message.error('Could not load batches.');
    }
  };
  const parseBulkLines = () =>
    bulkText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const idx = line.indexOf(',');
        if (idx === -1) return { date: '', url: '', raw: line };
        return { date: line.slice(0, idx).trim(), url: line.slice(idx + 1).trim(), raw: line };
      });
  const bulkLines = parseBulkLines();
  const lineOk = (l) => /^\d{4}-\d{2}-\d{2}$/.test(l.date) && /^https?:\/\//i.test(l.url);
  const bulkBad = bulkLines.filter((l) => !lineOk(l)).length;
  const submitBulk = async () => {
    if (!bulkBatchId) return message.warning('Pick a batch first.');
    const all = parseBulkLines();
    const links = all.filter(lineOk);
    if (!links.length) return message.warning('Paste at least one "YYYY-MM-DD, link" line.');
    const badResults = all
      .filter((l) => !lineOk(l))
      .map((l) => ({ date: l.date || l.raw, ok: false, message: 'Not sent — write it as YYYY-MM-DD, link' }));
    setBulkSaving(true);
    try {
      const res = await lmsApi.batchBulkAttachRecordingLinks(bulkBatchId, links);
      const results = [...((res && res.result && res.result.results) || []), ...badResults];
      setBulkResults(results);
      const okCount = results.filter((r) => r.ok).length;
      if (okCount) load();
      message[okCount === results.length ? 'success' : 'warning'](`${okCount} of ${results.length} attached.`);
    } catch (e) {
      message.error('Bulk attach failed.');
    } finally {
      setBulkSaving(false);
    }
  };

  // Manager-only extra actions, tucked behind the row's "⋮" button — Watch
  // stays the one always-visible primary action for everyone.
  const extraActionsFor = (r) => {
    const items = [];
    if (isManager && canDownload(r)) {
      items.push({ key: 'download', icon: <DownloadOutlined />, label: downloadingId === r.id ? 'Downloading…' : 'Download', disabled: downloadingId === r.id, onClick: () => downloadRecording(r) });
    }
    if (canUpload(r)) {
      items.push({ key: 'upload', icon: <UploadOutlined />, label: uploadingId === r.id ? 'Uploading…' : 'Upload recording', disabled: uploadingId === r.id, onClick: () => askUpload(r) });
    }
    if (isManager && canImportFromDrive(r)) {
      items.push({ key: 'import', icon: <ExportOutlined />, label: importingId === r.id ? 'Importing…' : 'Import from Drive', disabled: importingId === r.id, onClick: () => importFromDrive(r) });
    }
    if (isManager && r.status !== 'DELETED') {
      items.push({ key: 'delete', icon: <DeleteOutlined />, label: 'Delete', danger: true, onClick: () => del(r) });
    }
    return items;
  };

  // ── learner view — design board L5: filters, recordings table | player card ──
  if (isLearnerPanel && !isManager) {
    const L_STATUS = {
      AVAILABLE: ['hai', 'Ready'],
      PROCESSING: ['naya', 'Processing'],
      RECORDING: ['naya', 'Recording'],
      NOT_STARTED: ['gray', 'Queued'],
      AWAITING_UPLOAD: ['gray', 'Queued'],
      FAILED: ['red', 'Failed'],
      DELETED: ['adh', 'Unavailable'],
    };
    const bucket = (r) => (r.status === 'AVAILABLE' ? 'Ready' : ['FAILED', 'DELETED'].includes(r.status) ? 'Problem' : 'In progress');
    const monthKey = (v) => (v ? `${new Date(v).getFullYear()}-${String(new Date(v).getMonth() + 1).padStart(2, '0')}` : '');
    const months = [...new Set(filteredRows.map((r) => monthKey(r.date)).filter(Boolean))].sort().reverse();
    const monthName = (k) => new Date(`${k}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
    const shown = filteredRows.filter((r) => (lFilter === 'All' || bucket(r) === lFilter) && (!lMonth || monthKey(r.date) === lMonth));
    const ccNote = (r) =>
      (r.status === 'AVAILABLE' && { done: 'Transcript ready', processing: 'transcript being written', queued: 'transcript tonight' }[r.transcript]) ||
      ({
        AVAILABLE: 'transcript soon',
        PROCESSING: 'after processing',
        RECORDING: 'after the class',
        NOT_STARTED: 'after the class',
        AWAITING_UPLOAD: 'upload pending',
        FAILED: 'the team is checking it',
        DELETED: 'recording not available',
      })[r.status] || '—';
    const isFrame = !!playing && !useVideo;
    const readyN = filteredRows.filter((r) => r.status === 'AVAILABLE').length;
    const probN = filteredRows.filter((r) => ['FAILED', 'DELETED'].includes(r.status)).length;
    // Fullscreen = the same full-window player + transcript the support side
    // gets (2026-11-27). The small inline player unmounts while it's open, so
    // mediaRef points at the big one; the watch position carries over.
    const openTheater = () => {
      const el = mediaRef.current;
      theaterAt.current = el && typeof el.currentTime === 'number' ? el.currentTime : 0;
      setTheater(true);
    };
    const closeTheater = () => {
      const el = mediaRef.current;
      theaterAt.current = el && typeof el.currentTime === 'number' ? el.currentTime : 0;
      setTheater(false);
    };
    const resumeAt = (e) => {
      const at = pendingSeek.current || theaterAt.current;
      pendingSeek.current = 0;
      if (at) {
        try { e.currentTarget.currentTime = at; } catch (x) { /* not seekable yet */ }
      }
    };
    const player = (big) => (playing && playing.url ? (
      isFrame ? (
        <iframe ref={mediaRef} title="recording" src={playing.url} style={{ width: '100%', height: '100%', border: 0, display: 'block' }} allowFullScreen />
      ) : (
        <video key={`${videoSrc}:${big}`} ref={mediaRef} className="rec-video" controls autoPlay={big} preload="metadata" src={videoSrc} onLoadedMetadata={resumeAt} controlsList="nodownload" onContextMenu={(e) => e.preventDefault()} style={big ? { maxWidth: '100%', maxHeight: '100%', background: '#000' } : { width: '100%', height: '100%', background: '#000' }}>
          {captionTrack}
        </video>
      )
    ) : null);

    return (
      <div className="ld-page rcl">
        <div className="rcl-hero">
          <div className="rcl-hero-l">
            <span className="rcl-hero-ic"><PlaySquareOutlined /></span>
            <div>
              <span className="rcl-kicker">Your batch · class recordings</span>
              <h1>Recordings &amp; study material</h1>
              <p>Only your batch&apos;s recordings · a recording shows Ready once its playback has been checked.</p>
            </div>
          </div>
          <div className="rcl-hero-stats">
            <span><b>{readyN}</b><small>ready to watch</small></span>
            <span><b>{filteredRows.length - readyN - probN}</b><small>in progress</small></span>
          </div>
        </div>

        <TranscriptSearch onPlayAt={playAt} />

        <div className="rcl-filters">
          <Input allowClear prefix={<SearchOutlined />} placeholder="Search topic or batch…" aria-label="Search recordings" value={search} onChange={(e) => setSearch(e.target.value)} style={{ width: 240 }} />
          <select className="ld-inp" aria-label="Module" value={f.courseTitle} onChange={(e) => setF((x) => ({ ...x, courseTitle: e.target.value }))}>
            <option value="">All modules</option>
            {recordingCourseOptions.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select className="ld-inp" aria-label="Date" value={lMonth} onChange={(e) => setLMonth(e.target.value)}>
            <option value="">All dates</option>
            {months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
          </select>
          {recordingBatchOptions.length > 1 && (
            <select className="ld-inp" aria-label="Batch" value={f.batchName} onChange={(e) => setF((x) => ({ ...x, batchName: e.target.value }))}>
              <option value="">All batches</option>
              {recordingBatchOptions.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          )}
          <span className="rcl-pills">
            {['All', 'Ready', 'In progress'].map((l) => (
              <button key={l} type="button" className={`rcl-pill${lFilter === l ? ' on' : ''}`} onClick={() => setLFilter(l)}>{l}</button>
            ))}
          </span>
        </div>

        <div className="rcl-grid">
          <section className="rcl-card rcl-list" aria-label="Recordings">
            {err && <div className="ld-warn">{err}</div>}
            <div className="rcl-tr rcl-th"><span>Session</span><span>Topic</span><span>Duration</span><span>Status</span><span>Transcript</span></div>
            <div className="rcl-rows">
              {!loading && shown.length === 0 && <div className="rcl-empty"><PlaySquareOutlined /> No recordings here.</div>}
              {shown.map((r) => {
                const st = L_STATUS[r.status] || ['gray', r.status];
                const on = playing && playing.id === r.id;
                return (
                  <div key={r.id} role="button" tabIndex={r.canPlay ? 0 : -1} className={`rcl-tr${on ? ' on' : ''}${r.canPlay ? '' : ' na'}`} onClick={() => r.canPlay && play(r)} onKeyDown={(e) => { if (e.key === 'Enter' && r.canPlay) play(r); }}>
                    <span className="rcl-ses">
                      <span className="rcl-play">{on ? <SoundOutlined /> : <CaretRightOutlined />}</span>
                      <span><b>{r.sessionIndex ? `S${r.sessionIndex}` : r.batchName || '—'}</b><small>{r.date ? new Date(r.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : '—'}</small></span>
                    </span>
                    <span className="rcl-topic" title={r.className || r.courseTitle}>{r.className || r.courseTitle || '—'}</span>
                    <span className="rcl-dur"><ClockCircleOutlined /> {fmtDuration(r.durationMin)}</span>
                    <span><span className={`ld-chip ${st[0]}`}>{st[1]}</span></span>
                    <span className="rcl-cc">{ccNote(r)}</span>
                  </div>
                );
              })}
            </div>
            <div className="rcl-foot">Recording missing or the wrong topic? <button type="button" className="ld-link" onClick={reportRecording}>Report it</button> — a task goes to the content owner.</div>
          </section>

          <section className="rcl-card rcl-player" aria-label="Player">
            <div className="rcl-screen">
              {!theater && player(false)}
              {theater && <span className="rcl-screen-note"><FullscreenOutlined /> Playing in full screen</span>}
              {!playing && <span className="rcl-screen-note"><PlaySquareOutlined /> Click a Ready recording — it plays right here</span>}
            </div>
            <b className="rcl-title">{playing ? recTitle(playing) : 'No recording selected'}</b>
            {playing && (
              <div className="rec-ctrls rcl-ctrls" role="toolbar" aria-label="Player options">
                <button type="button" className="rec-ctrl rcl-full" onClick={openTheater}>
                  <FullscreenOutlined aria-hidden="true" /> Fullscreen
                </button>
                <button type="button" className={`rec-ctrl${showTranscript ? ' on' : ''}`} aria-pressed={showTranscript} onClick={() => setShowTranscript((v) => !v)}>
                  <FileTextOutlined aria-hidden="true" /> Transcript
                </button>
                <Tooltip title={cc.note}>
                  <button type="button" className={`rec-ctrl${ccOn && useVideo ? ' on' : ''}${cc.ready ? '' : ' off'}`} aria-pressed={ccOn && useVideo} aria-disabled={!cc.ready} aria-label={`Subtitles / CC — ${cc.note}`} onClick={toggleCc}>
                    <span className="rec-cc" aria-hidden="true">CC</span> Subtitles
                  </button>
                </Tooltip>
                {playing.provider === 'bigbluebutton' && videoSrc && (
                  <button type="button" className="rec-ctrl" onClick={switchPlayer} title={useVideo ? 'BBB player: slides and chat the way BBB shows them (no subtitles there)' : 'Back to the video player with subtitles'}>
                    {useVideo ? 'BBB player' : 'Video player'}
                  </button>
                )}
              </div>
            )}
            {playing && !showTranscript && !cc.ready && captions.info && ['PENDING', 'PROCESSING'].includes(captions.info.status) && (
              <div className="rec-prep" role="status">Transcript and subtitles are being prepared — the video plays normally meanwhile.</div>
            )}
            {playing && showTranscript && !theater && (
              <TranscriptPanel
                rec={playing}
                mediaRef={mediaRef}
                isFrame={isFrame}
                playerKey={`${playing.id}:${useVideo}`}
                onSeekFrame={seekFrame}
                style={{ height: 320, borderTop: '1px solid #e2e8f0', paddingTop: 10 }}
              />
            )}
            <button type="button" className="rcl-mat" onClick={() => navigate('/learn/material')}><BookOutlined /> Study material for your batch <RightOutlined /></button>
          </section>
        </div>

        <Modal
          open={theater && !!playing}
          footer={null}
          closable={false}
          width="100vw"
          style={{ top: 0, margin: 0, maxWidth: 'none', paddingBottom: 0 }}
          className="lms-recording-player-modal"
          styles={{ body: { padding: 0, background: '#000' } }}
          onCancel={closeTheater}
          destroyOnClose
          title={
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <span style={{ overflow: 'hidden', minWidth: 0, display: 'block', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }} title={playing ? recTitle(playing) : ''}>{playing ? recTitle(playing) : ''}</span>
              <Space size={8} wrap style={{ flexShrink: 1, justifyContent: 'flex-end' }}>
                <Button size="small" icon={<FullscreenOutlined />} onClick={goFullscreen}>Full screen</Button>
                {playing && playing.provider !== 'external' && (
                  <Button size="small" icon={<FileTextOutlined />} type={showTranscript ? 'primary' : 'default'} aria-pressed={showTranscript} onClick={() => setShowTranscript((v) => !v)}>Transcript</Button>
                )}
                {playing && playing.provider !== 'external' && (
                  <Tooltip title={cc.note}>
                    <Button size="small" type={ccOn && useVideo ? 'primary' : 'default'} aria-pressed={ccOn && useVideo} className={cc.ready ? '' : 'rec-btn-off'} onClick={toggleCc}><span className="rec-cc" aria-hidden="true">CC</span>&nbsp;Subtitles</Button>
                  </Tooltip>
                )}
                {playing && playing.provider === 'bigbluebutton' && videoSrc && (
                  <Button size="small" onClick={switchPlayer}>{useVideo ? 'BBB player' : 'Video player'}</Button>
                )}
                <Button size="small" onClick={closeTheater}>Close</Button>
              </Space>
            </div>
          }
        >
          {playing && playing.url && (
            <div className="rec-stage" style={{ display: 'flex', width: '100%', height: '100%', minHeight: 0 }}>
              <div className="rec-stage-media" style={{ flex: 1, minWidth: 0, height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {player(true)}
              </div>
              {showTranscript && playing.provider !== 'external' && (
                <TranscriptPanel
                  dark
                  rec={playing}
                  mediaRef={mediaRef}
                  isFrame={isFrame}
                  playerKey={`${playing.id}:${useVideo}:big`}
                  onSeekFrame={seekFrame}
                  className="rec-stage-tp"
                  style={{ width: 400, maxWidth: '42vw', flexShrink: 0, height: '100%', borderLeft: '1px solid rgba(255,255,255,0.08)' }}
                />
              )}
            </div>
          )}
        </Modal>
      </div>
    );
  }

  const totalBytes = fmtBytes;

  return (
    <div className="recordings-page">
      <div className="recordings-container">
        <div className="recordings-header">
          <div className="recordings-title-area">
            <div className="recordings-icon">
              <PlaySquareOutlined />
            </div>
            <div>
              <h1>Recordings</h1>
              <p>{isManager ? 'All class recordings.' : 'Recordings for your classes / enrolled internships.'}</p>
            </div>
          </div>

          <div className="recordings-header-actions">
            {isManager && (
              <button type="button" className="refresh-btn rec-drive-btn" onClick={() => setDriveOpen(true)}>
                <CloudDownloadOutlined /> Import Drive folder
              </button>
            )}
            {isManager && (
              <button type="button" className="refresh-btn" onClick={openBulk}>
                <LinkOutlined /> Bulk attach links
              </button>
            )}
            {isManager && (
              <button type="button" className="refresh-btn" disabled={bulkImporting} onClick={importAllFromDrive}>
                <ExportOutlined /> Import all from Drive
              </button>
            )}
            {isManager && (
              <button type="button" className="refresh-btn" onClick={() => setQueueOpen(true)}>
                <FileTextOutlined /> Transcripts &amp; CC
              </button>
            )}
            <button type="button" className="refresh-btn" onClick={load}>
              <ReloadOutlined /> Refresh
            </button>
          </div>
        </div>

        {isManager && (
          <Modal open={queueOpen} onCancel={() => setQueueOpen(false)} footer={null} width={720} title={null} destroyOnClose>
            <TranscriptQueueCard />
          </Modal>
        )}

        <input ref={fileInputRef} type="file" accept="video/*" style={{ display: 'none' }} onChange={onFileChosen} />
        {isManager && <DriveImportModal open={driveOpen} onClose={() => setDriveOpen(false)} onImported={load} />}

        {err && <Alert type="error" showIcon message={err} style={{ marginTop: 16 }} />}

        <div style={{ marginTop: 14 }}><TranscriptSearch onPlayAt={playAt} /></div>

        <div className="recording-filters">
          <div className="rec-search-box">
            <SearchOutlined />
            <input
              placeholder="Search by internship, batch or project manager..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Select
            className="rec-filter-box"
            allowClear placeholder="Internship" style={{ width: 200 }} value={f.courseTitle || undefined}
            onChange={(v) => setF((x) => ({ ...x, courseTitle: v || '' }))}
            options={recordingCourseOptions.map((c) => ({ value: c, label: c }))}
          />
          <Select
            className="rec-filter-box"
            allowClear placeholder="Batch" style={{ width: 180 }} value={f.batchName || undefined}
            onChange={(v) => setF((x) => ({ ...x, batchName: v || '' }))}
            options={recordingBatchOptions.map((c) => ({ value: c, label: c }))}
          />
          {canFilterStatus && (
            <Select
              className="rec-filter-box"
              allowClear placeholder="Status" style={{ width: 160 }} value={f.status}
              onChange={(v) => setF((x) => ({ ...x, status: v }))}
              options={['AVAILABLE', 'AWAITING_UPLOAD', 'PROCESSING', 'RECORDING', 'FAILED', 'DELETED'].map((s) => ({ value: s, label: STATUS_LABEL[s] || s }))}
            />
          )}
          <DatePicker.RangePicker
            className="rec-daterange"
            value={f.from || f.to ? [f.from, f.to] : null}
            onChange={(v) => setF((x) => ({ ...x, from: v && v[0], to: v && v[1] }))}
          />
        </div>

        {isLearnerPanel && (
          <div className="rec-learner-note">
            Recording missing or wrong topic?{' '}
            <button type="button" onClick={reportRecording}>
              Report it
            </button>{' '}
            · Notes and PDFs:{' '}
            <button type="button" onClick={() => navigate('/learn/material')}>
              Study material
            </button>
          </div>
        )}

        <div className="recordings-table-wrapper">
          <table className="recordings-table">
            <thead>
              <tr>
                <th>CLASS</th>
                <th>PROJECT MANAGER</th>
                <th>DATE</th>
                <th>DURATION</th>
                <th>SIZE</th>
                <th>STATUS</th>
                {isManager && <th>VIEWS</th>}
                <th>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {!loading && pagedRows.length === 0 && (
                <tr className="rec-empty-row">
                  <td colSpan={isManager ? 8 : 7}>No recordings.</td>
                </tr>
              )}
              {pagedRows.map((r) => {
                const thumb = thumbFor(r.className || r.courseTitle);
                const extras = extraActionsFor(r);
                return (
                  <tr key={r.id}>
                    <td className="class-column">
                      <div className="rec-row-flex">
                        <div
                          className="rec-thumb"
                          style={{ background: `linear-gradient(135deg, ${thumb.colors[0]}, ${thumb.colors[1]})` }}
                        >
                          <thumb.Icon />
                          <span className="rec-thumb-play"><PlayCircleOutlined /></span>
                          {r.status !== 'AWAITING_UPLOAD' && r.durationMin > 0 && (
                            <span className="rec-thumb-duration">{fmtDuration(r.durationMin)}</span>
                          )}
                        </div>
                        <div>
                          <div className="class-title">{recTitle(r)}</div>
                          {/* curriculum topic of that class (className), course as fallback */}
                          <div className="class-subtitle" title={r.courseTitle}>{r.className || r.courseTitle}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="rec-instructor">
                        <UserOutlined /> {r.teacherName || '—'}
                      </div>
                    </td>
                    <td>{r.date ? new Date(r.date).toLocaleDateString() : '—'}</td>
                    <td>
                      {r.status === 'AWAITING_UPLOAD' || !r.durationMin ? (
                        '—'
                      ) : (
                        <div className="duration-cell">
                          <ClockCircleOutlined /> {fmtDuration(r.durationMin)}
                        </div>
                      )}
                    </td>
                    <td>{totalBytes(r.sizeBytes)}</td>
                    <td>
                      <span className={`rec-status st-${(r.status || '').toLowerCase()}`}>{STATUS_LABEL[r.status] || r.status}</span>
                    </td>
                    {isManager && (
                      <td>
                        <Tooltip
                          title={
                            r.viewerNames && r.viewerNames.length ? (
                              <div>
                                {r.viewerNames.map((n, i) => (
                                  <div key={i}>{n}</div>
                                ))}
                              </div>
                            ) : (
                              'No one yet'
                            )
                          }
                        >
                          <span className="rec-views">{r.views || 0}</span>
                        </Tooltip>
                      </td>
                    )}
                    <td>
                      <div className="rec-actions-cell">
                        <button type="button" className="recording-watch-btn" disabled={!r.canPlay} onClick={() => play(r)}>
                          {r.canPlay ? <><PlayCircleOutlined /> Watch</> : <><LockOutlined /> Locked</>}
                        </button>
                        {extras.length > 0 && (
                          <Dropdown menu={{ items: extras }} trigger={['click']} placement="bottomRight">
                            <button type="button" className="rec-kebab" onClick={(e) => e.stopPropagation()}>
                              <MoreOutlined />
                            </button>
                          </Dropdown>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="recordings-pagination">
          <span className="recordings-pagination-count">
            {filteredRows.length === 0 ? 'No recordings' : `Showing ${(page - 1) * pageSize + 1}-${Math.min(page * pageSize, filteredRows.length)} of ${filteredRows.length} recordings`}
          </span>
          <Pagination
            current={page}
            pageSize={pageSize}
            total={filteredRows.length}
            showSizeChanger
            pageSizeOptions={['20', '50', '100', '200']}
            onChange={(p, ps) => { setPage(p); setPageSize(ps); }}
          />
        </div>
      </div>

      <Modal
        open={!!playing}
        footer={null}
        closable={false}
        width="100vw"
        style={{ top: 0, margin: 0, maxWidth: 'none', paddingBottom: 0 }}
        className="lms-recording-player-modal"
        styles={{ body: { padding: 0, background: '#000' } }}
        onCancel={() => setPlaying(null)}
        destroyOnClose
        title={
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <span style={{ overflow: 'hidden', minWidth: 0 }}>
              <span
                style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }}
                title={playing ? recTitle(playing) : ''}
              >
                {playing ? recTitle(playing) : ''}
              </span>
              {playing && (
                <span style={{ fontSize: 12, fontWeight: 400, opacity: 0.75 }}>
                  {fmtBytes(playing.sizeBytes)}
                  {isManager ? ` · ${playing.views || 0} view${playing.views === 1 ? '' : 's'}` : ''}
                </span>
              )}
            </span>
            <Space size={8} wrap style={{ flexShrink: 1, justifyContent: "flex-end" }}>
              {playing && playing.url && (
                <>
                  <Tooltip title="Fullscreen">
                    <Button size="small" icon={<FullscreenOutlined />} onClick={goFullscreen}>Fullscreen</Button>
                  </Tooltip>
                  <Tooltip title="Open in a new browser tab">
                    <a href={playing.url} target="_blank" rel="noopener">
                      <Button size="small" icon={<ExportOutlined />}>Open in new tab</Button>
                    </a>
                  </Tooltip>
                  {isManager && canDownload(playing) && (
                    <Tooltip title="Download this recording">
                      <a href={playing.downloadUrl || playing.url} download={fileNameFor(playing)} rel="noopener">
                        <Button size="small" icon={<DownloadOutlined />}>Download</Button>
                      </a>
                    </Tooltip>
                  )}
                </>
              )}
              {playing && playing.url && playing.provider !== 'external' && (
                <Button size="small" icon={<FileTextOutlined />} type={showTranscript ? 'primary' : 'default'} aria-pressed={showTranscript} onClick={() => setShowTranscript((v) => !v)}>
                  Transcript
                </Button>
              )}
              {playing && playing.url && playing.provider !== 'external' && (
                <Tooltip title={cc.note}>
                  <Button size="small" type={ccOn && useVideo ? 'primary' : 'default'} aria-pressed={ccOn && useVideo} aria-label={`Subtitles / CC — ${cc.note}`} className={cc.ready ? '' : 'rec-btn-off'} onClick={toggleCc}>
                    <span className="rec-cc" aria-hidden="true">CC</span>&nbsp;Subtitles
                  </Button>
                </Tooltip>
              )}
              {playing && playing.provider === 'bigbluebutton' && videoSrc && (
                <Tooltip title={useVideo ? 'BBB player: slides and chat the way BBB shows them (no subtitles there)' : 'Back to the video player with subtitles'}>
                  <Button size="small" onClick={switchPlayer}>
                    {useVideo ? 'BBB player' : 'Video player'}
                  </Button>
                </Tooltip>
              )}
              <Button size="small" onClick={() => setPlaying(null)}>Close</Button>
            </Space>
          </div>
        }
      >
        {playing && playing.url ? (
          // BBB's playback page and an 'external' link (Google Drive's
          // /preview, YouTube, etc. — see liveScope.js's
          // normalizeExternalRecordingUrl) are HTML pages, not raw video
          // streams, so they need an <iframe>; only our own hosted uploads
          // (provider 'mock'/'jitsi', a direct .mp4 file) play in <video>.
          // Synced transcript on the right (TranscriptPanel), toggled by the
          // header's "Transcript" button.
          // A BBB class with its full-class video file plays in <video> too
          // (same timeline as the transcript → Subtitles / CC + live line
          // highlight); "BBB player" switches to BBB's own page.
          <div className="rec-stage" style={{ display: 'flex', width: '100%', height: '100%', minHeight: 0 }}>
            <div className="rec-stage-media" style={{ flex: 1, minWidth: 0, height: '100%' }}>
              {!useVideo ? (
                <iframe
                  key={playing.url}
                  ref={mediaRef}
                  title="recording"
                  src={playing.url}
                  style={{ width: '100%', height: '100%', border: 0, display: 'block' }}
                  allowFullScreen
                />
              ) : (
                <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <video
                    key={videoSrc}
                    ref={mediaRef}
                    className="rec-video"
                    controls
                    autoPlay
                    preload="metadata"
                    src={videoSrc}
                    onLoadedMetadata={(e) => {
                      // transcript search → play from that moment
                      if (pendingSeek.current) {
                        try { e.currentTarget.currentTime = pendingSeek.current; } catch (x) { /* not seekable yet */ }
                        pendingSeek.current = 0;
                      }
                    }}
                    style={{ maxWidth: '100%', maxHeight: '100%', background: '#000' }}
                    allowFullScreen
                  >
                    {captionTrack}
                  </video>
                </div>
              )}
            </div>
            {showTranscript && playing.provider !== 'external' && (
              <TranscriptPanel
                dark
                rec={playing}
                mediaRef={mediaRef}
                isFrame={!useVideo}
                playerKey={`${playing.id}:${useVideo}`}
                onSeekFrame={seekFrame}
                className="rec-stage-tp"
                style={{ width: 400, maxWidth: '42vw', flexShrink: 0, height: '100%', borderLeft: '1px solid rgba(255,255,255,0.08)' }}
              />
            )}
          </div>
        ) : (
          <p style={{ color: '#fff', padding: 24, margin: 0 }}>No playback URL yet.</p>
        )}
      </Modal>

      <Modal open={bulkOpen} onCancel={() => setBulkOpen(false)} footer={null} width={680} className="di-modal" title={null} destroyOnClose>
        <div className="di-head">
          <div className="di-head-ic"><LinkOutlined /></div>
          <div>
            <h3>Bulk attach recording links</h3>
            <p>Paste one class per line as a date and a link. Each date goes to the batch's class on that day.</p>
          </div>
        </div>

        <div className="di-step">
          <div className="di-step-no">1</div>
          <div className="di-step-body">
            <div className="di-step-title">Batch</div>
            <Select
              style={{ width: '100%' }}
              placeholder="Pick a batch"
              showSearch
              optionFilterProp="label"
              value={bulkBatchId}
              onChange={setBulkBatchId}
              options={batchOptions}
            />
          </div>
        </div>

        <div className="di-step di-step-last">
          <div className="di-step-no">2</div>
          <div className="di-step-body">
            <div className="di-results-head">
              <div className="di-step-title">Links</div>
              {bulkLines.length > 0 && (
                <div className="di-chips">
                  <span className="di-chip di-blue">{bulkLines.length - bulkBad} ready</span>
                  {bulkBad > 0 && <span className="di-chip di-red">{bulkBad} need fixing</span>}
                </div>
              )}
            </div>
            <Input.TextArea
              className="rb-text"
              rows={8}
              placeholder={'2026-07-01, https://drive.google.com/file/d/abc123/view\n2026-07-02, https://drive.google.com/file/d/def456/view'}
              value={bulkText}
              onChange={(e) => {
                setBulkText(e.target.value);
                setBulkResults(null);
              }}
            />
            <div className="rb-format">
              Format: <code>YYYY-MM-DD, link</code> — a date with no class in this batch is listed below, not skipped silently.
            </div>

            {bulkResults && (
              <div className="rb-results">
                {bulkResults.map((r, i) => (
                  <div key={i} className={`rb-result ${r.ok ? 'ok' : 'bad'}`}>
                    {r.ok ? <CheckCircleOutlined /> : <CloseCircleOutlined />}
                    <span className="rb-result-date">{r.date || '(blank)'}</span>
                    <span className="rb-result-msg">{r.ok ? 'Attached' : r.message}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="di-foot">
              <Button onClick={() => setBulkOpen(false)}>{bulkResults ? 'Close' : 'Cancel'}</Button>
              <Button type="primary" icon={<LinkOutlined />} loading={bulkSaving} disabled={!bulkBatchId || !bulkLines.length} onClick={submitBulk}>
                Attach {bulkLines.length ? bulkLines.length - bulkBad : ''} link{bulkLines.length - bulkBad === 1 ? '' : 's'}
              </Button>
            </div>
          </div>
        </div>
      </Modal>

      <Modal open={!!importAllTargets} onCancel={() => !bulkImporting && setImportAllTargets(null)} footer={null} width={560} className="di-modal" title={null}>
        <div className="di-head">
          <div className="di-head-ic"><ExportOutlined /></div>
          <div>
            <h3>Import {importAllTargets ? importAllTargets.length : 0} recording{importAllTargets && importAllTargets.length === 1 ? '' : 's'} from Google Drive?</h3>
            <p>These classes only have a Drive link. The server downloads each video and hosts it here, so it plays without Drive.</p>
          </div>
        </div>
        <div className="ri-list">
          {(importAllTargets || []).map((r) => (
            <div key={r.id} className="ri-item">
              <span className="ri-date">{r.date ? new Date(r.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : '—'}</span>
              <span className="ri-name" title={r.className}>{r.className}</span>
              <span className="ri-batch">{r.batchName}</span>
            </div>
          ))}
        </div>
        <ul className="ri-notes">
          <li>One video at a time, in the background — a lot of classes can take a while.</li>
          <li>Each row shows <b>Processing</b>, then <b>Available</b>. You can keep working.</li>
        </ul>
        <div className="di-foot">
          <span />
          <Space>
            <Button onClick={() => setImportAllTargets(null)} disabled={bulkImporting}>Cancel</Button>
            <Button type="primary" icon={<ExportOutlined />} loading={bulkImporting} onClick={runImportAll}>
              Import {importAllTargets ? importAllTargets.length : ''}
            </Button>
          </Space>
        </div>
      </Modal>
    </div>
  );
}
