import React from "react";
import { roleDisplay } from "./Users";
import { getFileUrl } from "@/config/serverApiConfig";
import "./userGrid.css";

// User Management › Users + Deleted Users — the "grid view". Instead of a
// flat table row, every account is a card in a responsive grid: avatar, name,
// email, phone, role badge, status badge and join meta, with the tab-specific
// actions rendered through `renderActions`. Shared by the Users tab (full
// actions: edit / permissions / ERP login mail / activate-deactivate / delete)
// and the Deleted Users tab (restore / delete permanently, dimmed as deleted).
export default function UserGrid({ users, emptyText, dimmed, onOpen, renderActions }) {
  return (
    <div className="umg-grid">
      {users.length === 0 && (
        <div className="hub-card umg-grid-empty">
          <div className="hub-empty">{emptyText || "No users yet — add one to get started."}</div>
        </div>
      )}
      {users.map((u) => {
        const clickable = !!onOpen;
        return (
          <div
            key={u._id}
            className={`umg-card${dimmed ? " umg-card-dimmed" : ""}`}
            style={clickable ? { cursor: "pointer" } : undefined}
            onClick={clickable ? () => onOpen(u) : undefined}
            title={clickable ? "Click for full details" : undefined}
          >
            <div className="umg-card-top">
              <div className="hub-avatar umg-avatar" style={{ background: u.color, opacity: dimmed ? 0.55 : 1 }}>
                {u.photo ? (
                  <img
                    src={getFileUrl(u.photo)}
                    alt=""
                    onError={(event) => {
                      event.currentTarget.style.display = "none";
                    }}
                  />
                ) : null}
                {u.init}
              </div>
              <div className="umg-id">
                <div className="umg-name">{u.name}</div>
                <div className="umg-email" title={u.email}>{u.email}</div>
                {u.phone ? <div className="umg-phone">{u.phone}</div> : null}
              </div>
            </div>

            <div className="umg-badges">
              <span className="hub-badge hub-badge-blue">
                {roleDisplay(u.role)}{u.role === "Finance" && u.subRole ? ` · ${u.subRole}` : ""}
              </span>
              <span className={`hub-badge ${dimmed ? "hub-badge-gray" : u.enabled ? "hub-badge-green" : "hub-badge-yellow"}`}>
                {dimmed ? "Deleted" : u.enabled ? "Active — can log in" : "Deactivated"}
              </span>
            </div>

            {!dimmed && (
              <div className="umg-meta">
                Joined{" "}
                {u.created
                  ? new Date(u.created).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })
                  : "—"}
              </div>
            )}

            {renderActions ? (
              <div className="umg-actions" onClick={(e) => e.stopPropagation()}>
                {renderActions(u)}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
