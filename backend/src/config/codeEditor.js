// How long a one-time join ticket stays redeemable before it expires unused.
const TICKET_TTL_SEC = 30;

// Idle timeout for an open editor session (design rule: idle sessions must
// time out automatically) — slides forward on every nginx auth_request hit
// while the iframe is actually active, so a session stays open through
// normal use and only expires once it's genuinely been left idle.
const IDLE_TIMEOUT_SEC = parseInt(process.env.CODE_EDITOR_IDLE_TIMEOUT_SEC || '1800', 10);

// Public origin to build the embeddable editor URL against. The editor
// (OpenVSCode Server) itself is served by nginx on the CRM's public domain —
// NOT by this Node process. Two separate values:
//
//  - PUBLIC_BASE  : explicit CODE_EDITOR_PUBLIC_BASE (always wins)
//  - FALLBACK_BASE: the CRM's own public URL, used only if the request has no
//                   Host header.
//
// For a real deployment we deliberately prefer the request's own Host so the
// iframe stays SAME-ORIGIN — that's what lets the ce_session cookie and the
// editor's assets/websockets work. Forcing the production domain from a
// bare-IP/preview host made the iframe cross-origin and left it blank.
const trimBase = (v) => String(v || '').trim().replace(/\/+$/, '');
const PUBLIC_BASE = trimBase(process.env.CODE_EDITOR_PUBLIC_BASE || '');
const FALLBACK_BASE = trimBase(
  process.env.LMS_CRM_BASE_URL ||
    process.env.PLIVO_PUBLIC_BASE_URL ||
    ''
);

module.exports = { TICKET_TTL_SEC, IDLE_TIMEOUT_SEC, PUBLIC_BASE, FALLBACK_BASE };
