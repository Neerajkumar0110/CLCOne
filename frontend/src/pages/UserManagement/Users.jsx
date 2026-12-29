import React, { useEffect, useState } from "react";
import { Tooltip, message } from "antd";
import HubModal from "@/components/HubModal";
import "./users.css";
import UserDetailModal from "./UserDetailModal";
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
  PlusOutlined,
  AppstoreOutlined,
  UnorderedListOutlined,
  CalendarOutlined,
  LeftOutlined,
  RightOutlined,
} from "@ant-design/icons";
import UserAvatar from "@/components/UserAvatar";
import { PERMISSION_MODULES } from "@/config/permissionModules";
import { buildDefaultMatrix, fillMatrixDefaults } from "@/config/defaultPermissionMatrix";
import { permissionKeyFor,
  LMS_PANEL_ROLES,
  ROLES,
  KNOWN_NON_SELECTABLE_ROLES,
  FINANCE_SUB_ROLES,
  deptName,
  SUB_ROLES,
  subRoleFor,
  subRoleLabel,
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
  SALES_ROLE_PARENT,
} from "@/config/roles";

// Shared by UserManagement (Settings) and the HRMS "Users" tab — same
// creation flow (POST /api/admin/create) and the same list, just mounted in
// two places so HR doesn't have to leave the HRMS module to add someone.

const AVATAR_COLORS = ["#2563EB", "#722ED1", "#13C2C2", "#FA8C16", "#EB2F96", "#52C41A"];

export function initialsOf(name) {
  return name.trim().split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase();
}

