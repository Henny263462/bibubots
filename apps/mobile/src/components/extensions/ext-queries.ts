import type { Extension, ExtensionKind, InstallInput, InstallResult, Skill } from '@bibubots/shared';
import { useQuery, type QueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { api } from '@/lib/session';

export const extKeys = {
  installed: ['extensions'] as const,
  catalog: (q: string, kind: ExtensionKind | 'all') => ['extensions', 'catalog', q, kind] as const,
  suggestions: ['extensions', 'suggestions'] as const,
  skills: ['skills', 'all'] as const,
  login: (id: string) => ['extensions', 'login', id] as const,
};

export function useInstalled() {
  return useQuery({ queryKey: extKeys.installed, queryFn: () => api().call('GET /api/extensions') });
}

export function useCatalog(q: string, kind: ExtensionKind | 'all') {
  return useQuery({
    queryKey: extKeys.catalog(q, kind),
    queryFn: () => api().call('GET /api/extensions/catalog', { query: { q: q || undefined, kind: kind === 'all' ? undefined : kind, source: 'all' } }),
    placeholderData: (prev) => prev,
  });
}

export function useSuggestions() {
  return useQuery({ queryKey: extKeys.suggestions, queryFn: () => api().call('GET /api/extensions/suggestions') });
}

export function useAllSkills() {
  return useQuery({ queryKey: extKeys.skills, queryFn: () => api().call('GET /api/skills') });
}

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function putExtension(qc: QueryClient, ext: Extension) {
  qc.setQueryData<{ extensions: Extension[]; plugins: unknown[] }>(extKeys.installed, (old) =>
    old ? { ...old, extensions: old.extensions.map((e) => (e.id === ext.id ? ext : e)) } : old,
  );
}

export function putSkill(qc: QueryClient, skill: Skill) {
  qc.setQueryData<Skill[]>(extKeys.skills, (old) => old?.map((s) => (s.id === skill.id ? skill : s)));
}

export function invalidateAll(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ['extensions'] });
  void qc.invalidateQueries({ queryKey: ['skills'] });
}

export async function install(qc: QueryClient, input: InstallInput): Promise<InstallResult> {
  const res = await api().call('POST /api/extensions', { body: input });
  invalidateAll(qc);
  return res;
}

export const needsAccount = (e: Extension) => e.config.auth !== 'none' && (e.status === 'needs_auth' || e.accounts.length === 0);

export const STATUS_LABEL: Record<Extension['status'], string> = { ok: 'Verbunden', needs_auth: 'Anmeldung nötig', error: 'Fehler', disabled: 'Aus' };
export const KIND_LABEL: Record<ExtensionKind, string> = { mcp: 'MCP', skill: 'Skill', plugin: 'Plugin' };
