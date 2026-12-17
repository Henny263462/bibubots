import { StyleSheet, View } from 'react-native';

import { previewOf, useApp } from '@/lib/store';

import { type Tone, useTone } from './bubble';
import { Press, Txt } from './ui';

/** Compact quote at the top of a bubble: rounded bar, author, one-line preview. Tap jumps to the original. */
export function QuoteBlock({ tone, conversationId, replyToId, onPress }: { tone: Tone; conversationId: string; replyToId: string; onPress?: (id: string) => void }) {
  const t = useTone(tone);
  const target = useApp((s) => s.messages[conversationId]?.find((m) => m.id === replyToId));
  const bots = useApp((s) => s.bots);
  const author = !target ? 'Ältere Nachricht' : target.author.kind === 'user' ? 'Du' : target.author.kind === 'bot' ? (bots[target.author.id ?? '']?.name ?? 'Bot') : 'System';
  const text = target ? (previewOf(target, bots)?.replace(/^Du: /, '') ?? '…') : 'Tippen zum Anzeigen';
  return (
    <Press
      onPress={onPress ? () => onPress(replyToId) : undefined}
      disabled={!onPress}
      style={[styles.quote, { backgroundColor: t.quoteBg }]}
      accessibilityRole="button"
      accessibilityLabel={`Zitat von ${author}: ${text}. Zur Nachricht springen`}>
      <View style={[styles.bar, { backgroundColor: t.quoteBar }]} />
      <View style={styles.body}>
        <Txt weight="600" color={t.fg} numberOfLines={1} style={styles.author}>
          {author}
        </Txt>
        <Txt color={t.muted} numberOfLines={1} style={styles.preview}>
          {text}
        </Txt>
      </View>
    </Press>
  );
}

const styles = StyleSheet.create({
  // Negative side margin: the quote sits 4 pt inside the bubble edge instead of the 14 pt text inset.
  quote: { flexDirection: 'row', alignSelf: 'stretch', minWidth: 140, borderRadius: 12, paddingVertical: 5, paddingLeft: 8, paddingRight: 10, gap: 8, marginHorizontal: -8, marginTop: -2, marginBottom: 0 },
  bar: { width: 3, borderRadius: 1.5, alignSelf: 'stretch' },
  body: { flexShrink: 1, minWidth: 0 },
  author: { fontSize: 12, lineHeight: 16 },
  preview: { fontSize: 13, lineHeight: 17 },
});
