import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';

import { motion, useColors } from '@/lib/theme';

import { Icon } from '../icon';
import { Txt } from '../ui';
import type { LeafOf } from './basic';
import { ActionButton } from './buttons';
import { ui, UiIconView } from './tokens';

const sep = (c: { line: string }, i: number) => (i > 0 ? { borderTopWidth: StyleSheet.hairlineWidth * 2, borderTopColor: c.line } : null);

/** Result lists and checklists (`done` set → round check). */
export function ListBlock({ b }: { b: LeafOf<'list'> }) {
  const c = useColors();
  // Stable keys so the bot's updates (tick, add, remove) animate per item.
  const seen = new Set<string>();
  const keyOf = (it: LeafOf<'list'>['items'][number], i: number) => {
    const k = it.action?.id ?? it.title;
    if (seen.has(k)) return `${k}:${i}`;
    seen.add(k);
    return k;
  };
  return (
    <View>
      {b.items.map((it, i) => {
        const check = it.done !== undefined;
        return (
          <Animated.View
            key={keyOf(it, i)}
            entering={FadeIn.duration(motion.base).easing(motion.ease)}
            exiting={FadeOut.duration(motion.fast).easing(motion.ease)}
            layout={LinearTransition.duration(motion.base).easing(motion.ease)}
            style={[styles.item, sep(c, i)]}>
            {check ? (
              <View style={[styles.check, it.done ? { backgroundColor: c.text, borderColor: c.text } : { borderColor: c.muted }]} accessibilityLabel={it.done ? 'Erledigt' : 'Offen'}>
                {it.done ? <Icon name="check" size={12} color={c.bg} strokeWidth={3} /> : null}
              </View>
            ) : it.icon ? (
              <View style={[ui.tile, styles.smallTile, { backgroundColor: c.surface2 }]}>
                <UiIconView name={it.icon} size={15} />
              </View>
            ) : null}
            <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
              <View style={[ui.row, { alignItems: 'flex-start' }]}>
                <Txt
                  variant="small"
                  weight="500"
                  muted={it.done === true}
                  style={[{ flex: 1 }, it.done === true && { textDecorationLine: 'line-through' }]}>
                  {it.title}
                </Txt>
                {it.meta ? (
                  <Txt variant="tiny" muted style={{ paddingTop: 2, fontVariant: ['tabular-nums'] }}>
                    {it.meta}
                  </Txt>
                ) : null}
              </View>
              {it.subtitle ? (
                <Txt variant="tiny" muted numberOfLines={3}>
                  {it.subtitle}
                </Txt>
              ) : null}
              {it.action ? (
                <View style={{ flexDirection: 'row', marginTop: 6 }}>
                  <ActionButton id={it.action.id} label={it.action.label} small />
                </View>
              ) : null}
            </View>
          </Animated.View>
        );
      })}
    </View>
  );
}

/** Column width from its longest cell (rough char metrics), clamped. */
function colWidth(b: LeafOf<'table'>, col: number): number {
  let len = (b.columns[col] ?? '').length;
  for (const r of b.rows) len = Math.max(len, String(r[col] ?? '').length);
  return Math.max(64, Math.min(220, len * 7.6 + 24));
}

export function TableBlock({ b }: { b: LeafOf<'table'> }) {
  const c = useColors();
  const widths = b.columns.map((_, i) => colWidth(b, i));
  const alignOf = (i: number): 'left' | 'right' | 'center' => b.align?.[i] ?? (b.rows.length > 0 && b.rows.every((r) => typeof r[i] === 'number') ? 'right' : 'left');
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={[styles.table, { borderColor: c.line }]}>
      <View>
        <View style={[styles.tr, { backgroundColor: c.surface }]}>
          {b.columns.map((col, i) => (
            <Txt key={i} variant="tiny" weight="700" muted numberOfLines={2} style={[styles.td, { width: widths[i], textAlign: alignOf(i) }]}>
              {col}
            </Txt>
          ))}
        </View>
        {b.rows.map((r, ri) => (
          <View key={ri} style={[styles.tr, { borderTopWidth: StyleSheet.hairlineWidth * 2, borderTopColor: c.line }]}>
            {b.columns.map((_, i) => {
              const v = r[i];
              return (
                <Txt key={i} variant="small" selectable style={[styles.td, { width: widths[i], textAlign: alignOf(i), fontVariant: typeof v === 'number' ? ['tabular-nums'] : undefined }]}>
                  {v === undefined ? '' : typeof v === 'number' ? v.toLocaleString('de-DE') : v}
                </Txt>
              );
            })}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

/** Compact inbox rows (unread dot + bold, paperclip count, optional action). */
export function EmailsBlock({ b }: { b: LeafOf<'emails'> }) {
  const c = useColors();
  return (
    <View>
      {b.items.map((m, i) => {
        const unread = !!m.unread;
        return (
          <View key={i} style={[styles.mail, sep(c, i)]}>
            <View style={[styles.unread, { backgroundColor: unread ? c.text : 'transparent' }]} />
            <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
              <View style={ui.row}>
                <Txt variant="small" weight={unread ? '700' : '500'} numberOfLines={1} style={{ flex: 1 }}>
                  {m.from}
                </Txt>
                {m.important ? <Icon name="flag" size={12} color={c.warning} strokeWidth={2.2} /> : null}
                {m.date ? (
                  <Txt variant="tiny" muted weight={unread ? '600' : '400'}>
                    {m.date}
                  </Txt>
                ) : null}
              </View>
              <View style={ui.row}>
                <Txt variant="small" weight={unread ? '600' : '400'} numberOfLines={1} style={{ flex: 1 }}>
                  {m.subject || '(kein Betreff)'}
                </Txt>
                {m.attachments ? (
                  <View style={[ui.row, { gap: 2 }]}>
                    <Icon name="paperclip" size={12} color={c.muted} />
                    <Txt variant="tiny" muted>
                      {m.attachments}
                    </Txt>
                  </View>
                ) : null}
              </View>
              {m.snippet ? (
                <Txt variant="tiny" muted numberOfLines={2}>
                  {m.snippet}
                </Txt>
              ) : null}
              {m.action ? (
                <View style={{ flexDirection: 'row', marginTop: 6 }}>
                  <ActionButton id={m.action.id} label={m.action.label} small />
                </View>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  item: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 9 },
  check: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  smallTile: { width: 28, height: 28, borderRadius: 8 },
  table: { borderWidth: StyleSheet.hairlineWidth * 2, borderRadius: 12 },
  tr: { flexDirection: 'row' },
  td: { paddingHorizontal: 10, paddingVertical: 8 },
  mail: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingVertical: 9 },
  unread: { width: 7, height: 7, borderRadius: 4, marginTop: 7 },
});
