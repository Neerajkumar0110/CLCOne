import { Fragment, jsx, jsxs } from "react/jsx-runtime";
import React, { useEffect, useState } from "react";
import { Tooltip, message } from "antd";
import HubModal from "@/components/HubModal";
import "./users.css";
import UserDetailModal from "./UserDetailModal";
import UserGrid from "./UserGrid";
import CandidateDetailModal from "@/pages/Lms/components/CandidateDetailModal";
import { request } from "@/request";
import { usePermission } from "@/context/permissionContext";
import {
  SafetyCertificateOutlined,
  MailOutlined,
  ReloadOutlined,
  UserAddOutlined,
  EditOutlined,
  DeleteOutlined,
  TeamOutlined,
  StopOutlined,
  CheckCircleOutlined,
  SearchOutlined,
  CloseOutlined,
  ApartmentOutlined,
  PlusOutlined
} from "@ant-design/icons";
import { PERMISSION_MODULES } from "@/config/permissionModules";
import { buildDefaultMatrix, fillMatrixDefaults } from "@/config/defaultPermissionMatrix";
import {
  permissionKeyFor,
  LMS_PANEL_ROLES,
  ROLES,
  KNOWN_NON_SELECTABLE_ROLES,
  FINANCE_SUB_ROLES,
  BUSINESS_NAMES,
  BUSINESS_SEGMENTS,
  DEPARTMENT_ROLES,
  ROLE_DEPARTMENT,
  MANAGER_TEAM_ROLES,
  NO_TEAM_FIELD_ROLES,
  NO_EDIT_ROLES,
  BELOW_TEAM_MANAGER_ROLES,
  ROLE_ALIASES,
  DEFAULT_FALLBACK_ROLE,
  SALES_ROLE_PARENT
} from "@/config/roles";
const AVATAR_COLORS = ["#2563EB", "#722ED1", "#13C2C2", "#FA8C16", "#EB2F96", "#52C41A"];
function initialsOf(name) {
  return name.trim().split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase();
}
function colorFor(email) {
  let hash = 0;
  for (let i = 0; i < email.length; i++) hash = email.charCodeAt(i) + ((hash << 5) - hash);
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}
const roles = ROLES;
const ROLE_DISPLAY_LABEL = { Teacher: "Project Manager", Student: "Candidate" };
const roleDisplay = (r) => r && ROLE_DISPLAY_LABEL[r] || r;
function departmentsFor(roleOptions) {
  const allowed = new Set(roleOptions);
  const out = {};
  for (const [dept, list] of Object.entries(DEPARTMENT_ROLES)) {
    const filtered = list.filter((r) => allowed.has(r));
    if (filtered.length) out[dept] = filtered;
  }
  return out;
}
const modules = PERMISSION_MODULES;
const matrixRoles = [...KNOWN_NON_SELECTABLE_ROLES, ...roles];
function defaultMatrix() {
  return buildDefaultMatrix(matrixRoles);
}
async function fetchPermissionRecords(scope) {
  const res = await request.listAll({ entity: "permission" });
  const all = res?.success ? res.result : [];
  return all.filter((p) => p.scope === scope);
}
async function savePermissionRecord({ id, scope, key, matrix }) {
  if (id) {
    return request.update({ entity: "permission", id, jsonData: { matrix } });
  }
  return request.create({ entity: "permission", jsonData: { scope, key, matrix } });
}
const NO_TEAM = "__none__";
const NEW_TEAM = "__new__";
const NEW_TEAM_COLORS = ["#2563EB", "#7C3AED", "#0891B2", "#D97706", "#E11D48", "#16A34A"];
function useTeams() {
  const [teams, setTeams] = useState([]);
  const [teamsLoading, setTeamsLoading] = useState(true);
  const loadTeams = async () => {
    const res = await request.listAll({ entity: "team" });
    setTeams(res?.success ? res.result : []);
    setTeamsLoading(false);
  };
  useEffect(() => {
    loadTeams();
  }, []);
  const assignUserToTeam = async (userName, teamChoice, newTeamName) => {
    const currentTeam = teams.find((t) => t.members.includes(userName));
    if (currentTeam && currentTeam.name !== teamChoice) {
      await request.update({
        entity: "team",
        id: currentTeam._id,
        jsonData: { members: currentTeam.members.filter((m) => m !== userName) }
      });
    }
    if (teamChoice === NEW_TEAM) {
      if (newTeamName) {
        await request.create({
          entity: "team",
          jsonData: {
            name: newTeamName,
            lead: userName,
            members: [userName],
            color: NEW_TEAM_COLORS[teams.length % NEW_TEAM_COLORS.length]
          }
        });
      }
    } else if (teamChoice !== NO_TEAM && teamChoice) {
      const target = teams.find((t) => t.name === teamChoice);
      if (target && !target.members.includes(userName)) {
        await request.update({
          entity: "team",
          id: target._id,
          jsonData: { members: [...target.members, userName] }
        });
      }
    }
    await loadTeams();
  };
  return { teams, teamsLoading, loadTeams, assignUserToTeam };
}
function TeamsModal({ open, onClose, teams, allUsers, onAssignTeam, onTeamsChanged }) {
  const [newTeamName, setNewTeamName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const [picks, setPicks] = useState({});
  const [assigningEmail, setAssigningEmail] = useState("");
  useEffect(() => {
    if (open) {
      setNewTeamName("");
      setCreateError("");
      setPicks({});
    }
  }, [open]);
  if (!open) return null;
  const createTeam = async () => {
    if (!newTeamName.trim()) return;
    setCreating(true);
    setCreateError("");
    const res = await request.create({
      entity: "team",
      jsonData: {
        name: newTeamName.trim(),
        members: [],
        color: NEW_TEAM_COLORS[teams.length % NEW_TEAM_COLORS.length]
      }
    });
    setCreating(false);
    if (!res?.success) {
      setCreateError(res?.message || "Could not create team.");
      return;
    }
    setNewTeamName("");
    await onTeamsChanged?.();
  };
  const assign = async (user) => {
    const teamName = picks[user.email];
    if (!teamName) return;
    setAssigningEmail(user.email);
    await onAssignTeam(user.name, teamName, "");
    setAssigningEmail("");
    setPicks((p) => ({ ...p, [user.email]: "" }));
  };
  const unassigned = (allUsers ?? []).filter(
    (u) => BELOW_TEAM_MANAGER_ROLES.includes(u.role) && !teams.some((t) => t.members.includes(u.name))
  );
  const teamForUser = (u) => teams.find((t) => t.members.includes(u.name));
  const assignedElsewhere = (allUsers ?? []).filter(
    (u) => BELOW_TEAM_MANAGER_ROLES.includes(u.role) && teamForUser(u)
  );
  return /* @__PURE__ */ jsx(HubModal, { open, onClose, title: "Teams", width: 520, children: /* @__PURE__ */ jsxs("div", { className: "hub-stack", style: { gap: 20 }, children: [
    /* @__PURE__ */ jsxs("div", { children: [
      /* @__PURE__ */ jsx("label", { style: { fontSize: 12.5, fontWeight: 700, color: "var(--hub-text-soft)" }, children: "Create a new team" }),
      /* @__PURE__ */ jsxs("div", { style: { display: "flex", gap: 8, marginTop: 7 }, children: [
        /* @__PURE__ */ jsx(
          "input",
          {
            className: "hub-input",
            style: { flex: 1 },
            placeholder: "Team name",
            value: newTeamName,
            onChange: (e) => setNewTeamName(e.target.value),
            onKeyDown: (e) => e.key === "Enter" && createTeam()
          }
        ),
        /* @__PURE__ */ jsx(
          "button",
          {
            type: "button",
            className: "hub-btn hub-btn-primary",
            disabled: !newTeamName.trim() || creating,
            onClick: createTeam,
            children: creating ? "Creating\u2026" : "Create"
          }
        )
      ] }),
      createError && /* @__PURE__ */ jsx("div", { style: { color: "#d92d20", fontSize: 12.5, marginTop: 6 }, children: createError })
    ] }),
    /* @__PURE__ */ jsxs("div", { children: [
      /* @__PURE__ */ jsxs("label", { style: { fontSize: 12.5, fontWeight: 700, color: "var(--hub-text-soft)" }, children: [
        "All teams (",
        teams.length,
        ")"
      ] }),
      teams.length === 0 ? /* @__PURE__ */ jsx("div", { className: "hub-empty", style: { marginTop: 8 }, children: "No teams yet \u2014 create one above." }) : /* @__PURE__ */ jsx("div", { style: { display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }, children: teams.map((t) => /* @__PURE__ */ jsxs("span", { className: "hub-badge hub-badge-blue", children: [
        t.name,
        " \xB7 ",
        t.members.length
      ] }, t._id)) })
    ] }),
    /* @__PURE__ */ jsxs("div", { children: [
      /* @__PURE__ */ jsxs("label", { style: { fontSize: 12.5, fontWeight: 700, color: "var(--hub-text-soft)" }, children: [
        "Users without a team (",
        unassigned.length,
        ")"
      ] }),
      unassigned.length === 0 ? /* @__PURE__ */ jsx("div", { className: "hub-empty", style: { marginTop: 8 }, children: "Everyone eligible is already on a team." }) : /* @__PURE__ */ jsx("div", { style: { display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }, children: unassigned.map((u) => /* @__PURE__ */ jsxs("div", { style: { display: "flex", alignItems: "center", gap: 8 }, children: [
        /* @__PURE__ */ jsx("div", { className: "hub-avatar", style: { background: u.color }, children: u.init }),
        /* @__PURE__ */ jsxs("div", { style: { flex: 1, minWidth: 0 }, children: [
          /* @__PURE__ */ jsx("div", { style: { fontSize: 13.5, fontWeight: 600, color: "var(--hub-text)" }, children: u.name }),
          /* @__PURE__ */ jsx("div", { style: { fontSize: 12, color: "var(--hub-muted)" }, children: roleDisplay(u.role) })
        ] }),
        /* @__PURE__ */ jsxs(
          "select",
          {
            className: "hub-select",
            style: { width: 160 },
            value: picks[u.email] || "",
            onChange: (e) => setPicks((p) => ({ ...p, [u.email]: e.target.value })),
            children: [
              /* @__PURE__ */ jsx("option", { value: "", children: "Choose team\u2026" }),
              teams.map((t) => /* @__PURE__ */ jsx("option", { value: t.name, children: t.name }, t._id))
            ]
          }
        ),
        /* @__PURE__ */ jsx(
          "button",
          {
            type: "button",
            className: "hub-btn",
            disabled: !picks[u.email] || assigningEmail === u.email,
            onClick: () => assign(u),
            children: assigningEmail === u.email ? "Assigning\u2026" : "Assign"
          }
        )
      ] }, u.email)) })
    ] }),
    /* @__PURE__ */ jsxs("div", { children: [
      /* @__PURE__ */ jsxs("label", { style: { fontSize: 12.5, fontWeight: 700, color: "var(--hub-text-soft)" }, children: [
        "Move someone to a different team (",
        assignedElsewhere.length,
        ")"
      ] }),
      assignedElsewhere.length === 0 ? /* @__PURE__ */ jsx("div", { className: "hub-empty", style: { marginTop: 8 }, children: "No one eligible is on a team yet." }) : /* @__PURE__ */ jsx("div", { style: { display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }, children: assignedElsewhere.map((u) => {
        const current = teamForUser(u);
        return /* @__PURE__ */ jsxs("div", { style: { display: "flex", alignItems: "center", gap: 8 }, children: [
          /* @__PURE__ */ jsx("div", { className: "hub-avatar", style: { background: u.color }, children: u.init }),
          /* @__PURE__ */ jsxs("div", { style: { flex: 1, minWidth: 0 }, children: [
            /* @__PURE__ */ jsx("div", { style: { fontSize: 13.5, fontWeight: 600, color: "var(--hub-text)" }, children: u.name }),
            /* @__PURE__ */ jsxs("div", { style: { fontSize: 12, color: "var(--hub-muted)" }, children: [
              roleDisplay(u.role),
              " \xB7 currently ",
              current?.name || "\u2014"
            ] })
          ] }),
          /* @__PURE__ */ jsxs(
            "select",
            {
              className: "hub-select",
              style: { width: 160 },
              value: picks[u.email] || "",
              onChange: (e) => setPicks((p) => ({ ...p, [u.email]: e.target.value })),
              children: [
                /* @__PURE__ */ jsx("option", { value: "", children: "Move to\u2026" }),
                teams.filter((t) => t.name !== current?.name).map((t) => /* @__PURE__ */ jsx("option", { value: t.name, children: t.name }, t._id)),
                /* @__PURE__ */ jsx("option", { value: NO_TEAM, children: "No team" })
              ]
            }
          ),
          /* @__PURE__ */ jsx(
            "button",
            {
              type: "button",
              className: "hub-btn",
              disabled: !picks[u.email] || assigningEmail === u.email,
              onClick: () => assign(u),
              children: assigningEmail === u.email ? "Moving\u2026" : "Move"
            }
          )
        ] }, u.email);
      }) })
    ] })
  ] }) });
}
function ReportsToField({ role, value, onChange, allUsers, excludeEmail }) {
  const parentRole = SALES_ROLE_PARENT[role];
  if (!parentRole) return null;
  const candidates = (allUsers ?? []).filter((u) => u.role === parentRole && u.email !== excludeEmail);
  return /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
    /* @__PURE__ */ jsxs("label", { children: [
      "Reports To (",
      roleDisplay(parentRole),
      ")"
    ] }),
    /* @__PURE__ */ jsxs("select", { className: "hub-select", value: value || "", onChange: (e) => onChange(e.target.value), children: [
      /* @__PURE__ */ jsx("option", { value: "", children: "Not set yet" }),
      candidates.map((u) => /* @__PURE__ */ jsx("option", { value: u._id, children: u.name }, u._id))
    ] }),
    candidates.length === 0 && /* @__PURE__ */ jsxs("span", { style: { fontSize: 11.5, color: "#8c8c8c" }, children: [
      "No ",
      roleDisplay(parentRole),
      " exists yet \u2014 add one first, or leave this unset for now."
    ] })
  ] });
}
const isSalesDept = (role) => ROLE_DEPARTMENT[role] === "Sales";
const erpInviteable = (role) => !!role && !isSalesDept(role) && !["owner", "Super Admin", "Student"].includes(role);
function BusinessFields({ role, businessName, onBusinessName, businessSegment, onBusinessSegment }) {
  return /* @__PURE__ */ jsxs(Fragment, { children: [
    /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
      /* @__PURE__ */ jsx("label", { children: "Business Name" }),
      /* @__PURE__ */ jsxs("select", { className: "hub-select", value: businessName, onChange: (e) => onBusinessName(e.target.value), children: [
        /* @__PURE__ */ jsx("option", { value: "", children: "Select business\u2026" }),
        BUSINESS_NAMES.map((b) => /* @__PURE__ */ jsx("option", { value: b, children: b }, b))
      ] })
    ] }),
    isSalesDept(role) && /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
      /* @__PURE__ */ jsx("label", { children: "Business Segment" }),
      /* @__PURE__ */ jsxs("select", { className: "hub-select", value: businessSegment, onChange: (e) => onBusinessSegment(e.target.value), children: [
        /* @__PURE__ */ jsx("option", { value: "", children: "Select segment\u2026" }),
        BUSINESS_SEGMENTS.map((s) => /* @__PURE__ */ jsx("option", { value: s, children: s }, s))
      ] })
    ] })
  ] });
}
function AddUserModal({ open, onClose, onAdd, teams, initialRole, roleOptions = roles, allUsers }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState(initialRole || "Executive");
  const depts = departmentsFor(roleOptions);
  const [department, setDepartment] = useState(() => {
    const d = ROLE_DEPARTMENT[initialRole || "Executive"];
    return depts[d] ? d : Object.keys(depts)[0];
  });
  const [subRole, setSubRole] = useState(FINANCE_SUB_ROLES[0]);
  const [teamChoice, setTeamChoice] = useState(NO_TEAM);
  const [newTeamName, setNewTeamName] = useState("");
  const [reportsTo, setReportsTo] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [businessSegment, setBusinessSegment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const isManagerRole = MANAGER_TEAM_ROLES.includes(role);
  useEffect(() => {
    if (open) {
      const r = initialRole || "Executive";
      const d = ROLE_DEPARTMENT[r];
      setRole(r);
      setDepartment(depts[d] ? d : Object.keys(depts)[0]);
    }
  }, [open, initialRole]);
  useEffect(() => {
    if (NO_TEAM_FIELD_ROLES.includes(role) || !isManagerRole && teamChoice === NEW_TEAM) {
      setTeamChoice(NO_TEAM);
    }
    setReportsTo("");
  }, [role]);
  const onDepartmentChange = (d) => {
    setDepartment(d);
    setRole((depts[d] || [])[0] || role);
  };
  const reset = () => {
    setName("");
    setEmail("");
    setPhone("");
    setTeamChoice(NO_TEAM);
    setNewTeamName("");
    setReportsTo("");
    setFormError("");
    setSubRole(FINANCE_SUB_ROLES[0]);
    setBusinessName("");
    setBusinessSegment("");
  };
  const submit = async () => {
    if (!name.trim() || !email.trim() || !phone.trim()) return;
    if (teamChoice === NEW_TEAM && !newTeamName.trim()) return;
    if (!businessName) return setFormError("Please select a Business Name.");
    if (isSalesDept(role) && !businessSegment) return setFormError("Please select a Business Segment.");
    setSubmitting(true);
    setFormError("");
    const res = await request.create({
      entity: "admin",
      jsonData: {
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        role,
        ...role === "Finance" ? { subRole } : {},
        ...reportsTo ? { reportsTo } : {},
        businessName,
        ...isSalesDept(role) ? { businessSegment } : {}
      }
    });
    setSubmitting(false);
    if (!res?.success) {
      setFormError(res?.message || "Could not create user.");
      return;
    }
    const created = res.result;
    await onAdd(
      {
        _id: created._id,
        name: created.name,
        init: initialsOf(created.name),
        color: colorFor(created.email),
        email: created.email,
        role: created.role,
        subRole: created.subRole,
        enabled: created.enabled
      },
      { teamChoice, newTeamName: newTeamName.trim() }
    );
    reset();
    onClose();
  };
  return /* @__PURE__ */ jsxs(
    HubModal,
    {
      open,
      onClose: () => {
        reset();
        onClose();
      },
      title: "Add New User",
      width: 400,
      footer: /* @__PURE__ */ jsxs(Fragment, { children: [
        /* @__PURE__ */ jsx("button", { type: "button", className: "hub-btn", onClick: () => {
          reset();
          onClose();
        }, children: "Cancel" }),
        /* @__PURE__ */ jsx("button", { type: "button", className: "hub-btn hub-btn-primary", onClick: submit, disabled: submitting, children: submitting ? "Creating\u2026" : "Add User" })
      ] }),
      children: [
        formError && /* @__PURE__ */ jsx("div", { className: "hub-form-row", children: /* @__PURE__ */ jsx("span", { className: "hub-badge hub-badge-red", children: formError }) }),
        /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
          /* @__PURE__ */ jsx("label", { children: "Full Name" }),
          /* @__PURE__ */ jsx("input", { className: "hub-input", value: name, onChange: (e) => setName(e.target.value), placeholder: "e.g. Rohan Malhotra" })
        ] }),
        /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
          /* @__PURE__ */ jsx("label", { children: "Email" }),
          /* @__PURE__ */ jsx("input", { className: "hub-input", value: email, onChange: (e) => setEmail(e.target.value), placeholder: "name@careerlabconsulting.com" })
        ] }),
        /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
          /* @__PURE__ */ jsx("label", { children: "Phone Number" }),
          /* @__PURE__ */ jsx("input", { className: "hub-input", value: phone, onChange: (e) => setPhone(e.target.value), placeholder: "+91 98765 43210" })
        ] }),
        Object.keys(depts).length > 1 ? /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
          /* @__PURE__ */ jsx("label", { children: "Department" }),
          /* @__PURE__ */ jsx("select", { className: "hub-select", value: department, onChange: (e) => onDepartmentChange(e.target.value), children: Object.keys(depts).map((d) => /* @__PURE__ */ jsx("option", { value: d, children: d }, d)) })
        ] }) : /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
          /* @__PURE__ */ jsx("label", { children: "Department" }),
          /* @__PURE__ */ jsx("span", { className: "hub-badge hub-badge-blue", children: Object.keys(depts)[0] })
        ] }),
        (depts[department] || []).length > 1 && /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
          /* @__PURE__ */ jsx("label", { children: "Position" }),
          /* @__PURE__ */ jsx("select", { className: "hub-select", value: role, onChange: (e) => setRole(e.target.value), children: depts[department].map((r) => /* @__PURE__ */ jsx("option", { value: r, children: roleDisplay(r) }, r)) })
        ] }),
        role === "Finance" && /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
          /* @__PURE__ */ jsx("label", { children: "Finance Position" }),
          /* @__PURE__ */ jsx("select", { className: "hub-select", value: subRole, onChange: (e) => setSubRole(e.target.value), children: FINANCE_SUB_ROLES.map((r) => /* @__PURE__ */ jsx("option", { value: r, children: r }, r)) })
        ] }),
        /* @__PURE__ */ jsx(
          BusinessFields,
          {
            role,
            businessName,
            onBusinessName: setBusinessName,
            businessSegment,
            onBusinessSegment: setBusinessSegment
          }
        ),
        /* @__PURE__ */ jsx(ReportsToField, { role, value: reportsTo, onChange: setReportsTo, allUsers }),
        !NO_TEAM_FIELD_ROLES.includes(role) && /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
          /* @__PURE__ */ jsx("label", { children: "Team" }),
          /* @__PURE__ */ jsxs("select", { className: "hub-select", value: teamChoice, onChange: (e) => setTeamChoice(e.target.value), children: [
            /* @__PURE__ */ jsx("option", { value: NO_TEAM, children: "No team (assign later)" }),
            teams.map((t) => /* @__PURE__ */ jsx("option", { value: t.name, children: t.name }, t.name)),
            isManagerRole && /* @__PURE__ */ jsx("option", { value: NEW_TEAM, children: "+ Create New Team" })
          ] })
        ] }),
        isManagerRole && teamChoice === NEW_TEAM && /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
          /* @__PURE__ */ jsx("label", { children: "New Team Name" }),
          /* @__PURE__ */ jsx(
            "input",
            {
              className: "hub-input",
              value: newTeamName,
              onChange: (e) => setNewTeamName(e.target.value),
              placeholder: "e.g. Sales \u2014 West"
            }
          )
        ] })
      ]
    }
  );
}
function EditUserModal({ open, onClose, onSave, onReload, user, teams, allUsers, onAssignTeam, roleOptions = roles }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState(roles[0]);
  const depts = departmentsFor(roleOptions);
  const [department, setDepartment] = useState(Object.keys(depts)[0]);
  const [subRole, setSubRole] = useState(FINANCE_SUB_ROLES[0]);
  const [teamChoice, setTeamChoice] = useState(NO_TEAM);
  const [reportsTo, setReportsTo] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [businessSegment, setBusinessSegment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [assignEmail, setAssignEmail] = useState("");
  const [assignedNote, setAssignedNote] = useState("");
  const [d2, setD2] = useState({ dept: "", role: "", business: "", phone: "" });
  const [d2Busy, setD2Busy] = useState(false);
  const [d2Msg, setD2Msg] = useState(null);
  useEffect(() => {
    if (!user) return;
    setD2({ dept: "", role: "", business: "", phone: user.phone || "" });
    setD2Msg(null);
    setName(user.name || "");
    setEmail(user.email || "");
    setPhone(user.phone || "");
    setRole(user.role);
    const d = ROLE_DEPARTMENT[user.role];
    setDepartment(depts[d] ? d : Object.keys(depts)[0]);
    setSubRole(user.subRole || FINANCE_SUB_ROLES[0]);
    const currentTeam = teams.find((t) => t.members.includes(user.name));
    setTeamChoice(currentTeam ? currentTeam.name : NO_TEAM);
    setReportsTo(user.reportsTo || "");
    setBusinessName(user.businessName || "");
    setBusinessSegment(user.businessSegment || "");
    setFormError("");
    setAssignEmail("");
    setAssignedNote("");
  }, [user?.email, open]);
  if (!open || !user) return null;
  const onDepartmentChange = (d) => {
    setDepartment(d);
    setRole((depts[d] || [])[0] || role);
    setReportsTo("");
  };
  const onRoleChange = (r) => {
    setRole(r);
    setReportsTo("");
  };
  const isProtectedRole = KNOWN_NON_SELECTABLE_ROLES.includes(user.role);
  const isNoTeamRole = NO_TEAM_FIELD_ROLES.includes(role);
  const isManagerRole = MANAGER_TEAM_ROLES.includes(role);
  const ledTeam = teams.find((t) => t.lead === user.name || t.members.includes(user.name));
  const unledTeams = teams.filter((t) => !t.lead);
  const effectiveTeamChoice = isNoTeamRole ? NO_TEAM : isManagerRole ? ledTeam ? ledTeam.name : teamChoice : teamChoice;
  const submit = async () => {
    if (!isProtectedRole && (!name.trim() || !email.trim())) return;
    setSubmitting(true);
    setFormError("");
    const res = await request.update({
      entity: "admin",
      id: user._id,
      jsonData: isProtectedRole ? {} : {
        name: name.trim(),
        email: email.trim(),
        ...phone.trim() ? { phone: phone.trim() } : {},
        role,
        ...role === "Finance" ? { subRole } : {},
        reportsTo: SALES_ROLE_PARENT[role] ? reportsTo || "" : "",
        businessName,
        ...isSalesDept(role) ? { businessSegment } : {}
      }
    });
    setSubmitting(false);
    if (!res?.success) {
      setFormError(res?.message || "Could not update user.");
      return;
    }
    await onSave(user, isProtectedRole ? user.role : role, { teamChoice: effectiveTeamChoice, newTeamName: "" });
    onClose();
  };
  const isRealTeam = isManagerRole ? !!ledTeam : effectiveTeamChoice !== NO_TEAM;
  const teamOf = (u) => teams.find((t) => t.members.includes(u.name));
  const assignablePeople = (allUsers ?? []).filter(
    (u) => BELOW_TEAM_MANAGER_ROLES.includes(u.role) && u.email !== user.email && !(ledTeam && ledTeam.members.includes(u.name))
  );
  const assignTeamMember = () => {
    const person = assignablePeople.find((u) => u.email === assignEmail);
    if (!person) return;
    const wasOnAnotherTeam = !!teamOf(person);
    onAssignTeam(person.name, effectiveTeamChoice, "");
    setAssignedNote(`${person.name} ${wasOnAnotherTeam ? "moved" : "added"} to "${effectiveTeamChoice}".`);
    setAssignEmail("");
  };
  return /* @__PURE__ */ jsxs(
    HubModal,
    {
      open,
      onClose,
      title: `Edit \u2014 ${user.name}`,
      width: LMS_PANEL_ROLES.includes(user.role) ? 480 : 400,
      footer: /* @__PURE__ */ jsxs(Fragment, { children: [
        /* @__PURE__ */ jsx("button", { type: "button", className: "hub-btn", onClick: onClose, children: "Cancel" }),
        /* @__PURE__ */ jsx("button", { type: "button", className: "hub-btn hub-btn-primary", onClick: submit, disabled: submitting, children: submitting ? "Saving\u2026" : "Save Changes" })
      ] }),
      children: [
        formError && /* @__PURE__ */ jsx("div", { className: "hub-form-row", children: /* @__PURE__ */ jsx("span", { className: "hub-badge hub-badge-red", children: formError }) }),
        isProtectedRole ? /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
          /* @__PURE__ */ jsx("label", { children: "Full Name" }),
          /* @__PURE__ */ jsx("div", { className: "hub-input", style: { background: "#f5f5f5", color: "#8c8c8c" }, children: user.name })
        ] }) : /* @__PURE__ */ jsxs(Fragment, { children: [
          /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
            /* @__PURE__ */ jsx("label", { children: "Full Name" }),
            /* @__PURE__ */ jsx("input", { className: "hub-input", value: name, onChange: (e) => setName(e.target.value), placeholder: "e.g. Rohan Malhotra" })
          ] }),
          /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
            /* @__PURE__ */ jsx("label", { children: "Email" }),
            /* @__PURE__ */ jsx("input", { className: "hub-input", value: email, onChange: (e) => setEmail(e.target.value), placeholder: "name@careerlabconsulting.com" }),
            user.role === "Student" && email.trim() !== (user.email || "") && /* @__PURE__ */ jsx("span", { style: { fontSize: 11.5, color: "#8c8c8c" }, children: "Changing this resets their login password and emails the new credentials to the corrected address." })
          ] }),
          /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
            /* @__PURE__ */ jsx("label", { children: "Phone Number" }),
            /* @__PURE__ */ jsx("input", { className: "hub-input", value: phone, onChange: (e) => setPhone(e.target.value), placeholder: "+91 98765 43210" })
          ] })
        ] }),
        LMS_PANEL_ROLES.includes(user.role) && (() => {
          const deptAcc = (allUsers || []).find((u) => u.email === user.email && !LMS_PANEL_ROLES.includes(u.role));
          const d2Depts = Object.keys(depts).filter((d) => d !== "LMS");
          const d2Roles = d2.dept ? depts[d2.dept] || [] : [];
          const addSecond = async () => {
            if (!d2.dept || !d2.role) return setD2Msg({ bad: true, t: "Pick the department and the position." });
            if (!(d2.phone || "").trim()) return setD2Msg({ bad: true, t: "A phone number is needed for the department account." });
            setD2Busy(true);
            setD2Msg(null);
            const r = await request.create({
              entity: "admin",
              jsonData: {
                name: (name || user.name || "").trim(),
                email: user.email,
                phone: d2.phone.trim(),
                role: d2.role,
                ...d2.role === "Finance" ? { subRole: FINANCE_SUB_ROLES[0] } : {},
                ...d2.business ? { businessName: d2.business } : {}
              }
            });
            setD2Busy(false);
            if (!r?.success) return setD2Msg({ bad: true, t: r?.message || "Could not add the department." });
            setD2Msg({ bad: false, t: `Added: ${d2.dept} \xB7 ${roleDisplay(d2.role)}. They log in with the email code for it; the password stays for the LMS.` });
            if (onReload) onReload();
            return null;
          };
          return /* @__PURE__ */ jsxs("div", { className: "hub-form-row um-d2", children: [
            /* @__PURE__ */ jsxs("div", { className: "um-d2-hd", children: [
              /* @__PURE__ */ jsx("span", { className: "um-d2-ic", children: /* @__PURE__ */ jsx(ApartmentOutlined, {}) }),
              /* @__PURE__ */ jsxs("div", { children: [
                /* @__PURE__ */ jsx("b", { children: "Second department" }),
                /* @__PURE__ */ jsx("small", { children: "Same email \xB7 LMS keeps its password \xB7 the department logs in with the email code" })
              ] })
            ] }),
            deptAcc ? /* @__PURE__ */ jsxs("div", { className: "um-d2-has", children: [
              /* @__PURE__ */ jsx("span", { className: "hub-badge hub-badge-blue", children: roleDisplay(user.role) }),
              /* @__PURE__ */ jsx("span", { children: "+" }),
              /* @__PURE__ */ jsxs("span", { className: "hub-badge hub-badge-green", children: [
                ROLE_DEPARTMENT[deptAcc.role] || "Department",
                " \xB7 ",
                roleDisplay(deptAcc.role)
              ] }),
              /* @__PURE__ */ jsx("small", { children: "This email already has a department account \u2014 edit it from its own row." })
            ] }) : /* @__PURE__ */ jsxs(Fragment, { children: [
              /* @__PURE__ */ jsxs("div", { className: "um-d2-grid", children: [
                /* @__PURE__ */ jsxs("select", { className: "hub-select", "aria-label": "Department", value: d2.dept, onChange: (e) => setD2((x) => ({ ...x, dept: e.target.value, role: (depts[e.target.value] || [])[0] || "" })), children: [
                  /* @__PURE__ */ jsx("option", { value: "", children: "Department\u2026" }),
                  d2Depts.map((d) => /* @__PURE__ */ jsx("option", { value: d, children: d }, d))
                ] }),
                /* @__PURE__ */ jsxs("select", { className: "hub-select", "aria-label": "Position", value: d2.role, disabled: !d2.dept, onChange: (e) => setD2((x) => ({ ...x, role: e.target.value })), children: [
                  /* @__PURE__ */ jsx("option", { value: "", children: "Position\u2026" }),
                  d2Roles.map((r) => /* @__PURE__ */ jsx("option", { value: r, children: roleDisplay(r) }, r))
                ] }),
                /* @__PURE__ */ jsxs("select", { className: "hub-select", "aria-label": "Business", value: d2.business, onChange: (e) => setD2((x) => ({ ...x, business: e.target.value })), children: [
                  /* @__PURE__ */ jsx("option", { value: "", children: "Business (optional)" }),
                  BUSINESS_NAMES.map((b) => /* @__PURE__ */ jsx("option", { value: b, children: b }, b))
                ] }),
                !user.phone && /* @__PURE__ */ jsx("input", { className: "hub-input", "aria-label": "Phone", placeholder: "Phone (needed)", value: d2.phone, onChange: (e) => setD2((x) => ({ ...x, phone: e.target.value })) })
              ] }),
              /* @__PURE__ */ jsxs("button", { type: "button", className: "hub-btn um-d2-add", disabled: d2Busy || !d2.role, onClick: addSecond, children: [
                /* @__PURE__ */ jsx(PlusOutlined, {}),
                " ",
                d2Busy ? "Adding\u2026" : d2.role ? `Add ${roleDisplay(d2.role)}` : "Add second department"
              ] })
            ] }),
            d2Msg && /* @__PURE__ */ jsx("span", { className: `hub-badge ${d2Msg.bad ? "hub-badge-red" : "hub-badge-green"}`, style: { whiteSpace: "normal" }, children: d2Msg.t })
          ] });
        })(),
        /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
          /* @__PURE__ */ jsx("label", { children: "Department" }),
          isProtectedRole ? /* @__PURE__ */ jsxs(Fragment, { children: [
            /* @__PURE__ */ jsx("div", { className: "hub-input", style: { background: "#f5f5f5", color: "#8c8c8c" }, children: roleDisplay(user.role) }),
            /* @__PURE__ */ jsx("span", { style: { fontSize: 11.5, color: "#8c8c8c" }, children: "Super Admin's role can't be changed here." })
          ] }) : Object.keys(depts).length > 1 ? /* @__PURE__ */ jsx("select", { className: "hub-select", value: department, onChange: (e) => onDepartmentChange(e.target.value), children: Object.keys(depts).map((d) => /* @__PURE__ */ jsx("option", { value: d, children: d }, d)) }) : /* @__PURE__ */ jsx("span", { className: "hub-badge hub-badge-blue", children: Object.keys(depts)[0] })
        ] }),
        !isProtectedRole && (depts[department] || []).length > 1 && /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
          /* @__PURE__ */ jsx("label", { children: "Position" }),
          /* @__PURE__ */ jsx("select", { className: "hub-select", value: role, onChange: (e) => onRoleChange(e.target.value), children: depts[department].map((r) => /* @__PURE__ */ jsx("option", { value: r, children: roleDisplay(r) }, r)) })
        ] }),
        !isProtectedRole && role !== user.role && /* @__PURE__ */ jsx("div", { className: "hub-form-row", children: /* @__PURE__ */ jsxs("span", { style: { fontSize: 11.5, color: "#8c8c8c" }, children: [
          'Their permissions will reset to the "',
          roleDisplay(role),
          `" role's default.`
        ] }) }),
        role === "Finance" && /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
          /* @__PURE__ */ jsx("label", { children: "Finance Position" }),
          /* @__PURE__ */ jsx("select", { className: "hub-select", value: subRole, onChange: (e) => setSubRole(e.target.value), children: FINANCE_SUB_ROLES.map((r) => /* @__PURE__ */ jsx("option", { value: r, children: r }, r)) })
        ] }),
        !isProtectedRole && /* @__PURE__ */ jsx(
          BusinessFields,
          {
            role,
            businessName,
            onBusinessName: setBusinessName,
            businessSegment,
            onBusinessSegment: setBusinessSegment
          }
        ),
        !isProtectedRole && /* @__PURE__ */ jsx(ReportsToField, { role, value: reportsTo, onChange: setReportsTo, allUsers, excludeEmail: user.email }),
        isNoTeamRole ? null : isManagerRole ? /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
          /* @__PURE__ */ jsx("label", { children: "Team" }),
          ledTeam ? /* @__PURE__ */ jsxs(
            "div",
            {
              style: {
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: "10px 14px",
                borderRadius: 8,
                background: "#f0f6ff",
                border: "1px solid #dbe4f3"
              },
              children: [
                /* @__PURE__ */ jsx("span", { style: { width: 9, height: 9, borderRadius: "50%", background: ledTeam.color || "#2563eb", flexShrink: 0 } }),
                /* @__PURE__ */ jsx("strong", { style: { fontSize: 13.5, color: "#101828" }, children: ledTeam.name }),
                /* @__PURE__ */ jsxs("span", { style: { fontSize: 11.5, color: "#8c8c8c", marginLeft: "auto" }, children: [
                  ledTeam.members.length,
                  " member",
                  ledTeam.members.length === 1 ? "" : "s"
                ] })
              ]
            }
          ) : unledTeams.length > 0 ? /* @__PURE__ */ jsxs(Fragment, { children: [
            /* @__PURE__ */ jsxs("select", { className: "hub-select", value: teamChoice, onChange: (e) => setTeamChoice(e.target.value), children: [
              /* @__PURE__ */ jsx("option", { value: NO_TEAM, children: "Not leading a team" }),
              unledTeams.map((t) => /* @__PURE__ */ jsx("option", { value: t.name, children: t.name }, t.name))
            ] }),
            /* @__PURE__ */ jsxs("span", { style: { fontSize: 11.5, color: "#8c8c8c" }, children: [
              "Saving will make ",
              user.name,
              " the lead of the selected team."
            ] })
          ] }) : /* @__PURE__ */ jsx("span", { style: { fontSize: 11.5, color: "#8c8c8c" }, children: "No existing team without a lead \u2014 create one from Add User instead." })
        ] }) : /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
          /* @__PURE__ */ jsx("label", { children: "Team" }),
          /* @__PURE__ */ jsxs("select", { className: "hub-select", value: teamChoice, onChange: (e) => setTeamChoice(e.target.value), children: [
            /* @__PURE__ */ jsx("option", { value: NO_TEAM, children: "No team" }),
            teams.map((t) => /* @__PURE__ */ jsx("option", { value: t.name, children: t.name }, t.name))
          ] })
        ] }),
        isManagerRole && isRealTeam && /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
          /* @__PURE__ */ jsxs("label", { children: [
            'Assign a team member to "',
            ledTeam.name,
            '"'
          ] }),
          /* @__PURE__ */ jsxs("div", { className: "hub-row", style: { gap: 8, flexWrap: "nowrap" }, children: [
            /* @__PURE__ */ jsxs(
              "select",
              {
                className: "hub-select",
                style: { flex: 1 },
                value: assignEmail,
                onChange: (e) => setAssignEmail(e.target.value),
                children: [
                  /* @__PURE__ */ jsx("option", { value: "", children: "Select a team member by email\u2026" }),
                  assignablePeople.map((sp) => {
                    const spTeam = teamOf(sp);
                    return /* @__PURE__ */ jsxs("option", { value: sp.email, children: [
                      sp.name,
                      " \xB7 ",
                      sp.email,
                      " (",
                      roleDisplay(sp.role),
                      ")",
                      spTeam ? ` \u2014 currently on ${spTeam.name}` : ""
                    ] }, sp.email);
                  })
                ]
              }
            ),
            /* @__PURE__ */ jsx("button", { type: "button", className: "hub-btn", disabled: !assignEmail, onClick: assignTeamMember, children: teamOf(assignablePeople.find((u) => u.email === assignEmail) || {}) ? "Move here" : "+ Add" })
          ] }),
          assignablePeople.length === 0 && /* @__PURE__ */ jsx("span", { style: { fontSize: 11.5, color: "#8c8c8c" }, children: "No other eligible accounts to add." }),
          assignedNote && /* @__PURE__ */ jsx("span", { className: "hub-badge hub-badge-green", children: assignedNote })
        ] })
      ]
    }
  );
}
function UserPermissionsModal({ open, user, onClose, onToggle, onReset }) {
  if (!open || !user) return null;
  const perms = user.permissions;
  const enabledCount = Object.values(perms).filter((p) => p.view || p.edit || p.delete).length;
  return /* @__PURE__ */ jsxs(
    HubModal,
    {
      open,
      onClose,
      title: `Permissions \u2014 ${user.name}`,
      subtitle: `Role: ${roleDisplay(user.role)} \xB7 toggle View, Edit and Delete to add or remove access per module`,
      width: 520,
      footer: /* @__PURE__ */ jsxs(Fragment, { children: [
        /* @__PURE__ */ jsxs("button", { type: "button", className: "hub-btn", onClick: onReset, children: [
          /* @__PURE__ */ jsx(ReloadOutlined, {}),
          " Reset to Role Default"
        ] }),
        /* @__PURE__ */ jsx("button", { type: "button", className: "hub-btn hub-btn-primary", onClick: onClose, children: "Done" })
      ] }),
      children: [
        /* @__PURE__ */ jsxs("div", { className: "hub-row", style: { justifyContent: "space-between", marginBottom: 14 }, children: [
          /* @__PURE__ */ jsx("span", { style: { fontSize: 12, color: "#8c8c8c" }, children: "Turning a switch on adds that access; turning it off removes it \u2014 just for this user." }),
          /* @__PURE__ */ jsxs("span", { className: "hub-badge hub-badge-purple", children: [
            enabledCount,
            "/",
            modules.length,
            " modules enabled"
          ] })
        ] }),
        /* @__PURE__ */ jsx("div", { className: "hub-table-wrapper", children: /* @__PURE__ */ jsxs("table", { className: "hub-table", children: [
          /* @__PURE__ */ jsx("thead", { children: /* @__PURE__ */ jsxs("tr", { children: [
            /* @__PURE__ */ jsx("th", { children: "Module" }),
            /* @__PURE__ */ jsx("th", { children: "View" }),
            /* @__PURE__ */ jsx("th", { children: "Edit" }),
            /* @__PURE__ */ jsx("th", { children: "Delete" })
          ] }) }),
          /* @__PURE__ */ jsx("tbody", { children: modules.map((mod) => {
            const p = perms[mod];
            return /* @__PURE__ */ jsxs("tr", { children: [
              /* @__PURE__ */ jsx("td", { children: mod }),
              /* @__PURE__ */ jsx("td", { children: /* @__PURE__ */ jsx(
                "button",
                {
                  type: "button",
                  className: `hub-switch ${p.view ? "on" : ""}`,
                  onClick: () => onToggle(mod, "view")
                }
              ) }),
              /* @__PURE__ */ jsx("td", { children: /* @__PURE__ */ jsx(
                "button",
                {
                  type: "button",
                  className: `hub-switch ${p.edit ? "on" : ""}`,
                  onClick: () => onToggle(mod, "edit")
                }
              ) }),
              /* @__PURE__ */ jsx("td", { children: /* @__PURE__ */ jsx(
                "button",
                {
                  type: "button",
                  className: `hub-switch ${p.delete ? "on" : ""}`,
                  onClick: () => onToggle(mod, "delete")
                }
              ) })
            ] }, mod);
          }) })
        ] }) })
      ]
    }
  );
}
function Users({
  teams,
  onAssignTeam,
  onTeamsChanged,
  roleFilter,
  canCreate = true,
  excludeRoles,
  roleOptions
}) {
  const { role: viewerRole } = usePermission();
  const effectiveRoleOptions = roleOptions || (["Sales Manager", "Team Manager"].includes(viewerRole) ? DEPARTMENT_ROLES.Sales : roles);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [teamsOpen, setTeamsOpen] = useState(false);
  const [permUserEmail, setPermUserEmail] = useState(null);
  const [editUserEmail, setEditUserEmail] = useState(null);
  const [detailUser, setDetailUser] = useState(null);
  const [departmentFilter, setDepartmentFilter] = useState("");
  const EMPTY_F = { q: "", role: "", status: "", team: "", joined: "", from: "", to: "", erp: "", sort: "new" };
  const [f, setF] = useState(EMPTY_F);
  const setFv = (k) => (e) => setF((x) => ({ ...x, [k]: e && e.target ? e.target.value : e }));
  const depts = departmentsFor(effectiveRoleOptions);
  const loadUsers = async () => {
    setLoading(true);
    const usersRes = await request.list({ entity: "admin" });
    const backendUsers = usersRes?.success ? usersRes.result : [];
    const userRecords = await fetchPermissionRecords("user");
    const roleRecords = await fetchPermissionRecords("role");
    const byEmail = Object.fromEntries(userRecords.map((r) => [r.key, r]));
    const byRole = Object.fromEntries(roleRecords.map((r) => [r.key, r]));
    const base = defaultMatrix();
    const loaded = [];
    for (const u of backendUsers) {
      const resolvedRole = roles.includes(u.role) || KNOWN_NON_SELECTABLE_ROLES.includes(u.role) ? u.role : ROLE_ALIASES[u.role] || DEFAULT_FALLBACK_ROLE;
      const displayUser = {
        _id: u._id,
        name: [u.name, u.surname].filter(Boolean).join(" "),
        email: u.email,
        phone: u.phone,
        role: resolvedRole,
        subRole: u.subRole,
        reportsTo: u.reportsTo,
        businessName: u.businessName,
        businessSegment: u.businessSegment,
        enabled: u.enabled,
        created: u.created,
        init: initialsOf([u.name, u.surname].filter(Boolean).join(" ") || u.email),
        color: colorFor(u.email)
      };
      const permKey = permissionKeyFor({ role: resolvedRole, email: u.email });
      const existing = byEmail[permKey];
      if (existing) {
        const { matrix: filled, changed } = fillMatrixDefaults(existing.matrix, displayUser.role);
        let permRecordId = existing._id;
        if (changed) {
          const saved = await savePermissionRecord({
            id: existing._id,
            scope: "user",
            key: permKey,
            matrix: filled
          });
          if (saved?.success) permRecordId = saved.result._id;
        }
        loaded.push({ ...displayUser, permissions: filled, permRecordId });
      } else {
        const roleRecord = byRole[displayUser.role];
        const defaultForRole = roleRecord ? fillMatrixDefaults(roleRecord.matrix, displayUser.role).matrix : base[displayUser.role];
        const saved = await savePermissionRecord({
          scope: "user",
          key: permKey,
          matrix: defaultForRole
        });
        loaded.push({
          ...displayUser,
          permissions: defaultForRole,
          permRecordId: saved?.success ? saved.result._id : void 0
        });
      }
    }
    setUsers(loaded);
    setLoading(false);
  };
  useEffect(() => {
    loadUsers();
  }, []);
  const togglePermission = async (id, mod, permType) => {
    const target = users.find((u) => u._id === id);
    if (!target) return;
    const updatedMatrix = {
      ...target.permissions,
      [mod]: { ...target.permissions[mod], [permType]: !target.permissions[mod][permType] }
    };
    setUsers((prev) => prev.map((u) => u._id === id ? { ...u, permissions: updatedMatrix } : u));
    const saved = await savePermissionRecord({
      id: target.permRecordId,
      scope: "user",
      key: permissionKeyFor(target),
      matrix: updatedMatrix
    });
    if (saved?.success) {
      setUsers((prev) => prev.map((u) => u._id === id ? { ...u, permRecordId: saved.result._id } : u));
    }
  };
  const resetPermissions = async (id) => {
    const target = users.find((u) => u._id === id);
    if (!target) return;
    const roleRecords = await fetchPermissionRecords("role");
    const roleRecord = roleRecords.find((r) => r.key === target.role);
    const defaults = roleRecord ? fillMatrixDefaults(roleRecord.matrix, target.role).matrix : defaultMatrix()[target.role];
    setUsers((prev) => prev.map((u) => u._id === id ? { ...u, permissions: defaults } : u));
    const saved = await savePermissionRecord({
      id: target.permRecordId,
      scope: "user",
      key: permissionKeyFor(target),
      matrix: defaults
    });
    if (saved?.success) {
      setUsers((prev) => prev.map((u) => u._id === id ? { ...u, permRecordId: saved.result._id } : u));
    }
  };
  const permUser = users.find((u) => u._id === permUserEmail) ?? null;
  const editUser = users.find((u) => u._id === editUserEmail) ?? null;
  const saveUserEdit = async (user, newRole, teamInfo) => {
    if (newRole !== user.role) {
      const defaults = defaultMatrix()[newRole];
      await savePermissionRecord({ id: user.permRecordId, scope: "user", key: permissionKeyFor({ ...user, role: newRole }), matrix: defaults });
    }
    onAssignTeam(user.name, teamInfo.teamChoice, teamInfo.newTeamName);
    await loadUsers();
  };
  const [erpInvites, setErpInvites] = useState({});
  const [invitingId, setInvitingId] = useState(null);
  useEffect(() => {
    request.get({ entity: "attendance-erp/admin/invites" }).then((r) => r?.success && setErpInvites(r.result || {}));
  }, []);
  const sendErpInvite = async (user) => {
    if (!window.confirm(`Send the Attendance ERP login email to ${user.email}?`)) return;
    setInvitingId(user._id);
    const r = await request.post({ entity: `attendance-erp/admin/invite/${user._id}`, jsonData: {} });
    setInvitingId(null);
    if (r?.success) {
      setErpInvites((p) => ({ ...p, [user._id]: { at: r.result.sentAt, by: "you" } }));
      message.success(r.message || "Login email sent.");
    } else message.error(r?.message || "Could not send the email.");
  };
  const [enablingId, setEnablingId] = useState(null);
  const toggleEnabled = async (user) => {
    const next = !user.enabled;
    if (!next && !window.confirm(`Deactivate ${user.name}? They'll be logged out everywhere and won't get a login code until you activate them again.`)) return;
    setEnablingId(user._id);
    const res = await request.patch({ entity: `admin/set-enabled/${user._id}`, jsonData: { enabled: next } });
    setEnablingId(null);
    if (res?.success) setUsers((prev) => prev.map((u) => u._id === user._id ? { ...u, enabled: next } : u));
  };
  const deleteUser = async (user) => {
    if (!window.confirm(`Delete ${user.name}? They'll be moved to Deleted Users and can be restored later.`)) return;
    const res = await request.delete({ entity: "admin", id: user._id });
    if (res?.success) {
      setUsers((prev) => prev.filter((u) => u._id !== user._id));
    }
  };
  const renderUserActions = (u) => /* @__PURE__ */ jsxs("div", { className: "umg-actions", children: [
    !NO_EDIT_ROLES.includes(u.role) && /* @__PURE__ */ jsx(Tooltip, { overlayClassName: "um-tip", title: "Edit", children: /* @__PURE__ */ jsx("button", { type: "button", className: "hub-btn um-ico", "aria-label": `Edit ${u.name || u.email}`, onClick: () => setEditUserEmail(u._id), children: /* @__PURE__ */ jsx(EditOutlined, {}) }) }),
    MANAGER_TEAM_ROLES.includes(u.role) && !teams.some((t) => t.lead === u.name || t.members.includes(u.name)) && /* @__PURE__ */ jsx(Tooltip, { overlayClassName: "um-tip", title: "Create Team", children: /* @__PURE__ */ jsx("button", { type: "button", className: "hub-btn um-ico", "aria-label": `Create a team for ${u.name || u.email}`, onClick: () => setTeamsOpen(true), children: /* @__PURE__ */ jsx(TeamOutlined, {}) }) }),
    /* @__PURE__ */ jsx(Tooltip, { overlayClassName: "um-tip", title: "Permissions", children: /* @__PURE__ */ jsx("button", { type: "button", className: "hub-btn um-ico", "aria-label": `Permissions of ${u.name || u.email}`, onClick: () => setPermUserEmail(u._id), children: /* @__PURE__ */ jsx(SafetyCertificateOutlined, {}) }) }),
    erpInviteable(u.role) && /* @__PURE__ */ jsx(
      Tooltip,
      {
        overlayClassName: "um-tip",
        title: /* @__PURE__ */ jsxs(Fragment, { children: [
          "Send ERP login email",
          /* @__PURE__ */ jsx("div", { style: { fontSize: 11, opacity: 0.8 }, children: erpInvites[u._id] ? `Last sent ${new Date(erpInvites[u._id].at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}${erpInvites[u._id].by ? ` \xB7 ${erpInvites[u._id].by}` : ""}` : "Not sent yet" })
        ] }),
        children: /* @__PURE__ */ jsx("span", { style: { display: "inline-flex" }, children: /* @__PURE__ */ jsx(
          "button",
          {
            type: "button",
            className: "hub-btn um-ico",
            "aria-label": `Send ERP login email to ${u.email}`,
            disabled: invitingId === u._id || !u.enabled,
            style: { color: "#4f46e5", borderColor: erpInvites[u._id] ? "#c7d2fe" : "#a5b4fc" },
            onClick: () => sendErpInvite(u),
            children: /* @__PURE__ */ jsx(MailOutlined, {})
          }
        ) })
      }
    ),
    /* @__PURE__ */ jsx(Tooltip, { overlayClassName: "um-tip", title: u.enabled ? "Deactivate \u2014 block login, logged out everywhere" : "Activate \u2014 allow login again", children: /* @__PURE__ */ jsx("span", { style: { display: "inline-flex" }, children: /* @__PURE__ */ jsx(
      "button",
      {
        type: "button",
        className: "hub-btn um-ico",
        "aria-label": `${u.enabled ? "Deactivate" : "Activate"} ${u.name || u.email}`,
        disabled: enablingId === u._id,
        style: u.enabled ? { color: "#b45309", borderColor: "#fde68a" } : { color: "#16a34a", borderColor: "#bbf7d0" },
        onClick: () => toggleEnabled(u),
        children: u.enabled ? /* @__PURE__ */ jsx(StopOutlined, {}) : /* @__PURE__ */ jsx(CheckCircleOutlined, {})
      }
    ) }) }),
    /* @__PURE__ */ jsx(Tooltip, { overlayClassName: "um-tip", title: "Delete", children: /* @__PURE__ */ jsx(
      "button",
      {
        type: "button",
        className: "hub-btn um-ico",
        "aria-label": `Delete ${u.name || u.email}`,
        style: { color: "#e11d48", borderColor: "#fecdd3" },
        onClick: () => deleteUser(u),
        children: /* @__PURE__ */ jsx(DeleteOutlined, {})
      }
    ) })
  ] });
  const teamOfUser = (u) => (teams || []).find((t) => t.lead === u.name || (t.members || []).includes(u.name)) || null;
  const visibleUsers = users.filter((u) => !roleFilter || u.role === roleFilter).filter((u) => !excludeRoles || !excludeRoles.includes(u.role)).filter((u) => {
    if (!departmentFilter) return true;
    if (departmentFilter.startsWith("role:")) return u.role === departmentFilter.slice(5);
    return ROLE_DEPARTMENT[u.role] === departmentFilter;
  }).filter((u) => {
    const q = f.q.trim().toLowerCase();
    if (q && ![u.name, u.email, u.phone, roleDisplay(u.role), u.subRole].some((v) => String(v || "").toLowerCase().includes(q))) return false;
    if (f.role && u.role !== f.role) return false;
    if (f.status === "active" && !u.enabled) return false;
    if (f.status === "inactive" && u.enabled) return false;
    if (f.team) {
      const t = teamOfUser(u);
      if (f.team === "__none" ? !!t : !t || t.name !== f.team) return false;
    }
    if (f.erp === "sent" && !erpInvites[u._id]) return false;
    if (f.erp === "not" && (erpInvites[u._id] || !erpInviteable(u.role))) return false;
    if (f.joined) {
      const c = u.created ? new Date(u.created) : null;
      if (!c) return false;
      const now = /* @__PURE__ */ new Date();
      const sod = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      if (f.joined === "today" && c < sod) return false;
      if (f.joined === "7" && c < new Date(sod.getTime() - 6 * 864e5)) return false;
      if (f.joined === "30" && c < new Date(sod.getTime() - 29 * 864e5)) return false;
      if (f.joined === "month" && c < new Date(now.getFullYear(), now.getMonth(), 1)) return false;
      if (f.joined === "range") {
        if (f.from && c < /* @__PURE__ */ new Date(f.from + "T00:00:00")) return false;
        if (f.to && c > /* @__PURE__ */ new Date(f.to + "T23:59:59")) return false;
      }
    }
    return true;
  }).sort((a, b) => {
    if (f.sort === "name") return String(a.name || a.email).localeCompare(String(b.name || b.email));
    const ta = a.created ? new Date(a.created).getTime() : 0;
    const tb = b.created ? new Date(b.created).getTime() : 0;
    return f.sort === "old" ? ta - tb : tb - ta;
  });
  const scopedUsers = users.filter((u) => (!roleFilter || u.role === roleFilter) && (!excludeRoles || !excludeRoles.includes(u.role)));
  const rolesPresent = [...new Set(scopedUsers.map((u) => u.role))].sort((a, b) => roleDisplay(a).localeCompare(roleDisplay(b)));
  const activeCount = scopedUsers.filter((u) => u.enabled).length;
  const filtersOn = !!departmentFilter || Object.keys(EMPTY_F).some((k) => f[k] !== EMPTY_F[k]);
  const resetFilters = () => {
    setF(EMPTY_F);
    setDepartmentFilter("");
  };
  const departmentFilterLabel = departmentFilter.startsWith("role:") ? `${roleDisplay(departmentFilter.slice(5))}s` : departmentFilter;
  if (loading) {
    return /* @__PURE__ */ jsx("div", { className: "hub-card", children: /* @__PURE__ */ jsx("div", { className: "hub-empty", children: "Loading users\u2026" }) });
  }
  return /* @__PURE__ */ jsxs(Fragment, { children: [
    /* @__PURE__ */ jsxs("div", { className: "hub-card", children: [
      /* @__PURE__ */ jsxs("div", { className: "hub-card-header", children: [
        /* @__PURE__ */ jsx("h3", { children: roleFilter ? `${roleDisplay(roleFilter)}s` : "All Users" }),
        /* @__PURE__ */ jsx("div", { style: { display: "flex", gap: 8, alignItems: "center" }, children: canCreate && /* @__PURE__ */ jsxs(Fragment, { children: [
          /* @__PURE__ */ jsxs(
            "button",
            {
              className: "hub-btn",
              type: "button",
              onClick: () => setTeamsOpen(true),
              children: [
                /* @__PURE__ */ jsx(TeamOutlined, {}),
                " Create Team"
              ]
            }
          ),
          /* @__PURE__ */ jsxs(
            "button",
            {
              className: "hub-btn hub-btn-primary",
              type: "button",
              onClick: () => setAddOpen(true),
              children: [
                /* @__PURE__ */ jsx(UserAddOutlined, {}),
                " Add ",
                roleDisplay(roleFilter) || "User"
              ]
            }
          )
        ] }) })
      ] }),
      /* @__PURE__ */ jsxs("div", { className: "um-filters", children: [
        /* @__PURE__ */ jsxs("div", { className: "um-chips", children: [
          /* @__PURE__ */ jsxs("button", { type: "button", className: `um-chip${!f.status ? " on" : ""}`, onClick: () => setF((x) => ({ ...x, status: "" })), children: [
            "All ",
            /* @__PURE__ */ jsx("b", { children: scopedUsers.length })
          ] }),
          /* @__PURE__ */ jsxs("button", { type: "button", className: `um-chip ok${f.status === "active" ? " on" : ""}`, onClick: () => setF((x) => ({ ...x, status: "active" })), children: [
            "Active ",
            /* @__PURE__ */ jsx("b", { children: activeCount })
          ] }),
          /* @__PURE__ */ jsxs("button", { type: "button", className: `um-chip off${f.status === "inactive" ? " on" : ""}`, onClick: () => setF((x) => ({ ...x, status: "inactive" })), children: [
            "Deactivated ",
            /* @__PURE__ */ jsx("b", { children: scopedUsers.length - activeCount })
          ] }),
          /* @__PURE__ */ jsxs("span", { className: "um-count", children: [
            "Showing ",
            /* @__PURE__ */ jsx("b", { children: visibleUsers.length }),
            " of ",
            scopedUsers.length
          ] }),
          filtersOn && /* @__PURE__ */ jsxs("button", { type: "button", className: "um-reset", onClick: resetFilters, children: [
            /* @__PURE__ */ jsx(CloseOutlined, {}),
            " Reset filters"
          ] })
        ] }),
        /* @__PURE__ */ jsxs("div", { className: "um-frow", children: [
          /* @__PURE__ */ jsxs("label", { className: "um-search", children: [
            /* @__PURE__ */ jsx(SearchOutlined, {}),
            /* @__PURE__ */ jsx("input", { value: f.q, onChange: setFv("q"), placeholder: "Search name, email, phone, role\u2026" })
          ] }),
          !roleFilter && Object.keys(depts).length > 1 && /* @__PURE__ */ jsxs("select", { className: "hub-select um-sel", value: departmentFilter, onChange: (e) => setDepartmentFilter(e.target.value), "aria-label": "Department", children: [
            /* @__PURE__ */ jsx("option", { value: "", children: "All departments" }),
            Object.entries(depts).flatMap(
              ([d, deptRoles]) => d === "LMS" ? deptRoles.map((r) => /* @__PURE__ */ jsxs("option", { value: `role:${r}`, children: [
                roleDisplay(r),
                "s"
              ] }, `role:${r}`)) : [/* @__PURE__ */ jsx("option", { value: d, children: d }, d)]
            )
          ] }),
          !roleFilter && /* @__PURE__ */ jsxs("select", { className: "hub-select um-sel", value: f.role, onChange: setFv("role"), "aria-label": "Role", children: [
            /* @__PURE__ */ jsx("option", { value: "", children: "All roles" }),
            rolesPresent.map((r) => /* @__PURE__ */ jsx("option", { value: r, children: roleDisplay(r) }, r))
          ] }),
          /* @__PURE__ */ jsxs("select", { className: "hub-select um-sel", value: f.status, onChange: setFv("status"), "aria-label": "Status", children: [
            /* @__PURE__ */ jsx("option", { value: "", children: "Any status" }),
            /* @__PURE__ */ jsx("option", { value: "active", children: "Active \u2014 can log in" }),
            /* @__PURE__ */ jsx("option", { value: "inactive", children: "Deactivated" })
          ] }),
          (teams || []).length > 0 && /* @__PURE__ */ jsxs("select", { className: "hub-select um-sel", value: f.team, onChange: setFv("team"), "aria-label": "Team", children: [
            /* @__PURE__ */ jsx("option", { value: "", children: "All teams" }),
            /* @__PURE__ */ jsx("option", { value: "__none", children: "No team" }),
            teams.map((t) => /* @__PURE__ */ jsx("option", { value: t.name, children: t.name }, t.name))
          ] }),
          /* @__PURE__ */ jsxs("select", { className: "hub-select um-sel", value: f.joined, onChange: setFv("joined"), "aria-label": "Joined", children: [
            /* @__PURE__ */ jsx("option", { value: "", children: "Joined: any time" }),
            /* @__PURE__ */ jsx("option", { value: "today", children: "Joined today" }),
            /* @__PURE__ */ jsx("option", { value: "7", children: "Last 7 days" }),
            /* @__PURE__ */ jsx("option", { value: "30", children: "Last 30 days" }),
            /* @__PURE__ */ jsx("option", { value: "month", children: "This month" }),
            /* @__PURE__ */ jsx("option", { value: "range", children: "Date range\u2026" })
          ] }),
          f.joined === "range" && /* @__PURE__ */ jsxs("span", { className: "um-range", children: [
            /* @__PURE__ */ jsx("input", { type: "date", value: f.from, onChange: setFv("from"), "aria-label": "From" }),
            /* @__PURE__ */ jsx("span", { children: "to" }),
            /* @__PURE__ */ jsx("input", { type: "date", value: f.to, onChange: setFv("to"), "aria-label": "To" })
          ] }),
          /* @__PURE__ */ jsxs("select", { className: "hub-select um-sel", value: f.erp, onChange: setFv("erp"), "aria-label": "ERP login email", children: [
            /* @__PURE__ */ jsx("option", { value: "", children: "ERP email: any" }),
            /* @__PURE__ */ jsx("option", { value: "sent", children: "ERP email sent" }),
            /* @__PURE__ */ jsx("option", { value: "not", children: "ERP email not sent" })
          ] }),
          /* @__PURE__ */ jsxs("select", { className: "hub-select um-sel", value: f.sort, onChange: setFv("sort"), "aria-label": "Sort", children: [
            /* @__PURE__ */ jsx("option", { value: "new", children: "Newest first" }),
            /* @__PURE__ */ jsx("option", { value: "old", children: "Oldest first" }),
            /* @__PURE__ */ jsx("option", { value: "name", children: "Name A\u2013Z" })
          ] })
        ] })
      ] }),
      /* @__PURE__ */ jsx(
        UserGrid,
        {
          users: visibleUsers,
          emptyText: filtersOn ? "No users match these filters." : roleFilter === "Student" ? "No candidates yet \u2014 candidates added from the LMS show up here automatically, or add one directly." : roleFilter ? `No ${roleDisplay(roleFilter).toLowerCase()}s yet \u2014 add one to get started.` : departmentFilter.startsWith("role:") ? `No ${departmentFilterLabel.toLowerCase()} yet.` : departmentFilter ? `No users in ${departmentFilter} yet.` : "No users yet \u2014 add one to get started.",
          dimmed: false,
          onOpen: (u) => setDetailUser(u),
          renderActions: renderUserActions
        }
      )
    ] }),
    canCreate && /* @__PURE__ */ jsxs(Fragment, { children: [
      /* @__PURE__ */ jsx(
        AddUserModal,
        {
          open: addOpen,
          onClose: () => setAddOpen(false),
          teams,
          initialRole: roleFilter,
          roleOptions: effectiveRoleOptions,
          allUsers: users,
          onAdd: async (u, teamInfo) => {
            await loadUsers();
            onAssignTeam(u.name, teamInfo.teamChoice, teamInfo.newTeamName);
          }
        }
      ),
      /* @__PURE__ */ jsx(
        TeamsModal,
        {
          open: teamsOpen,
          onClose: () => setTeamsOpen(false),
          teams,
          allUsers: users,
          onAssignTeam,
          onTeamsChanged
        }
      )
    ] }),
    /* @__PURE__ */ jsx(
      EditUserModal,
      {
        open: !!editUserEmail,
        user: editUser,
        teams,
        allUsers: users,
        onAssignTeam,
        onClose: () => setEditUserEmail(null),
        onSave: saveUserEdit,
        onReload: loadUsers,
        roleOptions: effectiveRoleOptions
      }
    ),
    /* @__PURE__ */ jsx(
      UserDetailModal,
      {
        open: !!detailUser && detailUser.role !== "Student",
        userId: detailUser?._id,
        color: detailUser?.color,
        init: detailUser?.init,
        onClose: () => setDetailUser(null)
      }
    ),
    /* @__PURE__ */ jsx(
      CandidateDetailModal,
      {
        open: !!detailUser && detailUser.role === "Student",
        email: detailUser?.email,
        onClose: () => setDetailUser(null)
      }
    ),
    /* @__PURE__ */ jsx(
      UserPermissionsModal,
      {
        open: !!permUserEmail,
        user: permUser,
        onClose: () => setPermUserEmail(null),
        onToggle: (mod, permType) => togglePermission(permUserEmail, mod, permType),
        onReset: () => resetPermissions(permUserEmail)
      }
    )
  ] });
}
export {
  NEW_TEAM,
  NEW_TEAM_COLORS,
  NO_TEAM,
  colorFor,
  Users as default,
  defaultMatrix,
  fetchPermissionRecords,
  initialsOf,
  modules,
  roleDisplay,
  roles,
  savePermissionRecord,
  useTeams
};
