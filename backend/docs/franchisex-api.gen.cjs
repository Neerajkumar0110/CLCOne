// Builds franchisex-api.md + franchisex-openapi.json from ONE endpoint list.
// Run after changing FranchiseX routes:  node docs/franchisex-api.gen.cjs
const fs = require('fs');
const path = require('path');

const ALL = 'any signed-in user';
const ADM = 'admin, superadmin';
// [method, path, access, roles/permission, summary, body/query, response]
const E = [
  ['Health & lookups'],
  ['GET', '/ping', 'public', '-', 'Health check', '', '{ t }'],
  ['GET', '/pincode/:code', 'public', '-', 'PIN code → city, district, state (India Post)', 'code: 6 digits', '{ pincode, city, district, state }'],
  ['GET', '/ifsc/:code', 'token', ALL, 'IFSC → bank, branch, city (Razorpay IFSC directory)', 'code: IFSC', '{ ifsc, bank, branch, city, state }'],

  ['Authentication (email OTP — no passwords)'],
  ['POST', '/auth/register/send-otp', 'public', '-', 'Sign up step 1: email a 6-digit code. Resend = call again (60 s gap, 5 per 10 min). 20 auth calls / 10 min / IP.', 'fullName*, email*, phone, accountType (franchisor|franchisee|collaborator|student), pincode, location', '{ sent, email, expiresInSeconds, resendAfterSeconds }'],
  ['POST', '/auth/register/verify-otp', 'public', '-', 'Sign up step 2: right code creates the account and signs in. Sets the fx_rt refresh cookie.', 'email*, otp*', '{ accessToken, expiresIn, user }'],
  ['POST', '/auth/login/send-otp', 'public', '-', 'Sign in step 1 (wrong account-type tab → 400; admins may use any tab)', 'identity* (email or username), accountType', '{ sent, email, … }'],
  ['POST', '/auth/login/verify-otp', 'public', '-', 'Sign in step 2. 5 wrong codes kill the code. Sets the fx_rt cookie.', 'identity*, otp*', '{ accessToken, expiresIn, user }'],
  ['POST', '/auth/refresh', 'cookie', '-', 'New access token from the HttpOnly refresh cookie; the cookie is rotated. A reused (old) cookie ends the whole session family. Allowed origins only.', '-', '{ accessToken, expiresIn, user }'],
  ['POST', '/auth/logout', 'cookie/token', '-', 'Ends this browser session and clears the cookie (the access token stops at once)', '-', '{ signedOut }'],
  ['POST', '/auth/logout-all', 'token', ALL, 'Ends every session of the user', '-', '{ signedOut }'],
  ['GET', '/session', 'token', ALL, 'Role, permissions and (franchisor) districts — drives the menu', '-', '{ role, isAdmin, permissions[], districts[] }'],

  ['Profile'],
  ['GET', '/me', 'token', ALL, 'Signed-in user (masked payout bank)', '-', 'user'],
  ['PATCH', '/me', 'token', ALL, 'Update own profile. District is fixed after the first referral (admins can change it). Payout bank stored encrypted.', 'fullName, phone, pincode, location, bio, businessName, collabType, existingWork, gstin, state, district, payoutBank{bankName,holder,account,ifsc}', 'user'],
  ['GET', '/me/submissions', 'token', ALL, 'Website forms sent by the user', '-', '{ investor[], brand[], consultation[] }'],
  ['GET', '/me/referral-link', 'token', ALL, 'Personal referral link (created on first call)', '-', '{ code, clicks }'],

  ['Website forms & referral links'],
  ['POST', '/forms/:kind', 'public', '-', 'investor | brand | consultation (15 / 10 min / IP)', 'form fields', '{ id, status }'],
  ['GET', '/referrals', 'token', ALL, 'Own referral links', '-', 'referral[]'],
  ['POST', '/referrals', 'token', ALL, 'Create a referral link', 'name*, email, phone, audience, opportunity, notes', 'referral'],
  ['PATCH', '/referrals/:id', 'token', 'owner', 'Update status / notes', 'status, notes', 'referral'],
  ['DELETE', '/referrals/:id', 'token', 'owner', 'Remove a referral link', '-', '{ removed }'],
  ['POST', '/r/:code', 'public', '-', 'Count a click, return the destination', '-', '{ destination, name, opportunity }'],

  ['Dashboards (each answers only the caller\'s scope)'],
  ['GET', '/dashboard', 'token', ALL, 'The caller\'s own dashboard (role picked by the server)', 'state, division (admin)', 'dashboard'],
  ['GET', '/dashboard/admin', 'token', ADM, 'KPIs, monthly referrals, district performance, funnel, franchisor table, fees per month, latest referrals', 'state, division', 'dashboard'],
  ['GET', '/dashboard/franchisor', 'token', 'franchisor', 'State overview: districts, franchisors, allocation (other franchisors\' revenue hidden), own franchisees, own districts', 'state', 'dashboard'],
  ['GET', '/dashboard/franchisee', 'token', 'franchisee', 'Own referrals, admissions, fees, EMIs due, commission', '-', 'dashboard'],
  ['GET', '/dashboard/collaborator', 'token', 'collaborator', 'Own referrals, earnings, payouts', '-', 'dashboard'],
  ['GET', '/dashboard/student', 'token', 'student', 'Own referrals, incentives', '-', 'dashboard'],

  ['Candidates / referrals'],
  ['GET', '/candidates/form-options', 'token', 'candidates.create', 'Technologies, programs, divisions, fees, EMI options, referrer info filled from the login', '-', 'options'],
  ['GET', '/candidates/drafts', 'token', 'candidates.create', 'Own drafts', '-', 'draft[]'],
  ['GET', '/candidates', 'token', 'candidates.read', 'Scoped list with filters, status-chip counts, paging', 'q, stage (status or payment status), type, state, district, division, program, technology, since (days), from, to, referrer, franchisee, franchisor, sort (oldest|name), page, limit≤100', '{ items[], total, page, limit, counts{}, stages[], payStatuses[] }'],
  ['GET', '/candidates/export.csv', 'token', 'candidates.read', 'Same filters as the list, as CSV (scoped)', 'list filters', 'text/csv'],
  ['POST', '/candidates', 'token', 'candidates.create', 'Create a referral. draft:true saves a draft. Referrer, franchisor, franchisee, state and district come from the login (a franchisor/admin may pick one of their districts). Fees come from settings (admins may override). Duplicate email/phone → 409.', 'name*, dob*, gender*, email*, phone*, whatsapp*, technology*, program*, customDuration, durationMonths, division*, aadhaar*, pan*, panName, bankName*, holder*, account*, ifsc*, tenure, emiSameAsBank, emiBankName, emiAccount, emiIfsc, consent*, draft, state, district, candidateFee†, otherCharges† (†admin)', 'candidate (masked)'],
  ['GET', '/candidates/:id', 'token', 'candidates.read', 'One candidate (404 outside scope). Aadhaar/PAN/bank masked; hidden for collaborators/students.', '-', 'candidate + timeline + notes'],
  ['PATCH', '/candidates/:id', 'token', 'candidates.edit', 'Edit while New Referral / Under Review / Documents Pending (admins always)', 'same fields as create', 'candidate'],
  ['POST', '/candidates/:id/submit', 'token', 'candidates.create', 'Submit a draft (all required fields + consent)', 'fields to update', 'candidate'],
  ['DELETE', '/candidates/:id', 'token', 'owner of the draft', 'Delete own draft', '-', '{ removed }'],
  ['POST', '/candidates/:id/stage', 'token', ADM, 'Change status. Admitted creates the EMI schedule (+ collaborator incentive). Rejected needs a reason.', 'stage*, note, reason, firstDueDate', 'candidate'],
  ['POST', '/candidates/:id/notes', 'token', 'candidates.read (in scope)', 'Add a note', 'text*', 'candidate'],
  ['POST', '/candidates/:id/remind', 'token', 'documents.remind', 'Notify the referrer about missing documents', 'what', '{ sent }'],
  ['POST', '/candidates/:id/reveal', 'token', ADM, 'Show a full number once (audited)', 'field* (aadhaar|pan|account|emiAccount), reason*', '{ field, value }'],
  ['GET', '/candidates/:id/access-log', 'token', 'candidates.read (in scope)', 'Who opened sensitive data', '-', 'entry[]'],

  ['Documents'],
  ['GET', '/candidates/:id/documents', 'token', 'candidates.read (in scope)', 'Files (name, size, status — no content)', '-', 'doc[]'],
  ['POST', '/candidates/:id/documents/:kind', 'token', 'documents.upload (in scope)', 'multipart "file": JPG/PNG/PDF (checked by content), ≤5 MB. Encrypted on disk outside public folders. All 3 identity docs → Verification Pending.', 'kind: aadhaarFront|aadhaarBack|pan', '{ id, kind, fileName, size, status, stage }'],
  ['DELETE', '/candidates/:id/documents/:kind', 'token', 'documents.upload (in scope)', 'Remove (not after verification)', '-', '{ kind, status }'],
  ['POST', '/candidates/:id/documents/:kind/review', 'token', ADM, 'Verify or reject (reason required); kind may be bank', 'status* (Verified|Rejected), reason', '{ kind, status, stage }'],
  ['POST', '/candidates/:id/documents/:kind/open', 'token', ADM, 'Audited 2-minute signed link to the decrypted file', 'reason*', '{ url, expiresInSeconds }'],
  ['GET', '/documents/file/:token', 'signed link', '-', 'Streams the file (no-store, nosniff, strict CSP)', '-', 'file'],
  ['GET', '/documents/queue', 'token', ADM, 'Verification queue, oldest first', 'queue (waiting|rejected|verified|missing), page, limit', '{ counts, items[], total }'],

  ['Fees, EMI, payments, earnings'],
  ['GET', '/emi/options', 'token', ALL, 'EMI options for the settings fees (admins may pass total)', 'total (admin)', '{ total, rules, options[] }'],
  ['GET', '/candidates/:id/fees', 'token', 'fees.read or earnings.read (in scope)', 'Fees, tenure table, schedule, progress', '-', '{ candidate, fees, rules, options[], schedule[], summary, emiBank }'],
  ['GET', '/candidates/:id/statement.csv', 'token', 'fees.read (in scope)', 'EMI statement CSV', '-', 'text/csv'],
  ['POST', '/candidates/:id/payments', 'token', ADM, 'Record a payment of whole instalments (oldest first). First fee → student incentive. All paid → Payment Completed.', 'amount*, paidAt, mode, reference', 'fees'],
  ['POST', '/candidates/:id/incentive/paid', 'token', ADM, 'Mark the referral incentive paid', 'paidAt', '{ status, paidAt }'],
  ['GET', '/fees', 'token', 'fees.read', 'Scoped instalments', 'show (due|week|overdue|month|paid), page, limit', '{ summary, items[], total }'],
  ['POST', '/fees/reminders', 'token', 'fees.remind', 'Notify referrers of EMIs due within 7 days / late', 'ids[] (optional)', '{ instalments, notified }'],
  ['GET', '/earnings', 'token', 'collaborator, student', 'Own incentives + payouts by month', '-', '{ perAdmission, totals, payouts[], items[], payoutBank }'],

  ['States & districts'],
  ['GET', '/geo/states', 'token', ALL, 'All states with district counts', '-', '[{ state, districts, assigned }]'],
  ['GET', '/geo/districts', 'token', ALL, 'Districts of a state', 'state*', 'string[]'],
  ['GET', '/districts/overview', 'token', 'admin, franchisor (own states)', 'KPIs, map tiles, legend', 'state', '{ state, states[], kpis, tiles[], legend[] }'],
  ['GET', '/districts', 'token', 'admin, franchisor (own states)', 'District table with franchisees + admissions', 'state, status (Assigned|Unassigned), q, page, limit', '{ items[], counts, total, canManage }'],
  ['GET', '/districts/performance', 'token', 'reports.read', 'Referrals / admissions per district (scoped)', 'state, division, limit', 'row[]'],
  ['GET', '/districts/export.csv', 'token', 'admin, franchisor', 'Allocation CSV', 'state', 'text/csv'],
  ['POST', '/districts', 'token', ADM, 'Create a district (duplicate → 409)', 'state*, name*', '{ id, state, name }'],
  ['PATCH', '/districts/:id', 'token', ADM, 'Rename / target / effective date', 'name, admissionTarget, effectiveFrom', 'district'],
  ['POST', '/districts/:id/assign', 'token', ADM, 'Assign to a franchisor (one per district; moving needs replace:true). Maps the district\'s franchisees. Past referrals keep their owner.', 'franchisorId*, effectiveFrom, admissionTarget, franchiseeIds[], replace', '{ franchisor, previous, mapped }'],
  ['DELETE', '/districts/:id/assign', 'token', ADM, 'Remove the assignment', '-', '{ previous }'],
  ['GET', '/districts/:id/franchisees', 'token', 'admin, owning franchisor', 'Franchisees in a district', '-', 'row[]'],
  ['GET', '/franchisors/options', 'token', ADM, 'Franchisor picker (with district counts)', 'q, state', 'row[]'],
  ['GET', '/franchisors/:id/districts', 'token', 'admin, the franchisor', 'Districts of a franchisor', '-', 'row[]'],

  ['Partners (user management)'],
  ['GET', '/partners', 'token', 'admin (all), franchisor (own franchisees / partners in own districts)', 'List with referral stats', 'type (franchisor|franchisee|collaborator|student|admin), q, status, state, page, limit', '{ items[], total, canManage, canChangeRole }'],
  ['GET', '/partners/:id', 'token', 'partners.read (in scope)', 'One partner', '-', 'partner'],
  ['PATCH', '/partners/:id', 'token', ADM, 'Status, enable/disable (signs them out), account type, franchisor, area. role only by a Super Admin; nobody changes their own role.', 'partnerStatus, enabled, accountType, franchisorId, state, district, role', 'partner'],

  ['Reports, notifications, settings, audit'],
  ['GET', '/reports/summary', 'token', 'reports.read', 'Referrals vs admissions, sources, divisions, franchisor / franchisee / district performance (scoped)', 'period (6m|30d|quarter|year), state, division', 'report'],
  ['GET', '/reports/export/:kind', 'token', 'per report', 'CSV: candidates, admissions-by-district, fees-ageing, payouts, documents-pending, districts, statement', 'kind filters', 'text/csv'],
  ['GET', '/notifications', 'token', ALL, 'Own notifications', 'page, limit', '{ items[], unread, total }'],
  ['POST', '/notifications/:id/read', 'token', ALL, 'Mark one (or "all") read', '-', '{ updated }'],
  ['GET', '/settings', 'token', 'settings.read', 'Fees, EMI rules, incentives, commission, technologies, programs', '-', 'settings + canEdit'],
  ['PATCH', '/settings', 'token', 'superadmin', 'Validated partial update (new referrals only)', 'fees{}, emi{}, incentives{}, commission{}, technologies[], programs[{name,months}], escalateAfterDays', 'settings'],
  ['GET', '/audit', 'token', ADM, 'Audit log', 'action, candidate, page, limit', '{ items[], total }'],
];

