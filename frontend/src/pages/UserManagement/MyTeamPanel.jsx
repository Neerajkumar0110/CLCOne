import React, { useEffect, useMemo, useState } from "react";
import { message } from "antd";
import { TeamOutlined, UserAddOutlined, UserDeleteOutlined, SearchOutlined, CrownOutlined, ReloadOutlined } from "@ant-design/icons";
import { request } from "@/request";
import "./myTeam.css";

// user ask 2026-12-29 — Sales › User Management: a Team Leader builds their own team here.
// Left: who is in my team (take someone out). Right: Sales people with no team yet (add them).
// New people made with "Add User" join this team on their own (createUserController/create.js).
// API: GET team/my-pool · POST team/my-add · POST team/my-remove (teamController/leaderTeam.js)
const ini = (u) => `${u.name || ""} ${u.surname || ""}`.trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "?";
const full = (u) => `${u.name || ""} ${u.surname || ""}`.trim();

export default function MyTeamPanel({ refreshKey = 0, onChanged }) {
  const [data, setData] = useState(null);
  const [state, setState] = useState("loading");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState("");
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    setState((s) => (s === "data" ? "data" : "loading"));
    request.get({ entity: "team/my-pool" }).then((r) => {
      if (!live) return;
      if (r?.success) {
        setData(r.result);
        setState("data");
      } else setState("error");
    });
    return () => {
      live = false;
    };
  }, [tick, refreshKey]);

  const free = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data?.free || []).filter((u) => !s || `${full(u)} ${u.email || ""} ${u.role}`.toLowerCase().includes(s));
  }, [data, q]);

  const act = async (kind, u) => {
    setBusy(String(u._id));
    const r = await request.post({ entity: `team/${kind === "add" ? "my-add" : "my-remove"}`, jsonData: { adminId: u._id } });
    setBusy("");
    if (r?.success) {
      message.success(r.message);
      setTick((x) => x + 1);
      if (onChanged) onChanged();
    }
  };

  const members = data?.members || [];
  return (
    <section className="mtp" aria-label="My team">
      <div className="mtp-head">
        <span className="mtp-hi"><TeamOutlined /></span>
        <div className="mtp-ht">
          <h3>{data?.team ? data.team.name : "My team"}</h3>
          <p>Add Sales people who have no team yet, or take someone out. Anyone you create with <b>Add User</b> joins your team on their own.</p>
        </div>
        <div className="mtp-stats">
          <span><b>{members.length}</b> in team</span>
          <span><b>{(data?.free || []).length}</b> free to add</span>
        </div>
        <button type="button" className="mtp-ref" onClick={() => setTick((x) => x + 1)} aria-label="Refresh"><ReloadOutlined spin={state === "loading"} /></button>
      </div>

      {state === "error" ? (
        <div className="mtp-empty"><b>Couldn’t load your team.</b> <button type="button" className="mtp-link" onClick={() => setTick((x) => x + 1)}>Try again</button></div>
      ) : (
        <div className="mtp-grid">
          <div className="mtp-col">
            <div className="mtp-ch"><CrownOutlined /> In my team</div>
            {state === "loading" && !data ? (
              <div className="mtp-sk" />
            ) : !members.length ? (
              <div className="mtp-empty">
                <span className="mtp-ei"><TeamOutlined /></span>
                <b>Your team is empty.</b>
                <span>Add people from the list on the right, or create someone with Add User.</span>
              </div>
            ) : (
              <ul className="mtp-list">
                {members.map((u) => (
                  <li key={u._id}>
                    <span className="mtp-av">{ini(u)}</span>
                    <span className="mtp-who"><b>{full(u)}</b><small>{u.role}{u.enabled === false ? " · disabled" : ""}</small></span>
                    <button type="button" className="mtp-btn out" disabled={busy === String(u._id)} onClick={() => act("remove", u)}>
                      <UserDeleteOutlined /> {busy === String(u._id) ? "…" : "Remove"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="mtp-col">
            <div className="mtp-ch"><UserAddOutlined /> Sales people with no team</div>
            <label className="mtp-search">
              <SearchOutlined />
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, email or role…" aria-label="Search free Sales people" />
            </label>
            {state === "loading" && !data ? (
              <div className="mtp-sk" />
            ) : !free.length ? (
              <div className="mtp-empty">
                <span className="mtp-ei"><UserAddOutlined /></span>
                <b>{q ? "No one matches this search." : "Everyone already has a team."}</b>
                <span>{q ? "Try another name." : "Create a new person with Add User — they join your team."}</span>
              </div>
            ) : (
              <ul className="mtp-list">
                {free.map((u) => (
                  <li key={u._id}>
                    <span className="mtp-av free">{ini(u)}</span>
                    <span className="mtp-who"><b>{full(u)}</b><small>{u.role}</small></span>
                    <button type="button" className="mtp-btn add" disabled={busy === String(u._id)} onClick={() => act("add", u)}>
                      <UserAddOutlined /> {busy === String(u._id) ? "…" : "Add to my team"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
