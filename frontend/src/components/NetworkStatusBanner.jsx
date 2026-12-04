import React, { useEffect, useState, useCallback } from 'react';
import { ExclamationCircleOutlined, RefreshOutlined, WifiOutlined } from '@ant-design/icons';

/**
 * Non-intrusive top banner that appears when the browser loses internet.
 * Shows a friendly recovery message with a Retry button and auto-reconnect
 * attempt indicator. Dismisses itself when connectivity returns.
 *
 * Opt-in: drop <NetworkStatusBanner /> into any layout shell. It renders
 * nothing while online, so it never disturbs existing pages.
 */
export default function NetworkStatusBanner({ onRetry }) {
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [reconnecting, setReconnecting] = useState(false);

  const handleRetry = useCallback(() => {
    setReconnecting(true);
    onRetry?.();
    // Optimistically clear after a short window; the parent can re-show if it fails.
    setTimeout(() => setReconnecting(false), 2000);
  }, [onRetry]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div className={`hub-net-banner ${reconnecting ? 'reconnecting' : 'offline'}`} role="alert" aria-live="polite">
      <div className={`net-icon ${reconnecting ? 'net-spin' : ''}`}>{reconnecting ? <RefreshOutlined /> : <WifiOutlined />}</div>
      <div className="net-text">
        <span className="net-pulse" aria-hidden="true" />
        {reconnecting
          ? 'Reconnecting… your work is safe. Please wait.'
          : 'No internet connection — check your network. Your data is saved locally and will sync when you reconnect.'}
      </div>
      <div className="net-actions">
        <button type="button" className="net-btn retry" onClick={handleRetry} aria-label="Retry connection">
          <RefreshOutlined /> Retry
        </button>
      </div>
    </div>
  );
}
