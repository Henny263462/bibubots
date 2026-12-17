import type { CatalogEntry, ExtensionKind } from '@bibubots/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { Button, Chip, Empty, Field, Row, Section, Spinner } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { errorText } from '@/lib/session';
import { showToast } from '@/lib/store';
import { space } from '@/lib/theme';

import { ExtIcon } from './ext-icon';
import { install, KIND_LABEL, needsAccount, useCatalog, useDebounced } from './ext-queries';

type Filter = ExtensionKind | 'all';
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'Alle' },
  { value: 'mcp', label: 'MCP' },
  { value: 'skill', label: 'Skills' },
  { value: 'plugin', label: 'Plugins' },
];

/** Install a catalog entry; servers that need an account open their detail screen and connect. */
export function useInstallEntry() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  async function run(catalogId: string) {
    setBusy(catalogId);
    try {
      const res = await install(qc, { catalogId });
      haptic.success();
      const next = res.extensions.find(needsAccount);
      if (next) router.push({ pathname: '/extensions/[id]', params: { id: next.id, connect: '1' } });
      else showToast('success', 'Installiert');
    } catch (e) {
      haptic.warn();
      showToast('error', errorText(e));
    } finally {
      setBusy(null);
    }
  }
  return { busy, run };
}

function EntryRow({ e, first, busy, onInstall }: { e: CatalogEntry; first: boolean; busy: boolean; onInstall: () => void }) {
  return (
    <Row
      first={first}
      title={e.name}
      subtitle={[e.verified ? 'Verifiziert' : null, KIND_LABEL[e.kind], e.description].filter(Boolean).join(' · ')}
      left={<ExtIcon icon={e.icon} name={e.name} size={32} />}
      right={e.installed ? <Button title="Installiert" kind="ghost" small disabled /> : <Button title="Installieren" kind="secondary" small loading={busy} onPress={onInstall} />}
    />
  );
}

export function DiscoverList() {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const q = useDebounced(query.trim());
  const results = useCatalog(q, filter);
  const { busy, run } = useInstallEntry();
  const list = results.data ?? [];
  const curated = q ? [] : list.filter((e) => e.source === 'curated');
  const rest = q ? list : list.filter((e) => e.source !== 'curated');

  return (
    <View>
      <View style={{ gap: space.md, marginBottom: space.lg }}>
        <Field value={query} onChangeText={setQuery} placeholder="MCP-Server, Skills und Plugins suchen" autoCapitalize="none" autoCorrect={false} returnKeyType="search" clearButtonMode="while-editing" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
          {FILTERS.map((f) => (
            <Chip
              key={f.value}
              label={f.label}
              small
              selected={filter === f.value}
              onPress={() => {
                haptic.select();
                setFilter(f.value);
              }}
            />
          ))}
        </ScrollView>
      </View>
      {results.isLoading ? (
        <View style={{ paddingVertical: space.xxl }}>
          <Spinner />
        </View>
      ) : results.isError ? (
        <Empty title="Suche fehlgeschlagen" text="Versuch es gleich noch einmal." />
      ) : !list.length ? (
        <Empty title="Nichts gefunden" text={q ? `Keine Treffer für „${q}“.` : undefined} />
      ) : (
        <>
          {curated.length ? (
            <Section title="Empfohlen">
              {curated.map((e, i) => (
                <EntryRow key={e.id} e={e} first={i === 0} busy={busy === e.id} onInstall={() => void run(e.id)} />
              ))}
            </Section>
          ) : null}
          {rest.length ? (
            <Section title={q ? 'Ergebnisse' : 'Weitere'}>
              {rest.map((e, i) => (
                <EntryRow key={e.id} e={e} first={i === 0} busy={busy === e.id} onInstall={() => void run(e.id)} />
              ))}
            </Section>
          ) : null}
        </>
      )}
    </View>
  );
}
