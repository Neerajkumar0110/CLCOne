import React, { useEffect, useState } from "react";
import { Select, Input, InputNumber, Switch } from "antd";
import HubModal from "@/components/HubModal";

// Filters open in a centred modal (user ask 2026-12-06 — was a side drawer).
// Dropdowns open inside the modal (it sits above antd's popup layer).
const inModal = (node) => node.closest(".hub-modal") || node.parentNode || document.body;
import { flattenOrgTree } from "@/utils/orgTree";
import { roleDisplay } from "@/pages/UserManagement/Users";

// Resolve "@facetName" option refs against the summary payload's facets.
function resolveOptions(opt, facets) {
  if (Array.isArray(opt)) return opt.map((o) => (typeof o === "string" ? { value: o, label: o } : o));
  if (typeof opt === "string" && opt.startsWith("@")) {
    return (facets[opt.slice(1)] || []).map((v) => ({ value: v, label: v }));
  }
  return [];
}

// Same "@facetName" ref, but for a "tree"/"treemulti" field — the facet is
// the nested org-chart shape (see utils/orgTree.js), flattened to a plain
// searchable list here — no expand/collapse, no indentation, just every
// person in one flat, filterable dropdown. Picking a non-leaf person (e.g.
// a Team Leader) still expands to their whole team server-side; only the
// PICKER itself is flat, not the resulting data scope.
function resolveTreeData(opt, facets) {
  if (typeof opt === "string" && opt.startsWith("@")) {
    return flattenOrgTree(facets[opt.slice(1)] || [], roleDisplay);
  }
  return [];
}

// A Team / Person / Owner filter with nothing to choose (an Executive only
// ever sees their own data — 2026-12-15) is left out instead of showing one
// option. A Team Leader still gets their team's people here.
const PEOPLE_KEYS = ["team", "agent", "owner", "owners", "counselor"];
function hasChoice(f, facets) {
  if (!PEOPLE_KEYS.includes(f.key) || typeof f.options !== "string" || !f.options.startsWith("@")) return true;
  const n = f.kind === "tree" || f.kind === "treemulti" ? resolveTreeData(f.options, facets).length : resolveOptions(f.options, facets).length;
  return n > (f.key === "team" ? 0 : 1);
}

export default function FilterDrawer({ open, onClose, fields: allFields = [], facets = {}, value = {}, onApply }) {
  const fields = allFields.filter((f) => hasChoice(f, facets));
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    if (open) setDraft(value);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k, v) => setDraft((d) => ({ ...d, [k]: v }));
  const clear = () => setDraft({});

  return (
    <HubModal
      title="Filters"
      subtitle="Narrow this dashboard — Apply to update it"
      width={560}
      open={open}
      onClose={onClose}
      footer={
        <div style={{ display: "flex", gap: 10, width: "100%", justifyContent: "flex-end" }}>
          <button type="button" className="hub-btn" style={{ minWidth: 110 }} onClick={clear}>
            Reset
          </button>
          <button
            type="button"
            className="hub-btn hub-btn-primary"
            style={{ minWidth: 140 }}
            onClick={() => {
              onApply(draft);
              onClose();
            }}
          >
            Apply Filters
          </button>
        </div>
      }
    >
      <div className="dash-drawer-fields dash-filter-grid">
        {fields.map((f) => (
          <div key={f.key} className="hub-form-row">
            <label>{f.label}</label>
            {f.kind === "text" && (
              <Input
                allowClear
                value={draft[f.key] || ""}
                onChange={(e) => set(f.key, e.target.value)}
                placeholder={f.placeholder || ""}
              />
            )}
            {(f.kind === "select" || f.kind === "multiselect") && (
              <Select
                mode={f.kind === "multiselect" ? "multiple" : undefined}
                allowClear
                style={{ width: "100%" }}
                getPopupContainer={inModal}
                value={draft[f.key] || (f.kind === "multiselect" ? [] : undefined)}
                onChange={(v) => set(f.key, v)}
                options={resolveOptions(f.options, facets)}
                placeholder={`Any ${f.label.toLowerCase()}`}
                maxTagCount="responsive"
              />
            )}
            {f.kind === "tree" && (
              <Select
                allowClear
                showSearch
                optionFilterProp="label"
                style={{ width: "100%" }}
                getPopupContainer={inModal}
                value={draft[f.key] || undefined}
                onChange={(v) => set(f.key, v)}
                options={resolveTreeData(f.options, facets)}
                placeholder={`Any ${f.label.toLowerCase()}`}
              />
            )}
            {f.kind === "treemulti" && (
              <Select
                mode="multiple"
                allowClear
                showSearch
                optionFilterProp="label"
                style={{ width: "100%" }}
                getPopupContainer={inModal}
                value={draft[f.key] || []}
                onChange={(v) => set(f.key, v)}
                options={resolveTreeData(f.options, facets)}
                placeholder={`Any ${f.label.toLowerCase()}`}
                maxTagCount="responsive"
              />
            )}
            {f.kind === "bool" && (
              <Switch
                checked={draft[f.key] === "1"}
                onChange={(v) => set(f.key, v ? "1" : "")}
              />
            )}
            {f.kind === "number" && (
              <InputNumber
                style={{ width: "100%" }}
                value={draft[f.key]}
                onChange={(v) => set(f.key, v == null ? "" : String(v))}
              />
            )}
          </div>
        ))}
        {fields.length === 0 && <div className="hub-empty">No extra filters for this dashboard.</div>}
      </div>
    </HubModal>
  );
}