// ── markdown ─────────────────────────────────────────────────────────────────
const md = [];
md.push(`# FranchiseX API

Base URL: \`<backend>/api/franchisex-public\` (local \`http://localhost:8888\`, live \`https://clcone.careerlabconsulting.com\`).
Code: \`backend/src/routes/appRoutes/franchisex/franchisexApi.js\` (auth, profile, forms) and \`franchisexCrmApi.js\` (CRM), services in \`backend/src/services/franchisex/\`. All data lives in the **FranchiseX** MongoDB database. This file and \`franchisex-openapi.json\` are generated by \`node docs/franchisex-api.gen.cjs\`.

## Conventions
- Every answer: \`{ success, result, message }\`; form errors add \`errors: { field: "what is wrong" }\`.
- Status codes: 400 invalid input · 401 not signed in / session ended (\`code: auth_required\`) · 403 role not allowed · 404 not found **or outside your scope** (ids of other people's records always answer 404) · 409 duplicate · 429 too many requests.
- Private routes need \`Authorization: Bearer <accessToken>\`. Send requests with credentials (cookies) so \`/auth/refresh\` works.
- Responses are \`Cache-Control: no-store\`.

## Sessions
| Token | Where | Life |
|---|---|---|
| Access token (JWT \`{fxUid, sid}\`, secret \`JWT_SECRET|franchisex\`) | response body → browser memory only | 15 minutes |
| Refresh token (random 48 bytes) | HttpOnly cookie \`fx_rt\`, path \`/api/franchisex-public/auth\`, SameSite=Lax on http / None+Secure on https | 30 days, rotated on every refresh |

The server keeps only the SHA-256 of the refresh token (\`FranchiseXSession\`). Every request checks the session row, so logout, "sign out on all devices", disabling a user and role changes end access at once. Re-using an already rotated refresh token revokes the whole session family. Cookie routes accept only allowed origins: localhost, \`*.careerlabconsulting.com\`, plus \`FRANCHISEX_ALLOWED_ORIGINS\`.

## Roles
| Role | Comes from | Sees |
|---|---|---|
| superadmin | \`role\` field, set only by \`scripts/franchisexSetRole.cjs\` or another Super Admin | everything; changes settings and roles |
| admin | same | everything; verification, payments, allocation, users (no role changes, no settings edit) |
| franchisor | \`accountType\` | candidates of their districts (\`franchisor\` = them); if alone in a state, also unassigned districts of that state; state totals; other franchisors' money hidden |
| franchisee | \`accountType\` | only their own candidates (\`franchisee\` = them) |
| collaborator, student | \`accountType\` | only candidates they referred; identity/bank numbers hidden; own earnings |

Sensitive data: Aadhaar, PAN and bank numbers are AES-256-GCM encrypted (\`FRANCHISEX_DATA_KEY\`); responses carry masked values only (\`XXXX XXXX 1234\`, \`ABCDE••••F\`, \`•••• •••• 7319\`). Full values and document images only for admins, with a reason, written to the audit log.

## Endpoints
`);
for (const row of E) {
  if (row.length === 1) {
    md.push(`\n### ${row[0]}\n\n| Method | Path | Access | Roles / permission | What it does | Body / query | Result |\n|---|---|---|---|---|---|---|`);
    continue;
  }
  const [m, p, a, r, s, b, out] = row;
  md.push(`| ${m} | \`${p}\` | ${a} | ${r} | ${s} | ${b || '-'} | ${out} |`);
}
md.push(`
## Business rules (defaults from the approved design — confirm with CLC finance, change in Settings)
- Fees: candidate fee ₹1,10,000 + other charges ₹8,000 = ₹1,18,000. Only admins can change a candidate's fees.
- EMI: up to 18 months No Cost EMI; beyond 18 months 12% p.a. on the reducing balance (24 m → ₹5,555 × 24 = ₹1,33,312; 36 m → ₹3,919 × 36 = ₹1,41,094). The last instalment absorbs rounding.
- Incentives: collaborator ₹6,000 per admission; student ₹3,000 after the friend's first fee; paid on the 5th of next month.
- Franchise commission: 0% until finance sets it.

## Environment variables
| Variable | Needed | Use |
|---|---|---|
| DATABASE | yes | MongoDB cluster (FranchiseX data goes to the "FranchiseX" database) |
| JWT_SECRET | yes | signs FranchiseX tokens (with a FranchiseX-only suffix) |
| FRANCHISEX_DATA_KEY | strongly recommended | 32-byte key (64 hex chars) for Aadhaar/PAN/bank/file encryption. Without it the key is derived from JWT_SECRET — then never rotate JWT_SECRET. Set it before the first real referral and never change it. |
| FRANCHISEX_ALLOWED_ORIGINS | if the site is not on *.careerlabconsulting.com | comma-separated origins allowed to use the refresh cookie |
| FRANCHISEX_AUTH_LIMIT | no | sign-in attempts / IP / 10 min (default 20) |
| FRANCHISEX_OTP_DEBUG | never on a server | 1 = OTP returned in the response, no email (local tests only) |
| GMAIL_USER, GMAIL_APP_PASSWORD | yes | OTP emails |

Website (\`CLCONE-FranchiseX/.env\`): \`VITE_API_BASE_URL=<backend URL>\`.

## Setup
1. Backend: \`cd backend && npm install && npm run dev\` (port 8888). New models are registered in \`src/config/multiDb.js\` (DB_MAP) and \`api/index.js\`.
2. Website: \`cd CLCONE-FranchiseX && npm install && npm run dev\` (port 5173).
3. The district master (36 states / 728 districts, \`services/franchisex/data/indiaDistricts.json\`) is loaded into FranchiseXDistrict on first use. Admins can add or rename districts.
4. First Super Admin: sign up on the website, then \`node scripts/franchisexSetRole.cjs you@example.com superadmin\`.
5. Uploaded documents: \`backend/uploads-private/franchisex/\` (encrypted, never served statically) — include it in backups.

## Testing
- API: an isolated server on another port with every FranchiseX model routed to a test database, \`FRANCHISEX_OTP_DEBUG=1\`, then scripted calls per role (sign-up, refresh rotation, reuse detection, logout, IDOR, uploads, EMI, payments, dashboards). 169 checks pass.
- UI: headless Chrome per role over every screen + a referral-form flow (fill, upload, submit, reload, logout + Back). 21 flow checks pass.
`);
fs.writeFileSync(path.join(__dirname, 'franchisex-api.md'), md.join('\n'));

