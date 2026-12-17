import type { MessagePart } from '@bibubots/shared';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { haptic } from '@/lib/haptics';
import { radius, space, useColors } from '@/lib/theme';

import { Icon, type IconName } from './icon';
import { Press, Txt } from './ui';

type SuggestionPart = Extract<MessagePart, { type: 'suggestion' }>;

const KIND: Record<SuggestionPart['kind'], { icon: IconName; label: string }> = {
  mcp: { icon: 'plug', label: 'Verbindung' },
  skill: { icon: 'sparkles', label: 'Skill' },
  plugin: { icon: 'archive', label: 'Plugin' },
};

/** A bot suggests an extension; tapping opens Erweiterungen → Vorschläge. */
export function SuggestionCard({ part }: { part: SuggestionPart }) {
  const c = useColors();
  const k = KIND[part.kind];
  return (
    <Press
      onPress={() => {
        haptic.light();
        router.push({ pathname: '/extensions', params: { tab: 'suggestions' } });
      }}
      accessibilityRole="button"
      accessibilityLabel={`Vorschlag: ${part.name}. Ansehen`}
      style={[styles.card, { borderColor: c.line, backgroundColor: c.bg }]}>
      <View style={[styles.icon, { backgroundColor: c.surface2 }]}>
        <Icon name={k.icon} size={18} color={c.text} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Txt weight="600" numberOfLines={1}>
          Vorschlag: {part.name}
        </Txt>
        <Txt variant="small" muted numberOfLines={3}>
          {part.reason}
        </Txt>
        <Txt variant="small" weight="600" style={{ marginTop: 4 }}>
          Ansehen
        </Txt>
      </View>
      <Icon name="chevron-right" size={18} color={c.muted} />
    </Press>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: space.md, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth * 2, padding: space.md, maxWidth: 360 },
  icon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
