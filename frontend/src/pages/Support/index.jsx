import React, { useEffect, useState } from "react";
import SlaTimer from '@/components/SlaTimer';
import '@/pages/Lms/SMBoards/tickets.css';
import { useSelector } from "react-redux";
import HubTabs from "@/components/HubTabs";
import HubModal from "@/components/HubModal";
import { request } from "@/request";
import { BASE_URL } from "@/config/serverApiConfig";
import { BorderTrail } from "@/components/ui/border-trail";
import { TICKET_CATEGORY_MODULES, FULL_ACCESS_ROLES } from "@/config/permissionModules";
import { selectCurrentAdmin } from "@/redux/auth/selectors";
import { usePermission } from "@/context/permissionContext";

// Who gets the admin view (every module's tickets, every raiser, editable
// status) — mirrors backend/.../ticketController/scope.js. Everyone else
// only ever sees tickets they personally raised, with status shown read-only.
const TICKET_FULL_ACCESS_ROLES = [...FULL_ACCESS_ROLES, "Support"];
import {
  AppstoreOutlined,
  DashboardOutlined,
  CustomerServiceOutlined,
  PhoneOutlined,
  TrophyOutlined,
  SolutionOutlined,
  ContainerOutlined,
  CreditCardOutlined,
  BarChartOutlined,
  TeamOutlined,
  MessageOutlined,
  FundOutlined,
  SettingOutlined,
  ReconciliationOutlined,
  GithubOutlined,
  CloudServerOutlined,
} from "@ant-design/icons";

const ALL_TAB = "All";
const PAGE_SIZE = 10;

// Keeps the Subject column skimmable — full text is one click away in the
// ticket detail modal.
const SUBJECT_WORD_LIMIT = 10;
function truncateWords(text, limit) {
  if (!text) return "";
  const words = text.trim().split(/\s+/);
  if (words.length <= limit) return text;
  return words.slice(0, limit).join(" ") + "…";
}

function mapTicket(t) {
  return {
    id: t._id,
    // Same number the ticket emails and the student panel show
    // (backend config/supportTickets.js ticketNo).
    code: `TKT-${t._id.slice(-6).toUpperCase()}`,
    subject: t.subject,
    description: t.description || "",
    category: t.category,
    priority: t.priority,
    status: t.status,
    raisedBy: t.raisedByName || "—",
    raisedByEmail: t.raisedByEmail || "",
    raisedByPhone: t.raisedByPhone || "",
    fromStudent: t.source === "student",
    payment: t.payment ? t.paymentSnapshot || null : null,
    resolutionNote: t.resolutionNote || "",
    // learner ticket (LMS L9): which session/test/project, expected result, screenshots
    reference: t.reference || "",
    expected: t.expected || "",
    attachments: t.attachments || [],
    resolvedBy: t.resolvedByName || "",
    resolvedAt: t.resolvedAt ? new Date(t.resolvedAt).toLocaleString() : "",
    date: t.created ? new Date(t.created).toLocaleString() : "",
    createdAt: t.created,
    slaDueAt: t.slaDueAt,
  };
}

const inr = (n) => (typeof n === "number" ? `₹${n.toLocaleString("en-IN")}` : "—");

// Tickets raised by candidates from the LMS panel (Help & Support) — their
// categories (Payment / Fees, Live Class, …) aren't CRM modules, so they get
// their own tab instead of one per category.
const CANDIDATE_TAB = "Candidate Tickets";

// Same icon each module uses in the sidebar (NavigationContainer.jsx) — kept
// in sync manually so a ticket's tab here is instantly recognizable.
const MODULE_ICONS = {
  Dashboard: <DashboardOutlined />,
  Customer: <CustomerServiceOutlined />,
  Calls: <PhoneOutlined />,
  Performance: <TrophyOutlined />,
  Leads: <SolutionOutlined />,
  Invoices: <ContainerOutlined />,
  Payments: <CreditCardOutlined />,
  Reports: <BarChartOutlined />,
  "User Management": <TeamOutlined />,
  Communication: <MessageOutlined />,
  Finance: <FundOutlined />,
  Settings: <SettingOutlined />,
  About: <ReconciliationOutlined />,
  "Git Management": <GithubOutlined />,
  "Vercel Management": <CloudServerOutlined />,
};