// ── OpenAPI 3 ────────────────────────────────────────────────────────────────
const paths = {};
let tag = '';
for (const row of E) {
  if (row.length === 1) {
    tag = row[0];
    continue;
  }
  const [m, p, a, r, s, b, out] = row;
  const oaPath = p.replace(/:([A-Za-z]+)/g, '{$1}');
  const params = [...p.matchAll(/:([A-Za-z]+)/g)].map((x) => ({ name: x[1], in: 'path', required: true, schema: { type: 'string' } }));
  const op = {
    tags: [tag],
    summary: s.split('. ')[0],
    description: `${s}\n\nAccess: ${a}. Roles / permission: ${r}.${b && b !== '-' ? `\n\nInput: ${b}` : ''}\n\nResult: ${out}`,
    parameters: params,
    responses: { 200: { description: out }, 400: { description: 'Invalid input' }, 401: { description: 'Not signed in' }, 403: { description: 'Role not allowed' }, 404: { description: 'Not found or outside your scope' } },
  };
  if (a === 'token' || a === 'cookie/token') op.security = [{ bearer: [] }];
  if (a === 'cookie') op.security = [{ refreshCookie: [] }];
  if (['POST', 'PATCH'].includes(m) && b && b !== '-') op.requestBody = { content: { [p.includes('/documents/:kind') && m === 'POST' && !p.endsWith('review') && !p.endsWith('open') ? 'multipart/form-data' : 'application/json']: { schema: { type: 'object', description: b } } } };
  paths[oaPath] = paths[oaPath] || {};
  paths[oaPath][m.toLowerCase()] = op;
}
const openapi = {
  openapi: '3.0.3',
  info: { title: 'FranchiseX API', version: '1.0.0', description: 'Website + Franchise & Referral CRM API. See franchisex-api.md.' },
  servers: [{ url: 'http://localhost:8888/api/franchisex-public' }, { url: 'https://clcone.careerlabconsulting.com/api/franchisex-public' }],
  components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, refreshCookie: { type: 'apiKey', in: 'cookie', name: 'fx_rt' } } },
  paths,
};
fs.writeFileSync(path.join(__dirname, 'franchisex-openapi.json'), JSON.stringify(openapi, null, 2));
console.log(`docs written: ${E.filter((r) => r.length > 1).length} endpoints`);
