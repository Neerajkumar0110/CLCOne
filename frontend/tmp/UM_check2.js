import { Fragment, jsx, jsxs } from "react/jsx-runtime";
import React, { useEffect, useState } from "react";
import HubTabs from "@/components/HubTabs";
import HubModal from "@/components/HubModal";
import { request } from "@/request";
import {
  SafetyCertificateOutlined,
  UserAddOutlined,
  EditOutlined,
  DeleteOutlined,
  UndoOutlined,
  TeamOutlined,
  ClockCircleOutlined,
  PlusOutlined,
  UsergroupDeleteOutlined,
  MoreOutlined,
  DownOutlined
} from "@ant-design/icons";
import { fillMatrixDefaults } from "@/config/defaultPermissionMatrix";
import { ROLE_COLORS } from "@/config/roles";
import { usePermission } from "@/context/permissionContext";
import { useSelector } from "react-redux";
import { selectCurrentAdmin } from "@/redux/auth/selectors";
import Users, {
  initialsOf,
  colorFor,
  roles,
  roleDisplay,
  modules,
  defaultMatrix,
  fetchPermissionRecords,
  savePermissionRecord,
  NEW_TEAM_COLORS,
  useTeams
} from "./Users";
import UserGrid from "./UserGrid";
import UserDetailModal from "./UserDetailModal";
function DeletedUsers() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const load = async () => {
    setLoading(true);
    const res = await request.list({ entity: "admin", options: { removed: "true" } });
    const backendUsers = res?.success ? res.result : [];
    setUsers(
      backendUsers.map((u) => {
        const name = [u.name, u.surname].filter(Boolean).join(" ");
        return { ...u, name, init: initialsOf(name || u.email), color: colorFor(u.email) };
      })
    );
    setLoading(false);
  };
  useEffect(() => {
    load();
  }, []);
  const currentAdmin = useSelector(selectCurrentAdmin);
  const canPurge = ["owner", "Super Admin", "Admin"].includes(currentAdmin?.role);
  const [purge, setPurge] = useState(null);
  const [detailUser, setDetailUser] = useState(null);
  const openPurge = async (user) => {
    setPurge({ user, preview: null, busy: true, typed: "" });
    const r = await request.get({ entity: `admin/purge/${user._id}` });
    setPurge((p) => p ? { ...p, busy: false, preview: r?.success ? r.result : null, error: r?.success ? null : r?.message || "Could not load the preview." } : p);
  };
  const doPurge = async () => {
    if (!purge) return;
    setPurge((p) => ({ ...p, busy: true }));
    const r = await request.del({ entity: `admin/purge/${purge.user._id}` });
    if (r?.success) {
      setUsers((prev) => prev.filter((u) => u._id !== purge.user._id));
      setPurge(null);
    } else setPurge((p) => ({ ...p, busy: false, error: r?.message || "Could not delete." }));
  };
  const restoreUser = async (user) => {
    const res = await request.update({ entity: "admin", id: user._id, jsonData: { removed: false } });
    if (res?.success) {
      setUsers((prev) => prev.filter((u) => u._id !== user._id));
    }
  };
  if (loading) {
    return /* @__PURE__ */ jsx("div", { className: "hub-card", children: /* @__PURE__ */ jsx("div", { className: "hub-empty", children: "Loading deleted users\u2026" }) });
  }
  return /* @__PURE__ */ jsxs("div", { className: "hub-card", children: [
    /* @__PURE__ */ jsxs("div", { className: "hub-card-header", children: [
      /* @__PURE__ */ jsxs("h3", { children: [
        /* @__PURE__ */ jsx(UsergroupDeleteOutlined, {}),
        " Deleted Users"
      ] }),
      /* @__PURE__ */ jsxs("span", { className: "hub-badge hub-badge-gray", children: [
        users.length,
        " deleted"
      ] })
    ] }),
    /* @__PURE__ */ jsx(
      UserGrid,
      {
        users,
        emptyText: "No deleted users.",
        dimmed: true,
        onOpen: (u) => setDetailUser(u),
        renderActions: (u) => /* @__PURE__ */ jsxs("div", { className: "hub-row", style: { gap: 8, flexWrap: "nowrap" }, children: [
          /* @__PURE__ */ jsxs("button", { type: "button", className: "hub-btn", onClick: () => restoreUser(u), children: [
            /* @__PURE__ */ jsx(UndoOutlined, {}),
            " Restore"
          ] }),
          canPurge && u.role !== "owner" && /* @__PURE__ */ jsxs("button", { type: "button", className: "hub-btn", style: { color: "#e11d48", borderColor: "#fecdd3", whiteSpace: "nowrap" }, onClick: () => openPurge(u), children: [
            /* @__PURE__ */ jsx(DeleteOutlined, {}),
            " Delete permanently"
          ] })
        ] })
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
      HubModal,
      {
        open: !!purge,
        onClose: () => !purge?.busy && setPurge(null),
        title: purge ? `Delete ${purge.user.name || purge.user.email} permanently?` : "",
        footer: /* @__PURE__ */ jsxs(Fragment, { children: [
          /* @__PURE__ */ jsx("button", { type: "button", className: "hub-btn", disabled: purge?.busy, onClick: () => setPurge(null), children: "Cancel" }),
          /* @__PURE__ */ jsxs(
            "button",
            {
              type: "button",
              className: "hub-btn",
              style: { background: "#e11d48", color: "#fff", borderColor: "#e11d48" },
              disabled: !purge?.preview || purge?.busy || purge?.typed !== "DELETE",
              onClick: doPurge,
              children: [
                /* @__PURE__ */ jsx(DeleteOutlined, {}),
                " Delete permanently"
              ]
            }
          )
        ] }),
        children: purge && /* @__PURE__ */ jsxs("div", { style: { display: "flex", flexDirection: "column", gap: 12 }, children: [
          /* @__PURE__ */ jsxs("p", { style: { margin: 0, color: "#b91c1c", fontWeight: 600 }, children: [
            "This cannot be undone. The account and its ",
            roleDisplay(purge.user.role),
            " data are removed from the database."
          ] }),
          purge.busy && !purge.preview && /* @__PURE__ */ jsx("div", { className: "hub-empty", children: "Checking what will be deleted\u2026" }),
          purge.error && /* @__PURE__ */ jsx("div", { className: "hub-empty", style: { color: "#b91c1c" }, children: purge.error }),
          purge.preview && /* @__PURE__ */ jsxs(Fragment, { children: [
            purge.preview.emailShared && /* @__PURE__ */ jsx("p", { style: { margin: 0, fontSize: 12.5, color: "#92400e", background: "#fffbeb", borderRadius: 8, padding: "8px 10px" }, children: "Another account uses the same email \u2014 only this account's own records are deleted; the other account is not touched." }),
            /* @__PURE__ */ jsx("div", { style: { fontSize: 13 }, children: Object.entries(purge.preview.counts).map(([k, n]) => /* @__PURE__ */ jsxs("div", { style: { display: "flex", justifyContent: "space-between", padding: "5px 0", borderBottom: "1px solid var(--hub-border)" }, children: [
              /* @__PURE__ */ jsx("span", { children: k.split(".").slice(1).join(".") }),
              /* @__PURE__ */ jsx("b", { children: n })
            ] }, k)) }),
            /* @__PURE__ */ jsx("p", { style: { margin: 0, fontSize: 12, color: "var(--hub-muted)" }, children: "Kept: audit logs, tickets, emails sent and classes of live batches." }),
            /* @__PURE__ */ jsxs("label", { style: { fontSize: 13 }, children: [
              "Type ",
              /* @__PURE__ */ jsx("b", { children: "DELETE" }),
              " to confirm",
              /* @__PURE__ */ jsx("input", { className: "hub-input", style: { width: "100%", marginTop: 6 }, value: purge.typed, onChange: (e) => setPurge({ ...purge, typed: e.target.value }), autoFocus: true })
            ] })
          ] })
        ] })
      }
    )
  ] });
}
function RolesPermissions() {
  const [matrix, setMatrix] = useState(defaultMatrix);
  const [records, setRecords] = useState({});
  const [selectedRole, setSelectedRole] = useState(roles[0]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const roleRecords = await fetchPermissionRecords("role");
      const byRole = Object.fromEntries(roleRecords.map((r) => [r.key, r]));
      const base = defaultMatrix();
      const nextMatrix = { ...base };
      const nextRecords = {};
      for (const role of roles) {
        if (byRole[role]) {
          const { matrix: filled, changed } = fillMatrixDefaults(byRole[role].matrix, role);
          nextMatrix[role] = filled;
          nextRecords[role] = byRole[role];
          if (changed) {
            const saved = await savePermissionRecord({
              id: byRole[role]._id,
              scope: "role",
              key: role,
              matrix: filled
            });
            if (saved?.success) nextRecords[role] = saved.result;
          }
        } else {
          const saved = await savePermissionRecord({ scope: "role", key: role, matrix: base[role] });
          if (saved?.success) nextRecords[role] = saved.result;
        }
      }
      if (!cancelled) {
        setMatrix(nextMatrix);
        setRecords(nextRecords);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  const toggle = async (role, mod, perm) => {
    const updatedRoleMatrix = {
      ...matrix[role],
      [mod]: { ...matrix[role][mod], [perm]: !matrix[role][mod][perm] }
    };
    setMatrix((prev) => ({ ...prev, [role]: updatedRoleMatrix }));
    const record = records[role];
    const saved = await savePermissionRecord({
      id: record?._id,
      scope: "role",
      key: role,
      matrix: updatedRoleMatrix
    });
    if (saved?.success) {
      setRecords((prev) => ({ ...prev, [role]: saved.result }));
    }
  };
  const enabledCount = Object.values(matrix[selectedRole]).filter(
    (p) => p.view || p.edit || p.delete
  ).length;
  if (loading) {
    return /* @__PURE__ */ jsx("div", { className: "hub-card", children: /* @__PURE__ */ jsx("div", { className: "hub-empty", children: "Loading permissions\u2026" }) });
  }
  return /* @__PURE__ */ jsxs("div", { className: "hub-stack", children: [
    /* @__PURE__ */ jsxs("div", { className: "hub-card", children: [
      /* @__PURE__ */ jsx("div", { className: "hub-card-header", children: /* @__PURE__ */ jsx("h3", { children: "Roles" }) }),
      /* @__PURE__ */ jsx("div", { className: "hub-btn-group", children: roles.map((role) => /* @__PURE__ */ jsx(
        "button",
        {
          type: "button",
          className: `hub-btn role-color-button ${selectedRole === role ? "selected" : ""}`,
          style: { "--role-color": ROLE_COLORS[role] || "#475569" },
          onClick: () => setSelectedRole(role),
          children: roleDisplay(role)
        },
        role
      )) })
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "hub-card", children: [
      /* @__PURE__ */ jsxs("div", { className: "hub-card-header", children: [
        /* @__PURE__ */ jsxs("h3", { children: [
          "Permissions \u2014 ",
          roleDisplay(selectedRole)
        ] }),
        /* @__PURE__ */ jsxs("span", { className: "hub-badge hub-badge-purple", children: [
          enabledCount,
          "/",
          modules.length,
          " modules enabled"
        ] })
      ] }),
      /* @__PURE__ */ jsx("p", { style: { fontSize: 12, color: "#8c8c8c", marginTop: -8, marginBottom: 14 }, children: "Toggle View, Edit and Delete independently for each module." }),
      /* @__PURE__ */ jsx("div", { className: "hub-table-wrapper", children: /* @__PURE__ */ jsxs("table", { className: "hub-table", children: [
        /* @__PURE__ */ jsx("thead", { children: /* @__PURE__ */ jsxs("tr", { children: [
          /* @__PURE__ */ jsx("th", { children: "Module" }),
          /* @__PURE__ */ jsx("th", { children: "View" }),
          /* @__PURE__ */ jsx("th", { children: "Edit" }),
          /* @__PURE__ */ jsx("th", { children: "Delete" })
        ] }) }),
        /* @__PURE__ */ jsx("tbody", { children: modules.map((mod) => {
          const perms = matrix[selectedRole][mod];
          return /* @__PURE__ */ jsxs("tr", { children: [
            /* @__PURE__ */ jsx("td", { children: mod }),
            /* @__PURE__ */ jsx("td", { children: /* @__PURE__ */ jsx(
              "button",
              {
                type: "button",
                className: `hub-switch ${perms.view ? "on" : ""}`,
                onClick: () => toggle(selectedRole, mod, "view")
              }
            ) }),
            /* @__PURE__ */ jsx("td", { children: /* @__PURE__ */ jsx(
              "button",
              {
                type: "button",
                className: `hub-switch ${perms.edit ? "on" : ""}`,
                onClick: () => toggle(selectedRole, mod, "edit")
              }
            ) }),
            /* @__PURE__ */ jsx("td", { children: /* @__PURE__ */ jsx(
              "button",
              {
                type: "button",
                className: `hub-switch ${perms.delete ? "on" : ""}`,
                onClick: () => toggle(selectedRole, mod, "delete")
              }
            ) })
          ] }, mod);
        }) })
      ] }) })
    ] })
  ] });
}
function CreateTeamModal({ open, onClose, onCreated, colorSeed }) {
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const reset = () => {
    setName("");
    setError("");
  };
  const submit = async () => {
    if (!name.trim()) return;
    setSubmitting(true);
    setError("");
    const res = await request.create({
      entity: "team",
      jsonData: {
        name: name.trim(),
        members: [],
        color: NEW_TEAM_COLORS[colorSeed % NEW_TEAM_COLORS.length]
      }
    });
    setSubmitting(false);
    if (!res?.success) {
      setError(res?.message || "Could not create team.");
      return;
    }
    await onCreated?.();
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
      title: "Create Team",
      width: 360,
      footer: /* @__PURE__ */ jsxs(Fragment, { children: [
        /* @__PURE__ */ jsx("button", { type: "button", className: "hub-btn", onClick: () => {
          reset();
          onClose();
        }, children: "Cancel" }),
        /* @__PURE__ */ jsx("button", { type: "button", className: "hub-btn hub-btn-primary", onClick: submit, disabled: submitting, children: submitting ? "Creating\u2026" : "Create Team" })
      ] }),
      children: [
        error && /* @__PURE__ */ jsx("div", { className: "hub-form-row", children: /* @__PURE__ */ jsx("span", { className: "hub-badge hub-badge-red", children: error }) }),
        /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
          /* @__PURE__ */ jsx("label", { children: "Team Name" }),
          /* @__PURE__ */ jsx(
            "input",
            {
              className: "hub-input",
              value: name,
              onChange: (e) => setName(e.target.value),
              placeholder: "e.g. Sales \u2014 West",
              autoFocus: true
            }
          ),
          /* @__PURE__ */ jsx("span", { style: { fontSize: 11.5, color: "#8c8c8c" }, children: "Assign a lead and members afterwards from Edit User." })
        ] })
      ]
    }
  );
}
function RenameTeamModal({ open, team, onClose, onRenamed }) {
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (team) setName(team.name);
    setError("");
  }, [team, open]);
  if (!open || !team) return null;
  const submit = async () => {
    if (!name.trim()) return;
    setSubmitting(true);
    setError("");
    const res = await request.update({ entity: "team", id: team._id, jsonData: { name: name.trim() } });
    setSubmitting(false);
    if (!res?.success) {
      setError(res?.message || "Could not rename team.");
      return;
    }
    await onRenamed?.();
    onClose();
  };
  return /* @__PURE__ */ jsxs(
    HubModal,
    {
      open,
      onClose,
      title: `Rename "${team.name}"`,
      width: 360,
      footer: /* @__PURE__ */ jsxs(Fragment, { children: [
        /* @__PURE__ */ jsx("button", { type: "button", className: "hub-btn", onClick: onClose, children: "Cancel" }),
        /* @__PURE__ */ jsx("button", { type: "button", className: "hub-btn hub-btn-primary", onClick: submit, disabled: submitting, children: submitting ? "Saving\u2026" : "Save" })
      ] }),
      children: [
        error && /* @__PURE__ */ jsx("div", { className: "hub-form-row", children: /* @__PURE__ */ jsx("span", { className: "hub-badge hub-badge-red", children: error }) }),
        /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
          /* @__PURE__ */ jsx("label", { children: "Team Name" }),
          /* @__PURE__ */ jsx("input", { className: "hub-input", value: name, onChange: (e) => setName(e.target.value), autoFocus: true })
        ] })
      ]
    }
  );
}
function TeamManagement({ teams, onReload }) {
  const [createOpen, setCreateOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState(null);
  const [menuOpenFor, setMenuOpenFor] = useState(null);
  const [collapsed, setCollapsed] = useState(() => /* @__PURE__ */ new Set());
  const toggleMembers = (name) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };
  const deleteTeam = async (team) => {
    setMenuOpenFor(null);
    if (!window.confirm(`Delete "${team.name}"? Its members will no longer be grouped under it.`)) return;
    const res = await request.delete({ entity: "team", id: team._id });
    if (res?.success) await onReload?.();
  };
  return /* @__PURE__ */ jsxs("div", { className: "hub-stack", children: [
    /* @__PURE__ */ jsxs("div", { className: "hub-kpi-row", children: [
      /* @__PURE__ */ jsxs("div", { className: "hub-kpi", children: [
        /* @__PURE__ */ jsx("div", { className: "hub-kpi-label", children: "Total Teams" }),
        /* @__PURE__ */ jsx("div", { className: "hub-kpi-value", children: teams.length })
      ] }),
      /* @__PURE__ */ jsxs("div", { className: "hub-kpi", children: [
        /* @__PURE__ */ jsx("div", { className: "hub-kpi-label", children: "Total Members" }),
        /* @__PURE__ */ jsx("div", { className: "hub-kpi-value", children: new Set(teams.flatMap((t) => t.members)).size })
      ] }),
      /* @__PURE__ */ jsxs("div", { className: "hub-kpi", children: [
        /* @__PURE__ */ jsx("div", { className: "hub-kpi-label", children: "Avg Team Size" }),
        /* @__PURE__ */ jsx("div", { className: "hub-kpi-value", children: teams.length ? (teams.reduce((s, t) => s + t.members.length, 0) / teams.length).toFixed(1) : "0.0" })
      ] })
    ] }),
    /* @__PURE__ */ jsx("div", { className: "hub-card", style: { padding: "16px 20px" }, children: /* @__PURE__ */ jsxs("div", { className: "hub-card-header", style: { margin: 0 }, children: [
      /* @__PURE__ */ jsx("h3", { children: "Teams" }),
      /* @__PURE__ */ jsxs("button", { type: "button", className: "hub-btn hub-btn-primary", onClick: () => setCreateOpen(true), children: [
        /* @__PURE__ */ jsx(PlusOutlined, {}),
        " Create Team"
      ] })
    ] }) }),
    teams.length === 0 && /* @__PURE__ */ jsx("div", { className: "hub-card", children: /* @__PURE__ */ jsx("div", { className: "hub-empty", children: `No teams yet \u2014 create one above, or from Add User's "+ Create New Team" option.` }) }),
    /* @__PURE__ */ jsx("div", { className: "hub-grid-3", children: teams.map((t) => {
      const color = t.color || "#2563EB";
      const otherMembers = t.members.filter((m) => m !== t.lead);
      const isCollapsed = collapsed.has(t.name);
      return /* @__PURE__ */ jsxs("div", { className: "hub-card", style: { padding: 0, overflow: "hidden" }, children: [
        /* @__PURE__ */ jsxs(
          "div",
          {
            style: {
              padding: "18px 20px 16px",
              background: `linear-gradient(135deg, ${color}, ${color}99)`,
              color: "#fff"
            },
            children: [
              /* @__PURE__ */ jsxs("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }, children: [
                /* @__PURE__ */ jsx("h3", { style: { margin: 0, color: "#fff", fontSize: 16, fontWeight: 700 }, children: t.name }),
                /* @__PURE__ */ jsxs("div", { style: { display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }, children: [
                  /* @__PURE__ */ jsxs("span", { className: "hub-badge", style: { background: "rgba(255,255,255,0.25)", color: "#fff" }, children: [
                    t.members.length,
                    " member",
                    t.members.length === 1 ? "" : "s"
                  ] }),
                  /* @__PURE__ */ jsxs("div", { className: "hub-dropdown", children: [
                    /* @__PURE__ */ jsx(
                      "button",
                      {
                        type: "button",
                        className: "hub-icon-btn",
                        onClick: () => setMenuOpenFor(menuOpenFor === t.name ? null : t.name),
                        "aria-label": "Team options",
                        children: /* @__PURE__ */ jsx(MoreOutlined, {})
                      }
                    ),
                    menuOpenFor === t.name && /* @__PURE__ */ jsxs(Fragment, { children: [
                      /* @__PURE__ */ jsx(
                        "div",
                        {
                          style: { position: "fixed", inset: 0, zIndex: 10 },
                          onClick: () => setMenuOpenFor(null)
                        }
                      ),
                      /* @__PURE__ */ jsxs("div", { className: "hub-dropdown-menu", children: [
                        /* @__PURE__ */ jsxs(
                          "button",
                          {
                            type: "button",
                            className: "hub-dropdown-item",
                            onClick: () => {
                              setMenuOpenFor(null);
                              setRenameTarget(t);
                            },
                            children: [
                              /* @__PURE__ */ jsx(EditOutlined, {}),
                              " Rename Team"
                            ]
                          }
                        ),
                        /* @__PURE__ */ jsxs(
                          "button",
                          {
                            type: "button",
                            className: "hub-dropdown-item hub-dropdown-item-danger",
                            onClick: () => deleteTeam(t),
                            children: [
                              /* @__PURE__ */ jsx(DeleteOutlined, {}),
                              " Delete Team"
                            ]
                          }
                        )
                      ] })
                    ] })
                  ] })
                ] })
              ] }),
              /* @__PURE__ */ jsxs("div", { style: { display: "flex", alignItems: "center", gap: 10, marginTop: 16 }, children: [
                /* @__PURE__ */ jsx(
                  "div",
                  {
                    className: "hub-avatar",
                    style: {
                      background: "rgba(255,255,255,0.22)",
                      color: "#fff",
                      border: "2px solid rgba(255,255,255,0.5)"
                    },
                    children: t.lead ? initialsOf(t.lead) : "?"
                  }
                ),
                /* @__PURE__ */ jsxs("div", { children: [
                  /* @__PURE__ */ jsx("div", { style: { fontSize: 10.5, opacity: 0.85, textTransform: "uppercase", letterSpacing: 0.5, fontWeight: 600 }, children: "Team Lead" }),
                  /* @__PURE__ */ jsx("div", { style: { fontSize: 13.5, fontWeight: 700 }, children: t.lead || "Unassigned" })
                ] })
              ] })
            ]
          }
        ),
        /* @__PURE__ */ jsxs("div", { style: { padding: "14px 20px 18px" }, children: [
          /* @__PURE__ */ jsxs(
            "button",
            {
              type: "button",
              className: `hub-accordion-toggle ${isCollapsed ? "" : "open"}`,
              onClick: () => toggleMembers(t.name),
              children: [
                /* @__PURE__ */ jsxs("span", { children: [
                  "Members (",
                  otherMembers.length,
                  ")"
                ] }),
                /* @__PURE__ */ jsx(DownOutlined, {})
              ]
            }
          ),
          /* @__PURE__ */ jsx("div", { className: `hub-accordion-body ${isCollapsed ? "closed" : ""}`, children: /* @__PURE__ */ jsx("div", { children: otherMembers.length === 0 ? /* @__PURE__ */ jsx("div", { className: "hub-empty", children: "No other members yet." }) : /* @__PURE__ */ jsx("div", { style: { display: "flex", flexDirection: "column", gap: 8 }, children: otherMembers.map((m) => /* @__PURE__ */ jsxs("div", { className: "hub-person", children: [
            /* @__PURE__ */ jsx("div", { className: "hub-avatar", style: { background: color }, children: initialsOf(m) }),
            /* @__PURE__ */ jsx("span", { style: { fontSize: 13 }, children: m })
          ] }, m)) }) }) })
        ] })
      ] }, t.name);
    }) }),
    /* @__PURE__ */ jsx(
      CreateTeamModal,
      {
        open: createOpen,
        onClose: () => setCreateOpen(false),
        onCreated: onReload,
        colorSeed: teams.length
      }
    ),
    /* @__PURE__ */ jsx(
      RenameTeamModal,
      {
        open: !!renameTarget,
        team: renameTarget,
        onClose: () => setRenameTarget(null),
        onRenamed: onReload
      }
    )
  ] });
}
const SHIFT_OPTIONS = [
  "Morning (9:00 AM \u2013 5:00 PM)",
  "Evening (2:00 PM \u2013 10:00 PM)",
  "Night (10:00 PM \u2013 6:00 AM)"
];
function AssignShiftModal({ open, onClose, onAssigned }) {
  const [adminName, setAdminName] = useState("");
  const [shift, setShift] = useState(SHIFT_OPTIONS[0]);
  const [days, setDays] = useState("Mon\u2013Fri");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (open) {
      setAdminName("");
      setShift(SHIFT_OPTIONS[0]);
      setDays("Mon\u2013Fri");
      setError("");
    }
  }, [open]);
  const submit = async () => {
    if (!adminName.trim()) return;
    setSaving(true);
    setError("");
    const res = await request.create({
      entity: "shift",
      jsonData: { adminName: adminName.trim(), shift, days: days.trim() || "Mon\u2013Fri", status: "On Shift" }
    });
    setSaving(false);
    if (res?.success) {
      onAssigned();
      onClose();
    } else {
      setError(res?.message || "Could not assign that shift.");
    }
  };
  return /* @__PURE__ */ jsxs(
    HubModal,
    {
      open,
      onClose,
      title: "Assign Shift",
      width: 420,
      footer: /* @__PURE__ */ jsxs(Fragment, { children: [
        /* @__PURE__ */ jsx("button", { type: "button", className: "hub-btn", onClick: onClose, children: "Cancel" }),
        /* @__PURE__ */ jsx("button", { type: "button", className: "hub-btn hub-btn-primary", onClick: submit, disabled: saving, children: saving ? "Assigning\u2026" : "Assign" })
      ] }),
      children: [
        /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
          /* @__PURE__ */ jsx("label", { children: "Agent Name" }),
          /* @__PURE__ */ jsx(
            "input",
            {
              className: "hub-input",
              value: adminName,
              onChange: (e) => setAdminName(e.target.value),
              placeholder: "e.g. Priya Sharma"
            }
          )
        ] }),
        /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
          /* @__PURE__ */ jsx("label", { children: "Shift" }),
          /* @__PURE__ */ jsx("select", { className: "hub-select", value: shift, onChange: (e) => setShift(e.target.value), children: SHIFT_OPTIONS.map((s) => /* @__PURE__ */ jsx("option", { value: s, children: s }, s)) })
        ] }),
        /* @__PURE__ */ jsxs("div", { className: "hub-form-row", children: [
          /* @__PURE__ */ jsx("label", { children: "Working Days" }),
          /* @__PURE__ */ jsx(
            "input",
            {
              className: "hub-input",
              value: days,
              onChange: (e) => setDays(e.target.value),
              placeholder: "e.g. Mon\u2013Fri"
            }
          )
        ] }),
        error && /* @__PURE__ */ jsx("div", { style: { color: "var(--hub-red)", fontSize: 12.5 }, children: error })
      ]
    }
  );
}
function ShiftManagement() {
  const [shifts, setShifts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [assignOpen, setAssignOpen] = useState(false);
  const loadShifts = async () => {
    setLoading(true);
    const res = await request.listAll({ entity: "shift" });
    setShifts(res?.success ? res.result : []);
    setLoading(false);
  };
  useEffect(() => {
    loadShifts();
  }, []);
  const toggleStatus = async (s) => {
    const nextStatus = s.status === "On Shift" ? "Off" : "On Shift";
    setShifts((prev) => prev.map((row) => row._id === s._id ? { ...row, status: nextStatus } : row));
    await request.update({ entity: "shift", id: s._id, jsonData: { status: nextStatus } });
  };
  const removeShift = async (s) => {
    if (!window.confirm(`Remove ${s.adminName}'s shift assignment?`)) return;
    const res = await request.delete({ entity: "shift", id: s._id });
    if (res?.success) setShifts((prev) => prev.filter((row) => row._id !== s._id));
  };
  if (loading) {
    return /* @__PURE__ */ jsx("div", { className: "hub-card", children: /* @__PURE__ */ jsx("div", { className: "hub-empty", children: "Loading shifts\u2026" }) });
  }
  return /* @__PURE__ */ jsxs("div", { className: "hub-stack", children: [
    /* @__PURE__ */ jsxs("div", { className: "hub-card", children: [
      /* @__PURE__ */ jsxs("div", { className: "hub-card-header", children: [
        /* @__PURE__ */ jsx("h3", { children: "Shift Schedule" }),
        /* @__PURE__ */ jsxs("div", { className: "hub-row", style: { gap: 12, alignItems: "center" }, children: [
          /* @__PURE__ */ jsxs("span", { className: "hub-badge hub-badge-green", children: [
            shifts.filter((s) => s.status === "On Shift").length,
            " on shift now"
          ] }),
          /* @__PURE__ */ jsxs("button", { type: "button", className: "hub-btn hub-btn-primary", onClick: () => setAssignOpen(true), children: [
            /* @__PURE__ */ jsx(PlusOutlined, {}),
            " Assign Shift"
          ] })
        ] })
      ] }),
      /* @__PURE__ */ jsx("div", { className: "hub-table-wrapper", children: /* @__PURE__ */ jsxs("table", { className: "hub-table", children: [
        /* @__PURE__ */ jsx("thead", { children: /* @__PURE__ */ jsxs("tr", { children: [
          /* @__PURE__ */ jsx("th", { children: "Agent" }),
          /* @__PURE__ */ jsx("th", { children: "Shift" }),
          /* @__PURE__ */ jsx("th", { children: "Working Days" }),
          /* @__PURE__ */ jsx("th", { children: "Status" }),
          /* @__PURE__ */ jsx("th", {})
        ] }) }),
        /* @__PURE__ */ jsxs("tbody", { children: [
          shifts.length === 0 && /* @__PURE__ */ jsx("tr", { children: /* @__PURE__ */ jsx("td", { colSpan: 5, children: /* @__PURE__ */ jsx("div", { className: "hub-empty", children: 'No shift assignments yet \u2014 click "Assign Shift" to add one.' }) }) }),
          shifts.map((s) => /* @__PURE__ */ jsxs("tr", { children: [
            /* @__PURE__ */ jsx("td", { children: /* @__PURE__ */ jsxs("div", { className: "hub-person", children: [
              /* @__PURE__ */ jsx("div", { className: "hub-avatar", style: { background: colorFor(s.adminName) }, children: initialsOf(s.adminName) }),
              s.adminName
            ] }) }),
            /* @__PURE__ */ jsx("td", { children: s.shift }),
            /* @__PURE__ */ jsx("td", { children: s.days }),
            /* @__PURE__ */ jsx("td", { children: /* @__PURE__ */ jsx(
              "button",
              {
                type: "button",
                className: `hub-badge ${s.status === "On Shift" ? "hub-badge-green" : "hub-badge-gray"}`,
                style: { border: "none", cursor: "pointer" },
                onClick: () => toggleStatus(s),
                children: s.status
              }
            ) }),
            /* @__PURE__ */ jsx("td", { children: /* @__PURE__ */ jsx(
              "button",
              {
                type: "button",
                className: "hub-btn",
                style: { padding: "4px 8px" },
                onClick: () => removeShift(s),
                title: "Remove shift assignment",
                children: /* @__PURE__ */ jsx(DeleteOutlined, {})
              }
            ) })
          ] }, s._id))
        ] })
      ] }) }),
      /* @__PURE__ */ jsx(AssignShiftModal, { open: assignOpen, onClose: () => setAssignOpen(false), onAssigned: loadShifts })
    ] }),
    /* @__PURE__ */ jsx(LoginActivityPanel, {})
  ] });
}
function formatSessionDuration(totalSeconds) {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor(totalSeconds % 3600 / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}
function fmtTime(iso) {
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
function LoginActivityPanel() {
  const [rows, setRows] = useState([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [detailFor, setDetailFor] = useState(null);
  const [detailData, setDetailData] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const loadPage = async (targetPage) => {
    setLoading(true);
    const res = await request.get({ entity: `loginactivity/summary?page=${targetPage}&limit=10` });
    if (res?.success) {
      setRows(res.result);
      setPage(res.pagination.page);
      setPages(res.pagination.pages);
      setCount(res.pagination.count);
    }
    setLoading(false);
  };
  useEffect(() => {
    loadPage(1);
  }, []);
  const openDetail = async (row) => {
    setDetailFor(row);
    setDetailData(null);
    setDetailLoading(true);
    const res = await request.get({ entity: `loginactivity/detail/${row._id}` });
    setDetailData(res?.success ? res.result : null);
    setDetailLoading(false);
  };
  return /* @__PURE__ */ jsxs("div", { className: "hub-card", children: [
    /* @__PURE__ */ jsxs("div", { className: "hub-card-header", children: [
      /* @__PURE__ */ jsx("h3", { children: "Login Activity \u2014 Today" }),
      /* @__PURE__ */ jsxs("span", { className: "hub-badge hub-badge-green", children: [
        rows.filter((r) => r.online).length,
        " online now"
      ] })
    ] }),
    loading ? /* @__PURE__ */ jsx("div", { className: "hub-empty", children: "Loading\u2026" }) : /* @__PURE__ */ jsxs(Fragment, { children: [
      /* @__PURE__ */ jsx("div", { className: "hub-table-wrapper", children: /* @__PURE__ */ jsxs("table", { className: "hub-table", children: [
        /* @__PURE__ */ jsx("thead", { children: /* @__PURE__ */ jsxs("tr", { children: [
          /* @__PURE__ */ jsx("th", { children: "User" }),
          /* @__PURE__ */ jsx("th", { children: "Status" }),
          /* @__PURE__ */ jsx("th", { children: "Logins Today" }),
          /* @__PURE__ */ jsx("th", { children: "Hours Today" }),
          /* @__PURE__ */ jsx("th", {})
        ] }) }),
        /* @__PURE__ */ jsxs("tbody", { children: [
          rows.length === 0 && /* @__PURE__ */ jsx("tr", { children: /* @__PURE__ */ jsx("td", { colSpan: 5, children: /* @__PURE__ */ jsx("div", { className: "hub-empty", children: "No registered users." }) }) }),
          rows.map((r) => /* @__PURE__ */ jsxs("tr", { children: [
            /* @__PURE__ */ jsx("td", { children: /* @__PURE__ */ jsxs("div", { className: "hub-person", children: [
              /* @__PURE__ */ jsx("div", { className: "hub-avatar", style: { background: colorFor(r.name) }, children: initialsOf(r.name) }),
              r.name
            ] }) }),
            /* @__PURE__ */ jsx("td", { children: /* @__PURE__ */ jsx("span", { className: `hub-badge ${r.online ? "hub-badge-green" : "hub-badge-gray"}`, children: r.online ? "Online" : "Offline" }) }),
            /* @__PURE__ */ jsx("td", { children: r.loginCount }),
            /* @__PURE__ */ jsxs("td", { children: [
              r.hoursToday,
              "h"
            ] }),
            /* @__PURE__ */ jsx("td", { children: /* @__PURE__ */ jsx(
              "button",
              {
                type: "button",
                className: "hub-btn",
                style: { padding: "4px 10px" },
                onClick: () => openDetail(r),
                children: "View"
              }
            ) })
          ] }, r._id))
        ] })
      ] }) }),
      pages > 1 && /* @__PURE__ */ jsxs("div", { className: "hub-row", style: { justifyContent: "center", gap: 12, marginTop: 14, alignItems: "center" }, children: [
        /* @__PURE__ */ jsx("button", { type: "button", className: "hub-btn", disabled: page <= 1, onClick: () => loadPage(page - 1), children: "Prev" }),
        /* @__PURE__ */ jsxs("span", { style: { fontSize: 12.5, color: "#667085" }, children: [
          "Page ",
          page,
          " of ",
          pages,
          " \xB7 ",
          count,
          " users"
        ] }),
        /* @__PURE__ */ jsx("button", { type: "button", className: "hub-btn", disabled: page >= pages, onClick: () => loadPage(page + 1), children: "Next" })
      ] })
    ] }),
    /* @__PURE__ */ jsx(
      HubModal,
      {
        open: !!detailFor,
        onClose: () => {
          setDetailFor(null);
          setDetailData(null);
        },
        title: detailFor ? `${detailFor.name} \u2014 Today's Sessions` : "",
        width: 480,
        children: detailLoading ? /* @__PURE__ */ jsx("div", { className: "hub-empty", children: "Loading\u2026" }) : !detailData || detailData.sessions.length === 0 ? /* @__PURE__ */ jsx("div", { className: "hub-empty", children: "No login sessions today." }) : /* @__PURE__ */ jsx("div", { className: "hub-table-wrapper", children: /* @__PURE__ */ jsxs("table", { className: "hub-table", children: [
          /* @__PURE__ */ jsx("thead", { children: /* @__PURE__ */ jsxs("tr", { children: [
            /* @__PURE__ */ jsx("th", { children: "Login" }),
            /* @__PURE__ */ jsx("th", { children: "Logout" }),
            /* @__PURE__ */ jsx("th", { children: "Duration" })
          ] }) }),
          /* @__PURE__ */ jsx("tbody", { children: detailData.sessions.map((s) => /* @__PURE__ */ jsxs("tr", { children: [
            /* @__PURE__ */ jsx("td", { children: fmtTime(s.loginAt) }),
            /* @__PURE__ */ jsx("td", { children: s.logoutAt ? fmtTime(s.logoutAt) : "Still active" }),
            /* @__PURE__ */ jsx("td", { children: s.durationSeconds != null ? formatSessionDuration(s.durationSeconds) : "\u2014" })
          ] }, s._id)) })
        ] }) })
      }
    )
  ] });
}
const SALES_SCOPED_ROLES = ["Sales Manager", "Team Manager"];
function UserManagement() {
  const [tab, setTab] = useState("users");
  const { teams, teamsLoading, loadTeams, assignUserToTeam } = useTeams();
  const { role } = usePermission();
  const isSalesScoped = SALES_SCOPED_ROLES.includes(role);
  const allTabs = [
    { key: "users", label: "Users", icon: /* @__PURE__ */ jsx(UserAddOutlined, {}) },
    { key: "deleted", label: "Deleted Users", icon: /* @__PURE__ */ jsx(UsergroupDeleteOutlined, {}) },
    { key: "roles", label: "Roles & Permissions", icon: /* @__PURE__ */ jsx(SafetyCertificateOutlined, {}) },
    { key: "teams", label: "Team Management", icon: /* @__PURE__ */ jsx(TeamOutlined, {}) },
    { key: "shifts", label: "Shift Management", icon: /* @__PURE__ */ jsx(ClockCircleOutlined, {}) }
  ];
  const visibleTabs = isSalesScoped ? allTabs.filter((t) => t.key === "users") : allTabs;
  useEffect(() => {
    if (isSalesScoped && tab !== "users") setTab("users");
  }, [isSalesScoped]);
  return /* @__PURE__ */ jsxs("div", { className: "hub-page", children: [
    /* @__PURE__ */ jsx("div", { className: "hub-header", children: /* @__PURE__ */ jsxs("div", { children: [
      /* @__PURE__ */ jsx("h2", { children: "User Management" }),
      /* @__PURE__ */ jsx("p", { children: "Manage users, teams, shifts, access and support \u2014 all in one place" })
    ] }) }),
    /* @__PURE__ */ jsx(HubTabs, { tabs: visibleTabs, active: tab, onChange: setTab }),
    tab === "users" && /* @__PURE__ */ jsx(Users, { teams, onAssignTeam: assignUserToTeam, onTeamsChanged: loadTeams }),
    tab === "deleted" && /* @__PURE__ */ jsx(DeletedUsers, {}),
    tab === "roles" && /* @__PURE__ */ jsx(RolesPermissions, {}),
    tab === "teams" && (teamsLoading ? /* @__PURE__ */ jsx("div", { className: "hub-card", children: /* @__PURE__ */ jsx("div", { className: "hub-empty", children: "Loading teams\u2026" }) }) : /* @__PURE__ */ jsx(TeamManagement, { teams, onReload: loadTeams })),
    tab === "shifts" && /* @__PURE__ */ jsx(ShiftManagement, {})
  ] });
}
export {
  UserManagement as default
};
