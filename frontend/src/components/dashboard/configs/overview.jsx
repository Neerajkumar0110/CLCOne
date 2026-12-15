export default {
  module: "overview",
  title: "Executive Overview",
  subtitle: "Company-wide pipeline, revenue and delivery at a glance",
  businessTypeMode: "team",
  // `link` (2026-12-06): clicking a card / ratio opens the page with ALL that
  // data, already filtered by this dashboard's dates / team / person / source.
  kpis: [
    { key: "leads", label: "Total Leads", fmt: "int", link: { to: "/sales/leads" } },
    { key: "students", label: "New Candidates", fmt: "int", link: { to: "/lms/students" } },
    { key: "connected", label: "Calls Connected", fmt: "int", link: { to: "/calling?tab=history", params: { status: "connected" } } },
    { key: "wonDeals", label: "Deals Won", fmt: "int", link: { to: "/sales/deals", params: { filter: "stage", equal: "Closed Won" } } },
    { key: "revenue", label: "Revenue (paid)", fmt: "money", link: { to: "/sales/orders", params: { filter: "paymentStatus", equal: "Paid" } } },
    { key: "pipelineValue", label: "Open Pipeline Value", fmt: "money", link: { to: "/sales/deals" } },
    { key: "orders", label: "Total Orders", fmt: "int", link: { to: "/sales/orders" } },
    { key: "lostDeals", label: "Lost Deals", fmt: "int", positiveWhenDown: true, link: { to: "/sales/deals", params: { filter: "stage", equal: "Closed Lost" } } },
  ],
  ratios: [
    { key: "leadToEnrolled", label: "Lead → Enrolled", link: { to: "/sales/leads", params: { stage: "Enrolled" } } },
    { key: "callConnect", label: "Call connect", link: { to: "/calling?tab=history" } },
    { key: "dealWin", label: "Deal win", link: { to: "/sales/deals", params: { filter: "stage", equal: "Closed Won" } } },
    { key: "quoteAcceptance", label: "Quote acceptance", link: { to: "/sales/quotes", params: { filter: "status", equal: "Accepted" } } },
    { key: "orderFulfilment", label: "Order fulfilment", link: { to: "/sales/orders" } },
  ],
  charts: [
    { key: "trend", title: "Activity Trend", kind: "line", span: 2 },
    { key: "revenueByMonth", title: "Revenue by Period", kind: "bar" },
    { key: "dealsByStage", title: "Deals by Stage", kind: "donut" },
    { key: "companyFunnel", title: "Company Funnel", kind: "bar" },
  ],
  funnel: {
    title: "Lead → Enrolment Funnel",
    stages: [
      { key: "new", label: "Leads", drill: { field: "stage", op: "eq", value: "New Lead", label: "New leads" } },
      { key: "contacted", label: "Contacted" },
      { key: "qualified", label: "Qualified" },
      { key: "meeting", label: "Demo Booking" },
      { key: "enrolled", label: "Enrolled", drill: { field: "stage", op: "eq", value: "Enrolled", label: "Enrolled" } },
    ],
  },
  table: {
    mode: "client",
    columns: [
      { key: "name", label: "Lead", type: "text" },
      { key: "phone", label: "Phone", type: "text" },
      { key: "source", label: "Source", type: "text" },
      { key: "stage", label: "Stage", type: "badge" },
      { key: "assignedUserName", label: "Owner", type: "text" },
      { key: "team", label: "Team", type: "text" },
      { key: "created", label: "Created", type: "date" },
    ],
    rowActions: { view: true, edit: "/sales/leads", delete: false },
  },
  filterDrawer: [
    { key: "source", label: "Lead source", kind: "multiselect", options: "@sources" },
    // Single-select, not multiselect: these two map straight onto the
    // backend's ?team=/?agent= narrowing (services/access/salesScope.js),
    // which only ever accepts one team / one person at a time. Only
    // Owner/Super Admin/Admin/Sales Manager/Team Manager actually get to use
    // them to narrow their company-wide view — everyone else is already
    // force-scoped server-side to their own team (or themselves), so picking
    // a value here is a no-op for them, not a way to see someone else's data.
    { key: "team", label: "Team", kind: "select", options: "@teams" },
    // Expandable org-chart tree instead of a flat list — expand "Team
    // Manager" to see the Team Leaders under them, and so on. See
    // utils/orgTree.js + backend's services/access/salesHierarchy.js.
    { key: "agent", label: "Person", kind: "tree", options: "@orgTree" },
  ],
};
