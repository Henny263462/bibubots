import type { UiBlock, UiLeaf, UiPart } from '@bibubots/shared';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { radius, space, useColors } from '@/lib/theme';

import { Icon } from '../icon';
import { Txt } from '../ui';
import { UiCardProvider, useAwaiting } from './context';
import { UiLeafView } from './leaf';
import { ui, UiIconView } from './tokens';

type CardBlock = Extract<UiBlock, { type: 'card' }>;
type ColumnsBlock = Extract<UiBlock, { type: 'columns' }>;
/** Consecutive top-level leaves share one panel; cards are their own panels. */
type Group = { kind: 'panel'; blocks: (UiLeaf | ColumnsBlock)[] } | { kind: 'card'; block: CardBlock };

function groups(blocks: UiBlock[]): Group[] {
  const out: Group[] = [];
  for (const b of blocks) {
    if (b.type === 'card') out.push({ kind: 'card', block: b });
    else {
      const last = out[out.length - 1];
      if (last?.kind === 'panel') last.blocks.push(b);
      else out.push({ kind: 'panel', blocks: [b] });
    }
  }
  return out;
}

/** Each column needs this much room, else columns stack (phones). */
const MIN_COL = 150;

function Columns({ b }: { b: ColumnsBlock }) {
  const c = useColors();
  const [width, setWidth] = useState(0);
  const row = width > 0 && width / b.children.length >= MIN_COL;
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ flexDirection: row ? 'row' : 'column', gap: 8 }}>
      {b.children.map((child, i) => (
        <View key={i} style={[styles.cell, { backgroundColor: c.surface }, row && { flex: 1, minWidth: 0 }]}>
          <UiLeafView b={child} />
        </View>
      ))}
    </View>
  );
}

function Block({ b }: { b: UiLeaf | ColumnsBlock }) {
  return b.type === 'columns' ? <Columns b={b} /> : <UiLeafView b={b} />;
}

function Panel({ children, header }: { children: ReactNode; header?: ReactNode }) {
  const c = useColors();
  return (
    <View style={[styles.panel, { borderColor: c.line, backgroundColor: c.bg }]}>
      {header}
      {children}
    </View>
  );
}

function CardHeader({ b }: { b: CardBlock }) {
  const c = useColors();
  if (!b.title && !b.subtitle && !b.icon) return null;
  return (
    <View style={[ui.row, { gap: 10 }]}>
      {b.icon ? (
        <View style={[ui.tile, { backgroundColor: c.surface2 }]}>
          <UiIconView name={b.icon} size={17} />
        </View>
      ) : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        {b.title ? (
          <Txt weight="700" style={{ fontSize: 16, lineHeight: 21 }}>
            {b.title}
          </Txt>
        ) : null}
        {b.subtitle ? (
          <Txt variant="small" muted>
            {b.subtitle}
          </Txt>
        ) : null}
      </View>
    </View>
  );
}

/**
 * An interactive message card (`ui` part): native blocks in bordered panels. Buttons on their own
 * render bare like quick replies. Once answered, controls lock and a small "Beantwortet" hint shows.
 */
export function UiPartView({ messageId, part, width }: { messageId: string; part: UiPart; width: number }) {
  const c = useColors();
  const awaiting = useAwaiting(part);
  const answered = part.live ? undefined : part.response;
  return (
    <UiCardProvider messageId={messageId} response={answered} awaiting={awaiting}>
      <View style={{ width, gap: 8 }}>
        {groups(part.blocks).map((g, i) => {
          if (g.kind === 'card') {
            return (
              <Panel key={i} header={<CardHeader b={g.block} />}>
                {g.block.children.map((child, j) => (
                  <UiLeafView key={j} b={child} />
                ))}
              </Panel>
            );
          }
          if (g.blocks.every((b) => b.type === 'buttons')) {
            return (
              <View key={i} style={{ gap: 8 }}>
                {g.blocks.map((b, j) => (
                  <Block key={j} b={b} />
                ))}
              </View>
            );
          }
          return (
            <Panel key={i}>
              {g.blocks.map((b, j) => (
                <Block key={j} b={b} />
              ))}
            </Panel>
          );
        })}
        {answered ? (
          <View style={[ui.row, { gap: 5, paddingLeft: 4 }]} accessibilityLabel={`Beantwortet: ${answered.label}`}>
            <Icon name="check" size={13} color={c.muted} strokeWidth={2.2} />
            <Txt variant="tiny" muted numberOfLines={1} style={{ flexShrink: 1 }}>
              Beantwortet · {answered.label}
            </Txt>
          </View>
        ) : part.live || part.updatedAt ? (
          <View style={[ui.row, { gap: 6, paddingLeft: 4 }]}>
            {awaiting ? <ActivityIndicator size="small" color={c.muted} style={{ transform: [{ scale: 0.7 }] }} /> : <View style={[styles.liveDot, { backgroundColor: c.muted }]} />}
            <Txt variant="tiny" muted numberOfLines={1}>
              {awaiting ? 'Wird aktualisiert…' : `${part.live ? 'Live' : 'Aktualisiert'}${part.updatedAt ? ` · ${new Date(part.updatedAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : ''}`}
            </Txt>
          </View>
        ) : null}
      </View>
    </UiCardProvider>
  );
}

const styles = StyleSheet.create({
  panel: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth * 2, padding: space.md + 2, gap: 12, overflow: 'hidden' },
  cell: { borderRadius: 12, padding: 10 },
  liveDot: { width: 6, height: 6, borderRadius: 3 },
});
