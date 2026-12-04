import React, { useEffect, useState } from 'react';
import { Button, Space, Typography, Divider } from 'antd';
import {
  CheckCircleFilled, CloseCircleFilled, MinusCircleFilled,
  BarChartOutlined, RocketOutlined, LeftOutlined, RedoOutlined,
  ClockCircleOutlined, TrophyOutlined, LoadingOutlined,
} from '@ant-design/icons';
import lmsApi from '@/pages/Lms/api';
import './finalResult.css';

const { Title, Text, Paragraph } = Typography;

// Modern, clean final-result screen for an assessment attempt.
// Shows Correct / Incorrect / Skipped counts, accuracy %, a pass/fail
// banner, and action buttons (Review / Back / Retake). Fetches the
// attempt breakdown so the skipped count is real instead of guessed.
export default function FinalResult({
  attemptId,
  score,
  gradableTotal,
  passPct = 0,
  maxAttempts,
  attemptNumber,
  remainingAttempts,
  onExit,
  onReview,
  onRetake,
}) {
  const [breakdown, setBreakdown] = useState(null);
  const [loading, setLoading] = useState(true);
  const [anim, setAnim] = useState(0);

  useEffect(() => {
    (async () => {
      try {
        const res = await lmsApi.assessmentBreakdown(attemptId);
        setBreakdown((res && res.result) || null);
      } catch (e) {
        setBreakdown(null);
      } finally {
        setLoading(false);
        // small delay so the number counter animates in nicely
        setTimeout(() => setAnim(1), 120);
      }
    })();
  }, [attemptId]);

  const review = (breakdown && breakdown.review) || {};
  const counts = review.counts || {};
  const correct = counts.correct != null ? counts.correct : score;
  const wrong = counts.wrong != null ? counts.wrong : (gradableTotal - score);
  const skipped = counts.unanswered != null ? counts.unanswered : 0;
  const total = correct + wrong + skipped;
  const accuracy = total > 0 ? Math.round((correct / total) * 100) : 0;
  const pass = passPct || 0;
  const qualified = accuracy >= pass;
  const canRetake = remainingAttempts != null ? remainingAttempts > 0 : true;

  const statColor = (kind) => ({
    correct: { bg: '#f0fdf4', border: '#bbf7d0', text: '#166534', icon: '#15803d' },
    wrong:   { bg: '#fef2f2', border: '#fecaca', text: '#991b1b', icon: '#dc2626' },
    skipped: { bg: '#fffbeb', border: '#fde68a', text: '#92400e', icon: '#d97706' },
  }[kind]);

  const ringColor = qualified ? '#15803d' : '#0e7490';

  return (
    <div className="fr-wrap">
      {loading ? (
        <div className="fr-loading">
          <LoadingOutlined style={{ fontSize: 34, color: '#0e7490', spin: true }} />
          <p className="fr-loading-text">Finalising your result…</p>
        </div>
      ) : (
        <div className="fr-body">
          <header className="fr-header">
            <Button
              type="text"
              icon={<LeftOutlined />}
              size="small"
              onClick={onExit}
              className="fr-back"
            >
              Back
            </Button>
            <div className="fr-brand">
              <span className="fr-badge">{qualified ? <TrophyOutlined /> : <BarChartOutlined />}</span>
              <Title level={3} className="fr-title">
                {qualified ? 'Test cleared' : 'Test not cleared'}
              </Title>
            </div>
          </header>

          {/* Accuracy hero */}
          <div className="fr-hero">
            <div className="fr-ring">
              <svg className="fr-ring-svg" viewBox="0 0 100 100">
                <circle
                  className="fr-ring-track"
                  cx="50" cy="50" r="42"
                  stroke="var(--fr-line)"
                  strokeWidth="10"
                  fill="none"
                />
                <circle
                  className="fr-ring-progress"
                  cx="50" cy="50" r="42"
                  stroke={ringColor}
                  strokeWidth="10"
                  fill="none"
                  strokeLinecap="round"
                  style={{
                    strokeDasharray: '264',
                    strokeDashoffset: `${264 * (1 - accuracy / 100)}`,
                    transition: 'stroke-dashoffset 0.8s ease',
                    opacity: anim,
                  }}
                />
              </svg>
              <div className="fr-ring-value">
                <span className="fr-number">{accuracy}</span><span className="fr-percent">%</span>
              </div>
            </div>
            <div className="fr-meta">
              <div className="fr-chip pass">{qualified ? <CheckCircleFilled /> : <CloseCircleFilled />}
                {qualified ? 'Qualified' : 'Not qualified'}</div>
              <div className="fr-chip mark">
                Pass mark <b>{pass}%</b>
              </div>
            </div>
          </div>

          {/* Stat cards: Correct / Incorrect / Skipped */}
          <section className="fr-stats">
            <div className="fr-stat" style={{ '--c': statColor('correct').text, '--cb': statColor('correct').bg, '--cl': statColor('correct').border }}>
              <div className="fr-stat-icon" style={{ color: statColor('correct').icon, background: statColor('correct').bg }}>
                <CheckCircleFilled />
              </div>
              <div className="fr-stat-body">
                <div className="fr-stat-value">{correct}</div>
                <div className="fr-stat-label">Correct</div>
              </div>
              <div className="fr-stat-share">{total ? `${Math.round((correct / total) * 100)}%` : '0%'}</div>
            </div>
            <div className="fr-stat" style={{ '--c': statColor('wrong').text, '--cb': statColor('wrong').bg, '--cl': statColor('wrong').border }}>
              <div className="fr-stat-icon" style={{ color: statColor('wrong').icon, background: statColor('wrong').bg }}>
                <CloseCircleFilled />
              </div>
              <div className="fr-stat-body">
                <div className="fr-stat-value">{wrong}</div>
                <div className="fr-stat-label">Incorrect</div>
              </div>
              <div className="fr-stat-share">{total ? `${Math.round((wrong / total) * 100)}%` : '0%'}</div>
            </div>
            <div className="fr-stat" style={{ '--c': statColor('skipped').text, '--cb': statColor('skipped').bg, '--cl': statColor('skipped').border }}>
              <div className="fr-stat-icon" style={{ color: statColor('skipped').icon, background: statColor('skipped').bg }}>
                <MinusCircleFilled />
              </div>
              <div className="fr-stat-body">
                <div className="fr-stat-value">{skipped}</div>
                <div className="fr-stat-label">Skipped</div>
              </div>
              <div className="fr-stat-share">{total ? `${Math.round((skipped / total) * 100)}%` : '0%'}</div>
            </div>
          </section>

          <Divider className="fr-divider" />

          <section className="fr-details">
            <div className="fr-row">
              <span className="fr-kv-key">Score</span>
              <span className="fr-kv-value">{correct} / {gradableTotal}</span>
            </div>
            <div className="fr-row">
              <span className="fr-kv-key">Accuracy</span>
              <span className="fr-kv-value" style={{ color: ringColor, fontWeight: 700 }}>{accuracy}%</span>
            </div>
            <div className="fr-row">
              <span className="fr-kv-key">Attempt</span>
              <span className="fr-kv-value">
                {attemptNumber ? `Attempt ${attemptNumber}` : '—'}
                {maxAttempts ? ` · ${maxAttempts} max` : ''}
              </span>
            </div>
            <div className="fr-row">
              <span className="fr-kv-key">Status</span>
              <span className={`fr-kv-badge ${qualified ? 'pass' : 'fail'}`}>
                {qualified ? <CheckCircleFilled /> : <CloseCircleFilled />}
                {qualified ? 'Qualified' : 'Not qualified'}
              </span>
            </div>
          </section>

          {/* Actions */}
          <section className="fr-actions">
            <Space className="fr-space" size="middle">
              {onReview && (
                <Button
                  type="text"
                  icon={<BarChartOutlined />}
                  onClick={onReview}
                  className="fr-btn fr-btn-outline"
                >
                  Review answers
                </Button>
              )}
              <Button
                type="primary"
                icon={<RocketOutlined />}
                onClick={onExit}
                className="fr-btn fr-btn-primary"
              >
                Back to dashboard
              </Button>
              {canRetake && !qualified && onRetake && (
                <Button
                  icon={<RedoOutlined />}
                  onClick={onRetake}
                  className="fr-btn fr-btn-ghost"
                >
                  Retake test
                </Button>
              )}
              {canRetake && qualified && (
                <Button
                  type="text"
                  icon={<ClockCircleOutlined />}
                  disabled
                  className="fr-btn fr-btn-disabled"
                >
                  No retake needed
                </Button>
              )}
            </Space>
          </section>

          <footer className="fr-footer">
            <Text type="secondary">
              Your answers are saved. Review them to see which topics need more practice.
            </Text>
          </footer>
        </div>
      )}
    </div>
  );
}
