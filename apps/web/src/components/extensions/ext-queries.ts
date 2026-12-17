"use client";

import type { Extension, ExtensionKind, InstallInput, InstallResult, Skill } from "@bibubots/shared";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

export const extKeys = {
  installed: ["extensions"] as const,
  catalog: (q: string, kind: ExtensionKind | "all") => ["extensions", "catalog", q, kind] as const,
  curated: ["extensions", "catalog", "curated"] as const,
  suggestions: ["extensions", "suggestions"] as const,
  skills: ["skills", "all"] as const,
  login: (id: string) => ["extensions", "login", id] as const,
};

export function useInstalled() {
  return useQuery({ queryKey: extKeys.installed, queryFn: () => api.call("GET /api/extensions"), staleTime: 15_000 });
}

export function useCurated() {
  return useQuery({
    queryKey: extKeys.curated,
    queryFn: () => api.call("GET /api/extensions/catalog", { query: { source: "curated" } }),
    staleTime: 5 * 60_000,
  });
}

export function useCatalog(q: string, kind: ExtensionKind | "all") {
  return useQuery({
    queryKey: extKeys.catalog(q, kind),
    queryFn: () => api.call("GET /api/extensions/catalog", { query: { q: q || undefined, kind: kind === "all" ? undefined : kind, source: "all" } }),
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });
}

export function useSuggestions(enabled = true) {
  return useQuery({ queryKey: extKeys.suggestions, queryFn: () => api.call("GET /api/extensions/suggestions"), staleTime: 30_000, enabled });
}

export function useAllSkills() {
  return useQuery({ queryKey: extKeys.skills, queryFn: () => api.call("GET /api/skills"), staleTime: 15_000 });
}

export function useDebounced<T>(value: T, ms = 280): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Replace one installed server in the cache (after PATCH / refresh / account changes). */
export function putExtension(qc: QueryClient, ext: Extension) {
  qc.setQueryData<{ extensions: Extension[]; plugins: unknown[] }>(extKeys.installed, (old) =>
    old ? { ...old, extensions: old.extensions.map((e) => (e.id === ext.id ? ext : e)) } : old,
  );
}

export function putSkill(qc: QueryClient, skill: Skill) {
  qc.setQueryData<Skill[]>(extKeys.skills, (old) => (old ? (old.some((s) => s.id === skill.id) ? old.map((s) => (s.id === skill.id ? skill : s)) : [skill, ...old]) : old));
}

/** Everything that can change after an install / removal. */
export function invalidateAll(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ["extensions"] });
  void qc.invalidateQueries({ queryKey: ["skills"] });
}

export async function install(qc: QueryClient, input: InstallInput): Promise<InstallResult> {
  const res = await api.call("POST /api/extensions", { body: input });
  invalidateAll(qc);
  return res;
}

/** German one-liner of what an install brought. */
export function installSummary(r: InstallResult): string {
  const parts: string[] = [];
  if (r.plugin) parts.push(`Plugin „${r.plugin.name}“`);
  if (r.extensions.length) parts.push(r.extensions.length === 1 ? `MCP-Server „${r.extensions[0]!.name}“` : `${r.extensions.length} MCP-Server`);
  if (r.skills.length) parts.push(r.skills.length === 1 ? `Skill „${r.skills[0]!.name}“` : `${r.skills.length} Skills`);
  return parts.length ? `Installiert: ${parts.join(", ")}` : "Installiert";
}

/** Servers from an install that still need an account. */
export const needsAccount = (e: Extension) => e.config.auth !== "none" && (e.status === "needs_auth" || e.accounts.length === 0);
