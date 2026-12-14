// Team Leader "Viewing" picker (user ask 2026-12-14): on every Sales tab a
// Team Leader sees their own data, their whole team's, or one team member's.
// The pick is shared by all tabs (localStorage + an event) so switching tabs
// keeps it. Everyone else gets leader:false and no picker (their screens keep
// their own rules). The server enforces the team limit on every endpoint.
import React, { useEffect, useState } from "react";
import { request } from "@/request";

const KEY = "sv3.teamScope";
const EVT = "sv3-team-scope";
let cache = null;
let pending = null;
function loadTeam() {
  if (cache) return Promise.resolve(cache);
  if (!pending) {
    pending = request
      .get({ entity: "workday/my-team" })
      .then((r) => (cache = r?.success ? r.result : { leader: false, members: [] }))
      .catch(() => ({ leader: false, members: [] }));
  }
  return pending;
}

export function useTeamScope() {
  const [team, setTeam] = useState(cache);
  const [raw, setRaw] = useState(() => (typeof localStorage !== "undefined" && localStorage.getItem(KEY)) || "team");
  useEffect(() => {
    let live = true;
    loadTeam().then((t) => live && setTeam(t));
    const on = () => setRaw(localStorage.getItem(KEY) || "team");
    window.addEventListener(EVT, on);
    return () => {
      live = false;
      window.removeEventListener(EVT, on);
    };
  }, []);
  const leader = !!(team && team.leader);
  const members = (team && team.members) || [];
  const value = raw === "me" || raw === "team" || members.some((m) => m.adminId === raw) ? raw : "team";
  const set = (v) => {
    localStorage.setItem(KEY, v);
    window.dispatchEvent(new Event(EVT));
  };
  return {
    leader,
    ready: !!team,
    teamName: (team && team.teamName) || "",
    members,
    value: leader ? value : null,
    member: leader ? members.find((m) => m.adminId === value) || null : null,
    set,
  };
}

// me → my id · team → "" (the whole team) · a member → their id
export const scopeAdminId = (scope, meId) => (!scope || !scope.leader ? null : scope.value === "me" ? String(meId || "") : scope.value === "team" ? "" : scope.value);

// The Team Leader's person filter, placed INSIDE each tab's own filter bar
// (2026-12-14 user ask: no separate strip). One select: the whole team, only
// me, or one member. Renders nothing for anyone who is not a Team Leader.
export function TeamMemberSelect({ scope, label = "Showing", compact = false }) {
  if (!scope || !scope.leader) return null;
  const sel = (
    <select className="sel sv3-tm-sel" aria-label="Whose data" value={scope.value} onChange={(e) => scope.set(e.target.value)}>
      <option value="team">{`My team — everyone (${scope.members.length + 1})`}</option>
      <option value="me">Only me</option>
      {scope.members.length > 0 && (
        <optgroup label={scope.teamName || "Team members"}>
          {scope.members.map((m) => <option key={m.adminId} value={m.adminId}>{m.name}</option>)}
        </optgroup>
      )}
    </select>
  );
  if (compact) return sel;
  return <label className="fld sv3-tm">{label}{sel}</label>;
}
