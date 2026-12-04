import React, { useRef, useState, useEffect, useCallback } from 'react';
import { Card, Button, Typography, Space, Alert } from 'antd';
import {
  VideoCameraOutlined,
  DesktopOutlined,
  CheckCircleFilled,
  ExclamationCircleOutlined,
  ExpandOutlined,
  LaptopOutlined,
  WifiOutlined,
  RefreshOutlined,
} from '@ant-design/icons';
import lmsApi from '@/pages/Lms/api';

const { Title, Paragraph, Text } = Typography;

// Phones and tablets can't share their screen from a browser at all
// (getDisplayMedia doesn't exist there), so the test can never start on one.
const canShareScreen = () => !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
const canUseCamera = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

// What actually went wrong, in words a learner can act on — the gate used to
// say only "access is required" whatever the cause, so a learner whose
// camera was blocked, busy in another app or missing couldn't tell why the
// test "doesn't open".
function cameraError(err) {
  switch (err && err.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Camera / microphone is blocked for this site. Click the camera icon in the address bar → Allow, then click "Enable Camera & Microphone" again.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera or microphone was found. Connect one (or use a laptop with a built-in camera) and try again.';
    case 'NotReadableError':
    case 'AbortError':
      return 'Your camera or microphone is being used by another app or tab (live class, Zoom, Meet, WhatsApp…). Close it and try again.';
    default:
      return 'Could not turn on the camera and microphone. Check that they are connected and allowed for this site, then try again.';
  }
}
function screenError(err) {
  if (err && err.name === 'NotAllowedError') {
    return 'Screen sharing was cancelled. Click "Enable Screen Sharing", choose "Entire screen" and press Share.';
  }
  return 'Could not start screen sharing. Use Chrome or Edge on a laptop / desktop and try again.';
}

/**
 * Preferred camera constraints for face-detection accuracy:
 * • environment (rear) camera first on phones, user-facing on laptops
 * • 1280×720 @ 30fps gives the proctor enough detail without hogging bandwidth
 * • falls back gracefully if the exact constraints aren't supported
 */
const CAMERA_CONSTRAINTS = {
  audio: true,
  video: {
    facingMode: 'user', // learner-facing camera so the face is visible
    width: { ideal: 1280 },
    height: { ideal: 720 },
    frameRate: { ideal: 30 },
  },
};

/**
 * Camera + mic + screen-share + fullscreen gate for the proctored assessment
 * runner, ported from python-test-platform's frontend/components/ProctorGate.tsx.
 * Kept separate from the CRM's existing `components/ProctorGate.jsx` (camera/mic
 * only, used by the unrelated generic Quizzes flow) so that flow's behavior is
 * unaffected by this one's stricter requirements.
 */
