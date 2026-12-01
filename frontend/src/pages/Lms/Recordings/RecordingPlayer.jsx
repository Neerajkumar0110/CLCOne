import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { message, Tooltip } from 'antd';
import {
  CloseOutlined,
  DownloadOutlined,
  ExportOutlined,
  FileTextOutlined,
  FullscreenExitOutlined,
  FullscreenOutlined,
  LeftOutlined,
} from '@ant-design/icons';
import TranscriptPanel, { useTranscript, withStartTime } from './TranscriptPanel';
import { fmtBytes, fmtDuration, recTitle } from './utils';
import './player.css';

const PROVIDER_LABEL = {
  bigbluebutton: 'BigBlueButton',
  external: 'External link',
  jitsi: 'Jitsi',
  mock: 'Career Lab',
};

// Cinema-style recording player. Rendered in a portal at document.body so
// page transforms / cards can never clip it. Fullscreen targets the whole
// shell (header + video + transcript), not just the <video>, which is why the
// old button looked broken: the browser fullscreened a 210px-tall element.
export default function RecordingPlayer({ rec, onClose, canDownload = false, onDownload }) {
  const shellRef = useRef(null);
  const mediaRef = useRef(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [showTranscript, setShowTranscript] = useState(() => (typeof window === 'undefined' ? true : window.innerWidth > 1100));
  const [captionsOn, setCaptionsOn] = useState(true);
  const [captionIndex, setCaptionIndex] = useState(-1);
  const [url, setUrl] = useState(rec && rec.url);
  const transcript = useTranscript(rec && rec.id);

  const isFrame = rec && (rec.provider === 'bigbluebutton' || rec.provider === 'external');
  const segs = useMemo(() => (transcript.data && transcript.data.segments) || [], [transcript.data]);
  const hasCaptions = !isFrame && segs.length > 0;
  const title = rec ? recTitle(rec) : 'Recording';
  const provider = (rec && PROVIDER_LABEL[rec.provider]) || 'Recording';
  const date = rec && rec.date ? new Date(rec.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '';

  useEffect(() => {
    setUrl(rec && rec.url);
  }, [rec]);

  // Lock page scroll while the player is open.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  // Track native fullscreen (Esc / browser UI also changes it).
  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === shellRef.current);
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('webkitfullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      document.removeEventListener('webkitfullscreenchange', onChange);
    };
  }, []);

  const close = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    onClose && onClose();
  }, [onClose]);

  const toggleFullscreen = useCallback(async () => {
    const el = shellRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        const request = el.requestFullscreen || el.webkitRequestFullscreen || el.msRequestFullscreen;
        if (!request) throw new Error('unsupported');
        await request.call(el);
      }
    } catch (e) {
      // The shell already fills the viewport; if the browser blocks the API
      // (permissions / iframe) the player stays in its large theatre layout.
      message.info('Fullscreen is blocked by this browser — the player is already maximised.');
    }
  }, []);

  // Synced captions from the transcript for native (CRM-hosted) videos.
  useEffect(() => {
    if (isFrame || !segs.length) {
      setCaptionIndex(-1);
      return undefined;
    }
    const el = mediaRef.current;
    if (!el || el.tagName !== 'VIDEO') return undefined;
    const onTime = () => {
      const ms = el.currentTime * 1000;
      let lo = 0;
      let hi = segs.length - 1;
      let hit = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (segs[mid].s <= ms) {
          hit = mid;
          lo = mid + 1;
        } else hi = mid - 1;
      }
      setCaptionIndex(hit);
    };
    onTime();
    el.addEventListener('timeupdate', onTime);
    el.addEventListener('seeked', onTime);
    return () => {
      el.removeEventListener('timeupdate', onTime);
      el.removeEventListener('seeked', onTime);
    };
  }, [isFrame, segs, url]);

  const seekFrame = (sec) => setUrl((base) => withStartTime(base || (rec && rec.url), sec));

  // Keyboard shortcuts (ignored while typing in the transcript search/editor).
  useEffect(() => {
    const onKey = (e) => {
      const tag = (e.target && e.target.tagName) || '';
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || (e.target && e.target.isContentEditable)) return;
      if (e.key === ' ' && ['BUTTON', 'A'].includes(tag)) return;
      if (e.key === 'Escape') {
        if (!document.fullscreenElement) close();
        return;
      }
      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFullscreen();
        return;
      }
      if (e.key === 't' || e.key === 'T') {
        e.preventDefault();
        setShowTranscript((v) => !v);
        return;
      }
      if (isFrame) return;
      if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        setCaptionsOn((v) => !v);
        return;
      }
      const el = mediaRef.current;
      if (!el) return;
      if (e.key === ' ') {
        e.preventDefault();
        if (el.paused) el.play().catch(() => {});
        else el.pause();
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        el.currentTime = Math.min(el.duration || Infinity, el.currentTime + 5);
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        el.currentTime = Math.max(0, el.currentTime - 5);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close, isFrame, toggleFullscreen]);

  if (!rec) return null;

  const caption = captionsOn && !isFrame && captionIndex >= 0 ? segs[captionIndex] && segs[captionIndex].t : '';
  const frame = (
    <div className={`rp-shell${fullscreen ? ' is-fullscreen' : ''}`} ref={shellRef} role="dialog" aria-modal="true" aria-label={title}>
      <header className="rp-top">
        <button type="button" className="rp-back" onClick={close} aria-label="Back to recordings">
          <LeftOutlined />
          <span>Back</span>
        </button>

        <div className="rp-heading">
          <h2 title={title}>{title}</h2>
          <div className="rp-meta">
            <span className="rp-provider">{provider}</span>
            {date && <span>{date}</span>}
            {rec.durationMin ? <span>{fmtDuration(rec.durationMin)}</span> : null}
            {rec.teacherName ? <span className="rp-teacher">{rec.teacherName}</span> : null}
            {rec.sizeBytes ? <span className="rp-size">{fmtBytes(rec.sizeBytes)}</span> : null}
          </div>
        </div>

        <div className="rp-actions">
          {!isFrame && (
            <Tooltip title={hasCaptions ? (captionsOn ? 'Hide subtitles (C)' : 'Show subtitles (C)') : 'Subtitles appear when the transcript is ready'}>
              <button
                type="button"
                className={`rp-btn rp-cc${captionsOn && hasCaptions ? ' on' : ''}`}
                onClick={() => setCaptionsOn((v) => !v)}
                aria-pressed={captionsOn && hasCaptions}
                disabled={!hasCaptions}
              >
                CC
              </button>
            </Tooltip>
          )}
          <Tooltip title="Transcript (T)">
            <button
              type="button"
              className={`rp-btn${showTranscript ? ' on' : ''}`}
              onClick={() => setShowTranscript((v) => !v)}
              aria-pressed={showTranscript}
            >
              <FileTextOutlined />
              <span className="rp-btn-label">Transcript</span>
            </button>
          </Tooltip>
          {canDownload && onDownload && (
            <Tooltip title="Download MP4">
              <button type="button" className="rp-btn" onClick={onDownload}>
                <DownloadOutlined />
                <span className="rp-btn-label">Download</span>
              </button>
            </Tooltip>
          )}
          <Tooltip title="Open in a new tab">
            <a className="rp-btn" href={rec.url} target="_blank" rel="noreferrer">
              <ExportOutlined />
              <span className="rp-btn-label">New tab</span>
            </a>
          </Tooltip>
          <Tooltip title={fullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}>
            <button type="button" className="rp-btn rp-fs" onClick={toggleFullscreen}>
              {fullscreen ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
              <span className="rp-btn-label">{fullscreen ? 'Exit' : 'Fullscreen'}</span>
            </button>
          </Tooltip>
          <button type="button" className="rp-close" onClick={close} aria-label="Close player">
            <CloseOutlined />
          </button>
        </div>
      </header>

      <div className="rp-main">
        <div className="rp-stage">
          {isFrame ? (
            <iframe
              key={url}
              title={title}
              src={url}
              className="rp-frame"
              allow="autoplay; fullscreen; microphone; camera"
              allowFullScreen
            />
          ) : (
            <video
              ref={mediaRef}
              key={url}
              className="rp-video"
              src={url}
              controls
              autoPlay
              playsInline
              controlsList="nodownload"
            />
          )}

          {caption && (
            <div className="rp-captions" aria-live="polite">
              <span>{caption}</span>
            </div>
          )}
        </div>

        {showTranscript && (
          <aside className="rp-side" aria-label="Transcript">
            <TranscriptPanel
              dark
              rec={rec}
              mediaRef={mediaRef}
              isFrame={isFrame}
              onSeekFrame={rec.provider === 'bigbluebutton' ? seekFrame : undefined}
              transcript={transcript}
              style={{ height: '100%' }}
            />
          </aside>
        )}
      </div>

      <footer className="rp-foot">
        <span className="rp-keys">
          <kbd>Space</kbd> play <kbd>←</kbd><kbd>→</kbd> seek 5s <kbd>C</kbd> subtitles <kbd>T</kbd> transcript <kbd>F</kbd> fullscreen
        </span>
        {rec.className && <span className="rp-topic">{rec.className}</span>}
      </footer>
    </div>
  );

  return createPortal(frame, document.body);
}
