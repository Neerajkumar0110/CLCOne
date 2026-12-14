import { useCallback, useEffect, useRef, useState } from "react";
import { request } from "@/request";

// Serialise the shell's filter state into a query string the analytics API
// understands. Arrays → comma lists; empty values dropped.
export function buildQuery({ from, to, businessType, dateBasis, drawer }) {
  const params = new URLSearchParams();
  if (from) params.set("from", new Date(from).toISOString());
  if (to) params.set("to", new Date(to).toISOString());
  if (businessType && businessType !== "all") params.set("businessType", businessType);
  if (dateBasis) params.set("dateBasis", dateBasis);
  Object.entries(drawer || {}).forEach(([k, v]) => {
    if (v == null || v === "" || (Array.isArray(v) && v.length === 0)) return;
    params.set(k, Array.isArray(v) ? v.join(",") : String(v));
  });
  return params.toString();
}

// In-memory SWR cache so switching tabs renders cached data immediately
// while silently refreshing in the background.
const DASH_CACHE = new Map();
const DASH_CACHE_TTL_MS = 60_000;
const DASH_CACHE_MAX = 50;

function readCache(key) {
  const entry = DASH_CACHE.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > DASH_CACHE_TTL_MS) {
    DASH_CACHE.delete(key);
    return null;
  }
  return entry.data;
}

function writeCache(key, data) {
  if (DASH_CACHE.size >= DASH_CACHE_MAX) {
    const oldestKey = DASH_CACHE.keys().next().value;
    if (oldestKey !== undefined) DASH_CACHE.delete(oldestKey);
  }
  DASH_CACHE.set(key, { data, ts: Date.now() });
}

/**
 * Fetches GET /api/analytics/:module/summary for the given query. Uses SWR
 * cache for instant tab switches, fires immediately on mount/module change,
 * debounces rapid filter changes, and cancels superseded requests.
 */
export default function useDashboardData(module, query) {
  const qs = buildQuery(query);
  const cacheKey = `${module}?${qs}`;
  const cachedInitial = readCache(cacheKey);

  const [data, setData] = useState(cachedInitial);
  const [loading, setLoading] = useState(!cachedInitial);
  const [error, setError] = useState("");
  const reqId = useRef(0);
  const timer = useRef(null);
  const controllerRef = useRef(null);
  const lastModuleRef = useRef(null);

  const fetchData = useCallback(async (ctrl, background = false) => {
    const id = ++reqId.current;
    if (!background) setLoading(true);
    setError("");
    try {
      const r = await request.get({ entity: `analytics/${module}/summary?${qs}`, signal: ctrl?.signal });
      if (id !== reqId.current) return; // superseded
      if (r && r.success) {
        writeCache(cacheKey, r.result);
        setData(r.result);
      } else if (!background) {
        setError((r && r.message) || "Couldn't load this dashboard.");
      }
    } catch (err) {
      if (id !== reqId.current) return;
      if (err.name === 'AbortError') return;
      if (!background) setError(err?.message || "Couldn't load this dashboard.");
    }
    setLoading(false);
  }, [module, qs, cacheKey]);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    // Cancel any in-flight request from a previous query
    if (controllerRef.current) {
      controllerRef.current.abort();
    }
    const controller = new AbortController();
    controllerRef.current = controller;

    const cached = readCache(cacheKey);
    if (cached) {
      setData(cached);
      setLoading(false);
    }

    const isModuleSwitch = lastModuleRef.current !== module;
    lastModuleRef.current = module;

    if (isModuleSwitch) {
      fetchData(controller, !!cached);
    } else {
      timer.current = setTimeout(() => {
        fetchData(controller, !!cached);
      }, 150);
    }
    return () => {
      timer.current && clearTimeout(timer.current);
      controller.abort();
    };
  }, [module, qs, cacheKey, fetchData]);

  const run = useCallback(async () => {
    // Immediate reload: clear debounce timer, cancel in-flight, fetch now
    if (timer.current) clearTimeout(timer.current);
    if (controllerRef.current) {
      controllerRef.current.abort();
    }
    const controller = new AbortController();
    controllerRef.current = controller;
    await fetchData(controller, false);
  }, [fetchData]);

  return { data, loading, error, reload: run };
}