const TICKET_STATUS_META = {
  Open: "hub-badge-red",
  "In Progress": "hub-badge-yellow",
  Resolved: "hub-badge-green",
};

const TICKET_PRIORITY_META = {
  Low: "hub-badge-gray",
  Medium: "hub-badge-blue",
  High: "hub-badge-yellow",
  Urgent: "hub-badge-red",
};

// One module's ticket queue — every module tab on this page renders this
// same panel, just scoped to its own category. The "All" tab passes
// category === ALL_TAB and skips that filter, adding a Category column
// instead so each row's module is still visible.
//
// Backed by GET /api/ticket/list?category=&status=&page=&items= (a custom
// override — the generic list endpoint only supports one filter field at a
// time, and this page needs category + status together) instead of the
// shared ticketsContext's full unpaginated fetch, so this stays fast no
// matter how many tickets pile up over time.
function ModuleTicketsPanel({ category, onStatusChange, canManage }) {
  const isCandidates = category === CANDIDATE_TAB;
  const isAll = category === ALL_TAB || isCandidates;
  const [statusFilter, setStatusFilter] = useState("All");
  const [q, setQ] = useState("");
  const [viewTicket, setViewTicket] = useState(null);
  // Resolving asks for an optional note — it goes to the raiser in the
  // "resolved" email and shows on their ticket.
  const [resolving, setResolving] = useState(null);
  const [resolutionNote, setResolutionNote] = useState("");
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [count, setCount] = useState(0);
  const [stats, setStats] = useState({ Open: 0, "In Progress": 0, Resolved: 0 });


  const loadPage = async (targetPage) => {
    setLoading(true);
    const options = { page: targetPage, items: PAGE_SIZE, status: statusFilter };
    if (isCandidates) options.source = "student";
    else if (!isAll) options.category = category;
    const query = new URLSearchParams(options).toString();
    const res = await request.get({ entity: `ticket/list?${query}` });
    if (res?.success) {
      setTickets(res.result.map(mapTicket));
      setPage(res.pagination.page);
      setPages(res.pagination.pages);
      setCount(res.pagination.count);
    } else {
      setTickets([]);
    }
    setLoading(false);
  };

  const loadStats = async () => {
    const query = isCandidates ? "?source=student" : isAll ? "" : `?category=${encodeURIComponent(category)}`;
    const res = await request.get({ entity: `ticket/stats${query}` });
    if (res?.success) setStats(res.result);
  };

  useEffect(() => {
    loadPage(1);
    loadStats();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, statusFilter]);

  const updateStatus = async (ticketId, newStatus, extra = {}) => {
    if (newStatus === "Resolved" && !extra.confirmed) {
      setResolutionNote("");
      setResolving(tickets.find((t) => t.id === ticketId) || null);
      return;
    }
    const jsonData = { status: newStatus, ...(extra.resolutionNote ? { resolutionNote: extra.resolutionNote } : {}) };
    setTickets((prev) => prev.map((t) => (t.id === ticketId ? { ...t, status: newStatus, ...jsonData } : t)));
    await request.update({ entity: "ticket", id: ticketId, jsonData });
    loadStats();
    onStatusChange?.();
  };

  // search box — narrows the tickets already on this page (code, subject, message, raiser)
  const qq = q.trim().toLowerCase();
  const shown = qq
    ? tickets.filter((t) => [t.code, t.subject, t.description, t.raisedBy, t.raisedByEmail, t.category].some((v) => String(v || "").toLowerCase().includes(qq)))
    : tickets;
  const total = (stats.Open || 0) + (stats["In Progress"] || 0) + (stats.Resolved || 0);
  const CARDS = [
    ["All", "All tickets", total, "every status", "c-unas"],
    ["Open", "Open", stats.Open || 0, "waiting for an answer", "c-open"],
    ["In Progress", "In progress", stats["In Progress"] || 0, "being worked on", "c-soon"],
    ["Resolved", "Resolved", stats.Resolved || 0, "closed with an answer", "c-done"],
  ];
  const ST = { Open: "new", "In Progress": "prog", Resolved: "done" };
  const pageNums = [];
  for (let p = 1; p <= pages; p += 1) {
    if (p === 1 || p === pages || Math.abs(p - page) <= 1) pageNums.push(p);
    else if (pageNums[pageNums.length - 1] !== "…") pageNums.push("…");
  }

  return (
    <div className="tq">
      {/* summary cards — click one to filter (same look as Support Manager › Tickets) */}
      <div className="tq-cards four" role="tablist" aria-label="Ticket status">
        {CARDS.map(([k, label, n, sub, cls]) => (
          <button key={k} type="button" role="tab" aria-selected={statusFilter === k} className={`tq-card ${cls}${statusFilter === k ? " on" : ""}`} onClick={() => setStatusFilter(k)}>
            <b>{n}</b>
            <span>{label}</span>
            <small>{sub}</small>
          </button>
        ))}
      </div>

      <div className="hub-card" style={{ padding: 0, overflow: "hidden" }}>
        <div className="tq-bar" style={{ padding: "14px 16px", borderBottom: "1px solid #e2e8f0" }}>
          <b style={{ fontSize: 15, flex: "none" }}>{isCandidates ? CANDIDATE_TAB : `${isAll ? "All" : category} tickets`}</b>
          <input
            className="hub-input tq-search"
            style={{ height: 38 }}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search ticket no., subject, message or name…"
            aria-label="Search tickets"
          />
          <span className="tq-count">{count} ticket{count === 1 ? "" : "s"}{statusFilter !== "All" ? ` · ${statusFilter}` : ""}</span>
        </div>

        {loading ? (
          <div className="tq-empty">Loading tickets…</div>
        ) : shown.length === 0 ? (
          <div className="tq-empty">
            <b>No tickets here</b>
            {qq ? "Nothing on this page matches your search." : `No ${isAll ? "" : `${category} `}tickets in this status.`}
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="tq-table" style={{ minWidth: 860 }}>
              <colgroup>
                <col style={{ width: "34%" }} />
                <col style={{ width: "18%" }} />
                <col style={{ width: "11%" }} />
                <col style={{ width: "14%" }} />
                <col style={{ width: "11%" }} />
                <col style={{ width: "12%" }} />
              </colgroup>
              <thead>
                <tr>
                  <th>Ticket</th>
                  <th>Raised by</th>
                  <th>Priority</th>
                  <th title="Every ticket must be solved within 48 hours">Time left (48h)</th>
                  <th>Date</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((t) => (
                  <tr
                    key={t.id}
                    tabIndex={0}
                    className={t.status === "Resolved" ? "done" : ""}
                    onClick={() => setViewTicket(t)}
                    onKeyDown={(e) => e.key === "Enter" && setViewTicket(t)}
                  >
                    <td>
                      <div className="tq-subj">
                        <span className="tq-code">{t.code}</span>
                        <b>{isAll && <span className="tq-cat">{t.category}</span>}{truncateWords(t.subject, SUBJECT_WORD_LIMIT)}</b>
                        {t.description ? <span className="tq-desc">{t.description}</span> : null}
                      </div>
                    </td>
                    <td>
                      <div className="tq-who">
                        <b>{t.raisedBy}</b>
                        {t.raisedByEmail ? <small>{t.raisedByEmail}</small> : null}
                        {t.fromStudent && <span className="tq-tag">Candidate</span>}
                        {t.payment && <span className="tq-tag staff">{inr(t.payment.amount)}</span>}
                      </div>
                    </td>
                    <td><span className={`tq-pri ${t.priority}`}><i />{t.priority}</span></td>
                    <td><SlaTimer created={t.createdAt} slaDueAt={t.slaDueAt} status={t.status} /></td>
                    <td style={{ fontSize: 12, color: "#64748b" }}>{t.date}</td>
                    <td onClick={(e) => e.stopPropagation()}>
                      {canManage ? (
                        <select className="hub-select" value={t.status} onChange={(e) => updateStatus(t.id, e.target.value)} aria-label={`Status of ${t.code}`}>
                          {Object.keys(TICKET_STATUS_META).map((st) => (
                            <option key={st} value={st}>{st}</option>
                          ))}
                        </select>
                      ) : (
                        <div className="tq-st"><span className={ST[t.status] || ""}>{t.status}</span></div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pages > 1 && (
          <div className="tq-pager">
            <span>Page {page} of {pages} · {count} tickets</span>
            <div className="tq-pages" role="navigation" aria-label="Pages">
              <button type="button" disabled={page <= 1} onClick={() => loadPage(page - 1)} aria-label="Previous page">‹</button>
              {pageNums.map((p, i) => (p === "…" ? <span key={`g${i}`} className="tq-gap">…</span> : (
                <button key={p} type="button" className={p === page ? "on" : ""} aria-current={p === page ? "page" : undefined} onClick={() => loadPage(p)}>{p}</button>
              )))}
              <button type="button" disabled={page >= pages} onClick={() => loadPage(page + 1)} aria-label="Next page">›</button>
            </div>
          </div>
        )}
      </div>

      <HubModal
        open={!!viewTicket}
        onClose={() => setViewTicket(null)}
        title={viewTicket?.code}
        subtitle={viewTicket?.category}
        width={520}
      >
        {viewTicket && (
          <div className="hub-stack" style={{ gap: 0 }}>
            <div className="hub-form-row">
              <label>Subject</label>
              <div>{viewTicket.subject}</div>
            </div>
            <div className="hub-grid-2">
              <div className="hub-form-row">
                <label>Priority</label>
                <div>
                  <span className={`hub-badge ${TICKET_PRIORITY_META[viewTicket.priority]}`}>{viewTicket.priority}</span>
                </div>
              </div>
              <div className="hub-form-row">
                <label>Status</label>
                <div>
                  <span className={`hub-badge ${TICKET_STATUS_META[viewTicket.status]}`}>{viewTicket.status}</span>
                </div>
              </div>
            </div>
            <div className="hub-form-row">
              <label>Raised By</label>
              <div>
                {viewTicket.raisedBy}
                {viewTicket.fromStudent ? " (Candidate)" : ""} · {viewTicket.date}
                {(viewTicket.raisedByEmail || viewTicket.raisedByPhone) && (
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                    {[viewTicket.raisedByEmail, viewTicket.raisedByPhone].filter(Boolean).join(" · ")}
                  </div>
                )}
              </div>
            </div>
            <div className="hub-form-row">
              <label>Message</label>
              <div>{viewTicket.description || "No additional details provided."}</div>
            </div>
            {viewTicket.reference && (
              <div className="hub-form-row">
                <label>Session / test / project</label>
                <div>{viewTicket.reference}</div>
              </div>
            )}
            {viewTicket.expected && (
              <div className="hub-form-row">
                <label>Expected</label>
                <div>{viewTicket.expected}</div>
              </div>
            )}
            {viewTicket.attachments.length > 0 && (
              <div className="hub-form-row">
                <label>Screenshots</label>
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  {viewTicket.attachments.map((a) => (
                    <a key={a.url} href={`${BASE_URL}${a.url}`} target="_blank" rel="noopener noreferrer">{a.name}</a>
                  ))}
                </div>
              </div>
            )}
            {viewTicket.payment && (
              <div className="hub-form-row">
                <label>Payment</label>
                <div>
                  {inr(viewTicket.payment.amount)}
                  {viewTicket.payment.installmentCount > 1
                    ? ` · installment ${viewTicket.payment.installmentNo} of ${viewTicket.payment.installmentCount}`
                    : ""}{" "}
                  · {viewTicket.payment.status}
                  {viewTicket.payment.course ? ` · ${viewTicket.payment.course}` : ""}
                  {viewTicket.payment.paidAt ? ` · paid ${new Date(viewTicket.payment.paidAt).toLocaleString()}` : ""}
                  {viewTicket.payment.razorpayPaymentId && (
                    <div style={{ fontSize: 12.5, fontWeight: 600 }}>Razorpay ID: {viewTicket.payment.razorpayPaymentId}</div>
                  )}
                </div>
              </div>
            )}
            {viewTicket.status === "Resolved" && (viewTicket.resolutionNote || viewTicket.resolvedBy) && (
              <div className="hub-form-row">
                <label>Resolution</label>
                <div>
                  {viewTicket.resolutionNote || "—"}
                  {viewTicket.resolvedBy && (
                    <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                      {viewTicket.resolvedBy}
                      {viewTicket.resolvedAt ? ` · ${viewTicket.resolvedAt}` : ""}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </HubModal>

      <HubModal
        open={!!resolving}
        onClose={() => setResolving(null)}
        title={`Resolve ${resolving?.code || ""}`}
        subtitle={resolving?.subject}
        width={480}
        footer={
          <>
            <button type="button" className="hub-btn" onClick={() => setResolving(null)}>Cancel</button>
            <button
              type="button"
              className="hub-btn hub-btn-primary"
              onClick={() => {
                const t = resolving;
                setResolving(null);
                updateStatus(t.id, "Resolved", { confirmed: true, resolutionNote: resolutionNote.trim() });
              }}
            >
              Mark Resolved
            </button>
          </>
        }
      >
        <div className="hub-form-row">
          <label>Resolution note (sent to {resolving?.raisedBy || "the raiser"})</label>
          <textarea
            className="hub-input"
            rows={4}
            value={resolutionNote}
            onChange={(e) => setResolutionNote(e.target.value)}
            placeholder="e.g. Your payment of ₹5,000 is confirmed and your fee status is updated."
          />
          <span style={{ fontSize: 11.5, color: "#8c8c8c" }}>
            They get an email and a live notification once you mark it resolved.
          </span>
        </div>
      </HubModal>
    </div>
  );
}

// every department except Support / owner / admins (user ask 2026-12-21): the
// tickets that came to them or their team + the ones they raised
const DeptTickets = React.lazy(() => import("@/pages/Lms/SMBoards/DeptTickets"));
export default function Support() {
  const role = (useSelector(selectCurrentAdmin) || {}).role;
  if (role && !TICKET_FULL_ACCESS_ROLES.includes(role) && role !== "Student") {
    return <React.Suspense fallback={null}><DeptTickets /></React.Suspense>;
  }
  return <SupportBoard />;
}

function SupportBoard() {
  const currentAdmin = useSelector(selectCurrentAdmin);
  const canManage = TICKET_FULL_ACCESS_ROLES.includes(currentAdmin?.role);
  const { canView } = usePermission();
  // A regular user can only ever have raised a ticket about a module they
  // themselves can open — showing every module in the app (HRMS, Git
  // Management, Vercel Management, ...) as a filter tab here is just
  // clutter for them. Support/management (canManage) still see every
  // category, since triaging tickets from ANY module is their whole job.
  const visibleCategoryModules = canManage
    ? TICKET_CATEGORY_MODULES
    : TICKET_CATEGORY_MODULES.filter((mod) => canView(mod));
  const [tab, setTab] = useState(ALL_TAB);
  const [categoryCounts, setCategoryCounts] = useState({});

  const loadCategoryCounts = async () => {
    const res = await request.get({ entity: "ticket/category-counts" });
    if (res?.success) setCategoryCounts(res.result);
  };

  useEffect(() => {
    loadCategoryCounts();
  }, []);

  const allOpenCount = Object.entries(categoryCounts).reduce((sum, [k, n]) => (k === "__candidates" ? sum : sum + n), 0);

  return (
    <>
      <style>{`
        /* Support module UI refresh — scoped only to this page so light mode stays readable
           without changing the rest of the app. */
        .support-module-shell {
          background: #ffffff;
          border-radius: 22px;
          padding: 22px 20px 26px;
          border: 1px solid #e5e7eb;
          box-shadow: none;
        }

        .support-module-shell .hub-header h2,
        .support-module-shell .hub-card-header h3,
        .support-module-shell .hub-kpi-value,
        .support-module-shell .hub-table th,
        .support-module-shell .hub-table td,
        .support-module-shell .hub-form-row label,
        .support-module-shell .hub-form-row div,
        .support-module-shell .hub-pill-btn,
        .support-module-shell .hub-tab,
        .support-module-shell .hub-btn,
        .support-module-shell .hub-empty,
        .support-module-shell .hub-link-btn {
          color: #111827 !important;
          font-weight: 800 !important;
        }

        .support-module-shell .hub-header p,
        .support-module-shell .hub-kpi-label,
        .support-module-shell .hub-table th,
        .support-module-shell .hub-table td,
        .support-module-shell .hub-form-row label,
        .support-module-shell .hub-empty,
        .support-module-shell .hub-table-wrapper {
          color: #6b7280 !important;
        }

        .support-module-shell .hub-card,
        .support-module-shell .hub-kpi,
        .support-module-shell .hub-tabbar,
        .support-module-shell .hub-pill-filter,
        .support-module-shell .hub-table-wrapper,
        .support-module-shell .hub-table,
        .support-module-shell .hub-btn {
          background: #ffffff !important;
          border-color: #e5e7eb !important;
        }

        .support-module-shell .hub-kpi {
          border-radius: 18px;
          box-shadow: none;
        }

        .support-module-shell .hub-kpi:nth-child(1) {
          background: #ffffff;
        }

        .support-module-shell .hub-kpi:nth-child(2) {
          background: #ffffff;
        }

        .support-module-shell .hub-kpi:nth-child(3) {
          background: #ffffff;
        }

        .support-module-shell .hub-tabbar {
          border-radius: 16px;
          padding: 6px;
        }

        .support-module-shell .hub-tab {
          border-radius: 12px;
          background: transparent;
          font-weight: 800;
          color: #334155;
        }

        .support-module-shell .hub-tab.active {
          background: #111827;
          color: #ffffff !important;
          box-shadow: none;
        }

        .support-module-shell .hub-tab-count {
          font-weight: 800;
        }

        .support-module-shell .hub-pill-btn {
          border-radius: 999px;
          background: transparent;
          color: #334155;
          font-weight: 800;
        }

        .support-module-shell .hub-pill-btn.active {
          background: #111827;
          color: #ffffff !important;
        }

        .support-module-shell .hub-btn {
          border-radius: 12px;
          font-weight: 800;
          background: white;
          color: #0f172a;
        }

        .support-module-shell .hub-btn:hover {
          background: #f9fafb;
          color: #111827;
          border-color: #d1d5db;
        }

        .support-module-shell .hub-btn-primary {
          background: #111827;
          color: #ffffff !important;
          border-color: transparent;
        }

        .support-module-shell .hub-table thead th {
          background: #ffffff;
          color: #0f172a;
          font-weight: 800;
        }

        .support-module-shell .hub-table tbody tr:hover td {
          background: #f9fafb;
        }

        .support-module-shell .hub-link-btn {
          background: transparent;
          border: none;
          padding: 0;
          font-weight: 800;
          text-align: left;
        }

        .support-module-shell .hub-select {
          background: #ffffff;
          color: #0f172a;
          border-color: rgba(148, 163, 184, 0.42);
          font-weight: 700;
        }

        .support-module-shell .hub-badge {
          font-weight: 800;
        }

        /* Support module dark mode fix — these selectors intentionally come after
           the light-mode rules because the module styles use !important. */
        :root[data-theme='dark'] .support-module-shell {
          background: #000000;
          border-color: rgba(255, 255, 255, 0.4);
          box-shadow: none;
          color: #ffffff;
        }

        :root[data-theme='dark'] .support-module-shell .hub-card,
        :root[data-theme='dark'] .support-module-shell .hub-kpi,
        :root[data-theme='dark'] .support-module-shell .hub-tabbar,
        :root[data-theme='dark'] .support-module-shell .hub-pill-filter,
        :root[data-theme='dark'] .support-module-shell .hub-table-wrapper,
        :root[data-theme='dark'] .support-module-shell .hub-table,
        :root[data-theme='dark'] .support-module-shell .hub-btn,
        :root[data-theme='dark'] .support-module-shell .hub-select {
          background: #0b0b0b !important;
          border-color: rgba(255, 255, 255, 0.4) !important;
          color: #ffffff !important;
        }

        :root[data-theme='dark'] .support-module-shell .hub-kpi:nth-child(1) {
          background: #0b0b0b !important;
        }

        :root[data-theme='dark'] .support-module-shell .hub-kpi:nth-child(2) {
          background: #0b0b0b !important;
        }

        :root[data-theme='dark'] .support-module-shell .hub-kpi:nth-child(3) {
          background: #0b0b0b !important;
        }

        :root[data-theme='dark'] .support-module-shell .hub-header h2,
        :root[data-theme='dark'] .support-module-shell .hub-card-header h3,
        :root[data-theme='dark'] .support-module-shell .hub-kpi-value,
        :root[data-theme='dark'] .support-module-shell .hub-table th,
        :root[data-theme='dark'] .support-module-shell .hub-table td,
        :root[data-theme='dark'] .support-module-shell .hub-form-row label,
        :root[data-theme='dark'] .support-module-shell .hub-form-row div,
        :root[data-theme='dark'] .support-module-shell .hub-btn,
        :root[data-theme='dark'] .support-module-shell .hub-select,
        :root[data-theme='dark'] .support-module-shell .hub-empty,
        :root[data-theme='dark'] .support-module-shell .hub-link-btn {
          color: #ffffff !important;
        }

        :root[data-theme='dark'] .support-module-shell .hub-header p,
        :root[data-theme='dark'] .support-module-shell .hub-kpi-label,
        :root[data-theme='dark'] .support-module-shell .hub-table th,
        :root[data-theme='dark'] .support-module-shell .hub-table td,
        :root[data-theme='dark'] .support-module-shell .hub-form-row label,
        :root[data-theme='dark'] .support-module-shell .hub-empty,
        :root[data-theme='dark'] .support-module-shell .hub-table-wrapper {
          color: rgba(255, 255, 255, 0.4) !important;
        }

        :root[data-theme='dark'] .support-module-shell .hub-table thead th {
          background: #171717 !important;
          color: #ffffff !important;
        }

        :root[data-theme='dark'] .support-module-shell .hub-table tbody tr:hover td {
          background: rgba(255, 255, 255, 0.06) !important;
        }

        :root[data-theme='dark'] .support-module-shell .hub-tab,
        :root[data-theme='dark'] .support-module-shell .hub-pill-btn {
          background: transparent !important;
          color: rgba(255, 255, 255, 0.4) !important;
        }

        :root[data-theme='dark'] .support-module-shell .hub-tab.active,
        :root[data-theme='dark'] .support-module-shell .hub-pill-btn.active,
        :root[data-theme='dark'] .support-module-shell .hub-btn-primary {
          background: #171717 !important;
          color: #ffffff !important;
        }

        :root[data-theme='dark'] .support-module-shell .hub-btn:hover {
          background: #171717 !important;
          color: #ffffff !important;
          border-color: rgba(255, 255, 255, 0.4) !important;
        }
      `}</style>

      <div className="hub-page support-module-shell border-trail-shell">
        <BorderTrail className="bg-zinc-400 dark:bg-zinc-600" size={100} />
        <div className="hub-header">
          <div>
            <h2>Support</h2>
            <p>Every module's tickets, split out by where the issue actually is</p>
          </div>
        </div>

        <HubTabs
          tabs={[
            { key: ALL_TAB, label: ALL_TAB, icon: <AppstoreOutlined />, count: allOpenCount },
            ...(canManage
              ? [{ key: CANDIDATE_TAB, label: CANDIDATE_TAB, icon: <CustomerServiceOutlined />, count: categoryCounts.__candidates || 0 }]
              : []),
            ...visibleCategoryModules.map((mod) => ({
              key: mod,
              label: mod,
              icon: MODULE_ICONS[mod],
              count: categoryCounts[mod] || 0,
            })),
          ]}
          active={tab}
          onChange={setTab}
        />

        <ModuleTicketsPanel category={tab} onStatusChange={loadCategoryCounts} canManage={canManage} />
      </div>
    </>
  );
}