export function colorFor(email) {
  let hash = 0;
  for (let i = 0; i < email.length; i++) hash = email.charCodeAt(i) + ((hash << 5) - hash);
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

export const roles = ROLES;

// Display-only relabelling for the LMS roles — the account is still created
// and stored with the real role value ('Teacher'/'Student'; ROLES/role
// comparisons elsewhere are untouched), this just changes what a human sees
// on the role picker, headings and empty-state copy in this file.
const ROLE_DISPLAY_LABEL = { Teacher: "Project Manager", Student: "Candidate" };
export const roleDisplay = (r) => (r && ROLE_DISPLAY_LABEL[r]) || r;

// Given whatever role list a modal is allowed to offer (HR's tab excludes
// "Admin", most callers get the full list), groups it into
// { Department: [roles...] } — a department only appears if at least one of
// its roles survived the filter. Shared by AddUserModal/EditUserModal below.
function departmentsFor(roleOptions) {
  const allowed = new Set(roleOptions);
  const out = {};
  for (const [dept, list] of Object.entries(DEPARTMENT_ROLES)) {
    const filtered = list.filter((r) => allowed.has(r));
    if (filtered.length) out[dept] = filtered;
  }
  return out;
}

// Same module list the sidebar and route guards use — kept in one shared file
// (frontend/src/config/permissionModules.js) so they can never drift apart.
export const modules = PERMISSION_MODULES;

// Includes the non-selectable Super Admin/owner tier too, so a matrix entry
// always exists for whatever role a loaded user actually has.
const matrixRoles = [...KNOWN_NON_SELECTABLE_ROLES, ...roles];

export function defaultMatrix() {
  return buildDefaultMatrix(matrixRoles);
}

// Backed by the real `permission` API (backend/src/models/appModels/Permission.js).
// scope: 'role' rows are the shared defaults, 'user' rows override a single person.
export async function fetchPermissionRecords(scope) {
  const res = await request.listAll({ entity: "permission" });
  const all = res?.success ? res.result : [];
  return all.filter((p) => p.scope === scope);
}

export async function savePermissionRecord({ id, scope, key, matrix }) {
  if (id) {
    return request.update({ entity: "permission", id, jsonData: { matrix } });
  }
  return request.create({ entity: "permission", jsonData: { scope, key, matrix } });
}

export const NO_TEAM = "__none__";
export const NEW_TEAM = "__new__";

export const NEW_TEAM_COLORS = ["#2563EB", "#7C3AED", "#0891B2", "#D97706", "#E11D48", "#16A34A"];

// Teams are backed by the real `team` API (backend/src/models/appModels/Team.js).
// Shared by UserManagement (Settings) and the HRMS "Users" tab so both can
// add someone to a team from their own Add/Edit User modal.
export function useTeams() {
  const [teams, setTeams] = useState([]);
  const [teamsLoading, setTeamsLoading] = useState(true);

  const loadTeams = async () => {
    const res = await request.listAll({ entity: "team" });
    setTeams(res?.success ? res.result : []);
    setTeamsLoading(false);
  };

  useEffect(() => {
    loadTeams();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Puts a user into an existing team, spins up a brand new team with them as
  // the lead, or removes them from teams entirely — first taking them out of
  // whichever team currently has them, so this works for both first-time
  // assignment (Add User) and moving someone to a different team later (Edit).
  const assignUserToTeam = async (userName, teamChoice, newTeamName) => {
    const currentTeam = teams.find((t) => t.members.includes(userName));

    if (currentTeam && currentTeam.name !== teamChoice) {
      await request.update({
        entity: "team",
        id: currentTeam._id,
        jsonData: { members: currentTeam.members.filter((m) => m !== userName) },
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
            color: NEW_TEAM_COLORS[teams.length % NEW_TEAM_COLORS.length],
          },
        });
      }
    } else if (teamChoice !== NO_TEAM && teamChoice) {
      const target = teams.find((t) => t.name === teamChoice);
      if (target && !target.members.includes(userName)) {
        await request.update({
          entity: "team",
          id: target._id,
          jsonData: { members: [...target.members, userName] },
        });
      }
    }

    await loadTeams();
  };

  return { teams, teamsLoading, loadTeams, assignUserToTeam };
}

// "Create Team" sits right next to "Add User" (rather than only inside the
// separate Team Management tab) so an admin can spin up a team and place
// everyone currently without one straight from the Users list. Shared by
// UserManagement and the HRMS Users tab, same as the rest of this file.
function TeamsModal({ open, onClose, teams, allUsers, onAssignTeam, onTeamsChanged }) {
  const [newTeamName, setNewTeamName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const [picks, setPicks] = useState({}); // email -> team name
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
        color: NEW_TEAM_COLORS[teams.length % NEW_TEAM_COLORS.length],
      },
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

  // Same eligibility rule as the per-user "Assign a team member" picker in
  // EditUserModal below — anyone above Team Leader has no team concept at all.
  const unassigned = (allUsers ?? []).filter(
    (u) => BELOW_TEAM_MANAGER_ROLES.includes(u.role) && !teams.some((t) => t.members.includes(u.name))
  );
  // Everyone else eligible who's already on a team — same picker, but moving
  // them calls assignUserToTeam with their new choice; it already takes care
  // of pulling them out of whichever team currently has them first (see
  // useTeams above), so this is a straight move, not add-then-orphan.
  const teamForUser = (u) => teams.find((t) => t.members.includes(u.name));
  const assignedElsewhere = (allUsers ?? []).filter(
    (u) => BELOW_TEAM_MANAGER_ROLES.includes(u.role) && teamForUser(u)
  );

  return (
    <HubModal open={open} onClose={onClose} title="Teams" width={520}>
      <div className="hub-stack" style={{ gap: 20 }}>
        <div>
          <label style={{ fontSize: 12.5, fontWeight: 700, color: "var(--hub-text-soft)" }}>Create a new team</label>
          <div style={{ display: "flex", gap: 8, marginTop: 7 }}>
            <input
              className="hub-input"
              style={{ flex: 1 }}
              placeholder="Team name"
              value={newTeamName}
              onChange={(e) => setNewTeamName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && createTeam()}
            />
            <button
              type="button"
              className="hub-btn hub-btn-primary"
              disabled={!newTeamName.trim() || creating}
              onClick={createTeam}
            >
              {creating ? "Creating…" : "Create"}
            </button>
          </div>
          {createError && <div style={{ color: "#d92d20", fontSize: 12.5, marginTop: 6 }}>{createError}</div>}
        </div>

        <div>
          <label style={{ fontSize: 12.5, fontWeight: 700, color: "var(--hub-text-soft)" }}>
            All teams ({teams.length})
          </label>
          {teams.length === 0 ? (
            <div className="hub-empty" style={{ marginTop: 8 }}>No teams yet — create one above.</div>
          ) : (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
              {teams.map((t) => (
                <span key={t._id} className="hub-badge hub-badge-blue">
                  {t.name} · {t.members.length}
                </span>
              ))}
            </div>
          )}
        </div>

        <div>
          <label style={{ fontSize: 12.5, fontWeight: 700, color: "var(--hub-text-soft)" }}>
            Users without a team ({unassigned.length})
          </label>
          {unassigned.length === 0 ? (
            <div className="hub-empty" style={{ marginTop: 8 }}>Everyone eligible is already on a team.</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
              {unassigned.map((u) => (
                <div key={u.email} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <UserAvatar id={u._id} email={u.email} name={u.name} photo={u.photo} color={u.color}>{u.init}</UserAvatar>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 600, color: "var(--hub-text)" }}>{u.name}</div>
                    <div style={{ fontSize: 12, color: "var(--hub-muted)" }}>{roleDisplay(u.role)}</div>
                  </div>
                  <select
                    className="hub-select"
                    style={{ width: 160 }}
                    value={picks[u.email] || ""}
                    onChange={(e) => setPicks((p) => ({ ...p, [u.email]: e.target.value }))}
                  >
                    <option value="">Choose team…</option>
                    {teams.map((t) => (
                      <option key={t._id} value={t.name}>{t.name}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="hub-btn"
                    disabled={!picks[u.email] || assigningEmail === u.email}
                    onClick={() => assign(u)}
                  >
                    {assigningEmail === u.email ? "Assigning…" : "Assign"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <label style={{ fontSize: 12.5, fontWeight: 700, color: "var(--hub-text-soft)" }}>
            Move someone to a different team ({assignedElsewhere.length})
          </label>
          {assignedElsewhere.length === 0 ? (
            <div className="hub-empty" style={{ marginTop: 8 }}>No one eligible is on a team yet.</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
              {assignedElsewhere.map((u) => {
                const current = teamForUser(u);
                return (
                  <div key={u.email} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <UserAvatar id={u._id} email={u.email} name={u.name} photo={u.photo} color={u.color}>{u.init}</UserAvatar>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 600, color: "var(--hub-text)" }}>{u.name}</div>
                      <div style={{ fontSize: 12, color: "var(--hub-muted)" }}>
                        {roleDisplay(u.role)} · currently {current?.name || "—"}
                      </div>
                    </div>
                    <select
                      className="hub-select"
                      style={{ width: 160 }}
                      value={picks[u.email] || ""}
                      onChange={(e) => setPicks((p) => ({ ...p, [u.email]: e.target.value }))}
                    >
                      <option value="">Move to…</option>
                      {teams
                        .filter((t) => t.name !== current?.name)
                        .map((t) => (
                          <option key={t._id} value={t.name}>{t.name}</option>
                        ))}
                      <option value={NO_TEAM}>No team</option>
                    </select>
                    <button
                      type="button"
                      className="hub-btn"
                      disabled={!picks[u.email] || assigningEmail === u.email}
                      onClick={() => assign(u)}
                    >
                      {assigningEmail === u.email ? "Moving…" : "Move"}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </HubModal>
  );
}

// Sales org-chart "Reports To" picker — only rendered for a role that has a
// parent tier in SALES_ROLE_PARENT (Team Manager and below; Sales Manager is
// the top of the chart and has none). Options are every existing user
// already holding that parent role, so e.g. an Executive can only be
// assigned to a real Senior Executive, never a Team Leader two tiers up.
// Shared by AddUserModal/EditUserModal below — same convention as the rest
// of this file.
function ReportsToField({ role, value, onChange, allUsers, excludeEmail }) {
  const parentRole = SALES_ROLE_PARENT[role];
  if (!parentRole) return null;

  const candidates = (allUsers ?? []).filter((u) => u.role === parentRole && u.email !== excludeEmail);

  return (
    <div className="hub-form-row">
      <label>Reports To ({roleDisplay(parentRole)})</label>
      <select className="hub-select" value={value || ""} onChange={(e) => onChange(e.target.value)}>
        <option value="">Not set yet</option>
        {candidates.map((u) => (
          <option key={u._id} value={u._id}>{u.name}</option>
        ))}
      </select>
      {candidates.length === 0 && (
        <span style={{ fontSize: 11.5, color: "#8c8c8c" }}>
          No {roleDisplay(parentRole)} exists yet — add one first, or leave this unset for now.
        </span>
      )}
    </div>
  );
}

const isSalesDept = (role) => ROLE_DEPARTMENT[role] === "Sales";
// Who gets the ✉ "Attendance ERP login" email: everyone except Sales (they get
// their login with the account email and use the header Login) and the owner /
// Super Admin — Candidates and Teachers included. It makes them an ERP employee.
const erpInviteable = (role) => !!role && !isSalesDept(role) && !["owner", "Super Admin", "Student"].includes(role);
// Row click opens a detail modal only for Sales users (UserDetailModal) and
// Candidates (the LMS CandidateDetailModal) — no detail view for other roles.
const hasDetail = (u) => isSalesDept(u.role) || u.role === "Student";

// Business line picker (BUSINESS_NAMES), plus a Business Segment picker that
// only appears for Sales-department roles. Shared by AddUserModal/
// EditUserModal below.
function BusinessFields({ role, businessName, onBusinessName, businessSegment, onBusinessSegment }) {
  return (
    <>
      <div className="hub-form-row">
        <label>Business Name</label>
        <select className="hub-select" value={businessName} onChange={(e) => onBusinessName(e.target.value)}>
          <option value="">Select business…</option>
          {BUSINESS_NAMES.map((b) => <option key={b} value={b}>{b}</option>)}
        </select>
      </div>
      {isSalesDept(role) && (
        <div className="hub-form-row">
          <label>Business Segment</label>
          <select className="hub-select" value={businessSegment} onChange={(e) => onBusinessSegment(e.target.value)}>
            <option value="">Select segment…</option>
            {BUSINESS_SEGMENTS.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      )}
    </>
  );
}

// the head a new / moved person works under — the IT Manager heads Web Development (2026-12-21)
const TITLE_HEADS = { IT: "IT Manager" };
function DeptHeadLine({ department, allUsers }) {
  const t = TITLE_HEADS[department];
  const h = t && (allUsers || []).find((u) => u.jobTitle === t && !u.removed && u.enabled !== false);
  if (!h) return null;
  return (
    <div className="hub-form-row">
      <label>Head</label>
      <span className="hub-badge hub-badge-blue">{`${h.name || ""} ${h.surname || ""}`.trim()} · {t}</span>
    </div>
  );
}

function AddUserModal({ open, onClose, onAdd, teams, initialRole, roleOptions = roles, allUsers }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  // Defaults to the lowest-privilege role — Super Admin/Admin creation is
  // gated server-side to Super Admin requesters, so it shouldn't be the
  // default pick — unless opened from a role-filtered tab (e.g. Students),
  // which pins it to that role instead.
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

  // Only roles that lead a team get to spin up a brand new one here.
  const isManagerRole = MANAGER_TEAM_ROLES.includes(role);

  useEffect(() => {
    if (open) {
      const r = initialRole || "Executive";
      const d = ROLE_DEPARTMENT[r];
      setRole(r);
      setDepartment(depts[d] ? d : Object.keys(depts)[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialRole]);

  useEffect(() => {
    if (NO_TEAM_FIELD_ROLES.includes(role) || (!isManagerRole && teamChoice === NEW_TEAM)) {
      setTeamChoice(NO_TEAM);
    }
    setReportsTo(""); // the parent-role pool changes with the role, so any previous pick is no longer valid
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);

  // Picking a Department auto-selects its first Position — for a
  // single-role department (Support, Admin) that's the only choice anyway,
  // so no separate Position dropdown even needs to show.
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
    // Full Name, Email and Phone are all required (user ask 2026-12-18)
    if (!name.trim() || !email.trim() || !phone.trim()) return setFormError("Full Name, Email and Phone Number are required.");
    if (!/.+@.+\..+/.test(email.trim())) return setFormError("Enter a valid email address.");
    if (phone.replace(/\D/g, "").length < 10) return setFormError("Enter a valid phone number (at least 10 digits).");
    if (teamChoice === NEW_TEAM && !newTeamName.trim()) return;
    if (!businessName) return setFormError("Please select a Business Name.");
    if (isSalesDept(role) && !businessSegment) return setFormError("Please select a Business Segment.");

    setSubmitting(true);
    setFormError("");

    // Real backend call — POST /api/admin/create. Login is passwordless
    // (OTP-only), so no password is collected here. Who is actually allowed
    // to create a user of the chosen role is enforced server-side (see
    // backend/src/controllers/middlewaresControllers/createUserController/create.js),
    // so a rejected request surfaces here as formError rather than silently succeeding.
    const res = await request.create({
      entity: "admin",
      jsonData: {
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        role,
        ...(SUB_ROLES[role] ? { subRole: subRoleFor(role, subRole) } : {}),
        ...(reportsTo ? { reportsTo } : {}),
        businessName,
        ...(isSalesDept(role) ? { businessSegment } : {}),
      },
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
        enabled: created.enabled,
      },
      { teamChoice, newTeamName: newTeamName.trim() }
    );
    reset();
    onClose();
  };

  return (
    <HubModal
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title="Add New User"
      width={400}
      footer={
        <>
          <button type="button" className="hub-btn" onClick={() => { reset(); onClose(); }}>Cancel</button>
          <button type="button" className="hub-btn hub-btn-primary" onClick={submit} disabled={submitting}>
            {submitting ? "Creating…" : "Add User"}
          </button>
        </>
      }
    >
      {formError && (
        <div className="hub-form-row">
          <span className="hub-badge hub-badge-red">{formError}</span>
        </div>
      )}

      <div className="hub-form-row">
        <label>Full Name<span style={{ color: "#ef4444" }}> *</span></label>
        <input className="hub-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Rohan Malhotra" />
      </div>

      <div className="hub-form-row">
        <label>Email<span style={{ color: "#ef4444" }}> *</span></label>
        <input className="hub-input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@careerlabconsulting.com" />
      </div>

      <div className="hub-form-row">
        <label>Phone Number<span style={{ color: "#ef4444" }}> *</span></label>
        <input className="hub-input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" />
      </div>

      {Object.keys(depts).length > 1 ? (
        <div className="hub-form-row">
          <label>Department</label>
          <select className="hub-select" value={department} onChange={(e) => onDepartmentChange(e.target.value)}>
            {Object.keys(depts).map((d) => <option key={d} value={d}>{deptName(d)}</option>)}
          </select>
        </div>
      ) : (
        <div className="hub-form-row">
          <label>Department</label>
          <span className="hub-badge hub-badge-blue">{deptName(Object.keys(depts)[0])}</span>
        </div>
      )}
      <DeptHeadLine department={department} allUsers={allUsers} />

      {(depts[department] || []).length > 1 && (
        <div className="hub-form-row">
          <label>Position</label>
          <select className="hub-select" value={role} onChange={(e) => setRole(e.target.value)}>
            {depts[department].map((r) => <option key={r} value={r}>{roleDisplay(r)}</option>)}
          </select>
        </div>
      )}

      {SUB_ROLES[role] && (
        <div className="hub-form-row">
          <label>{role} Position</label>
          <select className="hub-select" value={subRoleFor(role, subRole)} onChange={(e) => setSubRole(e.target.value)}>
            {SUB_ROLES[role].map((r) => <option key={r} value={r}>{subRoleLabel(role, r)}</option>)}
          </select>
        </div>
      )}

      <BusinessFields
        role={role}
        businessName={businessName}
        onBusinessName={setBusinessName}
        businessSegment={businessSegment}
        onBusinessSegment={setBusinessSegment}
      />

      <ReportsToField role={role} value={reportsTo} onChange={setReportsTo} allUsers={allUsers} />

      {!NO_TEAM_FIELD_ROLES.includes(role) && (
        <div className="hub-form-row">
          <label>Team</label>
          <select className="hub-select" value={teamChoice} onChange={(e) => setTeamChoice(e.target.value)}>
            <option value={NO_TEAM}>No team (assign later)</option>
            {teams.map((t) => (
              <option key={t.name} value={t.name}>{t.name}</option>
            ))}
            {isManagerRole && <option value={NEW_TEAM}>+ Create New Team</option>}
          </select>
        </div>
      )}

      {isManagerRole && teamChoice === NEW_TEAM && (
        <div className="hub-form-row">
          <label>New Team Name</label>
          <input
            className="hub-input"
            value={newTeamName}
            onChange={(e) => setNewTeamName(e.target.value)}
            placeholder="e.g. Sales — West"
          />
        </div>
      )}
    </HubModal>
  );
}

// Lets an admin change an existing user's role (position) and/or move them to
// a different team — e.g. promoting an Executive, or assigning a Team
// Manager to the team they now lead.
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
  // second department for an LMS account (2026-11-30): the same email gets a
  // department account too (one LMS + one department — services/auth/accounts.js)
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.email, open]);

  if (!open || !user) return null;

  const onDepartmentChange = (d) => {
    setDepartment(d);
    setRole((depts[d] || [])[0] || role);
    setReportsTo(""); // parent-role pool changes with department — any previous pick is no longer valid
  };

  const onRoleChange = (r) => {
    setRole(r);
    setReportsTo(""); // parent-role pool changes with role — any previous pick is no longer valid
  };

  // Super Admin's account is provisioned once, outside this UI — its role
  // can't be reassigned from here.
  const isProtectedRole = KNOWN_NON_SELECTABLE_ROLES.includes(user.role);

  // Admin / Sales Manager / Team Manager have no team concept at all. Team
  // Leader either already leads one (shown, not chosen) or can be made lead
  // of an existing team that doesn't have one yet — editing never creates a
  // brand new team, that only happens from Add User.
  const isNoTeamRole = NO_TEAM_FIELD_ROLES.includes(role);
  const isManagerRole = MANAGER_TEAM_ROLES.includes(role);
  const ledTeam = teams.find((t) => t.lead === user.name || t.members.includes(user.name));
  const unledTeams = teams.filter((t) => !t.lead);
  const effectiveTeamChoice = isNoTeamRole ? NO_TEAM : isManagerRole ? (ledTeam ? ledTeam.name : teamChoice) : teamChoice;

  const submit = async () => {
    if (!isProtectedRole) {
      // a candidate's (LMS) account needs Full Name, Email AND Phone (user ask 2026-12-18)
      const needPhone = user.role === "Student";
      if (!name.trim() || !email.trim() || (needPhone && !phone.trim())) {
        return setFormError(needPhone ? "Full Name, Email and Phone Number are required." : "Full Name and Email are required.");
      }
      if (!/.+@.+\..+/.test(email.trim())) return setFormError("Enter a valid email address.");
      if (needPhone && phone.replace(/\D/g, "").length < 10) return setFormError("Enter a valid phone number (at least 10 digits).");
    }
    setSubmitting(true);
    setFormError("");

    const res = await request.update({
      entity: "admin",
      id: user._id,
      jsonData: isProtectedRole
        ? {}
        : {
            name: name.trim(),
            email: email.trim(),
            ...(phone.trim() ? { phone: phone.trim() } : {}),
            role,
            ...(SUB_ROLES[role] ? { subRole: subRoleFor(role, subRole) } : {}),
            reportsTo: SALES_ROLE_PARENT[role] ? reportsTo || "" : "",
            businessName,
            ...(isSalesDept(role) ? { businessSegment } : {}),
          },
    });
    setSubmitting(false);

    if (!res?.success) {
      setFormError(res?.message || "Could not update user.");
      return;
    }

    await onSave(user, isProtectedRole ? user.role : role, { teamChoice: effectiveTeamChoice, newTeamName: "" });
    onClose();
  };

  // Only offered once the manager already has a real (saved) team.
  const isRealTeam = isManagerRole ? !!ledTeam : effectiveTeamChoice !== NO_TEAM;
  // Anyone eligible who isn't already IN this team — including someone
  // currently on a different team, so this doubles as "move them here"
  // (assignUserToTeam already pulls them out of their old team first, see
  // useTeams above), not just a picker for people with no team at all.
  const teamOf = (u) => teams.find((t) => t.members.includes(u.name));
  const assignablePeople = (allUsers ?? []).filter(
    (u) =>
      BELOW_TEAM_MANAGER_ROLES.includes(u.role) &&
      u.email !== user.email &&
      !(ledTeam && ledTeam.members.includes(u.name))
  );

  const assignTeamMember = () => {
    const person = assignablePeople.find((u) => u.email === assignEmail);
    if (!person) return;
    const wasOnAnotherTeam = !!teamOf(person);
    onAssignTeam(person.name, effectiveTeamChoice, "");
    setAssignedNote(`${person.name} ${wasOnAnotherTeam ? "moved" : "added"} to "${effectiveTeamChoice}".`);
    setAssignEmail("");
  };

  return (
    <HubModal
      open={open}
      onClose={onClose}
      title={`Edit — ${user.name}`}
      width={LMS_PANEL_ROLES.includes(user.role) ? 480 : 400}
      footer={
        <>
          <button type="button" className="hub-btn" onClick={onClose}>Cancel</button>
          <button type="button" className="hub-btn hub-btn-primary" onClick={submit} disabled={submitting}>
            {submitting ? "Saving…" : "Save Changes"}
          </button>
        </>
      }
    >
      {formError && (
        <div className="hub-form-row">
          <span className="hub-badge hub-badge-red">{formError}</span>
        </div>
      )}

      {isProtectedRole ? (
        <div className="hub-form-row">
          <label>Full Name</label>
          <div className="hub-input" style={{ background: "#f5f5f5", color: "#8c8c8c" }}>{user.name}</div>
        </div>
      ) : (
        <>
          <div className="hub-form-row">
            <label>Full Name<span style={{ color: "#ef4444" }}> *</span></label>
            <input className="hub-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Rohan Malhotra" />
          </div>
          <div className="hub-form-row">
            <label>Email<span style={{ color: "#ef4444" }}> *</span></label>
            <input className="hub-input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@careerlabconsulting.com" />
            {user.role === "Student" && email.trim() !== (user.email || "") && (
              <span style={{ fontSize: 11.5, color: "#8c8c8c" }}>
                Changing this resets their login password and emails the new credentials to the corrected address.
              </span>
            )}
          </div>
          <div className="hub-form-row">
            <label>Phone Number{user.role === "Student" && <span style={{ color: "#ef4444" }}> *</span>}</label>
            <input className="hub-input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" />
          </div>
        </>
      )}

      {LMS_PANEL_ROLES.includes(user.role) && (() => {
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
              ...(SUB_ROLES[d2.role] ? { subRole: SUB_ROLES[d2.role][0] } : {}),
              ...(d2.business ? { businessName: d2.business } : {}),
            },
          });
          setD2Busy(false);
          if (!r?.success) return setD2Msg({ bad: true, t: r?.message || "Could not add the department." });
          setD2Msg({ bad: false, t: `Added: ${deptName(d2.dept)} · ${roleDisplay(d2.role)}. They log in with the email code for it; the password stays for the LMS.` });
          if (onReload) onReload();
          return null;
        };
        return (
          <div className="hub-form-row um-d2">
            <div className="um-d2-hd">
              <span className="um-d2-ic"><ApartmentOutlined /></span>
              <div>
                <b>Second department</b>
                <small>Same email · LMS keeps its password · the department logs in with the email code</small>
              </div>
            </div>
            {deptAcc ? (
              <div className="um-d2-has">
                <span className="hub-badge hub-badge-blue">{roleDisplay(user.role)}</span>
                <span>+</span>
                <span className="hub-badge hub-badge-green">{ROLE_DEPARTMENT[deptAcc.role] || "Department"} · {roleDisplay(deptAcc.role)}</span>
                <small>This email already has a department account — edit it from its own row.</small>
              </div>
            ) : (
              <>
                <div className="um-d2-grid">
                  <select className="hub-select" aria-label="Department" value={d2.dept} onChange={(e) => setD2((x) => ({ ...x, dept: e.target.value, role: (depts[e.target.value] || [])[0] || "" }))}>
                    <option value="">Department…</option>
                    {d2Depts.map((d) => <option key={d} value={d}>{deptName(d)}</option>)}
                  </select>
                  <select className="hub-select" aria-label="Position" value={d2.role} disabled={!d2.dept} onChange={(e) => setD2((x) => ({ ...x, role: e.target.value }))}>
                    <option value="">Position…</option>
                    {d2Roles.map((r) => <option key={r} value={r}>{roleDisplay(r)}</option>)}
                  </select>
                  <select className="hub-select" aria-label="Business" value={d2.business} onChange={(e) => setD2((x) => ({ ...x, business: e.target.value }))}>
                    <option value="">Business (optional)</option>
                    {BUSINESS_NAMES.map((b) => <option key={b} value={b}>{b}</option>)}
                  </select>
                  {!user.phone && <input className="hub-input" aria-label="Phone" placeholder="Phone (needed)" value={d2.phone} onChange={(e) => setD2((x) => ({ ...x, phone: e.target.value }))} />}
                </div>
                <button type="button" className="hub-btn um-d2-add" disabled={d2Busy || !d2.role} onClick={addSecond}><PlusOutlined /> {d2Busy ? "Adding…" : d2.role ? `Add ${roleDisplay(d2.role)}` : "Add second department"}</button>
              </>
            )}
            {d2Msg && <span className={`hub-badge ${d2Msg.bad ? "hub-badge-red" : "hub-badge-green"}`} style={{ whiteSpace: "normal" }}>{d2Msg.t}</span>}
          </div>
        );
      })()}

      <div className="hub-form-row">
        <label>Department</label>
        {isProtectedRole ? (
          <>
            <div className="hub-input" style={{ background: "#f5f5f5", color: "#8c8c8c" }}>{roleDisplay(user.role)}</div>
            <span style={{ fontSize: 11.5, color: "#8c8c8c" }}>
              Super Admin's role can't be changed here.
            </span>
          </>
        ) : Object.keys(depts).length > 1 ? (
          <select className="hub-select" value={department} onChange={(e) => onDepartmentChange(e.target.value)}>
            {Object.keys(depts).map((d) => <option key={d} value={d}>{deptName(d)}</option>)}
          </select>
        ) : (
          <span className="hub-badge hub-badge-blue">{deptName(Object.keys(depts)[0])}</span>
        )}
      </div>
      {!isProtectedRole && <DeptHeadLine department={department} allUsers={allUsers} />}

      {!isProtectedRole && (depts[department] || []).length > 1 && (
        <div className="hub-form-row">
          <label>Position</label>
          <select className="hub-select" value={role} onChange={(e) => onRoleChange(e.target.value)}>
            {depts[department].map((r) => <option key={r} value={r}>{roleDisplay(r)}</option>)}
          </select>
        </div>
      )}

      {!isProtectedRole && role !== user.role && (
        <div className="hub-form-row">
          <span style={{ fontSize: 11.5, color: "#8c8c8c" }}>
            Their permissions will reset to the "{roleDisplay(role)}" role's default.
          </span>
        </div>
      )}

      {SUB_ROLES[role] && (
        <div className="hub-form-row">
          <label>{role} Position</label>
          <select className="hub-select" value={subRoleFor(role, subRole)} onChange={(e) => setSubRole(e.target.value)}>
            {SUB_ROLES[role].map((r) => <option key={r} value={r}>{subRoleLabel(role, r)}</option>)}
          </select>
        </div>
      )}

      {!isProtectedRole && (
        <BusinessFields
          role={role}
          businessName={businessName}
          onBusinessName={setBusinessName}
          businessSegment={businessSegment}
          onBusinessSegment={setBusinessSegment}
        />
      )}

      {!isProtectedRole && (
        <ReportsToField role={role} value={reportsTo} onChange={setReportsTo} allUsers={allUsers} excludeEmail={user.email} />
      )}

      {isNoTeamRole ? null : isManagerRole ? (
        <div className="hub-form-row">
          <label>Team</label>
          {ledTeam ? (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: "10px 14px",
                borderRadius: 8,
                background: "#f0f6ff",
                border: "1px solid #dbe4f3",
              }}
            >
              <span style={{ width: 9, height: 9, borderRadius: "50%", background: ledTeam.color || "#2563eb", flexShrink: 0 }} />
              <strong style={{ fontSize: 13.5, color: "#101828" }}>{ledTeam.name}</strong>
              <span style={{ fontSize: 11.5, color: "#8c8c8c", marginLeft: "auto" }}>
                {ledTeam.members.length} member{ledTeam.members.length === 1 ? "" : "s"}
              </span>
            </div>
          ) : unledTeams.length > 0 ? (
            <>
              <select className="hub-select" value={teamChoice} onChange={(e) => setTeamChoice(e.target.value)}>
                <option value={NO_TEAM}>Not leading a team</option>
                {unledTeams.map((t) => (
                  <option key={t.name} value={t.name}>{t.name}</option>
                ))}
              </select>
              <span style={{ fontSize: 11.5, color: "#8c8c8c" }}>
                Saving will make {user.name} the lead of the selected team.
              </span>
            </>
          ) : (
            <span style={{ fontSize: 11.5, color: "#8c8c8c" }}>
              No existing team without a lead — create one from Add User instead.
            </span>
          )}
        </div>
      ) : (
        <div className="hub-form-row">
          <label>Team</label>
          <select className="hub-select" value={teamChoice} onChange={(e) => setTeamChoice(e.target.value)}>
            <option value={NO_TEAM}>No team</option>
            {teams.map((t) => (
              <option key={t.name} value={t.name}>{t.name}</option>
            ))}
          </select>
        </div>
      )}

      {isManagerRole && isRealTeam && (
        <div className="hub-form-row">
          <label>Assign a team member to "{ledTeam.name}"</label>
          <div className="hub-row" style={{ gap: 8, flexWrap: "nowrap" }}>
            <select
              className="hub-select"
              style={{ flex: 1 }}
              value={assignEmail}
              onChange={(e) => setAssignEmail(e.target.value)}
            >
              <option value="">Select a team member by email…</option>
              {assignablePeople.map((sp) => {
                const spTeam = teamOf(sp);
                return (
                  <option key={sp.email} value={sp.email}>
                    {sp.name} · {sp.email} ({roleDisplay(sp.role)}){spTeam ? ` — currently on ${spTeam.name}` : ""}
                  </option>
                );
              })}
            </select>
            <button type="button" className="hub-btn" disabled={!assignEmail} onClick={assignTeamMember}>
              {teamOf(assignablePeople.find((u) => u.email === assignEmail) || {}) ? "Move here" : "+ Add"}
            </button>
          </div>
          {assignablePeople.length === 0 && (
            <span style={{ fontSize: 11.5, color: "#8c8c8c" }}>
              No other eligible accounts to add.
            </span>
          )}
          {assignedNote && <span className="hub-badge hub-badge-green">{assignedNote}</span>}
        </div>
      )}
    </HubModal>
  );
}

// Shows one user's own permission grid (seeded from their role's defaults)
// and lets it be toggled per module — independent of other users on the same role.
function UserPermissionsModal({ open, user, onClose, onToggle, onReset }) {
  if (!open || !user) return null;

  const perms = user.permissions;
  const enabledCount = Object.values(perms).filter((p) => p.view || p.edit || p.delete).length;

  return (
    <HubModal
      open={open}
      onClose={onClose}
      title={`Permissions — ${user.name}`}
      subtitle={`Role: ${roleDisplay(user.role)} · toggle View, Edit and Delete to add or remove access per module`}
      width={520}
      footer={
        <>
          <button type="button" className="hub-btn" onClick={onReset}>
            <ReloadOutlined /> Reset to Role Default
          </button>
          <button type="button" className="hub-btn hub-btn-primary" onClick={onClose}>
            Done
          </button>
        </>
      }
    >
      <div className="hub-row" style={{ justifyContent: "space-between", marginBottom: 14 }}>
        <span style={{ fontSize: 12, color: "#8c8c8c" }}>
          Turning a switch on adds that access; turning it off removes it — just for this user.
        </span>
        <span className="hub-badge hub-badge-purple">
          {enabledCount}/{modules.length} modules enabled
        </span>
      </div>

      <div className="hub-table-wrapper">
        <table className="hub-table">
          <thead>
            <tr>
              <th>Module</th>
              <th>View</th>
              <th>Edit</th>
              <th>Delete</th>
            </tr>
          </thead>
          <tbody>
            {modules.map((mod) => {
              const p = perms[mod];
              return (
                <tr key={mod}>
                  <td>{mod}</td>
                  <td>
                    <button
                      type="button"
                      className={`hub-switch ${p.view ? "on" : ""}`}
                      onClick={() => onToggle(mod, "view")}
                    />
                  </td>
                  <td>
                    <button
                      type="button"
                      className={`hub-switch ${p.edit ? "on" : ""}`}
                      onClick={() => onToggle(mod, "edit")}
                    />
                  </td>
                  <td>
                    <button
                      type="button"
                      className={`hub-switch ${p.delete ? "on" : ""}`}
                      onClick={() => onToggle(mod, "delete")}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </HubModal>
  );
}

// canCreate controls only the "Add User" button — who is actually allowed to
// create a user of a given role is enforced server-side regardless of this
// flag (see AddUserModal's comment above); this just keeps the button from
// being offered to people the backend would reject anyway.
export default function Users({
  teams,
  onAssignTeam,
  onTeamsChanged,
  roleFilter,
  canCreate = true,
  excludeRoles,
  roleOptions,
  salesOnly = false, // Sales › User Management (2026-12-29): only Sales people
  leaderMode = false, // Team Leader: new people join their team on the server, no Create Team
}) {
  // Sales Manager/Team Manager can only ever create/edit Sales-role users
  // (enforced server-side — see createUserController/create.js, update.js),
  // so Add/Edit User's Department picker is pinned to Sales for them rather
  // than offering Finance/Support/Admin/LMS options that would just 403.
  // Only kicks in when nothing more specific was already passed in (e.g. the
  // HRMS "Users" tab already scopes roleOptions itself).
  const { role: viewerRole } = usePermission();
  const effectiveRoleOptions =
    roleOptions || (salesOnly || ["Sales Manager", "Team Manager"].includes(viewerRole) ? DEPARTMENT_ROLES.Sales : roles);

  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [teamsOpen, setTeamsOpen] = useState(false);
  const [permUserEmail, setPermUserEmail] = useState(null);
  const [editUserEmail, setEditUserEmail] = useState(null);
  const [detailUser, setDetailUser] = useState(null);
  // Only meaningful on the unfiltered "All Users" view — a roleFilter tab
  // (Instructors/Candidates) already pins to one role, which is itself a
  // single department, so the picker would be redundant there.
  const [departmentFilter, setDepartmentFilter] = useState("");
  // filter bar (2026-11-30): see everyone together or any slice of them
  const EMPTY_F = { q: "", role: "", status: "", team: "", joined: "", from: "", to: "", erp: "", sort: "new" };
  const [f, setF] = useState(EMPTY_F);
  const setFv = (k) => (e) => setF((x) => ({ ...x, [k]: e && e.target ? e.target.value : e }));
  // Grid / List view + paging (user ask 2026-12-06) — the view is remembered per browser
  const [view, setViewState] = useState(() => {
    try {
      return window.localStorage.getItem("um:view") === "grid" ? "grid" : "list";
    } catch (e) {
      return "list";
    }
  });
  const setView = (v) => {
    setViewState(v);
    try {
      window.localStorage.setItem("um:view", v);
    } catch (e) {
      /* storage blocked */
    }
  };
  const [perPage, setPerPage] = useState(10);
  const [page, setPage] = useState(1);
  const depts = departmentsFor(effectiveRoleOptions);

  // Load real users from the backend (GET /api/admin/list), then load each
  // one's saved permissions — anyone with no saved record yet gets seeded
  // from their role's CURRENT saved default (scope: 'role', key: role) —
  // i.e. whatever an admin actually configured via Roles & Permissions —
  // and saved immediately (scope: 'user', key: email). Previously this
  // seeded from the static computed default instead, so a brand-new user
  // got stuck with the original out-of-the-box permissions forever (that
  // wrong 'user' record then permanently shadows the role default — see
  // fetchMatrix in permissionContext/index.jsx's userRecord || roleRecord)
  // even after an admin had since customized and saved that role's real
  // active permissions. Only roles nobody has ever customized still fall
  // back to the static default, same as before.
  const loadUsers = async () => {
    setLoading(true);
    const usersRes = await request.list({ entity: "admin", options: salesOnly ? { sales: 1 } : {} });
    const backendUsers = usersRes?.success ? usersRes.result : [];

    const userRecords = await fetchPermissionRecords("user");
    const roleRecords = await fetchPermissionRecords("role");
    const byEmail = Object.fromEntries(userRecords.map((r) => [r.key, r]));
    const byRole = Object.fromEntries(roleRecords.map((r) => [r.key, r]));
    const base = defaultMatrix();

    const loaded = [];
    for (const u of backendUsers) {
      const resolvedRole =
        roles.includes(u.role) || KNOWN_NON_SELECTABLE_ROLES.includes(u.role)
          ? u.role
          : ROLE_ALIASES[u.role] || DEFAULT_FALLBACK_ROLE;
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
        photo: u.photo || "",
        init: initialsOf([u.name, u.surname].filter(Boolean).join(" ") || u.email),
        color: colorFor(u.email),
      };

      // One email can hold an LMS + a department account — each has its own
      // permission record (config/roles.js permissionKeyFor).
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
            matrix: filled,
          });
          if (saved?.success) permRecordId = saved.result._id;
        }
        loaded.push({ ...displayUser, permissions: filled, permRecordId });
      } else {
        const roleRecord = byRole[displayUser.role];
        const defaultForRole = roleRecord
          ? fillMatrixDefaults(roleRecord.matrix, displayUser.role).matrix
          : base[displayUser.role];
        const saved = await savePermissionRecord({
          scope: "user",
          key: permKey,
          matrix: defaultForRole,
        });
        loaded.push({
          ...displayUser,
          permissions: defaultForRole,
          permRecordId: saved?.success ? saved.result._id : undefined,
        });
      }
    }

    setUsers(loaded);
    setLoading(false);
  };

  useEffect(() => {
    loadUsers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Rows are identified by account _id, never email — one email can have
  // two accounts (LMS + department).
  const togglePermission = async (id, mod, permType) => {
    const target = users.find((u) => u._id === id);
    if (!target) return;

    const updatedMatrix = {
      ...target.permissions,
      [mod]: { ...target.permissions[mod], [permType]: !target.permissions[mod][permType] },
    };
    setUsers((prev) => prev.map((u) => (u._id === id ? { ...u, permissions: updatedMatrix } : u)));

    const saved = await savePermissionRecord({
      id: target.permRecordId,
      scope: "user",
      key: permissionKeyFor(target),
      matrix: updatedMatrix,
    });
    if (saved?.success) {
      setUsers((prev) => prev.map((u) => (u._id === id ? { ...u, permRecordId: saved.result._id } : u)));
    }
  };

  // Same role-default-first resolution as loadUsers' initial seeding — a
  // "Reset" should put a user back on their role's real current permissions,
  // not the original static out-of-the-box ones if an admin has since
  // customized that role via Roles & Permissions.
  const resetPermissions = async (id) => {
    const target = users.find((u) => u._id === id);
    if (!target) return;

    const roleRecords = await fetchPermissionRecords("role");
    const roleRecord = roleRecords.find((r) => r.key === target.role);
    const defaults = roleRecord ? fillMatrixDefaults(roleRecord.matrix, target.role).matrix : defaultMatrix()[target.role];
    setUsers((prev) => prev.map((u) => (u._id === id ? { ...u, permissions: defaults } : u)));

    const saved = await savePermissionRecord({
      id: target.permRecordId,
      scope: "user",
      key: permissionKeyFor(target),
      matrix: defaults,
    });
    if (saved?.success) {
      setUsers((prev) => prev.map((u) => (u._id === id ? { ...u, permRecordId: saved.result._id } : u)));
    }
  };

  const permUser = users.find((u) => u._id === permUserEmail) ?? null;
  const editUser = users.find((u) => u._id === editUserEmail) ?? null;

  // Role changed → the server already gave them the NEW role's permissions
  // (same as that role's other users — services/access/seedPermissions.js,
  // 2026-12-12). This used to overwrite that with the static out-of-the-box
  // default, losing what admins had set up for the role.
  const saveUserEdit = async (user, newRole, teamInfo) => {
    onAssignTeam(user.name, teamInfo.teamChoice, teamInfo.newTeamName);
    await loadUsers();
  };

  // Deactivate / Activate (PATCH /api/admin/set-enabled/:id) — a deactivated
  // user gets no login OTP, can't log in, and is logged out everywhere.
  // Attendance ERP login email (everyone except Sales, the owner and Super
  // Admin — Sales get their login with the account email) — POST
  // /api/attendance-erp/admin/invite/:id; the tooltip shows the last send.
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
    if (res?.success) setUsers((prev) => prev.map((u) => (u._id === user._id ? { ...u, enabled: next } : u)));
  };

  // Soft delete (DELETE /api/admin/delete/:id) — the user stops showing here
  // but stays visible, and restorable, under the "Deleted Users" tab.
  const deleteUser = async (user) => {
    if (!window.confirm(`Delete ${user.name}? They'll be moved to Deleted Users and can be restored later.`)) return;
    const res = await request.delete({ entity: "admin", id: user._id });
    if (res?.success) {
      setUsers((prev) => prev.filter((u) => u._id !== user._id));
    }
  };

  // The Department dropdown is built from `depts` (departmentsFor(effectiveRoleOptions)
  // above) — a true CRM admin always gets every department (even one with
  // zero users in it right now, e.g. before the first Finance hire), while
  // Sales Manager/Team Manager's effectiveRoleOptions is already pinned to
  // Sales-only, so this naturally collapses to just "Sales" for them and the
  // dropdown (and its now-pointless Finance/Support/Admin/… options) simply
  // doesn't render — same `length > 1` condition that already hides it for a
  // roleFilter tab like HRMS's Instructors/Candidates view below. (A data-
  // presence-based version of this — only listing departments some user
  // currently holds — was tried and reverted: it also hid a department from
  // a true admin whenever it happened to have zero users, which was wrong.)

  // LMS has no single-role shape like Sales/Finance/Support/Admin do — it's
  // Instructors and Candidates, which used to be their own tabs — so its
  // filter entries are per-role ("role:Teacher") instead of one "LMS" bucket.
  const teamOfUser = (u) => (teams || []).find((t) => t.lead === u.name || (t.members || []).includes(u.name)) || null;
  const visibleUsers = users
    .filter((u) => !roleFilter || u.role === roleFilter)
    .filter((u) => !excludeRoles || !excludeRoles.includes(u.role))
    .filter((u) => {
      if (!departmentFilter) return true;
      if (departmentFilter.startsWith("role:")) return u.role === departmentFilter.slice(5);
      return ROLE_DEPARTMENT[u.role] === departmentFilter;
    })
    .filter((u) => {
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
        const now = new Date();
        const sod = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        if (f.joined === "today" && c < sod) return false;
        if (f.joined === "7" && c < new Date(sod.getTime() - 6 * 864e5)) return false;
        if (f.joined === "30" && c < new Date(sod.getTime() - 29 * 864e5)) return false;
        if (f.joined === "month" && c < new Date(now.getFullYear(), now.getMonth(), 1)) return false;
        if (f.joined === "range") {
          if (f.from && c < new Date(f.from + "T00:00:00")) return false;
          if (f.to && c > new Date(f.to + "T23:59:59")) return false;
        }
      }
      return true;
    })
    .sort((a, b) => {
      if (f.sort === "name") return String(a.name || a.email).localeCompare(String(b.name || b.email));
      const ta = a.created ? new Date(a.created).getTime() : 0;
      const tb = b.created ? new Date(b.created).getTime() : 0;
      return f.sort === "old" ? ta - tb : tb - ta;
    });
  // counts use the tab scope only (role tab / excluded roles), not the filters
  const scopedUsers = users.filter((u) => (!roleFilter || u.role === roleFilter) && (!excludeRoles || !excludeRoles.includes(u.role)));
  const rolesPresent = [...new Set(scopedUsers.map((u) => u.role))].sort((a, b) => roleDisplay(a).localeCompare(roleDisplay(b)));
  const activeCount = scopedUsers.filter((u) => u.enabled).length;
  const filtersOn = !!departmentFilter || Object.keys(EMPTY_F).some((k) => f[k] !== EMPTY_F[k]);
  const resetFilters = () => { setF(EMPTY_F); setDepartmentFilter(""); };

  // paging — back to page 1 whenever the filters / page size change
  const pageCount = Math.max(1, Math.ceil(visibleUsers.length / perPage));
  const curPage = Math.min(page, pageCount);
  const pageUsers = visibleUsers.slice((curPage - 1) * perPage, curPage * perPage);
  // eslint-disable-next-line react-hooks/rules-of-hooks
  useEffect(() => setPage(1), [JSON.stringify(f), departmentFilter, perPage, roleFilter]);
  const pageList = (() => {
    const out = [];
    for (let p = 1; p <= pageCount; p += 1) {
      if (p === 1 || p === pageCount || Math.abs(p - curPage) <= 1) out.push(p);
      else if (out[out.length - 1] !== "…") out.push("…");
    }
    return out;
  })();

  const departmentFilterLabel = departmentFilter.startsWith("role:")
    ? `${roleDisplay(departmentFilter.slice(5))}s`
    : departmentFilter;

  // Team Leader (2026-12-06): manages the people of their own team who rank
  // below them — edit + activate/deactivate. No delete / permissions / new
  // users / ERP email (managers do those); the server enforces the same.
  const isTL = viewerRole === "Team Leader";
  const TL_BELOW = ["Assistant Team Leader", "Senior Executive", "Executive", "Sales Intern"];
  const tlCan = (u) => !isTL || TL_BELOW.includes(u.role);

  // the row / card action buttons (icon + tooltip) — shared by List and Grid view
  const actionsFor = (u) => (
                    <div className="hub-row um-actions" style={{ gap: 6, flexWrap: "nowrap", justifyContent: "center" }}>
                      {!NO_EDIT_ROLES.includes(u.role) && tlCan(u) && (
                        <Tooltip overlayClassName="um-tip" title="Edit">
                          <button type="button" className="hub-btn um-ico" aria-label={`Edit ${u.name || u.email}`} onClick={() => setEditUserEmail(u._id)}>
                            <EditOutlined />
                          </button>
                        </Tooltip>
                      )}
                      {!isTL && MANAGER_TEAM_ROLES.includes(u.role) &&
                        !teams.some((t) => t.lead === u.name || t.members.includes(u.name)) && (
                          <Tooltip overlayClassName="um-tip" title="Create Team">
                            <button type="button" className="hub-btn um-ico" aria-label={`Create a team for ${u.name || u.email}`} onClick={() => setTeamsOpen(true)}>
                              <TeamOutlined />
                            </button>
                          </Tooltip>
                        )}
                      {!isTL && (
                      <Tooltip overlayClassName="um-tip" title="Permissions">
                        <button type="button" className="hub-btn um-ico" aria-label={`Permissions of ${u.name || u.email}`} onClick={() => setPermUserEmail(u._id)}>
                          <SafetyCertificateOutlined />
                        </button>
                      </Tooltip>
                      )}
                      {!isTL && erpInviteable(u.role) && (
                        <Tooltip overlayClassName="um-tip"
                          title={
                            <>
                              Send ERP login email
                              <div style={{ fontSize: 11, opacity: 0.8 }}>
                                {erpInvites[u._id]
                                  ? `Last sent ${new Date(erpInvites[u._id].at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}${erpInvites[u._id].by ? ` · ${erpInvites[u._id].by}` : ""}`
                                  : "Not sent yet"}
                              </div>
                            </>
                          }
                        >
                          <span style={{ display: "inline-flex" }}>
                            <button
                              type="button"
                              className="hub-btn um-ico"
                              aria-label={`Send ERP login email to ${u.email}`}
                              disabled={invitingId === u._id || !u.enabled}
                              style={{ color: "#4f46e5", borderColor: erpInvites[u._id] ? "#c7d2fe" : "#a5b4fc" }}
                              onClick={() => sendErpInvite(u)}
                            >
                              <MailOutlined />
                            </button>
                          </span>
                        </Tooltip>
                      )}
                      {tlCan(u) && (
                      <Tooltip overlayClassName="um-tip" title={u.enabled ? "Deactivate — block login, logged out everywhere" : "Activate — allow login again"}>
                        {/* span: a disabled button fires no hover, the tooltip still needs one */}
                        <span style={{ display: "inline-flex" }}>
                          <button
                            type="button"
                            className="hub-btn um-ico"
                            aria-label={`${u.enabled ? "Deactivate" : "Activate"} ${u.name || u.email}`}
                            disabled={enablingId === u._id}
                            style={u.enabled ? { color: "#b45309", borderColor: "#fde68a" } : { color: "#16a34a", borderColor: "#bbf7d0" }}
                            onClick={() => toggleEnabled(u)}
                          >
                            {u.enabled ? <StopOutlined /> : <CheckCircleOutlined />}
                          </button>
                        </span>
                      </Tooltip>
                      )}
                      {!isTL && (
                      <Tooltip overlayClassName="um-tip" title="Delete">
                        <button
                          type="button"
                          className="hub-btn um-ico"
                          aria-label={`Delete ${u.name || u.email}`}
                          style={{ color: "#e11d48", borderColor: "#fecdd3" }}
                          onClick={() => deleteUser(u)}
                        >
                          <DeleteOutlined />
                        </button>
                      </Tooltip>
                      )}
                    </div>
  );

  if (loading) {
    return (
      <div className="hub-card">
        <div className="hub-empty">Loading users…</div>
      </div>
    );
  }

  return (
    <>
      <div className="hub-card">
        <div className="hub-card-header">
          <h3>{roleFilter ? `${roleDisplay(roleFilter)}s` : "All Users"}</h3>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <div className="um-view" role="group" aria-label="View">
              <button type="button" className={view === "grid" ? "on" : ""} aria-pressed={view === "grid"} onClick={() => setView("grid")}>
                <AppstoreOutlined /> Grid View
              </button>
              <button type="button" className={view === "list" ? "on" : ""} aria-pressed={view === "list"} onClick={() => setView("list")}>
                <UnorderedListOutlined /> List View
              </button>
            </div>
            {canCreate && (
              <>
                {!leaderMode && (
                <button
                  className="hub-btn"
                  type="button"
                  onClick={() => setTeamsOpen(true)}
                >
                  <TeamOutlined /> Create Team
                </button>
                )}
                <button
                  className="hub-btn hub-btn-primary"
                  type="button"
                  onClick={() => setAddOpen(true)}
                >
                  <UserAddOutlined /> Add {roleDisplay(roleFilter) || "User"}
                </button>
              </>
            )}
          </div>
        </div>

        <div className="um-filters">
          <div className="um-chips">
            <button type="button" className={`um-chip${!f.status ? " on" : ""}`} onClick={() => setF((x) => ({ ...x, status: "" }))}>All <b>{scopedUsers.length}</b></button>
            <button type="button" className={`um-chip ok${f.status === "active" ? " on" : ""}`} onClick={() => setF((x) => ({ ...x, status: "active" }))}>Active <b>{activeCount}</b></button>
            <button type="button" className={`um-chip off${f.status === "inactive" ? " on" : ""}`} onClick={() => setF((x) => ({ ...x, status: "inactive" }))}>Deactivated <b>{scopedUsers.length - activeCount}</b></button>
            <span className="um-count">Showing <b>{visibleUsers.length}</b> of {scopedUsers.length}</span>
            {filtersOn && <button type="button" className="um-reset" onClick={resetFilters}><CloseOutlined /> Reset filters</button>}
          </div>
          <div className="um-frow">
            <label className="um-search"><SearchOutlined /><input value={f.q} onChange={setFv("q")} placeholder="Search name, email, phone, role…" /></label>
            {!roleFilter && Object.keys(depts).length > 1 && (
              <select className="hub-select um-sel" value={departmentFilter} onChange={(e) => setDepartmentFilter(e.target.value)} aria-label="Department">
                <option value="">All departments</option>
                {Object.entries(depts).flatMap(([d, deptRoles]) =>
                  d === "LMS"
                    ? deptRoles.map((r) => <option key={`role:${r}`} value={`role:${r}`}>{roleDisplay(r)}s</option>)
                    : [<option key={d} value={d}>{deptName(d)}</option>]
                )}
              </select>
            )}
            {!roleFilter && (
              <select className="hub-select um-sel" value={f.role} onChange={setFv("role")} aria-label="Role">
                <option value="">All roles</option>
                {rolesPresent.map((r) => <option key={r} value={r}>{roleDisplay(r)}</option>)}
              </select>
            )}
            <select className="hub-select um-sel" value={f.status} onChange={setFv("status")} aria-label="Status">
              <option value="">Any status</option>
              <option value="active">Active — can log in</option>
              <option value="inactive">Deactivated</option>
            </select>
            {(teams || []).length > 0 && (
              <select className="hub-select um-sel" value={f.team} onChange={setFv("team")} aria-label="Team">
                <option value="">All teams</option>
                <option value="__none">No team</option>
                {teams.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
              </select>
            )}
            <select className="hub-select um-sel" value={f.joined} onChange={setFv("joined")} aria-label="Joined">
              <option value="">Joined: any time</option>
              <option value="today">Joined today</option>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="month">This month</option>
              <option value="range">Date range…</option>
            </select>
            {f.joined === "range" && (
              <span className="um-range">
                <input type="date" value={f.from} onChange={setFv("from")} aria-label="From" />
                <span>to</span>
                <input type="date" value={f.to} onChange={setFv("to")} aria-label="To" />
              </span>
            )}
            <select className="hub-select um-sel" value={f.erp} onChange={setFv("erp")} aria-label="ERP login email">
              <option value="">ERP email: any</option>
              <option value="sent">ERP email sent</option>
              <option value="not">ERP email not sent</option>
            </select>
            <select className="hub-select um-sel" value={f.sort} onChange={setFv("sort")} aria-label="Sort">
              <option value="new">Newest first</option>
              <option value="old">Oldest first</option>
              <option value="name">Name A–Z</option>
            </select>
          </div>
        </div>

        {view === "grid" ? (
          <div className="um-grid">
            {visibleUsers.length === 0 && <div className="hub-empty" style={{ gridColumn: "1 / -1" }}>{filtersOn && users.length ? "No users match these filters." : "No users yet — add one to get started."}</div>}
            {pageUsers.map((u) => (
              <div
                key={u._id}
                className={`um-card${hasDetail(u) ? " click" : ""}`}
                onClick={hasDetail(u) ? () => setDetailUser(u) : undefined}
                title={hasDetail(u) ? "Click for full details" : undefined}
              >
                <div className="um-card-top">
                  <div className="um-card-avw">
                    <UserAvatar id={u._id} email={u.email} name={u.name} photo={u.photo} color={u.color} className="um-card-av">{u.init}</UserAvatar>
                    <span className={`um-card-dot${u.enabled ? " on" : ""}`} aria-hidden="true" />
                  </div>
                  <div className="um-card-id">
                    <b className="um-card-name" title={u.name}>{u.name || u.email}</b>
                    <span className="hub-badge hub-badge-blue um-card-role">
                      {u.jobTitle ? `${u.jobTitle} · ` : ""}{roleDisplay(u.role)}{SUB_ROLES[u.role] && u.subRole ? ` · ${subRoleLabel(u.role, u.subRole)}` : ""}
                    </span>
                  </div>
                </div>
                <div className="um-card-info">
                  <span title={u.email}><MailOutlined /> {u.email}</span>
                  <span><CalendarOutlined /> Joined: {u.created ? new Date(u.created).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—"}</span>
                </div>
                <div className="um-card-foot" onClick={(e) => e.stopPropagation()}>
                  <span className={`um-card-st${u.enabled ? " on" : ""}`}>{u.enabled ? "Active — can log in" : "Deactivated"}</span>
                  {actionsFor(u)}
                </div>
              </div>
            ))}
            {canCreate && curPage === pageCount && (
              <button type="button" className="um-card um-card-add" onClick={() => setAddOpen(true)}>
                <PlusOutlined className="um-card-add-ic" />
                <b>Add New {roleDisplay(roleFilter) || "User"}</b>
                <span>Click here to add a new {(roleDisplay(roleFilter) || "user").toLowerCase()}</span>
              </button>
            )}
          </div>
        ) : (
        <div className="hub-table-wrapper">
          <table className="hub-table">
            <thead>
              <tr>
                <th style={{ width: 190 }}>User</th>
                <th style={{ width: 230 }}>Email</th>
                <th style={{ width: 130 }}>Role</th>
                <th style={{ width: 120 }}>Joined</th>
                <th style={{ width: 150 }}>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleUsers.length === 0 && (
                <tr>
                  <td colSpan={6}>
                    <div className="hub-empty">
                      {filtersOn && users.length ? "No users match these filters." : roleFilter === "Student"
                        ? "No candidates yet — candidates added from the LMS show up here automatically, or add one directly."
                        : roleFilter
                        ? `No ${roleDisplay(roleFilter).toLowerCase()}s yet — add one to get started.`
                        : departmentFilter.startsWith("role:")
                        ? `No ${departmentFilterLabel.toLowerCase()} yet.`
                        : departmentFilter
                        ? `No users in ${departmentFilter} yet.`
                        : "No users yet — add one to get started."}
                    </div>
                  </td>
                </tr>
              )}
              {pageUsers.map((u) => (
                <tr
                  key={u._id}
                  className="um-row"
                  style={hasDetail(u) ? { cursor: "pointer" } : undefined}
                  title={hasDetail(u) ? "Click for full details" : undefined}
                  onClick={hasDetail(u) ? () => setDetailUser(u) : undefined}
                >
                  <td>
                    <div className="hub-person">
                      <UserAvatar id={u._id} email={u.email} name={u.name} photo={u.photo} color={u.color}>{u.init}</UserAvatar>
                      {u.name}
                      {u.created && Date.now() - new Date(u.created).getTime() < 3 * 864e5 && <span className="um-new-badge" title="Added in the last 3 days">New</span>}
                    </div>
                  </td>
                  <td>{u.email}</td>
                  <td>
                    <span className="hub-badge hub-badge-blue">
                      {u.jobTitle ? `${u.jobTitle} · ` : ""}{roleDisplay(u.role)}{SUB_ROLES[u.role] && u.subRole ? ` · ${subRoleLabel(u.role, u.subRole)}` : ""}
                    </span>
                  </td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    {u.created
                      ? new Date(u.created).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })
                      : "—"}
                  </td>
                  <td>
                    <span className={`hub-badge ${u.enabled ? "hub-badge-green" : "hub-badge-gray"}`}>
                      {u.enabled ? "Active — can log in" : "Deactivated"}
                    </span>
                  </td>
                  <td onClick={(e) => e.stopPropagation()} style={{ cursor: "default" }}>
                    {/* Icon-only actions; the name shows in a tooltip on hover/focus (user ask 2026-11-28). */}
                    {actionsFor(u)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )}

        {visibleUsers.length > 0 && (
          <div className="um-pager">
            <label className="um-pp">
              <select className="hub-select" value={perPage} onChange={(e) => setPerPage(Number(e.target.value))} aria-label="Users per page">
                {[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n} per page</option>)}
              </select>
            </label>
            <span className="um-pg-info">{(curPage - 1) * perPage + 1}–{Math.min(curPage * perPage, visibleUsers.length)} of {visibleUsers.length}</span>
            <div className="um-pages" role="navigation" aria-label="Pages">
              <button type="button" className="um-pg" disabled={curPage === 1} onClick={() => setPage(curPage - 1)} aria-label="Previous page"><LeftOutlined /></button>
              {pageList.map((p, i) => (p === "…" ? <span key={`e${i}`} className="um-pg-gap">…</span> : (
                <button key={p} type="button" className={`um-pg${p === curPage ? " on" : ""}`} aria-current={p === curPage ? "page" : undefined} onClick={() => setPage(p)}>{p}</button>
              )))}
              <button type="button" className="um-pg" disabled={curPage === pageCount} onClick={() => setPage(curPage + 1)} aria-label="Next page"><RightOutlined /></button>
            </div>
          </div>
        )}
      </div>

      {canCreate && (
        <>
          <AddUserModal
            open={addOpen}
            onClose={() => setAddOpen(false)}
            teams={teams}
            initialRole={roleFilter}
            roleOptions={effectiveRoleOptions}
            allUsers={users}
            onAdd={async (u, teamInfo) => {
              await loadUsers();
              // a Team Leader's new person already joined their team on the server
              if (leaderMode) {
                if (onTeamsChanged) onTeamsChanged();
              } else onAssignTeam(u.name, teamInfo.teamChoice, teamInfo.newTeamName);
            }}
          />
          <TeamsModal
            open={teamsOpen}
            onClose={() => setTeamsOpen(false)}
            teams={teams}
            allUsers={users}
            onAssignTeam={onAssignTeam}
            onTeamsChanged={onTeamsChanged}
          />
        </>
      )}

      <EditUserModal
        open={!!editUserEmail}
        user={editUser}
        teams={teams}
        allUsers={users}
        onAssignTeam={onAssignTeam}
        onClose={() => setEditUserEmail(null)}
        onSave={saveUserEdit}
        onReload={loadUsers}
        roleOptions={effectiveRoleOptions}
      />

      <UserDetailModal
        open={!!detailUser && isSalesDept(detailUser.role)}
        userId={detailUser?._id}
        color={detailUser?.color}
        init={detailUser?.init}
        onClose={() => setDetailUser(null)}
        onEdit={!detailUser || NO_EDIT_ROLES.includes(detailUser.role) || !tlCan(detailUser) ? undefined : () => { const id = detailUser._id; setDetailUser(null); setEditUserEmail(id); }}
        onPermissions={isTL ? undefined : () => { const id = detailUser._id; setDetailUser(null); setPermUserEmail(id); }}
        onToggle={!detailUser || !tlCan(detailUser) ? undefined : () => { const du = detailUser; setDetailUser(null); toggleEnabled(du); }}
        onDelete={isTL ? undefined : () => { const du = detailUser; setDetailUser(null); deleteUser(du); }}
      />

      <CandidateDetailModal
        open={!!detailUser && detailUser.role === "Student"}
        email={detailUser?.email}
        onClose={() => setDetailUser(null)}
      />

      <UserPermissionsModal
        open={!!permUserEmail}
        user={permUser}
        onClose={() => setPermUserEmail(null)}
        onToggle={(mod, permType) => togglePermission(permUserEmail, mod, permType)}
        onReset={() => resetPermissions(permUserEmail)}
      />
    </>
  );
}