export default function AssessmentProctorGate({ testType, onReady }) {
  const videoRef = useRef(null);
  const cameraStreamRef = useRef(null);
  const screenStreamRef = useRef(null);
  const [cameraGranted, setCameraGranted] = useState(false);
  const [screenGranted, setScreenGranted] = useState(false);
  const [error, setError] = useState('');
  const [requesting, setRequesting] = useState(false);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const unsupported = !canShareScreen() || !canUseCamera();

  // Track online/offline so the learner gets a clear recovery path if the
  // network drops mid-setup (assessment data still posts when back online).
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

  const fail = (step, message, err) => {
    setError(message);
    lmsApi.reportAssessmentGateIssue({ testType, step, error: `${(err && err.name) || ''} ${(err && err.message) || message}`.trim() });
  };

  async function requestCameraAndMic() {
    setError('');
    try {
      // Try ideal constraints first (better face detail), fall back to basic
      // if the browser can't honour them (older devices, virtual cameras).
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia(CAMERA_CONSTRAINTS);
      } catch (constraintErr) {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      }
      cameraStreamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      setCameraGranted(true);
    } catch (err) {
      fail('camera', cameraError(err), err);
    }
  }

  async function requestScreenShare() {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      screenStreamRef.current = stream;
      setScreenGranted(true);
    } catch (err) {
      fail('screen', screenError(err), err);
    }
  }

  const handleRetryCamera = useCallback(() => {
    // Stop any existing stream before retrying
    cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
    cameraStreamRef.current = null;
    setCameraGranted(false);
    setError('');
    requestCameraAndMic();
  }, []);

  async function handleStart() {
    if (!isOnline) {
      setError('No internet connection — please reconnect before starting the test.');
      return;
    }
    setRequesting(true);
    setError('');
    const el = document.documentElement;
    const enter = el.requestFullscreen || el.webkitRequestFullscreen;
    try {
      // Older Safari only has the webkit- version; a browser with neither
      // still starts (the proctor watches for tab switches either way)
      // instead of being stuck on this screen forever.
      if (enter) await enter.call(el);
    } catch (err) {
      fail('fullscreen', 'Fullscreen was blocked. Click "Start Test" again and allow fullscreen when the browser asks.', err);
      setRequesting(false);
      return;
    }
    if (cameraStreamRef.current && screenStreamRef.current) {
      onReady?.({ cameraStream: cameraStreamRef.current, screenStream: screenStreamRef.current });
    } else {
      setRequesting(false);
    }
  }

  const allGranted = cameraGranted && screenGranted;

  if (unsupported) {
    return (
      <div className="lms-portal" style={{ padding: 4, display: 'flex', justifyContent: 'center' }}>
        <Card style={{ maxWidth: 480, width: '100%', textAlign: 'center' }}>
          <LaptopOutlined style={{ fontSize: 40, color: '#2563eb' }} />
          <Title level={4} style={{ marginTop: 12 }}>Open this test on a laptop or desktop</Title>
          <Paragraph type="secondary">
            This test is proctored with screen sharing, which phones and tablets can't do from a browser. Open the CRM on a
            laptop or desktop in <b>Google Chrome</b> or <b>Microsoft Edge</b> and start the test there.
          </Paragraph>
        </Card>
      </div>
    );
  }

  return (
    <div className="lms-portal" style={{ padding: 4, display: 'flex', justifyContent: 'center' }}>
      {!isOnline && (
        <div className="hub-alert-soft warn" style={{ maxWidth: 480, marginBottom: 16 }}>
          <div className="hub-alert-icon"> <WifiOutlined style={{ fontSize: 18 }} /> </div>
          <div className="hub-alert-body">
            <div className="hub-alert-title">No internet connection</div>
            <div className="hub-alert-desc">
              Your test data will not sync until you're back online. Check your network and click Retry.
            </div>
          </div>
          <Button
            size="small"
            icon={<RefreshOutlined />}
            onClick={() => window.location.reload()}
            style={{ marginLeft: 8, padding: '4px 12px', fontSize: 12 }}
          >
            Retry
          </Button>
        </div>
      )}
      <Card style={{ maxWidth: 480, width: '100%' }}>
        <Text type="secondary" style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5 }}>
          Proctoring Setup
        </Text>
        <Title level={4} style={{ marginTop: 4, marginBottom: 16 }}>
          Before you begin
        </Title>

        <div
          style={{
            width: '100%',
            aspectRatio: '4 / 3',
            background: '#0b1120',
            borderRadius: 12,
            overflow: 'hidden',
            marginBottom: 16,
            position: 'relative',
          }}
        >
          <video ref={videoRef} autoPlay muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          {cameraGranted && (
            <div style={{
              position: 'absolute',
              inset: '15%',
              border: '2px solid #22c55e',
              borderRadius: 12,
              boxShadow: '0 0 0 1px #22c55e',
              animation: 'hub-face-scan 2.2s ease-in-out infinite',
              pointerEvents: 'none',
            }} />
          )}
        </div>

        <Space direction="vertical" size={10} style={{ width: '100%', marginBottom: 16 }}>
          <Button
            block
            icon={cameraGranted ? <CheckCircleFilled style={{ color: '#22c55e' }} /> : <VideoCameraOutlined />}
            disabled={cameraGranted}
            onClick={requestCameraAndMic}
            style={{ textAlign: 'left' }}
          >
            {cameraGranted ? 'Camera & Microphone — Granted' : 'Enable Camera & Microphone'}
          </Button>
          {!cameraGranted && error && <Button block size="small" onClick={handleRetryCamera} style={{ textAlign: 'left', fontSize: 12 }}>
            Try again
          </Button>}
          <Button
            block
            icon={screenGranted ? <CheckCircleFilled style={{ color: '#22c55e' }} /> : <DesktopOutlined />}
            disabled={screenGranted}
            onClick={requestScreenShare}
            style={{ textAlign: 'left' }}
          >
            {screenGranted ? 'Screen Sharing — Granted' : 'Enable Screen Sharing'}
          </Button>
        </Space>

        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}

        <div className="hub-face-grid" style={{ marginBottom: 16 }}>
          <div className="hub-face-tip ok">
            <CheckCircleFilled style={{ fontSize: 14, marginRight: 6, verticalAlign: 'middle' }} />
            Sit alone in a well-lit room, facing the camera
          </div>
          <div className="hub-face-tip warn">
            <ExclamationCircleOutlined style={{ fontSize: 14, marginRight: 6, verticalAlign: 'middle' }} />
            Keep your face fully inside the frame during the test
          </div>
        </div>

        <Paragraph type="secondary" style={{ fontSize: 12 }}>
          This test is AI-proctored through your camera, microphone and screen. <b>The test ends immediately</b> (counted as
          cheating, an email is sent) if you switch tab or open a new one, another person or a mobile phone is seen on
          camera, there is continuous talking or loud sound, or you turn off the camera or screen sharing. Sit alone in a
          quiet place. Leaving fullscreen is a warning — 3 warnings also end the test.
        </Paragraph>

        <Button type="primary" block size="large" icon={<ExpandOutlined />} disabled={!allGranted || requesting || !isOnline} onClick={handleStart}>
          {requesting ? 'Starting...' : !isOnline ? 'Reconnect to start' : 'Start Test (Enter Fullscreen)'}
        </Button>
      </Card>
    </div>
  );
}
