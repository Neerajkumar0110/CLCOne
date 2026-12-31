import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { PlusOutlined, ProfileOutlined } from "@ant-design/icons";
import { useSelector } from "react-redux";
import NewTicketModal from "@/components/NewTicketModal";
import { useTickets } from "@/context/ticketsContext";
import { selectCurrentAdmin } from "@/redux/auth/selectors";
import DashboardShell from "@/components/dashboard/DashboardShell";
import { DASH_CONFIGS } from "@/components/dashboard/configs";
import TabsOverview from "@/components/dashboard/TabsOverview";

// Route "/" — the executive overview on the shared analytics shell. The
// Raise-Ticket / My-Tickets shortcuts from the previous dashboard are kept as
// header actions.
//
// A Support-role user has no sales pipeline of their own — the company-wide
// "overview" module (calls/leads/deals) always scopes them down to their
// auto-created "Support" team, which owns zero of that data, so it rendered
// an all-zero dashboard. They get their own page instead (2026-12-31): every
// sidebar tab together — LMS, Support Manager, Admin & Ops — in mixed pie /
// bar / line charts, with the clicked rows and filters at the bottom
// (components/dashboard/TabsOverview.jsx). The ticket and LMS dashboards that
// used to be stacked here are gone for this role.

// "Good Morning, Mamta Kumari" instead of a generic "Executive Overview" —
// based on the viewer's own local clock, not a fixed server timezone, since
// it's a greeting for whoever's actually looking at the screen right now.
function greetingFor(date) {
  const h = date.getHours();
  if (h < 12) return "Good Morning";
  if (h < 17) return "Good Afternoon";
  return "Good Evening";
}

export default function Dashboard() {
  const navigate = useNavigate();
  const currentAdmin = useSelector(selectCurrentAdmin);
  const { tickets, addTicket } = useTickets();
  const [ticketOpen, setTicketOpen] = useState(false);
  const isSupport = currentAdmin?.role === "Support";

  const fullName = [currentAdmin?.name, currentAdmin?.surname].filter(Boolean).join(" ");
  const baseConfig = isSupport ? DASH_CONFIGS.support : DASH_CONFIGS.overview;
  const greetedConfig = {
    ...baseConfig,
    title: fullName ? `${greetingFor(new Date())}, ${fullName}` : baseConfig.title,
    // a scoped role (Team Leader, Executive…) sees its own / its team's figures, not the company's (2026-12-06)
    subtitle: currentAdmin?.role
      ? `${currentAdmin.role} · ${["owner", "Super Admin", "Admin", "Sales Manager", "Team Manager"].includes(currentAdmin.role) || isSupport ? baseConfig.subtitle : currentAdmin.role === "Team Leader" ? "Your team's pipeline, revenue and delivery — pick one person in Filters › Person" : "Your pipeline, revenue and delivery at a glance"}`
      : baseConfig.subtitle,
  };

  const myOpen = tickets.filter(
    (t) => t.createdBy === currentAdmin?._id && t.status !== "Resolved"
  ).length;

  const raiseTicketActions = (
    <>
      {/* Support works every ticket from its own Tickets tab — no "My Tickets" here (user ask 2026-12-04) */}
      {!isSupport && (
        <button type="button" className="hub-btn" onClick={() => navigate("/support")}>
          <ProfileOutlined /> My Tickets{myOpen ? ` (${myOpen})` : ""}
        </button>
      )}
      {/* Support works tickets — it doesn't raise them. */}
      {!isSupport && (
        <button type="button" className="hub-btn hub-btn-primary" onClick={() => setTicketOpen(true)}>
          <PlusOutlined /> Raise Ticket
        </button>
      )}
    </>
  );

  // Support (user ask 2026-12-31): the ticket dashboard + the LMS section are replaced by ONE
  // page over every sidebar tab — mixed pie / bar / line charts, and the clicked data at the
  // bottom with filters (components/dashboard/TabsOverview.jsx)
  // HR (user ask 2026-12-31): the same page over HR's own sidebar (HRMS 360 groups)
  if (currentAdmin?.role === "HR") {
    return (
      <TabsOverview
        set="hr"
        title={fullName ? `${greetingFor(new Date())}, ${fullName}` : "Dashboard"}
        subtitle="Every HR tab in one place — people, hiring, attendance, leave, payroll, performance, assets, exits and more. Click any chart, tile or legend and its rows open at the bottom with filters."
      />
    );
  }
  if (isSupport) {
    return (
      <TabsOverview
        title={fullName ? `${greetingFor(new Date())}, ${fullName}` : "Dashboard"}
        subtitle="Every tab of your sidebar in one place — tickets, internships, learners, projects, assessments and more. Click any chart, tile or legend and its rows open at the bottom with filters."
      />
    );
  }

  return (
    <>
      <DashboardShell module="overview" config={greetedConfig} live extraActions={raiseTicketActions} />
      <NewTicketModal open={ticketOpen} onClose={() => setTicketOpen(false)} onAdd={addTicket} />
    </>
  );
}
