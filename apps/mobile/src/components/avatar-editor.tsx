import { AVATAR_OPTIONS, randomAppearance } from '@bibubots/avatar';
import type { BotAppearance } from '@bibubots/shared';
import { ScrollView, StyleSheet, View } from 'react-native';

import { haptic } from '@/lib/haptics';
import { space, useColors } from '@/lib/theme';

import { BotAvatar } from './bot-avatar';
import { Icon } from './icon';
import { Button, Press, Txt } from './ui';

const LABELS: Record<string, Record<string, string>> = {
  body: { round: 'Rund', squircle: 'Weich', blob: 'Blob', capsule: 'Kapsel' },
  eyes: { square: 'Eckig', round: 'Rund', wide: 'Breit', sleepy: 'Müde' },
  mouth: { none: 'Keiner', smile: 'Lächeln', flat: 'Gerade', o: 'Oh' },
  accessory: { none: 'Keins', glasses: 'Brille', headset: 'Headset', cap: 'Kappe', bow: 'Schleife', antenna: 'Antenne', crown: 'Krone' },
  pattern: { none: 'Keins', dots: 'Punkte', stripe: 'Streifen' },
};

type Key = 'body' | 'eyes' | 'mouth' | 'accessory' | 'pattern';
const ROWS: { key: Key; title: string }[] = [
  { key: 'body', title: 'Körper' },
  { key: 'eyes', title: 'Augen' },
  { key: 'mouth', title: 'Mund' },
  { key: 'accessory', title: 'Accessoire' },
  { key: 'pattern', title: 'Muster' },
];

/** `compact`: smaller tiles for the profile's "Aussehen" section. */
export function AvatarEditor({ value, onChange, compact }: { value: BotAppearance; onChange: (a: BotAppearance) => void; compact?: boolean }) {
  const c = useColors();
  const set = (patch: Partial<BotAppearance>) => {
    haptic.select();
    onChange({ ...value, ...patch });
  };
  return (
    <View style={{ gap: compact ? space.md : space.lg }}>
      <View style={{ gap: space.sm }}>
        <Txt variant="label" muted>
          Farbe
        </Txt>
        <View style={styles.swatches}>
          {AVATAR_OPTIONS.color.map((col) => {
            const selected = col.toLowerCase() === value.color.toLowerCase();
            return (
              <Press key={col} onPress={() => set({ color: col })} accessibilityLabel={`Farbe ${col}`} accessibilityState={{ selected }} style={[styles.swatchRing, { borderColor: selected ? c.text : 'transparent' }]}>
                <View style={[styles.swatch, { backgroundColor: col, borderColor: c.line }]}>{selected ? <Icon name="check" size={16} color={col === '#FFFFFF' || col === '#E9E9E9' ? '#0A0A0A' : '#FFFFFF'} /> : null}</View>
              </Press>
            );
          })}
        </View>
      </View>
      {ROWS.map((row) => (
        <View key={row.key} style={{ gap: space.sm }}>
          <Txt variant="label" muted>
            {row.title}
          </Txt>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {(AVATAR_OPTIONS[row.key] as readonly string[]).map((opt) => {
              const selected = value[row.key] === opt;
              return (
                <Press
                  key={opt}
                  onPress={() => set({ [row.key]: opt } as Partial<BotAppearance>)}
                  accessibilityLabel={`${row.title}: ${LABELS[row.key]?.[opt] ?? opt}`}
                  accessibilityState={{ selected }}
                  style={[styles.tile, compact && styles.tileCompact, { borderColor: selected ? c.text : c.line, backgroundColor: selected ? c.surface : c.bg }]}>
                  <BotAvatar appearance={{ ...value, [row.key]: opt }} size={compact ? 34 : 48} animated={false} />
                  <Txt variant="tiny" weight={selected ? '600' : undefined} muted={!selected}>
                    {LABELS[row.key]?.[opt] ?? opt}
                  </Txt>
                </Press>
              );
            })}
          </ScrollView>
        </View>
      ))}
      <Button
        title="Zufällig"
        icon="shuffle"
        kind="secondary"
        small={compact}
        onPress={() => {
          haptic.light();
          onChange(randomAppearance(`${Date.now()}-${Math.random()}`));
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  swatchRing: { borderWidth: 2, borderRadius: 24, padding: 2 },
  swatch: { width: 34, height: 34, borderRadius: 17, borderWidth: StyleSheet.hairlineWidth * 2, alignItems: 'center', justifyContent: 'center' },
  tileCompact: { width: 62, paddingVertical: 8, borderRadius: 14 },
  tile: { width: 76, borderRadius: 16, borderWidth: 1, alignItems: 'center', paddingVertical: 10, gap: 6 },
});
